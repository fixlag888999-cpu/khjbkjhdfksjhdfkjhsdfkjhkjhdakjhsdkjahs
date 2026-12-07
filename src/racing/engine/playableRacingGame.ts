import * as THREE from 'three';
import { safeGetPointAt, safeGetTangentAt, getSafeCurveU } from './curveUtils';
import { audioEngine } from './audioEngine';
import { commentaryEngine } from './commentaryEngine';
import { carModelManager } from './carModelManager';
import { generatePointsForLayout } from './trackLayouts';
import { getTrackVisualTheme, createRoadTexture, getTrackColorForInstance, getSkyGroundPaletteForInstance } from './trackThemes';
import { createGrassTerrainTexture, createSkyAtmosphereTexture } from './trackGenerator';
import { SpatialAudioSource, SpatialCameraListener } from './audioSpatialDirector';
import { groundImageManager } from './groundImageManager';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type DrivingAssistMode = 'BEGINNER' | 'SPORT' | 'SIMULATION';
export type PlayerCameraType =
  | 'CHASE'
  | 'HELICOPTER'
  | 'DRONE'
  | 'OVERHEAD'
  | 'HEAD_ON'
  | 'TRACKSIDE'
  | 'FIXED_ROADSIDE_30'
  | 'COCKPIT'
  | 'HOOD'
  | 'BUMPER'
  | 'CINEMATIC';
export type WeatherType = 'SUNNY' | 'RAIN' | 'SUNSET' | 'NIGHT';

export interface PerformanceStats {
  fps: number;
  avgFrameTimeMs: number;
  gameThreadMs: number;
  renderThreadMs: number;
  gpuTimeMs: number;
  onePercentLowFps: number;
  zeroPointOnePercentLowFps: number;
  bottleneck: 'BALANCED' | 'GPU BOUND' | 'CPU GAME THREAD' | 'RENDER THREAD';
  drawCalls: number;
  triangles: number;
}

export interface PlayerCarTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number; // 0 = R, 1..6
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  isDrifting: boolean;
  driftAngle: number;
  isAbsActive: boolean;
  isTcsActive: boolean;
  gForceLat: number;
  gForceLong: number;
  lap: number;
  rank: number;
  lapProgress: number; // 0..1
  currentLapTime: number;
  bestLapTime: number;
  lastLapTime: number;
  isWrongWay: boolean;
  damagePct: number;
  aiMode?: string;
  aiConfidence?: number;
}

export interface AICarRival {
  id: string;
  name: string;
  driverName: string;
  color: number;
  lapProgress: number;
  lateralOffset: number;
  targetLateralOffset: number;
  laneChangeTimer: number;
  speed: number;
  targetSpeed: number;
  maxSpeed: number;
  lap: number;
  rank: number;
  meshGroup: THREE.Group;
  wheels: THREE.Mesh[];
  meshIndex: number;
  isDrifting: boolean;
  isHyperBoosting: boolean;
  overtakePullAwayDist: number;
  attackPhaseTimer: number;
  nitroCooldown: number;
}

export class PlayableRacingGame {
  public canvas: HTMLCanvasElement;
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;

  // Track & Spline
  public currentLayout: string = 'GRAND_PRIX_OVAL';
  public trackCurve!: THREE.CatmullRomCurve3;
  public totalTrackLength: number = 35000;
  public trackMeshGroup: THREE.Group = new THREE.Group();
  public trackWidth: number = 14.0;

  // Weather & Lighting
  public currentWeather: WeatherType = 'SUNSET';
  public dirLight!: THREE.DirectionalLight;
  public ambientLight!: THREE.AmbientLight;
  public rainParticles?: THREE.Points;
  private hasCustomBgImage: boolean = false;

  // Player Vehicle
  public playerGroup: THREE.Group = new THREE.Group();
  public playerWheels: THREE.Mesh[] = [];
  public playerHeadlights: THREE.SpotLight[] = [];
  public playerTaillights: THREE.Mesh[] = [];

  // Vehicle Mechanics
  public playerSpeed: number = 0; // km/h
  public playerRpm: number = 900;
  public playerGear: number = 1;
  public playerLapProgress: number = 0.02;
  public playerLateralOffset: number = -0.2; // -1 to 1
  public playerSteerAngle: number = 0;
  public playerLap: number = 1;
  public playerTotalScore: number = 0;
  public isDrifting: boolean = false;
  public driftAngle: number = 0;
  public damagePct: number = 0;

  // Assists
  public assistMode: DrivingAssistMode = 'SPORT';
  public isAbsActive: boolean = false;
  public isTcsActive: boolean = false;

  // Camera settings (Góc nhìn rộng thể thao 68° mở rộng lên 90° khi chạy 500 km/h)
  public cameraMode: PlayerCameraType = 'CHASE';
  private smoothedCamPos = new THREE.Vector3();
  private smoothedCamLookAt = new THREE.Vector3();
  private camBaseFov = 68;
  private camCurrentFov = 68;
  private smoothedDelta: number = 0.0166;
  private isSoftwareGl: boolean = false;
  private isMiniStream: boolean = false;
  private resizeObserver: ResizeObserver | null = null;
  private tracksideStationPos = new THREE.Vector3();
  private tracksideStationU: number = 0;
  private hasTracksideStation: boolean = false;
  private fixedRoadsidePos = new THREE.Vector3();
  private fixedRoadsideLookAt = new THREE.Vector3();
  private fixedRoadsideU: number = 0;
  private hasFixedRoadside: boolean = false;
  private aerialWorldDir = new THREE.Vector3(0.65, 0, -0.76);
  private aerialWorldRight = new THREE.Vector3(-0.76, 0, -0.65);
  private hasAerialWorldAnchor: boolean = false;
  private readonly _camUp = new THREE.Vector3(0, 1, 0);
  private readonly _camForward = new THREE.Vector3();
  private readonly _camCarUp = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();
  private readonly _targetCamPos = new THREE.Vector3();
  private readonly _targetLookAt = new THREE.Vector3();
  private readonly _camTmpVec = new THREE.Vector3();
  private readonly _audioCamDir = new THREE.Vector3();
  private readonly _physPt = new THREE.Vector3();
  private readonly _physTan = new THREE.Vector3();
  private readonly _physRight = new THREE.Vector3();
  private readonly _physUp = new THREE.Vector3();
  private readonly _physCarPos = new THREE.Vector3();
  private readonly _physBasisMat = new THREE.Matrix4();
  private readonly _physFwd = new THREE.Vector3();
  private readonly _aiTanA = new THREE.Vector3();
  private readonly _aiTanB = new THREE.Vector3();
  private readonly _aiTmpVec = new THREE.Vector3();
  private aiModeLabel: string = 'CRUISE';
  private aiConfidenceScore: number = 0.96;
  private aiStuckTimer: number = 0;
  private aiRecoveryTimer: number = 0;
  private aiLaneScores = new Float64Array(5);
  private perfRingBuffer = new Float64Array(240);
  private perfSortScratch = new Float64Array(240);
  private perfRingIndex: number = 0;
  private perfRingCount: number = 0;
  private lastAudioUpdateMs: number = 0;
  private lastLeaderboardUpdateMs: number = 0;
  private spatialCarsCache: SpatialAudioSource[] = [];
  private leaderboardScoresCache: Array<{ id: string; score: number }> = [];

  // Supersonic Wind Streaks effect
  private speedStreaks?: THREE.LineSegments;

  // AI Rivals & Autopilot
  public aiRivals: AICarRival[] = [];
  public speedMultiplier: number = 2.0;
  public autoDrive: boolean = false;
  public autoDriveSeed: number = 0;
  public loopForever: boolean = false;

