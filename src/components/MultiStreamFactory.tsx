import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Gamepad2,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Settings,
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
  WeatherType,
} from '../racing/engine/playableRacingGame';
import { ROAD_LAYOUT_PRESETS } from '../racing/engine/scenarioGenerator';
import { audioEngine } from '../racing/engine/audioEngine';
import { commentaryEngine } from '../racing/engine/commentaryEngine';
import { BroadcastCommentaryTicker } from '../racing/components/BroadcastCommentaryTicker';
import { ElectricYoutubeAdOverlay } from '../racing/components/ElectricYoutubeAdOverlay';
import { BottomSubscribeBanner } from '../racing/components/BottomSubscribeBanner';
import { RacePrizeTicker } from '../racing/components/RacePrizeTicker';
import { GameSettingsModal } from '../racing/components/GameSettingsModal';
import { generateRacePrize } from '../racing/engine/racePrizeGenerator';
import { GameBrandingSettings, gameSettingsStore } from '../racing/utils/gameSettings';

export type FactoryGameChoice = 'gta5' | 'racing3d' | 'mixed';
export type GtaMultiMode = 'smart_mirror' | 'direct_engines';
export type AspectRatioMode = '9:16' | '16:9';

interface ExportedClip {
  id: string;
  streamIndex: number;
  fileName: string;
  blob: Blob;
  createdAt: string;
  sizeBytes: number;
}

interface MultiStreamFactoryProps {
  gtaReady: boolean;
  crossOriginIsolated: boolean;
  launchMode: 'default' | 'story' | 'sandbox' | 'env_test';
  swPermissionState?: string;
  onPickFolder?: () => void;
  onRetryPermission?: () => void;
  onBackToLauncher: () => void;
  onOpenRacingSolo: () => void;
  onOpenDualStudio: () => void;
}

export type FactoryFpsMode = 'uncapped' | '250' | '120' | '60';

const STREAM_COUNT_OPTIONS = [1, 2, 3, 4, 6, 8, 10] as const;

interface UniqueStreamScenario {
  scenarioId: string;
  label: string;
  camera: PlayerCameraType;
  gtaMode: 'sandbox' | 'story' | 'env_test';
  delayMs: number;
  panX: number;
  zoom: number;
  filter: string;
}

const UNIQUE_STREAM_SCENARIOS: UniqueStreamScenario[] = [
  { scenarioId: 'highway_racer',    label: 'Lái Chuẩn & Tác Chiến (Live)', camera: 'CHASE',      gtaMode: 'sandbox', delayMs: 0,     panX: 0.0,   zoom: 1.0,  filter: 'none' },
  { scenarioId: 'story_protagonist',label: 'Hủy Diệt Hạng Nặng (Live)',   camera: 'DRONE',      gtaMode: 'sandbox', delayMs: 0,     panX: 0.0,   zoom: 1.04, filter: 'contrast(1.05) saturate(1.10)' },
  { scenarioId: 'city_drifter',     label: 'Tuần Tra & Drive-By (T-4s)',   camera: 'HELICOPTER', gtaMode: 'sandbox', delayMs: 4000,  panX: -0.14, zoom: 1.12, filter: 'contrast(1.07) saturate(1.16)' },
  { scenarioId: 'foot_explorer',    label: 'Càn Quét Đường Phố (T-8s)',    camera: 'COCKPIT',    gtaMode: 'sandbox', delayMs: 8000,  panX: 0.14,  zoom: 1.12, filter: 'contrast(1.05) brightness(1.04)' },
  { scenarioId: 'stunt_driver',     label: 'Đột Kích Shotgun (T-12s)',     camera: 'HOOD',       gtaMode: 'sandbox', delayMs: 12000, panX: 0.0,   zoom: 1.18, filter: 'saturate(1.18) contrast(1.06)' },
  { scenarioId: 'combat_survivor',  label: 'Sinh Tồn Truy Nã 5★ (T-16s)',  camera: 'BUMPER',     gtaMode: 'sandbox', delayMs: 16000, panX: -0.12, zoom: 1.12, filter: 'sepia(0.10) saturate(1.18)' },
  { scenarioId: 'night_cruiser',    label: 'Lái Xe Phố Đêm Chuẩn (T-20s)', camera: 'TRACKSIDE',  gtaMode: 'sandbox', delayMs: 20000, panX: 0.12,  zoom: 1.14, filter: 'hue-rotate(-8deg) saturate(1.22)' },
  { scenarioId: 'chaotic_escape',   label: 'Nổ Tung & RPG (T-24s)',        camera: 'HEAD_ON',    gtaMode: 'sandbox', delayMs: 24000, panX: -0.16, zoom: 1.16, filter: 'contrast(1.10)' },
  { scenarioId: 'precision_taxi',   label: 'Tài Xế Đô Thị Mượt (T-28s)',   camera: 'OVERHEAD',   gtaMode: 'sandbox', delayMs: 28000, panX: 0.16,  zoom: 1.16, filter: 'brightness(1.04) saturate(1.16)' },
  { scenarioId: 'env_tester',       label: 'Tác Chiến Toàn Diện (T-32s)',  camera: 'CINEMATIC',  gtaMode: 'sandbox', delayMs: 32000, panX: 0.0,   zoom: 1.10, filter: 'contrast(1.10) saturate(1.18)' },
];

interface GtaAiTileTelemetry {
  version?: string;
  scenario: string;
  mode: string;
  tactic?: string;
  instruction?: string;
  think?: string;
  brainStatus?: string;
  visionSource?: string;
  compactPkg?: string;
  weapon?: string;
  shots?: number;
  laneOffset?: number;
  curvature?: number;
  motion: number;
  playerState?: string;
  vehicleState?: string;
  confidence?: number;
  wanted?: number;
  checkpoint?: string;
  controllerStatus?: string;
}

interface RingBufferedFrame {
  ts: number;
  canvas: HTMLCanvasElement;
}

function drawCoverWithPan(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number,
  zoom: number,
  panX: number
) {
  if (!srcW || !srcH) return;
  const targetAspect = destW / destH;
  const srcAspect = srcW / srcH;

  let cropW: number;
  let cropH: number;
  if (srcAspect > targetAspect) {
    cropH = srcH / zoom;
    cropW = cropH * targetAspect;
  } else {
    cropW = srcW / zoom;
    cropH = cropW / targetAspect;
  }

  cropW = Math.min(srcW, cropW);
  cropH = Math.min(srcH, cropH);

  const maxOffsetX = Math.max(0, (srcW - cropW) / 2);
  const sx = Math.max(0, Math.min(srcW - cropW, (srcW - cropW) / 2 + panX * maxOffsetX * 2));
  const sy = Math.max(0, (srcH - cropH) / 2);

  ctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, destW, destH);
}

