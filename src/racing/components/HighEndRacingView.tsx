import { useState, useEffect, useRef, useCallback } from 'react';
import {
  PlayableRacingGame,
  DrivingAssistMode,
  PlayerCameraType,
  WeatherType,
  PlayerCarTelemetry,
  PerformanceStats
} from '../engine/playableRacingGame';
import { audioEngine } from '../engine/audioEngine';
import { ROAD_LAYOUT_PRESETS } from '../engine/scenarioGenerator';
import {
  Gauge,
  Camera,
  Sun,
  CloudRain,
  Moon,
  Sunset,
  Volume2,
  VolumeX,
  RotateCcw,
  Activity,
  Shield,
  HelpCircle,
  Flag,
  Trophy,
  Zap,
  Sliders,
  Compass,
  User,
  Edit2,
  Check,
  Download,
  Video,
  ListOrdered,
  X,
  Mic,
  MicOff,
  Globe,
  Image as ImageIcon,
  Upload,
  Sparkles,
  Layers,
  RefreshCw,
  Settings
} from 'lucide-react';
import { generateFamousDriversVideoFileName, FAMOUS_5_DRIVERS, FULL_STARTING_GRID_DRIVERS, DriverGridEntry } from '../utils/naming';
import { commentaryEngine, CommentaryMessage } from '../engine/commentaryEngine';
import { BroadcastCommentaryTicker } from './BroadcastCommentaryTicker';
import { ElectricYoutubeAdOverlay } from './ElectricYoutubeAdOverlay';
import { BottomSubscribeBanner } from './BottomSubscribeBanner';
import { RacePrizeTicker } from './RacePrizeTicker';
import { GameSettingsModal } from './GameSettingsModal';
import { generateRacePrize } from '../engine/racePrizeGenerator';
import { gameSettingsStore, getCachedChannelLogoImage } from '../utils/gameSettings';
import { PRESET_WALLPAPERS, PresetWallpaper } from '../engine/presetWallpapers';
import fixWebmDuration from 'fix-webm-duration';

interface HighEndRacingViewProps {
  onSwitchToVideoFactory: () => void;
  onBackToLauncher?: () => void;
}