  // Controls input state
  public input = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false
  };

  // Timing & Laps
  public raceState: 'COUNTDOWN' | 'RACING' | 'FINISHED' = 'COUNTDOWN';
  public countdownTimer: number = 3.9;
  public currentLapTime: number = 0;
  public bestLapTime: number = 0;
  public lastLapTime: number = 0;
  public isWrongWay: boolean = false;
  public totalLaps: number = 3;
  private prevPlayerRank: number = 8;

  // Performance Profiler (F3)
  public frameTimes: number[] = [];
  public perfStats: PerformanceStats = {
    fps: 250,
    avgFrameTimeMs: 4.0,
    gameThreadMs: 0.8,
    renderThreadMs: 1.5,
    gpuTimeMs: 1.7,
    onePercentLowFps: 240,
    zeroPointOnePercentLowFps: 220,
    bottleneck: 'BALANCED',
    drawCalls: 45,
    triangles: 12500
  };
  public fpsCap: number = 0; // 0 = Uncapped (>=250 FPS), or 250 / 120 / 60
  public vsyncEnabled: boolean = false;

  // Internal loop
  private animFrameId: number | null = null;
  private timeoutId: number | null = null;
  private frameChannel: MessageChannel | null = null;
  private manualStep: boolean = false;
  private lastTimestamp: number = 0;
  private isDestroyed: boolean = false;
  private isRunning: boolean = false;
  private lastTelemetryEmitTime: number = 0;
  private lastPerfEmitTime: number = 0;
  private lastCountdownSent: number = -1;

  // Callbacks
  public onTelemetryUpdate?: (t: PlayerCarTelemetry) => void;
  public onPerfUpdate?: (p: PerformanceStats) => void;
  public onCountdownTick?: (n: number) => void;
  public onAfterRender?: (canvas: HTMLCanvasElement) => void;

  constructor(
    canvas: HTMLCanvasElement,
    options?: {
      isMiniStream?: boolean;
      initialLayout?: string;
      initialWeather?: WeatherType;
      initialCameraMode?: PlayerCameraType;
      autoDriveSeed?: number;
      manualStep?: boolean;
    }
  ) {
    this.canvas = canvas;
    this.isMiniStream = Boolean(options?.isMiniStream);
    this.manualStep = Boolean(options?.manualStep);
    if (options?.initialLayout) this.currentLayout = options.initialLayout;
    if (options?.initialWeather) this.currentWeather = options.initialWeather;
    if (options?.initialCameraMode) this.cameraMode = options.initialCameraMode;
    if (typeof options?.autoDriveSeed === 'number') this.autoDriveSeed = options.autoDriveSeed;

    let isSoftwareGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl = probeCanvas.getContext('webgl2');
      if (!probeGl) {
        isSoftwareGl = true;
      } else {
        const ext = probeGl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER;
        const gpuName = String(probeGl.getParameter(param) || '');
        probeGl.getExtension('WEBGL_lose_context')?.loseContext();
        isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuName);
      }
    } catch {
      isSoftwareGl = false;
    }
    this.isSoftwareGl = isSoftwareGl;

    // Uniformly crisp WebGL Renderer across solo, dual, and 10-stream views
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.isMiniStream,
      alpha: false
    });
    const parent = canvas.parentElement;
    const initialW = Math.max(200, parent?.clientWidth || canvas.clientWidth || window.innerWidth || 1280);
    const initialH = Math.max(200, parent?.clientHeight || canvas.clientHeight || window.innerHeight || 720);
    this.renderer.setPixelRatio(this.computeCrispPixelRatio(initialW, initialH));
    this.renderer.setSize(initialW, initialH, false);
    this.renderer.shadowMap.enabled = !isSoftwareGl && !this.isMiniStream;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;

    this.scene = new THREE.Scene();
    this.scene.environmentIntensity = 0.24;
    if (!this.isMiniStream) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      } catch {
        // ignore if PMREM unavailable
      }
    }

    this.camera = new THREE.PerspectiveCamera(
      this.camBaseFov,
      initialW / initialH,
      0.2,
      25000
    );

    this.initScene();
    this.buildTrack();
    this.buildPlayerCar();
    this.buildAIRivals();
    this.setupWeather(this.currentWeather);
    this.updatePlayerPhysics(0.016);
    this.initCameraPosition();

    // Bind window resize & container ResizeObserver (luôn sắc nét khi thu nhỏ cửa sổ hay Ctrl+Lăn chuột)
    window.addEventListener('resize', this.handleResize);
    if (parent && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.handleResize();
      });
      this.resizeObserver.observe(parent);
    }
  }

  private computeCrispPixelRatio(w: number, h: number): number {
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    if (this.isSoftwareGl) {
      return Math.min(Math.max(1.0, dpr), 1.35);
    }
    if (this.isMiniStream) {
      // Guarantee uniform crisp density (~720px+ min backing axis) across all compact 10-stream tiles
      const tileScale = Math.max(dpr * 1.35, 720 / Math.max(200, Math.min(w, h)));
      const maxTileBuf = Math.min(1920 / Math.max(200, w), 1920 / Math.max(200, h));
      return Math.max(1.35, Math.min(2.25, Math.min(tileScale, maxTileBuf)));
    }
    const targetScale = Math.max(dpr * 1.35, 1920 / Math.max(320, w), 1080 / Math.max(240, h));
    const maxDprForBuf = Math.min(2560 / Math.max(320, w), 1440 / Math.max(240, h));
    return Math.max(1.25, Math.min(2.25, Math.min(targetScale, maxDprForBuf)));
  }

  public handleResize = () => {
    if (!this.canvas || this.isDestroyed) return;
    const parent = this.canvas.parentElement;
    const w = Math.max(200, parent?.clientWidth || this.canvas.clientWidth || window.innerWidth || 1280);
    const h = Math.max(200, parent?.clientHeight || this.canvas.clientHeight || window.innerHeight || 720);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.computeCrispPixelRatio(w, h));
    this.renderer.setSize(w, h, false);
  };

  private initScene() {
    this.ambientLight = new THREE.AmbientLight(0xffeedd, 0.50);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    this.dirLight.position.set(120, 180, 80);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 1024;
    this.dirLight.shadow.mapSize.height = 1024;
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 500;
    this.dirLight.shadow.camera.left = -150;
    this.dirLight.shadow.camera.right = 150;
    this.dirLight.shadow.camera.top = 150;
    this.dirLight.shadow.camera.bottom = -150;
    this.scene.add(this.dirLight);

    // Ground plane (Mở rộng 35,000m x 35,000m cho đại lộ đua 10x - 8x8 subdivisions tối ưu)
    const groundGeo = new THREE.PlaneGeometry(35000, 35000, 8, 8);
    const userGroundTex = groundImageManager.getTextureForInstance(1, 42);
    const initialPalette = getSkyGroundPaletteForInstance(1, 42);
    const defaultGroundTex = userGroundTex || createGrassTerrainTexture(initialPalette.ground, 42);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: defaultGroundTex,
      emissive: userGroundTex ? 0x000000 : initialPalette.ground,
      emissiveIntensity: userGroundTex ? 0 : 0.20,
      roughness: 0.90,
      metalness: 0.02,
      envMapIntensity: 0.20
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.name = 'GROUND_TERRAIN_MESH';
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.1;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private buildTrack() {
    // Dọn sạch meshes cũ nếu có
    while (this.trackMeshGroup.children.length > 0) {
      this.trackMeshGroup.remove(this.trackMeshGroup.children[0]);
    }

    // Sinh đường đua từ 100 cấu trúc độc nhất, quy mô 10x (~32km - 42km)
    const points = generatePointsForLayout(this.currentLayout, 42);

    this.trackCurve = new THREE.CatmullRomCurve3(points, true, 'centripetal', 0.5);
    this.trackCurve.arcLengthDivisions = 6000;
    this.totalTrackLength = this.trackCurve.getLength();

    // Road Ribbon Mesh (1400 segments mượt mà, tối ưu GPU)
    const segments = 1400;
    const roadHalfWidth = this.trackWidth / 2;
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // Chọn 1 màu sắc tươi sáng rực rỡ từ 50 màu cho layout đường đua hiện tại
    let layoutSeed = 0;
    for (let i = 0; i < this.currentLayout.length; i++) {
      layoutSeed = (layoutSeed * 31 + this.currentLayout.charCodeAt(i)) >>> 0;
    }
    const roadTheme = getTrackColorForInstance(1, layoutSeed || 42);
    const roadCol = new THREE.Color(roadTheme.hex);

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const pt = safeGetPointAt(this.trackCurve, u);
      const tg = safeGetTangentAt(this.trackCurve, u);
      const normal = new THREE.Vector3().crossVectors(tg, new THREE.Vector3(0, 1, 0)).normalize();

      const left = pt.clone().addScaledVector(normal, -roadHalfWidth);
      const right = pt.clone().addScaledVector(normal, roadHalfWidth);

      positions.push(left.x, left.y + 0.12, left.z);
      positions.push(right.x, right.y + 0.12, right.z);

      colors.push(roadCol.r, roadCol.g, roadCol.b);
      colors.push(roadCol.r, roadCol.g, roadCol.b);

      uvs.push(0, (i / segments) * 450);
      uvs.push(1, (i / segments) * 450);

      if (i < segments) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const theme = getTrackVisualTheme(this.currentLayout);
    const roadTexture = createRoadTexture(theme, layoutSeed || 42);
    if (roadTexture && this.renderer) {
      roadTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      roadTexture.needsUpdate = true;
    }

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: roadTexture,
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.14,
      side: THREE.DoubleSide
    });

    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.trackMeshGroup.add(roadMesh);

    // =========================================================================
    // VẠCH KẺ ĐƯỜNG SẮC NÉT & TỐI ƯU TAM GIÁC 6X
    const centerLinesCount = 850;
    const lineGeo = new THREE.PlaneGeometry(theme.centerLineWidth, 6.5);
    lineGeo.rotateX(-Math.PI / 2);
    const lineMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.centerLineColor).multiplyScalar(0.82),
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const centerLinesMesh = new THREE.InstancedMesh(lineGeo, lineMat, centerLinesCount);
    centerLinesMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const dummy = new THREE.Object3D();

    for (let i = 0; i < centerLinesCount; i++) {
      const u = i / centerLinesCount;
      const pt = safeGetPointAt(this.trackCurve, u);
      const tg = safeGetTangentAt(this.trackCurve, u);

      dummy.position.set(pt.x, pt.y + 0.16, pt.z);
      dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      centerLinesMesh.setMatrixAt(i, dummy.matrix);
    }
    centerLinesMesh.instanceMatrix.needsUpdate = true;
    this.trackMeshGroup.add(centerLinesMesh);

    // CỘT TIÊU VEN ĐƯỜNG & CỘT ĐÈN - GIẢM ĐI 3 LẦN THEO YÊU CẦU NGƯỜI DÙNG
    const up = new THREE.Vector3(0, 1, 0);
    const bollardCount = 460;
    const bollardHeight = 1.8;
    const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, bollardHeight, 8);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.8 });
    const leftBollardsMesh = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCount);
    const rightBollardsMesh = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCount);
    leftBollardsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    rightBollardsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const capGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.35, 8);
    const capMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.bollardReflectorColor).multiplyScalar(0.75) });
    const leftCapsMesh = new THREE.InstancedMesh(capGeo, capMat, bollardCount);
    const rightCapsMesh = new THREE.InstancedMesh(capGeo, capMat, bollardCount);
    leftCapsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    rightCapsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    for (let b = 0; b < bollardCount; b++) {
      const u = b / bollardCount;
      const pt = safeGetPointAt(this.trackCurve, u);
      const tg = safeGetTangentAt(this.trackCurve, u);
      const normal = new THREE.Vector3().crossVectors(tg, up).normalize();

      const pL = pt.clone().addScaledVector(normal, roadHalfWidth + 1.2);
      dummy.position.set(pL.x, pL.y + bollardHeight / 2, pL.z);
      dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      leftBollardsMesh.setMatrixAt(b, dummy.matrix);

      dummy.position.set(pL.x, pL.y + bollardHeight - 0.15, pL.z);
      dummy.updateMatrix();
      leftCapsMesh.setMatrixAt(b, dummy.matrix);

      const pR = pt.clone().addScaledVector(normal, -roadHalfWidth - 1.2);
      dummy.position.set(pR.x, pR.y + bollardHeight / 2, pR.z);
      dummy.updateMatrix();
      rightBollardsMesh.setMatrixAt(b, dummy.matrix);

      dummy.position.set(pR.x, pR.y + bollardHeight - 0.15, pR.z);
      dummy.updateMatrix();
      rightCapsMesh.setMatrixAt(b, dummy.matrix);
    }
    leftBollardsMesh.instanceMatrix.needsUpdate = true;
    rightBollardsMesh.instanceMatrix.needsUpdate = true;
    leftCapsMesh.instanceMatrix.needsUpdate = true;
    rightCapsMesh.instanceMatrix.needsUpdate = true;
    this.trackMeshGroup.add(leftBollardsMesh, rightBollardsMesh, leftCapsMesh, rightCapsMesh);

    // Cột đèn cao tầng chiếu sáng (Tall Highway Light Poles - Giảm 3 lần)
    const tallPoleCount = 115;
    const tallPoleHeight = 12;
    const tallPoleGeo = new THREE.CylinderGeometry(0.25, 0.35, tallPoleHeight, 8);
    const tallPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.25 });
    const leftTallPolesMesh = new THREE.InstancedMesh(tallPoleGeo, tallPoleMat, tallPoleCount);
    const rightTallPolesMesh = new THREE.InstancedMesh(tallPoleGeo, tallPoleMat, tallPoleCount);

    const tallLampGeo = new THREE.BoxGeometry(1.6, 0.3, 0.8);
    const tallLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.lampColor).multiplyScalar(0.65) });
    const leftTallLampsMesh = new THREE.InstancedMesh(tallLampGeo, tallLampMat, tallPoleCount);
    const rightTallLampsMesh = new THREE.InstancedMesh(tallLampGeo, tallLampMat, tallPoleCount);

    for (let p = 0; p < tallPoleCount; p++) {
      const u = p / tallPoleCount;
      const pt = safeGetPointAt(this.trackCurve, u);
      const tg = safeGetTangentAt(this.trackCurve, u);
      const normal = new THREE.Vector3().crossVectors(tg, up).normalize();

      const pL = pt.clone().addScaledVector(normal, roadHalfWidth + 3.8);
      dummy.position.set(pL.x, pL.y + tallPoleHeight / 2, pL.z);
      dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      leftTallPolesMesh.setMatrixAt(p, dummy.matrix);

      dummy.position.set(pL.x, pL.y + tallPoleHeight, pL.z);
      dummy.updateMatrix();
      leftTallLampsMesh.setMatrixAt(p, dummy.matrix);

      const pR = pt.clone().addScaledVector(normal, -roadHalfWidth - 3.8);
      dummy.position.set(pR.x, pR.y + tallPoleHeight / 2, pR.z);
      dummy.updateMatrix();
      rightTallPolesMesh.setMatrixAt(p, dummy.matrix);

      dummy.position.set(pR.x, pR.y + tallPoleHeight, pR.z);
      dummy.updateMatrix();
      rightTallLampsMesh.setMatrixAt(p, dummy.matrix);
    }
    leftTallPolesMesh.instanceMatrix.needsUpdate = true;
    rightTallPolesMesh.instanceMatrix.needsUpdate = true;
    leftTallLampsMesh.instanceMatrix.needsUpdate = true;
    rightTallLampsMesh.instanceMatrix.needsUpdate = true;
    this.trackMeshGroup.add(leftTallPolesMesh, rightTallPolesMesh, leftTallLampsMesh, rightTallLampsMesh);

    // Gờ mép đường (curb) 2 bên tối ưu bằng InstancedMesh (chỉ 2 draw calls)
    const curbSegments = 90;
    const activeCurbSegments: number[] = [];
    for (let i = 0; i < curbSegments; i += 2) {
      if ((i / 2) % 3 === 2) continue;
      activeCurbSegments.push(i);
    }

    const totalCurbs = activeCurbSegments.length * 2; // trái + phải
    const countWhite = Math.ceil(totalCurbs / 2);
    const countRed = Math.floor(totalCurbs / 2);

    const curbGeo = new THREE.BoxGeometry(0.8, 0.2, 4.0);
    const curbMatWhite = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65, envMapIntensity: 0.18 });
    const curbMatRed = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.65, envMapIntensity: 0.18 });

    const whiteCurbsMesh = new THREE.InstancedMesh(curbGeo, curbMatWhite, Math.max(1, countWhite));
    const redCurbsMesh = new THREE.InstancedMesh(curbGeo, curbMatRed, Math.max(1, countRed));
    whiteCurbsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    redCurbsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    let idxWhite = 0;
    let idxRed = 0;
    const curbMat4 = new THREE.Matrix4();
    const curbPos = new THREE.Vector3();
    const curbQuat = new THREE.Quaternion();
    const curbScale = new THREE.Vector3(1, 1, 1);
    const zUnit = new THREE.Vector3(0, 0, 1);
    const yUnit = new THREE.Vector3(0, 1, 0);

    for (const i of activeCurbSegments) {
      const u = i / curbSegments;
      const pt = safeGetPointAt(this.trackCurve, u);
      const tg = safeGetTangentAt(this.trackCurve, u);
      const normal = new THREE.Vector3().crossVectors(tg, yUnit).normalize();
      curbQuat.setFromUnitVectors(zUnit, tg);

      const isWhite = (i / 2) % 2 === 0;

      // Left curb
      curbPos.copy(pt).addScaledVector(normal, -roadHalfWidth - 0.4);
      curbMat4.compose(curbPos, curbQuat, curbScale);
      if (isWhite) {
        whiteCurbsMesh.setMatrixAt(idxWhite++, curbMat4);
      } else {
        redCurbsMesh.setMatrixAt(idxRed++, curbMat4);
      }

      // Right curb
      curbPos.copy(pt).addScaledVector(normal, roadHalfWidth + 0.4);
      curbMat4.compose(curbPos, curbQuat, curbScale);
      if (isWhite) {
        whiteCurbsMesh.setMatrixAt(idxWhite++, curbMat4);
      } else {
        redCurbsMesh.setMatrixAt(idxRed++, curbMat4);
      }
    }

    whiteCurbsMesh.instanceMatrix.needsUpdate = true;
    redCurbsMesh.instanceMatrix.needsUpdate = true;
    this.trackMeshGroup.add(whiteCurbsMesh, redCurbsMesh);

    // Vạch xuất phát / về đích phẳng F1 trên mặt đường (Không có cổng chắn ngang đường)
    const startPt = safeGetPointAt(this.trackCurve, 0);
    const startTg = safeGetTangentAt(this.trackCurve, 0).clone().normalize();
    const startNorm = new THREE.Vector3().crossVectors(startTg, new THREE.Vector3(0, 1, 0)).normalize();

    const finishLineGeo = new THREE.PlaneGeometry(this.trackWidth, 3.5);
    const finishCanvas = document.createElement('canvas');
    finishCanvas.width = 512;
    finishCanvas.height = 128;
    const fCtx = finishCanvas.getContext('2d')!;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 16; c++) {
        fCtx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0f172a';
        fCtx.fillRect(c * 32, r * 32, 32, 32);
      }
    }
    const finishTex = new THREE.CanvasTexture(finishCanvas);
    finishTex.colorSpace = THREE.SRGBColorSpace;
    if (this.renderer) {
      finishTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    }
    const finishMat = new THREE.MeshBasicMaterial({
      map: finishTex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    const finishMesh = new THREE.Mesh(finishLineGeo, finishMat);
    finishMesh.position.copy(startPt);
    finishMesh.position.y += 0.14;
    finishMesh.quaternion.copy(
      new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(startNorm, startTg, new THREE.Vector3(0, 1, 0))
      )
    );
    this.trackMeshGroup.add(finishMesh);
    this.scene.add(this.trackMeshGroup);
  }

  private buildPlayerCar() {
    // High-End Sports GT Car Mesh
    this.playerGroup = new THREE.Group();

    // Body
    const bodyGeo = new THREE.BoxGeometry(2.1, 0.65, 4.4);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb, // Metallic Racing Blue
      roughness: 0.25,
      metalness: 0.85
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.55;
    body.castShadow = true;
    this.playerGroup.add(body);

    // Cabin
    const cabinGeo = new THREE.BoxGeometry(1.6, 0.5, 2.2);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.1,
      metalness: 0.9,
      transmission: 0.6,
      transparent: true
    });
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.position.set(0, 1.0, -0.2);
    cabin.castShadow = true;
    this.playerGroup.add(cabin);

    // Rear Wing
    const wingGeo = new THREE.BoxGeometry(2.0, 0.08, 0.4);
    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4, metalness: 0.8 });
    const wing = new THREE.Mesh(wingGeo, carbonMat);
    wing.position.set(0, 1.15, -2.0);
    this.playerGroup.add(wing);

    // Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.35, 20);
    wheelGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.9 });

    const wheelOffsets = [
      { x: -1.05, y: 0.38, z: 1.35 },
      { x: 1.05, y: 0.38, z: 1.35 },
      { x: -1.05, y: 0.38, z: -1.35 },
      { x: 1.05, y: 0.38, z: -1.35 }
    ];

    this.playerWheels = [];
    wheelOffsets.forEach(pos => {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(pos.x, pos.y, pos.z);
      wheel.castShadow = true;
      this.playerGroup.add(wheel);
      this.playerWheels.push(wheel);
    });

    // Headlights (Disabled)
    const hlMat = new THREE.MeshBasicMaterial({ color: 0x334155 });
    const hlGeo = new THREE.BoxGeometry(0.35, 0.12, 0.05);

    const hlLeft = new THREE.Mesh(hlGeo, hlMat);
    hlLeft.position.set(-0.7, 0.58, 2.21);
    this.playerGroup.add(hlLeft);

    const hlRight = new THREE.Mesh(hlGeo, hlMat);
    hlRight.position.set(0.7, 0.58, 2.21);
    this.playerGroup.add(hlRight);

    // Spotlights disabled per user request
    const spotLeft = new THREE.SpotLight(0xffffff, 0, 80, Math.PI / 6, 0.3);
    spotLeft.position.set(-0.7, 0.6, 2.2);
    spotLeft.visible = false;
    this.playerGroup.add(spotLeft);
    this.playerHeadlights.push(spotLeft);

    const spotRight = new THREE.SpotLight(0xffffff, 0, 80, Math.PI / 6, 0.3);
    spotRight.position.set(0.7, 0.6, 2.2);
    spotRight.visible = false;
    this.playerGroup.add(spotRight);
    this.playerHeadlights.push(spotRight);

    // Taillights
    const tlMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
    const tlGeo = new THREE.BoxGeometry(0.4, 0.1, 0.05);

    const tlLeft = new THREE.Mesh(tlGeo, tlMat);
    tlLeft.position.set(-0.7, 0.6, -2.21);
    this.playerGroup.add(tlLeft);
    this.playerTaillights.push(tlLeft);

    const tlRight = new THREE.Mesh(tlGeo, tlMat);
    tlRight.position.set(0.7, 0.6, -2.21);
    this.playerGroup.add(tlRight);
    this.playerTaillights.push(tlRight);

    // Attach high-fidelity 3D USDZ car model for player
    const playerPlaceholders = [body, cabin, wing, ...this.playerWheels, hlLeft, hlRight, tlLeft, tlRight];
    carModelManager.attachCarVisual({ group: this.playerGroup, wheels: this.playerWheels }, 2, playerPlaceholders);

    // Wind Streaks / Hyperspace Supersonic Lines (Vệt tốc độ xé gió siêu thực)
    const streakCount = 180;
    const streakPositions = new Float32Array(streakCount * 2 * 3);
    for (let i = 0; i < streakCount; i++) {
      const sx = (Math.random() - 0.5) * 14;
      const sy = Math.random() * 3.5 + 0.3;
      const sz = Math.random() * 50 - 25;
      streakPositions[i * 6 + 0] = sx;
      streakPositions[i * 6 + 1] = sy;
      streakPositions[i * 6 + 2] = sz;
      streakPositions[i * 6 + 3] = sx;
      streakPositions[i * 6 + 4] = sy;
      streakPositions[i * 6 + 5] = sz - 3.0;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
    const streakMat = new THREE.LineBasicMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending
    });
    this.speedStreaks = new THREE.LineSegments(streakGeo, streakMat);
    this.playerGroup.add(this.speedStreaks);

    this.scene.add(this.playerGroup);
  }

  private buildAIRivals() {
    const aiConfigs = [
      { id: 'ai_1', name: 'Phantom GT #7', driverName: 'Cristiano Ronaldo', color: 0x2563eb, offset: 0.34, progress: 0.055, modelIndex: 1 },
      { id: 'ai_2', name: 'Viper RS #11', driverName: 'Neymar Jr.', color: 0xeab308, offset: -0.34, progress: 0.048, modelIndex: 2 },
      { id: 'ai_3', name: 'Apex Predator #23', driverName: 'David Beckham', color: 0x16a34a, offset: 0.0, progress: 0.042, modelIndex: 3 },
      { id: 'ai_4', name: 'Nebula Turbo #10', driverName: 'Kylian Mbappé', color: 0x9333ea, offset: -0.68, progress: 0.036, modelIndex: 4 },
      { id: 'ai_5', name: 'Cyber Falcon #80', driverName: 'Ronaldinho', color: 0x06b6d4, offset: 0.68, progress: 0.030, modelIndex: 5 },
      { id: 'ai_6', name: 'Solar Flare #9', driverName: 'Ronaldo Nazário', color: 0xea580c, offset: 0.34, progress: 0.025, modelIndex: 6 },
      { id: 'ai_7', name: 'Thunderbolt #5', driverName: 'Zinedine Zidane', color: 0xec4899, offset: -0.34, progress: 0.020, modelIndex: 7 },
      { id: 'ai_8', name: 'Spectre RS #10', driverName: 'Pelé', color: 0xf59e0b, offset: 0.0, progress: 0.015, modelIndex: 8 },
      { id: 'ai_9', name: 'Titan Hyper #11', driverName: 'Zlatan Ibrahimović', color: 0x334155, offset: -0.68, progress: 0.011, modelIndex: 9 },
      { id: 'ai_10', name: 'Vortex 9 #10', driverName: 'Diego Maradona', color: 0x0284c7, offset: 0.68, progress: 0.007, modelIndex: 0 },
      { id: 'ai_11', name: 'Zenith F1 #14', driverName: 'Thierry Henry', color: 0xb91c1c, offset: -0.34, progress: 0.003, modelIndex: 2 }
    ];

    this.aiRivals = [];

    aiConfigs.forEach((cfg, idx) => {
      const g = new THREE.Group();

      const bodyGeo = new THREE.BoxGeometry(2.0, 0.65, 4.3);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: cfg.color,
        roughness: 0.3,
        metalness: 0.75
      });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = 0.55;
      body.castShadow = true;
      g.add(body);

      const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.48, 2.0),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.8 })
      );
      cabin.position.set(0, 0.95, -0.2);
      g.add(cabin);

      const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.35, 16);
      wheelGeo.rotateZ(Math.PI / 2);
      const wheels: THREE.Mesh[] = [];
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1917 });

      [
        { x: -1.0, y: 0.38, z: 1.3 },
        { x: 1.0, y: 0.38, z: 1.3 },
        { x: -1.0, y: 0.38, z: -1.3 },
        { x: 1.0, y: 0.38, z: -1.3 }
      ].forEach(pos => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(pos.x, pos.y, pos.z);
        g.add(w);
        wheels.push(w);
      });

      // Attach authentic 3D USDZ car model
      carModelManager.attachCarVisual({ group: g, wheels: wheels }, cfg.modelIndex, [body, cabin, ...wheels]);

      this.scene.add(g);

      this.aiRivals.push({
        id: cfg.id,
        name: cfg.name,
        driverName: cfg.driverName,
        color: cfg.color,
        lapProgress: cfg.progress,
        lateralOffset: cfg.offset,
        targetLateralOffset: cfg.offset,
        laneChangeTimer: 1.0 + idx * 0.2,
        speed: 0,
        targetSpeed: 440 + (idx % 4) * 12,
        maxSpeed: 780 + Math.random() * 40,
        lap: 1,
        rank: idx + 2,
        meshGroup: g,
        wheels,
        meshIndex: cfg.modelIndex,
        isDrifting: false,
        isHyperBoosting: false,
        overtakePullAwayDist: 0,
        attackPhaseTimer: 1.0 + (idx * 0.4) % 2.5,
        nitroCooldown: 0
      });
    });
  }

  public setupWeather(weather: WeatherType) {
    this.currentWeather = weather;

    if (this.rainParticles) {
      this.scene.remove(this.rainParticles);
      this.rainParticles = undefined;
    }

    let layoutSeed = 0;
    for (let i = 0; i < this.currentLayout.length; i++) {
      layoutSeed = (layoutSeed * 31 + this.currentLayout.charCodeAt(i)) >>> 0;
    }
    const brightPalette = getSkyGroundPaletteForInstance(1, layoutSeed || 42);

    if (weather === 'SUNNY') {
      this.scene.background = createSkyAtmosphereTexture(brightPalette.sky, brightPalette.fog, layoutSeed || 42);
      this.scene.fog = new THREE.Fog(brightPalette.fog, 8500, 34000);
      this.ambientLight.color.setHex(brightPalette.ambient);
      this.ambientLight.intensity = 0.62;
      this.dirLight.color.setHex(0xfffbeb);
      this.dirLight.intensity = 0.90;
      this.playerHeadlights.forEach(h => {
        h.intensity = 0;
        h.visible = false;
      });
    } else if (weather === 'SUNSET') {
      this.scene.background = createSkyAtmosphereTexture(0xfdba74, 0xfff7ed, layoutSeed || 42);
      this.scene.fog = new THREE.Fog(0xffedd5, 8000, 30000);
      this.ambientLight.color.setHex(0xfef3c7);
      this.ambientLight.intensity = 0.58;
      this.dirLight.color.setHex(0xfdba74);
      this.dirLight.intensity = 0.85;
      this.playerHeadlights.forEach(h => {
        h.intensity = 0;
        h.visible = false;
      });
    } else if (weather === 'NIGHT') {
      this.scene.background = createSkyAtmosphereTexture(0x3b82f6, 0x93c5fd, layoutSeed || 42);
      this.scene.fog = new THREE.Fog(0x60a5fa, 7000, 26000);
      this.ambientLight.color.setHex(0x93c5fd);
      this.ambientLight.intensity = 0.48;
      this.dirLight.color.setHex(0xbfdbfe);
      this.dirLight.intensity = 0.68;
      this.playerHeadlights.forEach(h => {
        h.intensity = 0;
        h.visible = false;
      });
    } else if (weather === 'RAIN') {
      this.scene.background = createSkyAtmosphereTexture(0x7dd3fc, 0xe0f2fe, layoutSeed || 42);
      this.scene.fog = new THREE.Fog(0xe0f2fe, 6500, 25000);
      this.ambientLight.color.setHex(0xe2e8f0);
      this.ambientLight.intensity = 0.56;
      this.dirLight.color.setHex(0xf1f5f9);
      this.dirLight.intensity = 0.78;
      this.playerHeadlights.forEach(h => {
        h.intensity = 0;
        h.visible = false;
      });

      // Build Rain Particle System
      const rainCount = 3000;
      const rainGeo = new THREE.BufferGeometry();
      const rainPos: number[] = [];
      for (let i = 0; i < rainCount; i++) {
        rainPos.push(
          Math.random() * 300 - 150,
          Math.random() * 60 + 5,
          Math.random() * 300 - 150
        );
      }
      rainGeo.setAttribute('position', new THREE.Float32BufferAttribute(rainPos, 3));
      const rainMat = new THREE.PointsMaterial({
        color: 0x93c5fd,
        size: 0.25,
        transparent: true,
        opacity: 0.65
      });
      this.rainParticles = new THREE.Points(rainGeo, rainMat);
      this.scene.add(this.rainParticles);
    }
  }

  public setCustomBackgroundImage(
    url: string | null,
    mode: '360' | 'BACKDROP' = '360',
    callback?: (success: boolean) => void
  ) {
    if (!url) {
      this.hasCustomBgImage = false;
      this.setupWeather(this.currentWeather);
      if (callback) callback(true);
      return;
    }
    this.hasCustomBgImage = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        if (mode === '360') {
          tex.mapping = THREE.EquirectangularReflectionMapping;
        }
        this.scene.background = tex;
        if (callback) callback(true);
      },
      undefined,
      (err) => {
        console.warn('Failed to load custom background image:', err);
        if (callback) callback(false);
      }
    );
  }

  public setFpsMode(fpsCap: number, vsyncEnabled: boolean) {
    this.fpsCap = fpsCap;
    this.vsyncEnabled = vsyncEnabled;
  }

  public start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastTimestamp = performance.now();
    if (this.manualStep) return;
    this.scheduleNextTick(0);
  }

  public stop() {
    this.isRunning = false;
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    if (this.frameChannel) {
      this.frameChannel.port1.onmessage = null;
      this.frameChannel = null;
    }
  }

  private scheduleNextTick(frameWorkMs: number) {
    if (!this.isRunning || this.isDestroyed || this.manualStep) return;

    if (this.vsyncEnabled || document.hidden) {
      this.animFrameId = requestAnimationFrame(this.animate);
      return;
    }

    // Yield briefly via setTimeout(0) only if frame work was heavy (>14ms) so UI remains snappy
    if (frameWorkMs > 14) {
      this.timeoutId = window.setTimeout(() => {
        this.timeoutId = null;
        this.animate(performance.now());
      }, 0);
      return;
    }

    if (this.fpsCap > 0) {
      const targetIntervalMs = 1000 / this.fpsCap;
      const remaining = targetIntervalMs - (performance.now() - this.lastTimestamp);
      if (remaining > 9) {
        this.timeoutId = window.setTimeout(() => {
          this.timeoutId = null;
          this.animate(performance.now());
        }, Math.floor(remaining - 5));
        return;
      }
    }

    if (!this.frameChannel) {
      this.frameChannel = new MessageChannel();
      this.frameChannel.port1.onmessage = () => {
        const now = performance.now();
        if (this.fpsCap > 0) {
          const targetIntervalMs = 1000 / this.fpsCap;
          if (now - this.lastTimestamp < targetIntervalMs - 0.15) {
            if (this.isRunning && !this.isDestroyed && !this.manualStep) {
              this.frameChannel?.port2.postMessage(null);
            }
            return;
          }
        }
        this.animate(now);
      };
    }
    this.frameChannel.port2.postMessage(null);
  }

  public stepFrame(timestamp: number) {
    if (this.isDestroyed) return;
    this.runFrame(timestamp);
  }

  private animate = (timestamp: number) => {
    if (!this.isRunning || this.isDestroyed) return;
    const workStart = performance.now();
    this.runFrame(timestamp);
    const workMs = performance.now() - workStart;
    this.scheduleNextTick(workMs);
  };

  private runFrame(timestamp: number) {
    let rawDelta = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    if (rawDelta <= 0 || rawDelta > 1.0) {
      rawDelta = 0.004;
    } else {
      rawDelta = Math.min(0.05, Math.max(0.00025, rawDelta));
    }
    // Exponential smoothing keeps motion & delta consistent without erratic micro-jumps
    this.smoothedDelta = this.smoothedDelta * 0.65 + rawDelta * 0.35;
    const delta = Math.max(0.00025, Math.min(0.05, this.smoothedDelta));

    const gameThreadStart = performance.now();

    // 1. Race Flow & Countdown
    if (this.raceState === 'COUNTDOWN') {
      this.countdownTimer -= delta;
      const nextCount = Math.max(0, Math.ceil(this.countdownTimer));
      if (this.onCountdownTick && nextCount !== this.lastCountdownSent) {
        this.lastCountdownSent = nextCount;
        this.onCountdownTick(nextCount);
      }
      if (this.countdownTimer <= 0) {
        this.raceState = 'RACING';
        audioEngine.playCountdownBeep(true);
        commentaryEngine.triggerEvent('START', undefined, true);
      }
    } else if (this.raceState === 'RACING') {
      this.currentLapTime += delta;

      const currentRank = this.getPlayerRank();
      if (currentRank < this.prevPlayerRank) {
        commentaryEngine.triggerEvent('OVERTAKE');
      }
      this.prevPlayerRank = currentRank;

      if (this.playerSpeed > 450) {
        commentaryEngine.triggerEvent('NITRO');
      } else if (this.isDrifting && Math.abs(this.driftAngle) > 0.4) {
        commentaryEngine.triggerEvent('DRIFT');
      }
    }

    // 2 & 3. Frame-rate independent update (zero per-frame GC)
    this.updatePlayerPhysics(delta);
    this.updateAIOpponents(delta);
    if (timestamp - this.lastLeaderboardUpdateMs >= 50) {
      this.lastLeaderboardUpdateMs = timestamp;
      this.updateLeaderboard();
    }
    this.updateCamera(delta);

    // 6. Rain System Animation
    if (this.rainParticles) {
      const posAttr = this.rainParticles.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - delta * 45;
        if (y < 0) y = 60;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    const gameThreadTime = performance.now() - gameThreadStart;

    // 7. Render Pass
    const renderThreadStart = performance.now();
    this.renderer.render(this.scene, this.camera);
    if (this.onAfterRender) {
      this.onAfterRender(this.canvas);
    }
    const renderThreadTime = performance.now() - renderThreadStart;

    // 8. Profiler & Frame Pacing Calculation (measure real rawDelta)
    this.updatePerformanceMetrics(rawDelta, gameThreadTime, renderThreadTime);

    // 9. Sound Engine Synchronization (~60Hz to avoid WebAudio overhead at 250+ FPS)
    const nowMs = performance.now();
    if (nowMs - this.lastAudioUpdateMs >= 16) {
      this.lastAudioUpdateMs = nowMs;
      this.camera.getWorldDirection(this._audioCamDir);

      const spatialCamera: SpatialCameraListener = {
        position: this.camera.position,
        forward: this._audioCamDir,
        mode: this.cameraMode,
        speedKmh: this.playerSpeed
      };

      const neededLen = 1 + this.aiRivals.length;
      if (this.spatialCarsCache.length !== neededLen) {
        this.spatialCarsCache = new Array(neededLen);
        this.spatialCarsCache[0] = {
          id: 'player_car',
          name: 'Player Car',
          driverName: 'You',
          type: 'hypercar',
          position: this.playerGroup.position,
          speedKmh: 0,
          rpm: 900,
          throttle: 0,
          isDrifting: false,
          isNitro: false,
          isBraking: false
        };
        for (let i = 0; i < this.aiRivals.length; i++) {
          const r = this.aiRivals[i];
          this.spatialCarsCache[i + 1] = {
            id: r.id,
            name: r.name,
            driverName: r.driverName,
            type: 'gt_racer',
            position: r.meshGroup.position,
            speedKmh: r.speed,
            rpm: 1800,
            throttle: 0.9,
            isDrifting: false,
            isNitro: false,
            isBraking: false
          };
        }
      }

      const pCar = this.spatialCarsCache[0];
      pCar.speedKmh = this.playerSpeed;
      pCar.rpm = this.playerRpm;
      pCar.throttle = this.input.throttle;
      pCar.isDrifting = this.isDrifting;
      pCar.isNitro = Boolean(this.input.boost);
      pCar.isBraking = this.input.brake > 0.4;

      for (let i = 0; i < this.aiRivals.length; i++) {
        const r = this.aiRivals[i];
        const entry = this.spatialCarsCache[i + 1];
        entry.speedKmh = r.speed;
        entry.rpm = 1800 + (r.speed / 500) * 6500;
        entry.isDrifting = Boolean(r.isDrifting);
        entry.isNitro = Boolean(r.isHyperBoosting);
      }

      audioEngine.updateSpatial(
        spatialCamera,
        this.spatialCarsCache,
        this.currentLayout,
        this.currentWeather
      );
    }

    // 10. Emit Telemetry (~12Hz)
    if (this.onTelemetryUpdate && nowMs - this.lastTelemetryEmitTime >= 80) {
      this.lastTelemetryEmitTime = nowMs;
      this.onTelemetryUpdate({
        speedKmh: Math.round(this.playerSpeed),
        rpm: Math.round(this.playerRpm),
        gear: this.playerGear,
        throttle: this.input.throttle,
        brake: this.input.brake,
        steer: this.input.steer,
        handbrake: this.input.handbrake,
        isDrifting: this.isDrifting,
        driftAngle: this.driftAngle,
        isAbsActive: this.isAbsActive,
        isTcsActive: this.isTcsActive,
        gForceLat: (this.playerSpeed / 100) * this.playerSteerAngle * 1.6,
        gForceLong: (this.input.throttle - this.input.brake) * 1.2,
        lap: this.playerLap,
        rank: this.getPlayerRank(),
        lapProgress: this.playerLapProgress,
        currentLapTime: this.currentLapTime,
        bestLapTime: this.bestLapTime,
        lastLapTime: this.lastLapTime,
        isWrongWay: this.isWrongWay,
        damagePct: Math.round(this.damagePct),
        aiMode: this.autoDrive ? this.aiModeLabel : 'MANUAL',
        aiConfidence: this.autoDrive ? this.aiConfidenceScore : 1.0
      });
    }
  };

  private updatePlayerPhysics(delta: number) {
    if (this.raceState === 'COUNTDOWN') {
      // Pre-race revving
      const preRev = this.autoDrive ? 0.85 : this.input.throttle;
      if (preRev > 0) {
        this.playerRpm = Math.min(6500, this.playerRpm + preRev * 3000 * delta);
      } else {
        this.playerRpm = Math.max(900, this.playerRpm - 1500 * delta);
      }
      return;
    }

    // Drivetrain Gearbox Simulation (Upgraded for 450 - 520 km/h hyper-speed)
    const maxSpeedsPerGear = [90, 175, 270, 370, 450, 520];

    // Throttle, Brake, Steer & Boost (Manual or AI Autopilot)
    let effectiveThrottle = this.input.throttle;
    let effectiveBrake = this.input.brake;
    let rawSteer = this.input.steer;
    let wantBoost = this.input.boost;

    if (this.autoDrive) {
      // AUTONOMOUS AI 3.0 CLOSED-LOOP CONTROLLER (Zero Math.sin blind steering!)
      // 1. OBSERVE: Real upcoming spline curvature (+40m & +110m) & all rival traffic across 5 lanes
      const uNear = getSafeCurveU(this.playerLapProgress + 42 / this.totalTrackLength);
      const uFar = getSafeCurveU(this.playerLapProgress + 115 / this.totalTrackLength);
      safeGetTangentAt(this.trackCurve, getSafeCurveU(this.playerLapProgress), this._aiTanA);
      safeGetTangentAt(this.trackCurve, uNear, this._aiTanB);
      this._aiTmpVec.crossVectors(this._aiTanA, this._aiTanB);
      const signedCurveTurn = THREE.MathUtils.clamp(this._aiTmpVec.y * 5.0, -1.0, 1.0);

      safeGetTangentAt(this.trackCurve, uFar, this._aiTanB);
      const upcomingSeverity = 1.0 - THREE.MathUtils.clamp(this._aiTanA.dot(this._aiTanB), -1, 1);

      const LANES = [-0.68, -0.34, 0.0, 0.34, 0.68];
      const preferredApex = THREE.MathUtils.clamp(-signedCurveTurn * 0.55 + ((this.autoDriveSeed % 3) - 1) * 0.12, -0.68, 0.68);
      let bestLane = preferredApex;
      let bestScore = -1e9;
      let aheadMinClearance = 999;

      for (let li = 0; li < LANES.length; li++) {
        const lane = LANES[li];
        let score = 100 - Math.abs(lane - preferredApex) * 18 - Math.abs(lane - this.playerLateralOffset) * 10;
        for (let r = 0; r < this.aiRivals.length; r++) {
          const ai = this.aiRivals[r];
          let du = ai.lapProgress - this.playerLapProgress;
          if (du < -0.5) du += 1.0;
          if (du > 0.5) du -= 1.0;
          const distMeters = du * this.totalTrackLength;
          const latGap = Math.abs(ai.lateralOffset - lane);
          if (distMeters > -14 && distMeters < 135 && latGap < 0.28) {
            const proximity = distMeters >= 0 ? (135 - distMeters) : 65;
            score -= proximity * (1.2 - latGap * 2.2);
          }
          if (distMeters > 0 && Math.abs(ai.lateralOffset - this.playerLateralOffset) < 0.26) {
            if (distMeters < aheadMinClearance) aheadMinClearance = distMeters;
          }
        }
        this.aiLaneScores[li] = score;
        if (score > bestScore) {
          bestScore = score;
          bestLane = lane;
        }
      }

      // 2. VERIFY progress & Stuck Detection
      if (this.playerSpeed < 18 && this.raceState === 'RACING') {
        this.aiStuckTimer += delta;
        if (this.aiStuckTimer > 1.2) {
          this.aiRecoveryTimer = 1.0;
          this.aiStuckTimer = 0;
        }
      } else {
        this.aiStuckTimer = Math.max(0, this.aiStuckTimer - delta * 2);
      }

      // 3. PLAN & VALIDATE Speed + Steering for Road Curvature, Traffic & Wet Weather
      if (this.aiRecoveryTimer > 0) {
        this.aiRecoveryTimer -= delta;
        this.aiModeLabel = 'RECOVERY';
        this.aiConfidenceScore = 0.72;
        effectiveThrottle = 0.75;
        effectiveBrake = 0;
        bestLane = this.playerLateralOffset > 0 ? -0.34 : 0.34;
        rawSteer = THREE.MathUtils.clamp((bestLane - this.playerLateralOffset) * 2.5, -0.85, 0.85);
        wantBoost = false;
      } else {
        const wetMargin = this.currentWeather === 'RAIN' ? 0.84 : 1.0;
        const safeCornerSpeed = (590 - upcomingSeverity * 420) * wetMargin;
        if (aheadMinClearance < 32) {
          this.aiModeLabel = 'AVOID_TRAFFIC';
          effectiveThrottle = 0.55;
          effectiveBrake = aheadMinClearance < 16 ? 0.55 : 0.18;
          wantBoost = false;
        } else if (this.playerSpeed > safeCornerSpeed) {
          this.aiModeLabel = 'CORNER_CONTROL';
          effectiveThrottle = 0.62;
          effectiveBrake = upcomingSeverity > 0.25 ? 0.25 : 0;
          wantBoost = false;
        } else if (upcomingSeverity < 0.08 && aheadMinClearance > 68) {
          this.aiModeLabel = 'APEX_BOOST';
          effectiveThrottle = 1.0;
          effectiveBrake = 0;
          wantBoost = true;
        } else {
          this.aiModeLabel = 'OVERTAKE';
          effectiveThrottle = 0.96;
          effectiveBrake = 0;
          wantBoost = aheadMinClearance > 45;
        }
        this.aiConfidenceScore = aheadMinClearance > 30 ? 0.97 : 0.86;
        rawSteer = THREE.MathUtils.clamp((bestLane - this.playerLateralOffset) * 2.6, -0.85, 0.85);
      }
    }

    // Driving Assist: Traction Control (TCS)
    this.isTcsActive = false;
    if (this.assistMode !== 'SIMULATION' && this.isDrifting && effectiveThrottle > 0.6) {
      effectiveThrottle *= this.assistMode === 'BEGINNER' ? 0.4 : 0.7;
      this.isTcsActive = true;
    }

    // Driving Assist: ABS
    this.isAbsActive = false;
    if (this.assistMode !== 'SIMULATION' && effectiveBrake > 0.7 && this.playerSpeed > 30) {
      this.isAbsActive = true;
      effectiveBrake = 0.8;
    }

    // Acceleration & Drag (Smooth 0 -> 520 km/h launch, Nitro Boost up to 620 km/h)
    const maxEnginePower = 780 * (1 - this.damagePct * 0.005); // Reduced by damage
    const isBoostActive = Boolean(wantBoost && effectiveThrottle > 0);
    const topSpeed = isBoostActive ? 620 : 520;
    if (effectiveThrottle > 0) {
      const boostFactor = isBoostActive ? 1.48 : 1.0;
      const accelRate = (maxEnginePower / 780) * 225 * boostFactor * Math.max(0.10, 1.15 - this.playerSpeed / (topSpeed + 35));
      this.playerSpeed = Math.min(topSpeed, this.playerSpeed + accelRate * effectiveThrottle * delta);
    } else {
      // Engine braking & rolling resistance (trôi xe mượt mà khi nhả ga)
      this.playerSpeed = Math.max(0, this.playerSpeed - 12 * delta);
    }

    // Braking
    if (effectiveBrake > 0) {
      const brakeForce = 95 * effectiveBrake;
      this.playerSpeed = Math.max(0, this.playerSpeed - brakeForce * delta);
    }

    // Handbrake
    if (this.input.handbrake) {
      this.playerSpeed = Math.max(0, this.playerSpeed - 55 * delta);
      this.isDrifting = this.playerSpeed > 35;
    }

    // Surface friction adjustment (Rain reduces grip)
    const surfaceGrip = this.currentWeather === 'RAIN' ? 0.65 : 1.0;

    // Steering & Lateral Slip
    const maxSteerSpeedFactor = Math.max(0.22, 1.0 - (this.playerSpeed / 560) * 0.68);
    const targetSteerAngle = rawSteer * maxSteerSpeedFactor;
    this.playerSteerAngle = THREE.MathUtils.lerp(this.playerSteerAngle, targetSteerAngle, 1.0 - Math.exp(-8.5 * delta));

    // Calculate lateral shift along track width (+right is screen left, matching +steer on A/ArrowLeft)
    const lateralSpeed = (Math.max(40, this.playerSpeed) / 120) * this.playerSteerAngle * 0.45 * surfaceGrip;
    this.playerLateralOffset = Math.max(-0.85, Math.min(0.85, this.playerLateralOffset + lateralSpeed * delta));

    // Drift Detection
    if (Math.abs(this.playerSteerAngle) > 0.4 && this.playerSpeed > 75) {
      this.isDrifting = true;
      this.driftAngle = this.playerSteerAngle * 0.35;
    } else if (!this.input.handbrake) {
      this.isDrifting = false;
      this.driftAngle = THREE.MathUtils.lerp(this.driftAngle, 0, Math.min(1, delta * 5));
    }

    // Gear & RPM Update
    for (let g = 0; g < maxSpeedsPerGear.length; g++) {
      if (this.playerSpeed <= maxSpeedsPerGear[g]) {
        this.playerGear = g + 1;
        break;
      }
    }
    const currentGearMaxSpeed = maxSpeedsPerGear[this.playerGear - 1];
    const prevGearMaxSpeed = this.playerGear > 1 ? maxSpeedsPerGear[this.playerGear - 2] : 0;
    const gearFraction = (this.playerSpeed - prevGearMaxSpeed) / (currentGearMaxSpeed - prevGearMaxSpeed + 1e-4);
    this.playerRpm = Math.max(900, Math.min(8200, 1800 + gearFraction * 6000));

    // Progress along spline track (giữ hướng tiến lên dọc theo đường đua +tangent)
    const visualSpeedScale = 0.70 + 0.30 * Math.max(0.5, this.speedMultiplier);
    const speedUnitsPerSec = ((this.playerSpeed * 1000) / 3600) * 3.8 * visualSpeedScale;
    const progressDelta = (speedUnitsPerSec * delta) / this.totalTrackLength;
    this.playerLapProgress += progressDelta;

    // Lap Completion
    if (this.playerLapProgress >= 1.0) {
      this.playerLapProgress -= 1.0;
      this.playerLap++;
      this.lastLapTime = this.currentLapTime;
      if (this.bestLapTime === 0 || this.currentLapTime < this.bestLapTime) {
        this.bestLapTime = this.currentLapTime;
      }
      this.currentLapTime = 0;

      if (!this.loopForever && this.playerLap > this.totalLaps) {
        this.raceState = 'FINISHED';
      }
    }

    // Update 3D Transform on Curve with pre-allocated Frenet basis (zero per-frame GC, zero jitter)
    const safeT = getSafeCurveU(this.playerLapProgress);
    safeGetPointAt(this.trackCurve, safeT, this._physPt);
    safeGetTangentAt(this.trackCurve, safeT, this._physTan);
    this._physRight.crossVectors(this._camUp, this._physTan).normalize();
    this._physUp.crossVectors(this._physTan, this._physRight).normalize();

    const roadWidthOffset = this.playerLateralOffset * (this.trackWidth * 0.45);
    this._physCarPos.copy(this._physPt).addScaledVector(this._physRight, roadWidthOffset);
    this.playerGroup.position.copy(this._physCarPos);

    this._physBasisMat.makeBasis(this._physRight, this._physUp, this._physTan);
    this.playerGroup.quaternion.setFromRotationMatrix(this._physBasisMat);
    const steerYaw = this.playerSteerAngle * 0.22 + this.driftAngle * 0.12;
    if (Math.abs(steerYaw) > 0.001) {
      this.playerGroup.rotateOnAxis(this._camUp, steerYaw);
    }

    // Rotate Wheels
    const wheelRotSpeed = (speedUnitsPerSec / 0.38) * delta;
    this.playerWheels.forEach((w, idx) => {
      w.rotation.x += wheelRotSpeed;
      if (idx < 2) {
        w.rotation.y = this.playerSteerAngle * 0.5; // Steer front wheels
      }
    });

    // Wind Streaks Animation (Vệt tốc độ siêu thực bắn ngược về sau)
    if (this.speedStreaks) {
      const streakMat = this.speedStreaks.material as THREE.LineBasicMaterial;
      if (this.playerSpeed > 150) {
        const speedRatio = Math.min(1.0, (this.playerSpeed - 150) / 300);
        streakMat.opacity = speedRatio * 0.75;
        const posAttr = this.speedStreaks.geometry.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const streamSpeed = (this.playerSpeed * 0.28) * delta;
        for (let i = 0; i < arr.length / 6; i++) {
          const idx = i * 6;
          arr[idx + 2] -= streamSpeed;
          arr[idx + 5] = arr[idx + 2] - (2.0 + speedRatio * 4.0);
          if (arr[idx + 2] < -18) {
            arr[idx + 2] = 22 + Math.random() * 15;
            arr[idx + 5] = arr[idx + 2] - (2.0 + speedRatio * 4.0);
            arr[idx + 0] = (Math.random() - 0.5) * 14;
            arr[idx + 3] = arr[idx + 0];
            arr[idx + 1] = Math.random() * 3.5 + 0.3;
            arr[idx + 4] = arr[idx + 1];
          }
        }
        posAttr.needsUpdate = true;
      } else {
        streakMat.opacity = 0;
      }
    }

    // Wrong way detection
    this._physFwd.set(0, 0, 1).applyQuaternion(this.playerGroup.quaternion);
    this.isWrongWay = this._physFwd.dot(this._physTan) < -0.3;
  }

  private updateAIOpponents(delta: number) {
    const AVAILABLE_LANES = [-0.68, -0.34, 0.0, 0.34, 0.68];
    const playerProgress = this.playerLapProgress;
    const playerOffset = this.playerLateralOffset;
    const playerSpd = this.playerSpeed;

    this.aiRivals.forEach((ai, i) => {
      // Giảm timer đổi làn & hồi phục
      ai.laneChangeTimer = (ai.laneChangeTimer ?? 0.8) - delta;
      ai.attackPhaseTimer = (ai.attackPhaseTimer ?? (1.0 + (i * 0.5) % 2.5)) - delta;
      ai.nitroCooldown = (ai.nitroCooldown ?? 0) - delta;

      if (this.raceState === 'RACING') {
        // Quét khoảng cách tới xe người chơi và các xe AI khác
        let carAheadDist = 9999;
        let carAheadSpeed = 400;
        let isAlongsideAnyCar = false;

        // 1. So sánh với xe người chơi
        let distToPlayer = (playerProgress - ai.lapProgress);
        if (distToPlayer < -0.5) distToPlayer += 1.0;
        if (distToPlayer > 0.5) distToPlayer -= 1.0;
        const playerWorldDist = distToPlayer * this.totalTrackLength;

        if (playerWorldDist > 0 && playerWorldDist < 250) {
          carAheadDist = playerWorldDist;
          carAheadSpeed = playerSpd;
        }
        if (Math.abs(playerWorldDist) < 18 && Math.abs(ai.lateralOffset - playerOffset) > 0.18) {
          isAlongsideAnyCar = true;
        }

        // 2. So sánh với các đối thủ AI khác
        for (let j = 0; j < this.aiRivals.length; j++) {
          if (i === j) continue;
          const other = this.aiRivals[j];
          let dist = (other.lapProgress - ai.lapProgress);
          if (dist < -0.5) dist += 1.0;
          if (dist > 0.5) dist -= 1.0;
          const wDist = dist * this.totalTrackLength;

          if (wDist > 0 && wDist < carAheadDist) {
            carAheadDist = wDist;
            carAheadSpeed = other.speed;
          }
          if (Math.abs(wDist) < 18 && Math.abs(ai.lateralOffset - other.lateralOffset) > 0.18) {
            isAlongsideAnyCar = true;
          }
        }

        // =====================================================================
        // TĂNG TỐC VƯỢT MẶT KHỐC LIỆT GẤP 10 LẦN - BỨT XA 300 ĐẾN 500 MÉT
        // =====================================================================
        let isHyper = false;

        // A. Đợt tấn công định kỳ mỗi 1.5 - 3.5 giây
        if (ai.attackPhaseTimer <= 0) {
          ai.attackPhaseTimer = 2.0 + Math.random() * 2.5;
          ai.overtakePullAwayDist = 1;
        }

        // B. Núp gió và bắn vọt (Slipstream Slingshot) khi có xe phía trước < 120m
        if (carAheadDist < 120) {
          if (ai.overtakePullAwayDist <= 0) {
            ai.overtakePullAwayDist = 1;
          }
        }

        // C. Phá vỡ thế đi ngang hàng (Anti-Side-by-Side Stalemate)
        if (isAlongsideAnyCar) {
          ai.overtakePullAwayDist = Math.max(ai.overtakePullAwayDist, 1);
        }

        // D. Duy trì bứt tốc xa 300m - 500m lên phía trước
        if (ai.overtakePullAwayDist > 0) {
          ai.overtakePullAwayDist += delta * (ai.speed / 3.6);
          if (ai.overtakePullAwayDist < 480) {
            isHyper = true;
          } else {
            ai.overtakePullAwayDist = 0;
            ai.nitroCooldown = 1.8;
          }
        }

        ai.isHyperBoosting = isHyper;

        // Vận tốc mục tiêu: Bình thường 440-470 km/h, bứt tốc Hyper-Nitro lên 720-800 km/h!
        const baseSpeed = 440 + (i % 4) * 12;
        if (isHyper) {
          ai.targetSpeed = 730 + (i % 3) * 35;
        } else if (carAheadDist < 120) {
          ai.targetSpeed = Math.max(baseSpeed + 80, carAheadSpeed + 85);
        } else {
          ai.targetSpeed = baseSpeed;
        }

        // Gia tốc bứt phá sấm sét & giảm tốc hồi phục êm mượt không tụt đột ngột
        if (ai.speed < ai.targetSpeed) {
          const accel = isHyper ? 160.0 : 38.0;
          ai.speed = Math.min(ai.targetSpeed, ai.speed + accel * delta);
        } else if (ai.speed > ai.targetSpeed) {
          const aiDecel = Math.min(11.0, Math.max(3.5, (ai.speed - ai.targetSpeed) * 0.10));
          ai.speed = Math.max(ai.targetSpeed, ai.speed - aiDecel * delta);
        }

        // Chiến thuật đảo làn liên tục để vượt xe
        if (ai.laneChangeTimer <= 0 || (isHyper && carAheadDist < 45) || isAlongsideAnyCar) {
          ai.laneChangeTimer = 0.8 + Math.random() * 1.0;
          // Chọn làn thoáng nhất
          const targetLane = AVAILABLE_LANES[Math.floor(Math.random() * AVAILABLE_LANES.length)];
          ai.targetLateralOffset = targetLane;
        }

        // Di chuyển mượt mà giữa các làn
        ai.lateralOffset = THREE.MathUtils.lerp(
          ai.lateralOffset,
          ai.targetLateralOffset,
          Math.min(1.0, delta * 3.8)
        );

        // Cập nhật tiến trình vòng đua nhanh mạnh đồng bộ tốc độ cùng người chơi
        const aiVisualScale = 0.70 + 0.30 * Math.max(0.5, this.speedMultiplier);
        const speedUnitsPerSec = ((ai.speed * 1000) / 3600) * 3.5 * aiVisualScale;
        ai.lapProgress += (speedUnitsPerSec * delta) / this.totalTrackLength;

        if (ai.lapProgress >= 1.0) {
          ai.lapProgress -= 1.0;
          ai.lap++;
        }
      }

      // 3D placement with pre-allocated right-handed Frenet frame (zero GC allocations)
      const safeT = getSafeCurveU(ai.lapProgress);
      safeGetPointAt(this.trackCurve, safeT, this._physPt);
      safeGetTangentAt(this.trackCurve, safeT, this._physTan);
      this._physRight.crossVectors(this._camUp, this._physTan).normalize();
      this._physUp.crossVectors(this._physTan, this._physRight).normalize();

      const offsetDist = ai.lateralOffset * (this.trackWidth * 0.45);
      ai.meshGroup.position.copy(this._physPt).addScaledVector(this._physRight, offsetDist);

      this._physBasisMat.makeBasis(this._physRight, this._physUp, this._physTan);
      ai.meshGroup.quaternion.setFromRotationMatrix(this._physBasisMat);

      // Rotate AI wheels
      const wRot = ((ai.speed * 1000) / 3600 / 0.38) * delta;
      ai.wheels.forEach(w => (w.rotation.x += wRot));
    });
  }

  private updateLeaderboard() {
    this.playerTotalScore = this.playerLap * 100000 + this.playerLapProgress * 10000;
    const needed = 1 + this.aiRivals.length;
    if (this.leaderboardScoresCache.length !== needed) {
      this.leaderboardScoresCache = new Array(needed);
      this.leaderboardScoresCache[0] = { id: 'player', score: 0 };
      for (let i = 0; i < this.aiRivals.length; i++) {
        this.leaderboardScoresCache[i + 1] = { id: this.aiRivals[i].id, score: 0 };
      }
    }
    this.leaderboardScoresCache[0].id = 'player';
    this.leaderboardScoresCache[0].score = this.playerTotalScore;
    for (let i = 0; i < this.aiRivals.length; i++) {
      const ai = this.aiRivals[i];
      this.leaderboardScoresCache[i + 1].id = ai.id;
      this.leaderboardScoresCache[i + 1].score = ai.lap * 100000 + ai.lapProgress * 10000;
    }
    this.leaderboardScoresCache.sort((a, b) => b.score - a.score);
    for (let idx = 0; idx < this.leaderboardScoresCache.length; idx++) {
      const s = this.leaderboardScoresCache[idx];
      if (s.id !== 'player') {
        for (let j = 0; j < this.aiRivals.length; j++) {
          if (this.aiRivals[j].id === s.id) {
            this.aiRivals[j].rank = idx + 1;
            break;
          }
        }
      }
    }
  }

  public getPlayerRank(): number {
    const pScore = this.playerLap * 100000 + this.playerLapProgress * 10000;
    let rank = 1;
    for (let i = 0; i < this.aiRivals.length; i++) {
      const ai = this.aiRivals[i];
      if (ai.lap * 100000 + ai.lapProgress * 10000 > pScore) {
        rank++;
      }
    }
    return rank;
  }

  public getFullStartingGrid(): { id: string; name: string; driverName: string; rank: number; speed: number; lap: number; progress: number; color: string; isPlayer: boolean; carType: string }[] {
    const list = [
      {
        id: 'player',
        name: 'Hyper Predator #10',
        driverName: 'Lionel Messi',
        score: this.playerTotalScore,
        speed: Math.round(this.playerSpeed),
        lap: this.playerLap,
        progress: this.playerLapProgress,
        color: '#dc2626',
        isPlayer: true,
        carType: 'HYPER'
      },
      ...this.aiRivals.map((ai, idx) => ({
        id: ai.id,
        name: ai.name,
        driverName: ai.driverName,
        score: ai.lap * 100000 + ai.lapProgress * 10000,
        speed: Math.round(ai.speed),
        lap: ai.lap,
        progress: ai.lapProgress,
        color: `#${ai.color.toString(16).padStart(6, '0')}`,
        isPlayer: false,
        carType: idx % 2 === 0 ? 'F1' : 'HYPER'
      }))
    ];
    list.sort((a, b) => b.score - a.score);
    return list.map((item, idx) => ({ ...item, rank: idx + 1 }));
  }

  private updateCamera(delta: number) {
    const carPos = this.playerGroup.position;
    const carQuat = this.playerGroup.quaternion;
    const carForward = this._camForward.set(0, 0, 1).applyQuaternion(carQuat);
    const carUp = this._camCarUp.set(0, 1, 0).applyQuaternion(carQuat);
    const carRight = this._camRight.crossVectors(carForward, carUp).normalize();

    const targetCamPos = this._targetCamPos;
    const targetLookAt = this._targetLookAt;
    let desiredFov = this.camera.fov;

    if (this.cameraMode === 'CHASE') {
      const chaseDist = 5.6 + (this.playerSpeed / 500) * 1.5;
      const chaseHeight = 1.75;
      targetCamPos.copy(carPos).addScaledVector(carForward, -chaseDist).addScaledVector(carUp, chaseHeight);
      targetLookAt.copy(carPos).addScaledVector(carForward, 12.0).addScaledVector(carUp, 0.75);

      const speedRatio = Math.min(1.0, this.playerSpeed / 500);
      const targetFov = this.camBaseFov + Math.pow(speedRatio, 1.25) * 20;
      this.camCurrentFov = THREE.MathUtils.lerp(this.camCurrentFov, targetFov, 1.0 - Math.exp(-6.0 * delta));
      desiredFov = this.camCurrentFov;
    } else if (this.cameraMode === 'HELICOPTER') {
      if (!this.hasAerialWorldAnchor) {
        const yaw = Math.atan2(carForward.x, carForward.z) + 0.85;
        this.aerialWorldDir.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
        this.aerialWorldRight.set(this.aerialWorldDir.z, 0, -this.aerialWorldDir.x).normalize();
        this.hasAerialWorldAnchor = true;
      }
      const nowT = performance.now() * 0.00035;
      targetCamPos.copy(carPos)
        .addScaledVector(this.aerialWorldDir, -64.0)
        .addScaledVector(this.aerialWorldRight, 42.0 + Math.sin(nowT) * 12.0)
        .addScaledVector(this._camUp, 52.0 + Math.cos(nowT * 1.2) * 5.0);
      targetLookAt.copy(carPos).addScaledVector(this._camUp, 1.2);
      desiredFov = 58;
    } else if (this.cameraMode === 'DRONE') {
      targetCamPos.copy(carPos)
        .addScaledVector(carForward, 2.6)
        .addScaledVector(carUp, 5.5);
      targetLookAt.copy(carPos).addScaledVector(carForward, 42.0).addScaledVector(carUp, 1.6);
      const speedRatio = Math.min(1.0, this.playerSpeed / 520);
      desiredFov = 76 + speedRatio * 18;
    } else if (this.cameraMode === 'OVERHEAD') {
      if (!this.hasAerialWorldAnchor) {
        const yaw = Math.atan2(carForward.x, carForward.z) - 1.0;
        this.aerialWorldDir.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
        this.aerialWorldRight.set(this.aerialWorldDir.z, 0, -this.aerialWorldDir.x).normalize();
        this.hasAerialWorldAnchor = true;
      }
      targetCamPos.copy(carPos)
        .addScaledVector(this.aerialWorldDir, -84.0)
        .addScaledVector(this.aerialWorldRight, 58.0)
        .addScaledVector(this._camUp, 88.0);
      targetLookAt.copy(carPos).addScaledVector(this._camUp, 1.0);
      desiredFov = 62;
    } else if (this.cameraMode === 'HEAD_ON') {
      targetCamPos.copy(carPos)
        .addScaledVector(carForward, 42.0)
        .addScaledVector(carRight, -3.2)
        .addScaledVector(carUp, 5.2);
      targetLookAt.copy(carPos).addScaledVector(carForward, -5.0).addScaledVector(carUp, 0.9);
      desiredFov = 62;
    } else if (this.cameraMode === 'TRACKSIDE') {
      let du = this.tracksideStationU - this.playerLapProgress;
      if (du > 0.5) du -= 1.0;
      if (du < -0.5) du += 1.0;
      const signedMeters = du * this.totalTrackLength;
      if (!this.hasTracksideStation || signedMeters < -220 || signedMeters > 1600) {
        const aheadMeters = this.hasTracksideStation ? 680 : 420;
        this.tracksideStationU = getSafeCurveU(this.playerLapProgress + aheadMeters / this.totalTrackLength);
        const stPt = safeGetPointAt(this.trackCurve, this.tracksideStationU, this._aiPtTmpFallback());
        const stTan = safeGetTangentAt(this.trackCurve, this.tracksideStationU, this._aiTanA).normalize();
        const stRight = this._camTmpVec.crossVectors(stTan, this._camUp).normalize();
        this.tracksideStationPos.copy(stPt).addScaledVector(stRight, 11.0).addScaledVector(this._camUp, 1.9);
        this.hasTracksideStation = true;
        this.smoothedCamPos.copy(this.tracksideStationPos);
        this.smoothedCamLookAt.copy(carPos).addScaledVector(this._camUp, 0.9);
      }
      targetCamPos.copy(this.tracksideStationPos);
      targetLookAt.copy(carPos).addScaledVector(this._camUp, 0.9);
      const distToCam = targetCamPos.distanceTo(carPos);
      const zoomFactor = THREE.MathUtils.clamp((distToCam - 22.0) / 160.0, 0.0, 1.0);
      desiredFov = THREE.MathUtils.lerp(62.0, 38.0, zoomFactor);
    } else if (this.cameraMode === 'FIXED_ROADSIDE_30') {
      let du = this.fixedRoadsideU - this.playerLapProgress;
      if (du > 0.5) du -= 1.0;
      if (du < -0.5) du += 1.0;
      const signedMeters = du * this.totalTrackLength;
      if (!this.hasFixedRoadside || signedMeters < -85 || signedMeters > 1400) {
        const aheadMeters = this.hasFixedRoadside ? 560 : 320;
        this.fixedRoadsideU = getSafeCurveU(this.playerLapProgress + aheadMeters / this.totalTrackLength);
        const stPt = safeGetPointAt(this.trackCurve, this.fixedRoadsideU, this._aiPtTmpFallback());
        const stTan = safeGetTangentAt(this.trackCurve, this.fixedRoadsideU, this._aiTanA).normalize();
        const stRight = this._camTmpVec.crossVectors(stTan, this._camUp).normalize();
        this.fixedRoadsidePos.copy(stPt).addScaledVector(stRight, 8.6).addScaledVector(this._camUp, 1.45);
        const viewDir = this._aiTanB.copy(stTan).multiplyScalar(-0.866025).addScaledVector(stRight, -0.5).normalize();
        this.fixedRoadsideLookAt.copy(this.fixedRoadsidePos).addScaledVector(viewDir, 36.0);
        this.fixedRoadsideLookAt.y = stPt.y + 1.05;
        this.hasFixedRoadside = true;
        this.smoothedCamPos.copy(this.fixedRoadsidePos);
        this.smoothedCamLookAt.copy(this.fixedRoadsideLookAt);
      }
      targetCamPos.copy(this.fixedRoadsidePos);
      targetLookAt.copy(this.fixedRoadsideLookAt);
      desiredFov = 54;
    } else if (this.cameraMode === 'COCKPIT') {
      targetCamPos.copy(carPos).addScaledVector(carForward, 0.2).addScaledVector(carUp, 1.15);
      targetLookAt.copy(carPos).addScaledVector(carForward, 40.0).addScaledVector(carUp, 1.0);
      const speedRatio = Math.min(1.0, this.playerSpeed / 500);
      desiredFov = 76 + speedRatio * 14;
    } else if (this.cameraMode === 'HOOD') {
      targetCamPos.copy(carPos).addScaledVector(carForward, 1.6).addScaledVector(carUp, 0.95);
      targetLookAt.copy(carPos).addScaledVector(carForward, 50.0).addScaledVector(carUp, 0.9);
      const speedRatio = Math.min(1.0, this.playerSpeed / 500);
      desiredFov = 74 + speedRatio * 16;
    } else if (this.cameraMode === 'BUMPER') {
      targetCamPos.copy(carPos).addScaledVector(carForward, 2.2).addScaledVector(carUp, 0.4);
      targetLookAt.copy(carPos).addScaledVector(carForward, 50.0).addScaledVector(carUp, 0.4);
      const speedRatio = Math.min(1.0, this.playerSpeed / 500);
      desiredFov = 82 + speedRatio * 18;
    } else if (this.cameraMode === 'CINEMATIC') {
      const time = performance.now() * 0.001;
      const orbitX = Math.sin(time * 0.8) * 8.5;
      const orbitZ = Math.cos(time * 0.8) * 8.5;
      targetCamPos.copy(carPos)
        .addScaledVector(carRight, orbitX)
        .addScaledVector(carForward, orbitZ)
        .addScaledVector(carUp, 2.5);
      targetLookAt.copy(carPos).addScaledVector(carUp, 0.8);
      desiredFov = 65;
    }

    if (Math.abs(desiredFov - this.camera.fov) > 0.02) {
      this.camera.fov = desiredFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.up.set(0, 1, 0);

    const isMounted = this.cameraMode === 'COCKPIT' || this.cameraMode === 'HOOD' || this.cameraMode === 'BUMPER' || this.cameraMode === 'DRONE' || this.cameraMode === 'FIXED_ROADSIDE_30';
    const isAerialFree = this.cameraMode === 'HELICOPTER' || this.cameraMode === 'OVERHEAD';
    if (isMounted || this.smoothedCamPos.lengthSq() < 0.001) {
      this.smoothedCamPos.copy(targetCamPos);
      this.smoothedCamLookAt.copy(targetLookAt);
    } else if (this.cameraMode === 'TRACKSIDE') {
      this.smoothedCamPos.copy(targetCamPos);
      this.smoothedCamLookAt.lerp(targetLookAt, 1.0 - Math.exp(-36.0 * delta));
    } else if (isAerialFree) {
      this.smoothedCamPos.lerp(targetCamPos, 1.0 - Math.exp(-2.8 * delta));
      this.smoothedCamLookAt.lerp(targetLookAt, 1.0 - Math.exp(-3.4 * delta));
    } else {
      const posSpeed = this.cameraMode === 'CHASE' ? 14 : 10;
      const lookSpeed = this.cameraMode === 'CHASE' ? 4.5 : 3.5;
      this.smoothedCamPos.lerp(targetCamPos, 1.0 - Math.exp(-posSpeed * delta));
      this.smoothedCamLookAt.lerp(targetLookAt, 1.0 - Math.exp(-lookSpeed * delta));
    }

    this.camera.position.copy(this.smoothedCamPos);
    this.camera.lookAt(this.smoothedCamLookAt);

    if (this.dirLight) {
      this.dirLight.position.set(carPos.x + 120, carPos.y + 180, carPos.z + 80);
      this.dirLight.target.position.copy(carPos);
      this.dirLight.target.updateMatrixWorld();
    }
  }

  private _aiPtTmpFallback(): THREE.Vector3 {
    return this._aiTmpVec;
  }

  public initCameraPosition() {
    if (!this.playerGroup) return;
    const carPos = this.playerGroup.position;
    const carForward = this._camForward.set(0, 0, 1).applyQuaternion(this.playerGroup.quaternion);
    const carUp = this._camCarUp.set(0, 1, 0).applyQuaternion(this.playerGroup.quaternion);

    const targetCamPos = this._targetCamPos.copy(carPos).addScaledVector(carForward, -7.5).addScaledVector(carUp, 2.8);
    const targetLookAt = this._targetLookAt.copy(carPos).addScaledVector(carForward, 12.0).addScaledVector(carUp, 1.2);

    this.smoothedCamPos.copy(targetCamPos);
    this.smoothedCamLookAt.copy(targetLookAt);
    this.camera.position.copy(targetCamPos);
    this.camera.lookAt(targetLookAt);

    if (this.dirLight) {
      this.dirLight.position.set(carPos.x + 120, carPos.y + 180, carPos.z + 80);
      this.dirLight.target.position.copy(carPos);
      this.dirLight.target.updateMatrixWorld();
    }
  }

  private updatePerformanceMetrics(delta: number, gameThreadTime: number, renderThreadTime: number) {
    const frameTimeMs = delta * 1000;
    this.perfRingBuffer[this.perfRingIndex] = frameTimeMs;
    this.perfRingIndex = (this.perfRingIndex + 1) % 240;
    if (this.perfRingCount < 240) this.perfRingCount++;

    const nowMs = performance.now();
    if (!this.onPerfUpdate || nowMs - this.lastPerfEmitTime < 250) {
      return;
    }
    this.lastPerfEmitTime = nowMs;

    const n = this.perfRingCount;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = this.perfRingBuffer[i];
      this.perfSortScratch[i] = v;
      sum += v;
    }
    const view = this.perfSortScratch.subarray(0, n);
    view.sort();
    const p99 = view[Math.min(n - 1, Math.floor(n * 0.99))] || 4.0;
    const p999 = view[Math.min(n - 1, Math.floor(n * 0.999))] || 4.0;
    const avg = sum / Math.max(1, n);
    const fps = Math.round(1000 / Math.max(0.25, avg));

    let bottleneck: PerformanceStats['bottleneck'] = 'BALANCED';
    if (renderThreadTime > 12) bottleneck = 'RENDER THREAD';
    else if (gameThreadTime > 12) bottleneck = 'CPU GAME THREAD';
    else if (frameTimeMs > 20) bottleneck = 'GPU BOUND';

    this.perfStats = {
      fps,
      avgFrameTimeMs: parseFloat(avg.toFixed(2)),
      gameThreadMs: parseFloat(gameThreadTime.toFixed(2)),
      renderThreadMs: parseFloat(renderThreadTime.toFixed(2)),
      gpuTimeMs: parseFloat(Math.max(0, avg - gameThreadTime).toFixed(2)),
      onePercentLowFps: Math.round(1000 / Math.max(0.25, p99)),
      zeroPointOnePercentLowFps: Math.round(1000 / Math.max(0.25, p999)),
      bottleneck,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles
    };
    this.onPerfUpdate(this.perfStats);
  }

  public setTrackLayout(layout: string) {
    this.currentLayout = layout;
    this.buildTrack();

    let layoutSeed = 0;
    for (let i = 0; i < this.currentLayout.length; i++) {
      layoutSeed = (layoutSeed * 31 + this.currentLayout.charCodeAt(i)) >>> 0;
    }
    const palette = getSkyGroundPaletteForInstance(1, layoutSeed || 42);
    const groundMesh = this.scene.getObjectByName('GROUND_TERRAIN_MESH') as THREE.Mesh | undefined;
    if (groundMesh && groundMesh.material instanceof THREE.MeshStandardMaterial) {
      const userGroundTex = groundImageManager.getTextureForInstance(1, 42);
      if (!userGroundTex) {
        if (groundMesh.material.map) {
          groundMesh.material.map.dispose();
        }
        groundMesh.material.map = createGrassTerrainTexture(palette.ground, layoutSeed || 42);
        groundMesh.material.emissive.setHex(palette.ground);
        groundMesh.material.emissiveIntensity = 0.20;
        groundMesh.material.needsUpdate = true;
      }
    }
    if (!this.hasCustomBgImage) {
      this.setupWeather(this.currentWeather);
    }

    this.resetCar();
    this.playerLapProgress = 0.02;
    this.playerLap = 1;
    this.raceState = 'COUNTDOWN';
    this.countdownTimer = 3.9;
    this.lastCountdownSent = -1;
  }

  public resetCar() {
    this.playerSpeed = 0;
    this.playerLateralOffset = 0;
    this.playerSteerAngle = 0;
    this.isDrifting = false;
    this.driftAngle = 0;
    this.damagePct = 0;
    this.updatePlayerPhysics(0.016);
    this.initCameraPosition();
  }

  public cycleCamera(): PlayerCameraType {
    const modes: PlayerCameraType[] = [
      'CHASE',
      'HELICOPTER',
      'DRONE',
      'OVERHEAD',
      'HEAD_ON',
      'TRACKSIDE',
      'FIXED_ROADSIDE_30',
      'COCKPIT',
      'HOOD',
      'BUMPER',
      'CINEMATIC'
    ];
    const idx = modes.indexOf(this.cameraMode);
    this.setCameraMode(modes[(idx + 1) % modes.length]);
    return this.cameraMode;
  }

  public setCameraMode(mode: PlayerCameraType) {
    this.cameraMode = mode;
    this.hasTracksideStation = false;
    this.hasFixedRoadside = false;
    this.hasAerialWorldAnchor = false;
  }

  public destroy() {
    this.isDestroyed = true;
    this.stop();
    window.removeEventListener('resize', this.handleResize);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.renderer.dispose();
  }
}