function drawTileBroadcastOverlays(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  streamIndex: number,
  seed: number,
  branding: GameBrandingSettings,
  elapsedSec: number,
  totalSec: number,
  subLabel: string
) {
  // Subtle broadcast frame border
  ctx.save();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.75)';
  ctx.lineWidth = Math.max(2, Math.round(w * 0.006));
  ctx.strokeRect(1, 1, w - 2, h - 2);

  // Top-left Stream Badge
  const pad = Math.round(w * 0.03);
  const badgeH = Math.max(22, Math.round(h * 0.038));
  ctx.fillStyle = 'rgba(7, 11, 24, 0.85)';
  ctx.fillRect(pad, pad, Math.round(w * 0.42), badgeH);
  ctx.fillStyle = '#38bdf8';
  ctx.font = `bold ${Math.max(10, Math.round(badgeH * 0.48))}px sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText(`LUỒNG #${streamIndex + 1} · ${subLabel}`, pad + 8, pad + badgeH / 2);

  // Top-right YouTube Channel Badge
  if (branding.showRightAdOverlay) {
    const ch = branding.youtubeChannel || '@SpeedKingRacing';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    const ytW = Math.round(w * 0.44);
    ctx.fillRect(w - ytW - pad, pad, ytW, badgeH);
    ctx.fillStyle = '#fbbf24';
    ctx.font = `bold ${Math.max(10, Math.round(badgeH * 0.48))}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(ch, w - pad - 8, pad + badgeH / 2);
    ctx.textAlign = 'left';
  }

  // Bottom Prize Banner
  const prize = generateRacePrize(seed, streamIndex + 1, branding.contentLanguage);
  const bannerH = Math.max(24, Math.round(h * 0.045));
  ctx.fillStyle = 'rgba(10, 15, 30, 0.88)';
  ctx.fillRect(pad, h - bannerH - pad, w - pad * 2, bannerH);
  ctx.fillStyle = '#fde68a';
  ctx.font = `bold ${Math.max(10, Math.round(bannerH * 0.46))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(prize.bannerText.slice(0, 48), w / 2, h - pad - bannerH / 2);

  // Mid-video Subscribe CTA
  const ratio = totalSec > 0 ? elapsedSec / totalSec : 0;
  if (ratio >= 0.42 && ratio <= 0.56 && branding.subscribeCallToAction) {
    const ctaH = Math.max(26, Math.round(h * 0.05));
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(pad, h - bannerH - ctaH - pad * 1.4, w - pad * 2, ctaH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.max(10, Math.round(ctaH * 0.44))}px sans-serif`;
    ctx.fillText(`🔔 ${branding.subscribeCallToAction.slice(0, 46)}`, w / 2, h - bannerH - pad * 1.4 - ctaH / 2);
  }
  ctx.restore();
}

export const MultiStreamFactory: React.FC<MultiStreamFactoryProps> = ({
  gtaReady,
  crossOriginIsolated,
  launchMode,
  swPermissionState,
  onPickFolder,
  onRetryPermission,
  onBackToLauncher,
  onOpenRacingSolo,
  onOpenDualStudio,
}) => {
  const [gameChoice, setGameChoice] = useState<FactoryGameChoice>('gta5');
  const [gtaMultiMode, setGtaMultiMode] = useState<GtaMultiMode>('smart_mirror');
  const [gtaEnginePoolCount, setGtaEnginePoolCount] = useState<number>(2);
  const [fpsMode, setFpsMode] = useState<FactoryFpsMode>('uncapped');
  const [factoryFps, setFactoryFps] = useState<number>(250);
  const [streamCount, setStreamCount] = useState<number>(10);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('9:16');
  const [chunkSeconds, setChunkSeconds] = useState<number>(60);
  const [videoFormat, setVideoFormat] = useState<'mp4' | 'webm'>('mp4');
  const [autoDownload, setAutoDownload] = useState<boolean>(true);
  const [gtaAutopilot, setGtaAutopilot] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gta_zeta_autopilot') !== '0';
    } catch {
      return true;
    }
  });
  const gtaAutopilotRef = useRef<boolean>(gtaAutopilot);
  gtaAutopilotRef.current = gtaAutopilot;
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isExportingAll, setIsExportingAll] = useState<boolean>(false);
  const [exportElapsed, setExportElapsed] = useState<number>(0);
  const [videoNumber, setVideoNumber] = useState<number>(1);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [showVaultModal, setShowVaultModal] = useState<boolean>(false);
  const [exportedClips, setExportedClips] = useState<ExportedClip[]>([]);
  const [isCommentaryOn, setIsCommentaryOn] = useState<boolean>(commentaryEngine.getIsEnabled());
  const [commentaryLang, setCommentaryLang] = useState<'vi' | 'en'>(commentaryEngine.getLanguage());
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [branding, setBranding] = useState<GameBrandingSettings>(gameSettingsStore.getSettings());
  const [gtaRefreshNonce, setGtaRefreshNonce] = useState<number>(0);
  const [unlockedDirectEngines, setUnlockedDirectEngines] = useState<number>(1);
  const [activeGtaStreamsCount, setActiveGtaStreamsCount] = useState<number>(0);
  const [externalGtaStream, setExternalGtaStream] = useState<MediaStream | null>(null);
  const [screenRecActive, setScreenRecActive] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [gtaAiTelemetry, setGtaAiTelemetry] = useState<Record<number, GtaAiTileTelemetry>>({});
  const gtaAiTelemetryRef = useRef<Record<number, GtaAiTileTelemetry>>({});

  // Per-stream seeds & telemetries
  const streamSeeds = useMemo(
    () => Array.from({ length: 10 }, (_, i) => 610240 + i * 7919),
    []
  );
  const [racingTelemetries, setRacingTelemetries] = useState<Record<number, PlayerCarTelemetry>>({});
  const racingTelemetriesRef = useRef<Record<number, PlayerCarTelemetry>>({});
  const telemetryDirtyRef = useRef<boolean>(false);

  // DOM & Engine Refs
  const racingCanvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const racingGamesRef = useRef<Record<number, PlayableRacingGame>>({});
  const racingGamesListRef = useRef<PlayableRacingGame[]>([]);
  const gtaIframeRefs = useRef<Record<number, HTMLIFrameElement | null>>({});
  const gtaMirrorCanvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const gtaMirrorCtxRefs = useRef<Record<number, CanvasRenderingContext2D | null>>({});
  const mirrorCanvasSizesRef = useRef<Record<number, { w: number; h: number }>>({});
  const gtaVideoSourcesRef = useRef<Record<number, HTMLVideoElement>>({});
  const gtaRingBufferRef = useRef<Record<number, RingBufferedFrame[]>>({});
  const exportTabStreamRef = useRef<MediaStream | null>(null);
  const exportTabRecorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    return gameSettingsStore.subscribe(setBranding);
  }, []);

  // Batch flush telemetry to React HUD at ~5.5 Hz instead of 200+ re-renders/sec
  useEffect(() => {
    const flushTimer = window.setInterval(() => {
      if (!telemetryDirtyRef.current) return;
      telemetryDirtyRef.current = false;
      setRacingTelemetries({ ...racingTelemetriesRef.current });
      setGtaAiTelemetry({ ...gtaAiTelemetryRef.current });
    }, 180);
    return () => window.clearInterval(flushTimer);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 4500);
  }, []);

  const triggerFileDownload = useCallback((blob: Blob, fileName: string) => {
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
  }, []);

  const toggleExternalGtaCapture = useCallback(async () => {
    if (externalGtaStream) {
      externalGtaStream.getTracks().forEach((t) => t.stop());
      setExternalGtaStream(null);
      delete gtaVideoSourcesRef.current[0];
      return;
    }
    try {
      const cap = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 60 },
        audio: false,
      });
      const vTrack = cap.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => {
          setExternalGtaStream(null);
          delete gtaVideoSourcesRef.current[0];
        };
      }
      const videoEl = gtaVideoSourcesRef.current[0] || document.createElement('video');
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.autoplay = true;
      videoEl.srcObject = cap;
      videoEl.play().catch(() => {});
      gtaVideoSourcesRef.current[0] = videoEl;
      setExternalGtaStream(cap);
      setActiveGtaStreamsCount(1);
      showToast('Đã kết nối nguồn GTA V trực tiếp sang tất cả các khung!');
    } catch {
      showToast('Đã hủy chọn cửa sổ/tab GTA V.');
    }
  }, [externalGtaStream, showToast]);

  useEffect(() => {
    return () => {
      externalGtaStream?.getTracks().forEach((t) => t.stop());
    };
  }, [externalGtaStream]);

  // Decide type & role of each stream tile (0 .. streamCount - 1)
  const canBootGtaIframe = crossOriginIsolated && gtaReady && !externalGtaStream;
  const streamConfigs = useMemo(() => {
    const configs: Array<{
      index: number;
      kind: 'gta_iframe' | 'gta_mirror' | 'racing3d';
      sourceEngineIndex: number;
      scenario: UniqueStreamScenario;
    }> = [];

    const maxDirectEngines = externalGtaStream
      ? 0
      : gtaMultiMode === 'direct_engines'
      ? streamCount
      : Math.min(gtaEnginePoolCount, streamCount);
    let gtaEngineCounter = 0;

    for (let i = 0; i < streamCount; i++) {
      const scenario = UNIQUE_STREAM_SCENARIOS[i % UNIQUE_STREAM_SCENARIOS.length];
      const wantsRacing =
        gameChoice === 'racing3d' || (gameChoice === 'mixed' && i % 2 === 1);

      if (wantsRacing) {
        configs.push({ index: i, kind: 'racing3d', sourceEngineIndex: i, scenario });
      } else {
        if (gtaEngineCounter < maxDirectEngines) {
          configs.push({
            index: i,
            kind: 'gta_iframe',
            sourceEngineIndex: gtaEngineCounter,
            scenario,
          });
          gtaEngineCounter++;
        } else {
          configs.push({
            index: i,
            kind: 'gta_mirror',
            sourceEngineIndex: externalGtaStream ? 0 : i % Math.max(1, maxDirectEngines),
            scenario,
          });
        }
      }
    }
    return configs;
  }, [streamCount, gameChoice, gtaMultiMode, gtaEnginePoolCount, externalGtaStream]);

  const maxDirectGtaEngines = useMemo(() => {
    if (externalGtaStream || gameChoice === 'racing3d') return 0;
    const gtaTileCount = streamConfigs.filter((c) => c.kind !== 'racing3d').length;
    return gtaMultiMode === 'direct_engines'
      ? gtaTileCount
      : Math.min(gtaEnginePoolCount, gtaTileCount);
  }, [externalGtaStream, gameChoice, streamConfigs, gtaMultiMode, gtaEnginePoolCount]);

  // Sequential staggered boot for 2+ GTA V WASM rooms to eliminate BroadcastChannel & 108-worker contention
  useEffect(() => {
    if (!canBootGtaIframe || maxDirectGtaEngines <= 1) {
      setUnlockedDirectEngines(1);
      return;
    }
    setUnlockedDirectEngines(1);
    const fallbackTimer = window.setInterval(() => {
      setUnlockedDirectEngines((prev) => (prev < maxDirectGtaEngines ? prev + 1 : prev));
    }, 11000);
    return () => window.clearInterval(fallbackTimer);
  }, [canBootGtaIframe, maxDirectGtaEngines, gtaRefreshNonce]);

  // Build GTA V iframe URL with Uncapped FPS (fps=0 -> -frameLimit=0), Mod-ready Sandbox & unique AI combat profile
  const buildGtaIframeUrl = useCallback(
    (engineIndex: number) => {
      const scenario = UNIQUE_STREAM_SCENARIOS[engineIndex % UNIQUE_STREAM_SCENARIOS.length];
      const params = new URLSearchParams();
      const effectiveMode =
        launchMode === 'story'
          ? 'story'
          : launchMode === 'env_test'
          ? 'env_test'
          : scenario.gtaMode;

      params.set('mode', effectiveMode === 'story' ? 'story' : 'sandbox');
      if (effectiveMode === 'env_test') {
        params.set('map', 'env_test');
      }
      params.set('cfg', '1_3-american');
      params.set('low', '1');
      // Uniform crisp 720p base sharpness across all live GTA streams
      params.set('res', '1280x720');
      params.set('scale', '0.85');
      // fps=0 -> uncapped (-frameLimit=0) for >=250 FPS mode
      params.set('fps', fpsMode === '60' ? '60' : '0');
      // Use 2 cores per engine whenever running 2+ independent GTA rooms to guarantee Room #2 boots cleanly
      params.set('cores', maxDirectGtaEngines >= 2 || streamCount >= 3 ? '2' : '4');
      if (engineIndex > 0) params.set('nocache', '1');
      params.set('embed', '1');
      params.set('studio', '0');
      params.set('autopilot', gtaAutopilotRef.current ? '1' : '0');
      params.set('zeta', gtaAutopilotRef.current ? '1' : '0');
      params.set('scenario', scenario.scenarioId);
      params.set('stream', String(engineIndex + 1));
      if (gtaRefreshNonce > 0) params.set('_r', String(gtaRefreshNonce));
      return `/game.html?${params.toString()}`;
    },
    [launchMode, streamCount, maxDirectGtaEngines, fpsMode, gtaRefreshNonce]
  );

  // Sync autopilot toggle to live GTA iframes & storage
  useEffect(() => {
    try {
      localStorage.setItem('gta_zeta_autopilot', gtaAutopilot ? '1' : '0');
      sessionStorage.setItem('gta_zeta_autopilot', gtaAutopilot ? '1' : '0');
    } catch {
      // ignore
    }
    Object.values(gtaIframeRefs.current).forEach((iframe) => {
      try {
        iframe?.contentWindow?.postMessage(
          { type: 'SET_AUTOPILOT', enabled: gtaAutopilot },
          window.location.origin
        );
      } catch {
        // ignore
      }
    });
  }, [gtaAutopilot]);

  const applyZetaToAllStreams = useCallback(() => {
    setGtaAutopilot(true);
    try {
      localStorage.setItem('gta_zeta_autopilot', '1');
      sessionStorage.setItem('gta_zeta_autopilot', '1');
    } catch {
      // ignore
    }
    Object.entries(gtaIframeRefs.current).forEach(([key, iframe]) => {
      const idx = Number(key);
      const scenario = UNIQUE_STREAM_SCENARIOS[idx % UNIQUE_STREAM_SCENARIOS.length];
      try {
        iframe?.contentWindow?.postMessage(
          { type: 'APPLY_ZETA', scenario: scenario.scenarioId },
          window.location.origin
        );
      } catch {
        // ignore
      }
    });
    showToast('Đã áp dụng MOSS-ZETA AI (30Hz + Vision) cho tất cả luồng GTA V!');
  }, [showToast]);

  // Attach captured MediaStreams from GTA V iframes + listen for Closed-Loop AI 3.0 telemetry
  useEffect(() => {
    let staggerAdvanceTimer: number | null = null;
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'GTA_STREAM_READY') {
        attachStreams();
        const readyIdx = Math.max(1, Number(ev.data.streamId || 1));
        if (readyIdx < maxDirectGtaEngines) {
          if (staggerAdvanceTimer) window.clearTimeout(staggerAdvanceTimer);
          staggerAdvanceTimer = window.setTimeout(() => {
            setUnlockedDirectEngines((prev) => Math.max(prev, readyIdx + 1));
          }, 2200);
        }
      } else if (ev.data?.type === 'GTA_AI_TELEMETRY') {
        const sid = Math.max(0, Number(ev.data.streamId || 1) - 1);
        gtaAiTelemetryRef.current[sid] = {
          version: String(ev.data.version || 'ZETA'),
          scenario: String(ev.data.scenario || ''),
          mode: String(ev.data.mode || 'LANE_CRUISE'),
          tactic: ev.data.tactic ? String(ev.data.tactic) : undefined,
          instruction: ev.data.instruction ? String(ev.data.instruction) : undefined,
          think: ev.data.think ? String(ev.data.think) : undefined,
          brainStatus: ev.data.brainStatus ? String(ev.data.brainStatus) : undefined,
          visionSource: ev.data.visionSource ? String(ev.data.visionSource) : undefined,
          compactPkg: ev.data.compactPkg ? String(ev.data.compactPkg) : undefined,
          weapon: ev.data.weapon ? String(ev.data.weapon) : undefined,
          shots: ev.data.shots !== undefined ? Number(ev.data.shots) : undefined,
          laneOffset: ev.data.laneOffset !== undefined ? Number(ev.data.laneOffset) : undefined,
          curvature: ev.data.curvature !== undefined ? Number(ev.data.curvature) : undefined,
          motion: Number(ev.data.motion || 0),
          playerState: ev.data.playerState ? String(ev.data.playerState) : undefined,
          vehicleState: ev.data.vehicleState ? String(ev.data.vehicleState) : undefined,
          confidence: ev.data.confidence !== undefined ? Number(ev.data.confidence) : undefined,
          wanted: ev.data.wanted !== undefined ? Number(ev.data.wanted) : undefined,
          checkpoint: ev.data.checkpoint ? String(ev.data.checkpoint) : undefined,
          controllerStatus: ev.data.controllerStatus ? String(ev.data.controllerStatus) : undefined,
        };
        telemetryDirtyRef.current = true;
      }
    };

    const attachStreams = () => {
      if (externalGtaStream) {
        setActiveGtaStreamsCount(externalGtaStream.active ? 1 : 0);
        return;
      }
      let activeCount = 0;
      Object.entries(gtaIframeRefs.current).forEach(([key, iframe]) => {
        const engineIdx = Number(key);
        if (!iframe) return;
        try {
          const win = iframe.contentWindow as (Window & { __GTA_STREAM__?: MediaStream }) | null;
          let cap = win?.__GTA_STREAM__;
          if (!cap) {
            const c = iframe.contentDocument?.querySelector('canvas');
            if (c && c.width >= 160 && typeof c.captureStream === 'function') {
              cap = c.captureStream();
            }
          }
          if (cap && cap.active) {
            activeCount++;
            let videoEl = gtaVideoSourcesRef.current[engineIdx];
            if (!videoEl) {
              videoEl = document.createElement('video');
              videoEl.muted = true;
              videoEl.playsInline = true;
              videoEl.autoplay = true;
              gtaVideoSourcesRef.current[engineIdx] = videoEl;
            }
            if (videoEl.srcObject !== cap) {
              videoEl.srcObject = cap;
              videoEl.play().catch(() => {});
            }
          }
        } catch {
          // cross-frame not ready yet
        }
      });
      setActiveGtaStreamsCount(activeCount);
    };

    window.addEventListener('message', onMsg);
    const interval = window.setInterval(attachStreams, 700);
    return () => {
      if (staggerAdvanceTimer) window.clearTimeout(staggerAdvanceTimer);
      window.removeEventListener('message', onMsg);
      window.clearInterval(interval);
    };
  }, [streamConfigs, maxDirectGtaEngines, gtaRefreshNonce, externalGtaStream]);

  // Rolling Scene Vault: crisp 854x480 staggered frames every 220ms so all 10 GTA V tiles stay sharp & distinct
  useEffect(() => {
    if (isPaused || gameChoice === 'racing3d') return;
    const SNAP_W = 854;
    const SNAP_H = 480;
    const MAX_FRAMES = 160; // ~35.2 seconds per engine

    const timer = window.setInterval(() => {
      const now = performance.now();
      Object.entries(gtaVideoSourcesRef.current).forEach(([key, videoEl]) => {
        const engineIdx = Number(key);
        if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0) return;

        let buf = gtaRingBufferRef.current[engineIdx];
        if (!buf) {
          buf = [];
          gtaRingBufferRef.current[engineIdx] = buf;
        }

        let snapCanvas: HTMLCanvasElement;
        if (buf.length >= MAX_FRAMES) {
          const recycled = buf.shift()!;
          snapCanvas = recycled.canvas;
        } else {
          snapCanvas = document.createElement('canvas');
          snapCanvas.width = SNAP_W;
          snapCanvas.height = SNAP_H;
        }

        const sctx = snapCanvas.getContext('2d', { alpha: false });
        if (sctx) {
          sctx.imageSmoothingEnabled = true;
          sctx.imageSmoothingQuality = 'high';
          sctx.drawImage(videoEl, 0, 0, SNAP_W, SNAP_H);
          buf.push({ ts: now, canvas: snapCanvas });
        }
      });
    }, 220);

    return () => window.clearInterval(timer);
  }, [isPaused, gameChoice]);

  // Helper to fetch time-shifted source for a GTA V tile so each tile shows unique content
  const getUniqueGtaSourceForTile = useCallback(
    (engineIdx: number, delayMs: number, now: number): { el: CanvasImageSource; w: number; h: number } | null => {
      const liveVideo = gtaVideoSourcesRef.current[engineIdx];
      const buf = gtaRingBufferRef.current[engineIdx];
      if (delayMs > 0 && buf && buf.length > 4) {
        const targetTs = now - delayMs;
        let chosen = buf[0];
        for (let i = buf.length - 1; i >= 0; i--) {
          if (buf[i].ts <= targetTs) {
            chosen = buf[i];
            break;
          }
        }
        return { el: chosen.canvas, w: chosen.canvas.width, h: chosen.canvas.height };
      }
      if (liveVideo && liveVideo.readyState >= 2 && liveVideo.videoWidth > 0) {
        return { el: liveVideo, w: liveVideo.videoWidth, h: liveVideo.videoHeight };
      }
      return null;
    },
    []
  );

  // Cache DPR-scaled dimensions for mirror canvases via ResizeObserver (zero per-frame DOM reflow)
  useEffect(() => {
    gtaMirrorCtxRefs.current = {};
    mirrorCanvasSizesRef.current = {};

    const syncSize = (idx: number, container: Element) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 30 || rect.height <= 30) return;
      const baseDpr = Math.min(2, Math.max(1.35, window.devicePixelRatio || 1));
      const minSharpScale = rect.width < 360 ? Math.max(baseDpr, 540 / rect.width) : baseDpr;
      const effectiveDpr = Math.min(2.25, minSharpScale);
      mirrorCanvasSizesRef.current[idx] = {
        w: Math.round(rect.width * effectiveDpr),
        h: Math.round(rect.height * effectiveDpr),
      };
    };

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            for (const entry of entries) {
              const idxStr = (entry.target as HTMLElement).dataset.mirrorIdx;
              if (idxStr !== undefined) {
                syncSize(Number(idxStr), entry.target);
              }
            }
          })
        : null;

    streamConfigs.forEach((cfg) => {
      if (cfg.kind !== 'gta_mirror') return;
      const canvas = gtaMirrorCanvasRefs.current[cfg.index];
      const parent = canvas?.parentElement;
      if (!parent) return;
      parent.dataset.mirrorIdx = String(cfg.index);
      syncSize(cfg.index, parent);
      observer?.observe(parent);
    });

    return () => observer?.disconnect();
  }, [streamConfigs, aspectRatio]);

  // Mount / Sync PlayableRacingGame instances for all 'racing3d' stream tiles (10 unique tracks, cameras, weathers & AI seeds)
  useEffect(() => {
    const activeRacingIndices = new Set(
      streamConfigs.filter((c) => c.kind === 'racing3d').map((c) => c.index)
    );

    Object.entries(racingGamesRef.current).forEach(([key, game]) => {
      const idx = Number(key);
      if (!activeRacingIndices.has(idx)) {
        game.destroy();
        delete racingGamesRef.current[idx];
      }
    });

    const weathers: WeatherType[] = ['SUNSET', 'SUNNY', 'NIGHT', 'RAIN'];
    activeRacingIndices.forEach((idx) => {
      if (racingGamesRef.current[idx]) return;
      const canvas = racingCanvasRefs.current[idx];
      if (!canvas) return;
      const scenario = UNIQUE_STREAM_SCENARIOS[idx % UNIQUE_STREAM_SCENARIOS.length];
      const layoutPreset = ROAD_LAYOUT_PRESETS[(idx * 11 + 3) % ROAD_LAYOUT_PRESETS.length];
      const game = new PlayableRacingGame(canvas, {
        isMiniStream: streamCount > 1,
        initialLayout: layoutPreset.id,
        initialWeather: weathers[idx % weathers.length],
        initialCameraMode: scenario.camera,
        autoDriveSeed: idx + 1,
        manualStep: true, // Unified high-FPS scheduler drives all streams with zero timer contention
      });
      game.autoDrive = true;
      game.loopForever = true;
      game.speedMultiplier = 1.65 + (idx % 5) * 0.32;
      game.onTelemetryUpdate = (t) => {
        racingTelemetriesRef.current[idx] = t;
        telemetryDirtyRef.current = true;
      };
      racingGamesRef.current[idx] = game;
    });

    racingGamesListRef.current = Object.values(racingGamesRef.current);

    const resizeTimer = window.setTimeout(() => {
      racingGamesListRef.current.forEach((g) => g.handleResize());
    }, 80);
    return () => window.clearTimeout(resizeTimer);
  }, [streamConfigs, streamCount]);

  // Cleanup all racing instances on unmount
  useEffect(() => {
    return () => {
      racingGamesListRef.current.forEach((g) => g.destroy());
      racingGamesRef.current = {};
      racingGamesListRef.current = [];
    };
  }, []);

  const mirrorConfigs = useMemo(
    () => streamConfigs.filter((c) => c.kind === 'gta_mirror'),
    [streamConfigs]
  );

  // UNIFIED HIGH-FPS SCHEDULER (>=250 FPS / Uncapped MessageChannel loop + Zero-Reflow Mirror renderer)
  useEffect(() => {
    if (isPaused) return;
    let active = true;
    let rafId = 0;
    let timeoutId = 0;
    let channel: MessageChannel | null = null;
    let lastTick = performance.now();
    let fpsFrames = 0;
    let fpsT0 = performance.now();
    let emaFps = fpsMode === '60' ? 60 : fpsMode === '120' ? 120 : 250;

    const targetCap = fpsMode === 'uncapped' ? 0 : fpsMode === '250' ? 250 : fpsMode === '120' ? 120 : 60;
    const minInterval = targetCap > 0 ? 1000 / targetCap : 0;

    const tick = (now: number) => {
      if (!active) return;

      if (minInterval > 0) {
        const remaining = lastTick + minInterval - now;
        if (remaining > 0.18) {
          scheduleNext(0, remaining);
          return;
        }
      }
      lastTick = now;

      const workStart = performance.now();

      // 1. Step all active 3D Racing engines (pre-cached array -> zero per-frame GC)
      const games = racingGamesListRef.current;
      for (let i = 0; i < games.length; i++) {
        games[i].stepFrame(now);
      }

      // 2. Render all mirrored / time-shifted GTA V tiles with crisp DPR backing + zero layout reflow
      for (let i = 0; i < mirrorConfigs.length; i++) {
        const cfg = mirrorConfigs[i];
        const canvas = gtaMirrorCanvasRefs.current[cfg.index];
        if (!canvas) continue;

        const targetSize = mirrorCanvasSizesRef.current[cfg.index];
        if (targetSize && (canvas.width !== targetSize.w || canvas.height !== targetSize.h)) {
          canvas.width = targetSize.w;
          canvas.height = targetSize.h;
          // Invalidate context state after resize
          gtaMirrorCtxRefs.current[cfg.index] = null;
        }

        let ctx = gtaMirrorCtxRefs.current[cfg.index];
        if (!ctx) {
          ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            gtaMirrorCtxRefs.current[cfg.index] = ctx;
          }
        }
        if (!ctx) continue;

        const src = getUniqueGtaSourceForTile(cfg.sourceEngineIndex, cfg.scenario.delayMs, now);
        if (src) {
          // GPU handles cfg.scenario.filter via CSS style={{ filter }} — zero CPU stall
          const dynamicPan = cfg.scenario.panX + Math.sin(now * 0.00045 + cfg.index) * 0.06;
          drawCoverWithPan(
            ctx,
            src.el,
            src.w,
            src.h,
            canvas.width,
            canvas.height,
            cfg.scenario.zoom,
            dynamicPan
          );
        } else {
          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#38bdf8';
          ctx.font = 'bold 16px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`GTA V #${cfg.index + 1} · ${cfg.scenario.label}`, canvas.width / 2, canvas.height / 2 - 14);
          ctx.fillStyle = '#94a3b8';
          ctx.font = '14px sans-serif';
          ctx.fillText(
            crossOriginIsolated
              ? 'Đang nạp bộ đệm cảnh 480p siêu nét...'
              : 'Mở Tab trình duyệt mới để chạy GTA V',
            canvas.width / 2,
            canvas.height / 2 + 14
          );
        }
      }

      fpsFrames++;
      const elapsed = now - fpsT0;
      if (elapsed >= 450) {
        const instant = (fpsFrames * 1000) / elapsed;
        emaFps = emaFps * 0.65 + instant * 0.35;
        setFactoryFps(Math.round(emaFps));
        fpsFrames = 0;
        fpsT0 = now;
      }

      const workMs = performance.now() - workStart;
      scheduleNext(workMs, minInterval);
    };

    const scheduleNext = (workMs: number, waitMs: number) => {
      if (!active) return;
      if (document.hidden || fpsMode === '60') {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      if (waitMs > 9) {
        timeoutId = window.setTimeout(() => tick(performance.now()), Math.floor(waitMs - 4));
        return;
      }
      if (workMs >= 14) {
        timeoutId = window.setTimeout(() => tick(performance.now()), 0);
        return;
      }
      if (!channel) {
        channel = new MessageChannel();
        channel.port1.onmessage = () => tick(performance.now());
      }
      channel.port2.postMessage(null);
    };

    scheduleNext(0, 0);

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      if (channel) {
        channel.port1.onmessage = null;
        channel = null;
      }
    };
  }, [mirrorConfigs, isPaused, fpsMode, crossOriginIsolated, getUniqueGtaSourceForTile]);

  // =========================================================================
  // PER-STREAM BATCH VIDEO EXPORT (Xuất đồng thời tất cả N luồng thành N file)
  // =========================================================================
  useEffect(() => {
    if (!isExportingAll || isPaused) return;

    const exportW = aspectRatio === '9:16' ? 720 : 1280;
    const exportH = aspectRatio === '9:16' ? 1280 : 720;

    const mimeCandidates =
      videoFormat === 'mp4'
        ? ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
        : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mime =
      mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ||
      'video/webm';
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';

    const offscreenCanvases: Record<number, HTMLCanvasElement> = {};
    const recorders: Record<number, MediaRecorder> = {};
    const chunksMap: Record<number, BlobPart[]> = {};
    const clipStartMap: Record<number, number> = {};
    let currentElapsed = 0;
    let currentVideoNum = videoNumber;
    let cycleActive = true;

    const startCycle = () => {
      if (!cycleActive) return;
      currentElapsed = 0;
      setExportElapsed(0);

      streamConfigs.forEach((cfg) => {
        const c = offscreenCanvases[cfg.index] || document.createElement('canvas');
        c.width = exportW;
        c.height = exportH;
        offscreenCanvases[cfg.index] = c;

        const stream = c.captureStream(60);
        const chunks: BlobPart[] = [];
        chunksMap[cfg.index] = chunks;
        clipStartMap[cfg.index] = performance.now();

        const mr = new MediaRecorder(stream, {
          mimeType: mime,
          videoBitsPerSecond: streamCount >= 6 ? 2_500_000 : 4_500_000,
        });
        recorders[cfg.index] = mr;

        mr.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        mr.onstop = async () => {
          if (chunks.length === 0) return;
          const durMs = Math.max(1000, Math.round(performance.now() - (clipStartMap[cfg.index] || performance.now())));
          let blob = new Blob(chunks, { type: mime });
          if (mime.includes('webm')) {
            try {
              blob = await fixWebmDuration(blob, durMs, { logger: false });
            } catch {
              // keep original
            }
          }
          const gameTag = cfg.kind === 'racing3d' ? 'DuaXe3D' : 'GTAV';
          const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
          const fileName = `${gameTag}_Luong${cfg.index + 1}_Vid${currentVideoNum}_${stamp}.${ext}`;
          const clip: ExportedClip = {
            id: `${cfg.index}_${Date.now()}_${Math.random()}`,
            streamIndex: cfg.index + 1,
            fileName,
            blob,
            createdAt: new Date().toLocaleTimeString(),
            sizeBytes: blob.size,
          };
          setExportedClips((prev) => [clip, ...prev].slice(0, 60));
          if (autoDownload) {
            triggerFileDownload(blob, fileName);
          }
        };

        mr.start(500);
      });
    };

    startCycle();

    // Composite frame loop (60 FPS smooth export across all 10 unique tiles)
    let rafId = 0;
    let lastComp = 0;
    const drawAllExports = (now: number) => {
      rafId = window.requestAnimationFrame(drawAllExports);
      if (now - lastComp < 16) return;
      lastComp = now;

      streamConfigs.forEach((cfg) => {
        const expCanvas = offscreenCanvases[cfg.index];
        if (!expCanvas) return;
        const ctx = expCanvas.getContext('2d');
        if (!ctx) return;

        if (cfg.kind === 'racing3d') {
          const srcCanvas = racingCanvasRefs.current[cfg.index];
          if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
            drawCoverWithPan(ctx, srcCanvas, srcCanvas.width, srcCanvas.height, exportW, exportH, 1.0, 0);
          }
          const tel = racingTelemetriesRef.current[cfg.index];
          drawTileBroadcastOverlays(
            ctx,
            exportW,
            exportH,
            cfg.index,
            streamSeeds[cfg.index],
            branding,
            currentElapsed,
            chunkSeconds,
            tel ? `${tel.speedKmh} KM/H · ${cfg.scenario.camera}` : 'ĐUA XE 3D'
          );
        } else {
          const src = getUniqueGtaSourceForTile(cfg.sourceEngineIndex, cfg.scenario.delayMs, now);
          if (src) {
            drawCoverWithPan(
              ctx,
              src.el,
              src.w,
              src.h,
              exportW,
              exportH,
              cfg.scenario.zoom,
              cfg.scenario.panX
            );
          } else {
            ctx.fillStyle = '#090d16';
            ctx.fillRect(0, 0, exportW, exportH);
          }
          drawTileBroadcastOverlays(
            ctx,
            exportW,
            exportH,
            cfg.index,
            streamSeeds[cfg.index],
            branding,
            currentElapsed,
            chunkSeconds,
            cfg.scenario.label
          );
        }
      });
    };
    rafId = window.requestAnimationFrame(drawAllExports);

    const secTimer = window.setInterval(() => {
      currentElapsed += 1;
      setExportElapsed(currentElapsed);
      if (currentElapsed >= chunkSeconds) {
        Object.values(recorders).forEach((mr) => {
          if (mr.state === 'recording') mr.stop();
        });
        currentVideoNum += 1;
        setVideoNumber(currentVideoNum);
        showToast(`Đã cắt & lưu xong ${streamCount} video chu kỳ ${chunkSeconds}s!`);
        window.setTimeout(() => {
          if (cycleActive) startCycle();
        }, 250);
      }
    }, 1000);

    return () => {
      cycleActive = false;
      window.cancelAnimationFrame(rafId);
      window.clearInterval(secTimer);
      Object.values(recorders).forEach((mr) => {
        if (mr.state !== 'inactive') {
          try {
            mr.stop();
          } catch {
            // ignore
          }
        }
      });
    };
  }, [
    isExportingAll,
    isPaused,
    streamConfigs,
    aspectRatio,
    videoFormat,
    chunkSeconds,
    autoDownload,
    branding,
    streamSeeds,
    streamCount,
    triggerFileDownload,
    showToast,
  ]);

  // Whole-grid Screen Recording button (captures entire Multi-Stream grid in 1 click)
  const toggleGridScreenRecord = async () => {
    if (screenRecActive) {
      if (exportTabRecorderRef.current && exportTabRecorderRef.current.state !== 'inactive') {
        exportTabRecorderRef.current.stop();
      }
      exportTabStreamRef.current?.getTracks().forEach((t) => t.stop());
      exportTabStreamRef.current = null;
      setScreenRecActive(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 60 },
        audio: true,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      } as DisplayMediaStreamOptions);
      exportTabStreamRef.current = stream;

      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(
        (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
      ) || 'video/webm';
      const chunks: BlobPart[] = [];
      const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 });
      exportTabRecorderRef.current = mr;

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = () => {
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: mime });
          const ext = mime.includes('mp4') ? 'mp4' : 'webm';
          const fileName = `MultiStream_${streamCount}Khung_${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.${ext}`;
          triggerFileDownload(blob, fileName);
          showToast(`Đã tải video toàn màn hình ${streamCount} khung: ${fileName}`);
        }
        setScreenRecActive(false);
      };
      stream.getVideoTracks()[0].onended = () => {
        if (mr.state !== 'inactive') mr.stop();
      };
      mr.start(500);
      setScreenRecActive(true);
    } catch {
      showToast('Đã hủy chọn màn hình quay toàn lưới.');
    }
  };

  // Grid CSS columns based on streamCount
  const gridColsClass = useMemo(() => {
    if (streamCount === 1) return 'grid-cols-1 max-w-2xl mx-auto';
    if (streamCount === 2) return 'grid-cols-1 md:grid-cols-2';
    if (streamCount === 3) return 'grid-cols-1 md:grid-cols-3';
    if (streamCount === 4) return 'grid-cols-2 lg:grid-cols-4';
    if (streamCount === 6) return 'grid-cols-2 md:grid-cols-3';
    if (streamCount === 8) return 'grid-cols-2 md:grid-cols-4';
    return 'grid-cols-2 md:grid-cols-5'; // 10 streams -> 5x2 grid!
  }, [streamCount]);

  const remainingSec = Math.max(0, chunkSeconds - exportElapsed);

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden bg-[#060911] text-zinc-100 select-none font-sans">
      {/* TOP BAR (Matching GAMEVIPDINHCAO8888 Factory Header) */}
      <header className="shrink-0 border-b border-zinc-800/90 bg-[#0b101b] px-3 py-2 flex flex-wrap items-center justify-between gap-2 z-30">
        {/* Brand + Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-2 border-r border-zinc-800">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center text-zinc-950 font-black text-xs shadow">
              10X
            </div>
            <div className="leading-tight">
              <div className="text-xs font-black tracking-wide text-white uppercase">
                NHÀ MÁY ĐA LUỒNG GAME &amp; VIDEO
              </div>
              <div className="text-[10px] text-cyan-300 font-mono">
                {gameChoice === 'gta5'
                  ? `GTA V Tự Chơi (${streamCount} Khung)`
                  : gameChoice === 'racing3d'
                  ? `Đua Xe 3D (${streamCount} Luồng)`
                  : `Kết Hợp GTA V + Đua Xe (${streamCount} Luồng)`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToLauncher}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-semibold text-zinc-200 whitespace-nowrap"
          >
            &larr; Launcher GTA V
          </button>

          <button
            type="button"
            onClick={onOpenDualStudio}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-semibold text-zinc-200 whitespace-nowrap"
          >
            Chế độ Đôi (1+1)
          </button>

          <button
            type="button"
            onClick={onOpenRacingSolo}
            className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-[11px] font-semibold text-amber-200 whitespace-nowrap"
          >
            Chế độ Lái Xe 3D
          </button>
        </div>

        {/* Center/Right Broadcast & Batch Export Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2 py-1 text-[11px] font-mono">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-black text-emerald-300">{factoryFps} FPS</span>
            <select
              value={fpsMode}
              onChange={(e) => setFpsMode(e.target.value as FactoryFpsMode)}
              className="bg-transparent text-[10px] font-bold text-cyan-300 outline-none cursor-pointer ml-1"
            >
              <option value="uncapped" className="bg-zinc-900">MAX (≥250 FPS)</option>
              <option value="250" className="bg-zinc-900">250 FPS</option>
              <option value="120" className="bg-zinc-900">120 FPS</option>
              <option value="60" className="bg-zinc-900">60 FPS</option>
            </select>
          </div>

          {gameChoice !== 'racing3d' && (
            <button
              type="button"
              onClick={applyZetaToAllStreams}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-emerald-400/70 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5 text-emerald-300" />
              <span>⚡ Áp Dụng ZETA</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsPaused((p) => !p)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
              isPaused
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-amber-500/20 border-amber-400/60 text-amber-200'
            }`}
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{isPaused ? 'TIẾP TỤC' : 'TẠM DỪNG'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExportingAll((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black whitespace-nowrap shadow ${
              isExportingAll
                ? 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-400 animate-pulse'
                : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white'
            }`}
          >
            {isExportingAll ? <Square className="w-3.5 h-3.5 fill-current" /> : <Film className="w-3.5 h-3.5" />}
            <span>
              {isExportingAll
                ? `DỪNG XUẤT (${remainingSec}s)`
                : `XUẤT ${streamCount} VIDEO (${aspectRatio})`}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleGridScreenRecord}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
              screenRecActive
                ? 'bg-rose-700 border-rose-400 text-white'
                : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800'
            }`}
          >
            <Video className="w-3.5 h-3.5 text-rose-400" />
            <span>{screenRecActive ? 'Dừng Quay Lưới' : 'Quay Toàn Màn Hình'}</span>
          </button>

          <select
            value={chunkSeconds}
            onChange={(e) => setChunkSeconds(Number(e.target.value))}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-zinc-200 outline-none cursor-pointer"
          >
            <option value={30}>30s (Shorts)</option>
            <option value={60}>60s (1 Phút)</option>
            <option value={120}>120s (2 Phút)</option>
          </select>

          <button
            type="button"
            onClick={() => setShowVaultModal(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-[11px] font-semibold text-zinc-200 whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span>Kho Video ({exportedClips.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-cyan-600/35 to-fuchsia-600/35 border border-cyan-400/60 text-[11px] font-bold text-cyan-100 whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-cyan-300" />
            <span>Cài Đặt Game</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !isMuted;
              setIsMuted(next);
              audioEngine.setMuted(next);
              if (!next) audioEngine.init();
            }}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white"
            title="Âm thanh xe đua"
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
          </button>

          <button
            type="button"
            onClick={() => setIsCommentaryOn(commentaryEngine.toggle())}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
              isCommentaryOn
                ? 'bg-rose-950/60 border-rose-500/50 text-rose-300'
                : 'bg-zinc-900 border-zinc-700 text-zinc-400'
            }`}
          >
            {isCommentaryOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span>BLV</span>
          </button>

          <button
            type="button"
            onClick={() => setCommentaryLang(commentaryEngine.toggleLanguage())}
            className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-mono font-bold text-cyan-300"
          >
            {commentaryLang.toUpperCase()}
          </button>
        </div>
      </header>

      {/* BODY: LEFT CONFIG SIDEBAR + RIGHT N-STREAM GRID */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT SIDEBAR: BẢNG ĐIỀU KHIỂN CẤU HÌNH */}
        <aside className="w-72 shrink-0 border-r border-zinc-800/90 bg-[#0b101b] p-3 overflow-y-auto space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
            <span className="text-xs font-black tracking-wider text-zinc-200 uppercase">
              Bảng Điều Khiển Cấu Hình
            </span>
            <span className="rounded bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              {isExportingAll ? 'ĐANG QUAY' : 'SẴN SÀNG'}
            </span>
          </div>

          {/* 1. LỰA CHỌN GAME HIỂN THỊ TRONG CÁC KHUNG */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-zinc-300 uppercase tracking-wide flex items-center gap-1.5">
              <Gamepad2 className="w-3.5 h-3.5 text-cyan-400" />
              <span>Chọn Game Hiển Thị</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {[
                {
                  id: 'gta5',
                  title: 'GTA V Web (Tự Chơi AI)',
                  desc: `${streamCount} khung GTA V chạy đồng thời`,
                },
                {
                  id: 'racing3d',
                  title: 'Đua Xe 3D (GameVIP)',
                  desc: `${streamCount} luồng đua xe độc lập`,
                },
                {
                  id: 'mixed',
                  title: 'Kết Hợp (GTA V + Đua Xe 3D)',
                  desc: 'Chạy xen kẽ cả 2 game trong lưới',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGameChoice(opt.id as FactoryGameChoice)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    gameChoice === opt.id
                      ? 'border-cyan-400/80 bg-cyan-950/40 text-white shadow'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.title}</div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 2. SỐ LUỒNG CHẠY ĐỒNG THỜI (1x .. 10x) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-zinc-300 uppercase tracking-wide">
                Số Luồng Chạy Đồng Thời
              </span>
              <span className="font-mono font-bold text-cyan-300">{streamCount} Luồng</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {STREAM_COUNT_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStreamCount(n)}
                  className={`rounded-lg border py-1.5 text-xs font-black transition ${
                    streamCount === n
                      ? 'border-cyan-400 bg-cyan-500 text-zinc-950 shadow'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  {n}x
                </button>
              ))}
            </div>
          </div>

          {/* 3. CẤU HÌNH ĐA LUỒNG GTA V & BOT TỰ CHƠI */}
          {gameChoice !== 'racing3d' && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5" />
                  <span>MOSS-ZETA AI (30Hz + Brain)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setGtaAutopilot((v) => !v)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    gtaAutopilot
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-300'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-700'
                  }`}
                >
                  {gtaAutopilot ? 'ĐANG BẬT' : 'ĐANG TẮT'}
                </button>
              </div>

              <button
                type="button"
                onClick={applyZetaToAllStreams}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/70 bg-emerald-500/20 hover:bg-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-emerald-200 transition"
              >
                <Zap className="w-3.5 h-3.5 text-emerald-300" />
                <span>⚡ Áp Dụng ZETA Cho Mọi Luồng</span>
              </button>

              <div className="space-y-1.5 text-[10.5px]">
                <div className="font-semibold text-zinc-300">Kiểu chia luồng 10 nội dung khác nhau:</div>
                <button
                  type="button"
                  onClick={() => setGtaMultiMode('smart_mirror')}
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition ${
                    gtaMultiMode === 'smart_mirror'
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
                  }`}
                >
                  <div className="font-bold">10 Nội Dung Khác Nhau (Pool + Lệch Pha)</div>
                  <div className="text-[9.5px] opacity-80">
                    Chạy {gtaEnginePoolCount} Engine GTA V khác kịch bản + Ring Buffer lệch pha 5–40s cho đủ {streamCount} cảnh khác nhau
                  </div>
                </button>
                {gtaMultiMode === 'smart_mirror' && (
                  <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5">
                    <span className="text-[10px] text-zinc-300">Số Engine GTA gốc chạy song song:</span>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setGtaEnginePoolCount(n)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            gtaEnginePoolCount === n
                              ? 'bg-emerald-500 text-zinc-950'
                              : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setGtaMultiMode('direct_engines')}
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition ${
                    gtaMultiMode === 'direct_engines'
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
                  }`}
                >
                  <div className="font-bold">Độc Lập 100% ({streamCount} Engine riêng)</div>
                  <div className="text-[9.5px] opacity-80">
                    Mỗi khung 1 GTA V + 1 kịch bản AI riêng (tốn ~2–3 GB RAM mỗi Engine)
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={toggleExternalGtaCapture}
                className={`w-full rounded-lg border px-2.5 py-2 text-left text-[11px] font-bold transition ${
                  externalGtaStream
                    ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                    : 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                }`}
              >
                {externalGtaStream
                  ? '■ Ngắt nguồn Tab GTA V đang bắt'
                  : '📺 Bắt Hình Từ Tab GTA V Đang Mở'}
                <div className="text-[9.5px] font-normal opacity-80 mt-0.5">
                  {externalGtaStream
                    ? 'Đang nhân bản màn hình GTA V sang mọi khung'
                    : 'Dùng nếu bạn đã mở GTA V ở tab riêng hoặc khung Preview bị chặn'}
                </div>
              </button>

              <div className="flex items-center justify-between pt-1 text-[10px] text-zinc-400">
                <span>Engine GTA đang phát luồng: {activeGtaStreamsCount}</span>
                <button
                  type="button"
                  onClick={() => setGtaRefreshNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  Tải lại GTA
                </button>
              </div>
            </div>
          )}

          {/* 4. TỶ LỆ KHUNG HÌNH & ĐỊNH DẠNG VIDEO */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-zinc-300 uppercase tracking-wide">
              Tỷ Lệ Khung Hình
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: '9:16', label: '9:16 (Dọc)' },
                { id: '16:9', label: '16:9 (Ngang)' },
              ].map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => setAspectRatio(ar.id as AspectRatioMode)}
                  className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                    aspectRatio === ar.id
                      ? 'border-blue-400 bg-blue-600 text-white'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                  }`}
                >
                  {ar.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-zinc-300 uppercase tracking-wide">
              Định Dạng &amp; Tự Động Tải
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['mp4', 'webm'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setVideoFormat(fmt)}
                  className={`rounded-lg border py-1.5 text-xs font-bold uppercase transition ${
                    videoFormat === fmt
                      ? 'border-emerald-400 bg-emerald-600 text-white'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  .{fmt}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoDownload((v) => !v)}
              className={`w-full rounded-lg border py-1.5 px-3 text-xs font-bold flex items-center justify-between transition ${
                autoDownload
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              <span>Tự Tải Xuống Khi Cắt</span>
              <span>{autoDownload ? 'BẬT' : 'TẮT'}</span>
            </button>
          </div>

          {/* 5. CÀI ĐẶT GAME & KÊNH YOUTUBE */}
          <div className="rounded-xl border border-cyan-500/30 bg-slate-900/70 p-3 space-y-2">
            <div className="text-[11px] font-bold text-cyan-300">Cài Đặt Khung &amp; Kênh YouTube</div>
            <div className="text-[11px] text-zinc-300 truncate">
              Kênh: <strong className="text-white">{branding.youtubeChannel || '@SpeedKingRacing'}</strong>
            </div>
            <div className="text-[10.5px] text-amber-300 truncate">
              Tiêu đề: {branding.gameName || 'GTA V × SIÊU XE 3D'}
            </div>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="w-full py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition"
            >
              Mở Cài Đặt Game &amp; Quảng Cáo
            </button>
          </div>
        </aside>

        {/* RIGHT STAGE: N-STREAM BROADCAST GRID */}
        <main className="relative flex-1 min-w-0 overflow-y-auto p-3 bg-[radial-gradient(circle_at_center,_#0f172a_0%,_#05070c_75%)]">
          {toastMsg && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl border border-emerald-400/70 bg-emerald-950/95 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-2xl">
              <Check className="w-4 h-4 text-emerald-400" />
              <span>{toastMsg}</span>
            </div>
          )}

          {gameChoice !== 'racing3d' && !externalGtaStream && !crossOriginIsolated && (
            <div className="mb-3 rounded-xl border border-sky-500/45 bg-sky-950/35 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 text-sky-200">
                <div>
                  <strong>Khung Preview của AI Studio đang chặn SharedArrayBuffer của GTA V.</strong>
                </div>
                <div className="text-[11px] text-sky-200/80">
                  Bấm <strong>Mở Tab Độc Lập</strong> để chạy 10 khung GTA V trực tiếp, hoặc bấm{' '}
                  <strong>Bắt Hình Tab GTA V</strong> nếu bạn đã mở GTA V ở tab Chrome khác.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleExternalGtaCapture}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/60 bg-cyan-500/20 px-3 py-1.5 font-bold text-cyan-100 hover:bg-cyan-500/30"
                >
                  📺 Bắt Hình Tab GTA V
                </button>
                <a
                  href={`${window.location.origin}/?tab=multi_factory`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400 px-3 py-1.5 font-bold text-zinc-950 hover:bg-sky-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Mở Tab Độc Lập
                </a>
              </div>
            </div>
          )}

          {gameChoice !== 'racing3d' && !externalGtaStream && crossOriginIsolated && !gtaReady && (
            <div className="mb-3 rounded-xl border border-amber-500/45 bg-amber-950/35 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-amber-200">
                {swPermissionState === 'prompt'
                  ? 'Trình duyệt cần xác nhận lại quyền đọc thư mục GrandV-assets sau khi tải lại.'
                  : 'Chưa gắn thư mục GrandV-assets trong phiên này. Hãy chọn thư mục hoặc bắt hình từ Tab GTA V đang mở.'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {swPermissionState === 'prompt' && onRetryPermission && (
                  <button
                    type="button"
                    onClick={onRetryPermission}
                    className="rounded-lg bg-emerald-400 px-3 py-1.5 font-bold text-zinc-950 hover:bg-emerald-300"
                  >
                    Cấp Quyền Lại Ngay
                  </button>
                )}
                <button
                  type="button"
                  onClick={onPickFolder || onBackToLauncher}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-zinc-950 hover:bg-amber-300"
                >
                  Chọn Thư Mục GrandV-assets
                </button>
                <button
                  type="button"
                  onClick={toggleExternalGtaCapture}
                  className="rounded-lg border border-cyan-400/60 bg-cyan-500/20 px-3 py-1.5 font-bold text-cyan-100 hover:bg-cyan-500/30"
                >
                  📺 Bắt Hình Tab GTA V
                </button>
              </div>
            </div>
          )}

          <div className={`grid gap-2.5 ${gridColsClass}`}>
            {streamConfigs.map((cfg) => {
              const idx = cfg.index;
              const seed = streamSeeds[idx];
              const tel = racingTelemetries[idx];
              const aiTel = gtaAiTelemetry[cfg.sourceEngineIndex];

              return (
                <div
                  key={`${cfg.kind}_${idx}`}
                  className={`relative overflow-hidden rounded-xl border-2 border-cyan-500/50 bg-black shadow-[0_0_24px_rgba(6,182,212,0.16)] flex flex-col ${
                    aspectRatio === '9:16' ? 'aspect-[9/16]' : 'aspect-video'
                  }`}
                >
                  {/* LIVE GAME CONTENT */}
                  <div className="relative flex-1 w-full h-full overflow-hidden">
                    {cfg.kind === 'racing3d' ? (
                      <canvas
                        ref={(el) => {
                          racingCanvasRefs.current[idx] = el;
                        }}
                        style={cfg.scenario.filter !== 'none' ? { filter: cfg.scenario.filter } : undefined}
                        className="w-full h-full block"
                      />
                    ) : cfg.kind === 'gta_iframe' ? (
                      canBootGtaIframe ? (
                        cfg.sourceEngineIndex < unlockedDirectEngines ? (
                          <iframe
                            ref={(el) => {
                              gtaIframeRefs.current[cfg.sourceEngineIndex] = el;
                            }}
                            src={buildGtaIframeUrl(cfg.sourceEngineIndex)}
                            title={`GTA V Stream ${idx + 1}`}
                            style={cfg.scenario.filter !== 'none' ? { filter: cfg.scenario.filter } : undefined}
                            className="w-full h-full border-0 block"
                            allow="autoplay; fullscreen; gamepad; pointer-lock"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center bg-[#090d16] p-4 text-center gap-2">
                            <RefreshCw className="w-5 h-5 text-cyan-400 animate-spin" />
                            <div className="text-[11px] font-bold text-cyan-300">
                              PHÒNG GTA V #{idx + 1} ĐANG ĐỢI ĐỒNG BỘ MOD
                            </div>
                            <div className="text-[10px] text-zinc-400 leading-relaxed max-w-[240px]">
                              Đang chờ Phòng #{cfg.sourceEngineIndex} nạp xong WASM &amp; Mod để khởi động phòng này sạch lỗi 100%...
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-[#090d16] p-3 text-center gap-2">
                          <div className="text-[11px] font-bold text-cyan-300">GTA V KHUNG #{idx + 1}</div>
                          <div className="text-[10px] text-zinc-400 leading-relaxed">
                            {!crossOriginIsolated
                              ? 'Preview bị chặn SharedArrayBuffer — hãy mở Tab Độc Lập hoặc Bắt Hình Tab GTA V.'
                              : 'Cần chọn hoặc cấp quyền thư mục GrandV-assets để khởi chạy.'}
                          </div>
                          {!crossOriginIsolated ? (
                            <a
                              href={`${window.location.origin}/?tab=multi_factory`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-md bg-sky-400 px-2.5 py-1 text-[10px] font-bold text-zinc-950 hover:bg-sky-300"
                            >
                              Mở Tab Độc Lập
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={
                                swPermissionState === 'prompt' && onRetryPermission
                                  ? onRetryPermission
                                  : onPickFolder || onBackToLauncher
                              }
                              className="rounded-md bg-amber-400 px-2.5 py-1 text-[10px] font-bold text-zinc-950 hover:bg-amber-300"
                            >
                              {swPermissionState === 'prompt' ? 'Cấp Quyền Lại' : 'Chọn GrandV-assets'}
                            </button>
                          )}
                        </div>
                      )
                    ) : (
                      <canvas
                        ref={(el) => {
                          gtaMirrorCanvasRefs.current[idx] = el;
                        }}
                        style={cfg.scenario.filter !== 'none' ? { filter: cfg.scenario.filter } : undefined}
                        className="w-full h-full block"
                      />
                    )}

                    {/* TILE TOP BAR: Stream Badge + YouTube Badge + Prize Ticker */}
                    <div className="pointer-events-none absolute top-1.5 left-1.5 right-1.5 z-20 flex items-start justify-between gap-1">
                      <div className="flex flex-col gap-0.5">
                        <div className="inline-flex items-center gap-1 rounded-md bg-black/80 border border-cyan-500/40 px-1.5 py-0.5 text-[9px] font-mono font-bold text-cyan-300">
                          {isExportingAll && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />}
                          <span>#{idx + 1}</span>
                          <span className="text-zinc-300">
                            {cfg.kind === 'racing3d'
                              ? `${tel?.aiMode || cfg.scenario.camera}`
                              : cfg.kind === 'gta_iframe'
                              ? `GTA #${cfg.sourceEngineIndex + 1}`
                              : `GTA E${cfg.sourceEngineIndex + 1}`}
                          </span>
                        </div>
                        {cfg.kind !== 'racing3d' && (
                          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[8px] font-semibold text-emerald-300 truncate max-w-[190px]">
                            {cfg.kind === 'gta_iframe'
                              ? gtaAutopilot
                                ? `⚡ ${aiTel ? `${aiTel.tactic || aiTel.mode}${aiTel.weapon ? ` · ${aiTel.weapon}` : ''}${aiTel.visionSource ? ` · ${aiTel.visionSource}` : ''}${aiTel.wanted ? ` ★${aiTel.wanted}` : ''}` : cfg.scenario.label}`
                                : '🎮 Thủ Công'
                              : cfg.scenario.label}
                          </span>
                        )}
                      </div>

                      <ElectricYoutubeAdOverlay size="tile" />
                    </div>

                    {/* PRIZE BANNER */}
                    <div className="pointer-events-none absolute top-9 left-1.5 right-1.5 z-20 flex justify-center">
                      <RacePrizeTicker seed={seed} instanceId={idx + 1} size="tile" />
                    </div>

                    {/* BOTTOM OVERLAYS: Subtitle + Subscribe CTA + Telemetry Bar */}
                    <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 z-20 flex flex-col gap-1">
                      <BroadcastCommentaryTicker size="tile" />
                      <BottomSubscribeBanner
                        elapsedSecs={exportElapsed}
                        totalSecs={chunkSeconds}
                        size="tile"
                        className="justify-end"
                      />
                      <div className="flex items-center justify-between rounded-lg bg-black/80 border border-white/10 px-2 py-0.5 text-[9px] font-mono">
                        <span className="text-amber-300 font-bold truncate">
                          {cfg.kind === 'racing3d'
                            ? `${tel?.speedKmh ?? 0} KM/H · P${tel?.rank ?? 1}${tel?.aiConfidence !== undefined ? ` · AI ${tel.aiConfidence}%` : ''}`
                            : aiTel?.instruction && cfg.kind === 'gta_iframe'
                            ? `${aiTel.instruction}${aiTel.shots ? ` · ${aiTel.shots} SHOTS` : ''}`
                            : aiTel?.playerState && cfg.kind === 'gta_iframe'
                            ? `${aiTel.playerState}${aiTel.shots ? ` · ${aiTel.shots} SHOTS` : ''}`
                            : `${cfg.scenario.label}`}
                        </span>
                        <span className="text-zinc-400 shrink-0">
                          {isExportingAll ? `Vid #${videoNumber} · ${remainingSec}s` : `${factoryFps} FPS`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </div>

      {/* EXPORTED VIDEO VAULT MODAL */}
      {showVaultModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-zinc-700 bg-slate-950 p-5 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3 mb-3">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-black text-white uppercase">
                  Kho Video Đã Xuất ({exportedClips.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowVaultModal(false)}
                className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200"
              >
                Đóng
              </button>
            </div>

            {exportedClips.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-400">
                Chưa có video nào trong phiên này. Hãy bấm <strong>XUẤT {streamCount} VIDEO</strong> ở thanh trên cùng.
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/80 pr-1">
                {exportedClips.map((clip) => (
                  <div key={clip.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-cyan-300 truncate">{clip.fileName}</div>
                      <div className="text-[10px] text-zinc-400">
                        Luồng #{clip.streamIndex} · {clip.createdAt} · {(clip.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => triggerFileDownload(clip.blob, clip.fileName)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Tải về
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <GameSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        sampleSeed={streamSeeds[0]}
      />
    </div>
  );
};
