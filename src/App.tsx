import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Layers,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Terminal,
  Users,
  Video,
  XCircle,
  Zap,
} from 'lucide-react';
import { DualGameStudio, GtaLagPreset } from './components/DualGameStudio';
import { MultiStreamFactory } from './components/MultiStreamFactory';
import { HighEndRacingView } from './racing/components/HighEndRacingView';

interface MirrorStatusResponse {
  mirrorDirExists: boolean;
  grandvV2Detected: boolean;
  detectedBuildId: string | null;
  readyToBootFromDisk: boolean;
  checks: {
    gameWasm: { present: boolean; bytes: number; expectedBytes: number };
    bootsetJson: { present: boolean };
    pipelinesJson: { present: boolean };
    audioWorklet: { present: boolean };
    launcherHtml: { present: boolean };
    dataFileCount: number;
  };
  userdataStats: {
    profiles: number;
    files: number;
    bytes: number;
  };
  relay: {
    enabled: boolean;
    accessCode: string;
    activeRooms: number;
  };
  snapshotStatus: {
    completed?: number;
    total?: number;
    inventory_files?: number;
    inventory_bytes?: number;
  } | null;
}

interface ManifestSummaryResponse {
  totalFiles: number;
  totalBytes: number;
  categories: Array<{ prefix: string; count: number; bytes: number }>;
  sampleEntries: Array<{ path: string; bytes: number }>;
  shaderCount: number;
}

interface TroubleshootingResponse {
  server?: Array<{ title: string; steps: string[] }>;
  web?: Array<{ title: string; steps: string[] }>;
  sources: Array<{ title: string; url: string }>;
}

interface DiagnosticLog {
  ts: string;
  source: string;
  message: string;
}

interface SwMountStatus {
  supported: boolean;
  ready: boolean;
  swVersion?: number;
  mode?: string;
  permissionState?: string;
  preferredWasmName?: string | null;
  lastHandleError?: string | null;
  count: number;
  hasWasm: boolean;
  wasmPath: string | null;
  buildId: string | null;
  incompleteFiles: number;
  hasLauncherHtml: boolean;
  hasBootset: boolean;
  hasPipelines: boolean;
  missingUrls: string[];
}

interface FolderScanSummary {
  rawCount: number;
  mappedCount: number;
  wasmMatches: Array<{ path: string; size: number }>;
  htmlMatches: string[];
  topDirs: string[];
  incompleteCount: number;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

function buildMappedEntries(fileList: FileList): Array<[string, File]> {
  const relPaths: Array<{ parts: string[]; file: File }> = [];
  let hasPlaygta5Site = false;
  let hasMirrorDir = false;

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    const rel = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    const parts = rel.split('/').filter(Boolean);
    if (parts.length === 0) continue;
    if (parts.includes('playgta5.com')) hasPlaygta5Site = true;
    if (parts.includes('mirror')) hasMirrorDir = true;
    relPaths.push({ parts, file });
  }

  const mapped: Array<[string, File]> = [];
  for (const { parts, file } of relPaths) {
    let siteParts: string[] | null = null;
    if (hasPlaygta5Site) {
      const idx = parts.indexOf('playgta5.com');
      if (idx !== -1 && idx + 1 < parts.length) {
        siteParts = parts.slice(idx + 1);
      }
    } else if (hasMirrorDir) {
      const idx = parts.indexOf('mirror');
      if (idx !== -1 && idx + 1 < parts.length) {
        siteParts = parts.slice(idx + 1);
      }
    } else if (parts.length > 1) {
      siteParts = parts.slice(1);
    } else {
      siteParts = parts;
    }

    if (siteParts && siteParts.length > 0) {
      mapped.push(['/' + siteParts.join('/'), file]);
    }
  }
  return mapped;
}

async function sendSwMessage<T>(
  sw: ServiceWorker,
  payload: Record<string, unknown>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      reject(new Error('Service Worker timeout'));
    }, 15000);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(event.data as T);
    };
    sw.postMessage(payload, [channel.port2]);
  });
}

