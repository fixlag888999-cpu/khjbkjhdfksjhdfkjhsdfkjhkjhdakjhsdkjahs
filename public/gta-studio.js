/* Broadcast Frame, MOSS-ZETA Dual-System (System 1 30Hz Fixed-Cadence + System 2 Multimodal Brain) Autonomous Engine for GTA V (/game.html) */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  var params = new URLSearchParams(window.location.search || '');
  var studioParam = params.get('studio');
  var isEmbed = params.get('embed') === '1';
  var isAutopilot = params.get('autopilot') === '1';
  var streamId = params.get('stream') || '1';
  var scenarioId = params.get('scenario') || '';
  var path = window.location.pathname || '';
  var isLauncherPage = path.indexOf('launcher') !== -1;

  var isTop = false;
  try { isTop = window.self === window.top; } catch (e) { isTop = false; }

  var autopilotParam = params.get('autopilot');
  var zetaParam = params.get('zeta');
  if (autopilotParam === '1' || zetaParam === '1') {
    isAutopilot = true;
    try {
      window.sessionStorage.setItem('gta_zeta_autopilot', '1');
      window.localStorage.setItem('gta_zeta_autopilot', '1');
    } catch (e) {}
  } else if (autopilotParam === '0') {
    isAutopilot = false;
    try {
      window.sessionStorage.setItem('gta_zeta_autopilot', '0');
      window.localStorage.setItem('gta_zeta_autopilot', '0');
    } catch (e) {}
  } else {
    try {
      var savedAuto = window.sessionStorage.getItem('gta_zeta_autopilot') || window.localStorage.getItem('gta_zeta_autopilot');
      if (savedAuto === '1') isAutopilot = true;
    } catch (e) {}
  }

  if (studioParam === '1') {
    try { window.sessionStorage.setItem('gta_studio_active', '1'); } catch (e) {}
  } else if (studioParam === '0') {
    try { window.sessionStorage.removeItem('gta_studio_active'); } catch (e) {}
  }

  if (isLauncherPage) {
    return; // Do not render overlays or capture on launcher.html
  }

  window.__ZETA_ACTIVE__ = Boolean(isAutopilot);
  if (window.__ZETA_ACTIVE__ && typeof window.__ZETA_RESTORE_FOCUS__ === 'function') {
    window.__ZETA_RESTORE_FOCUS__();
  }

  // =========================================================================
  // 1. LIVE WEBGPU TAP + CANVAS CAPTURE HOOK (Zero-Stall 512x288 Frame Feed)
  // =========================================================================
  var zetaTapCanvas = document.createElement('canvas');
  zetaTapCanvas.width = 512;
  zetaTapCanvas.height = 288;
  var zetaTapCtx = zetaTapCanvas.getContext('2d', { willReadFrequently: true });
  var zetaTapImgData = zetaTapCtx ? zetaTapCtx.createImageData(512, 288) : null;
  var zetaTapFrames = 0;
  var lastZetaTapMs = 0;

  function ensureZetaStreamPublished() {
    if (!window.__GTA_STREAM__ && typeof zetaTapCanvas.captureStream === 'function') {
      try {
        var tapStream = zetaTapCanvas.captureStream(30);
        if (tapStream && tapStream.getVideoTracks().length > 0) {
          window.__GTA_STREAM__ = tapStream;
          window.__GTA_CANVAS__ = window.__GTA_CANVAS__ || document.querySelector('canvas');
          if (!isTop) {
            try {
              window.parent.postMessage(
                { type: 'GTA_STREAM_READY', streamId: streamId },
                window.location.origin
              );
            } catch (e) {}
          }
        }
      } catch (e) {}
    }
  }

  var neuralWorker = null;
  var neuralState = {
    ready: false,
    backend: 'loading',
    inferMs: 0,
    lastInferAt: 0,
    seq: 0,
    boxes: [],
    persons: [],
    vehicles: [],
    primaryPerson: null,
    primaryVehicle: null
  };
  var lastNeuralDispatchAt = 0;

  function initNeuralVisionWorker() {
    if (neuralWorker || typeof Worker === 'undefined') return;
    try {
      neuralWorker = new Worker('/ai-vision-worker.js');
      neuralWorker.onmessage = function (ev) {
        var m = ev && ev.data;
        if (!m) return;
        if (m.type === 'ready') {
          neuralState.ready = true;
          neuralState.backend = m.backend || 'webgl';
        } else if (m.type === 'detections') {
          neuralState.ready = true;
          neuralState.backend = m.backend || neuralState.backend;
          neuralState.inferMs = m.inferMs || 0;
          neuralState.lastInferAt = Date.now();
          var raw = Array.isArray(m.boxes) ? m.boxes : [];
          var filtered = [];
          var persons = [];
          var vehicles = [];
          var onFootNow = !(window.__GTA_AI_STATE__ && window.__GTA_AI_STATE__.combat && !window.__GTA_AI_STATE__.combat.onFootAssumed);

          for (var i = 0; i < raw.length; i++) {
            var b = raw[i];
            var cx = b.nx + b.nw * 0.5;
            var cy = b.ny + b.nh * 0.5;
            // Filter out player's own 3rd-person character / vehicle in center-bottom
            var isSelfPed = b.cls === 'person' && onFootNow && cx >= 0.39 && cx <= 0.60 && b.ny >= 0.32 && b.nh >= 0.28;
            var isSelfCar = (b.cls === 'car' || b.cls === 'truck') && !onFootNow && cx >= 0.34 && cx <= 0.66 && cy >= 0.56 && b.nw >= 0.22;
            if (isSelfPed || isSelfCar) continue;

            var item = {
              cls: b.cls,
              score: b.score,
              nx: b.nx,
              ny: b.ny,
              nw: b.nw,
              nh: b.nh,
              cx: cx,
              cy: cy,
              headY: b.ny + b.nh * 0.26
            };
            filtered.push(item);
            if (b.cls === 'person') {
              persons.push(item);
            } else if (b.cls === 'car' || b.cls === 'truck' || b.cls === 'bus' || b.cls === 'motorcycle') {
              vehicles.push(item);
            }
          }

          // Pick highest-priority target closest to crosshair + largest visible silhouette
          persons.sort(function (a, b) {
            var da = Math.abs(a.cx - 0.5) - a.nw * 0.45 - a.score * 0.15;
            var db = Math.abs(b.cx - 0.5) - b.nw * 0.45 - b.score * 0.15;
            return da - db;
          });
          vehicles.sort(function (a, b) {
            var da = Math.abs(a.cx - 0.5) - a.nw * 0.35;
            var db = Math.abs(b.cx - 0.5) - b.nw * 0.35;
            return da - db;
          });

          neuralState.boxes = filtered;
          neuralState.persons = persons;
          neuralState.vehicles = vehicles;
          neuralState.primaryPerson = persons.length ? persons[0] : null;
          neuralState.primaryVehicle = vehicles.length ? vehicles[0] : null;
        }
      };
      neuralWorker.postMessage({
        type: 'init',
        modelUrl: window.location.origin + '/ai-vision/models/ssdlite_mobilenet_v2/model.json'
      });
    } catch (e) {}
  }

  function dispatchNeuralFrame(pixels, w, h) {
    if (!neuralWorker || !window.__ZETA_ACTIVE__) return;
    var now = Date.now();
    if (now - lastNeuralDispatchAt < 105) return;
    lastNeuralDispatchAt = now;
    try {
      var copy = new Uint8ClampedArray(pixels);
      neuralWorker.postMessage(
        { type: 'detect', w: w, h: h, pixels: copy, seq: ++neuralState.seq },
        [copy.buffer]
      );
    } catch (e) {}
  }

  function setupZetaVisionChannel() {
    if (typeof BroadcastChannel === 'undefined' || !window.__ZETA_CHAN__) return;
    try {
      var bc = new BroadcastChannel(window.__ZETA_CHAN__);
      bc.onmessage = function (ev) {
        var d = ev.data;
        if (!d || d.type !== 'zeta-frame' || !d.pixels || !zetaTapCtx || !zetaTapImgData) return;
        if (d.w === 512 && d.h === 288 && d.pixels.length === zetaTapImgData.data.length) {
          zetaTapImgData.data.set(d.pixels);
          zetaTapCtx.putImageData(zetaTapImgData, 0, 0);
          zetaTapFrames++;
          lastZetaTapMs = Date.now();
          ensureZetaStreamPublished();
          dispatchNeuralFrame(d.pixels, 512, 288);
        }
      };
    } catch (e) {}
  }

  function setupCanvasCaptureHook() {
    setupZetaVisionChannel();
    initNeuralVisionWorker();
    var hooked = false;
    var checkTimer = setInterval(function () {
      if (hooked || zetaTapFrames > 0) {
        clearInterval(checkTimer);
        return;
      }
      var canvases = document.querySelectorAll('canvas');
      var target = null;
      for (var i = 0; i < canvases.length; i++) {
        if (canvases[i].id !== 'zeta-vision-hud' && canvases[i].width >= 160 && canvases[i].height >= 120) {
          target = canvases[i];
          break;
        }
      }
      if (!target || typeof target.captureStream !== 'function') return;
      try {
        var capStream = target.captureStream();
        if (capStream && capStream.getVideoTracks().length > 0) {
          hooked = true;
          clearInterval(checkTimer);
          window.__GTA_STREAM__ = capStream;
          window.__GTA_CANVAS__ = target;
          if (!isTop) {
            try {
              window.parent.postMessage(
                { type: 'GTA_STREAM_READY', streamId: streamId },
                window.location.origin
              );
            } catch (e) {}
          }
        }
      } catch (e) {
        // OffscreenCanvas transferred to WebGPU worker: zetaTapCanvas will publish __GTA_STREAM__ once first frame renders
        window.__GTA_CANVAS__ = target;
      }
    }, 450);
  }

  // =========================================================================
  // 2. MOSS-ZETA DUAL-SYSTEM AUTONOMOUS ENGINE (System 1 + System 2)
  //    Full implementation ported from OpenMOSS/MOSS-ZETA:
  //    - System 1 Fixed-Cadence 200ms Action Packages (6 x 33.3ms chunks = 30Hz)
  //    - System 2 Asynchronous Multimodal Brain (/api/zeta/brain: instruction/memory/think)
  //    - Paired ZETA Minimap Cropper (top 528/720, width 256/1280 -> 128x96 + 512x384)
  //    - actionRuntime.js 2D Polar Radial Stick Normalization (PAUSED_STICK_MIN_RADIUS = 0.30)
  //    - controllerContinuity.js Cross-Package Long-Hold Carry & Delayed Release Bridging
  //    - highFrequencyActionParser.js Compact 6-Chunk Serializer (±x±y±rx±ry c0;...;c5)
  //    - mobilityRecovery.js 6-Chunk Entry-Braked Vehicle & 3-Segment Perpendicular Foot Recovery
  //    - pauseMenuDetector.js Safe Menu/Loading/Death Gating + Closed-Loop Action Verification
  // =========================================================================
  var botEnabled = isAutopilot;
  var botInstalled = false;

  var PAUSED_STICK_MIN_RADIUS = 0.30;
  var PACKAGE_INTERVAL_MS = 200;
  var CHUNKS_PER_PACKAGE = 6;
  var CHUNK_MS = PACKAGE_INTERVAL_MS / CHUNKS_PER_PACKAGE; // 33.33ms (~30Hz)
  var LONG_HOLD_THRESHOLD_CHUNKS = 4;

  var SCENARIO_PROFILES = {
    highway_racer:    { maxSteer: 0.78, baseThrottle: 0.94, driftChance: 0.02, footOnly: false, combatStyle: 'HYBRID_PURSUIT',   driveSec: 16, footSec: 22, preferredWeaponSlot: 3, camSwitchSec: 42, label: 'Lái Chuẩn & Tác Chiến' },
    story_protagonist:{ maxSteer: 0.75, baseThrottle: 0.88, driftChance: 0.02, footOnly: false, combatStyle: 'HEAVY_ARSENAL',    driveSec: 10, footSec: 28, preferredWeaponSlot: 4, camSwitchSec: 36, label: 'Hủy Diệt Hạng Nặng' },
    city_drifter:     { maxSteer: 0.86, baseThrottle: 0.86, driftChance: 0.06, footOnly: false, combatStyle: 'DRIVE_BY_CHAOS',   driveSec: 20, footSec: 16, preferredWeaponSlot: 2, camSwitchSec: 32, label: 'Tuần Tra & Drive-By' },
    foot_explorer:    { maxSteer: 0.78, baseThrottle: 0.84, driftChance: 0.0,  footOnly: true,  combatStyle: 'STREET_RAMPAGE',   driveSec: 0,  footSec: 99, preferredWeaponSlot: 3, camSwitchSec: 34, label: 'Càn Quét Đường Phố' },
    stunt_driver:     { maxSteer: 0.82, baseThrottle: 0.92, driftChance: 0.04, footOnly: false, combatStyle: 'SHOTGUN_BREACH',   driveSec: 12, footSec: 24, preferredWeaponSlot: 5, camSwitchSec: 28, label: 'Đột Kích Shotgun' },
    combat_survivor:  { maxSteer: 0.82, baseThrottle: 0.88, driftChance: 0.02, footOnly: false, combatStyle: 'POLICE_WARFARE',   driveSec: 9,  footSec: 32, preferredWeaponSlot: 4, camSwitchSec: 30, label: 'Sinh Tồn Truy Nã 5★' },
    night_cruiser:    { maxSteer: 0.70, baseThrottle: 0.84, driftChance: 0.01, footOnly: false, combatStyle: 'PRECISION_CRUISE', driveSec: 26, footSec: 18, preferredWeaponSlot: 3, camSwitchSec: 44, label: 'Lái Xe Phố Đêm Chuẩn' },
    chaotic_escape:   { maxSteer: 0.88, baseThrottle: 0.94, driftChance: 0.05, footOnly: false, combatStyle: 'HEAVY_ARSENAL',    driveSec: 10, footSec: 26, preferredWeaponSlot: 6, camSwitchSec: 26, label: 'Nổ Tung & RPG' },
    precision_taxi:   { maxSteer: 0.68, baseThrottle: 0.85, driftChance: 0.0,  footOnly: false, combatStyle: 'PRECISION_CRUISE', driveSec: 28, footSec: 16, preferredWeaponSlot: 3, camSwitchSec: 46, label: 'Tài Xế Đô Thị Mượt' },
    env_tester:       { maxSteer: 0.78, baseThrottle: 0.88, driftChance: 0.03, footOnly: false, combatStyle: 'HYBRID_PURSUIT',   driveSec: 14, footSec: 24, preferredWeaponSlot: 4, camSwitchSec: 34, label: 'Tác Chiến Toàn Diện' }
  };

  var WEAPON_SLOTS = [
    { keyCode: 50, code: 'Digit2', key: '2', name: 'AP PISTOL' },
    { keyCode: 51, code: 'Digit3', key: '3', name: 'SMG' },
    { keyCode: 52, code: 'Digit4', key: '4', name: 'CARBINE RIFLE' },
    { keyCode: 53, code: 'Digit5', key: '5', name: 'SHOTGUN' },
    { keyCode: 55, code: 'Digit7', key: '7', name: 'HEAVY / RPG' }
  ];

  var spawnParamMode = (params.get('mode') || 'sandbox').toLowerCase();
  var startsOnFootInGame = spawnParamMode !== 'vehicle';

  var SCENARIO_KEYS = Object.keys(SCENARIO_PROFILES);
  function getActiveProfile() {
    if (scenarioId && SCENARIO_PROFILES[scenarioId]) return SCENARIO_PROFILES[scenarioId];
    var idx = Math.max(0, (Number(streamId) || 1) - 1) % SCENARIO_KEYS.length;
    return SCENARIO_PROFILES[SCENARIO_KEYS[idx]];
  }

  // ZETA actionRuntime.js: 2D polar normalization guaranteeing stick radius stays >= PAUSED_STICK_MIN_RADIUS (0.30)
  function clampPausedStickRadius(x, y, minRadius) {
    var minR = typeof minRadius === 'number' ? minRadius : PAUSED_STICK_MIN_RADIUS;
    var r = Math.hypot(x, y);
    if (r < 0.04) return { x: 0, y: 0 };
    var clampedR = Math.max(minR, Math.min(1.0, r));
    var scale = clampedR / r;
    return {
      x: Math.max(-1, Math.min(1, x * scale)),
      y: Math.max(-1, Math.min(1, y * scale))
    };
  }

  // ZETA highFrequencyActionParser.js: encode 1 axis [-1..+1] to signed 1-digit quantized string (±0..±9)
  function quantizeAxisToken(val) {
    var q = Math.round(Math.max(-1, Math.min(1, val)) * 9);
    if (q === 0) return '+0';
    return (q > 0 ? '+' : '-') + Math.abs(q);
  }

  function serializeCompactPackage(chunks) {
    if (!chunks || !chunks.length) return '+0+0+0+0 .';
    var parts = [];
    for (var i = 0; i < chunks.length; i++) {
      var c = chunks[i];
      var stickHeader =
        quantizeAxisToken(c.leftStick.x) +
        quantizeAxisToken(c.leftStick.y) +
        quantizeAxisToken(c.rightStick.x) +
        quantizeAxisToken(c.rightStick.y);
      var tokens = [];
      if (c.leftTrigger > 0.25) tokens.push('LT');
      if (c.rightTrigger > 0.25) tokens.push('RT');
      for (var bi = 0; bi < c.buttons.length; bi++) {
        tokens.push(c.buttons[bi]);
      }
      parts.push(stickHeader + (tokens.length ? ':' + tokens.join(',') : ''));
    }
    return parts.join(';').slice(0, 120);
  }

  // ZETA controllerContinuity.js: Track per-control active chunk streaks & bridge holds cleanly across 200ms packages
  function createControllerContinuity() {
    var streaks = {};
    var carriedButtons = {};
    var delayedReleaseTimers = {};

    function computeActiveSet(chunk) {
      var set = {};
      if (chunk.leftTrigger > 0.22) set.LT = true;
      if (chunk.rightTrigger > 0.22) set.RT = true;
      for (var i = 0; i < chunk.buttons.length; i++) {
        set[chunk.buttons[i]] = true;
      }
      return set;
    }

    return {
      streaks: streaks,
      preparePackage: function (chunks) {
        if (!chunks || !chunks.length) return chunks;
        // Carry intersection from previous package's trailing long holds so continuous triggers/aim never dip to 0
        var c0 = chunks[0];
        var nextSet0 = computeActiveSet(c0);
        for (var ctrl in carriedButtons) {
          if (carriedButtons[ctrl] && streaks[ctrl] >= LONG_HOLD_THRESHOLD_CHUNKS) {
            if (ctrl === 'LT' && nextSet0.LT) c0.leftTrigger = Math.max(c0.leftTrigger, 0.85);
            else if (ctrl === 'RT' && nextSet0.RT) c0.rightTrigger = Math.max(c0.rightTrigger, 0.85);
            else if (nextSet0[ctrl] && c0.buttons.indexOf(ctrl) === -1) c0.buttons.push(ctrl);
          }
        }
        return chunks;
      },
      recordChunkExecuted: function (chunk, onDelayedRelease) {
        var active = computeActiveSet(chunk);
        var allKeys = {};
        var k;
        for (k in streaks) allKeys[k] = true;
        for (k in active) allKeys[k] = true;

        for (k in allKeys) {
          if (active[k]) {
            if (delayedReleaseTimers[k]) {
              clearTimeout(delayedReleaseTimers[k]);
              delayedReleaseTimers[k] = null;
            }
            streaks[k] = (streaks[k] || 0) + 1;
            carriedButtons[k] = streaks[k] >= LONG_HOLD_THRESHOLD_CHUNKS;
          } else {
            var prevStreak = streaks[k] || 0;
            streaks[k] = 0;
            carriedButtons[k] = false;
            if (prevStreak >= LONG_HOLD_THRESHOLD_CHUNKS && typeof onDelayedRelease === 'function') {
              (function (ctrlName) {
                delayedReleaseTimers[ctrlName] = setTimeout(function () {
                  delayedReleaseTimers[ctrlName] = null;
                  onDelayedRelease(ctrlName);
                }, 45);
              })(k);
            }
          }
        }
      },
      reset: function () {
        for (var k in delayedReleaseTimers) {
          if (delayedReleaseTimers[k]) clearTimeout(delayedReleaseTimers[k]);
          delayedReleaseTimers[k] = null;
        }
        for (var s in streaks) streaks[s] = 0;
        for (var b in carriedButtons) carriedButtons[b] = false;
      }
    };
  }

  function installAutoPlayBot() {
    if (botInstalled) return;
    botInstalled = true;

    var continuity = createControllerContinuity();

    var ai = {
      version: 'ZETA',
      worldState: {
        playerState: startsOnFootInGame ? 'ON_FOOT_PATROL' : 'IN_VEHICLE',
        vehicleState: startsOnFootInGame ? 'ON_FOOT' : 'UNKNOWN',
        missionState: 'ZETA_DUAL_SYSTEM',
        cameraState: 'FORWARD_VIEW'
      },
      zetaBrain: {
        instruction: startsOnFootInGame
          ? 'Quan sát màn hình trực tiếp, bám đường phố thoáng, tránh tường và tiêu diệt mục tiêu.'
          : 'Lái xe bám đường thoáng, né vật cản và sẵn sàng tác chiến.',
        memory: 'Khởi chạy kết hợp Tech #1 Neural Object Vision + Tech #2 Spatial Grounding + Tech #4 WASM Direct Input Bridge.',
        think: 'Đang nhận diện đường đi, cốt truyện và mục tiêu thực tế.',
        storyPhase: 'FREE_ROAM',
        storyObjective: '',
        recommendedKey: 'NONE',
        tactic: spawnParamMode === 'story' ? 'STORY_OBJECTIVE' : 'POLICE_WARFARE',
        combatPreference: 'RIFLE_BURST',
        speedPolicy: 'CRUISE_SMOOTH',
        aggressionAction: spawnParamMode === 'story' ? 'FOLLOW_STORY' : 'HUNT_SHOOT_PED',
        openRoadX: 0,
        wallAhead: false,
        spatialTargets: [],
        spatialUpdatedAt: 0,
        brainStatus: 'CONNECTING',
        lastError: '',
        latencyMs: 0,
        updatesCount: 0,
        lastTriggerReason: 'boot',
        lastUpdatedAt: 0
      },
      perception: {
        visionSource: 'INIT',
        wallBlockedAhead: false,
        cutsceneDetected: false,
        hasHudHintBox: false,
        hasObjectiveText: false,
        motionScore: 0,
        motionAvg: 0,
        egoFlow: 0,
        egoFlowAvg: 0,
        motionConfidence: 0,
        laneOffset: 0,
        prevLaneOffset: 0,
        roadCurvature: 0,
        bestCorridorDir: 0,
        corridorOpenScore: 0.5,
        leftOpenness: 0.5,
        centerBlocked: 0,
        nearBlocked: 0,
        rightOpenness: 0.5,
        leftLaneFree: false,
        rightLaneFree: false,
        intersectionDetected: false,
        roadConfidence: 0,
        vehBodyScore: 0,
        inVehicleConfidence: 0,
        // Paired 128x96 Minimap Cropper outputs
        waypointBias: 0,
        storyYellowDir: 0,
        storyYellowCount: 0,
        storyBlueDir: 0,
        storyBlueCount: 0,
        minimapRoadDir: 0,
        minimapConfidence: 0,
        enemyRadarDir: 0,
        enemyRadarCount: 0,
        pedRadarDir: 0,
        pedRadarCount: 0,
        policeFlashDetected: false,
        targetOffset: 0,
        targetPitch: 0,
        targetConfidence: 0,
        healthRatio: 1.0,
        wantedLevel: 0,
        damageAlert: false,
        menuOrLoading: false,
        overallConfidence: 0
      },
      navigation: {
        checkpointIndex: 1,
        steps: ['ZETA_OBSERVE', 'SYSTEM1_CADENCE', 'SYSTEM2_STAGE_PLAN', 'ACTION_VERIFY'],
        activeStepIdx: 0,
        verifiedDistanceUnits: 0
      },
      combat: {
        phase: 'STREET_HUNT',
        phaseTicks: 0,     // increments at 200ms package boundary (~5 ticks/sec)
        intentHoldTicks: 0,
        overtakeDir: 0,
        overtakeTicks: 0,
        onFootAssumed: startsOnFootInGame,
        vehEvidenceStreak: 0,
        footEvidenceStreak: 0,
        initialWeaponEquipped: false,
        lastCameraYawDelta: 0,
        wantAim: false,
        wantFire: false,
        wantMelee: false,
        wantReload: false,
        wantWeaponWheel: false,
        aimX: 0,
        aimY: 0,
        burstChunks: 0,
        lockRetapTick: 0,
        weaponSlotIdx: 2,
        weaponName: 'CARBINE RIFLE',
        weaponSwitchCooldown: 4,
        shotsFired: 0,
        engagements: 0,
        sweepPhase: 0
      },
      mode: 'OBSERVING',
      steer: 0,
      throttle: 0,
      brake: 0,
      handbrake: false,
      wantEnterExit: false,
      wantSprint: false,
      wantJumpRoll: false,
      wantCoverOrDuck: false,
      vehicleTransitionCooldown: 0,
      cameraAdjustCooldown: 0,
      stuckPackages: 0,
      // ZETA mobilityRecovery state
      recovery: {
        active: false,
        segmentIdx: 0,
        totalSegments: 2,
        dir: 1,
        strategy: 0,
        attempts: 0,
        needsEntryBrake: false,
        entryBrakeValue: 0,
        lastModeWasDriving: !startsOnFootInGame
      },
      shortTermMemory: [],
      recentPackages: [],
      lastCompactPkg: '+0+0+0+0 .',
      longTermMemory: {
        failedRecoveryDir: 0,
        successfulActions: 0,
        failedActions: 0,
        consecutiveUnverified: 0
      },
      controller: {
        gamepadPolls: 0,
        keysSent: 0,
        lastPollTick: 0,
        hasFocus: false,
        verifiedReactions: 0,
        chunksExecuted: 0,
        packagesExecuted: 0,
        status: 'INITIALIZING'
      },
      activeChunk: {
        leftStick: { x: 0, y: 0 },
        rightStick: { x: 0, y: 0 },
        leftTrigger: 0,
        rightTrigger: 0,
        buttons: []
      }
    };
    window.__GTA_AI_STATE__ = ai;

    // ---------------------------------------------------------------------
    // CONTROLLER LAYER 1: MOSS-ZETA Virtual Xbox 360 Analog Gamepad (2D Polar Clamped)
    // ---------------------------------------------------------------------
    var BUTTON_MAP = {
      A: 0, B: 1, X: 2, Y: 3,
      LB: 4, RB: 5, LT: 6, RT: 7,
      view: 8, menu: 9, L3: 10, R3: 11,
      up: 12, down: 13, left: 14, right: 15
    };

    var nativeGetGamepads = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : null;
    if (nativeGetGamepads) {
      try {
        navigator.getGamepads = function () {
          var realPads = nativeGetGamepads();
          var hasReal = false;
          for (var i = 0; i < realPads.length; i++) {
            if (realPads[i]) { hasReal = true; break; }
          }
          if (hasReal || !botEnabled) return realPads;

          ai.controller.gamepadPolls++;
          var chunk = ai.activeChunk;
          var btns = [];
          for (var b = 0; b < 17; b++) {
            btns.push({ pressed: false, touched: false, value: 0 });
          }
          btns[6] = { pressed: chunk.leftTrigger > 0.08, touched: chunk.leftTrigger > 0.08, value: chunk.leftTrigger };
          btns[7] = { pressed: chunk.rightTrigger > 0.08, touched: chunk.rightTrigger > 0.08, value: chunk.rightTrigger };

          for (var bi = 0; bi < chunk.buttons.length; bi++) {
            var bName = chunk.buttons[bi];
            var idx = BUTTON_MAP[bName];
            if (idx !== undefined && idx >= 0 && idx < 17) {
              btns[idx] = { pressed: true, touched: true, value: 1 };
            }
          }

          return [{
            id: 'Xbox 360 Controller (MOSS-ZETA 30Hz)',
            index: 0,
            connected: true,
            timestamp: performance.now(),
            mapping: 'standard',
            axes: [
              chunk.leftStick.x,
              chunk.leftStick.y,
              chunk.rightStick.x,
              chunk.rightStick.y
            ],
            buttons: btns
          }, null, null, null];
        };
      } catch (e) {}
    }

    // ---------------------------------------------------------------------
    // CONTROLLER LAYER 2: Tech #4 SharedArrayBuffer WasmInputBlock Bridge + DOM Fallback
    // Bypasses browser pointerLock clamping for true 360° infinite camera yaw & combat aim!
    // ---------------------------------------------------------------------
    var WASM_VK_MAP = {
      KeyW: 0x57, KeyA: 0x41, KeyS: 0x53, KeyD: 0x44,
      KeyF: 0x46, KeyR: 0x52, KeyQ: 0x51, KeyE: 0x45, KeyC: 0x43, KeyG: 0x47, KeyX: 0x58, KeyV: 0x56,
      ShiftLeft: 0xA0, Space: 0x20, Enter: 0x0D, Escape: 0x1B, Tab: 0x09,
      ArrowUp: 0x26, ArrowDown: 0x28, ArrowLeft: 0x25, ArrowRight: 0x27,
      Digit1: 0x31, Digit2: 0x32, Digit3: 0x33, Digit4: 0x34, Digit5: 0x35, Digit6: 0x36, Digit7: 0x37, Digit8: 0x38, Digit9: 0x39
    };

    var held = {};
    var pulseTimers = {};
    function fireKey(code, key, keyCode, down) {
      if (!!held[code] === down) return;
      held[code] = down;
      if (down) ai.controller.keysSent++;

      var bridge = window.__ZETA_WASM_BRIDGE__;
      var vk = WASM_VK_MAP[code] || keyCode;
      if (bridge && bridge.connected && vk) {
        bridge.holdFocusAndLock();
        bridge.setKey(vk, down);
        return;
      }

      var evtInit = {
        key: key,
        code: code,
        keyCode: keyCode,
        which: keyCode,
        bubbles: true,
        cancelable: true
      };
      try {
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', evtInit));
      } catch (e) {}
    }

    function tapKey(code, key, keyCode, holdMs) {
      if (pulseTimers[code]) clearTimeout(pulseTimers[code]);
      fireKey(code, key, keyCode, true);
      pulseTimers[code] = setTimeout(function () {
        pulseTimers[code] = null;
        fireKey(code, key, keyCode, false);
      }, holdMs || 55);
    }

    function applyProportionalSteerKeys(steerVal) {
      var mag = Math.abs(steerVal);
      if (mag < 0.14) {
        fireKey('KeyA', 'a', 65, false);
        fireKey('KeyD', 'd', 68, false);
        return;
      }
      var dirRight = steerVal > 0;
      if (dirRight) fireKey('KeyA', 'a', 65, false);
      else fireKey('KeyD', 'd', 68, false);

      var code = dirRight ? 'KeyD' : 'KeyA';
      var k = dirRight ? 'd' : 'a';
      var kc = dirRight ? 68 : 65;

      if (mag >= 0.72) {
        if (pulseTimers[code]) { clearTimeout(pulseTimers[code]); pulseTimers[code] = null; }
        fireKey(code, k, kc, true);
      } else {
        var holdMs = Math.round(12 + ((mag - 0.14) / 0.58) * 16);
        tapKey(code, k, kc, holdMs);
      }
    }

    var mouseButtonsHeld = { 0: false, 2: false };
    function setMouseButton(btn, down) {
      if (!!mouseButtonsHeld[btn] === down) return;
      mouseButtonsHeld[btn] = down;

      var bridge = window.__ZETA_WASM_BRIDGE__;
      if (bridge && bridge.connected) {
        // homepage.html mapping: BTN bit 1<<0 for LMB (btn 0), 1<<1 for RMB (btn 2)
        var maskBit = btn === 0 ? 1 : (btn === 2 ? 2 : 4);
        bridge.setMouseButtonMask(maskBit, down);
        return;
      }

      var canvas = window.__GTA_CANVAS__ || document.querySelector('canvas');
      if (!canvas) return;
      try {
        var ev = new MouseEvent(down ? 'mousedown' : 'mouseup', {
          button: btn,
          buttons: (mouseButtonsHeld[0] ? 1 : 0) | (mouseButtonsHeld[2] ? 2 : 0),
          bubbles: true,
          cancelable: true
        });
        if (down) {
          window.__ZETA_SYNTHETIC_MOUSE__ = true;
          try {
            canvas.dispatchEvent(ev);
          } finally {
            window.__ZETA_SYNTHETIC_MOUSE__ = false;
          }
        } else {
          window.dispatchEvent(ev);
        }
      } catch (e) {}
    }

    var virtMouseX = 640;
    var virtMouseY = 360;
    function moveAimMouse(dx, dy) {
      if (Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) {
        ai.combat.lastCameraYawDelta = 0;
        return;
      }
      ai.combat.lastCameraYawDelta = dx;

      // Direct Tech #4 WasmInputBlock injection -> true infinite 360° camera rotation without browser pointerLock!
      var bridge = window.__ZETA_WASM_BRIDGE__;
      if (bridge && bridge.connected) {
        bridge.addMouseDelta(dx, dy);
        return;
      }

      var canvas = window.__GTA_CANVAS__ || document.querySelector('canvas');
      var w = (canvas && canvas.clientWidth) || window.innerWidth || 1280;
      var h = (canvas && canvas.clientHeight) || window.innerHeight || 720;
      virtMouseX = ((virtMouseX + dx - 20 + (w - 40)) % Math.max(40, w - 40)) + 20;
      virtMouseY = Math.max(40, Math.min(h - 40, virtMouseY + dy));
      try {
        if (typeof window.__ZETA_DISPATCH_MOUSE_MOVE__ === 'function') {
          window.__ZETA_DISPATCH_MOUSE_MOVE__(virtMouseX, virtMouseY, dx, dy);
        } else {
          window.__ZETA_SYNTHETIC_MOUSE__ = true;
          window.dispatchEvent(new MouseEvent('mousemove', {
            clientX: virtMouseX,
            clientY: virtMouseY,
            movementX: Math.round(dx),
            movementY: Math.round(dy),
            bubbles: true
          }));
        }
      } catch (e) {} finally {
        window.__ZETA_SYNTHETIC_MOUSE__ = false;
      }
    }

    function scrollWeaponWheel(notches) {
      try {
        window.dispatchEvent(new WheelEvent('wheel', {
          deltaY: notches * -100,
          deltaMode: 0,
          bubbles: true,
          cancelable: true
        }));
      } catch (e) {}
    }

    function releaseAllKeys() {
      fireKey('KeyW', 'w', 87, false);
      fireKey('KeyS', 's', 83, false);
      fireKey('KeyA', 'a', 65, false);
      fireKey('KeyD', 'd', 68, false);
      fireKey('ShiftLeft', 'Shift', 16, false);
      fireKey('Space', ' ', 32, false);
      fireKey('KeyF', 'f', 70, false);
      fireKey('KeyQ', 'q', 81, false);
      fireKey('KeyR', 'r', 82, false);
      setMouseButton(0, false);
      setMouseButton(2, false);
      if (window.__ZETA_WASM_BRIDGE__ && window.__ZETA_WASM_BRIDGE__.connected) {
        window.__ZETA_WASM_BRIDGE__.clearAllInputs();
      }
      continuity.reset();
    }

    // ---------------------------------------------------------------------
    // VISUAL PERCEPTION ENGINE:
    //   1) 96x54 Full-Frame Motion (3-frame buffer) + Trapezoid Road ROI
    //   2) ZETA Paired Minimap Cropper (top 528/720, width 256/1280) -> 128x96 Pixel Radar
    //   3) On-Demand 512px Paired JPEG Encoder for System 2 Multimodal Brain
    // ---------------------------------------------------------------------
    var VW = 96;
    var VH = 54;
    var visionCanvas = document.createElement('canvas');
    visionCanvas.width = VW;
    visionCanvas.height = VH;
    var visionCtx = visionCanvas.getContext('2d', { willReadFrequently: true });

    var MW = 128;
    var MH = 96;
    var minimapCanvas = document.createElement('canvas');
    minimapCanvas.width = MW;
    minimapCanvas.height = MH;
    var minimapCtx = minimapCanvas.getContext('2d', { willReadFrequently: true });

    // Dedicated System 2 Brain export canvases (lazily updated only when calling /api/zeta/brain)
    var brainFullCanvas = document.createElement('canvas');
    brainFullCanvas.width = 512;
    brainFullCanvas.height = 288;
    var brainFullCtx = brainFullCanvas.getContext('2d');

    var brainMapCanvas = document.createElement('canvas');
    brainMapCanvas.width = 256;
    brainMapCanvas.height = 192;
    var brainMapCtx = brainMapCanvas.getContext('2d');

    var frameT0 = new Uint8Array(VW * VH);
    var frameT1 = new Uint8Array(VW * VH);
    var frameT2 = new Uint8Array(VW * VH);
    var frameStage = 0;
    var motionLog = new Float32Array(24);
    var motionLogIdx = 0;
    var motionLogCount = 0;
    var hiddenVideo = null;
    var preferVideoOverCanvas = false;
    var lastCamAdjustMs = Date.now();
    var pendingVerifyAction = null;

    function ensureHiddenVideo() {
      if (!hiddenVideo && window.__GTA_STREAM__) {
        hiddenVideo = document.createElement('video');
        hiddenVideo.muted = true;
        hiddenVideo.playsInline = true;
        hiddenVideo.autoplay = true;
        hiddenVideo.srcObject = window.__GTA_STREAM__;
        hiddenVideo.play().catch(function () {});
      }
      if (hiddenVideo && hiddenVideo.readyState >= 2 && hiddenVideo.videoWidth > 0) {
        return hiddenVideo;
      }
      return null;
    }

    function checkLoadingCurtain() {
      var loadingEl = document.getElementById('loading');
      if (!loadingEl || loadingEl.classList.contains('done')) return false;
      if (botEnabled) {
        var modesEl = document.getElementById('modes');
        if (modesEl && modesEl.classList.contains('ask')) {
          var sandboxBtn = modesEl.querySelector('button[data-act="sandbox"]:not(:disabled):not([hidden])');
          var map5Btn = modesEl.querySelector('button[data-act="map5"]:not(:disabled):not([hidden])');
          if (sandboxBtn) sandboxBtn.click();
          else if (map5Btn) map5Btn.click();
        }
      }
      return true;
    }

    function ensureVisionSource() {
      if (zetaTapFrames > 0 && Date.now() - lastZetaTapMs < 4000) {
        return zetaTapCanvas;
      }
      var vid = ensureHiddenVideo();
      if (preferVideoOverCanvas && vid) {
        return vid;
      }
      var canvas = window.__GTA_CANVAS__ || document.querySelector('canvas');
      if (canvas && canvas.width >= 160 && canvas.height >= 120) {
        return canvas;
      }
      if (vid) return vid;
      return null;
    }

    function getSourceDimensions(src) {
      if (!src) return { w: 0, h: 0 };
      if (src.videoWidth && src.videoHeight) return { w: src.videoWidth, h: src.videoHeight };
      return { w: src.width || 0, h: src.height || 0 };
    }

    // Exact MOSS-ZETA policyMinimap.js geometry:
    // left = 0, top = round(height * 528 / 720), width = round(width * 256 / 1280), height = height - top
    function getZetaMinimapCropRect(srcW, srcH) {
      var top = Math.max(0, Math.round((srcH * 528) / 720));
      var cropW = Math.max(16, Math.round((srcW * 256) / 1280));
      var cropH = Math.max(16, srcH - top);
      return { sx: 0, sy: top, sw: Math.min(srcW, cropW), sh: cropH };
    }

    var flowLog = new Float32Array(18);
    var flowLogIdx = 0;
    var flowLogCount = 0;

    function observeScreen() {
      if (!visionCtx || !minimapCtx) return false;
      if (checkLoadingCurtain()) {
        ai.perception.menuOrLoading = true;
        ai.perception.visionSource = zetaTapFrames > 0 ? 'LOADING_SHADERS' : 'LOADING_SCREEN';
        ai.perception.overallConfidence = 0.1;
        return false;
      }

      var src = ensureVisionSource();
      var dims = getSourceDimensions(src);
      if (!src || dims.w <= 0 || dims.h <= 0) {
        ai.perception.overallConfidence = 0;
        ai.perception.visionSource = 'NO_SOURCE';
        ai.perception.menuOrLoading = true;
        return false;
      }

      try {
        visionCtx.drawImage(src, 0, 0, VW, VH);
        var data = visionCtx.getImageData(0, 0, VW, VH).data;

        var sampleSum = 0;
        for (var s = 0; s < data.length; s += 48) {
          sampleSum += data[s] + data[s + 1] + data[s + 2];
        }
        if (sampleSum < 12 && src !== zetaTapCanvas) {
          var vidFallback = ensureHiddenVideo();
          if (vidFallback && vidFallback !== src) {
            visionCtx.drawImage(vidFallback, 0, 0, VW, VH);
            var vidData = visionCtx.getImageData(0, 0, VW, VH).data;
            var vidSum = 0;
            for (var vs = 0; vs < vidData.length; vs += 48) {
              vidSum += vidData[vs] + vidData[vs + 1] + vidData[vs + 2];
            }
            if (vidSum >= 12) {
              preferVideoOverCanvas = true;
              src = vidFallback;
              dims = getSourceDimensions(src);
              data = vidData;
              sampleSum = vidSum;
            }
          }
        }
        ai.perception.visionSource = src === zetaTapCanvas
          ? (sampleSum < 12 ? 'WGPU_BLACK' : 'WGPU_TAP')
          : sampleSum < 12 && !preferVideoOverCanvas
          ? 'BLACK_FRAME'
          : (src === hiddenVideo ? 'VIDEO_STREAM' : 'CANVAS');

        if (sampleSum < 12) {
          ai.perception.menuOrLoading = true;
          ai.perception.overallConfidence = 0;
          return false;
        }

        // Exact ZETA Paired Minimap Crop into 128x96 analyzer
        var mRect = getZetaMinimapCropRect(dims.w, dims.h);
        minimapCtx.drawImage(src, mRect.sx, mRect.sy, mRect.sw, mRect.sh, 0, 0, MW, MH);
        var mData = minimapCtx.getImageData(0, 0, MW, MH).data;

        // Rotate 3-frame luma buffers
        var tmp = frameT0;
        frameT0 = frameT1;
        frameT1 = frameT2;
        frameT2 = tmp;

        var lumaSum = 0;
        var lumaSqSum = 0;
        var totalPix = VW * VH;
        for (var i = 0; i < totalPix; i++) {
          var p4 = i << 2;
          var luma = (data[p4] * 77 + data[p4 + 1] * 150 + data[p4 + 2] * 29) >> 8;
          frameT2[i] = luma;
          lumaSum += luma;
          lumaSqSum += luma * luma;
        }

        if (frameStage < 2) {
          frameStage++;
          frameT0.set(frameT2);
          frameT1.set(frameT2);
          ai.perception.overallConfidence = 0.35;
          ai.perception.menuOrLoading = false;
          return false;
        }

        var meanLuma = lumaSum / totalPix;
        var variance = Math.max(0, lumaSqSum / totalPix - meanLuma * meanLuma);

        // Dark loading / uniform fade check
        var centerSum = 0;
        for (var cy = 20; cy <= 34; cy += 2) {
          for (var cx = 36; cx <= 60; cx += 4) {
            centerSum += frameT2[cy * VW + cx];
          }
        }
        ai.perception.menuOrLoading = meanLuma < 6 || variance < 20 || (centerSum / 56 < 5);

        // -----------------------------------------------------------------
        // 1. EGO PROGRESS OPTICAL FLOW (peripheral left/right + upper sky, excluding own body box)
        //    Prevents "running in place against a wall" from registering as real movement!
        // -----------------------------------------------------------------
        var periphDiff = 0, periphCount = 0;
        var totalDiff = 0, totalDiffCount = 0;
        for (var y = 8; y <= 43; y++) {
          var rowOff = y * VW;
          for (var x = 4; x <= 91; x++) {
            if (y >= 39 && x <= 21) continue; // skip minimap corner
            var idx = rowOff + x;
            var dl = Math.abs(frameT2[idx] - frameT0[idx]);
            totalDiff += dl;
            totalDiffCount++;
            var inSelfBodyBox = x >= 35 && x <= 60 && y >= 24 && y <= 50;
            if (!inSelfBodyBox && (x <= 24 || x >= 71 || y <= 17)) {
              if (dl > 10) periphDiff += dl;
              periphCount++;
            }
          }
        }

        var instantMotion = totalDiffCount > 0 ? (totalDiff / (totalDiffCount * 255)) : 0;
        var instantEgoFlow = periphCount > 0 ? (periphDiff / (periphCount * 255)) : instantMotion;

        ai.perception.motionScore = instantMotion;
        motionLog[motionLogIdx] = instantMotion;
        motionLogIdx = (motionLogIdx + 1) % 24;
        if (motionLogCount < 24) motionLogCount++;
        var mSum = 0;
        for (var mi = 0; mi < motionLogCount; mi++) mSum += motionLog[mi];
        ai.perception.motionAvg = motionLogCount > 0 ? (mSum / motionLogCount) : instantMotion;

        ai.perception.egoFlow = instantEgoFlow;
        flowLog[flowLogIdx] = instantEgoFlow;
        flowLogIdx = (flowLogIdx + 1) % 18;
        if (flowLogCount < 18) flowLogCount++;
        var fSum = 0;
        for (var fi = 0; fi < flowLogCount; fi++) fSum += flowLog[fi];
        ai.perception.egoFlowAvg = flowLogCount > 0 ? (fSum / flowLogCount) : instantEgoFlow;
        ai.perception.motionConfidence = ai.perception.menuOrLoading ? 0.2 : 0.94;

        // -----------------------------------------------------------------
        // 2. 7-COLUMN CORRIDOR + WALL-CONTINUITY + ASPHALT ROAD DETECTOR
        //    Distinguishes real open streets from walls/buildings blocking the camera!
        // -----------------------------------------------------------------
        var colOpen = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
        var colBlocked = [0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4];
        var colW = 12; // 7 columns x 12px = 84px (x = 6..89)

        for (var c = 0; c < 7; c++) {
          var cx0 = 6 + c * colW;
          var cx1 = cx0 + colW - 1;
          var upLuma = 0, upR = 0, upG = 0, upB = 0, upN = 0;
          var eyeLuma = 0, eyeR = 0, eyeG = 0, eyeB = 0, eyeVertEdge = 0, eyeHorizEdge = 0, eyeN = 0;
          var flrLuma = 0, flrR = 0, flrG = 0, flrB = 0, flrRoadPix = 0, flrEdge = 0, flrN = 0;

          for (var cy2 = 10; cy2 <= 48; cy2++) {
            var rOff2 = cy2 * VW;
            for (var cx2 = cx0; cx2 <= cx1; cx2++) {
              if (cy2 >= 39 && cx2 <= 21) continue; // skip minimap overlay
              var pidx = rOff2 + cx2;
              var pcol = pidx << 2;
              var pr = data[pcol], pg = data[pcol + 1], pb = data[pcol + 2];
              var pl = frameT2[pidx];
              var gx = Math.abs(pl - frameT2[pidx - 1]);
              var gy = Math.abs(pl - frameT2[pidx - VW]);

              if (cy2 <= 21) {
                upLuma += pl; upR += pr; upG += pg; upB += pb; upN++;
              } else if (cy2 <= 35) {
                eyeLuma += pl; eyeR += pr; eyeG += pg; eyeB += pb;
                eyeVertEdge += gx; eyeHorizEdge += gy;
                eyeN++;
              } else {
                flrLuma += pl; flrR += pr; flrG += pg; flrB += pb;
                flrEdge += gx + gy;
                var psat = Math.max(pr, pg, pb) - Math.min(pr, pg, pb);
                if (psat < 36 && pl >= 16 && pl <= 155 && (gx + gy) < 34) {
                  flrRoadPix++;
                }
                flrN++;
              }
            }
          }

          var uL = upN > 0 ? upLuma / upN : 80;
          var eL = eyeN > 0 ? eyeLuma / eyeN : 80;
          var fL = flrN > 0 ? flrLuma / flrN : 80;
          var uToE = upN && eyeN ? (Math.abs(upR / upN - eyeR / eyeN) + Math.abs(upG / upN - eyeG / eyeN) + Math.abs(upB / upN - eyeB / eyeN)) / 3 : 20;
          var eToF = eyeN && flrN ? (Math.abs(eyeR / eyeN - flrR / flrN) + Math.abs(eyeG / eyeN - flrG / flrN) + Math.abs(eyeB / eyeN - flrB / flrN)) / 3 : 20;

          // Wall filling screen height has low color break between upper, eye-level, and floor OR strong vertical structural edges
          var wallContinuity = Math.max(0, Math.min(1, 1 - (uToE * 0.45 + eToF * 0.55) / 28));
          var roadFloorRatio = flrN > 0 ? flrRoadPix / flrN : 0.3;
          var eyeClutter = eyeN > 0 ? Math.min(1, (eyeVertEdge * 1.15 + eyeHorizEdge * 0.65) / (eyeN * 34)) : 0.4;
          var floorRoughness = flrN > 0 ? Math.min(1, flrEdge / (flrN * 36)) : 0.4;
          var skyHorizonBonus = (uL > fL + 16 && uToE > 14) ? 0.24 : 0;

          var blk = Math.max(0, Math.min(1,
            wallContinuity * 0.46 +
            eyeClutter * 0.34 +
            (1 - roadFloorRatio) * 0.30 +
            floorRoughness * 0.14 -
            skyHorizonBonus
          ));
          var opn = Math.max(0, Math.min(1,
            (1 - blk) * 0.58 +
            roadFloorRatio * 0.32 +
            skyHorizonBonus * 0.70
          ));

          colBlocked[c] = blk;
          colOpen[c] = opn;
        }

        // Corridor smoothing + best open steering vector
        var bestCol = 3;
        var bestColScore = -1;
        for (var sc = 0; sc < 7; sc++) {
          var sm = colOpen[sc] * 0.55 +
            (sc > 0 ? colOpen[sc - 1] * 0.225 : colOpen[sc] * 0.225) +
            (sc < 6 ? colOpen[sc + 1] * 0.225 : colOpen[sc] * 0.225);
          // Slight preference for forward center unless side is clearly clearer
          if (sc === 3) sm += 0.04;
          if (sm > bestColScore) {
            bestColScore = sm;
            bestCol = sc;
          }
        }

        var leftOpen = (colOpen[0] + colOpen[1] + colOpen[2]) / 3;
        var rightOpen = (colOpen[4] + colOpen[5] + colOpen[6]) / 3;
        var centerBlk = Math.max(colBlocked[3], (colBlocked[2] + colBlocked[3] + colBlocked[4]) / 3);
        var nearBlk = Math.max(centerBlk, (colBlocked[2] + colBlocked[4]) * 0.5);

        ai.perception.leftOpenness = Number(leftOpen.toFixed(3));
        ai.perception.rightOpenness = Number(rightOpen.toFixed(3));
        ai.perception.centerBlocked = Number(centerBlk.toFixed(3));
        ai.perception.nearBlocked = Number(nearBlk.toFixed(3));
        ai.perception.corridorOpenScore = Number(bestColScore.toFixed(3));
        ai.perception.bestCorridorDir = Number((((bestCol - 3) / 3) * 0.92).toFixed(3));

        // -----------------------------------------------------------------
        // 3. REAL ROAD CENTERLINE & CURVATURE SCAN (y: 33..49 asphalt centroid)
        // -----------------------------------------------------------------
        var bandCenter = [0, 0, 0];
        var bandValid = [false, false, false];
        var bands = [
          { y0: 44, y1: 49, halfSpan: 38 },
          { y0: 38, y1: 43, halfSpan: 30 },
          { y0: 32, y1: 37, halfSpan: 22 }
        ];
        var midCenterX = VW * 0.5;
        for (var bi = 0; bi < 3; bi++) {
          var bSpec = bands[bi];
          var xStart = Math.max(6, Math.round(midCenterX - bSpec.halfSpan));
          var xEnd = Math.min(VW - 7, Math.round(midCenterX + bSpec.halfSpan));
          var dwX = 0, dwSum = 0;
          for (var ry = bSpec.y0; ry <= bSpec.y1; ry++) {
            var rOff = ry * VW;
            for (var rx = xStart; rx <= xEnd; rx++) {
              if (ry >= 39 && rx <= 21) continue;
              var cIdx = rOff + rx;
              var gx2 = Math.abs(frameT2[cIdx] - frameT2[cIdx - 1]);
              var gy2 = Math.abs(frameT2[cIdx] - frameT2[cIdx - VW]);
              var grad2 = gx2 + gy2;
              var pCol2 = cIdx << 2;
              var rr2 = data[pCol2], gg2 = data[pCol2 + 1], bb2 = data[pCol2 + 2];
              var sat2 = Math.max(rr2, gg2, bb2) - Math.min(rr2, gg2, bb2);
              // Only count as road if the column isn't flagged as a continuous wall
              var colIdx = Math.min(6, Math.max(0, Math.floor((rx - 6) / colW)));
              if (grad2 < 30 && sat2 < 36 && frameT2[cIdx] >= 16 && frameT2[cIdx] <= 155 && colBlocked[colIdx] < 0.62) {
                var wgt = (34 - grad2) * 0.04;
                dwX += rx * wgt;
                dwSum += wgt;
              }
            }
          }
          if (dwSum > 0.6) {
            bandCenter[bi] = ((dwX / dwSum) - midCenterX) / bSpec.halfSpan;
            bandValid[bi] = true;
          }
        }

        var nearCx = bandValid[0] ? bandCenter[0] : (bandValid[1] ? bandCenter[1] : ai.perception.bestCorridorDir);
        var midCx = bandValid[1] ? bandCenter[1] : nearCx;
        var farCx = bandValid[2] ? bandCenter[2] : midCx;

        ai.perception.prevLaneOffset = ai.perception.laneOffset;
        ai.perception.laneOffset = Math.max(-0.95, Math.min(0.95, nearCx * 0.45 + midCx * 0.55));
        ai.perception.roadCurvature = Math.max(-0.95, Math.min(0.95, farCx - nearCx));
        ai.perception.leftLaneFree = leftOpen > 0.56 && leftOpen > rightOpen - 0.06;
        ai.perception.rightLaneFree = rightOpen > 0.56 && rightOpen >= leftOpen - 0.06;
        ai.perception.intersectionDetected = leftOpen > 0.62 && rightOpen > 0.62 && centerBlk < 0.45;

        // Cutscene letterbox bars + top-left HUD hint box + bottom-center mission objective text detector
        var topBarLuma = 0, botBarLuma = 0, topBarN = 0, botBarN = 0;
        for (var lx = 10; lx < VW - 10; lx += 3) {
          topBarLuma += frameT2[lx] + frameT2[VW * 2 + lx];
          topBarN += 2;
          botBarLuma += frameT2[(VH - 2) * VW + lx] + frameT2[(VH - 4) * VW + lx];
          botBarN += 2;
        }
        var avgTopBar = topBarN > 0 ? topBarLuma / topBarN : 50;
        var avgBotBar = botBarN > 0 ? botBarLuma / botBarN : 50;
        ai.perception.cutsceneDetected = !ai.perception.menuOrLoading && avgTopBar < 9 && avgBotBar < 9 && variance > 35;

        var hintDark = 0, hintBright = 0;
        for (var hx2 = 3; hx2 <= 24; hx2 += 2) {
          for (var hy2 = 3; hy2 <= 11; hy2 += 2) {
            var hl = frameT2[hy2 * VW + hx2];
            if (hl < 22) hintDark++;
            else if (hl > 185) hintBright++;
          }
        }
        ai.perception.hasHudHintBox = hintDark >= 18 && hintBright >= 2;

        var objSubPix = 0;
        for (var ox = 22; ox <= 74; ox += 2) {
          for (var oy = 46; oy <= 50; oy += 2) {
            var op = (oy * VW + ox) << 2;
            var or2 = data[op], og2 = data[op + 1], ob2 = data[op + 2];
            if ((or2 > 205 && og2 > 180 && ob2 < 105) || (or2 > 225 && og2 > 225 && ob2 > 225)) objSubPix++;
          }
        }
        ai.perception.hasObjectiveText = objSubPix >= 3;

        var validBands = (bandValid[0] ? 1 : 0) + (bandValid[1] ? 1 : 0) + (bandValid[2] ? 1 : 0);
        ai.perception.roadConfidence = ai.perception.menuOrLoading
          ? 0.15
          : Math.min(0.97, 0.36 + validBands * 0.14 + (1 - centerBlk) * 0.20);

        // Strict physically-grounded wall check: never falsely flag shaded streets when egoFlowAvg shows smooth forward movement
        var movingSmoothly = ai.perception.egoFlowAvg >= 0.011 && !ai.recovery.active;
        ai.perception.wallBlockedAhead = !ai.perception.menuOrLoading && !ai.perception.cutsceneDetected && (
          (!movingSmoothly && (colBlocked[3] > 0.72 || centerBlk > 0.70)) ||
          (validBands === 0 && bestColScore < 0.34 && !movingSmoothly) ||
          ai.stuckPackages >= 3
        );

        // -----------------------------------------------------------------
        // 4. VISUAL VEHICLE BODY vs ON-FOOT SELF-DETECTION (Bottom-Center Signature)
        // -----------------------------------------------------------------
        var vehWidePix = 0, vehWideTotal = 0;
        for (var vy = 37; vy <= 50; vy += 2) {
          for (var vx = 28; vx <= 68; vx += 2) {
            var vp = (vy * VW + vx) << 2;
            var vr = data[vp], vg = data[vp + 1], vb = data[vp + 2];
            var vl = frameT2[vy * VW + vx];
            var vsat = Math.max(vr, vg, vb) - Math.min(vr, vg, vb);
            if ((vl < 75 || vsat > 48) && Math.abs(vl - frameT2[vy * VW + vx - 2]) < 16) vehWidePix++;
            vehWideTotal++;
          }
        }
        var vehScore = vehWideTotal > 0 ? vehWidePix / vehWideTotal : 0;
        ai.perception.vehBodyScore = Number(vehScore.toFixed(2));
        if (vehScore > 0.68 && Math.abs(ai.combat.lastCameraYawDelta) < 2) {
          ai.combat.vehEvidenceStreak++;
          ai.combat.footEvidenceStreak = 0;
          if (ai.combat.vehEvidenceStreak >= 18 && ai.vehicleTransitionCooldown === 0) {
            ai.combat.onFootAssumed = false;
          }
        } else if (vehScore < 0.42) {
          ai.combat.footEvidenceStreak++;
          ai.combat.vehEvidenceStreak = 0;
        }

        // -----------------------------------------------------------------
        // 5. DEDICATED 128x96 ZETA PAIRED MINIMAP: ROADS + STORY BLIPS + ENEMIES + HEALTH
        // -----------------------------------------------------------------
        var wpWeightedX = 0, wpPixels = 0;
        var storyYellowX = 0, storyYellowN = 0;
        var storyBlueX = 0, storyBlueN = 0;
        var mapRoadX = 0, mapRoadN = 0;
        var enemyWeightedX = 0, enemyBlips = 0, policeBlue = 0;
        var pedWeightedX = 0, pedBlips = 0;
        var healthGreenPix = 0, healthRedPix = 0;
        var radarCenterX = MW * 0.5;

        for (var my = 8; my < MH - 14; my += 2) {
          for (var mx = 10; mx < MW - 10; mx += 2) {
            var mp = (my * MW + mx) * 4;
            var mr = mData[mp], mg = mData[mp + 1], mb = mData[mp + 2];
            var msat = Math.max(mr, mg, mb) - Math.min(mr, mg, mb);
            var mluma = (mr * 77 + mg * 150 + mb * 29) >> 8;
            var dxNorm = (mx - radarCenterX) / (MW * 0.42);

            // Road surface ahead of player arrow on minimap (y: 10..46)
            if (my <= 48 && msat < 22 && mluma >= 84 && mluma <= 185) {
              mapRoadN++;
              mapRoadX += dxNorm;
            }
            // Purple GPS route polyline
            if (mr > 142 && mb > 142 && mg < 120) {
              wpPixels++;
              wpWeightedX += dxNorm;
            }
            // Yellow Story Mission Objective / Route
            if (mr > 195 && mg > 165 && mb < 85) {
              storyYellowN++;
              storyYellowX += dxNorm;
              wpPixels++;
              wpWeightedX += dxNorm;
            }
            // Cyan/Blue Ally or Mission Vehicle Blip
            if (mb > 185 && mg > 125 && mr < 85) {
              storyBlueN++;
              storyBlueX += dxNorm;
            }
            // Hostile red dot / police red-blue cones
            if (mr > 165 && mg < 85 && mb < 85) {
              enemyBlips++;
              enemyWeightedX += dxNorm;
            } else if (mb > 165 && mr < 105 && mg < 155) {
              policeBlue++;
              enemyWeightedX += dxNorm;
            } else if (mr > 205 && mg > 205 && mb > 205 && (mx < 56 || mx > 72 || my < 40)) {
              pedBlips++;
              pedWeightedX += dxNorm;
            }
          }
        }
        // Health bar along bottom strip of minimap crop
        for (var hy = MH - 12; hy < MH - 2; hy += 2) {
          for (var hx = 10; hx < 64; hx += 2) {
            var hp = (hy * MW + hx) * 4;
            var hr = mData[hp], hg = mData[hp + 1], hb = mData[hp + 2];
            if (hg > 135 && hr < 110 && hb < 110) healthGreenPix++;
            else if (hr > 165 && hg < 85 && hb < 85) healthRedPix++;
          }
        }

        ai.perception.waypointBias = wpPixels > 2
          ? Math.max(-0.75, Math.min(0.75, (wpWeightedX / wpPixels) * 0.90))
          : 0;
        ai.perception.storyYellowCount = storyYellowN;
        ai.perception.storyYellowDir = storyYellowN > 1
          ? Math.max(-0.90, Math.min(0.90, (storyYellowX / storyYellowN) * 1.15))
          : 0;
        ai.perception.storyBlueCount = storyBlueN;
        ai.perception.storyBlueDir = storyBlueN > 1
          ? Math.max(-0.90, Math.min(0.90, (storyBlueX / storyBlueN) * 1.15))
          : 0;
        ai.perception.minimapRoadDir = mapRoadN > 8
          ? Math.max(-0.80, Math.min(0.80, (mapRoadX / mapRoadN) * 1.1))
          : 0;
        ai.perception.minimapConfidence = (wpPixels > 2 || mapRoadN > 12 || storyYellowN > 1) ? 0.85 : 0.42;
        ai.perception.enemyRadarCount = Math.round((enemyBlips + policeBlue) * 0.4);
        ai.perception.enemyRadarDir = (enemyBlips + policeBlue) > 0
          ? Math.max(-0.95, Math.min(0.95, (enemyWeightedX / (enemyBlips + policeBlue)) * 1.2))
          : 0;
        ai.perception.pedRadarCount = Math.min(8, Math.round(pedBlips * 0.45));
        ai.perception.pedRadarDir = pedBlips > 0
          ? Math.max(-0.92, Math.min(0.92, (pedWeightedX / pedBlips) * 1.15))
          : 0;
        ai.perception.policeFlashDetected = policeBlue >= 3 && storyBlueN < 6;
        ai.perception.healthRatio = (healthGreenPix + healthRedPix) > 0
          ? healthGreenPix / (healthGreenPix + healthRedPix)
          : (ai.perception.damageAlert ? 0.45 : 0.92);

        // -----------------------------------------------------------------
        // 6. VISUAL TARGET DETECTOR (Human/Vehicle Foreground Silhouettes + Localized Motion)
        //    Works even when camera is rotating or target stands still!
        // -----------------------------------------------------------------
        var steadyCamera = Math.abs(ai.combat.lastCameraYawDelta) < 2.2;
        var tgtScores = new Float32Array(13); // 13 vertical aim strips across x=14..85
        var tgtPitchAccum = 0, tgtPitchWeight = 0;

        for (var ts = 0; ts < 13; ts++) {
          var sx0 = 14 + ts * 5;
          var score = 0;
          // Exclude player's own shoulder offset on left-of-center (x ~ 35..44) when on foot
          var isOwnShoulder = ai.combat.onFootAssumed && sx0 >= 34 && sx0 <= 43;
          if (isOwnShoulder) continue;

          for (var ty = 17; ty <= 37; ty += 2) {
            var tidx = ty * VW + sx0;
            var tp = tidx << 2;
            var tr = data[tp], tg = data[tp + 1], tb = data[tp + 2];
            var tl = frameT2[tidx];
            // Foreground contrast against horizontal background neighbors (±6px)
            var leftBg = frameT2[Math.max(0, tidx - 6)];
            var rightBg = frameT2[Math.min(totalPix - 1, tidx + 6)];
            var localContrast = Math.abs(tl - (leftBg + rightBg) * 0.5);
            if (localContrast > 20) score += 0.55;
            // Vehicle taillights / police flashes / bright skin & clothes
            if ((tr > 175 && tg < 80 && tb < 80) || (tb > 175 && tr < 100)) score += 1.4;
            if (steadyCamera) {
              var dlT = Math.abs(tl - frameT0[tidx]);
              if (dlT > 18) score += 1.6;
            }
            if (localContrast > 20 || (steadyCamera && Math.abs(tl - frameT0[tidx]) > 18)) {
              // Crosshair sits at y ~ 25..27 (mid-frame = 0)
              tgtPitchAccum += ((ty - 26) / 14);
              tgtPitchWeight++;
            }
          }
          // Penalize strip if its column is solidly a wall
          var colForStrip = Math.min(6, Math.max(0, Math.floor((sx0 - 6) / colW)));
          if (colBlocked[colForStrip] > 0.68) score *= 0.25;
          tgtScores[ts] = score;
        }

        var bestTs = 6;
        var bestTsScore = 0;
        for (var ts2 = 0; ts2 < 13; ts2++) {
          if (tgtScores[ts2] > bestTsScore) {
            bestTsScore = tgtScores[ts2];
            bestTs = ts2;
          }
        }
        var visTargetOffset = bestTsScore >= 2.2 ? ((bestTs - 6) / 6) * 0.85 : 0;
        var visTargetConf = Math.min(0.95, bestTsScore / 7.5);
        // Fuse with minimap radar direction if no close visual silhouette dominates
        if (visTargetConf < 0.22 && (ai.perception.enemyRadarCount > 0 || ai.perception.pedRadarCount > 0)) {
          ai.perception.targetOffset = ai.perception.enemyRadarCount > 0 ? ai.perception.enemyRadarDir : ai.perception.pedRadarDir;
          ai.perception.targetConfidence = ai.perception.enemyRadarCount > 0 ? 0.65 : 0.42;
          ai.perception.targetPitch = 0;
        } else {
          ai.perception.targetOffset = visTargetOffset;
          ai.perception.targetConfidence = visTargetConf;
          ai.perception.targetPitch = tgtPitchWeight > 0 ? Math.max(-0.45, Math.min(0.45, tgtPitchAccum / tgtPitchWeight)) : 0;
        }

        // 7. Wanted Level Stars ROI (top-right x: 76..94, y: 2..8)
        var starClusters = 0;
        for (var sx = 76; sx <= 94; sx += 2) {
          var brightCount = 0;
          for (var sy = 2; sy <= 8; sy++) {
            var sp = (sy * VW + sx) * 4;
            if (data[sp] > 215 && data[sp + 1] > 215 && data[sp + 2] > 215) brightCount++;
          }
          if (brightCount >= 2) starClusters++;
        }
        ai.perception.wantedLevel = Math.min(5, Math.floor(starClusters / 1.4));

        // 8. Combat Damage Vignette Check
        var redFlash = 0;
        for (var bx = 0; bx < VW; bx += 4) {
          var tpx = bx * 4;
          if (data[tpx] > 180 && data[tpx + 1] < 70 && data[tpx + 2] < 70) redFlash++;
        }
        ai.perception.damageAlert = redFlash >= 4;

        // 9. FUSE TECH #1 (Neural Object Detector) + TECH #2 (Gemini 2D Spatial Boxes)
        var nowTgt = Date.now();
        var neuralFresh = (nowTgt - neuralState.lastInferAt) < 1200;
        var spatialFresh = (nowTgt - ai.zetaBrain.spatialUpdatedAt) < 4800 && Array.isArray(ai.zetaBrain.spatialTargets) && ai.zetaBrain.spatialTargets.length > 0;
        var spatialRoadFresh = (nowTgt - ai.zetaBrain.spatialUpdatedAt) < 6500;

        if (spatialRoadFresh && ai.zetaBrain.wallAhead) {
          ai.perception.wallBlockedAhead = true;
        }
        if (spatialRoadFresh && Math.abs(ai.zetaBrain.openRoadX) > 0.08) {
          ai.perception.bestCorridorDir = Number((ai.perception.bestCorridorDir * 0.45 + ai.zetaBrain.openRoadX * 0.55).toFixed(3));
        }

        if (neuralFresh && neuralState.primaryPerson) {
          // Exact head/upper-chest lock on real neural 'person' bounding box!
          ai.perception.targetOffset = Math.max(-0.98, Math.min(0.98, (neuralState.primaryPerson.cx - 0.50) * 2.0));
          ai.perception.targetPitch = Math.max(-0.55, Math.min(0.55, (neuralState.primaryPerson.headY - 0.48) * 1.6));
          ai.perception.targetConfidence = Math.max(0.72, neuralState.primaryPerson.score);
        } else if (spatialFresh) {
          var st0 = ai.zetaBrain.spatialTargets[0];
          var b0 = st0.box_2d; // [ymin, xmin, ymax, xmax] in 0..1000
          var scx = ((b0[1] + b0[3]) * 0.5) / 1000;
          var scy = (b0[0] + (b0[2] - b0[0]) * 0.28) / 1000;
          ai.perception.targetOffset = Math.max(-0.98, Math.min(0.98, (scx - 0.50) * 2.0));
          ai.perception.targetPitch = Math.max(-0.55, Math.min(0.55, (scy - 0.48) * 1.6));
          ai.perception.targetConfidence = 0.84;
        } else if (neuralFresh && neuralState.primaryVehicle && (ai.perception.wantedLevel > 0 || ai.perception.policeFlashDetected)) {
          ai.perception.targetOffset = Math.max(-0.98, Math.min(0.98, (neuralState.primaryVehicle.cx - 0.50) * 2.0));
          ai.perception.targetPitch = Math.max(-0.45, Math.min(0.45, (neuralState.primaryVehicle.cy - 0.50) * 1.4));
          ai.perception.targetConfidence = Math.max(0.55, neuralState.primaryVehicle.score * 0.85);
        }

        // Trigger background neural worker directly when fallback canvas/video is the active source (no WGPU BroadcastChannel)
        if (src !== zetaTapCanvas && (!neuralWorker || nowTgt - lastNeuralDispatchAt >= 125)) {
          try {
            brainFullCtx.drawImage(src, 0, 0, 512, 288);
            var fallbackImg = brainFullCtx.getImageData(0, 0, 512, 288);
            dispatchNeuralFrame(fallbackImg.data, 512, 288);
          } catch (e) {}
        }

        ai.perception.overallConfidence = Number((
          ai.perception.motionConfidence * 0.25 +
          ai.perception.roadConfidence * 0.40 +
          ai.perception.minimapConfidence * 0.20 +
          (neuralState.ready ? 0.15 : 0.05)
        ).toFixed(2));
        return true;
      } catch (e) {
        ai.perception.overallConfidence = 0;
        return false;
      }
    }

    // ---------------------------------------------------------------------
    // MOSS-ZETA SYSTEM 2: Asynchronous Multimodal Deliberate Brain Client
    // Never blocks System 1 30Hz loop. Auto-backs off on 429/503 and activates
    // local ZETA tactical cognition so combat & navigation NEVER freeze.
    // ---------------------------------------------------------------------
    var brainInFlight = false;
    var lastBrainAttemptAt = 0;
    var brainCooldownUntil = 0;
    var lastWantedSeen = 0;
    var lastDamageSeen = false;
    var lastPromptKeyAt = 0;

    function triggerRecommendedPromptKey(keyToken) {
      if (!keyToken || keyToken === 'NONE') return;
      var now = Date.now();
      if (now - lastPromptKeyAt < 2400) return;
      lastPromptKeyAt = now;
      if (keyToken === 'KEY_E') tapKey('KeyE', 'e', 69, 85);
      else if (keyToken === 'KEY_F') tapKey('KeyF', 'f', 70, 85);
      else if (keyToken === 'ENTER') tapKey('Enter', 'Enter', 13, 85);
      else if (keyToken === 'SPACE') tapKey('Space', ' ', 32, 85);
      else if (keyToken === 'ARROW_UP') tapKey('ArrowUp', 'ArrowUp', 38, 85);
      else if (keyToken === 'TAB') tapKey('Tab', 'Tab', 9, 85);
    }

    function updateLocalSystem2Policy(profile) {
      var p = ai.perception;
      if (p.cutsceneDetected) {
        ai.zetaBrain.storyPhase = 'CUTSCENE';
        ai.zetaBrain.tactic = 'STORY_OBJECTIVE';
        ai.zetaBrain.combatPreference = 'HOLD_FIRE';
        ai.zetaBrain.instruction = 'Đang phát cắt cảnh cốt truyện — giữ nguyên tay điều khiển theo dõi tình huống.';
        ai.zetaBrain.think = 'Letterbox cutscene bars detected; pausing combat inputs until gameplay resumes.';
      } else if (spawnParamMode === 'story' && (p.storyYellowCount > 1 || p.storyBlueCount > 1 || p.hasObjectiveText || p.hasHudHintBox)) {
        ai.zetaBrain.storyPhase = p.enemyRadarCount > 0 ? 'STORY_SHOOTOUT' : 'STORY_FOLLOW';
        ai.zetaBrain.tactic = 'STORY_OBJECTIVE';
        ai.zetaBrain.combatPreference = p.enemyRadarCount > 0 ? 'RIFLE_BURST' : 'HOLD_FIRE';
        ai.zetaBrain.speedPolicy = 'CRUISE_SMOOTH';
        ai.zetaBrain.instruction = p.enemyRadarCount > 0
          ? 'Cốt truyện: hạ địch đỏ trên radar và bám hướng mục tiêu vàng.'
          : 'Cốt truyện: bám theo chấm mục tiêu vàng/xanh và làm theo hướng dẫn.';
        ai.zetaBrain.think = 'Tracking story mission minimap blips and screen objective prompts.';
      } else if (p.wallBlockedAhead || ai.recovery.active) {
        ai.zetaBrain.tactic = 'RECOVERY_CLEAR';
        ai.zetaBrain.combatPreference = 'HOLD_FIRE';
        ai.zetaBrain.speedPolicy = 'CAUTION_CORNER';
        ai.zetaBrain.instruction = 'Phát hiện tường chắn — xoay góc nhìn mượt sang lối đường thoáng.';
        ai.zetaBrain.think = 'Solid obstacle detected ahead; rotating camera cleanly toward open street.';
      } else if (p.wantedLevel >= 2 || p.policeFlashDetected || p.enemyRadarCount > 0) {
        ai.zetaBrain.tactic = 'POLICE_WARFARE';
        ai.zetaBrain.combatPreference = p.wantedLevel >= 3 ? 'HEAVY_RPG' : (p.nearBlocked > 0.50 ? 'SHOTGUN_CLOSE' : 'RIFLE_BURST');
        ai.zetaBrain.speedPolicy = p.damageAlert ? 'CAUTION_CORNER' : 'CRUISE_SMOOTH';
        ai.zetaBrain.instruction = 'Khóa tâm bắn cảnh sát & địch trước mặt, di chuyển gọn không lao vào tường.';
        ai.zetaBrain.think = 'Active police/hostile threat detected; engaging controlled human combat.';
      } else if ((neuralState.primaryPerson || p.targetConfidence >= 0.34) && !p.wallBlockedAhead) {
        ai.zetaBrain.tactic = ai.combat.onFootAssumed ? 'DISMOUNT_ENGAGE' : 'DRIVE_BY_CHAOS';
        ai.zetaBrain.combatPreference = profile.combatStyle === 'SHOTGUN_BREACH' ? 'SHOTGUN_CLOSE' : 'RIFLE_BURST';
        ai.zetaBrain.speedPolicy = 'CRUISE_SMOOTH';
        ai.zetaBrain.instruction = 'Đã thấy mục tiêu người trên màn hình — ngắm khóa tâm chính xác.';
        ai.zetaBrain.think = 'Direct person bounding box locked on screen; firing controlled bursts.';
      } else {
        ai.zetaBrain.tactic = Math.abs(p.waypointBias) > 0.14 ? 'GPS_PURSUIT' : 'HIGH_SPEED_CRUISE';
        ai.zetaBrain.combatPreference = 'HOLD_FIRE';
        ai.zetaBrain.speedPolicy = 'SPRINT_MAX';
        ai.zetaBrain.instruction = 'Di chuyển thẳng theo mặt đường thoáng để tìm mục tiêu hoặc nhiệm vụ.';
        ai.zetaBrain.think = 'Advancing cleanly along open road corridor without shooting walls.';
      }
    }

    function triggerSystem2Brain(reason, profile) {
      updateLocalSystem2Policy(profile);
      var nowMs = Date.now();
      if (brainInFlight || !brainFullCtx || !brainMapCtx) return;
      if (nowMs < brainCooldownUntil) {
        ai.zetaBrain.brainStatus = 'LOCAL_ZETA_30HZ';
        return;
      }
      var minGap = (reason === 'periodic_refresh') ? 5500 : 3500;
      if (nowMs - lastBrainAttemptAt < minGap) return;

      var src = ensureVisionSource();
      var dims = getSourceDimensions(src);
      if (!src || dims.w <= 0 || dims.h <= 0) return;

      brainInFlight = true;
      lastBrainAttemptAt = nowMs;
      ai.zetaBrain.lastTriggerReason = reason;

      var fullFrameBase64 = '';
      var minimapBase64 = '';
      try {
        brainFullCtx.drawImage(src, 0, 0, brainFullCanvas.width, brainFullCanvas.height);
        fullFrameBase64 = brainFullCanvas.toDataURL('image/jpeg', 0.68);
        var mRect = getZetaMinimapCropRect(dims.w, dims.h);
        brainMapCtx.drawImage(src, mRect.sx, mRect.sy, mRect.sw, mRect.sh, 0, 0, brainMapCanvas.width, brainMapCanvas.height);
        minimapBase64 = brainMapCanvas.toDataURL('image/jpeg', 0.72);
      } catch (e) {
        brainInFlight = false;
        return;
      }

      fetch('/api/zeta/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullFrameBase64: fullFrameBase64,
          minimapBase64: minimapBase64,
          gameMode: spawnParamMode,
          triggerReason: reason,
          scenarioLabel: profile.label,
          currentInstruction: ai.zetaBrain.instruction,
          currentMemory: ai.zetaBrain.memory,
          currentThink: ai.zetaBrain.think,
          perception: {
            mode: ai.mode,
            onFoot: ai.combat.onFootAssumed,
            cutscene: ai.perception.cutsceneDetected,
            storyYellowCount: ai.perception.storyYellowCount,
            storyBlueCount: ai.perception.storyBlueCount,
            laneOffset: Number(ai.perception.laneOffset.toFixed(2)),
            roadCurvature: Number(ai.perception.roadCurvature.toFixed(2)),
            centerBlocked: Number(ai.perception.centerBlocked.toFixed(2)),
            nearBlocked: Number(ai.perception.nearBlocked.toFixed(2)),
            wantedLevel: ai.perception.wantedLevel,
            enemyRadarCount: ai.perception.enemyRadarCount,
            healthRatio: Number(ai.perception.healthRatio.toFixed(2)),
            motionAvg: Number(ai.perception.motionAvg.toFixed(4))
          },
          recentPackages: ai.recentPackages
        })
      })
        .then(function (resp) {
          return resp.json().then(function (data) {
            return { ok: resp.ok, status: resp.status, data: data };
          });
        })
        .then(function (result) {
          if (result.ok && result.data && result.data.ok) {
            ai.zetaBrain.instruction = result.data.instruction || ai.zetaBrain.instruction;
            ai.zetaBrain.memory = result.data.memory || ai.zetaBrain.memory;
            ai.zetaBrain.think = result.data.think || ai.zetaBrain.think;
            ai.zetaBrain.storyPhase = result.data.storyPhase || 'FREE_ROAM';
            ai.zetaBrain.storyObjective = result.data.storyObjective || '';
            ai.zetaBrain.recommendedKey = result.data.recommendedKey || 'NONE';
            ai.zetaBrain.tactic = result.data.tactic || ai.zetaBrain.tactic;
            ai.zetaBrain.combatPreference = result.data.combatPreference || ai.zetaBrain.combatPreference;
            ai.zetaBrain.speedPolicy = result.data.speedPolicy || ai.zetaBrain.speedPolicy;
            ai.zetaBrain.aggressionAction = result.data.aggressionAction || 'HUNT_SHOOT_PED';
            ai.zetaBrain.openRoadX = typeof result.data.openRoadX === 'number' ? result.data.openRoadX : 0;
            ai.zetaBrain.wallAhead = Boolean(result.data.wallAhead);
            ai.zetaBrain.spatialTargets = Array.isArray(result.data.spatialTargets) ? result.data.spatialTargets : [];
            ai.zetaBrain.spatialUpdatedAt = Date.now();
            ai.zetaBrain.brainStatus = 'ONLINE_SPATIAL';
            ai.zetaBrain.lastError = '';
            ai.zetaBrain.latencyMs = Number(result.data.latencyMs || 0);
            ai.zetaBrain.updatesCount++;
            ai.zetaBrain.lastUpdatedAt = Date.now();
            if (ai.zetaBrain.recommendedKey && ai.zetaBrain.recommendedKey !== 'NONE') {
              triggerRecommendedPromptKey(ai.zetaBrain.recommendedKey);
            }
          } else {
            var errMsg = (result.data && result.data.error) ? String(result.data.error) : ('HTTP ' + result.status);
            if (result.status === 429 || result.status === 503) {
              brainCooldownUntil = Date.now() + 35000;
              ai.zetaBrain.brainStatus = 'LOCAL_ZETA_30HZ';
            } else {
              brainCooldownUntil = Date.now() + 18000;
              ai.zetaBrain.brainStatus = 'LOCAL_FALLBACK';
            }
            ai.zetaBrain.lastError = errMsg.slice(0, 120);
            updateLocalSystem2Policy(profile);
          }
        })
        .catch(function (err) {
          brainCooldownUntil = Date.now() + 18000;
          ai.zetaBrain.brainStatus = 'LOCAL_ZETA_30HZ';
          ai.zetaBrain.lastError = err && err.message ? String(err.message).slice(0, 120) : 'Network error';
          updateLocalSystem2Policy(profile);
        })
        .finally(function () {
          brainInFlight = false;
        });
    }

    function updateWorldState(profile) {
      var p = ai.perception;
      var ws = ai.worldState;

      if (p.menuOrLoading) {
        ws.playerState = 'LOADING_OR_MENU';
        ws.vehicleState = 'STATIONARY';
        ws.cameraState = 'UNSTABLE_VIEW';
        return;
      }

      if (p.damageAlert && p.healthRatio < 0.22) {
        ws.playerState = 'INJURED';
      } else if (p.wantedLevel > 0 || p.policeFlashDetected) {
        ws.playerState = 'POLICE_STANDOFF';
      } else if (ai.combat.onFootAssumed || profile.footOnly) {
        ws.playerState = 'IN_COMBAT';
      } else {
        ws.playerState = 'IN_VEHICLE';
      }

      if (ai.combat.onFootAssumed || profile.footOnly) {
        ws.vehicleState = 'ON_FOOT';
      } else if (ai.recovery.active) {
        ws.vehicleState = ai.recovery.segmentIdx === 0 ? 'REVERSING' : 'TURNING';
      } else if (ai.stuckPackages >= 4) {
        ws.vehicleState = 'STUCK';
      } else if (p.damageAlert) {
        ws.vehicleState = 'DAMAGED';
      } else if (p.egoFlowAvg < 0.008) {
        ws.vehicleState = 'STATIONARY';
      } else if (Math.abs(ai.steer) > 0.34) {
        ws.vehicleState = 'TURNING';
      } else {
        ws.vehicleState = 'MOVING';
      }

      ws.missionState = ai.zetaBrain.tactic || (p.wantedLevel > 0 ? 'POLICE_WAR_' + p.wantedLevel + 'STAR' : profile.combatStyle);
      ws.cameraState = ai.recovery.active
        ? 'REAR_VIEW'
        : (ai.combat.onFootAssumed || p.wantedLevel > 0)
        ? 'COMBAT_VIEW'
        : 'FORWARD_VIEW';
    }

    function equipWeaponSlot(slotIdx) {
      var clamped = Math.max(0, Math.min(WEAPON_SLOTS.length - 1, slotIdx));
      ai.combat.weaponSlotIdx = clamped;
      var nextWep = WEAPON_SLOTS[clamped];
      ai.combat.weaponName = nextWep.name;
      // Direct GTA V PC slot hotkey without scrollWeaponWheel override
      tapKey(nextWep.code, nextWep.key, nextWep.keyCode, 90);
    }

    // Build a 6-chunk MOSS-ZETA action package (each chunk = 33.3ms inside a 200ms fixed cadence)
    function buildZetaPackage(profile) {
      var p = ai.perception;
      var chunks = [];
      var tactic = ai.zetaBrain.tactic || 'POLICE_WARFARE';
      var combatPref = ai.zetaBrain.combatPreference || 'RIFLE_BURST';
      var speedPol = ai.zetaBrain.speedPolicy || 'CRUISE_SMOOTH';

      // Story Cutscene / Menu Pause safe holding (never fire or run blindly during story cutscenes)
      if (p.cutsceneDetected || ai.zetaBrain.storyPhase === 'CUTSCENE') {
        ai.mode = 'STORY_CUTSCENE';
        ai.throttle = 0;
        ai.brake = 0;
        ai.steer = 0;
        ai.combat.wantAim = false;
        ai.combat.wantFire = false;
        for (var csc = 0; csc < CHUNKS_PER_PACKAGE; csc++) {
          chunks.push({
            leftStick: { x: 0, y: 0 },
            rightStick: { x: 0, y: 0 },
            leftTrigger: 0,
            rightTrigger: 0,
            buttons: []
          });
        }
        return continuity.preparePackage(chunks);
      }

      // Trigger ZETA mobilityRecovery only on real stuck / true wall block
      if (!ai.recovery.active && (ai.stuckPackages >= 3 || (p.wallBlockedAhead && p.egoFlowAvg < 0.008 && ai.stuckPackages >= 2))) {
        ai.combat.wantAim = false;
        ai.combat.wantFire = false;
        setMouseButton(0, false);
        setMouseButton(2, false);
        ai.recovery.active = true;
        ai.recovery.segmentIdx = 0;
        ai.recovery.attempts++;
        ai.recovery.lastModeWasDriving = !ai.combat.onFootAssumed;
        ai.recovery.totalSegments = ai.combat.onFootAssumed ? 2 : 2;
        if (ai.longTermMemory.failedRecoveryDir !== 0 && ai.recovery.attempts % 2 === 0) {
          ai.recovery.dir = -ai.longTermMemory.failedRecoveryDir;
        } else {
          ai.recovery.dir = (Math.abs(ai.zetaBrain.openRoadX) > 0.20 ? (ai.zetaBrain.openRoadX >= 0 ? 1 : -1) : (p.leftOpenness >= p.rightOpenness ? -1 : 1));
        }
        ai.recovery.strategy = (ai.recovery.attempts + (ai.recovery.dir > 0 ? 1 : 0)) % 4;
        ai.longTermMemory.failedRecoveryDir = ai.recovery.dir;
        ai.recovery.needsEntryBrake = !ai.combat.onFootAssumed && ai.throttle > 0.25;
        ai.recovery.entryBrakeValue = ai.throttle > 0.25 ? 1.0 : 0;
        ai.stuckPackages = 0;
      }

      if (ai.recovery.active) {
        ai.mode = 'ZETA_RECOVERY_SEG' + (ai.recovery.segmentIdx + 1);
        var seg = ai.recovery.segmentIdx;

        if (ai.combat.onFootAssumed) {
          // Human-like on-foot wall recovery: turn camera smoothly toward brighter/open street, then walk forward!
          var sign = ai.recovery.dir;
          var isTurnPhase = seg === 0;
          ai.steer = 0;
          ai.throttle = isTurnPhase ? 0.28 : 0.78;
          ai.brake = 0;
          ai.combat.wantAim = false;
          ai.combat.wantFire = false;
          for (var fc = 0; fc < CHUNKS_PER_PACKAGE; fc++) {
            chunks.push({
              leftStick: clampPausedStickRadius(isTurnPhase ? sign * 0.45 : 0, isTurnPhase ? -0.25 : -0.78, 0.30),
              rightStick: clampPausedStickRadius(isTurnPhase ? sign * 0.65 : sign * 0.25, -0.02, 0.20),
              leftTrigger: 0,
              rightTrigger: 0,
              buttons: (!isTurnPhase && fc === 2 && p.nearBlocked > 0.68) ? ['X'] : []
            });
          }
        } else {
          var steerDir = ai.recovery.dir;
          if (seg === 0) {
            ai.throttle = 0;
            ai.brake = 0.85;
            ai.steer = steerDir * 0.65;
            var recStick0 = clampPausedStickRadius(ai.steer, 0, 0.30);
            for (var rc0 = 0; rc0 < CHUNKS_PER_PACKAGE; rc0++) {
              var isEntryBrake = rc0 === 0 && ai.recovery.needsEntryBrake;
              chunks.push({
                leftStick: isEntryBrake ? { x: 0, y: 0 } : recStick0,
                rightStick: { x: 0, y: 0 },
                leftTrigger: isEntryBrake ? ai.recovery.entryBrakeValue : 0.85,
                rightTrigger: 0,
                buttons: []
              });
            }
          } else {
            ai.throttle = 0.78;
            ai.brake = 0;
            ai.steer = -steerDir * 0.75;
            var recStick1 = clampPausedStickRadius(ai.steer, 0, 0.30);
            for (var rc1 = 0; rc1 < CHUNKS_PER_PACKAGE; rc1++) {
              chunks.push({
                leftStick: recStick1,
                rightStick: { x: 0, y: 0 },
                leftTrigger: 0,
                rightTrigger: 0.78,
                buttons: []
              });
            }
          }

          if (ai.recovery.attempts >= 3 && seg === 0 && ai.vehicleTransitionCooldown === 0) {
            chunks[CHUNKS_PER_PACKAGE - 1].buttons.push('Y');
            ai.wantEnterExit = true;
            ai.combat.onFootAssumed = true;
            ai.combat.phaseTicks = 0;
            ai.vehicleTransitionCooldown = 18;
            ai.recovery.attempts = 0;
          }
        }

        ai.recovery.segmentIdx++;
        ai.recovery.needsEntryBrake = false;
        if (ai.recovery.segmentIdx >= ai.recovery.totalSegments) {
          ai.recovery.active = false;
          triggerSystem2Brain('post_recovery_verify', profile);
        }
        return continuity.preparePackage(chunks);
      }

      // Non-recovery active System 1 state machine
      ai.wantEnterExit = false;
      ai.wantSprint = false;
      ai.wantJumpRoll = false;
      ai.wantCoverOrDuck = false;
      ai.handbrake = false;
      ai.combat.wantAim = false;
      ai.combat.wantFire = false;
      ai.combat.wantMelee = false;
      ai.combat.wantReload = false;
      ai.combat.wantWeaponWheel = false;

      if (ai.combat.onFootAssumed && !ai.combat.initialWeaponEquipped && ai.combat.phaseTicks >= 4 && spawnParamMode !== 'story') {
        ai.combat.initialWeaponEquipped = true;
        equipWeaponSlot(Math.max(1, (profile.preferredWeaponSlot || 4) - 2));
        ai.combat.weaponSwitchCooldown = 45;
      }

      if (ai.worldState.playerState === 'INJURED' && p.healthRatio < 0.18) {
        ai.mode = 'ZETA_REPOSITION';
        var escYaw = p.bestCorridorDir || ((p.rightOpenness - p.leftOpenness) * 0.8);
        ai.steer = Math.max(-profile.maxSteer, Math.min(profile.maxSteer, escYaw));
        ai.throttle = 0.92;
        ai.brake = 0;
        ai.wantSprint = true;
        var escStick = clampPausedStickRadius(0, ai.combat.onFootAssumed ? -0.92 : 0, 0.30);
        for (var ec = 0; ec < CHUNKS_PER_PACKAGE; ec++) {
          chunks.push({
            leftStick: ai.combat.onFootAssumed ? escStick : clampPausedStickRadius(ai.steer, 0, 0.30),
            rightStick: { x: escYaw * 0.55, y: 0 },
            leftTrigger: 0,
            rightTrigger: ai.combat.onFootAssumed ? 0 : 0.92,
            buttons: ai.wantSprint ? ['A'] : []
          });
        }
        return continuity.preparePackage(chunks);
      }

      var isStoryMode = spawnParamMode === 'story';
      var wantsDismount =
        !ai.combat.onFootAssumed &&
        !profile.footOnly &&
        !isStoryMode &&
        profile.combatStyle !== 'DRIVE_BY_CHAOS' &&
        profile.combatStyle !== 'PRECISION_CRUISE' &&
        ai.vehicleTransitionCooldown === 0 &&
        p.nearBlocked < 0.62 &&
        (
          tactic === 'DISMOUNT_ENGAGE' ||
          (tactic === 'POLICE_WARFARE' && ai.combat.phaseTicks >= 16) ||
          (profile.driveSec > 0 && ai.combat.phaseTicks >= profile.driveSec * 5) ||
          (p.wantedLevel >= 2 && ai.combat.phaseTicks >= 18) ||
          (p.enemyRadarCount >= 3 && ai.combat.phaseTicks >= 14)
        );

      if (wantsDismount) {
        ai.mode = 'ZETA_DISMOUNT';
        ai.throttle = 0;
        ai.brake = 0.85;
        ai.handbrake = true;
        ai.steer = 0;
        ai.wantEnterExit = true;
        ai.combat.onFootAssumed = true;
        ai.combat.phaseTicks = 0;
        ai.vehicleTransitionCooldown = 24;
        ai.combat.weaponSwitchCooldown = 7;

        for (var dc = 0; dc < CHUNKS_PER_PACKAGE; dc++) {
          chunks.push({
            leftStick: { x: 0, y: 0 },
            rightStick: { x: 0, y: 0 },
            leftTrigger: dc < 3 ? 0.85 : 0,
            rightTrigger: 0,
            buttons: dc >= 3 && dc <= 4 ? ['Y'] : (dc < 3 ? ['RB'] : [])
          });
        }
        setTimeout(function () {
          equipWeaponSlot(Math.max(1, (profile.preferredWeaponSlot || 4) - 2));
        }, 1050);
        return continuity.preparePackage(chunks);
      }

      if (ai.combat.onFootAssumed || profile.footOnly) {
        // ===================================================================
        // HUMAN-LIKE WASD + MOUSE SYSTEM 1: STORY OBJECTIVE OR STREET RAMPAGE
        // Zero Math.sin jitter, zero blind firing into walls, smooth PD mouse!
        // ===================================================================
        var hasPolice = p.wantedLevel > 0 || p.policeFlashDetected || p.enemyRadarCount > 0;
        var hasPedBlip = !isStoryMode && p.pedRadarCount > 0;
        var hasNeuralPerson = (Date.now() - neuralState.lastInferAt) < 1200 && Boolean(neuralState.primaryPerson);
        var hasNearbyVehicle = (Date.now() - neuralState.lastInferAt) < 1200 && neuralState.primaryVehicle && neuralState.primaryVehicle.nw >= 0.18 && neuralState.primaryVehicle.ny >= 0.44;
        var hasSpatialEnemy = (Date.now() - ai.zetaBrain.spatialUpdatedAt) < 4800 && ai.zetaBrain.spatialTargets && ai.zetaBrain.spatialTargets.length > 0;
        var hasVisibleCombatTarget = hasNeuralPerson || hasSpatialEnemy || (p.targetConfidence >= 0.36 && !p.wallBlockedAhead && (hasPolice || !isStoryMode));
        var clearCorridorAhead = !p.wallBlockedAhead && p.centerBlocked < 0.68;
        var storyHasHostiles = p.enemyRadarCount > 0 || ai.zetaBrain.storyPhase === 'STORY_SHOOTOUT' || p.damageAlert;
        var canEngageInCurrentMode = !isStoryMode || storyHasHostiles;
        var shouldEvadeCops = !isStoryMode && (p.wantedLevel >= 4 || (p.wantedLevel >= 2 && p.healthRatio < 0.28)) && ai.zetaBrain.aggressionAction === 'EVADE_FLANK_COP';

        var wantsHijack = !profile.footOnly && hasNearbyVehicle && ai.vehicleTransitionCooldown === 0 && (
          (isStoryMode && (ai.zetaBrain.storyPhase === 'STORY_DRIVE' || ai.zetaBrain.recommendedKey === 'KEY_F')) ||
          (!isStoryMode && (shouldEvadeCops || ai.zetaBrain.aggressionAction === 'HIJACK_CAR' || (!hasNeuralPerson && !hasPolice && ai.combat.phaseTicks > 85 && ai.combat.phaseTicks % 75 === 0)))
        );

        if (wantsHijack && neuralState.primaryVehicle) {
          var vBox = neuralState.primaryVehicle;
          var vAimYaw = Math.max(-0.75, Math.min(0.75, (vBox.cx - 0.50) * 1.4));
          ai.mode = isStoryMode ? 'STORY_ENTER_VEHICLE' : 'HIJACK_VEHICLE';
          ai.throttle = 0.88;
          ai.brake = 0;
          ai.steer = 0;
          ai.wantSprint = true;
          ai.wantEnterExit = vBox.nw >= 0.24;
          for (var hc = 0; hc < CHUNKS_PER_PACKAGE; hc++) {
            chunks.push({
              leftStick: clampPausedStickRadius(0, -0.88, 0.30),
              rightStick: clampPausedStickRadius(vAimYaw, 0, 0.12),
              leftTrigger: 0,
              rightTrigger: 0,
              buttons: (vBox.nw >= 0.24 && hc === 2) ? ['Y'] : ['A']
            });
          }
          if (vBox.nw >= 0.24) {
            ai.combat.onFootAssumed = false;
            ai.combat.phaseTicks = 0;
            ai.vehicleTransitionCooldown = 26;
          }
          return continuity.preparePackage(chunks);
        }

        // Story E-interact prompt if stationary near top-left hint box
        if (isStoryMode && p.hasHudHintBox && p.egoFlowAvg < 0.014 && ai.combat.phaseTicks % 12 === 0) {
          tapKey('KeyE', 'e', 69, 85);
        }

        ai.mode = !clearCorridorAhead ? 'ZETA_AVOID_WALL'
          : (isStoryMode && !storyHasHostiles) ? (p.storyYellowCount > 1 || p.storyBlueCount > 1 ? 'STORY_FOLLOW_OBJECTIVE' : 'STORY_EXPLORE')
          : shouldEvadeCops ? 'EVADE_POLICE_FLANK'
          : hasNeuralPerson ? 'NEURAL_HEADSHOT_LOCK'
          : p.wantedLevel >= 3 ? 'POLICE_WAR_' + p.wantedLevel + 'STAR'
          : hasPolice ? 'POLICE_SHOOTOUT'
          : hasVisibleCombatTarget ? 'AIM_ELIMINATE_TARGET'
          : 'ZETA_HUNT_STREET';

        // Smart arsenal rotation
        if (canEngageInCurrentMode && (hasVisibleCombatTarget || hasPolice) && ai.combat.weaponSwitchCooldown === 0) {
          ai.combat.weaponSwitchCooldown = 55;
          var desiredIdx = p.wantedLevel >= 3 ? 4
            : (p.nearBlocked > 0.50) ? 3
            : (combatPref === 'HEAVY_RPG' && p.wantedLevel >= 2) ? 4
            : combatPref === 'SHOTGUN_CLOSE' ? 3
            : (ai.combat.weaponSlotIdx === 2 ? 1 : 2);
          equipWeaponSlot(desiredIdx);
        }

        // Human navigation direction: Story Objective > Open Street + Radar Threat
        var storyNavDir = p.storyYellowCount > 1 ? p.storyYellowDir : (p.storyBlueCount > 1 ? p.storyBlueDir : 0);
        var radarAim = p.enemyRadarCount > 0 ? p.enemyRadarDir : (hasPedBlip ? p.pedRadarDir : 0);
        var visualAim = hasVisibleCombatTarget ? p.targetOffset : 0;
        var openStreetYaw = isStoryMode && Math.abs(storyNavDir) > 0.08
          ? (storyNavDir * 0.65 + p.bestCorridorDir * 0.35)
          : (p.bestCorridorDir * 0.70 + p.minimapRoadDir * 0.30 + radarAim * 0.25);
        if (!clearCorridorAhead) {
          openStreetYaw = (p.leftOpenness >= p.rightOpenness ? -0.78 : 0.78);
        }

        // STRICT RULE: Only draw gun & shoot when a REAL target is visible on screen (never shoot walls/air!)
        var engagingNow = clearCorridorAhead && canEngageInCurrentMode && !shouldEvadeCops && hasVisibleCombatTarget;
        ai.throttle = !clearCorridorAhead ? 0.15 : (shouldEvadeCops ? 0.94 : (engagingNow ? 0.38 : 0.88));
        ai.brake = 0;
        ai.wantSprint = !engagingNow && clearCorridorAhead;

        for (var oc = 0; oc < CHUNKS_PER_PACKAGE; oc++) {
          var desiredCamYaw = !clearCorridorAhead
            ? openStreetYaw
            : shouldEvadeCops
            ? Math.max(-0.75, Math.min(0.75, openStreetYaw * 0.85 - radarAim * 0.35))
            : engagingNow
            ? Math.max(-0.85, Math.min(0.85, visualAim * 0.95))
            : Math.max(-0.68, Math.min(0.68, openStreetYaw * 0.72));

          var desiredCamPitch = !clearCorridorAhead
            ? 0
            : engagingNow
            ? Math.max(-0.38, Math.min(0.38, p.targetPitch * 0.85))
            : 0;

          ai.combat.aimX = ai.combat.aimX * 0.42 + desiredCamYaw * 0.58;
          ai.combat.aimY = ai.combat.aimY * 0.50 + desiredCamPitch * 0.50;

          // Human PC player steers with Mouse + W; strafe only when taking fire
          var dodgeStrafe = (p.damageAlert && engagingNow) ? ((ai.combat.phaseTicks % 10 < 5) ? -0.45 : 0.45) : 0;
          ai.steer = dodgeStrafe;

          ai.combat.burstChunks = (ai.combat.burstChunks + 1) % 30;
          var targetCentered = (hasNeuralPerson || hasSpatialEnemy) ? (Math.abs(visualAim) < 0.32) : (Math.abs(visualAim) < 0.25);
          var canFireChunk = engagingNow && clearCorridorAhead && targetCentered && (ai.combat.burstChunks < 22);
          var chunkAim = engagingNow && clearCorridorAhead;
          var chunkReload = engagingNow && ai.combat.burstChunks === 27;

          if (canFireChunk && ai.combat.burstChunks % 3 === 0) {
            ai.combat.shotsFired++;
            if (ai.combat.shotsFired % 12 === 0) ai.combat.engagements++;
          }
          if (oc === CHUNKS_PER_PACKAGE - 1) {
            ai.combat.wantAim = chunkAim;
            ai.combat.wantFire = canFireChunk;
            ai.combat.wantReload = chunkReload;
            ai.wantJumpRoll = false;
          }

          var walkStick = !clearCorridorAhead
            ? clampPausedStickRadius(p.leftOpenness >= p.rightOpenness ? -0.35 : 0.35, -0.25, 0.30)
            : clampPausedStickRadius(ai.steer, -ai.throttle, 0.30);
          var lookStick = clampPausedStickRadius(ai.combat.aimX, ai.combat.aimY, 0.08);
          var oBtns = [];
          if (ai.wantSprint && !chunkAim && !canFireChunk) oBtns.push('A');
          if (chunkReload) oBtns.push('X');

          chunks.push({
            leftStick: walkStick,
            rightStick: lookStick,
            leftTrigger: chunkAim ? 1.0 : 0,
            rightTrigger: canFireChunk ? 1.0 : 0,
            buttons: oBtns
          });
        }
        return continuity.preparePackage(chunks);
      }

      // =====================================================================
      // SYSTEM 1 COGNITIVE DRIVING POLICY (Smooth PWM Lane Keeping + Story GPS)
      // =====================================================================
      if (ai.combat.overtakeTicks > 0) {
        ai.combat.overtakeTicks--;
      } else if ((p.centerBlocked > 0.64 || tactic === 'OVERTAKE_EVADE') && (p.leftLaneFree || p.rightLaneFree) && ai.combat.intentHoldTicks === 0) {
        ai.combat.overtakeDir = p.leftLaneFree ? -1 : 1;
        ai.combat.overtakeTicks = 3;
        ai.combat.intentHoldTicks = 6;
      }

      var laneDeriv = p.laneOffset - p.prevLaneOffset;
      var storyDriveBias = isStoryMode && (p.storyYellowCount > 1 || p.storyBlueCount > 1)
        ? (p.storyYellowCount > 1 ? p.storyYellowDir : p.storyBlueDir) * 0.55
        : (p.waypointBias * 0.45 + p.minimapRoadDir * 0.40);
      var corridorSteer = p.bestCorridorDir * 0.65 + (p.rightOpenness - p.leftOpenness) * 0.40;
      var overtakeBias = ai.combat.overtakeTicks > 0 ? ai.combat.overtakeDir * 0.36 : 0;

      var targetSteer =
        p.laneOffset * 0.40 +
        laneDeriv * 0.20 +
        p.roadCurvature * 0.45 +
        corridorSteer * 0.45 +
        storyDriveBias +
        overtakeBias;

      targetSteer = Math.max(-profile.maxSteer, Math.min(profile.maxSteer, targetSteer));
      var curveMag = Math.abs(p.roadCurvature);

      var speedScale = speedPol === 'SPRINT_MAX' ? 1.02
        : speedPol === 'CAUTION_CORNER' ? 0.74
        : speedPol === 'BRAKE_HOLD' ? 0.35
        : 0.94;

      for (var dc2 = 0; dc2 < CHUNKS_PER_PACKAGE; dc2++) {
        ai.steer = ai.steer * 0.72 + targetSteer * 0.28;
        var steerMag = Math.abs(ai.steer);

        if (p.wallBlockedAhead || p.nearBlocked > 0.68 || speedPol === 'BRAKE_HOLD') {
          ai.mode = 'BRAKE_AVOID_WALL';
          ai.throttle = 0.0;
          ai.brake = p.nearBlocked > 0.76 ? 0.85 : 0.52;
          if (p.leftOpenness >= p.rightOpenness) ai.steer = Math.min(ai.steer, -0.62);
          else ai.steer = Math.max(ai.steer, 0.62);
        } else if (ai.combat.overtakeTicks > 0) {
          ai.mode = 'OVERTAKE_TRAFFIC';
          ai.throttle = Math.min(0.82, profile.baseThrottle * speedScale);
          ai.brake = 0;
        } else if (curveMag > 0.38 || p.intersectionDetected) {
          ai.mode = p.intersectionDetected ? 'INTERSECTION_CHECK' : 'CURVE_APEX';
          var highSpeed = p.egoFlowAvg > 0.024;
          ai.throttle = (highSpeed ? 0.46 : 0.68) * speedScale;
          ai.brake = (highSpeed && curveMag > 0.54) ? 0.24 : 0;
        } else {
          ai.mode = (isStoryMode && (p.storyYellowCount > 1 || p.waypointBias !== 0)) ? 'STORY_DRIVE_GPS'
            : (tactic === 'GPS_PURSUIT' || Math.abs(p.waypointBias) > 0.14) ? 'GPS_NAVIGATE'
            : 'LANE_CRUISE';
          ai.throttle = Math.min(0.95, (steerMag < 0.18 ? profile.baseThrottle : Math.max(0.58, profile.baseThrottle - steerMag * 0.35)) * speedScale);
          ai.brake = 0;
        }

        var driveFire = false;
        var hasDriveTarget = !isStoryMode && (p.wantedLevel > 0 || p.enemyRadarCount > 0 || Boolean(neuralState.primaryPerson));
        if (hasDriveTarget && !p.wallBlockedAhead && combatPref !== 'HOLD_FIRE') {
          ai.combat.burstChunks = (ai.combat.burstChunks + 1) % 42;
          if (ai.combat.burstChunks < 18) {
            driveFire = true;
            if (ai.combat.burstChunks % 3 === 0) ai.combat.shotsFired++;
          }
        }
        ai.combat.wantFire = driveFire;

        var doDrift = profile.driftChance > 0 && curveMag > 0.58 && steerMag > 0.58 && p.nearBlocked < 0.4 && p.egoFlowAvg > 0.028;
        ai.handbrake = doDrift;

        var dStick = clampPausedStickRadius(ai.steer, 0, 0.30);
        var dBtns = [];
        if (driveFire) dBtns.push('LB');
        if (doDrift) dBtns.push('RB');
        chunks.push({
          leftStick: dStick,
          rightStick: { x: 0, y: 0 },
          leftTrigger: ai.brake,
          rightTrigger: ai.throttle,
          buttons: dBtns
        });
      }
      return continuity.preparePackage(chunks);
    }

    // Apply 1 33.3ms Chunk to Gamepad + Keyboard PWM + Damped WASM Mouse
    function executeChunk(chunk) {
      ai.activeChunk = chunk;
      ai.controller.chunksExecuted++;
      continuity.recordChunkExecuted(chunk, function (releasedCtrl) {
        if (releasedCtrl === 'RT' || releasedCtrl === 'W') fireKey('KeyW', 'w', 87, false);
        if (releasedCtrl === 'LT' || releasedCtrl === 'S') fireKey('KeyS', 's', 83, false);
      });

      var onFoot = ai.combat.onFootAssumed;
      var moveForward = onFoot ? (chunk.leftStick.y < -0.20) : (chunk.rightTrigger > 0.20);
      var moveBack = onFoot ? (chunk.leftStick.y > 0.22) : (chunk.leftTrigger > 0.22);

      fireKey('KeyW', 'w', 87, moveForward);
      fireKey('KeyS', 's', 83, moveBack);

      if (onFoot) {
        fireKey('KeyA', 'a', 65, chunk.leftStick.x < -0.30);
        fireKey('KeyD', 'd', 68, chunk.leftStick.x > 0.30);
        // Damped human-speed mouse delta (max ~8.5px/33ms = smooth turn without overshooting!)
        moveAimMouse(chunk.rightStick.x * 8.5, chunk.rightStick.y * 5.5);
      } else {
        applyProportionalSteerKeys(chunk.leftStick.x);
        ai.combat.lastCameraYawDelta = 0;
      }

      var hasA = chunk.buttons.indexOf('A') !== -1;
      var hasX = chunk.buttons.indexOf('X') !== -1;
      var hasY = chunk.buttons.indexOf('Y') !== -1;
      var hasRB = chunk.buttons.indexOf('RB') !== -1;
      var hasLB = chunk.buttons.indexOf('LB') !== -1;

      var mAim = onFoot && chunk.leftTrigger > 0.25;
      var mFire = (onFoot && chunk.rightTrigger > 0.25) || (!onFoot && hasLB);

      var allowSprint = !mAim && !mFire && (hasA || (!onFoot && chunk.rightTrigger > 0.90 && Math.abs(chunk.leftStick.x) < 0.20));
      fireKey('ShiftLeft', 'Shift', 16, allowSprint);
      fireKey('Space', ' ', 32, !mAim && !mFire && hasRB);
      fireKey('KeyF', 'f', 70, hasY);
      fireKey('KeyR', 'r', 82, onFoot && hasX);

      setMouseButton(2, mAim);
      setMouseButton(0, mFire);
    }

    // ---------------------------------------------------------------------
    // LIVE AI VISION HUD OVERLAY (Tech #1 Neural Boxes + Tech #2 Spatial Boxes + Road Vector)
    // Drawn directly over GTA V viewport so user sees exactly what AI sees in real time!
    // ---------------------------------------------------------------------
    var visionHudEnabled = true;
    window.__ZETA_SET_VISION_HUD__ = function (on) {
      visionHudEnabled = Boolean(on);
      var el = document.getElementById('zeta-vision-hud');
      if (el) el.style.display = visionHudEnabled ? 'block' : 'none';
    };

    var visionHudCanvas = document.getElementById('zeta-vision-hud');
    if (!visionHudCanvas) {
      visionHudCanvas = document.createElement('canvas');
      visionHudCanvas.id = 'zeta-vision-hud';
      visionHudCanvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:99980;';
      document.body.appendChild(visionHudCanvas);
    }
    var visionHudCtx = visionHudCanvas.getContext('2d');

    function drawLiveVisionHud() {
      if (!visionHudCtx || !visionHudEnabled || !botEnabled || ai.perception.menuOrLoading) {
        if (visionHudCtx && visionHudCanvas.width > 0) {
          visionHudCtx.clearRect(0, 0, visionHudCanvas.width, visionHudCanvas.height);
        }
        return;
      }
      var W = window.innerWidth || 1280;
      var H = window.innerHeight || 720;
      if (visionHudCanvas.width !== W || visionHudCanvas.height !== H) {
        visionHudCanvas.width = W;
        visionHudCanvas.height = H;
      }
      var ctx = visionHudCtx;
      ctx.clearRect(0, 0, W, H);

      var now = Date.now();
      // 1. Tech #1 Neural YOLO/COCO-SSD bounding boxes
      if (now - neuralState.lastInferAt < 1200) {
        for (var i = 0; i < neuralState.boxes.length; i++) {
          var b = neuralState.boxes[i];
          var x = b.nx * W;
          var y = b.ny * H;
          var w = b.nw * W;
          var h = b.nh * H;
          var isPerson = b.cls === 'person';
          var color = isPerson ? '#fb7185' : '#fbbf24';
          ctx.strokeStyle = color;
          ctx.lineWidth = isPerson ? 2.5 : 1.8;
          ctx.strokeRect(x, y, w, h);

          var tag = (isPerson ? 'NGƯỜI ' : b.cls.toUpperCase() + ' ') + Math.round(b.score * 100) + '%';
          ctx.font = 'bold 11px monospace';
          var tw = ctx.measureText(tag).width + 8;
          ctx.fillStyle = isPerson ? 'rgba(225,29,72,0.85)' : 'rgba(217,119,6,0.82)';
          ctx.fillRect(x, Math.max(0, y - 17), tw, 16);
          ctx.fillStyle = '#fff';
          ctx.fillText(tag, x + 4, Math.max(12, y - 5));

          if (isPerson && neuralState.primaryPerson === b) {
            var hx = b.cx * W;
            var hy = b.headY * H;
            ctx.beginPath();
            ctx.moveTo(W * 0.5, H * 0.5);
            ctx.lineTo(hx, hy);
            ctx.strokeStyle = 'rgba(251,113,133,0.9)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(hx, hy, 5, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }

      // 2. Tech #2 Gemini 2D Spatial boxes
      if (now - ai.zetaBrain.spatialUpdatedAt < 4800 && ai.zetaBrain.spatialTargets) {
        for (var s = 0; s < ai.zetaBrain.spatialTargets.length; s++) {
          var st = ai.zetaBrain.spatialTargets[s];
          var bx = st.box_2d;
          var sx = (bx[1] / 1000) * W;
          var sy = (bx[0] / 1000) * H;
          var sw = ((bx[3] - bx[1]) / 1000) * W;
          var sh = ((bx[2] - bx[0]) / 1000) * H;
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.strokeRect(sx, sy, sw, sh);
          ctx.restore();
          ctx.font = 'bold 10px monospace';
          ctx.fillStyle = '#38bdf8';
          ctx.fillText('AI: ' + st.label.toUpperCase(), sx + 3, Math.max(12, sy - 4));
        }
      }

      // 3. Road steering vector & wall warning (hidden during cutscenes)
      var p = ai.perception;
      if (!p.isCutscene) {
        var corX = W * 0.5 + (p.bestCorridorDir || 0) * (W * 0.24);
        ctx.beginPath();
        ctx.moveTo(W * 0.5, H * 0.88);
        ctx.lineTo(corX, H * 0.66);
        ctx.strokeStyle = p.wallBlockedAhead ? '#ef4444' : '#34d399';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(corX, H * 0.66, 6, 0, Math.PI * 2);
        ctx.fillStyle = p.wallBlockedAhead ? '#ef4444' : '#34d399';
        ctx.fill();

        if (p.wallBlockedAhead) {
          ctx.fillStyle = 'rgba(220,38,38,0.88)';
          ctx.fillRect(W * 0.5 - 95, H * 0.16, 190, 24);
          ctx.font = 'bold 12px monospace';
          ctx.fillStyle = '#fff';
          ctx.fillText('⚠ TƯỜNG CHẮN — XOAY HƯỚNG', W * 0.5 - 88, H * 0.16 + 16);
        }
      } else {
        ctx.fillStyle = 'rgba(15,23,42,0.86)';
        ctx.fillRect(W * 0.5 - 115, H * 0.12, 230, 24);
        ctx.font = 'bold 12px monospace';
        ctx.fillStyle = '#fde047';
        ctx.fillText('🎬 CẮT CẢNH CỐT TRUYỆN', W * 0.5 - 92, H * 0.12 + 16);
      }

      // 4. Tech Stack & Story Objective Badge bottom-center
      var wasmOk = Boolean(window.__ZETA_WASM_BRIDGE__ && window.__ZETA_WASM_BRIDGE__.connected);
      var storyTag = ai.zetaBrain.storyObjective ? ('📖 ' + ai.zetaBrain.storyObjective + ' · ') : '';
      var statusText = storyTag + '👁️ ' + (neuralState.ready ? ('TFJS:' + neuralState.persons.length + ' người/' + neuralState.vehicles.length + ' xe (' + neuralState.inferMs + 'ms)') : 'Đang nạp Neural...') +
        ' · ' + (wasmOk ? 'WASM-Input:ON' : 'KB-Mouse') +
        ' · ' + (ai.zetaBrain.instruction || '');
      ctx.font = 'bold 11px system-ui, sans-serif';
      var stW = Math.min(W - 40, ctx.measureText(statusText).width + 20);
      ctx.fillStyle = 'rgba(6, 10, 22, 0.78)';
      ctx.fillRect(W * 0.5 - stW * 0.5, H - 34, stW, 22);
      ctx.fillStyle = ai.zetaBrain.storyObjective ? '#fde047' : '#6ee7b7';
      ctx.fillText(statusText.slice(0, 120), W * 0.5 - stW * 0.5 + 10, H - 19);
    }

    // ---------------------------------------------------------------------
    // MOSS-ZETA FIXED-CADENCE EXECUTOR:
    //  - Every 200ms: Observe Screen + Verify Previous Package + Check System 2 + Build 6 Chunks
    //  - Every 33.3ms (6 chunks/package = 30Hz): Execute current chunk cleanly (cancels on pause/menu)
    // ---------------------------------------------------------------------
    var activePackage = null;
    var activeChunkIdx = CHUNKS_PER_PACKAGE;

    function emitParentTelemetry(profile) {
      drawLiveVisionHud();
      if (isTop) return;
      var p = ai.perception;
      var wasmOk = Boolean(window.__ZETA_WASM_BRIDGE__ && window.__ZETA_WASM_BRIDGE__.connected);
      try {
        window.parent.postMessage({
          type: 'GTA_AI_TELEMETRY',
          streamId: streamId,
          version: 'ZETA',
          scenario: profile.label,
          mode: ai.mode,
          tactic: ai.zetaBrain.tactic,
          instruction: ai.zetaBrain.instruction,
          think: ai.zetaBrain.think,
          brainStatus: ai.zetaBrain.brainStatus,
          visionSource: p.visionSource + (neuralState.ready ? '+NEURAL(' + neuralState.persons.length + 'P/' + neuralState.vehicles.length + 'V)' : '') + (wasmOk ? '+WASM' : ''),
          compactPkg: ai.lastCompactPkg,
          weapon: ai.combat.onFootAssumed ? ai.combat.weaponName : ('LÀN ' + (p.laneOffset >= 0 ? 'P' : 'T') + Math.round(Math.abs(p.laneOffset) * 100) + '%'),
          shots: ai.combat.shotsFired,
          laneOffset: Math.round(p.laneOffset * 100),
          curvature: Math.round(p.roadCurvature * 100),
          playerState: ai.worldState.playerState,
          vehicleState: ai.worldState.vehicleState,
          wanted: p.wantedLevel,
          confidence: Math.round(p.overallConfidence * 100),
          motion: Math.round(p.egoFlowAvg * 100),
          checkpoint: ai.navigation.checkpointIndex,
          controllerStatus: ai.controller.status,
          polls: ai.controller.gamepadPolls,
          verified: ai.controller.verifiedReactions
        }, window.location.origin);
      } catch (e) {}
    }

    function run200msPackageCycle() {
      var profile = getActiveProfile();
      if (!botEnabled) {
        activePackage = null;
        releaseAllKeys();
        ai.mode = 'PAUSED';
        ai.controller.status = 'PAUSED';
        emitParentTelemetry(profile);
        return;
      }

      var observed = observeScreen();
      var p = ai.perception;

      // Closed-loop action verification using peripheral ego-flow (immune to leg-running-against-wall illusion!)
      if (pendingVerifyAction) {
        var deltaFlow = p.egoFlow - pendingVerifyAction.flowBefore;
        var succeeded = !p.wallBlockedAhead && (p.egoFlowAvg >= 0.010 || p.egoFlow >= 0.012 || deltaFlow > 0.003);
        ai.shortTermMemory.push({
          mode: pendingVerifyAction.mode,
          steer: Number(pendingVerifyAction.steer.toFixed(2)),
          throttle: Number(pendingVerifyAction.throttle.toFixed(2)),
          laneOffset: Number(p.laneOffset.toFixed(2)),
          ok: succeeded
        });
        if (ai.shortTermMemory.length > 14) ai.shortTermMemory.shift();

        if (pendingVerifyAction.throttle > 0.30 || pendingVerifyAction.brake > 0.4) {
          if (succeeded) {
            ai.longTermMemory.successfulActions++;
            ai.longTermMemory.consecutiveUnverified = 0;
            ai.controller.verifiedReactions++;
            ai.navigation.verifiedDistanceUnits += p.egoFlow * 16;
            if (ai.navigation.verifiedDistanceUnits >= 28) {
              ai.navigation.verifiedDistanceUnits = 0;
              ai.navigation.checkpointIndex++;
              ai.navigation.activeStepIdx = (ai.navigation.activeStepIdx + 1) % ai.navigation.steps.length;
            }
          } else {
            ai.longTermMemory.failedActions++;
            ai.longTermMemory.consecutiveUnverified++;
          }
        }
        pendingVerifyAction = null;
      }

      ai.controller.hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : Boolean(window.__ZETA_ACTIVE__);
      var padPolledRecently = ai.controller.gamepadPolls > ai.controller.lastPollTick;
      ai.controller.lastPollTick = ai.controller.gamepadPolls;
      var kbActive = ai.controller.hasFocus || Boolean(window.__ZETA_ACTIVE__);
      if (ai.controller.verifiedReactions > 0 && (padPolledRecently || kbActive)) {
        ai.controller.status = 'VERIFIED';
      } else if (kbActive || padPolledRecently) {
        ai.controller.status = 'ACTIVE_KB_MOUSE';
      } else {
        ai.controller.status = 'NO_FOCUS';
      }

      updateWorldState(profile);

      if (ai.vehicleTransitionCooldown > 0) ai.vehicleTransitionCooldown--;
      if (ai.cameraAdjustCooldown > 0) ai.cameraAdjustCooldown--;
      if (ai.combat.weaponSwitchCooldown > 0) ai.combat.weaponSwitchCooldown--;
      if (ai.combat.intentHoldTicks > 0) ai.combat.intentHoldTicks--;
      ai.combat.phaseTicks++;

      if (profile.footOnly && !ai.combat.onFootAssumed) {
        ai.combat.onFootAssumed = true;
      }

      if (observed && !p.menuOrLoading && !ai.recovery.active) {
        if (p.wallBlockedAhead || (p.egoFlowAvg < 0.0085 && p.egoFlow < 0.010 && (ai.throttle > 0.20 || ai.brake > 0.35 || ai.combat.onFootAssumed))) {
          ai.stuckPackages++;
        } else {
          ai.stuckPackages = Math.max(0, ai.stuckPackages - 1);
        }
      }

      if (!observed || p.menuOrLoading) {
        activePackage = null;
        ai.mode = p.visionSource === 'LOADING_SCREEN' || p.visionSource === 'LOADING_SHADERS'
          ? 'LOADING'
          : 'OBSERVING';
        ai.throttle = 0;
        ai.brake = 0;
        ai.steer = 0;
        ai.handbrake = false;
        ai.combat.wantAim = false;
        ai.combat.wantFire = false;
        ai.combat.initialWeaponEquipped = false;
        releaseAllKeys();
        emitParentTelemetry(profile);
        return;
      }

      // Trigger asynchronous System 2 Brain updates on periodic interval or stage change (without blocking System 1!)
      var wantedChanged = p.wantedLevel !== lastWantedSeen;
      var damageStarted = p.damageAlert && !lastDamageSeen;
      lastWantedSeen = p.wantedLevel;
      lastDamageSeen = p.damageAlert;

      if (wantedChanged) {
        triggerSystem2Brain('wanted_star_update', profile);
      } else if (damageStarted) {
        triggerSystem2Brain('damage_alert', profile);
      } else if (ai.zetaBrain.updatesCount === 0 || Date.now() - ai.zetaBrain.lastUpdatedAt >= 5500) {
        triggerSystem2Brain('periodic_refresh', profile);
      }

      activePackage = buildZetaPackage(profile);
      activeChunkIdx = 0;
      ai.controller.packagesExecuted++;
      ai.lastCompactPkg = serializeCompactPackage(activePackage);
      ai.recentPackages.push(ai.lastCompactPkg);
      if (ai.recentPackages.length > 8) ai.recentPackages.shift();

      // Camera Intelligence
      var now = Date.now();
      if (ai.cameraAdjustCooldown === 0 && !ai.recovery.active && (
        (ai.worldState.cameraState === 'UNSTABLE_VIEW' && now - lastCamAdjustMs > 9000) ||
        (now - lastCamAdjustMs > profile.camSwitchSec * 1000)
      )) {
        lastCamAdjustMs = now;
        ai.cameraAdjustCooldown = 22;
        tapKey('KeyV', 'v', 86, 65);
      }

      pendingVerifyAction = {
        mode: ai.mode,
        steer: ai.steer,
        throttle: ai.throttle,
        brake: ai.brake,
        flowBefore: p.egoFlow
      };

      emitParentTelemetry(profile);
    }

    // Expose manual instant Brain/Reset hook for "Áp dụng ZETA" button
    window.__ZETA_APPLY_NOW__ = function (forceEnable) {
      if (forceEnable !== false) botEnabled = true;
      window.__ZETA_ACTIVE__ = Boolean(botEnabled);
      if (window.__ZETA_ACTIVE__ && typeof window.__ZETA_RESTORE_FOCUS__ === 'function') {
        window.__ZETA_RESTORE_FOCUS__();
      }
      ai.stuckPackages = 0;
      ai.recovery.active = false;
      ai.recovery.attempts = 0;
      ai.combat.wantAim = false;
      ai.combat.wantFire = false;
      ai.combat.initialWeaponEquipped = false;
      setMouseButton(0, false);
      setMouseButton(2, false);
      brainCooldownUntil = 0;
      lastBrainAttemptAt = 0;
      triggerSystem2Brain('manual_apply_zeta', getActiveProfile());
    };

    // Start MOSS-ZETA 200ms Fixed-Cadence Generator + 33.3ms (30Hz) Chunk Executor
    setInterval(run200msPackageCycle, PACKAGE_INTERVAL_MS);
    setInterval(function () {
      if (!botEnabled || ai.perception.menuOrLoading || !activePackage || activeChunkIdx >= activePackage.length) {
        return;
      }
      var chunk = activePackage[activeChunkIdx++];
      executeChunk(chunk);
    }, CHUNK_MS);
  }

  window.addEventListener('message', function (ev) {
    if (ev.origin !== window.location.origin) return;
    if (ev.data && ev.data.type === 'SET_AUTOPILOT') {
      botEnabled = Boolean(ev.data.enabled);
      window.__ZETA_ACTIVE__ = botEnabled;
      try {
        window.sessionStorage.setItem('gta_zeta_autopilot', botEnabled ? '1' : '0');
        window.localStorage.setItem('gta_zeta_autopilot', botEnabled ? '1' : '0');
      } catch (e) {}
      if (botEnabled) {
        if (typeof window.__ZETA_RESTORE_FOCUS__ === 'function') window.__ZETA_RESTORE_FOCUS__();
        installAutoPlayBot();
      }
    }
    if (ev.data && ev.data.type === 'APPLY_ZETA') {
      botEnabled = true;
      window.__ZETA_ACTIVE__ = true;
      try {
        window.sessionStorage.setItem('gta_zeta_autopilot', '1');
        window.localStorage.setItem('gta_zeta_autopilot', '1');
      } catch (e) {}
      if (typeof ev.data.scenario === 'string' && ev.data.scenario) {
        scenarioId = ev.data.scenario;
      }
      if (typeof window.__ZETA_RESTORE_FOCUS__ === 'function') window.__ZETA_RESTORE_FOCUS__();
      installAutoPlayBot();
      if (typeof window.__ZETA_APPLY_NOW__ === 'function') {
        window.__ZETA_APPLY_NOW__(true);
      }
    }
    if (ev.data && ev.data.type === 'SET_SCENARIO' && typeof ev.data.scenario === 'string') {
      scenarioId = ev.data.scenario;
    }
    if (ev.data && ev.data.type === 'SET_VISION_HUD' && typeof window.__ZETA_SET_VISION_HUD__ === 'function') {
      window.__ZETA_SET_VISION_HUD__(Boolean(ev.data.enabled));
    }
  });

  if (isAutopilot) {
    installAutoPlayBot();
  }
  setupCanvasCaptureHook();

  // =========================================================================
  // 3. STANDALONE BROADCAST FRAME & SCREEN RECORDER (?studio=1)
  // =========================================================================
  var shouldShowStudioOverlay = !isEmbed && (
    studioParam === '1' ||
    (studioParam !== '0' && isTop && (function () {
      try { return window.sessionStorage.getItem('gta_studio_active') === '1'; } catch (e) { return false; }
    })())
  );

  if (!shouldShowStudioOverlay) return;

  var STORAGE_KEY = 'racing_factory_game_branding_v1';
  var DEFAULT_BRANDING = {
    gameName: 'GTA V × SIÊU XE 3D',
    youtubeChannel: '@SpeedKingRacing',
    subscribeCallToAction: 'Subscribe to the channel and click the bell icon to show your support!',
    contentLanguage: 'vi',
    showRightAdOverlay: true,
    channelLogoDataUrl: ''
  };

  function loadBranding() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_BRANDING;
      return Object.assign({}, DEFAULT_BRANDING, JSON.parse(raw));
    } catch (e) {
      return DEFAULT_BRANDING;
    }
  }

  function injectStyles() {
    if (document.getElementById('gta-studio-styles')) return;
    var style = document.createElement('style');
    style.id = 'gta-studio-styles';
    style.textContent = [
      '#gta-studio-frame { position: fixed; inset: 0; pointer-events: none; z-index: 99990; box-sizing: border-box; border: 3px solid rgba(34, 211, 238, 0.55); box-shadow: inset 0 0 24px rgba(6, 182, 212, 0.25); font-family: system-ui, -apple-system, sans-serif; }',
      '#gta-studio-bar { position: fixed; top: 10px; left: 10px; pointer-events: auto; z-index: 99999; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 12px; background: rgba(7, 11, 24, 0.86); border: 1px solid rgba(56, 189, 248, 0.45); backdrop-filter: blur(8px); color: #f8fafc; font-size: 11px; }',
      '#gta-studio-bar button, #gta-studio-bar select { font-family: inherit; font-size: 11px; font-weight: 700; border-radius: 7px; padding: 4px 9px; cursor: pointer; border: 1px solid rgba(148, 163, 184, 0.35); background: #0f172a; color: #e2e8f0; }',
      '#gta-studio-bar button.rec-idle { background: #dc2626; border-color: #f87171; color: #fff; }',
      '#gta-studio-bar button.rec-on { background: #991b1b; border-color: #fca5a5; color: #fff; }',
      '#gta-studio-bar button.auto-on { background: rgba(245, 158, 11, 0.22); border-color: rgba(251, 191, 36, 0.65); color: #fde68a; }',
      '#gta-studio-bar button.bot-on { background: rgba(16, 185, 129, 0.22); border-color: rgba(52, 211, 153, 0.65); color: #6ee7b7; }',
      '#gta-studio-yt { position: fixed; top: 14px; right: 16px; pointer-events: none; z-index: 99995; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 12px; background: rgba(7, 11, 24, 0.84); border: 1px solid rgba(251, 191, 36, 0.45); color: #fff; }',
      '#gta-studio-yt img { width: 26px; height: 26px; border-radius: 999px; object-fit: cover; border: 1px solid rgba(255,255,255,0.4); }',
      '#gta-studio-banner { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); pointer-events: none; z-index: 99994; padding: 5px 16px; border-radius: 999px; background: rgba(10, 15, 30, 0.86); border: 1px solid rgba(251, 191, 36, 0.7); color: #fde68a; font-weight: 800; font-size: 12px; letter-spacing: 0.03em; white-space: nowrap; }',
      '#gta-studio-sub { position: fixed; bottom: 18px; right: 18px; pointer-events: none; z-index: 99995; display: none; align-items: center; gap: 8px; padding: 7px 15px; border-radius: 999px; background: linear-gradient(90deg, #b91c1c, #e11d48, #d97706); border: 1.5px solid rgba(253, 224, 71, 0.9); color: #fff; font-weight: 700; font-size: 12px; box-shadow: 0 4px 16px rgba(0,0,0,0.8); }'
    ].join('\n');
    document.head.appendChild(style);
  }

  function initStudioOverlay() {
    injectStyles();
    if (document.getElementById('gta-studio-frame')) return;

    var branding = loadBranding();

    var frame = document.createElement('div');
    frame.id = 'gta-studio-frame';
    document.body.appendChild(frame);

    var banner = document.createElement('div');
    banner.id = 'gta-studio-banner';
    banner.textContent = branding.gameName || 'GTA V × SIÊU XE 3D';
    document.body.appendChild(banner);

    var ytBox = document.createElement('div');
    ytBox.id = 'gta-studio-yt';
    if (!branding.showRightAdOverlay) ytBox.style.display = 'none';
    ytBox.innerHTML = (branding.channelLogoDataUrl
      ? '<img src="' + branding.channelLogoDataUrl + '" alt="Logo">'
      : '<svg viewBox="0 0 28 20" width="22" height="16"><rect width="28" height="20" rx="5" fill="#e11d48"/><path d="M11 6l7 4-7 4V6z" fill="#fff"/></svg>') +
      '<div style="line-height:1.15">' +
      '<div style="font-size:8px;letter-spacing:0.1em;color:#fecdd3;font-weight:700">' + (branding.contentLanguage === 'en' ? 'YOUTUBE CHANNEL' : 'KÊNH YOUTUBE') + '</div>' +
      '<div style="font-size:12px;font-weight:800;color:#fff">' + (branding.youtubeChannel || '@SpeedKingRacing').replace(/</g, '&lt;') + '</div>' +
      '</div>';
    document.body.appendChild(ytBox);

    var subBanner = document.createElement('div');
    subBanner.id = 'gta-studio-sub';
    subBanner.textContent = '🔔 ' + (branding.subscribeCallToAction || '');
    document.body.appendChild(subBanner);

    var bar = document.createElement('div');
    bar.id = 'gta-studio-bar';

    var recBtn = document.createElement('button');
    recBtn.className = 'rec-idle';
    recBtn.textContent = '● Tự Quay Màn Hình';

    var saveBtn = document.createElement('button');
    saveBtn.textContent = 'Lưu Clip Ngay';
    saveBtn.style.display = 'none';

    var botBtn = document.createElement('button');
    botBtn.className = botEnabled ? 'bot-on' : '';
    botBtn.textContent = 'MOSS-ZETA AI: ' + (botEnabled ? 'BẬT' : 'TẮT');
    botBtn.onclick = function () {
      botEnabled = !botEnabled;
      window.__ZETA_ACTIVE__ = botEnabled;
      try {
        window.sessionStorage.setItem('gta_zeta_autopilot', botEnabled ? '1' : '0');
        window.localStorage.setItem('gta_zeta_autopilot', botEnabled ? '1' : '0');
      } catch (e) {}
      if (botEnabled) {
        if (typeof window.__ZETA_RESTORE_FOCUS__ === 'function') window.__ZETA_RESTORE_FOCUS__();
        installAutoPlayBot();
      }
      botBtn.className = botEnabled ? 'bot-on' : '';
      botBtn.textContent = 'MOSS-ZETA AI: ' + (botEnabled ? 'BẬT' : 'TẮT');
    };

    var applyZetaBtn = document.createElement('button');
    applyZetaBtn.className = 'bot-on';
    applyZetaBtn.textContent = '⚡ Áp Dụng ZETA';
    applyZetaBtn.onclick = function () {
      botEnabled = true;
      window.__ZETA_ACTIVE__ = true;
      try {
        window.sessionStorage.setItem('gta_zeta_autopilot', '1');
        window.localStorage.setItem('gta_zeta_autopilot', '1');
      } catch (e) {}
      if (typeof window.__ZETA_RESTORE_FOCUS__ === 'function') window.__ZETA_RESTORE_FOCUS__();
      installAutoPlayBot();
      if (typeof window.__ZETA_APPLY_NOW__ === 'function') {
        window.__ZETA_APPLY_NOW__(true);
      }
      botBtn.className = 'bot-on';
      botBtn.textContent = 'MOSS-ZETA AI: BẬT';
      statusSpan.textContent = 'ĐÃ ÁP DỤNG ZETA 30Hz!';
    };

    var autoDlBtn = document.createElement('button');
    var autoDownload = true;
    autoDlBtn.className = 'auto-on';
    autoDlBtn.textContent = 'Tự Tải: BẬT';

    var chunkSel = document.createElement('select');
    chunkSel.innerHTML = '<option value="60">Cắt mỗi 60s</option><option value="30">Cắt mỗi 30s</option><option value="120">Cắt mỗi 120s</option><option value="0">Quay liên tục</option>';

    var statusSpan = document.createElement('span');
    statusSpan.style.fontFamily = 'monospace';
    statusSpan.style.color = '#38bdf8';
    statusSpan.textContent = 'Sẵn sàng';

    var backBtn = document.createElement('button');
    backBtn.textContent = 'Về Studio';
    backBtn.onclick = function () {
      window.location.href = '/';
    };

    bar.appendChild(recBtn);
    bar.appendChild(saveBtn);
    bar.appendChild(applyZetaBtn);
    bar.appendChild(botBtn);
    bar.appendChild(autoDlBtn);
    bar.appendChild(chunkSel);
    bar.appendChild(statusSpan);
    bar.appendChild(backBtn);
    document.body.appendChild(bar);

    setInterval(function () {
      var st = window.__GTA_AI_STATE__;
      if (st && botEnabled && !stream) {
        var conf = st.perception ? Math.round((st.perception.overallConfidence || 0) * 100) : 0;
        var vis = st.perception ? st.perception.visionSource : 'INIT';
        var brain = st.zetaBrain ? st.zetaBrain.brainStatus : '';
        statusSpan.textContent = 'ZETA · ' + st.mode + ' · ' + vis + ' (' + conf + '%) · ' + brain;
      }
    }, 500);

    autoDlBtn.onclick = function () {
      autoDownload = !autoDownload;
      autoDlBtn.className = autoDownload ? 'auto-on' : '';
      autoDlBtn.textContent = 'Tự Tải: ' + (autoDownload ? 'BẬT' : 'TẮT');
    };

    var stream = null;
    var recorder = null;
    var chunks = [];
    var recTimer = null;
    var secs = 0;
    var chunkIndex = 1;
    var restarting = false;

    function pickMime() {
      var list = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      for (var i = 0; i < list.length; i++) {
        if (window.MediaRecorder && MediaRecorder.isTypeSupported(list[i])) return list[i];
      }
      return 'video/webm';
    }

    function downloadBlob(blob, idx) {
      var ext = blob.type.indexOf('mp4') !== -1 ? 'mp4' : 'webm';
      var name = 'GTA_V_Studio_Clip_' + idx + '_' + new Date().toISOString().slice(11, 19).replace(/:/g, '-') + '.' + ext;
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 300);
      statusSpan.textContent = 'Đã tải: ' + name;
    }

    function startSegment() {
      if (!stream) return;
      chunks = [];
      secs = 0;
      var mime = pickMime();
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 });
      recorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = function () {
        if (chunks.length > 0 && autoDownload) {
          var blob = new Blob(chunks, { type: mime });
          downloadBlob(blob, chunkIndex++);
        }
        if (restarting && stream && stream.active) {
          restarting = false;
          startSegment();
        }
      };
      recorder.start(500);
      recBtn.className = 'rec-on';
      recBtn.textContent = '■ Dừng Quay';
      saveBtn.style.display = 'inline-block';
    }

    function stopAll() {
      restarting = false;
      if (recTimer) {
        clearInterval(recTimer);
        recTimer = null;
      }
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
      }
      if (stream) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        stream = null;
      }
      recBtn.className = 'rec-idle';
      recBtn.textContent = '● Tự Quay Màn Hình';
      saveBtn.style.display = 'none';
      statusSpan.textContent = 'Đã dừng';
    }

    recBtn.onclick = async function () {
      if (stream) {
        stopAll();
        return;
      }
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 60 },
          audio: true,
          preferCurrentTab: true,
          selfBrowserSurface: 'include'
        });
        stream.getVideoTracks()[0].onended = stopAll;
        startSegment();
        recTimer = setInterval(function () {
          secs++;
          var m = Math.floor(secs / 60);
          var s = secs % 60;
          statusSpan.textContent = 'REC ' + m + ':' + (s < 10 ? '0' : '') + s;
          if (secs >= 20 && secs <= 26 && branding.subscribeCallToAction) {
            subBanner.style.display = 'flex';
          } else {
            subBanner.style.display = 'none';
          }
          var limit = Number(chunkSel.value || 0);
          if (limit > 0 && secs >= limit && recorder && recorder.state === 'recording') {
            restarting = true;
            recorder.stop();
          }
        }, 1000);
      } catch (err) {
        statusSpan.textContent = 'Đã hủy chọn màn hình';
      }
    };

    saveBtn.onclick = function () {
      if (recorder && recorder.state === 'recording') {
        restarting = true;
        recorder.stop();
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStudioOverlay);
  } else {
    initStudioOverlay();
  }
})();