export function HighEndRacingView({ onSwitchToVideoFactory, onBackToLauncher }: HighEndRacingViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<PlayableRacingGame | null>(null);

  // Live Telemetry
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
    damagePct: 0
  });

  // Performance Stats (F3)
  const [perf, setPerf] = useState<PerformanceStats>({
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
  });
  const [fpsMode, setFpsMode] = useState<'uncapped' | '250' | '120' | 'vsync'>('uncapped');

  // UI States
  const [showF3Overlay, setShowF3Overlay] = useState<boolean>(false);
  const [showControlsHelp, setShowControlsHelp] = useState<boolean>(false);
  const [showGridOverlay, setShowGridOverlay] = useState<boolean>(false);
  const [cameraMode, setCameraMode] = useState<PlayerCameraType>('CHASE');
  const [weather, setWeather] = useState<WeatherType>('SUNSET');
  const [assistMode, setAssistMode] = useState<DrivingAssistMode>('SPORT');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isCommentaryOn, setIsCommentaryOn] = useState<boolean>(commentaryEngine.getIsEnabled());
  const [commentaryLang, setCommentaryLang] = useState<'vi' | 'en'>(commentaryEngine.getLanguage());
  const [countdown, setCountdown] = useState<number>(3);
  const [isFinished, setIsFinished] = useState<boolean>(false);
  const [driverName, setDriverName] = useState<string>('Cristiano Ronaldo');
  const [isEditingDriver, setIsEditingDriver] = useState<boolean>(false);
  const [driverInput, setDriverInput] = useState<string>('Cristiano Ronaldo');
  const [selectedTrack, setSelectedTrack] = useState<string>('GRAND_PRIX_OVAL');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(2.0);

  // Ghi hình gameplay video vừa chơi và Tự động tải xuống
  const [autoDownloadGameplay, setAutoDownloadGameplay] = useState<boolean>(true);
  const [isRecordingGameplay, setIsRecordingGameplay] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [downloadedNotification, setDownloadedNotification] = useState<string | null>(null);
  const [lastRecordedBlob, setLastRecordedBlob] = useState<Blob | null>(null);
  const [lastRecordedFileName, setLastRecordedFileName] = useState<string>('');

  // Custom Background States (Ảnh nền game tùy chọn)
  const [showBackgroundModal, setShowBackgroundModal] = useState<boolean>(false);
  const [isGameSettingsOpen, setIsGameSettingsOpen] = useState<boolean>(false);
  const [raceSeed, setRaceSeed] = useState<number>(() => Math.floor(100000 + Math.random() * 899999));
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [customBgMode, setCustomBgMode] = useState<'360' | 'BACKDROP'>('360');
  const [customBgName, setCustomBgName] = useState<string>('Bầu trời 3D mặc định');
  const [urlInput, setUrlInput] = useState<string>('');
  const [bgStatusMessage, setBgStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return commentaryEngine.onLanguageChange((lang) => {
      setCommentaryLang(lang);
    });
  }, []);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const recordingStartTimeRef = useRef<number>(0);
  const gameplayCompRafRef = useRef<number | null>(null);
  const latestCommentaryRef = useRef<CommentaryMessage | null>(null);
  const telemetryRef = useRef<PlayerCarTelemetry>(telemetry);
  const driverNameRef = useRef<string>(driverName);
  const startGameplayRecordingRef = useRef<() => void>(() => {});
  const stopGameplayRecordingRef = useRef<() => void>(() => {});

  telemetryRef.current = telemetry;
  driverNameRef.current = driverName;

  useEffect(() => {
    const unsubscribeCommentary = commentaryEngine.subscribe((msg) => {
      latestCommentaryRef.current = msg;
    });
    return () => {
      unsubscribeCommentary();
      if (gameplayCompRafRef.current !== null) {
        cancelAnimationFrame(gameplayCompRafRef.current);
        gameplayCompRafRef.current = null;
      }
    };
  }, []);

  // Initialize Engine
  useEffect(() => {
    if (!canvasRef.current) return;

    // Start Audio
    audioEngine.init();

    const game = new PlayableRacingGame(canvasRef.current);
    game.speedMultiplier = 2.0;
    game.setFpsMode(0, false);
    gameRef.current = game;

    game.onTelemetryUpdate = (t) => {
      setTelemetry(t);
      if (t.lap > 3) {
        setIsFinished(true);
        stopGameplayRecordingRef.current();
      }
    };

    game.onPerfUpdate = (p) => {
      setPerf(p);
    };

    game.onCountdownTick = (count) => {
      setCountdown(count);
      if (count > 0 && count <= 3) {
        audioEngine.playCountdownBeep(false);
      } else if (count === 0) {
        // Tự động kích hoạt ghi hình gameplay khi xuất phát
        startGameplayRecordingRef.current();
      }
    };

    game.start();

    // ResizeObserver ensures canvas and projection matrix adapt instantly to actual DOM dimensions
    const resizeObserver = new ResizeObserver(() => {
      game.handleResize();
    });
    if (canvasRef.current?.parentElement) {
      resizeObserver.observe(canvasRef.current.parentElement);
    } else if (canvasRef.current) {
      resizeObserver.observe(canvasRef.current);
    }
    requestAnimationFrame(() => game.handleResize());
    setTimeout(() => game.handleResize(), 60);
    setTimeout(() => game.handleResize(), 250);

    // Input handlers
    const keysPressed: Record<string, boolean> = {};

    const isTextInputFocused = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTextInputFocused(e.target)) return;

      // Ngăn phím mũi tên / Space điều khiển nhầm nút toolbar hoặc <select>
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement && !isTextInputFocused(document.activeElement)) {
          document.activeElement.blur();
        }
      }

      keysPressed[e.code] = true;

      // Audio resume on first key
      audioEngine.init();

      if (e.code === 'F3') {
        e.preventDefault();
        setShowF3Overlay(prev => !prev);
      } else if (e.code === 'KeyC') {
        const nextCam = game.cycleCamera();
        setCameraMode(nextCam);
      } else if (e.code === 'KeyG') {
        setShowGridOverlay(prev => !prev);
      } else if (e.code === 'KeyB') {
        setShowBackgroundModal(prev => !prev);
      } else if (e.code === 'KeyR') {
        game.resetCar();
      } else if (e.code === 'KeyM') {
        const m = audioEngine.toggleMute();
        setIsMuted(m);
      } else if (e.code === 'F1') {
        e.preventDefault();
        setShowControlsHelp(prev => !prev);
      }

      updateInputs();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressed[e.code] = false;
      updateInputs();
    };

    const updateInputs = () => {
      if (!gameRef.current) return;

      const throttle = keysPressed['KeyW'] || keysPressed['ArrowUp'] ? 1 : 0;
      const brake = keysPressed['KeyS'] || keysPressed['ArrowDown'] ? 1 : 0;

      let steer = 0;
      if (keysPressed['KeyA'] || keysPressed['ArrowLeft']) steer += 1;
      if (keysPressed['KeyD'] || keysPressed['ArrowRight']) steer -= 1;

      const handbrake = !!keysPressed['Space'];
      const boost = !!(keysPressed['ShiftLeft'] || keysPressed['ShiftRight']);

      gameRef.current.input.throttle = throttle;
      gameRef.current.input.brake = brake;
      gameRef.current.input.steer = steer;
      gameRef.current.input.handbrake = handbrake;
      gameRef.current.input.boost = boost;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      game.destroy();
    };
  }, []);

  const handleCameraChange = (mode: PlayerCameraType) => {
    if (!gameRef.current) return;
    gameRef.current.setCameraMode(mode);
    setCameraMode(mode);
  };

  const handleWeatherChange = (w: WeatherType) => {
    if (!gameRef.current) return;
    gameRef.current.setupWeather(w);
    setWeather(w);
  };

  const handleAssistChange = (mode: DrivingAssistMode) => {
    if (!gameRef.current) return;
    gameRef.current.assistMode = mode;
    setAssistMode(mode);
  };

  const handleResetCar = () => {
    if (!gameRef.current) return;
    gameRef.current.resetCar();
  };

  const handleToggleMute = () => {
    const m = audioEngine.toggleMute();
    setIsMuted(m);
  };

  const handleTrackChange = (trackId: string) => {
    setSelectedTrack(trackId);
    if (gameRef.current) {
      gameRef.current.setTrackLayout(trackId);
    }
  };

  const currentTrackInfo = ROAD_LAYOUT_PRESETS.find(p => p.id === selectedTrack);
  const currentTrackInfoRef = useRef(currentTrackInfo);
  currentTrackInfoRef.current = currentTrackInfo;

  // Xử lý tải ảnh bình thường từ máy tính
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (dataUrl && gameRef.current) {
        setCustomBgUrl(dataUrl);
        setCustomBgName(`📁 ${file.name}`);
        gameRef.current.setCustomBackgroundImage(dataUrl, customBgMode, (success) => {
          if (success) {
            setBgStatusMessage(`Đã áp dụng ảnh: ${file.name}`);
            setTimeout(() => setBgStatusMessage(null), 3500);
          }
        });
      }
    };
    reader.readAsDataURL(file);
  };

  // Xử lý chọn phông nền mẫu có sẵn
  const handleSelectPreset = (preset: PresetWallpaper) => {
    if (!gameRef.current) return;
    const dataUrl = preset.getDataUrl();
    setCustomBgUrl(dataUrl);
    setCustomBgName(preset.name);
    gameRef.current.setCustomBackgroundImage(dataUrl, customBgMode, (success) => {
      if (success) {
        setBgStatusMessage(`Đã áp dụng phông nền: ${preset.name}`);
        setTimeout(() => setBgStatusMessage(null), 3500);
      }
    });
  };

  // Xử lý áp dụng URL ảnh từ internet
  const handleApplyUrl = () => {
    if (!urlInput.trim() || !gameRef.current) return;
    const trimmedUrl = urlInput.trim();
    setCustomBgUrl(trimmedUrl);
    setCustomBgName('🔗 Ảnh từ liên kết Internet');
    gameRef.current.setCustomBackgroundImage(trimmedUrl, customBgMode, (success) => {
      if (success) {
        setBgStatusMessage('Đã tải ảnh nền từ URL thành công!');
        setUrlInput('');
        setTimeout(() => setBgStatusMessage(null), 3500);
      }
    });
  };

  // Khôi phục bầu trời 3D mặc định
  const handleResetBackground = () => {
    if (!gameRef.current) return;
    setCustomBgUrl(null);
    setCustomBgName('Bầu trời 3D mặc định');
    gameRef.current.setCustomBackgroundImage(null);
    setBgStatusMessage('Đã khôi phục bầu trời 3D mặc định');
    setTimeout(() => setBgStatusMessage(null), 3500);
  };

  // Chuyển đổi chế độ chiếu ảnh: Bầu trời 3D 360° vs Phông nền 2D
  const handleBgModeChange = (mode: '360' | 'BACKDROP') => {
    setCustomBgMode(mode);
    if (customBgUrl && gameRef.current) {
      gameRef.current.setCustomBackgroundImage(customBgUrl, mode);
    }
  };

  // Vẽ toàn bộ Logo Kênh YouTube góc phải, Giải Thưởng, Phụ đề từng chữ & HUD tốc độ lên Canvas xuất video
  const drawGameplayOverlayHUD = useCallback((
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    elapsedSecs: number,
    seedVal: number
  ) => {
    const isLandscape = W >= H;
    const liveBranding = gameSettingsStore.getSettings();
    const contentLang: 'vi' | 'en' = liveBranding.contentLanguage || commentaryEngine.getLanguage() || 'vi';
    const tel = telemetryRef.current;
    const drvName = (driverNameRef.current || 'CRISTIANO RONALDO').toUpperCase();
    const trackTitle = (currentTrackInfoRef.current?.name || 'GRAND PRIX OVAL').toUpperCase();

    const clipFitText = (txt: string, maxW: number): string => {
      if (ctx.measureText(txt).width <= maxW) return txt;
      let out = txt;
      while (out.length > 4 && ctx.measureText(`${out}...`).width > maxW) {
        out = out.slice(0, -1);
      }
      return `${out}...`;
    };

    // 1. Dòng Thông Báo Giải Thưởng & Ý Nghĩa Cuộc Đua (Lúc Ẩn Lúc Hiện)
    try {
      const racePrize = generateRacePrize(seedVal, 1, contentLang);
      const cycle = elapsedSecs % 5.8;
      let prizeAlpha = 0;
      if (cycle < 0.7) {
        prizeAlpha = cycle / 0.7;
      } else if (cycle < 3.8) {
        prizeAlpha = 1;
      } else if (cycle < 4.5) {
        prizeAlpha = 1 - (cycle - 3.8) / 0.7;
      }

      if (prizeAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = prizeAlpha;
        ctx.font = isLandscape ? 'bold 15px sans-serif' : 'bold 14px sans-serif';
        const maxBannerW = W - 120;
        const displayPrize = clipFitText(racePrize.bannerText, maxBannerW);
        const pillBW = Math.min(maxBannerW + 34, ctx.measureText(displayPrize).width + 38);
        const pillBX = Math.round((W - pillBW) / 2);
        const pillBY = isLandscape ? 10 : 14;
        const pillBH = 28;

        ctx.fillStyle = 'rgba(10, 15, 30, 0.86)';
        ctx.beginPath();
        if ((ctx as any).roundRect) {
          (ctx as any).roundRect(pillBX, pillBY, pillBW, pillBH, 14);
        } else {
          ctx.rect(pillBX, pillBY, pillBW, pillBH);
        }
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        const prizeGrad = ctx.createLinearGradient(pillBX, pillBY, pillBX + pillBW, pillBY);
        prizeGrad.addColorStop(0, '#fde68a');
        prizeGrad.addColorStop(0.5, '#fef08a');
        prizeGrad.addColorStop(1, '#67e8f9');
        ctx.fillStyle = prizeGrad;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(displayPrize, W / 2, pillBY + pillBH / 2);
        ctx.restore();
      }
    } catch {}

    // 2. Biểu tượng & Tên Kênh YouTube thanh mảnh, hạ nhẹ xuống góc phải
    try {
      const showRightAd = liveBranding.showRightAdOverlay;
      const gName = (liveBranding.gameName || '').trim();
      const ytMain = (liveBranding.youtubeChannel || '').trim();
      const logoDataUrl = liveBranding.channelLogoDataUrl || '';
      const customLogoImg = logoDataUrl ? getCachedChannelLogoImage(logoDataUrl) : null;

      if (showRightAd !== false && (gName || ytMain || customLogoImg)) {
        const blockW = isLandscape ? 198 : 176;
        const x0 = W - blockW - 22;
        const curY = isLandscape ? 94 : 108;

        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetX = 1;
        ctx.shadowOffsetY = 1;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        const logoBoxW = 24;
        const logoBoxH = 17;
        const logoX = x0;
        const logoY = curY + 8;

        if (customLogoImg) {
          const rLogo = 13;
          const cxLogo = logoX + rLogo;
          const cyLogo = logoY + rLogo - 2;
          ctx.save();
          ctx.beginPath();
          ctx.arc(cxLogo, cyLogo, rLogo, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(customLogoImg, cxLogo - rLogo, cyLogo - rLogo, rLogo * 2, rLogo * 2);
          ctx.restore();
        } else {
          const ytGrad = ctx.createLinearGradient(logoX, logoY, logoX + logoBoxW, logoY + logoBoxH);
          ytGrad.addColorStop(0, '#ff2a4d');
          ytGrad.addColorStop(1, '#d90429');
          ctx.fillStyle = ytGrad;
          ctx.beginPath();
          if ((ctx as any).roundRect) {
            (ctx as any).roundRect(logoX, logoY, logoBoxW, logoBoxH, 5);
          } else {
            ctx.rect(logoX, logoY, logoBoxW, logoBoxH);
          }
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(logoX + 9.5, logoY + 5);
          ctx.lineTo(logoX + 9.5, logoY + 12);
          ctx.lineTo(logoX + 16.2, logoY + 8.5);
          ctx.closePath();
          ctx.fill();
        }

        const textColX = logoX + logoBoxW + 8;
        const textColMaxW = blockW - (logoBoxW + 10);

        ctx.fillStyle = 'rgba(254, 205, 211, 0.9)';
        ctx.font = '600 7.5px sans-serif';
        ctx.fillText(contentLang === 'en' ? 'YOUTUBE CHANNEL' : 'KÊNH YOUTUBE', textColX, curY);

        if (ytMain) {
          ctx.font = isLandscape ? '700 13px sans-serif' : '700 12px sans-serif';
          const ytTxt = clipFitText(ytMain, textColMaxW);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(ytTxt, textColX, curY + 10);
        }

        if (gName) {
          ctx.font = isLandscape ? '600 9.5px sans-serif' : '600 9px sans-serif';
          const gameTxt = clipFitText(gName.toUpperCase(), textColMaxW);
          ctx.fillStyle = '#fde68a';
          ctx.fillText(gameTxt, textColX, curY + 26);
        }

        ctx.restore();
      }

      // 🔔 DÒNG SUBSCRIBE & BẤM CHUÔNG: HIỆN NGẮN ~6S GIỮA VIDEO Ở GÓC PHẢI BÊN DƯỚI
      const subCta = (liveBranding.subscribeCallToAction || '').trim();
      const raceProgress = ((Math.min(3, tel.lap) - 1) + tel.lapProgress) / 3;
      const isMidVideo = (raceProgress >= 0.44 && raceProgress <= 0.54) || (raceProgress < 0.44 && elapsedSecs >= 20 && elapsedSecs <= 26);
      if (subCta && isMidVideo) {
        ctx.save();
        ctx.font = isLandscape ? '700 12.5px sans-serif' : '700 11.5px sans-serif';
        const maxSubW = Math.min(460, W - 340);
        const displaySub = clipFitText(subCta, Math.max(180, maxSubW - 46));
        const subPillW = Math.min(Math.max(200, maxSubW), ctx.measureText(displaySub).width + 52);
        const subPillH = 30;
        const subPillX = W - subPillW - 22;
        const subPillY = H - subPillH - 20;

        const ctaGrad = ctx.createLinearGradient(subPillX, subPillY, subPillX + subPillW, subPillY);
        ctaGrad.addColorStop(0, '#b91c1c');
        ctaGrad.addColorStop(0.6, '#e11d48');
        ctaGrad.addColorStop(1, '#d97706');
        ctx.fillStyle = ctaGrad;
        ctx.beginPath();
        if ((ctx as any).roundRect) {
          (ctx as any).roundRect(subPillX, subPillY, subPillW, subPillH, 15);
        } else {
          ctx.rect(subPillX, subPillY, subPillW, subPillH);
        }
        ctx.fill();

        ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`🔔 ${displaySub}`, subPillX + subPillW / 2, subPillY + subPillH / 2);
        ctx.restore();
      }
    } catch {}

    // 3. Phụ Đề Từng Chữ 1 (Word-by-Word) Khớp Lời Thuyết Minh
    try {
      const activeMsg = latestCommentaryRef.current;
      if (commentaryEngine.getIsEnabled() && activeMsg && activeMsg.text) {
        const speakDurationMs = Math.max(1800, activeMsg.durationMs * 0.88);
        const msgElapsedMs = Date.now() - activeMsg.timestamp;
        if (msgElapsedMs >= 0 && msgElapsedMs <= activeMsg.durationMs + 1200) {
          const words = activeMsg.text.trim().split(/\s+/).filter(Boolean);
          if (words.length > 0) {
            const weights = words.map(w => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5));
            const totalWeight = weights.reduce((a, b) => a + b, 0);
            const progress = Math.min(0.9999, msgElapsedMs / speakDurationMs);
            let accW = 0;
            let activeWordIdx = 0;
            for (let i = 0; i < weights.length; i++) {
              accW += weights[i] / totalWeight;
              if (progress <= accW) {
                activeWordIdx = i;
                break;
              }
              activeWordIdx = i;
            }

            const CHUNK_WORDS = 6;
            const chunkStart = Math.floor(activeWordIdx / CHUNK_WORDS) * CHUNK_WORDS;
            const visibleWords = words.slice(chunkStart, activeWordIdx + 1);

            const fontSize = isLandscape ? 20 : 18;
            ctx.font = `800 ${fontSize}px sans-serif`;
            const spaceW = ctx.measureText(' ').width;
            const wordWidths = visibleWords.map(w => ctx.measureText(w).width);
            const phraseWidth = wordWidths.reduce((a, b) => a + b, 0) + Math.max(0, visibleWords.length - 1) * spaceW;

            const badgeW = 54;
            const padX = 14;
            const pillW = Math.min(W - 80, badgeW + phraseWidth + padX * 2 + 10);
            const pillH = 36;
            const pillX = Math.round((W - pillW) / 2);
            const pillY = H - 148;

            ctx.save();
            ctx.fillStyle = 'rgba(7, 11, 24, 0.88)';
            ctx.beginPath();
            if ((ctx as any).roundRect) {
              (ctx as any).roundRect(pillX, pillY, pillW, pillH, 18);
            } else {
              ctx.rect(pillX, pillY, pillW, pillH);
            }
            ctx.fill();
            ctx.strokeStyle = activeMsg.lang === 'en' ? 'rgba(56, 189, 248, 0.65)' : 'rgba(244, 63, 94, 0.72)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.fillStyle = activeMsg.lang === 'en' ? '#0284c7' : '#dc2626';
            ctx.beginPath();
            if ((ctx as any).roundRect) {
              (ctx as any).roundRect(pillX + 8, pillY + 7, badgeW, pillH - 14, 11);
            } else {
              ctx.rect(pillX + 8, pillY + 7, badgeW, pillH - 14);
            }
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(activeMsg.lang === 'en' ? 'LIVE' : 'BLV', pillX + 8 + badgeW / 2, pillY + pillH / 2);

            ctx.font = `800 ${fontSize}px sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            let wordX = pillX + 8 + badgeW + 12;
            const maxRight = pillX + pillW - 12;
            const textCenterY = pillY + pillH / 2;

            for (let i = 0; i < visibleWords.length; i++) {
              const w = visibleWords[i];
              const wW = wordWidths[i];
              if (wordX + wW > maxRight) break;
              ctx.fillStyle = i === visibleWords.length - 1 ? '#fde047' : '#f8fafc';
              ctx.fillText(w, wordX, textCenterY);
              wordX += wW + spaceW;
            }
            ctx.restore();
          }
        }
      }
    } catch {}

    // 4. Thông số Tay Đua & Tốc Độ KM/H Góc Dưới Trái
    try {
      const hudX = 24;
      const hudY = H - 102;
      const hudW = 300;
      const hudH = 74;

      ctx.save();
      ctx.fillStyle = 'rgba(7, 11, 24, 0.88)';
      ctx.beginPath();
      if ((ctx as any).roundRect) {
        (ctx as any).roundRect(hudX, hudY, hudW, hudH, 16);
      } else {
        ctx.rect(hudX, hudY, hudW, hudH);
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`P${tel.rank}/12 • VÒNG ${Math.min(3, tel.lap)}/3 • ${clipFitText(trackTitle, 155)}`, hudX + 16, hudY + 12);

      ctx.fillStyle = '#fde047';
      ctx.font = '900 17px sans-serif';
      ctx.fillText(clipFitText(drvName, 195), hudX + 16, hudY + 32);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 28px monospace';
      ctx.fillText(`${Math.round(tel.speedKmh)}`, hudX + hudW - 58, hudY + 18);

      ctx.fillStyle = '#22d3ee';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('KM/H', hudX + hudW - 14, hudY + 30);
      ctx.restore();
    } catch {}
  }, []);

  // Bắt đầu ghi hình gameplay thực tế kèm toàn bộ Logo Kênh YouTube, Quảng cáo điện, Giải thưởng & Phụ đề
  const startGameplayRecording = useCallback(() => {
    if (!canvasRef.current || !gameRef.current) return;
    try {
      if (gameplayCompRafRef.current !== null) {
        cancelAnimationFrame(gameplayCompRafRef.current);
        gameplayCompRafRef.current = null;
      }
      gameRef.current.onAfterRender = undefined;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      recordedChunksRef.current = [];
      setRecordingSeconds(0);
      const startMs = performance.now();
      recordingStartTimeRef.current = startMs;

      const srcCanvas = canvasRef.current;
      const srcW = Math.max(640, srcCanvas.width || 1280);
      const srcH = Math.max(360, srcCanvas.height || 720);
      const scale = Math.min(1, 1280 / srcW, 720 / srcH);
      const compW = Math.max(640, Math.floor((srcW * scale) / 2) * 2);
      const compH = Math.max(360, Math.floor((srcH * scale) / 2) * 2);

      const compCanvas = document.createElement('canvas');
      compCanvas.width = compW;
      compCanvas.height = compH;
      const compCtx = compCanvas.getContext('2d', { alpha: false }) || compCanvas.getContext('2d')!;

      let lastCompTime = 0;
      gameRef.current.onAfterRender = (renderedCanvas) => {
        const now = performance.now();
        if (now - lastCompTime < 16) return; // 60 FPS composite
        lastCompTime = now;
        const elapsedSecs = (now - startMs) / 1000;
        try {
          compCtx.drawImage(renderedCanvas, 0, 0, compW, compH);
          drawGameplayOverlayHUD(compCtx, compW, compH, elapsedSecs, raceSeed);
        } catch {}
      };

      const stream = compCanvas.captureStream(60);
      try {
        const audioTrack = audioEngine.getMediaStreamTrack();
        if (audioTrack) {
          stream.addTrack(audioTrack);
        }
      } catch {}

      const candidates = [
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=h264',
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm'
      ];
      let mimeType = 'video/webm';
      for (const c of candidates) {
        if (MediaRecorder.isTypeSupported(c)) {
          mimeType = c;
          break;
        }
      }

      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 8_000_000
      });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        if (gameRef.current) {
          gameRef.current.onAfterRender = undefined;
        }
        if (gameplayCompRafRef.current !== null) {
          cancelAnimationFrame(gameplayCompRafRef.current);
          gameplayCompRafRef.current = null;
        }
        setIsRecordingGameplay(false);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        if (recordedChunksRef.current.length === 0) return;

        const elapsedMs = Math.max(1000, Math.round(performance.now() - recordingStartTimeRef.current));
        let blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const actualExt = mimeType.includes('mp4') ? 'mp4' : 'webm';
        if (actualExt === 'webm') {
          try {
            blob = await fixWebmDuration(blob, elapsedMs);
          } catch {}
        }

        const activeLang = gameSettingsStore.getSettings().contentLanguage || commentaryEngine.getLanguage();
        const racePrize = generateRacePrize(raceSeed, 1, activeLang);
        const fileName = generateFamousDriversVideoFileName({
          trackName: currentTrackInfo?.name || 'Grand_Prix_Oval',
          ext: actualExt,
          suffix: 'VuaChoiGame',
          seed: raceSeed,
          prizeName: racePrize.slug,
          lang: activeLang
        });

        setLastRecordedBlob(blob);
        setLastRecordedFileName(fileName);

        // Tự động tải xuống máy tính ngay lập tức mà không cần ấn nút tải
        if (autoDownloadGameplay) {
          const downloadUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = downloadUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(downloadUrl);
          }, 250);

          setDownloadedNotification(fileName);
          setTimeout(() => setDownloadedNotification(null), 7000);
        }
      };

      recorder.start(500);
      mediaRecorderRef.current = recorder;
      setIsRecordingGameplay(true);

      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds(prev => prev + 1);
      }, 1000);
    } catch (err) {
      console.warn('Lỗi khởi tạo MediaRecorder cho gameplay:', err);
    }
  }, [autoDownloadGameplay, currentTrackInfo, raceSeed, drawGameplayOverlayHUD]);

  const stopGameplayRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  startGameplayRecordingRef.current = startGameplayRecording;
  stopGameplayRecordingRef.current = stopGameplayRecording;

  const handleManualDownloadCurrentGameplay = () => {
    stopGameplayRecording();
    setTimeout(() => {
      startGameplayRecording();
    }, 400);
  };

  // Format lap time
  const formatTime = (sec: number) => {
    if (sec <= 0) return '--:--.---';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 1000);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
  };

  // RPM Needle Angle (from -120 deg to +120 deg)
  const rpmPercent = Math.min(1, Math.max(0, (telemetry.rpm - 900) / 7600));
  const rpmNeedleDeg = -120 + rpmPercent * 240;

  return (
    <div className="flex flex-col w-full h-full overflow-hidden bg-black select-none text-white font-sans">
      {/* TOP BAR: Responsive 2-row control dock (zero horizontal clipping, never overlaps 3D road/HUD) */}
      <header className="shrink-0 w-full px-3 py-1.5 bg-slate-950/95 border-b border-slate-800/90 flex flex-col gap-1.5 z-20">
        {/* Row 1: Track, Weather, Assist, Recording, Audio, Settings, Mode Switch */}
        <div className="w-full flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* BỘ CHỌN 100 CON ĐƯỜNG ĐUA KHÁC NHAU */}
            <div className="flex items-center bg-slate-900 rounded-lg px-2 py-1 border border-cyan-500/35">
              <Compass className="w-3.5 h-3.5 text-cyan-400 mr-1.5 shrink-0" />
              <span className="text-[10px] text-slate-400 mr-1 font-mono uppercase hidden lg:inline">ĐƯỜNG:</span>
              <select
                value={selectedTrack}
                onChange={(e) => {
                  handleTrackChange(e.target.value);
                  e.currentTarget.blur();
                }}
                className="bg-slate-900 text-cyan-300 text-xs font-semibold rounded px-1.5 py-0.5 border border-slate-700 outline-none max-w-[175px] cursor-pointer"
              >
                {ROAD_LAYOUT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-slate-900 text-slate-200">
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Weather Selector */}
            <div className="flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-800">
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleWeatherChange('SUNNY')}
                title="Trời Nắng"
                className={`p-1 rounded ${weather === 'SUNNY' ? 'bg-amber-500 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleWeatherChange('SUNSET')}
                title="Hoàng Hôn"
                className={`p-1 rounded ${weather === 'SUNSET' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                <Sunset className="w-3.5 h-3.5" />
              </button>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleWeatherChange('NIGHT')}
                title="Ban Đêm (Bật Đèn Pha)"
                className={`p-1 rounded ${weather === 'NIGHT' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleWeatherChange('RAIN')}
                title="Trời Mưa (Giảm Độ Bám)"
                className={`p-1 rounded ${weather === 'RAIN' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                <CloudRain className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Driving Assist */}
            <div className="flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-800">
              <Shield className="w-3.5 h-3.5 text-emerald-400 ml-1 mr-1 shrink-0" />
              {(['BEGINNER', 'SPORT', 'SIMULATION'] as DrivingAssistMode[]).map(mode => (
                <button
                  key={mode}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleAssistChange(mode)}
                  className={`px-2 py-0.5 text-[11px] rounded font-medium whitespace-nowrap ${
                    assistMode === mode ? 'bg-emerald-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {mode === 'BEGINNER' ? 'ABS+TCS' : mode === 'SPORT' ? 'Sport' : 'Mô phỏng'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* GHI HÌNH GAMEPLAY & TỰ ĐỘNG TẢI XUỐNG */}
            <div className="flex items-center gap-1 bg-slate-900 rounded-lg p-0.5 border border-slate-800">
              <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950/60 border border-rose-500/40 text-rose-300 font-mono text-[11px] whitespace-nowrap">
                <span className={`w-1.5 h-1.5 rounded-full bg-rose-500 ${isRecordingGameplay ? 'animate-ping' : ''}`}></span>
                <span>REC {Math.floor(recordingSeconds / 60)}:{(recordingSeconds % 60).toString().padStart(2, '0')}</span>
              </div>

              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAutoDownloadGameplay(prev => !prev)}
                title="Chế độ Tự Động Tải Video Vừa Chơi Xuống Máy"
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold border transition whitespace-nowrap ${
                  autoDownloadGameplay
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
              >
                <Zap className="w-3 h-3" />
                <span>Tự Tải: {autoDownloadGameplay ? 'BẬT' : 'TẮT'}</span>
              </button>

              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleManualDownloadCurrentGameplay}
                title="Tải ngay video bạn vừa lái xe"
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold shadow-sm transition whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                <span>Tải Video</span>
              </button>
            </div>

            {/* Sound Mute, Mic, Lang, Reset */}
            <div className="flex items-center gap-1">
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleToggleMute}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
                title="Âm thanh động cơ (Phím M)"
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
              </button>

              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const next = commentaryEngine.toggle();
                  setIsCommentaryOn(next);
                }}
                className={`p-1.5 rounded-lg border transition ${
                  isCommentaryOn
                    ? 'bg-rose-950/70 border-rose-500/50 text-rose-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                }`}
                title="Bình Luận Viên Đua Xe Song Ngữ (Bật/Tắt)"
              >
                {isCommentaryOn ? <Mic className="w-3.5 h-3.5 text-rose-400" /> : <MicOff className="w-3.5 h-3.5" />}
              </button>

              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const nextLang = commentaryEngine.toggleLanguage();
                  setCommentaryLang(nextLang);
                }}
                className={`px-2 py-1 rounded-lg border text-[11px] font-bold font-mono transition flex items-center gap-1 whitespace-nowrap ${
                  commentaryLang === 'en'
                    ? 'bg-sky-950/80 border-sky-500/50 text-sky-300'
                    : 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                }`}
                title="Chuyển đổi ngôn ngữ bình luận viên: Tiếng Việt / English"
              >
                <Globe className="w-3 h-3" />
                <span>{commentaryLang === 'en' ? 'EN' : 'VI'}</span>
              </button>

              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleResetCar}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
                title="Đặt lại xe (Phím R)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsGameSettingsOpen(true)}
              title="Cài Đặt Game: Tên Game, Kênh YouTube, Lời Kêu Gọi Subscribe & Ngôn ngữ"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-600/35 to-fuchsia-600/35 hover:from-cyan-500/45 hover:to-fuchsia-500/45 border border-cyan-400/60 text-[11px] font-bold text-cyan-100 transition cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 text-cyan-300" />
              <span>Cài Đặt Game</span>
            </button>

            {onBackToLauncher && (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={onBackToLauncher}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-[11px] font-semibold border border-slate-700 text-slate-300 whitespace-nowrap"
              >
                &larr; Launcher
              </button>
            )}

            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={onSwitchToVideoFactory}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold border border-slate-700 text-slate-200 whitespace-nowrap"
            >
              Studio Kép (Đua Xe + GTA) &rarr;
            </button>
          </div>
        </div>

        {/* Row 2: All 10 Camera Modes (fully visible, wrapping cleanly) + Quick Panels */}
        <div className="w-full flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1 bg-slate-900/90 rounded-lg p-1 border border-slate-800">
            <Camera className="w-3.5 h-3.5 text-cyan-400 ml-1 mr-0.5 shrink-0" />
            {(
              [
                { id: 'CHASE', label: '🏎️ Bám đuôi' },
                { id: 'DRONE', label: '🛸 Drone' },
                { id: 'HELICOPTER', label: '🚁 Trực thăng' },
                { id: 'OVERHEAD', label: '🌐 Toàn cảnh' },
                { id: 'HOOD', label: '🏎️ Capo' },
                { id: 'COCKPIT', label: '🚘 Khoang lái' },
                { id: 'BUMPER', label: '💨 Cản trước' },
                { id: 'TRACKSIDE', label: '📹 Ven đường' },
                { id: 'FIXED_ROADSIDE_30', label: '📌 Cố định 30°' },
                { id: 'HEAD_ON', label: '🎯 Đón đầu' },
                { id: 'CINEMATIC', label: '🎬 360°' }
              ] as { id: PlayerCameraType; label: string }[]
            ).map(cam => (
              <button
                key={cam.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleCameraChange(cam.id)}
                className={`px-2 py-0.5 text-[11px] rounded font-medium whitespace-nowrap transition ${
                  cameraMode === cam.id ? 'bg-cyan-600 text-white font-bold shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowF3Overlay(prev => !prev)}
              className={`px-2 py-1 text-[11px] rounded-lg font-mono border transition flex items-center gap-1 whitespace-nowrap ${
                showF3Overlay
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="w-3 h-3" />
              <span>F3 FPS</span>
            </button>

            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowControlsHelp(prev => !prev)}
              className="px-2 py-1 text-[11px] rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1 whitespace-nowrap"
            >
              <HelpCircle className="w-3 h-3 text-sky-400" />
              <span>Phím (F1)</span>
            </button>

            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowBackgroundModal(prev => !prev)}
              title="Chèn ảnh bình thường làm ảnh nền cho game (Phím B)"
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                customBgUrl
                  ? 'bg-purple-950/70 border-purple-400 text-purple-300'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <ImageIcon className="w-3 h-3 text-purple-400" />
              <span>{customBgUrl ? 'Ảnh Nền (Bật)' : 'Ảnh Nền'}</span>
            </button>

            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowGridOverlay(prev => !prev)}
              title="Xem bảng danh sách tất cả tay đua (Phím G)"
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                showGridOverlay
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <ListOrdered className="w-3 h-3 text-amber-400" />
              <span>DS Tay Đua (12)</span>
            </button>
          </div>
        </div>
      </header>

      {/* 3D CANVAS VIEWPORT AREA */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden">
        <canvas
          ref={canvasRef}
          className="w-full h-full block cursor-crosshair"
          onClick={() => audioEngine.init()}
        />

        {/* TOP CENTER STACK: Telemetry Pill + Prize Banner + Live Subtitle (Zero vertical collisions!) */}
        <div className="absolute top-1.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1 pointer-events-none max-w-[calc(100vw-26rem)]">
          {/* PRIMARY RACING TELEMETRY HUD */}
          <div className="pointer-events-auto flex items-center gap-2.5 bg-black/85 backdrop-blur-md px-3.5 py-1.5 rounded-2xl border border-slate-700/80 shadow-xl">
            {/* TÊN TAY ĐUA */}
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full overflow-hidden border border-amber-400/80 bg-gradient-to-br from-amber-500 via-rose-600 to-indigo-700 flex items-center justify-center shrink-0 shadow">
                <span className="text-[9px] font-black tracking-tighter text-white">CR7</span>
              </div>
              <div className="flex flex-col text-left">
                <div className="flex items-center gap-1">
                  <span className="text-[8.5px] text-amber-400 font-mono font-bold uppercase tracking-wider">TAY ĐUA</span>
                  <button
                    onClick={() => setIsEditingDriver(prev => !prev)}
                    className="text-slate-400 hover:text-white transition"
                    title="Đổi tên tay đua"
                  >
                    <Edit2 className="w-2.5 h-2.5 text-slate-400 hover:text-amber-300" />
                  </button>
                </div>
                {isEditingDriver ? (
                  <div className="flex items-center gap-1 mt-0.5">
                    <input
                      type="text"
                      value={driverInput}
                      onChange={(e) => setDriverInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setDriverName(driverInput.trim() || 'Cristiano Ronaldo');
                          setIsEditingDriver(false);
                        }
                      }}
                      className="bg-slate-800 text-amber-300 text-xs font-black px-1.5 py-0.5 rounded border border-amber-400/50 outline-none w-28"
                      autoFocus
                    />
                    <button
                      onClick={() => {
                        setDriverName(driverInput.trim() || 'Cristiano Ronaldo');
                        setIsEditingDriver(false);
                      }}
                      className="p-1 rounded bg-amber-500 text-black text-[10px] font-bold hover:bg-amber-400"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <span
                    onClick={() => setIsEditingDriver(true)}
                    className="text-xs font-black text-amber-300 tracking-wide font-sans cursor-pointer hover:underline whitespace-nowrap"
                    title="Bấm để chỉnh sửa tên tay đua"
                  >
                    {driverName}
                  </span>
                )}
              </div>
            </div>

            <div className="w-px h-7 bg-slate-800"></div>

            {/* TỐC ĐỘ KM/H */}
            <div className="flex items-baseline gap-1 bg-slate-950/85 px-2.5 py-0.5 rounded-xl border border-slate-800">
              <span className="text-2xl font-black font-mono text-white italic tracking-tight">
                {telemetry.speedKmh}
              </span>
              <span className="text-[10px] font-black font-mono text-cyan-400">KM/H</span>
            </div>

            <div className="w-px h-7 bg-slate-800 hidden md:block"></div>

            {/* CHẾ ĐỘ TỐC ĐỘ GAME (SPEED BOOST MULTIPLIER) */}
            <div className="hidden md:flex items-center gap-1 bg-slate-950/90 p-0.5 rounded-lg border border-slate-800">
              {[
                { val: 1.0, label: '1.0X', cls: 'bg-blue-600 text-white' },
                { val: 1.5, label: '⚡1.5X', cls: 'bg-amber-500 text-black' },
                { val: 2.0, label: '🚀2.0X', cls: 'bg-gradient-to-r from-red-600 to-pink-600 text-white' },
                { val: 2.5, label: '🔥2.5X', cls: 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white' },
                { val: 3.0, label: '⚡3.0X', cls: 'bg-gradient-to-r from-yellow-400 to-amber-500 text-black' }
              ].map(sp => (
                <button
                  key={sp.val}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setSpeedMultiplier(sp.val);
                    if (gameRef.current) gameRef.current.speedMultiplier = sp.val;
                  }}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-black transition cursor-pointer whitespace-nowrap ${
                    speedMultiplier === sp.val
                      ? `${sp.cls} shadow`
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>

            <div className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/40 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="text-[11px] font-black font-mono text-emerald-300">{perf.fps} FPS</span>
            </div>
          </div>

          {/* DÒNG THÔNG BÁO GIẢI THƯỞNG & Ý NGHĨA CUỘC ĐUA (Lên trên 1 chút ngay dưới HUD chính) */}
          <RacePrizeTicker seed={raceSeed} instanceId={1} />

          {/* PHỤ ĐỀ TỪNG CHỮ 1 CỰC GỌN KHÔNG CHE XE */}
          <BroadcastCommentaryTicker />

          {/* WRONG WAY WARNING */}
          {telemetry.isWrongWay && (
            <div className="bg-rose-600/90 text-white font-black px-5 py-1.5 rounded-xl text-sm tracking-widest border-2 border-white animate-bounce">
              ⚠️ ĐI NGƯỢC CHIỀU - QUAY ĐẦU LẠI!
            </div>
          )}
        </div>

        {/* TOP RIGHT STACK: LAP & TIMING HUD + FIXED YOUTUBE BRANDING CARD (Zero collision!) */}
        <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2 pointer-events-none font-mono">
          <div className="flex items-center gap-2 bg-black/75 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-slate-800">
            <div className="text-right">
              <span className="text-[9px] text-slate-400 uppercase tracking-wider block">Vị Trí</span>
              <span className="text-2xl font-black text-amber-400 italic">P{telemetry.rank}</span>
              <span className="text-[11px] text-slate-400">/12</span>
            </div>
            <div className="w-px h-7 bg-slate-700 mx-1"></div>
            <div className="text-right">
              <span className="text-[9px] text-slate-400 uppercase tracking-wider block">Vòng đua</span>
              <span className="text-2xl font-black text-white italic">{Math.min(3, telemetry.lap)}</span>
              <span className="text-[11px] text-slate-400">/3</span>
            </div>
          </div>

          <div className="bg-black/75 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-800 text-[11px] text-right space-y-0.5 w-40">
            <div className="flex justify-between">
              <span className="text-slate-400">Hiện tại:</span>
              <span className="text-white font-bold">{formatTime(telemetry.currentLapTime)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Nhanh nhất:</span>
              <span className="text-emerald-400 font-bold">{formatTime(telemetry.bestLapTime)}</span>
            </div>
          </div>

          {/* LOGO KÊNH YOUTUBE THANH MẢNH & TÊN GAME CỐ ĐỊNH BÊN GÓC PHẢI (HẠ NHẸ XUỐNG) */}
          <ElectricYoutubeAdOverlay className="pointer-events-auto mt-2.5" />
        </div>

        {/* DÒNG ĐĂNG KÝ KÊNH & BẤM CHUÔNG ỦNG HỘ: HIỆN NGẮN ~6S GÓC PHẢI BÊN DƯỚI */}
        <BottomSubscribeBanner
          progressRatio={((Math.min(3, telemetry.lap) - 1) + telemetry.lapProgress) / 3}
          forceVisible={
            ((Math.min(3, telemetry.lap) - 1) + telemetry.lapProgress) / 3 < 0.44 &&
            isRecordingGameplay &&
            recordingSeconds >= 20 &&
            recordingSeconds <= 26
          }
          className="absolute bottom-4 right-4 z-30 max-w-[46vw] justify-end"
        />

        {/* TOAST THÔNG BÁO TỰ ĐỘNG TẢI XUỐNG THÀNH CÔNG */}
        {downloadedNotification && (
          <div className="absolute top-20 left-1/2 -translate-x-1/2 bg-emerald-950/95 border-2 border-emerald-400/80 rounded-2xl px-5 py-3 shadow-[0_10px_35px_rgba(0,0,0,0.9)] z-50 flex items-center gap-3 backdrop-blur-md animate-bounce">
            <Check className="w-6 h-6 text-emerald-300 shrink-0" />
            <div className="text-left font-sans">
              <div className="text-xs font-black text-white uppercase tracking-wide flex items-center gap-1.5">
                <span>⚡ ĐÃ TỰ ĐỘNG TẢI XUỐNG VIDEO VỪA CHƠI XONG!</span>
              </div>
              <div className="text-[10px] text-emerald-200 font-mono truncate max-w-lg">
                {downloadedNotification}
              </div>
            </div>
          </div>
        )}

        {/* TOP LEFT: STARTING GRID during countdown, MINI-MAP during race (never collide!) */}
        {countdown > 0 && countdown <= 3 ? (
          <div className="absolute top-3 left-3 w-72 max-h-[calc(100%-6.5rem)] overflow-y-auto bg-slate-950/92 backdrop-blur-md rounded-xl p-2.5 border border-cyan-500/50 shadow-[0_0_25px_rgba(6,182,212,0.22)] z-20 font-sans pointer-events-auto custom-scrollbar">
            <div className="border-b border-cyan-500/30 pb-1.5 mb-2 flex items-center justify-between sticky top-0 bg-slate-950/95 z-10 pt-0.5">
              <div>
                <div className="flex items-center gap-1.5 text-[9px] font-mono font-bold text-cyan-400 uppercase tracking-wider">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
                  FULL STARTING GRID
                </div>
                <h3 className="text-xs font-black text-white uppercase tracking-wide">
                  12 Tay Đua Xuất Phát
                </h3>
              </div>
              <span className="text-[9px] font-mono text-cyan-300 font-bold bg-cyan-950/80 border border-cyan-500/40 px-2 py-0.5 rounded-full">
                12 SIÊU XE
              </span>
            </div>

            <div className="flex flex-col gap-1">
              {FULL_STARTING_GRID_DRIVERS.map(driver => (
                <div
                  key={driver.name}
                  className={`flex items-center justify-between border rounded-lg px-2 py-1 transition ${
                    driver.isPlayer
                      ? 'bg-rose-950/60 border-rose-500/60 shadow-sm'
                      : 'bg-slate-900/80 border-slate-800/80'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <span className={`w-5 h-4 rounded font-mono font-bold text-[9px] flex items-center justify-center shrink-0 ${
                      driver.rank === 1 ? 'bg-amber-500 text-black' :
                      driver.rank === 2 ? 'bg-slate-300 text-black' :
                      driver.rank === 3 ? 'bg-amber-700 text-white' :
                      'bg-slate-800 text-slate-300'
                    }`}>
                      P{driver.rank}
                    </span>
                    <span className="w-1.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: driver.color }} />
                    <div className="truncate text-left">
                      <div className="text-[10px] font-bold text-white uppercase tracking-tight truncate flex items-center gap-1">
                        <span>{driver.name}</span>
                        {driver.isPlayer && (
                          <span className="text-[7px] bg-rose-600 text-white font-black px-1 rounded">BẠN</span>
                        )}
                      </div>
                      <div className="text-[8px] text-slate-400 truncate">{driver.team}</div>
                    </div>
                  </div>
                  <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                    driver.type === 'HYPER'
                      ? 'text-amber-400 bg-amber-950/50 border-amber-500/30'
                      : 'text-cyan-400 bg-cyan-950/50 border-cyan-500/30'
                  }`}>
                    {driver.type}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="absolute top-3 left-3 pointer-events-none z-10">
            <div className="w-32 h-32 rounded-2xl bg-black/75 backdrop-blur-md border border-slate-800 p-2 relative flex items-center justify-center">
              <svg className="w-full h-full" viewBox="-180 -150 380 300">
                <path
                  d="M 0 -120 Q 90 -130 160 -60 Q 180 40 120 110 Q 40 140 -60 120 Q -140 60 -170 -40 Z"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M 0 -120 Q 90 -130 160 -60 Q 180 40 120 110 Q 40 140 -60 120 Q -140 60 -170 -40 Z"
                  fill="none"
                  stroke="#64748b"
                  strokeWidth="4"
                  strokeDasharray="4 4"
                />
                <circle
                  cx={Math.sin(telemetry.lapProgress * Math.PI * 2) * 110}
                  cy={-Math.cos(telemetry.lapProgress * Math.PI * 2) * 90}
                  r="7"
                  fill="#3b82f6"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              </svg>
              <span className="absolute bottom-1 text-[8px] text-slate-400 font-mono">BẢN ĐỒ</span>
            </div>
          </div>
        )}

        {/* COUNTDOWN 3-2-1-GO (Shifted cleanly above bottom tachometer!) */}
        {countdown > 0 && countdown <= 3 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pb-44 pointer-events-none z-25">
            <div className="flex gap-3 mb-2">
              <div className={`w-6 h-6 rounded-full border-2 border-white ${countdown === 3 ? 'bg-rose-500 shadow-lg shadow-rose-500/80 animate-ping' : 'bg-rose-900/50'}`}></div>
              <div className={`w-6 h-6 rounded-full border-2 border-white ${countdown === 2 ? 'bg-amber-500 shadow-lg shadow-amber-500/80 animate-ping' : 'bg-amber-900/50'}`}></div>
              <div className={`w-6 h-6 rounded-full border-2 border-white ${countdown === 1 ? 'bg-emerald-500 shadow-lg shadow-emerald-500/80 animate-ping' : 'bg-emerald-900/50'}`}></div>
            </div>
            <div className="text-7xl font-black italic tracking-tighter text-amber-400 drop-shadow-[0_10px_20px_rgba(0,0,0,0.85)] leading-none">
              {countdown}
            </div>
            <div className="text-xs font-bold tracking-widest text-slate-200 uppercase mt-1.5 bg-black/60 px-3 py-1 rounded-full border border-slate-700/70">
              Nhấn W hoặc Mũi tên Lên để ga trước!
            </div>
          </div>
        )}

        {/* FINISH BANNER */}
        {isFinished && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-auto z-30">
            <div className="p-8 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col items-center max-w-lg text-center">
              <Trophy className="w-16 h-16 text-amber-400 mb-2 animate-bounce" />
              <h2 className="text-3xl font-black italic text-white mb-1">HOÀN THÀNH CUỘC ĐUA!</h2>
              <p className="text-slate-400 text-sm mb-4">Vị trí cán đích: #{telemetry.rank} / 12</p>

              <div className="w-full bg-slate-950 p-4 rounded-xl mb-4 text-left font-mono text-xs space-y-1.5 border border-slate-800">
                <div className="flex justify-between">
                  <span className="text-slate-400">Vòng nhanh nhất:</span>
                  <span className="text-emerald-400 font-bold">{formatTime(telemetry.bestLapTime)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Vòng cuối:</span>
                  <span className="text-slate-200">{formatTime(telemetry.lastLapTime)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Tốc độ tối đa:</span>
                  <span className="text-blue-400 font-bold">520+ km/h</span>
                </div>
              </div>

              <div className="w-full bg-blue-950/50 border border-blue-500/40 rounded-xl p-3 mb-4 text-left font-sans">
                <div className="flex items-center gap-2 text-xs font-bold text-cyan-300 mb-1">
                  <Video className="w-4 h-4" />
                  <span>VIDEO GAMEPLAY VỪA CHƠI:</span>
                </div>
                <div className="text-[11px] font-bold text-amber-300 mb-1">
                  🏆 {generateRacePrize(raceSeed, 1, commentaryLang).videoTitle}
                </div>
                <div className="text-[10.5px] font-mono text-slate-300 break-all bg-black/60 p-2 rounded border border-slate-800">
                  {lastRecordedFileName || generateFamousDriversVideoFileName({
                    trackName: currentTrackInfo?.name || 'Grand_Prix_Oval',
                    ext: 'mp4',
                    suffix: 'VuaChoiGame',
                    seed: raceSeed,
                    prizeName: generateRacePrize(raceSeed, 1, commentaryLang).slug,
                    lang: commentaryLang
                  })}
                </div>
                <div className="flex items-center justify-between mt-2 pt-1 border-t border-blue-500/20 text-[11px]">
                  <span className="text-slate-400">
                    {autoDownloadGameplay ? '⚡ Đã tự động tải xuống máy!' : 'Chế độ tải thủ công'}
                  </span>
                  {lastRecordedBlob && (
                    <button
                      onClick={() => {
                        const url = URL.createObjectURL(lastRecordedBlob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = lastRecordedFileName || 'gameplay_dua_xe.mp4';
                        document.body.appendChild(a);
                        a.click();
                        setTimeout(() => {
                          document.body.removeChild(a);
                          URL.revokeObjectURL(url);
                        }, 200);
                      }}
                      className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[10.5px] flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" /> Tải Lại Video Này
                    </button>
                  )}
                </div>
              </div>

              <button
                onClick={() => {
                  setIsFinished(false);
                  setRaceSeed(Math.floor(100000 + Math.random() * 899999));
                  gameRef.current?.resetCar();
                  if (gameRef.current) {
                    gameRef.current.playerLap = 1;
                    gameRef.current.raceState = 'COUNTDOWN';
                    gameRef.current.countdownTimer = 3.9;
                  }
                }}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 font-bold tracking-wide"
              >
                ĐUA LẠI CHẶNG MỚI
              </button>
            </div>
          </div>
        )}

        {/* F3 PERFORMANCE OVERLAY (Non-overlapping bottom-right position) */}
        {showF3Overlay && (
          <div className="absolute bottom-20 right-3 bg-slate-950/92 backdrop-blur-md border border-slate-700/80 rounded-xl p-3 text-[11px] font-mono pointer-events-auto z-30 w-72 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 mb-2">
              <span className="font-bold text-amber-400 flex items-center gap-1">
                <Activity className="w-3.5 h-3.5" /> F3 PERFORMANCE PROFILER
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                perf.bottleneck === 'BALANCED' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700' : 'bg-rose-950 text-rose-300 border border-rose-700'
              }`}>
                {perf.bottleneck}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">FPS / Frame Time:</span>
                <span className="text-white font-bold">{perf.fps} FPS ({perf.avgFrameTimeMs} ms)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">1% Low / 0.1% Low:</span>
                <span className="text-amber-300">{perf.onePercentLowFps} / {perf.zeroPointOnePercentLowFps} FPS</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Game Thread CPU:</span>
                <span className="text-sky-300">{perf.gameThreadMs} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Render Thread GPU:</span>
                <span className="text-indigo-300">{perf.renderThreadMs} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Draw Calls / Tris:</span>
                <span className="text-slate-300">{perf.drawCalls} calls / {perf.triangles.toLocaleString()}</span>
              </div>
            </div>

            <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400">Giới hạn FPS:</span>
                <span className="text-[10px] text-emerald-400 font-bold">
                  {fpsMode === 'uncapped' ? 'KHÔNG GIỚI HẠN (≥250 FPS)' : fpsMode === '250' ? '250 FPS' : fpsMode === '120' ? '120 FPS' : 'VSync'}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {([
                  { id: 'uncapped', label: 'MAX', cap: 0, vsync: false },
                  { id: '250', label: '250', cap: 250, vsync: false },
                  { id: '120', label: '120', cap: 120, vsync: false },
                  { id: 'vsync', label: 'VSync', cap: 0, vsync: true },
                ] as const).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setFpsMode(m.id);
                      gameRef.current?.setFpsMode(m.cap, m.vsync);
                    }}
                    className={`rounded py-1 text-[10px] font-bold border transition ${
                      fpsMode === m.id
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

      {/* F1 CONTROLS HELP MODAL */}
      {showControlsHelp && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto z-40">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-3 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-blue-400" />
              Hướng Dẫn Phím Điều Khiển Xe
            </h3>
            <div className="space-y-2 text-sm text-slate-300">
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Tăng ga:</span>
                <span className="font-mono text-white font-bold">W hoặc Phím Mũi Tên Lên</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Phanh / Lùi:</span>
                <span className="font-mono text-white font-bold">S hoặc Phím Mũi Tên Xuống</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Đánh lái Trái / Phải:</span>
                <span className="font-mono text-white font-bold">A / D hoặc Mũi Tên Trái / Phải</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Phanh tay (Drift):</span>
                <span className="font-mono text-white font-bold">Phím Space</span>
              </div>
              <div className="flex justify-between bg-amber-950/40 border border-amber-500/30 p-2 rounded">
                <span className="text-amber-300 font-bold flex items-center gap-1">
                  <span>⚡ Nitro Boost (Bứt Tốc Xé Gió):</span>
                </span>
                <span className="font-mono text-amber-300 font-black">Phím Shift</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Đổi góc camera:</span>
                <span className="font-mono text-white font-bold">Phím C</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Đặt lại xe:</span>
                <span className="font-mono text-white font-bold">Phím R</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Bật/Tắt âm thanh:</span>
                <span className="font-mono text-white font-bold">Phím M</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Bảng danh sách 12 tay đua:</span>
                <span className="font-mono text-white font-bold">Phím G</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded text-purple-300 border border-purple-500/30">
                <span>Chèn ảnh nền tùy chọn (JPG/PNG):</span>
                <span className="font-mono text-white font-bold">Phím B</span>
              </div>
              <div className="flex justify-between bg-slate-800/60 p-2 rounded">
                <span>Bảng hiệu năng F3:</span>
                <span className="font-mono text-white font-bold">Phím F3</span>
              </div>
            </div>
            <button
              onClick={() => setShowControlsHelp(false)}
              className="mt-4 w-full py-2.5 bg-blue-600 hover:bg-blue-500 rounded-xl font-bold text-white text-sm"
            >
              ĐÃ HIỂU & ĐÓNG
            </button>
          </div>
        </div>
      )}

      {/* BẢNG DANH SÁCH ĐẦY ĐỦ 12 TAY ĐUA (MODAL KHI BẤM PHÍM G HOẶC NÚT DS TAY ĐUA) */}
      {showGridOverlay && (
        <div className="absolute inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center pointer-events-auto z-40 p-4">
          <div className="bg-slate-950 border border-cyan-500/50 rounded-2xl p-6 max-w-2xl w-full shadow-[0_0_50px_rgba(6,182,212,0.3)] animate-fade-in font-sans flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-cyan-500/30 pb-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-950 border border-cyan-500/50 flex items-center justify-center text-cyan-400 font-bold">
                  <ListOrdered className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span>Bảng Danh Sách 12 Tay Đua Xuất Phát</span>
                    <span className="text-[10px] bg-cyan-950 text-cyan-300 px-2 py-0.5 rounded border border-cyan-500/40">
                      STARTING GRID
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Toàn bộ 12 siêu sao huyền thoại tranh tài trên đường đua - Bấm phím G hoặc nút Đóng để tắt
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowGridOverlay(false)}
                className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition border border-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 overflow-y-auto pr-1 custom-scrollbar">
              {FULL_STARTING_GRID_DRIVERS.map(driver => (
                <div
                  key={driver.name}
                  className={`flex items-center justify-between p-2.5 rounded-xl border transition ${
                    driver.isPlayer
                      ? 'bg-rose-950/70 border-rose-500/80 shadow-lg shadow-rose-950/40'
                      : 'bg-slate-900/90 border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span className={`w-7 h-7 rounded-lg font-mono font-black text-xs flex items-center justify-center shrink-0 shadow-sm ${
                      driver.rank === 1 ? 'bg-amber-500 text-black' :
                      driver.rank === 2 ? 'bg-slate-300 text-black' :
                      driver.rank === 3 ? 'bg-amber-700 text-white' :
                      'bg-slate-800 text-slate-300'
                    }`}>
                      P{driver.rank}
                    </span>
                    <span className="w-2 h-7 rounded-full shrink-0" style={{ backgroundColor: driver.color }} />
                    <div className="truncate text-left">
                      <div className="text-xs font-black text-white uppercase tracking-tight truncate flex items-center gap-1.5">
                        <span>{driver.name}</span>
                        {driver.isPlayer && (
                          <span className="text-[8px] bg-rose-600 text-white font-black px-1.5 py-0.5 rounded-full">BẠN LÁI</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">{driver.team}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`text-[8.5px] font-mono font-bold px-2 py-0.5 rounded border block ${
                      driver.type === 'HYPER'
                        ? 'text-amber-400 bg-amber-950/60 border-amber-500/40'
                        : 'text-cyan-400 bg-cyan-950/60 border-cyan-500/40'
                    }`}>
                      {driver.type} CAR
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>* Tên video xuất ra chuẩn 5 tay đua nổi tiếng nhất</span>
              <button
                onClick={() => setShowGridOverlay(false)}
                className="px-5 py-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold rounded-xl shadow-lg transition"
              >
                ĐÓNG BẢNG DANH SÁCH (G)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CHÈN ẢNH BÌNH THƯỜNG LÀM ẢNH NỀN CHO GAME (PHÍM B) */}
      {showBackgroundModal && (
        <div className="absolute inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center pointer-events-auto z-50 p-4">
          <div className="bg-slate-950 border border-purple-500/50 rounded-2xl p-6 max-w-2xl w-full shadow-[0_0_60px_rgba(168,85,247,0.3)] animate-fade-in font-sans flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-purple-500/30 pb-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-950 border border-purple-500/50 flex items-center justify-center text-purple-400 font-bold shadow-lg">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span>Chèn Ảnh Nền Cho Game</span>
                    <span className="text-[10px] bg-purple-950 text-purple-300 px-2 py-0.5 rounded border border-purple-500/40">
                      CUSTOM BACKGROUND
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Tải ảnh bình thường từ máy tính (JPG/PNG/WebP) hoặc chọn phông nền mẫu 3D
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowBackgroundModal(false)}
                className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition border border-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Notification message */}
            {bgStatusMessage && (
              <div className="mb-3 p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-500/60 text-emerald-300 text-xs font-semibold flex items-center gap-2 animate-fade-in">
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{bgStatusMessage}</span>
              </div>
            )}

            {/* Status & Active Background info */}
            <div className="mb-4 p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 truncate">
                <span className="text-xs text-slate-400">Trạng thái:</span>
                <span className={`text-xs font-bold px-2 py-0.5 rounded border ${
                  customBgUrl
                    ? 'bg-purple-950 text-purple-300 border-purple-500/40'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}>
                  {customBgName || 'Bầu trời 3D mặc định'}
                </span>
              </div>
              {customBgUrl && (
                <button
                  onClick={handleResetBackground}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-rose-300 bg-rose-950/60 border border-rose-500/40 hover:bg-rose-900 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Khôi phục mặc định</span>
                </button>
              )}
            </div>

            {/* Projection Mode Selector: 360 vs Backdrop */}
            <div className="mb-4">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block mb-1.5">
                Chế độ hiển thị ảnh trong không gian 3D:
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleBgModeChange('360')}
                  className={`p-2.5 rounded-xl border text-left transition flex items-center gap-2.5 ${
                    customBgMode === '360'
                      ? 'bg-purple-950/60 border-purple-400 text-white shadow-sm'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">🌍 Bầu Trời 3D 360° (Khuyên dùng)</div>
                    <div className="text-[10px] text-slate-400">Bọc quanh trường đua, camera lia hướng nào cũng thấy ảnh</div>
                  </div>
                </button>

                <button
                  onClick={() => handleBgModeChange('BACKDROP')}
                  className={`p-2.5 rounded-xl border text-left transition flex items-center gap-2.5 ${
                    customBgMode === 'BACKDROP'
                      ? 'bg-purple-950/60 border-purple-400 text-white shadow-sm'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <Layers className="w-4 h-4 text-purple-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">🖼️ Phông Nền Phẳng 2D (Backdrop)</div>
                    <div className="text-[10px] text-slate-400">Ảnh tĩnh cố định làm phông nền sau màn hình canvas</div>
                  </div>
                </button>
              </div>
            </div>

            {/* Main Content Scrollable */}
            <div className="space-y-4 overflow-y-auto pr-1 custom-scrollbar flex-1">
              {/* Option 1: Upload from computer */}
              <div className="p-4 rounded-xl bg-slate-900/80 border border-dashed border-purple-500/40 hover:border-purple-400 transition text-center">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded-xl bg-purple-900/50 border border-purple-500/40 flex items-center justify-center text-purple-300">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">Tải ảnh bất kỳ từ máy tính của bạn</div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Hỗ trợ mọi định dạng: JPG, PNG, WebP, GIF, ảnh chụp, ảnh phong cảnh...
                    </div>
                  </div>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-2 px-5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-black shadow-lg transition flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    <span>CHỌN FILE ẢNH TỪ MÁY TÍNH</span>
                  </button>
                </div>
              </div>

              {/* Option 2: Enter URL */}
              <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
                <label className="text-xs font-bold text-slate-300 block mb-1.5 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Hoặc dán đường link ảnh từ Internet (URL):</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://example.com/background.jpg"
                    className="flex-1 bg-black/80 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 font-mono"
                  />
                  <button
                    onClick={handleApplyUrl}
                    className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-purple-300 hover:text-white border border-purple-500/30 text-xs font-bold transition shrink-0"
                  >
                    Áp Dụng
                  </button>
                </div>
              </div>

              {/* Option 3: Presets */}
              <div>
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block mb-2 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Bộ Sưu Tập Phông Nền Tuyệt Đẹp Có Sẵn (Tải tức thì 1-Click):</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PRESET_WALLPAPERS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => handleSelectPreset(preset)}
                      className={`p-3 rounded-xl border text-left transition flex flex-col justify-between group ${
                        customBgName === preset.name
                          ? 'bg-purple-950/80 border-purple-400 shadow-md shadow-purple-950/50'
                          : 'bg-slate-900/90 border-slate-800 hover:border-purple-500/60 hover:bg-slate-800/90'
                      }`}
                    >
                      <div className="text-xs font-bold text-white group-hover:text-purple-300 transition">
                        {preset.name}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                        {preset.description}
                      </div>
                      <div className="mt-2 text-[9px] font-mono font-bold text-cyan-400 flex items-center justify-between">
                        <span>{preset.category}</span>
                        <span className="text-purple-300 group-hover:underline">Bấm để dùng →</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">* Bấm phím B hoặc nút X để đóng bảng này</span>
              <button
                onClick={() => setShowBackgroundModal(false)}
                className="px-5 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold rounded-xl shadow-lg transition text-xs"
              >
                XONG & TRỞ LẠI GAME (B)
              </button>
            </div>
          </div>
        </div>
      )}

        {/* BOTTOM LEFT: OFFICIAL RACING BROADCAST DRIVER & SPEED HUD CARD */}
        <div className="absolute bottom-4 left-4 pointer-events-none z-10 hidden lg:flex flex-col gap-2">
          <div className="bg-black/85 backdrop-blur-md p-2.5 rounded-2xl border border-slate-700/90 shadow-2xl flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl overflow-hidden border-2 border-amber-400 shadow-lg flex items-center justify-center bg-gradient-to-br from-amber-500 via-rose-600 to-indigo-700 shrink-0">
              <span className="text-xs font-black tracking-tighter text-white">CR7</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[8.5px] font-mono font-bold text-slate-400 uppercase tracking-widest">TAY ĐUA</span>
              <span className="text-sm font-black text-amber-300 font-sans tracking-wide leading-tight">{driverName}</span>
              <span className="text-[9.5px] text-cyan-400 font-mono font-semibold">
                {telemetry.aiMode && telemetry.aiMode !== 'MANUAL'
                  ? `AI 3.0 · ${telemetry.aiMode} (${telemetry.aiConfidence ?? 95}%)`
                  : 'Apex Racing Series'}
              </span>
            </div>
            <div className="w-px h-8 bg-slate-800 mx-0.5"></div>
            <div className="flex flex-col items-end">
              <span className="text-[8.5px] font-mono font-bold text-slate-400 uppercase">TỐC ĐỘ</span>
              <div className="flex items-baseline gap-1">
                <span className="text-xl font-black font-mono text-white italic tracking-tight">{telemetry.speedKmh}</span>
                <span className="text-[9.5px] font-black font-mono text-cyan-400">KM/H</span>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM HUD: PROFESSIONAL RACING CLUSTER & TACHOMETER */}
        <div className="absolute bottom-11 left-1/2 -translate-x-1/2 pointer-events-none z-10 flex items-end gap-4">
          {/* Driving Assist Badges */}
          <div className="flex flex-col gap-1 pb-2">
            <div className={`px-2 py-0.5 rounded text-[9.5px] font-bold font-mono tracking-wider border ${
              telemetry.isAbsActive ? 'bg-amber-500 text-black border-white animate-pulse' : 'bg-black/55 text-slate-500 border-slate-800'
            }`}>
              ABS
            </div>
            <div className={`px-2 py-0.5 rounded text-[9.5px] font-bold font-mono tracking-wider border ${
              telemetry.isTcsActive ? 'bg-emerald-500 text-black border-white animate-pulse' : 'bg-black/55 text-slate-500 border-slate-800'
            }`}>
              TCS
            </div>
            <div className={`px-2 py-0.5 rounded text-[9.5px] font-bold font-mono tracking-wider border ${
              telemetry.isDrifting ? 'bg-rose-500 text-white border-white animate-bounce' : 'bg-black/55 text-slate-500 border-slate-800'
            }`}>
              DRIFT
            </div>
          </div>

          {/* Professional Analog / Digital Tachometer Gauge */}
          <div className="relative w-44 h-44 sm:w-48 sm:h-48 rounded-full bg-gradient-to-b from-slate-900/90 to-black/90 backdrop-blur-xl border-2 border-slate-700 shadow-2xl flex flex-col items-center justify-center">
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 200 200">
              <circle
                cx="100"
                cy="100"
                r="80"
                fill="none"
                stroke="#334155"
                strokeWidth="6"
                strokeDasharray="360 120"
                strokeDashoffset="120"
              />
              <circle
                cx="100"
                cy="100"
                r="80"
                fill="none"
                stroke={telemetry.rpm > 7000 ? '#ef4444' : '#3b82f6'}
                strokeWidth="6"
                strokeDasharray={`${rpmPercent * 335} 400`}
                strokeDashoffset="120"
                className="transition-all duration-75"
              />
            </svg>

            <div
              className="absolute w-1 h-16 bg-rose-500 origin-bottom rounded-full shadow-lg shadow-rose-500/80 transition-transform duration-75"
              style={{
                bottom: '50%',
                transform: `rotate(${rpmNeedleDeg}deg)`
              }}
            />

            <div className="w-4 h-4 rounded-full bg-slate-300 border-2 border-slate-800 z-10"></div>

            <div className="flex flex-col items-center mt-2 z-10 font-mono">
              <div className="text-2xl font-black italic text-amber-400 drop-shadow">
                {telemetry.gear === 0 ? 'R' : telemetry.gear}
              </div>
              <div className="text-3xl font-black text-white italic tracking-tighter leading-none mt-0.5">
                {telemetry.speedKmh}
              </div>
              <div className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">
                KM/H
              </div>
              <div className="text-[10px] text-blue-400 font-semibold mt-0.5">
                {telemetry.rpm} <span className="text-[8.5px] text-slate-500">RPM</span>
              </div>
            </div>
          </div>

          {/* Pedal Bars (Throttle & Brake) */}
          <div className="flex gap-1.5 pb-2">
            <div className="flex flex-col items-center gap-1">
              <div className="w-2.5 h-14 bg-slate-900 rounded-full border border-slate-700 overflow-hidden flex flex-col justify-end p-0.5">
                <div
                  className="w-full bg-rose-500 rounded-full transition-all duration-75"
                  style={{ height: `${telemetry.brake * 100}%` }}
                />
              </div>
              <span className="text-[9px] font-mono text-rose-400 font-bold">BRK</span>
            </div>

            <div className="flex flex-col items-center gap-1">
              <div className="w-2.5 h-14 bg-slate-900 rounded-full border border-slate-700 overflow-hidden flex flex-col justify-end p-0.5">
                <div
                  className="w-full bg-emerald-500 rounded-full transition-all duration-75"
                  style={{ height: `${telemetry.throttle * 100}%` }}
                />
              </div>
              <span className="text-[9px] font-mono text-emerald-400 font-bold">GAS</span>
            </div>
          </div>
        </div>

        {/* MOBILE / ON-SCREEN TOUCH CONTROLS */}
        <div className="absolute bottom-4 left-4 flex gap-2 pointer-events-auto sm:hidden z-20">
          <button
            onTouchStart={() => { if (gameRef.current) gameRef.current.input.steer = 1; }}
            onTouchEnd={() => { if (gameRef.current) gameRef.current.input.steer = 0; }}
            className="w-12 h-12 rounded-full bg-slate-800/80 border border-slate-600 text-white font-bold text-lg active:bg-blue-600"
          >
            &larr;
          </button>
          <button
            onTouchStart={() => { if (gameRef.current) gameRef.current.input.steer = -1; }}
            onTouchEnd={() => { if (gameRef.current) gameRef.current.input.steer = 0; }}
            className="w-12 h-12 rounded-full bg-slate-800/80 border border-slate-600 text-white font-bold text-lg active:bg-blue-600"
          >
            &rarr;
          </button>
        </div>

        <div className="absolute bottom-4 right-4 flex gap-2 pointer-events-auto sm:hidden z-20">
          <button
            onTouchStart={() => { if (gameRef.current) gameRef.current.input.brake = 1; }}
            onTouchEnd={() => { if (gameRef.current) gameRef.current.input.brake = 0; }}
            className="w-12 h-12 rounded-full bg-rose-800/80 border border-rose-600 text-white text-xs font-bold active:bg-rose-600"
          >
            PHANH
          </button>
          <button
            onTouchStart={() => { if (gameRef.current) gameRef.current.input.throttle = 1; }}
            onTouchEnd={() => { if (gameRef.current) gameRef.current.input.throttle = 0; }}
            className="w-12 h-12 rounded-full bg-emerald-800/80 border border-emerald-600 text-white text-xs font-bold active:bg-emerald-600"
          >
            GA
          </button>
        </div>
      </div>

      {/* Modal Cài Đặt Game & Quảng Cáo Kênh YouTube */}
      <GameSettingsModal
        isOpen={isGameSettingsOpen}
        onClose={() => setIsGameSettingsOpen(false)}
        sampleSeed={raceSeed}
      />
    </div>
  );
}
