import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Compass,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Gauge,
  LayoutGrid,
  Maximize2,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Settings,
  Smartphone,
  Square,
  Video,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import fixWebmDuration from 'fix-webm-duration';
import {
  PlayableRacingGame,
  PlayerCameraType,
  PlayerCarTelemetry,
} from '../racing/engine/playableRacingGame';
import { ROAD_LAYOUT_PRESETS } from '../racing/engine/scenarioGenerator';
import { audioEngine } from '../racing/engine/audioEngine';
import { commentaryEngine } from '../racing/engine/commentaryEngine';
import { BroadcastCommentaryTicker } from '../racing/components/BroadcastCommentaryTicker';
import { ElectricYoutubeAdOverlay } from '../racing/components/ElectricYoutubeAdOverlay';
import { BottomSubscribeBanner } from '../racing/components/BottomSubscribeBanner';
import { RacePrizeTicker } from '../racing/components/RacePrizeTicker';
import { GameSettingsModal } from '../racing/components/GameSettingsModal';

export type StudioLayoutMode = 'split_16_9' | 'shorts_9_16' | 'racing_only' | 'gta_only';
export type GtaLagPreset = 'ultra_smooth' | 'balanced' | 'native';

interface DualGameStudioProps {
  gtaReady: boolean;
  crossOriginIsolated: boolean;
  launchMode: 'default' | 'story' | 'sandbox' | 'env_test';
  swPermissionState?: string;
  onPickFolder?: () => void;
  onRetryPermission?: () => void;
  onBackToLauncher: () => void;
  onOpenRacingSolo: () => void;
}