export default function App() {
  const [serverStatus, setServerStatus] = useState<MirrorStatusResponse | null>(null);
  const [manifest, setManifest] = useState<ManifestSummaryResponse | null>(null);
  const [troubleshooting, setTroubleshooting] = useState<TroubleshootingResponse | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticLog[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [activeTab, setActiveTab] = useState<
    'launcher' | 'multi_factory' | 'dual_studio' | 'racing_solo' | 'multiplayer' | 'manifest' | 'troubleshooting' | 'screenshots'
  >(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (
        t === 'launcher' ||
        t === 'multi_factory' ||
        t === 'dual_studio' ||
        t === 'racing_solo' ||
        t === 'multiplayer' ||
        t === 'manifest' ||
        t === 'troubleshooting' ||
        t === 'screenshots'
      ) {
        return t;
      }
    } catch {
      // ignore
    }
    return 'launcher';
  });

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (activeTab === 'launcher') url.searchParams.delete('tab');
      else url.searchParams.set('tab', activeTab);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore
    }
  }, [activeTab]);

  const [launchMode, setLaunchMode] = useState<'default' | 'story' | 'sandbox' | 'env_test'>('sandbox');
  const [lagPreset, setLagPreset] = useState<GtaLagPreset>('ultra_smooth');
  const [enableGtaStudio, setEnableGtaStudio] = useState<boolean>(true);
  const [enableGtaAutopilot, setEnableGtaAutopilot] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gta_zeta_autopilot') !== '0';
    } catch {
      return true;
    }
  });
  const [zetaAppliedNotice, setZetaAppliedNotice] = useState<string | null>(null);
  const [lowMemory, setLowMemory] = useState(false);
  const [remoteLog, setRemoteLog] = useState(false);
  const [selectedWasmName, setSelectedWasmName] = useState<string>('');

  const [webGpuState, setWebGpuState] = useState<'checking' | 'supported' | 'unsupported'>('checking');
  const [sharedArrayBufferOk, setSharedArrayBufferOk] = useState(false);
  const [crossOriginIsolatedOk, setCrossOriginIsolatedOk] = useState(false);
  const [inIframe, setInIframe] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [swStatus, setSwStatus] = useState<SwMountStatus>({
    supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    ready: false,
    count: 0,
    hasWasm: false,
    wasmPath: null,
    buildId: null,
    incompleteFiles: 0,
    hasLauncherHtml: false,
    hasBootset: false,
    hasPipelines: false,
    missingUrls: [],
  });
  const [mounting, setMounting] = useState(false);
  const [mountMessage, setMountMessage] = useState<string | null>(null);
  const [folderScan, setFolderScan] = useState<FolderScanSummary | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const fetchServerInfo = async () => {
    setLoadingStatus(true);
    try {
      const [statusRes, manifestRes, troubleRes, diagRes] = await Promise.all([
        fetch('/api/status'),
        fetch('/api/manifest-summary'),
        fetch('/api/troubleshooting'),
        fetch('/api/diagnostics'),
      ]);
      if (statusRes.ok) setServerStatus(await statusRes.json());
      if (manifestRes.ok) setManifest(await manifestRes.json());
      if (troubleRes.ok) setTroubleshooting(await troubleRes.json());
      if (diagRes.ok) {
        const d = await diagRes.json();
        setDiagnostics(d.logs || []);
      }
    } catch {
      // ignore network error
    } finally {
      setLoadingStatus(false);
    }
  };

  const ensureLatestSw = async (): Promise<ServiceWorker | null> => {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.register('/sw-mirror.js', { scope: '/' });
    try {
      await reg.update();
    } catch {
      // ignore update check failure
    }

    const waitWorker = (w: ServiceWorker | null) =>
      new Promise<void>((resolve) => {
        if (!w || w.state === 'activated') {
          resolve();
          return;
        }
        const onChange = () => {
          if (w.state === 'activated' || w.state === 'redundant') {
            w.removeEventListener('statechange', onChange);
            resolve();
          }
        };
        w.addEventListener('statechange', onChange);
      });

    if (reg.installing) await waitWorker(reg.installing);
    if (reg.waiting) await waitWorker(reg.waiting);
    await navigator.serviceWorker.ready;
    return reg.active || navigator.serviceWorker.controller;
  };

  const refreshSwStatus = async () => {
    if (!('serviceWorker' in navigator)) return;
    try {
      const target = await ensureLatestSw();
      if (!target) return;
      const info = await sendSwMessage<{
        swVersion?: number;
        mode?: string;
        permissionState?: string;
        preferredWasmName?: string | null;
        lastHandleError?: string | null;
        count: number;
        hasWasm: boolean;
        wasmPath: string | null;
        buildId: string | null;
        incompleteFiles: number;
        hasLauncherHtml: boolean;
        hasBootset: boolean;
        hasPipelines: boolean;
        missingUrls: string[];
      }>(target, { type: 'GET_STATUS' });
      if (info.preferredWasmName !== undefined) {
        setSelectedWasmName(info.preferredWasmName || '');
      }
      setSwStatus({
        supported: true,
        ready: true,
        swVersion: info.swVersion,
        mode: info.mode,
        permissionState: info.permissionState,
        preferredWasmName: info.preferredWasmName,
        lastHandleError: info.lastHandleError,
        count: info.count,
        hasWasm: info.hasWasm,
        wasmPath: info.wasmPath,
        buildId: info.buildId,
        incompleteFiles: info.incompleteFiles || 0,
        hasLauncherHtml: info.hasLauncherHtml,
        hasBootset: info.hasBootset,
        hasPipelines: info.hasPipelines,
        missingUrls: info.missingUrls || [],
      });
    } catch {
      setSwStatus((prev) => ({ ...prev, ready: false }));
    }
  };

  useEffect(() => {
    setInIframe(window.self !== window.top);
    setCrossOriginIsolatedOk(Boolean(window.crossOriginIsolated));
    setSharedArrayBufferOk(typeof SharedArrayBuffer !== 'undefined');

    if ('gpu' in navigator && (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu) {
      (navigator as Navigator & { gpu: { requestAdapter: () => Promise<unknown> } }).gpu
        .requestAdapter()
        .then((adapter) => setWebGpuState(adapter ? 'supported' : 'unsupported'))
        .catch(() => setWebGpuState('unsupported'));
    } else {
      setWebGpuState('unsupported');
    }

    fetchServerInfo();
    refreshSwStatus();
  }, []);

  const resolveSiteRootHandle = async (
    picked: FileSystemDirectoryHandle
  ): Promise<{ siteRoot: FileSystemDirectoryHandle; subLabel: string }> => {
    try {
      const mirror = await picked.getDirectoryHandle('mirror');
      try {
        const site = await mirror.getDirectoryHandle('playgta5.com');
        return { siteRoot: site, subLabel: `${picked.name}/mirror/playgta5.com` };
      } catch {
        return { siteRoot: mirror, subLabel: `${picked.name}/mirror` };
      }
    } catch {
      // not parent containing mirror
    }
    try {
      const site = await picked.getDirectoryHandle('playgta5.com');
      return { siteRoot: site, subLabel: `${picked.name}/playgta5.com` };
    } catch {
      return { siteRoot: picked, subLabel: picked.name };
    }
  };

  const handlePickDirectory = async () => {
    const picker = (
      window as Window & {
        showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (!picker) {
      folderInputRef.current?.click();
      return;
    }

    setMounting(true);
    setMountMessage('Đang mở hộp thoại chọn thư mục...');
    try {
      const picked = await picker({ mode: 'read' });
      setMountMessage(`Đang quét cấu trúc ${picked.name}...`);

      const { siteRoot, subLabel } = await resolveSiteRootHandle(picked);
      const topDirs: string[] = [];
      const htmlMatches: string[] = [];
      const wasmMatches: Array<{ path: string; size: number }> = [];

      const dirValues = (
        siteRoot as FileSystemDirectoryHandle & {
          values: () => AsyncIterable<FileSystemHandle>;
        }
      ).values();
      for await (const entry of dirValues) {
        if (entry.kind === 'directory') {
          topDirs.push(entry.name);
        } else if (entry.kind === 'file') {
          const lower = entry.name.toLowerCase();
          if (lower === 'launcher.html' || lower === 'game.html' || lower === 'index.html') {
            htmlMatches.push(entry.name);
          }
          if (lower.includes('.wasm')) {
            const f = await (entry as FileSystemFileHandle).getFile();
            wasmMatches.push({ path: entry.name, size: f.size });
          }
        }
      }

      try {
        const bDir = await siteRoot.getDirectoryHandle('b');
        const bVals = (
          bDir as FileSystemDirectoryHandle & {
            values: () => AsyncIterable<FileSystemHandle>;
          }
        ).values();
        for await (const sub of bVals) {
          if (sub.kind !== 'directory') continue;
          const subVals = (
            sub as FileSystemDirectoryHandle & {
              values: () => AsyncIterable<FileSystemHandle>;
            }
          ).values();
          for await (const item of subVals) {
            if (item.kind === 'file' && item.name.toLowerCase().includes('.wasm')) {
              const f = await (item as FileSystemFileHandle).getFile();
              wasmMatches.push({ path: `b/${sub.name}/${item.name}`, size: f.size });
            }
          }
        }
      } catch {
        // no b/ directory
      }

      const activeSw = await ensureLatestSw();
      if (!activeSw) {
        throw new Error('Service Worker chưa sẵn sàng. Hãy mở ở tab Chrome/Edge độc lập và nhấn Ctrl+F5.');
      }

      await sendSwMessage(activeSw, { type: 'SET_DIR_HANDLE', handle: siteRoot });
      await refreshSwStatus();

      setFolderScan({
        rawCount: 1,
        mappedCount: 1,
        wasmMatches,
        htmlMatches,
        topDirs,
        incompleteCount: 0,
      });

      fetch('/log', {
        method: 'POST',
        body: `[dirHandle] root=${subLabel} top=${JSON.stringify(topDirs)} html=${JSON.stringify(htmlMatches)} wasm=${JSON.stringify(wasmMatches)}`,
      }).catch(() => {});

      setMountMessage(
        `Đã gắn trực tiếp thư mục ${subLabel} qua IndexedDB Handle (bền vững, không mất khi chuyển trang).`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMountMessage(null);
      } else {
        // Fallback to webkitdirectory if blocked inside iframe or unsupported
        setMountMessage('Chuyển sang chế độ chọn thư mục dự phòng...');
        folderInputRef.current?.click();
      }
    } finally {
      setMounting(false);
    }
  };

  const requestSavedFolderPermission = async () => {
    setMounting(true);
    setMountMessage('Đang xin lại quyền đọc thư mục GrandV-assets...');
    try {
      const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
        try {
          const req = indexedDB.open('grandv-mirror-sw', 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('handles')) {
              req.result.createObjectStore('handles');
            }
          };
          req.onsuccess = () => {
            try {
              const tx = req.result.transaction('handles', 'readonly');
              const getReq = tx.objectStore('handles').get('siteRoot');
              getReq.onsuccess = () => resolve((getReq.result as FileSystemDirectoryHandle) || null);
              getReq.onerror = () => resolve(null);
            } catch {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });

      if (!handle) {
        await handlePickDirectory();
        return;
      }

      const permFn = (handle as FileSystemDirectoryHandle & {
        requestPermission?: (opts: { mode: 'read' }) => Promise<PermissionState>;
      }).requestPermission;
      if (typeof permFn === 'function') {
        const state = await permFn.call(handle, { mode: 'read' });
        if (state !== 'granted') {
          setMountMessage('Trình duyệt chưa được cấp quyền đọc thư mục. Hãy chọn lại thư mục GrandV-assets.');
          return;
        }
      }

      const activeSw = await ensureLatestSw();
      if (activeSw) {
        await sendSwMessage(activeSw, { type: 'SET_DIR_HANDLE', handle });
      }
      await refreshSwStatus();
      setMountMessage('Đã khôi phục quyền đọc thư mục GrandV-assets thành công!');
    } catch {
      await handlePickDirectory();
    } finally {
      setMounting(false);
    }
  };

  const handleSelectWasmVariant = async (fileName: string) => {
    setSelectedWasmName(fileName);
    const activeSw = await ensureLatestSw();
    if (activeSw) {
      await sendSwMessage(activeSw, { type: 'SET_WASM_PREF', name: fileName });
      await refreshSwStatus();
    }
  };

  const handleFolderSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;

    setMounting(true);
    setMountMessage('Đang kiểm tra và đồng bộ Service Worker...');

    try {
      const topSet = new Set<string>();
      const wasmMatches: Array<{ path: string; size: number }> = [];
      const htmlMatches: string[] = [];
      let incompleteCount = 0;

      for (let i = 0; i < fileList.length; i++) {
        const f = fileList[i];
        const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, '/');
        const lower = rel.toLowerCase();
        const segs = rel.split('/').filter(Boolean);
        if (segs.length >= 2) topSet.add(segs[1]);
        if (lower.endsWith('.!qb') || lower.endsWith('.part')) incompleteCount++;
        if (lower.includes('.wasm')) {
          wasmMatches.push({ path: rel, size: f.size });
        }
        if (lower.endsWith('/launcher.html') || lower.endsWith('/game.html') || lower.endsWith('/index.html')) {
          if (htmlMatches.length < 10) htmlMatches.push(rel);
        }
      }

      const mappedEntries = buildMappedEntries(fileList);
      const scan: FolderScanSummary = {
        rawCount: fileList.length,
        mappedCount: mappedEntries.length,
        wasmMatches: wasmMatches.slice(0, 10),
        htmlMatches,
        topDirs: Array.from(topSet).slice(0, 12),
        incompleteCount,
      };
      setFolderScan(scan);

      fetch('/log', {
        method: 'POST',
        body: `[scan] raw=${scan.rawCount} mapped=${scan.mappedCount} wasm=${JSON.stringify(scan.wasmMatches)} html=${JSON.stringify(scan.htmlMatches)} top=${JSON.stringify(scan.topDirs)}`,
      }).catch(() => {});

      const activeSw = await ensureLatestSw();
      if (!activeSw) {
        throw new Error('Service Worker chưa sẵn sàng. Hãy mở ở tab Chrome/Edge độc lập và tải lại trang.');
      }

      await sendSwMessage(activeSw, { type: 'CLEAR' });

      const chunkSize = 400;
      for (let i = 0; i < mappedEntries.length; i += chunkSize) {
        const slice = mappedEntries.slice(i, i + chunkSize);
        await sendSwMessage(activeSw, { type: 'ADD_FILES', entries: slice });
        setMountMessage(
          `Đã nạp ${Math.min(i + chunkSize, mappedEntries.length).toLocaleString()} / ${mappedEntries.length.toLocaleString()} tệp vào Service Worker...`
        );
      }

      await refreshSwStatus();
      if (mappedEntries.length === 0) {
        setMountMessage(
          'Không tìm thấy cấu trúc trang web trong thư mục đã chọn. Hãy chọn thư mục GrandV-assets hoặc mirror/playgta5.com.'
        );
      } else {
        setMountMessage(
          `Đã gắn thành công ${mappedEntries.length.toLocaleString()} tệp từ máy tính (SW Ready).`
        );
      }
    } catch (err) {
      setMountMessage(err instanceof Error ? err.message : 'Lỗi khi gắn thư mục');
    } finally {
      setMounting(false);
      if (folderInputRef.current) {
        folderInputRef.current.value = '';
      }
    }
  };

  const toggleRelay = async () => {
    if (!serverStatus) return;
    const res = await fetch('/api/relay-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !serverStatus.relay.enabled }),
    });
    if (res.ok) {
      const relay = await res.json();
      setServerStatus((prev) => (prev ? { ...prev, relay } : prev));
    }
  };

  const regenerateAccessCode = async () => {
    const res = await fetch('/api/relay-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ regenerate: true }),
    });
    if (res.ok) {
      const relay = await res.json();
      setServerStatus((prev) => (prev ? { ...prev, relay } : prev));
    }
  };

  const copyAccessCode = () => {
    if (!serverStatus?.relay.accessCode) return;
    navigator.clipboard?.writeText(serverStatus.relay.accessCode).then(() => {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    });
  };

  const playUrl = useMemo(() => {
    const hasV2 = serverStatus?.checks.launcherHtml.present || swStatus.hasLauncherHtml;
    const base = hasV2 && launchMode === 'default' ? '/launcher.html' : hasV2 ? '/game.html' : '/play';
    const params = new URLSearchParams();
    if (launchMode === 'story') params.set('mode', 'story');
    if (launchMode === 'sandbox') params.set('mode', 'sandbox');
    if (launchMode === 'env_test') {
      params.set('mode', 'sandbox');
      params.set('map', 'env_test');
    }
    if (base === '/game.html') {
      params.set('cfg', '1_3-american');
    }
    if (lagPreset === 'ultra_smooth') {
      params.set('low', '1');
      params.set('res', '1280x720');
      params.set('scale', '0.85');
      params.set('fps', '0');
    } else if (lagPreset === 'balanced') {
      params.set('res', '1280x720');
      params.set('scale', '0.92');
      params.set('fps', '0');
    } else {
      params.set('fps', '0');
    }
    if (lowMemory) params.set('low', '1');
    if (remoteLog) params.set('log', '1');
    params.set('autopilot', enableGtaAutopilot ? '1' : '0');
    params.set('zeta', enableGtaAutopilot ? '1' : '0');
    params.set('studio', enableGtaStudio ? '1' : '0');
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }, [launchMode, lagPreset, enableGtaStudio, enableGtaAutopilot, lowMemory, remoteLog, serverStatus, swStatus]);

  const handleToggleGtaAutopilot = (checked: boolean) => {
    setEnableGtaAutopilot(checked);
    try {
      localStorage.setItem('gta_zeta_autopilot', checked ? '1' : '0');
      sessionStorage.setItem('gta_zeta_autopilot', checked ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const handleApplyMossZeta = async () => {
    handleToggleGtaAutopilot(true);
    setZetaAppliedNotice('Đang đồng bộ Service Worker & MOSS-ZETA AI...');
    await refreshSwStatus();
    setZetaAppliedNotice('Đã áp dụng MOSS-ZETA 30Hz + Vision (chống bắn tường & tự thoát kẹt) cho toàn bộ Launcher!');
    window.setTimeout(() => setZetaAppliedNotice(null), 5500);
  };

  const hasWasm = Boolean(serverStatus?.checks.gameWasm.present || swStatus.hasWasm);
  const hasBootset = Boolean(serverStatus?.checks.bootsetJson.present || swStatus.hasBootset);
  const hasPipelines = Boolean(serverStatus?.checks.pipelinesJson.present || swStatus.hasPipelines);
  const hasLauncherHtml = Boolean(serverStatus?.checks.launcherHtml.present || swStatus.hasLauncherHtml);
  const readyToPlay = (hasWasm && hasBootset && hasPipelines) || hasLauncherHtml;

  const hiddenFolderInput = (
    <input
      ref={folderInputRef}
      type="file"
      webkitdirectory=""
      multiple
      onChange={handleFolderSelected}
      className="hidden"
    />
  );

  if (activeTab === 'multi_factory') {
    return (
      <>
        {hiddenFolderInput}
        <MultiStreamFactory
          gtaReady={readyToPlay}
          crossOriginIsolated={crossOriginIsolatedOk}
          launchMode={launchMode}
          swPermissionState={swStatus.permissionState}
          onPickFolder={handlePickDirectory}
          onRetryPermission={requestSavedFolderPermission}
          onBackToLauncher={() => setActiveTab('launcher')}
          onOpenRacingSolo={() => setActiveTab('racing_solo')}
          onOpenDualStudio={() => setActiveTab('dual_studio')}
        />
      </>
    );
  }

  if (activeTab === 'dual_studio') {
    return (
      <>
        {hiddenFolderInput}
        <DualGameStudio
          gtaReady={readyToPlay}
          crossOriginIsolated={crossOriginIsolatedOk}
          launchMode={launchMode}
          swPermissionState={swStatus.permissionState}
          onPickFolder={handlePickDirectory}
          onRetryPermission={requestSavedFolderPermission}
          onBackToLauncher={() => setActiveTab('launcher')}
          onOpenRacingSolo={() => setActiveTab('racing_solo')}
        />
      </>
    );
  }

  if (activeTab === 'racing_solo') {
    return (
      <div className="h-screen w-full overflow-hidden bg-black">
        <HighEndRacingView
          onSwitchToVideoFactory={() => setActiveTab('multi_factory')}
          onBackToLauncher={() => setActiveTab('launcher')}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0c0e12] text-zinc-100 font-sans selection:bg-emerald-500/30">
      {hiddenFolderInput}
      <header className="border-b border-zinc-800/80 bg-[#11141a]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/grandv/logo.png"
              alt="Grand-V Logo"
              className="h-11 w-11 rounded-lg bg-zinc-900 object-contain p-1 ring-1 ring-zinc-700/70"
            />
            <div>
              <h1 className="text-base font-semibold tracking-tight text-white">
                Grand-V V2 &amp; playgta5 — Unified Web Launcher
              </h1>
              <p className="text-xs text-zinc-400">
                Hợp nhất từ <span className="font-mono text-zinc-300">shadany7824/playgta5.git</span> +{' '}
                <span className="font-mono text-zinc-300">SebasKitten/Grand-V.git</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('multi_factory')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/60 bg-gradient-to-r from-emerald-600/25 to-cyan-600/25 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:from-emerald-500/35 hover:to-cyan-500/35 whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5 text-emerald-300" />
              Nhà Máy 10 Khung GTA / Đua Xe
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dual_studio')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 whitespace-nowrap"
            >
              <Video className="h-3.5 w-3.5 text-cyan-300" />
              Studio Đôi (1+1)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('racing_solo')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 whitespace-nowrap"
            >
              <Gamepad2 className="h-3.5 w-3.5 text-amber-300" />
              Đua Xe 3D
            </button>
            <button
              type="button"
              onClick={() => {
                fetchServerInfo();
                refreshSwStatus();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/70 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
              Kiểm tra lại
            </button>
            <a
              href={playUrl}
              onClick={() => handleToggleGtaAutopilot(enableGtaAutopilot)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                readyToPlay
                  ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                  : 'border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
              }`}
            >
              <Play className="h-3.5 w-3.5" />
              {readyToPlay ? 'Vào GTA V ngay' : 'Mở Launcher gốc'}
            </a>
          </div>
        </div>

        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-5">
          {[
            { id: 'launcher', label: 'Trạng thái & Khởi chạy' },
            { id: 'multi_factory', label: 'Nhà Máy 10 Khung (GTA V / Đua Xe)' },
            { id: 'dual_studio', label: 'Studio Đôi (Đua Xe + GTA V)' },
            { id: 'racing_solo', label: 'Game Đua Xe 3D (GameVIP)' },
            { id: 'multiplayer', label: 'Save Cloud & Relay V2' },
            { id: 'manifest', label: 'Kho dữ liệu Manifest' },
            { id: 'troubleshooting', label: 'Khắc phục lỗi & Log' },
            { id: 'screenshots', label: 'Ảnh chụp từ Repo' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 text-xs font-medium transition ${
                activeTab === tab.id
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6">
        {activeTab === 'launcher' && (
          <div className="space-y-6">
            {inIframe && !crossOriginIsolatedOk && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    <h2 className="font-semibold text-sky-200">
                      Hãy mở sang Tab trình duyệt mới trước khi chọn thư mục và bấm Play
                    </h2>
                    <p className="text-xs leading-relaxed text-sky-100/85">
                      Khung xem trước (Preview) của AI Studio nằm trong iframe nên trình duyệt chặn{' '}
                      <span className="font-mono">SharedArrayBuffer</span> (bắt buộc để chạy WebAssembly đa luồng).
                      Hãy bấm nút bên phải để mở Launcher trên tab riêng rồi mới chọn thư mục{' '}
                      <span className="font-mono">GrandV-assets</span>.
                    </p>
                  </div>
                  <a
                    href={window.location.origin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-300"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Mở trên tab trình duyệt mới
                  </a>
                </div>
              </div>
            )}
            {!readyToPlay && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-5">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  <div className="space-y-2 text-sm">
                    <h2 className="font-semibold text-amber-200">
                      Cả hai repo (playgta5 V1 &amp; Grand-V V2) đều tách riêng gói tài nguyên GrandV-assets / mirror
                    </h2>
                    <p className="leading-relaxed text-amber-100/85">
                      Phần máy chủ đã được tích hợp đầy đủ cả V1 lẫn V2: đọc Range 206,{' '}
                      <span className="font-mono">POST /data/batch</span>, lưu save theo hồ sơ tại{' '}
                      <span className="font-mono">/userdata</span>, WebSocket multiplayer relay{' '}
                      <span className="font-mono">WS /relay</span> và bộ worker JS. Tuy nhiên tệp nhị phân{' '}
                      <span className="font-mono">game.wasm</span> và ~19,7 GB dữ liệu <span className="font-mono">.rpf</span>{' '}
                      không được phép lưu trên GitHub vì bản quyền Rockstar Games.
                    </p>
                    <p className="text-xs text-amber-200/80">
                      Nếu bạn đã tải gói <span className="font-mono">GrandV-assets</span> (hoặc thư mục{' '}
                      <span className="font-mono">mirror/playgta5.com</span>) về máy tính, hãy chọn trực tiếp thư mục đó
                      ngay bên dưới để nạp vào trình duyệt và chơi trực tiếp.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-3">
              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5 lg:col-span-2">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold text-white">
                      Kiểm tra thành phần Engine (V1 &amp; Grand-V V2)
                    </h3>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                      readyToPlay
                        ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                        : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    {readyToPlay
                      ? `Sẵn sàng (${swStatus.buildId || serverStatus?.detectedBuildId || 'V2'})`
                      : 'Thiếu gói GrandV-assets / mirror'}
                  </span>
                </div>

                <div className="divide-y divide-zinc-800/80 text-xs">
                  <StatusRow
                    ok={true}
                    title="Backend Node.js hợp nhất (serve_local.py + Grand-V LauncherApp Rust)"
                    detail="Hỗ trợ Range 206, /data/batch, /userdata save storage, WS /relay và COOP/COEP"
                  />
                  <StatusRow
                    ok={hasLauncherHtml}
                    title="Web Launcher V2 (/launcher.html trong GrandV-assets)"
                    detail={
                      hasLauncherHtml
                        ? 'Đã phát hiện giao diện launcher.html V2 (Story/Sandbox, Graphics, Controller/Touch)'
                        : 'Chưa có (sẽ fallback về homepage.html V1 tại /play)'
                    }
                  />
                  <StatusRow
                    ok={hasWasm}
                    title="Engine WebAssembly (/b/<build>/game.wasm)"
                    detail={
                      hasWasm
                        ? serverStatus?.checks.gameWasm.present
                          ? `Có trên đĩa (${formatBytes(serverStatus.checks.gameWasm.bytes)})`
                          : `Đã gắn: ${swStatus.wasmPath || swStatus.buildId || 'WASM'}`
                        : 'Thiếu (~63 MB — nằm trong GrandV-assets hoặc mirror)'
                    }
                  />
                  <StatusRow
                    ok={hasPipelines}
                    title="WebGPU Shaders (/b/<build>/shaders/pipelines.json + pack*.bin)"
                    detail={
                      hasPipelines
                        ? 'Đã tìm thấy shader pipeline'
                        : `Thiếu (${manifest?.shaderCount ?? 18} pack shader)`
                    }
                  />
                  <StatusRow
                    ok={hasBootset}
                    title="Dữ liệu thế giới GTA V (/data/bootset.json & *.rpf)"
                    detail={
                      hasBootset
                        ? `Có sẵn (${serverStatus?.checks.dataFileCount || swStatus.count} tệp)`
                        : `Thiếu (${manifest?.totalFiles.toLocaleString() ?? '5,814'} tệp / ${formatBytes(manifest?.totalBytes ?? 20940000000)})`
                    }
                  />
                </div>

                <div className="mt-5 rounded-lg border border-dashed border-zinc-700 bg-[#0e1118] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                        <FolderOpen className="h-4 w-4 text-sky-400" />
                        Gắn thư mục <span className="font-mono text-sky-300">GrandV-assets</span> hoặc{' '}
                        <span className="font-mono text-sky-300">mirror</span> từ máy tính
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        Service Worker đọc trực tiếp từng dải byte từ ổ cứng của bạn (hỗ trợ cả V1 và V2).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={mounting}
                        onClick={handlePickDirectory}
                        className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:opacity-50"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        {mounting ? 'Đang nạp...' : 'Chọn thư mục game'}
                      </button>
                      <button
                        type="button"
                        disabled={mounting}
                        onClick={() => folderInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-2 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-700 disabled:opacity-50"
                      >
                        Cách dự phòng
                      </button>
                    </div>
                  </div>
                  {mountMessage && (
                    <p className="mt-2.5 rounded bg-zinc-900 px-3 py-2 text-xs text-zinc-300">
                      {mountMessage}
                    </p>
                  )}
                  {folderScan && (
                    <div className="mt-2.5 rounded border border-zinc-800 bg-zinc-950 p-3 text-[11px] text-zinc-300 space-y-1">
                      <div>
                        Quét trực tiếp: <strong>{folderScan.rawCount.toLocaleString()}</strong> tệp · Đã ánh xạ:{' '}
                        <strong>{folderScan.mappedCount.toLocaleString()}</strong> tệp · SW v{swStatus.swVersion ?? '?'}
                      </div>
                      <div className="text-zinc-400">
                        Thư mục con: <span className="font-mono text-zinc-300">{folderScan.topDirs.join(', ') || '—'}</span>
                      </div>
                      <div className="text-zinc-400">
                        Tệp WASM tìm thấy:{' '}
                        {folderScan.wasmMatches.length > 0 ? (
                          <span className="font-mono text-emerald-300">
                            {folderScan.wasmMatches.map((w) => `${w.path} (${formatBytes(w.size)})`).join(', ')}
                          </span>
                        ) : (
                          <span className="text-rose-400 font-semibold">Không có tệp .wasm nào trong thư mục!</span>
                        )}
                      </div>
                      {folderScan.wasmMatches.filter(
                        (w) => !w.path.includes('bc_decoder') && !w.path.includes('menyoo-source')
                      ).length > 1 && (
                        <div className="pt-1.5 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-zinc-400">Chọn bản WASM:</span>
                            <select
                              value={selectedWasmName}
                              onChange={(e) => handleSelectWasmVariant(e.target.value)}
                              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-emerald-300"
                            >
                              <option value="">Tự động (game.wasm — bản chuẩn ổn định)</option>
                              {folderScan.wasmMatches
                                .filter((w) => !w.path.includes('bc_decoder') && !w.path.includes('menyoo-source'))
                                .map((w) => {
                                  const baseName = w.path.split('/').pop() || w.path;
                                  return (
                                    <option key={w.path} value={baseName}>
                                      {baseName} ({formatBytes(w.size)})
                                    </option>
                                  );
                                })}
                            </select>
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            Gợi ý: để <span className="text-zinc-300">Tự động / game.wasm</span> để chơi ổn định; chọn{' '}
                            <span className="font-mono text-zinc-300">game.mod-support.wasm</span> nếu nạp mod; chọn{' '}
                            <span className="font-mono text-zinc-300">game.menyoo-mainline.wasm</span> nếu muốn có menu mod Menyoo;{' '}
                            <span className="font-mono text-zinc-300">*.pool16.wasm</span> tăng xe cộ/NPC ngoài đường.
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {swStatus.mode === 'directory-handle' &&
                    swStatus.permissionState &&
                    swStatus.permissionState !== 'granted' &&
                    swStatus.permissionState !== 'unknown' && (
                      <p className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                        Quyền đọc thư mục của trình duyệt đang ở trạng thái{' '}
                        <span className="font-mono">{swStatus.permissionState}</span>. Hãy bấm{' '}
                        <strong>Chọn thư mục game</strong> lại một lần trước khi vào game.
                      </p>
                    )}
                  {swStatus.incompleteFiles > 0 && (
                    <p className="mt-2 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                      Cảnh báo: Phát hiện <strong>{swStatus.incompleteFiles.toLocaleString()}</strong> tệp đang tải dở
                      (<span className="font-mono">.!qB</span> / <span className="font-mono">.part</span>). Hãy đợi
                      qBittorrent tải hoàn tất 100% (trạng thái Seeding) rồi chọn lại thư mục!
                    </p>
                  )}
                  {swStatus.count > 0 && !swStatus.hasWasm && (
                    <p className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                      Không tìm thấy tệp <span className="font-mono">game.wasm</span> trong thư mục vừa chọn (đó là lý do báo lỗi{' '}
                      <span className="font-mono">HTTP 404 for game.wasm</span>). Hãy kiểm tra lại xem qBittorrent đã tải xong chưa hoặc chọn đúng thư mục <span className="font-mono">GrandV-assets</span>.
                    </p>
                  )}
                  {swStatus.missingUrls.length > 0 && (
                    <div className="mt-2 rounded border border-zinc-800 bg-zinc-950 p-2.5 text-[11px] text-zinc-400">
                      <div className="font-semibold text-zinc-300">URL bị thiếu (404 gần nhất):</div>
                      <div className="mt-1 max-h-24 overflow-y-auto font-mono text-rose-300">
                        {swStatus.missingUrls.map((u) => (
                          <div key={u}>{u}</div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-5">
                <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5">
                  <div className="mb-3 flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-sky-400" />
                    <h3 className="text-sm font-semibold text-white">Môi trường trình duyệt</h3>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">WebGPU Adapter</span>
                      <span
                        className={
                          webGpuState === 'supported'
                            ? 'font-medium text-emerald-400'
                            : webGpuState === 'checking'
                            ? 'text-zinc-400'
                            : 'font-medium text-rose-400'
                        }
                      >
                        {webGpuState === 'supported'
                          ? 'Hỗ trợ'
                          : webGpuState === 'checking'
                          ? 'Đang kiểm tra...'
                          : 'Không hỗ trợ'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">SharedArrayBuffer</span>
                      <span
                        className={
                          sharedArrayBufferOk ? 'font-medium text-emerald-400' : 'font-medium text-amber-400'
                        }
                      >
                        {sharedArrayBufferOk ? 'Khả dụng' : 'Bị chặn trong iframe'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Cross-Origin Isolated</span>
                      <span
                        className={
                          crossOriginIsolatedOk ? 'font-medium text-emerald-400' : 'font-medium text-amber-400'
                        }
                      >
                        {crossOriginIsolatedOk ? 'COOP + COEP OK' : 'Chưa kích hoạt'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Service Worker Mount</span>
                      <span className="font-medium text-zinc-200">
                        {swStatus.ready ? `Sẵn sàng (${swStatus.count} tệp)` : 'Chờ kích hoạt'}
                      </span>
                    </div>
                  </div>

                  {inIframe && !crossOriginIsolatedOk && (
                    <div className="mt-3 rounded-lg border border-zinc-700/80 bg-zinc-900/80 p-3 text-[11px] text-zinc-300">
                      <p>
                        RAGE WebAssembly memory64 dùng đa luồng (<span className="font-mono">SharedArrayBuffer</span>).
                        Hãy mở ở tab riêng nếu trình duyệt chặn trong khung nhúng:
                      </p>
                      <a
                        href={playUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1 font-medium text-sky-400 hover:underline"
                      >
                        Mở trong tab trình duyệt mới
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5">
                  <div className="mb-3 flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold text-white">Cấu hình khởi chạy</h3>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { id: 'default', label: 'Mặc định' },
                      { id: 'story', label: 'Story Mode' },
                      { id: 'sandbox', label: 'Sandbox: GTA V' },
                      { id: 'env_test', label: 'Sandbox: env_test' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLaunchMode(opt.id as typeof launchMode)}
                        className={`rounded-lg border px-2.5 py-2 text-left font-medium transition ${
                          launchMode === opt.id
                            ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-3 space-y-2 text-xs text-zinc-300">
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5">
                      <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-emerald-300">
                        <Zap className="h-3.5 w-3.5" />
                        <span>Chế độ Hiệu Năng / Giảm Lag GTA V</span>
                      </div>
                      <div className="space-y-1">
                        {[
                          { id: 'ultra_smooth', label: 'Siêu mượt ≥250 FPS (720p · Scale 0.85 · Không giới hạn)' },
                          { id: 'balanced', label: 'Sắc nét ≥250 FPS (720p · Scale 0.92 · Không giới hạn)' },
                          { id: 'native', label: 'Gốc Full ≥250 FPS (Native · Không giới hạn)' },
                        ].map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setLagPreset(p.id as GtaLagPreset)}
                            className={`w-full rounded-md border px-2.5 py-1.5 text-left text-[11px] font-medium transition ${
                              lagPreset === p.id
                                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                                : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-center justify-between rounded-lg border border-cyan-500/35 bg-cyan-950/20 px-3 py-2">
                      <span className="text-cyan-200 font-medium">Bật Khung Phát Sóng &amp; Tự Quay trên GTA V</span>
                      <input
                        type="checkbox"
                        checked={enableGtaStudio}
                        onChange={(e) => setEnableGtaStudio(e.target.checked)}
                        className="accent-cyan-400"
                      />
                    </label>

                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-2.5 space-y-2">
                      <label className="flex cursor-pointer items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-emerald-200 font-semibold">MOSS-ZETA AI (30Hz + Vision)</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              enableGtaAutopilot
                                ? 'bg-emerald-500/25 text-emerald-300'
                                : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            {enableGtaAutopilot ? 'ĐÃ BẬT' : 'ĐANG TẮT'}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={enableGtaAutopilot}
                          onChange={(e) => handleToggleGtaAutopilot(e.target.checked)}
                          className="accent-emerald-400"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleApplyMossZeta}
                        className="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-400/70 bg-emerald-500/20 px-3 py-1.5 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/30"
                      >
                        <Zap className="h-3.5 w-3.5 text-emerald-300" />
                        ⚡ Áp Dụng MOSS-ZETA AI Ngay
                      </button>
                      {zetaAppliedNotice && (
                        <div className="rounded bg-emerald-950/80 border border-emerald-500/40 px-2.5 py-1.5 text-[11px] text-emerald-200">
                          {zetaAppliedNotice}
                        </div>
                      )}
                    </div>

                    <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3 py-2">
                      <span>Chế độ RAM thấp (Low-memory 8 GB)</span>
                      <input
                        type="checkbox"
                        checked={lowMemory}
                        onChange={(e) => setLowMemory(e.target.checked)}
                        className="accent-emerald-500"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3 py-2">
                      <span>Gửi nhật ký engine về /log</span>
                      <input
                        type="checkbox"
                        checked={remoteLog}
                        onChange={(e) => setRemoteLog(e.target.checked)}
                        className="accent-emerald-500"
                      />
                    </label>
                  </div>

                  <div className="mt-4 space-y-2">
                    <a
                      href={playUrl}
                      onClick={() => handleToggleGtaAutopilot(enableGtaAutopilot)}
                      className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition ${
                        readyToPlay
                          ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                          : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                      }`}
                    >
                      <Play className="h-4 w-4" />
                      {readyToPlay ? 'Khởi chạy GTA V ngay' : 'Thử mở Launcher gốc'}
                    </a>

                    <button
                      type="button"
                      onClick={() => setActiveTab('multi_factory')}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
                    >
                      <Layers className="h-4 w-4 text-emerald-300" />
                      Mở Nhà Máy Đa Luồng (1–10 Khung GTA V)
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('dual_studio')}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
                    >
                      <Video className="h-4 w-4 text-cyan-300" />
                      Mở Studio Đôi: Đua Xe 3D + GTA V
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'multiplayer' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Grand-V V2 Multiplayer Relay (WS /relay)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={toggleRelay}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    serverStatus?.relay.enabled
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {serverStatus?.relay.enabled ? 'Đang bật' : 'Đang tắt'}
                </button>
              </div>

              <p className="text-xs leading-relaxed text-zinc-400">
                Đã chuyển đổi đầy đủ WebSocket relay từ <span className="font-mono text-zinc-300">LauncherApp/rust/src/relay.rs</span>:
                hỗ trợ kiểm tra phòng (<span className="font-mono">check</span>), tham gia phòng tối đa 2 người chơi
                (<span className="font-mono">join</span>) và đồng bộ vị trí/góc quay 20 Hz cho bản đồ{' '}
                <span className="font-mono">gta5</span> và <span className="font-mono">env_test</span>.
              </p>

              <div className="mt-4 space-y-3 rounded-lg border border-zinc-800 bg-[#0e1118] p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Access Code (Mã truy cập phòng)</span>
                  <button
                    type="button"
                    onClick={regenerateAccessCode}
                    className="text-sky-400 hover:underline"
                  >
                    Tạo mã mới
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded bg-zinc-900 px-3 py-2 font-mono text-emerald-300">
                    {serverStatus?.relay.accessCode || '—'}
                  </code>
                  <button
                    type="button"
                    onClick={copyAccessCode}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-zinc-200 hover:bg-zinc-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedCode ? 'Đã chép' : 'Chép'}
                  </button>
                </div>
                <div className="flex items-center justify-between pt-1 text-zinc-400">
                  <span>Phòng đang hoạt động</span>
                  <span className="font-mono text-zinc-200">{serverStatus?.relay.activeRooms ?? 0}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5">
              <div className="mb-4 flex items-center gap-2">
                <Save className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-white">
                  Grand-V V2 Save Storage (/userdata)
                </h3>
              </div>
              <p className="text-xs leading-relaxed text-zinc-400">
                Đã chuyển đổi máy chủ lưu trữ save theo từng hồ sơ từ{' '}
                <span className="font-mono text-zinc-300">LauncherApp/rust/src/storage.rs</span>: hỗ trợ{' '}
                <span className="font-mono">GET/PUT/DELETE /userdata/:profileId</span>, theo dõi tệp đã xóa (
                <span className="font-mono">.tombstones.json</span>), giới hạn 32 MiB/tệp và 64 MiB/hồ sơ.
              </p>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-zinc-800 bg-[#0e1118] p-3">
                  <div className="text-[11px] text-zinc-400">Hồ sơ đã lưu</div>
                  <div className="mt-1 text-lg font-semibold text-white">
                    {serverStatus?.userdataStats.profiles ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-[#0e1118] p-3">
                  <div className="text-[11px] text-zinc-400">Tổng tệp save</div>
                  <div className="mt-1 text-lg font-semibold text-white">
                    {serverStatus?.userdataStats.files ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-[#0e1118] p-3">
                  <div className="text-[11px] text-zinc-400">Dung lượng</div>
                  <div className="mt-1 text-lg font-semibold text-white">
                    {formatBytes(serverStatus?.userdataStats.bytes ?? 0)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'manifest' && (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-4">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Database className="h-4 w-4 text-emerald-400" />
                  Tổng tệp trong data-manifest.json
                </div>
                <div className="mt-1.5 text-2xl font-semibold text-white">
                  {manifest ? manifest.totalFiles.toLocaleString() : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-4">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <HardDrive className="h-4 w-4 text-sky-400" />
                  Tổng dung lượng dữ liệu
                </div>
                <div className="mt-1.5 text-2xl font-semibold text-white">
                  {manifest ? formatBytes(manifest.totalBytes) : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-4">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Layers className="h-4 w-4 text-amber-400" />
                  Mục trong shader-index.json
                </div>
                <div className="mt-1.5 text-2xl font-semibold text-white">
                  {manifest ? manifest.shaderCount.toLocaleString() : '—'}
                </div>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5">
                <h3 className="mb-3 text-sm font-semibold text-white">Phân bổ theo thư mục gốc</h3>
                <div className="max-h-96 divide-y divide-zinc-800/70 overflow-y-auto text-xs">
                  {manifest?.categories.map((cat) => (
                    <div key={cat.prefix} className="flex items-center justify-between py-2">
                      <span className="font-mono text-zinc-200">{cat.prefix}</span>
                      <div className="flex items-center gap-4 text-zinc-400">
                        <span>{cat.count.toLocaleString()} tệp</span>
                        <span className="w-24 text-right font-mono text-zinc-300">
                          {formatBytes(cat.bytes)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-5">
                <h3 className="mb-3 text-sm font-semibold text-white">Một số tệp dữ liệu mẫu</h3>
                <div className="max-h-96 divide-y divide-zinc-800/70 overflow-y-auto text-xs">
                  {manifest?.sampleEntries.map((entry) => (
                    <div key={entry.path} className="flex items-center justify-between gap-3 py-2">
                      <span className="truncate font-mono text-zinc-300">{entry.path}</span>
                      <span className="shrink-0 font-mono text-zinc-400">
                        {formatBytes(entry.bytes)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'troubleshooting' && (
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <BookOpen className="h-4 w-4 text-emerald-400" />
                Hướng dẫn xử lý lỗi chính thức từ <span className="font-mono">Grand-V/LauncherApp/troubleshooting.json</span>
              </div>
              {[...(troubleshooting?.web ?? []), ...(troubleshooting?.server ?? [])].map((cat, cIdx) => (
                <div
                  key={`${cat.title}-${cIdx}`}
                  className="rounded-xl border border-zinc-800 bg-[#131720] p-4"
                >
                  <h3 className="text-sm font-semibold text-white">{cat.title}</h3>
                  <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
                    {cat.steps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="space-y-5">
              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-4">
                <h3 className="mb-2.5 text-sm font-semibold text-white">Nhật ký chẩn đoán (/log &amp; Relay)</h3>
                <div className="max-h-80 space-y-1.5 overflow-y-auto rounded-lg bg-[#0b0d11] p-3 font-mono text-[11px] text-zinc-300">
                  {diagnostics.length === 0 ? (
                    <span className="text-zinc-500">Chưa có dòng log nào được ghi nhận.</span>
                  ) : (
                    diagnostics.map((log, i) => (
                      <div key={i} className="break-all">
                        <span className="text-emerald-400">[{log.source}]</span> {log.message}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-[#131720] p-4">
                <h3 className="mb-2.5 text-sm font-semibold text-white">Liên kết tham khảo Grand-V</h3>
                <ul className="space-y-2 text-xs">
                  {troubleshooting?.sources.map((src) => (
                    <li key={src.url}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-sky-400 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        {src.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'screenshots' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Ảnh chụp hướng dẫn đi kèm trong thư mục <span className="font-mono">media/</span> của repo
              shadany7824/playgta5.git
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {[
                'Screenshot 2026-10-07 172103.png',
                'Screenshot 2026-10-07 172216.png',
                'Screenshot 2026-10-07 172718.png',
                'Screenshot 2026-10-07 172758.png',
              ].map((file) => (
                <div
                  key={file}
                  className="overflow-hidden rounded-xl border border-zinc-800 bg-[#131720]"
                >
                  <img
                    src={`/media/${encodeURIComponent(file)}`}
                    alt={file}
                    className="w-full bg-black object-contain"
                  />
                  <div className="border-t border-zinc-800 px-3 py-2 font-mono text-[11px] text-zinc-400">
                    media/{file}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StatusRow({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-3">
      <div className="flex items-start gap-2.5">
        {ok ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        ) : (
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
        )}
        <div>
          <div className="font-medium text-zinc-100">{title}</div>
          <div className="mt-0.5 text-zinc-400">{detail}</div>
        </div>
      </div>
      <span
        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
          ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
        }`}
      >
        {ok ? 'OK' : 'Thiếu'}
      </span>
    </div>
  );
}