export const DualGameStudio: React.FC<DualGameStudioProps> = ({
  gtaReady,
  crossOriginIsolated,
  launchMode,
  swPermissionState,
  onPickFolder,
  onRetryPermission,
  onBackToLauncher,
  onOpenRacingSolo,
}) => {
  const racingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<PlayableRacingGame | null>(null);
  const externalGtaVideoRef = useRef<HTMLVideoElement | null>(null);

  const [layoutMode, setLayoutMode] = useState<StudioLayoutMode>('split_16_9');
  const [gtaLagPreset, setGtaLagPreset] = useState<GtaLagPreset>('ultra_smooth');
  const [gtaAutopilot, setGtaAutopilot] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gta_zeta_autopilot') !== '0';
    } catch {
      return true;
    }
  });
  const gtaAutopilotRef = useRef<boolean>(gtaAutopilot);
  gtaAutopilotRef.current = gtaAutopilot;
  const [gtaMountRequested, setGtaMountRequested] = useState<boolean>(gtaReady);
  const [gtaReloadNonce, setGtaReloadNonce] = useState<number>(0);
  const [externalGtaStream, setExternalGtaStream] = useState<MediaStream | null>(null);
  const gtaIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [visionHudOn, setVisionHudOn] = useState<boolean>(true);
  const [zetaApplyNotice, setZetaApplyNotice] = useState<string | null>(null);
  const [gtaZetaState, setGtaZetaState] = useState<{
    mode: string;
    tactic?: string;
    instruction?: string;
    weapon?: string;
    wanted?: number;
    visionSource?: string;
    brainStatus?: string;
  } | null>(null);

  const [autoDrive, setAutoDrive] = useState<boolean>(true);
  const [selectedTrack, setSelectedTrack] = useState<string>('GRAND_PRIX_OVAL');
  const [cameraMode, setCameraMode] = useState<PlayerCameraType>('CHASE');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(2.0);
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [isCommentaryOn, setIsCommentaryOn] = useState<boolean>(commentaryEngine.getIsEnabled());
  const [raceSeed] = useState<number>(() => Math.floor(100000 + Math.random() * 899999));

  const [telemetry, setTelemetry] = useState<PlayerCarTelemetry>({
    speedKmh: 0,
    rpm: 900,
    gear: 1,
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    isDrifting: false,
    driftAngle: 0,
    isAbsActive: false,
    isTcsActive: false,
    gForceLat: 0,
    gForceLong: 0,
    lap: 1,
    rank: 1,
    lapProgress: 0,
    currentLapTime: 0,
    bestLapTime: 0,
    lastLapTime: 0,
    isWrongWay: false,
    damagePct: 0,
  });

  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Auto Screen Recorder state (captures whole tab: GTA V + Racing 3D + Broadcast Frame)
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordMode, setRecordMode] = useState<'screen' | 'canvas' | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [autoDownload, setAutoDownload] = useState<boolean>(true);
  const [chunkLimitSecs, setChunkLimitSecs] = useState<number>(60);
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null);
  const [lastClip, setLastClip] = useState<{ blob: Blob; fileName: string } | null>(null);
  const [recorderHint, setRecorderHint] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const clipStartMsRef = useRef<number>(0);
  const secsRef = useRef<number>(0);
  const clipIndexRef = useRef<number>(1);
  const restartingRef = useRef<boolean>(false);
  const autoDownloadRef = useRef<boolean>(autoDownload);
  const chunkLimitRef = useRef<number>(chunkLimitSecs);

  useEffect(() => {
    autoDownloadRef.current = autoDownload;
  }, [autoDownload]);

  useEffect(() => {
    chunkLimitRef.current = chunkLimitSecs;
  }, [chunkLimitSecs]);

  useEffect(() => {
    if (gtaReady) setGtaMountRequested(true);
  }, [gtaReady]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'GTA_AI_TELEMETRY') {
        setGtaZetaState({
          mode: String(ev.data.mode || 'LANE_CRUISE'),
          tactic: ev.data.tactic ? String(ev.data.tactic) : undefined,
          instruction: ev.data.instruction ? String(ev.data.instruction) : undefined,
          weapon: ev.data.weapon ? String(ev.data.weapon) : undefined,
          wanted: ev.data.wanted !== undefined ? Number(ev.data.wanted) : undefined,
          visionSource: ev.data.visionSource ? String(ev.data.visionSource) : undefined,
          brainStatus: ev.data.brainStatus ? String(ev.data.brainStatus) : undefined,
        });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    if (externalGtaVideoRef.current) {
      externalGtaVideoRef.current.srcObject = externalGtaStream;
      if (externalGtaStream) externalGtaVideoRef.current.play().catch(() => {});
    }
    return () => {
      externalGtaStream?.getTracks().forEach((t) => t.stop());
    };
  }, [externalGtaStream]);

  const toggleExternalGtaCapture = async () => {
    if (externalGtaStream) {
      externalGtaStream.getTracks().forEach((t) => t.stop());
      setExternalGtaStream(null);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 60 },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (track) track.onended = () => setExternalGtaStream(null);
      setExternalGtaStream(stream);
    } catch {
      // cancelled
    }
  };

  // Build GTA V iframe URL with uncapped FPS (fps=0 -> -frameLimit=0) & anti-lag query params
  const effectiveGtaIframeUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('mode', launchMode === 'story' ? 'story' : 'sandbox');
    if (launchMode === 'env_test') params.set('map', 'env_test');
    params.set('cfg', '1_3-american');

    if (gtaLagPreset === 'ultra_smooth') {
      params.set('low', '1');
      params.set('res', '1280x720');
      params.set('scale', '0.85');
      params.set('fps', '0');
    } else if (gtaLagPreset === 'balanced') {
      params.set('res', '1280x720');
      params.set('scale', '0.92');
      params.set('fps', '0');
    } else {
      params.set('fps', '0');
    }
    params.set('embed', '1');
    params.set('studio', '0');
    params.set('autopilot', gtaAutopilotRef.current ? '1' : '0');
    params.set('zeta', gtaAutopilotRef.current ? '1' : '0');
    if (gtaReloadNonce > 0) params.set('_r', String(gtaReloadNonce));
    return `/game.html?${params.toString()}`;
  }, [launchMode, gtaLagPreset, gtaReloadNonce]);

  const applyMossZetaNow = () => {
    setGtaAutopilot(true);
    try {
      localStorage.setItem('gta_zeta_autopilot', '1');
      sessionStorage.setItem('gta_zeta_autopilot', '1');
    } catch {
      // ignore
    }
    try {
      gtaIframeRef.current?.contentWindow?.postMessage(
        { type: 'APPLY_ZETA' },
        window.location.origin
      );
    } catch {
      // ignore
    }
    setZetaApplyNotice('Đã áp dụng MOSS-ZETA 30Hz + Vision cho GTA V!');
    window.setTimeout(() => setZetaApplyNotice(null), 4000);
  };

  const fullscreenGtaStudioUrl = useMemo(() => {
    const base = effectiveGtaIframeUrl
      .replace(/([?&])_r=\d+&?/, '$1')
      .replace(/([?&])embed=1&?/, '$1')
      .replace(/([?&])studio=0&?/, '$1')
      .replace(/[?&]$/, '');
    return `${base}${base.includes('?') ? '&' : '?'}studio=1`;
  }, [effectiveGtaIframeUrl]);

  // Initialize 3D Racing Engine
  useEffect(() => {
    const canvas = racingCanvasRef.current;
    if (!canvas) return;

    const game = new PlayableRacingGame(canvas);
    gameRef.current = game;
    game.autoDrive = true;
    game.loopForever = true;
    game.speedMultiplier = speedMultiplier;
    game.setFpsMode(0, false);
    audioEngine.setMuted(true);

    game.onTelemetryUpdate = (t) => setTelemetry(t);
    game.start();

    return () => {
      game.destroy();
      gameRef.current = null;
    };
  }, []);

  // Sync autopilot / manual controls
  useEffect(() => {
    if (gameRef.current) {
      gameRef.current.autoDrive = autoDrive;
    }
  }, [autoDrive]);

  useEffect(() => {
    if (autoDrive) return;
    const keys = new Set<string>();
    const syncKeys = () => {
      const g = gameRef.current;
      if (!g) return;
      g.input.throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
      g.input.brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
      const left = keys.has('KeyA') || keys.has('ArrowLeft');
      const right = keys.has('KeyD') || keys.has('ArrowRight');
      g.input.steer = left ? 1 : right ? -1 : 0;
      g.input.handbrake = keys.has('Space');
      g.input.boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
    };
    const onDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
          e.preventDefault();
        }
      }
      keys.add(e.code);
      syncKeys();
    };
    const onUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
      syncKeys();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [autoDrive]);

  // Resize racing canvas cleanly when layout switches
  useEffect(() => {
    const t = window.setTimeout(() => {
      gameRef.current?.handleResize();
    }, 80);
    return () => window.clearTimeout(t);
  }, [layoutMode]);

  const triggerDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
    setDownloadedNotice(fileName);
    window.setTimeout(() => setDownloadedNotice(null), 5000);
  };

  const pickBestMime = (): string => {
    const candidates = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    for (const m of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m;
    }
    return 'video/webm';
  };

  const stopRecording = () => {
    restartingRef.current = false;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
    setRecordMode(null);
  };

  useEffect(() => {
    return () => {
      stopRecording();
    };
  }, []);

  const spawnSegmentRecorder = (stream: MediaStream, mode: 'screen' | 'canvas') => {
    const mime = pickBestMime();
    const chunks: BlobPart[] = [];
    chunksRef.current = chunks;
    secsRef.current = 0;
    setRecordingSeconds(0);
    clipStartMsRef.current = performance.now();

    const mr = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 8_000_000,
    });
    recorderRef.current = mr;

    mr.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    mr.onstop = async () => {
      const durationMs = Math.max(1000, Math.round(performance.now() - clipStartMsRef.current));
      if (chunks.length > 0) {
        let blob = new Blob(chunks, { type: mime });
        if (mime.includes('webm')) {
          try {
            blob = await fixWebmDuration(blob, durationMs, { logger: false });
          } catch {
            // keep original blob if fix fails
          }
        }
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
        const idx = clipIndexRef.current++;
        const prefix = mode === 'screen' ? 'DualStudio_GTA_Racing' : 'Racing3D_Studio';
        const fileName = `${prefix}_Clip${idx}_${stamp}.${ext}`;
        setLastClip({ blob, fileName });
        if (autoDownloadRef.current) {
          triggerDownload(blob, fileName);
        }
      }

      if (restartingRef.current && streamRef.current && streamRef.current.active) {
        restartingRef.current = false;
        spawnSegmentRecorder(streamRef.current, mode);
      }
    };

    mr.start(500);
  };

  const startAutoScreenRecord = async (mode: 'screen' | 'canvas') => {
    if (isRecording) {
      stopRecording();
      return;
    }
    setRecorderHint(null);
    try {
      let stream: MediaStream;
      if (mode === 'screen') {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 60 },
          audio: true,
          preferCurrentTab: true,
          selfBrowserSurface: 'include',
        } as DisplayMediaStreamOptions);
      } else {
        const canvas = racingCanvasRef.current;
        if (!canvas) return;
        stream = canvas.captureStream(60);
      }

      streamRef.current = stream;
      const vTrack = stream.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => {
          stopRecording();
        };
      }

      setRecordMode(mode);
      setIsRecording(true);
      spawnSegmentRecorder(stream, mode);

      timerRef.current = window.setInterval(() => {
        secsRef.current += 1;
        setRecordingSeconds(secsRef.current);
        const limit = chunkLimitRef.current;
        if (
          limit > 0 &&
          secsRef.current >= limit &&
          recorderRef.current &&
          recorderRef.current.state === 'recording'
        ) {
          restartingRef.current = true;
          recorderRef.current.stop();
        }
      }, 1000);
    } catch {
      setRecorderHint('Bạn đã hủy chọn màn hình quay. Bấm lại "Tự Quay Màn Hình" và chọn Tab hiện tại.');
      window.setTimeout(() => setRecorderHint(null), 5000);
    }
  };

  const handleSaveClipNow = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      restartingRef.current = true;
      recorderRef.current.stop();
    }
  };

  const fmtSecs = (s: number) => {
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`;
  };

  const showRacing = layoutMode !== 'gta_only';
  const showGta = layoutMode !== 'racing_only';

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden bg-[#07090f] text-zinc-100 select-none">
      {/* STUDIO TOP BAR */}
      <header className="shrink-0 border-b border-zinc-800/90 bg-[#0d111a]/95 px-3 py-2 flex flex-wrap items-center justify-between gap-2 z-30">
        {/* Left: Back + Layout Switcher */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onBackToLauncher}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 whitespace-nowrap transition"
          >
            &larr; Launcher
          </button>

          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
            {[
              { id: 'split_16_9', label: 'Song song 16:9', icon: LayoutGrid },
              { id: 'shorts_9_16', label: 'Dọc Shorts 9:16', icon: Smartphone },
              { id: 'racing_only', label: 'Chỉ Đua Xe 3D', icon: Gauge },
              { id: 'gta_only', label: 'Chỉ GTA V', icon: Maximize2 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLayoutMode(item.id as StudioLayoutMode)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition ${
                    layoutMode === item.id
                      ? 'bg-cyan-500 text-zinc-950 shadow'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* GTA Anti-Lag Preset */}
          <div className="flex items-center gap-1 bg-zinc-900 border border-emerald-500/30 rounded-lg px-2 py-1">
            <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[10px] font-mono text-zinc-400 hidden xl:inline">GTA FPS:</span>
            <select
              value={gtaLagPreset}
              onChange={(e) => setGtaLagPreset(e.target.value as GtaLagPreset)}
              className="bg-zinc-900 text-emerald-300 text-[11px] font-semibold outline-none cursor-pointer"
            >
              <option value="ultra_smooth">Siêu mượt ≥250 FPS (720p · 0.85x · Không giới hạn)</option>
              <option value="balanced">Sắc nét ≥250 FPS (720p · 0.92x · Không giới hạn)</option>
              <option value="native">Gốc Full ≥250 FPS (Native · Không giới hạn)</option>
            </select>
            <button
              type="button"
              onClick={() => setGtaReloadNonce((n) => n + 1)}
              title="Áp dụng lại cấu hình FPS cho GTA V"
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !gtaAutopilot;
              setGtaAutopilot(next);
              try {
                localStorage.setItem('gta_zeta_autopilot', next ? '1' : '0');
                sessionStorage.setItem('gta_zeta_autopilot', next ? '1' : '0');
              } catch {
                // ignore
              }
              try {
                gtaIframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_AUTOPILOT', enabled: next },
                  window.location.origin
                );
              } catch {
                // ignore
              }
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap transition ${
              gtaAutopilot
                ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white'
            }`}
          >
            {gtaAutopilot ? 'MOSS-ZETA AI: BẬT' : '🎮 GTA Thủ Công'}
          </button>

          <button
            type="button"
            onClick={applyMossZetaNow}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-emerald-400/70 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 whitespace-nowrap transition"
          >
            ⚡ Áp Dụng ZETA
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !visionHudOn;
              setVisionHudOn(next);
              try {
                gtaIframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_VISION_HUD', enabled: next },
                  window.location.origin
                );
              } catch {
                // ignore
              }
            }}
            title="Bật / Tắt khung nhận diện Mắt AI trực tiếp trên màn hình GTA V"
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap transition ${
              visionHudOn
                ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 hover:bg-cyan-500/30'
                : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white'
            }`}
          >
            {visionHudOn ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>Mắt AI</span>
          </button>
        </div>

        {/* Right: Auto Screen Recorder + Broadcast Frame Settings */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1">
            <button
              type="button"
              onClick={() => startAutoScreenRecord('screen')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition ${
                isRecording && recordMode === 'screen'
                  ? 'bg-rose-700 text-white border border-rose-400'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {isRecording ? <Square className="w-3 h-3 fill-current" /> : <Video className="w-3.5 h-3.5" />}
              <span>{isRecording ? `Dừng (${fmtSecs(recordingSeconds)})` : 'Tự Quay Màn Hình'}</span>
            </button>

            {isRecording && (
              <button
                type="button"
                onClick={handleSaveClipNow}
                className="px-2 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold whitespace-nowrap"
              >
                Lưu Clip Ngay
              </button>
            )}

            <button
              type="button"
              onClick={() => setAutoDownload((v) => !v)}
              className={`px-2 py-1 rounded-md text-[11px] font-bold border whitespace-nowrap transition ${
                autoDownload
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-400'
              }`}
            >
              Tự Tải: {autoDownload ? 'BẬT' : 'TẮT'}
            </button>

            <select
              value={chunkLimitSecs}
              onChange={(e) => setChunkLimitSecs(Number(e.target.value))}
              className="bg-zinc-950 border border-zinc-700 rounded-md px-1.5 py-1 text-[11px] font-semibold text-zinc-200 outline-none cursor-pointer"
            >
              <option value={30}>Cắt mỗi 30s</option>
              <option value={60}>Cắt mỗi 60s</option>
              <option value={120}>Cắt mỗi 120s</option>
              <option value={0}>Quay liên tục</option>
            </select>

            {lastClip && !isRecording && (
              <button
                type="button"
                onClick={() => triggerDownload(lastClip.blob, lastClip.fileName)}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                <span>Tải lại Clip</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-cyan-600/35 to-fuchsia-600/35 hover:from-cyan-500/45 hover:to-fuchsia-500/45 border border-cyan-400/60 text-[11px] font-bold text-cyan-100 whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-cyan-300" />
            <span>Khung &amp; Kênh YouTube</span>
          </button>

          <button
            type="button"
            onClick={onOpenRacingSolo}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-semibold text-zinc-200 whitespace-nowrap"
          >
            Đua Xe Full &rarr;
          </button>
        </div>
      </header>

      {/* SECONDARY RACING MINI BAR */}
      {showRacing && (
        <div className="shrink-0 border-b border-zinc-800/70 bg-[#0a0e17] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAutoDrive((v) => !v)}
              className={`px-2.5 py-1 rounded-md font-bold border whitespace-nowrap transition ${
                autoDrive
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                  : 'bg-sky-500/20 border-sky-400/60 text-sky-300'
              }`}
            >
              {autoDrive ? '🤖 AI Tự Đua (Chơi GTA thoải mái)' : '🎮 Tự Lái Xe (W A S D + Shift)'}
            </button>

            <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-0.5">
              <Compass className="w-3 h-3 text-cyan-400" />
              <select
                value={selectedTrack}
                onChange={(e) => {
                  setSelectedTrack(e.target.value);
                  gameRef.current?.setTrackLayout(e.target.value);
                }}
                className="bg-zinc-900 text-cyan-300 text-[11px] font-semibold outline-none max-w-[160px]"
              >
                {ROAD_LAYOUT_PRESETS.slice(0, 30).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-md px-1.5 py-0.5">
              <Camera className="w-3 h-3 text-cyan-400" />
              {(
                [
                  { id: 'CHASE', label: 'Bám đuôi' },
                  { id: 'DRONE', label: 'Drone' },
                  { id: 'HELICOPTER', label: 'Trực thăng' },
                  { id: 'TRACKSIDE', label: 'Ven đường' },
                  { id: 'CINEMATIC', label: '360°' },
                ] as { id: PlayerCameraType; label: string }[]
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCameraMode(c.id);
                    gameRef.current?.setCameraMode(c.id);
                  }}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${
                    cameraMode === c.id ? 'bg-cyan-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-0.5 bg-zinc-900 border border-zinc-800 rounded-md p-0.5">
              {[1.0, 1.5, 2.0, 2.5].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => {
                    setSpeedMultiplier(sp);
                    if (gameRef.current) gameRef.current.speedMultiplier = sp;
                  }}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                    speedMultiplier === sp ? 'bg-amber-500 text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {sp.toFixed(1)}x
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !isMuted;
                setIsMuted(next);
                audioEngine.setMuted(next);
                if (!next) audioEngine.init();
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white whitespace-nowrap"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
              <span>{isMuted ? 'Tắt tiếng Xe' : 'Tiếng Xe Bật'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCommentaryOn(commentaryEngine.toggle())}
              className={`flex items-center gap-1 px-2 py-1 rounded-md border whitespace-nowrap ${
                isCommentaryOn
                  ? 'bg-rose-950/60 border-rose-500/50 text-rose-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              {isCommentaryOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              <span>BLV</span>
            </button>
          </div>
        </div>
      )}

      {/* BROADCAST STAGE CONTAINER */}
      <div className="relative flex-1 min-h-0 w-full p-2 sm:p-3 flex items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_center,_#111827_0%,_#05070c_75%)]">
        {/* Notifications */}
        {downloadedNotice && (
          <div className="absolute top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl border border-emerald-400/70 bg-emerald-950/95 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-2xl">
            <Check className="w-4 h-4 text-emerald-400" />
            <span>Đã tự tải clip: {downloadedNotice}</span>
          </div>
        )}
        {recorderHint && (
          <div className="absolute top-5 left-1/2 -translate-x-1/2 z-50 rounded-xl border border-amber-400/70 bg-amber-950/95 px-4 py-2 text-xs font-medium text-amber-200 shadow-2xl">
            {recorderHint}
          </div>
        )}
        {zetaApplyNotice && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl border border-emerald-400/70 bg-emerald-950/95 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-2xl">
            <Zap className="w-4 h-4 text-emerald-400" />
            <span>{zetaApplyNotice}</span>
          </div>
        )}

        {/* Outer Broadcast Frame */}
        <div
          className={`relative overflow-hidden rounded-2xl border-2 border-cyan-400/55 bg-black shadow-[0_0_40px_rgba(6,182,212,0.22)] flex ${
            layoutMode === 'shorts_9_16'
              ? 'h-full aspect-[9/16] max-h-full flex-col'
              : 'w-full h-full flex-col lg:flex-row'
          }`}
        >
          {/* PANE 1: 3D RACING GAME */}
          {showRacing && (
            <div
              className={`relative overflow-hidden bg-black ${
                layoutMode === 'split_16_9'
                  ? 'w-full lg:w-1/2 h-1/2 lg:h-full border-b lg:border-b-0 lg:border-r border-cyan-500/35'
                  : layoutMode === 'shorts_9_16'
                  ? 'w-full h-1/2 border-b border-cyan-500/35'
                  : 'w-full h-full'
              }`}
            >
              <canvas
                ref={racingCanvasRef}
                className="w-full h-full block"
                onClick={() => {
                  if (!isMuted) audioEngine.init();
                }}
              />

              {/* Clean Racing HUD Telemetry Pill */}
              <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 flex items-center gap-2 rounded-xl border border-white/10 bg-black/55 px-2.5 py-1 backdrop-blur-sm">
                <div className="w-6 h-6 rounded-full border border-amber-400/80 bg-gradient-to-br from-amber-500 via-rose-600 to-indigo-700 flex items-center justify-center">
                  <span className="text-[8px] font-black text-white">CR7</span>
                </div>
                <div className="font-mono leading-tight">
                  <div className="text-sm font-black italic text-white">
                    {telemetry.speedKmh} <span className="text-[9px] text-cyan-400">KM/H</span>
                  </div>
                  <div className="text-[9px] text-amber-300 font-bold">
                    P{telemetry.rank}/12 · VÒNG {telemetry.lap}
                    {telemetry.aiMode ? ` · ${telemetry.aiMode}${telemetry.aiConfidence !== undefined ? ` (${telemetry.aiConfidence}%)` : ''}` : ''}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PANE 2: GTA V WEB */}
          {showGta && (
            <div
              className={`relative overflow-hidden bg-[#080b12] ${
                layoutMode === 'split_16_9'
                  ? 'w-full lg:w-1/2 h-1/2 lg:h-full'
                  : layoutMode === 'shorts_9_16'
                  ? 'w-full h-1/2'
                  : 'w-full h-full'
              }`}
            >
              {externalGtaStream ? (
                <>
                  <video
                    ref={externalGtaVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover block"
                  />
                  <button
                    type="button"
                    onClick={toggleExternalGtaCapture}
                    className="absolute bottom-2.5 left-2.5 z-20 rounded-lg border border-rose-400/50 bg-rose-950/80 px-2.5 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-900"
                  >
                    ■ Ngắt bắt hình Tab GTA V
                  </button>
                </>
              ) : !crossOriginIsolated ? (
                <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center gap-3">
                  <p className="text-sm font-semibold text-sky-200 max-w-md">
                    GTA V cần chạy trên tab trình duyệt độc lập (SharedArrayBuffer bị chặn trong khung Preview).
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <a
                      href={`${window.location.origin}/?tab=dual_studio`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-300"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Mở trên tab trình duyệt mới
                    </a>
                    <button
                      type="button"
                      onClick={toggleExternalGtaCapture}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/60 bg-cyan-500/20 px-3.5 py-2 text-xs font-bold text-cyan-100 hover:bg-cyan-500/30"
                    >
                      📺 Bắt Hình Tab GTA V Đang Mở
                    </button>
                  </div>
                </div>
              ) : !gtaReady && !gtaMountRequested ? (
                <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center gap-3">
                  <FolderOpen className="w-10 h-10 text-amber-400" />
                  <h3 className="text-sm font-bold text-white">Chưa gắn thư mục GrandV-assets</h3>
                  <p className="text-xs text-zinc-400 max-w-sm">
                    {swPermissionState === 'prompt'
                      ? 'Trình duyệt cần xác nhận lại quyền đọc thư mục GrandV-assets.'
                      : 'Hãy chọn thư mục GrandV-assets trên máy bạn hoặc bắt hình từ Tab GTA V đang mở.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {swPermissionState === 'prompt' && onRetryPermission && (
                      <button
                        type="button"
                        onClick={onRetryPermission}
                        className="rounded-lg bg-emerald-400 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-300"
                      >
                        Cấp quyền lại ngay
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onPickFolder || onBackToLauncher}
                      className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-400"
                    >
                      Chọn thư mục GrandV-assets
                    </button>
                    <button
                      type="button"
                      onClick={toggleExternalGtaCapture}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/60 bg-cyan-500/20 px-3 py-2 text-xs font-bold text-cyan-100 hover:bg-cyan-500/30"
                    >
                      📺 Bắt Hình Tab GTA V
                    </button>
                  </div>
                </div>
              ) : !gtaReady ? (
                <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center gap-3">
                  <FolderOpen className="w-10 h-10 text-amber-400" />
                  <p className="text-xs text-zinc-300 max-w-sm">
                    Cần gắn thư mục <strong>GrandV-assets</strong> trước khi nạp GTA V vào khung.
                  </p>
                  <button
                    type="button"
                    onClick={onPickFolder || onBackToLauncher}
                    className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-400"
                  >
                    Chọn thư mục GrandV-assets
                  </button>
                </div>
              ) : (
                <>
                  <iframe
                    ref={gtaIframeRef}
                    key={`gta_${launchMode}_${gtaLagPreset}_${gtaReloadNonce}`}
                    src={effectiveGtaIframeUrl}
                    title="Grand-V GTA V"
                    className="w-full h-full border-0 block"
                    allow="autoplay; fullscreen; gamepad; pointer-lock"
                  />
                  {gtaAutopilot && gtaZetaState && (
                    <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 max-w-[320px] rounded-xl border border-emerald-400/40 bg-black/70 px-2.5 py-1.5 backdrop-blur-sm">
                      <div className="font-mono text-[10px] font-black text-emerald-300 truncate">
                        ZETA · {gtaZetaState.tactic || gtaZetaState.mode}
                        {gtaZetaState.weapon ? ` · ${gtaZetaState.weapon}` : ''}
                        {gtaZetaState.wanted ? ` · ★${gtaZetaState.wanted}` : ''}
                      </div>
                      <div className="text-[9.5px] text-zinc-200 truncate mt-0.5">
                        {gtaZetaState.instruction || ''}
                        {gtaZetaState.visionSource ? ` · ${gtaZetaState.visionSource}` : ''}
                        {gtaZetaState.brainStatus ? ` · ${gtaZetaState.brainStatus}` : ''}
                      </div>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-2.5 z-20 flex items-center gap-1.5">
                    <a
                      href={fullscreenGtaStudioUrl}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-zinc-200 backdrop-blur-sm hover:bg-black/85"
                    >
                      <Maximize2 className="w-3 h-3 text-cyan-300" />
                      Mở toàn màn hình GTA V + Khung Quay
                    </a>
                    <button
                      type="button"
                      onClick={toggleExternalGtaCapture}
                      className="rounded-lg border border-cyan-400/40 bg-black/65 px-2 py-1 text-[10px] font-semibold text-cyan-200 backdrop-blur-sm hover:bg-black/85"
                    >
                      📺 Bắt Tab GTA
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* BROADCAST FRAME OVERLAYS (GAMEVIPDINHCAO8888 STYLE) */}
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[78%] flex flex-col items-center gap-1.5">
            <RacePrizeTicker seed={raceSeed} instanceId={1} size={layoutMode === 'shorts_9_16' ? 'tile' : 'full'} />
          </div>

          <ElectricYoutubeAdOverlay
            className="absolute top-2.5 right-3 z-20"
            size={layoutMode === 'shorts_9_16' ? 'compact' : 'full'}
          />

          <BroadcastCommentaryTicker
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[85%]"
            size={layoutMode === 'shorts_9_16' ? 'tile' : 'full'}
          />

          <BottomSubscribeBanner
            elapsedSecs={recordingSeconds}
            totalSecs={chunkLimitSecs > 0 ? chunkLimitSecs : 60}
            forceVisible={!isRecording || (recordingSeconds >= 18 && recordingSeconds <= 28)}
            size={layoutMode === 'shorts_9_16' ? 'tile' : 'full'}
            className="absolute bottom-3 right-3 z-20 max-w-[44%]"
          />

          {/* Live REC Indicator inside frame */}
          {isRecording && (
            <div className="pointer-events-none absolute top-3 left-3 z-30 flex items-center gap-1.5 rounded-full border border-rose-400/70 bg-rose-950/90 px-2.5 py-0.5 font-mono text-[10px] font-bold text-rose-200 shadow-lg">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-ping" />
              <span>REC {fmtSecs(recordingSeconds)}</span>
            </div>
          )}
        </div>
      </div>

      <GameSettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        sampleSeed={raceSeed}
      />
    </div>
  );
};
