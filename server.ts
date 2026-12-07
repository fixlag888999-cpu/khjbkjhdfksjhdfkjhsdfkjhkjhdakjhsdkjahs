import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, 'playgta5-assets');
const GRANDV_DIR = path.join(ASSETS_DIR, 'grandv');
const MIRROR_DIR = path.join(ROOT_DIR, 'mirror', 'playgta5.com');
const DATA_STORE_DIR = path.join(ROOT_DIR, 'grandv-userdata');
const BUILD_PREFIX = '/b/8b0b5899ed';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.bin': 'application/octet-stream',
  '.rpf': 'application/octet-stream',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wgsl': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
};

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function setIsolationHeaders(res: express.Response, allowCrossOriginEmbed = false): void {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader(
    'Cross-Origin-Resource-Policy',
    allowCrossOriginEmbed ? 'cross-origin' : 'cross-origin'
  );
  res.setHeader('Accept-Ranges', 'bytes');
}

function safeResolve(baseDir: string, relPath: string): string | null {
  const cleaned = relPath.replace(/^\/+/, '');
  if (cleaned.includes('\0') || cleaned.includes('\\')) return null;
  const resolved = path.resolve(baseDir, cleaned);
  const baseWithSep = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (resolved !== baseDir && !resolved.startsWith(baseWithSep)) {
    return null;
  }
  return resolved;
}

function sendFileWithRanges(
  req: express.Request,
  res: express.Response,
  filePath: string
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      res.status(404).end('Not found');
      return;
    }
  } catch {
    res.status(404).end('Not found');
    return;
  }

  const size = stat.size;
  const contentType = getMimeType(filePath);
  const rangeHeader = req.headers.range;

  if (!rangeHeader) {
    res.status(200);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(size));
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) {
    res.status(416).end();
    return;
  }

  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;

  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) {
    res.status(416);
    res.setHeader('Content-Range', `bytes */${size}`);
    res.setHeader('Content-Length', '0');
    res.end();
    return;
  }

  res.status(206);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.setHeader('Content-Length', String(end - start + 1));
  fs.createReadStream(filePath, { start, end }).pipe(res);
}

const LOADER_ZETA_PRELUDE = `;(function(){try{var zc=new URLSearchParams(self.location.search).get('zeta_chan');if(zc&&typeof self.Worker==='function'){var OW=self.Worker;var WW=function(u,o){var s=typeof u==='string'?u:String(u||'');if(s.indexOf('wgpu_worker')!==-1&&s.indexOf('zeta_chan=')===-1){s+=(s.indexOf('?')!==-1?'&':'?')+'zeta_chan='+encodeURIComponent(zc);}return arguments.length>1?new OW(s,o):new OW(s);};WW.prototype=OW.prototype;try{Object.setPrototypeOf(WW,OW);}catch(e){}self.Worker=WW;}}catch(e){}})();\n`;

const WGPU_ZETA_PRELUDE = `;(function(){try{var zc=new URLSearchParams(self.location.search||'').get('zeta_chan');if(!zc||typeof BroadcastChannel==='undefined'||typeof GPUAdapter==='undefined'||typeof GPUDevice==='undefined'||typeof GPUCommandEncoder==='undefined'||typeof GPUQueue==='undefined'||typeof GPUTexture==='undefined'||typeof GPUCanvasContext==='undefined')return;var zBc=new BroadcastChannel(zc);var zDev=null,zSwap=null,zSrc=null,zSeen=false,zBusy=false,zLastAt=0,zTex=null,zView=null,zBuf=null,zPipe=null,zPipeSrgb=null,zLayout=null,zLayoutSrgb=null;var v2t=new WeakMap(),bg2t=new WeakMap();var oReq=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=function(){return oReq.apply(this,arguments).then(function(d){zDev=d;zTex=null;zView=null;zBuf=null;zPipe=null;zPipeSrgb=null;zLayout=null;zLayoutSrgb=null;try{d.lost.then(function(){zDev=null;zTex=null;zView=null;zBuf=null;zPipe=null;zPipeSrgb=null;zLayout=null;zLayoutSrgb=null;});}catch(e){}return d;});};var oGetCur=GPUCanvasContext.prototype.getCurrentTexture;GPUCanvasContext.prototype.getCurrentTexture=function(){var t=oGetCur.call(this);zSwap=t;return t;};var oCreView=GPUTexture.prototype.createView;GPUTexture.prototype.createView=function(){var v=oCreView.apply(this,arguments);v2t.set(v,this);return v;};var oCreBG=GPUDevice.prototype.createBindGroup;GPUDevice.prototype.createBindGroup=function(desc){var bg=oCreBG.apply(this,arguments);try{if(desc&&desc.entries&&desc.entries.length<=4){for(var i=0;i<desc.entries.length;i++){var t=v2t.get(desc.entries[i].resource);if(t&&t.dimension==='2d'&&(t.sampleCount||1)===1&&(t.usage&GPUTextureUsage.TEXTURE_BINDING)){bg2t.set(bg,t);break;}}}}catch(e){}return bg;};var oBegRP=GPUCommandEncoder.prototype.beginRenderPass;GPUCommandEncoder.prototype.beginRenderPass=function(desc){var p=oBegRP.apply(this,arguments);try{var v0=desc&&desc.colorAttachments&&desc.colorAttachments[0]&&desc.colorAttachments[0].view;if(v0&&zSwap&&v2t.get(v0)===zSwap){var oSetBG=p.setBindGroup;p.setBindGroup=function(slot,bg){if(bg){var t=bg2t.get(bg);if(t&&(t.width||0)>=160&&(t.height||0)>=120){zSrc=t;zSeen=true;}}return oSetBG.apply(this,arguments);};}}catch(e){}return p;};function ensurePipe(d){if(zPipe&&zPipeSrgb)return true;try{if(!zTex){zTex=d.createTexture({size:[512,288,1],format:'rgba8unorm',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});zView=zTex.createView();zBuf=d.createBuffer({size:512*288*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});}var vs='@group(0) @binding(0) var src: texture_2d<f32>;\\n@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {\\n  var p = array<vec2f, 3>(vec2f(-1.0,-1.0),vec2f(3.0,-1.0),vec2f(-1.0,3.0));\\n  return vec4f(p[i],0.0,1.0);\\n}\\n';var modLin=d.createShaderModule({code:vs+'@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {\\n  let uv = clamp(pos.xy / vec2f(512.0, 288.0), vec2f(0.0), vec2f(0.9999));\\n  let dim = vec2f(textureDimensions(src, 0));\\n  return textureLoad(src, vec2i(uv * dim), 0);\\n}'});var modSrgb=d.createShaderModule({code:vs+'@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {\\n  let uv = clamp(pos.xy / vec2f(512.0, 288.0), vec2f(0.0), vec2f(0.9999));\\n  let dim = vec2f(textureDimensions(src, 0));\\n  let c = textureLoad(src, vec2i(uv * dim), 0);\\n  return vec4f(pow(max(c.rgb, vec3f(0.0)), vec3f(0.454545)), c.a);\\n}'});zPipe=d.createRenderPipeline({layout:'auto',vertex:{module:modLin,entryPoint:'vs'},fragment:{module:modLin,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});zLayout=zPipe.getBindGroupLayout(0);zPipeSrgb=d.createRenderPipeline({layout:'auto',vertex:{module:modSrgb,entryPoint:'vs'},fragment:{module:modSrgb,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});zLayoutSrgb=zPipeSrgb.getBindGroupLayout(0);return true;}catch(e){return false;}}var oSub=GPUQueue.prototype.submit;GPUQueue.prototype.submit=function(cbs){var r=oSub.apply(this,arguments);if(zSeen&&zSrc&&!zBusy&&zDev){zSeen=false;var now=performance.now();if(now-zLastAt>=140&&ensurePipe(zDev)){zLastAt=now;zBusy=true;try{var isSrgb=typeof zSrc.format==='string'&&zSrc.format.indexOf('srgb')!==-1;var sv=zSrc.createView({dimension:'2d',baseMipLevel:0,mipLevelCount:1});var bg=zDev.createBindGroup({layout:isSrgb?zLayoutSrgb:zLayout,entries:[{binding:0,resource:sv}]});var enc=zDev.createCommandEncoder();var rp=enc.beginRenderPass({colorAttachments:[{view:zView,loadOp:'clear',storeOp:'store'}]});rp.setPipeline(isSrgb?zPipeSrgb:zPipe);rp.setBindGroup(0,bg);rp.draw(3);rp.end();enc.copyTextureToBuffer({texture:zTex},{buffer:zBuf,bytesPerRow:2048,rowsPerImage:288},{width:512,height:288});oSub.call(this,[enc.finish()]);zBuf.mapAsync(GPUMapMode.READ).then(function(){var mv=new Uint8Array(zBuf.getMappedRange());var out=new Uint8ClampedArray(mv.length);out.set(mv);zBuf.unmap();zBc.postMessage({type:'zeta-frame',w:512,h:288,pixels:out});}).catch(function(){try{zBuf.unmap();}catch(_){}}).finally(function(){zBusy=false;});}catch(e){zBusy=false;}}}return r;};}catch(e){}})();\n`;

function sendPatchedHtml(res: express.Response, filePath: string): void {
  try {
    let out = fs.readFileSync(filePath, 'utf8')
      .replace(/<meta[^>]*http-equiv\s*=\s*["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi, '');
    if (!out.includes('/sw-guard.js')) {
      const tag = '<script src="/sw-guard.js?v=zeta6"></script>';
      out = /<head(\s[^>]*)?>/i.test(out)
        ? out.replace(/<head(\s[^>]*)?>/i, (m) => `${m}\n${tag}`)
        : `${tag}\n${out}`;
    }
    if (!out.includes('/gta-studio.js')) {
      const studioTag = '<script src="/gta-studio.js?v=zeta6" defer></script>';
      out = /<\/head>/i.test(out)
        ? out.replace(/<\/head>/i, `${studioTag}\n</head>`)
        : `${out}\n${studioTag}`;
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.send(out);
  } catch {
    res.status(404).end('Not found');
  }
}

function sendPatchedWorkerJs(res: express.Response, filePath: string, prelude: string): void {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    res.status(200);
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.send(prelude + raw);
  } catch {
    res.status(404).end('Not found');
  }
}

function countFilesRecursive(dir: string, limit = 10000): number {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  const stack = [dir];
  while (stack.length > 0 && count < limit) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        stack.push(path.join(current, entry.name));
      } else if (entry.isFile() && !entry.name.endsWith('.part')) {
        count++;
        if (count >= limit) break;
      }
    }
  }
  return count;
}

function findWasmInMirror(): { path: string; bytes: number; buildId: string } | null {
  const bDir = path.join(MIRROR_DIR, 'b');
  if (!fs.existsSync(bDir)) return null;
  try {
    for (const entry of fs.readdirSync(bDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const wasm = path.join(bDir, entry.name, 'game.wasm');
      if (fs.existsSync(wasm) && fs.statSync(wasm).isFile()) {
        return { path: wasm, bytes: fs.statSync(wasm).size, buildId: entry.name };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function getMirrorStatus() {
  const mirrorExists = fs.existsSync(MIRROR_DIR);
  const grandvMarker = fs.existsSync(path.join(ROOT_DIR, 'grandv-assets.json'));
  const launcherHtml = fs.existsSync(path.join(MIRROR_DIR, 'launcher.html'));
  const wasmInfo = findWasmInMirror();
  const bootsetPath = path.join(MIRROR_DIR, 'data', 'bootset.json');
  const pipelinesPath = wasmInfo
    ? path.join(path.dirname(wasmInfo.path), 'shaders', 'pipelines.json')
    : path.join(MIRROR_DIR, 'b', '8b0b5899ed', 'shaders', 'pipelines.json');
  const audioWorkletPath = wasmInfo
    ? path.join(path.dirname(wasmInfo.path), 'audio-worklet.js')
    : path.join(MIRROR_DIR, 'b', '8b0b5899ed', 'audio-worklet.js');

  const hasWasm = Boolean(wasmInfo);
  const wasmBytes = wasmInfo ? wasmInfo.bytes : 0;
  const hasBootset = fs.existsSync(bootsetPath);
  const hasPipelines = fs.existsSync(pipelinesPath);
  const hasAudioWorklet = fs.existsSync(audioWorkletPath);
  const dataFileCount = countFilesRecursive(path.join(MIRROR_DIR, 'data'));

  let snapshotStatus: Record<string, unknown> | null = null;
  try {
    snapshotStatus = JSON.parse(
      fs.readFileSync(path.join(ASSETS_DIR, 'snapshot', 'status.json'), 'utf8')
    );
  } catch {
    snapshotStatus = null;
  }

  return {
    mirrorDirExists: mirrorExists,
    grandvV2Detected: launcherHtml || grandvMarker,
    detectedBuildId: wasmInfo?.buildId || null,
    readyToBootFromDisk: (hasWasm && hasBootset && hasPipelines) || launcherHtml,
    checks: {
      gameWasm: { present: hasWasm, bytes: wasmBytes, expectedBytes: 63201802 },
      bootsetJson: { present: hasBootset },
      pipelinesJson: { present: hasPipelines },
      audioWorklet: { present: hasAudioWorklet },
      launcherHtml: { present: launcherHtml },
      dataFileCount,
    },
    snapshotStatus,
  };
}

let cachedManifestSummary: {
  totalFiles: number;
  totalBytes: number;
  categories: Array<{ prefix: string; count: number; bytes: number }>;
  sampleEntries: Array<{ path: string; bytes: number }>;
  shaderCount: number;
} | null = null;

function getManifestSummary() {
  if (cachedManifestSummary) return cachedManifestSummary;

  const categoriesMap = new Map<string, { count: number; bytes: number }>();
  const sampleEntries: Array<{ path: string; bytes: number }> = [];
  let totalFiles = 0;
  let totalBytes = 0;

  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(ASSETS_DIR, 'data-manifest.json'), 'utf8')
    );
    const filesArr = Array.isArray(raw) ? raw : raw.files;
    if (Array.isArray(filesArr)) {
      for (const item of filesArr) {
        const p = Array.isArray(item)
          ? String(item[0] || '')
          : String(item.path || item.name || '');
        const b = Array.isArray(item)
          ? Number(item[1] ?? 0)
          : Number(item.bytes ?? item.size ?? 0);
        if (!p) continue;
        totalFiles++;
        totalBytes += b;
        const top = p.split('/').slice(0, 2).join('/') || 'root';
        const prev = categoriesMap.get(top) || { count: 0, bytes: 0 };
        prev.count++;
        prev.bytes += b;
        categoriesMap.set(top, prev);
        if (sampleEntries.length < 40) {
          sampleEntries.push({ path: p, bytes: b });
        }
      }
    }
  } catch {
    // ignore malformed manifest
  }

  let shaderCount = 0;
  try {
    const shadersRaw = JSON.parse(
      fs.readFileSync(path.join(ASSETS_DIR, 'shader-index.json'), 'utf8')
    );
    if (Array.isArray(shadersRaw)) {
      shaderCount = shadersRaw.length;
    } else if (shadersRaw && typeof shadersRaw === 'object') {
      shaderCount = Object.keys(shadersRaw).length;
    }
  } catch {
    shaderCount = 0;
  }

  const categories = Array.from(categoriesMap.entries())
    .map(([prefix, info]) => ({ prefix, ...info }))
    .sort((a, b) => b.bytes - a.bytes);

  cachedManifestSummary = {
    totalFiles,
    totalBytes,
    categories,
    sampleEntries,
    shaderCount,
  };
  return cachedManifestSummary;
}

// ---- Grand-V V2 Diagnostics Log Ring Buffer ----
const DIAG_LOG_PATH = path.join(ROOT_DIR, 'grandv-diagnostics.log');
const diagnosticLogs: Array<{ ts: string; source: string; message: string }> = [];
try {
  if (fs.existsSync(DIAG_LOG_PATH)) {
    const lines = fs.readFileSync(DIAG_LOG_PATH, 'utf8').trim().split('\n').slice(-200);
    for (const line of lines) {
      try {
        diagnosticLogs.push(JSON.parse(line));
      } catch {
        // ignore malformed line
      }
    }
  }
} catch {
  // ignore read failure
}

function recordDiagnostic(source: string, message: string): void {
  const entry = {
    ts: new Date().toISOString(),
    source,
    message: message.slice(0, 500),
  };
  diagnosticLogs.push(entry);
  if (diagnosticLogs.length > 200) {
    diagnosticLogs.shift();
  }
  try {
    fs.appendFileSync(DIAG_LOG_PATH, JSON.stringify(entry) + '\n');
  } catch {
    // ignore write failure
  }
}

// ---- Grand-V V2 Userdata Save Storage (port of storage.rs) ----
const MAX_SAVE_FILE = 32 * 1024 * 1024;
const MAX_SAVE_PROFILE = 64 * 1024 * 1024;

function isValidProfileId(val: string): boolean {
  return /^[0-9a-f]{32}$/.test(val);
}

function isValidUserdataPath(p: string): boolean {
  if (!p.startsWith('/userdata/') || p.length > 1024 || p.includes('\\') || p.includes('\0')) {
    return false;
  }
  const parts = p.slice(10).split('/');
  const reserved = new Set(['CON', 'PRN', 'AUX', 'NUL']);
  return parts.every((part) => {
    if (!part || part === '.' || part === '..' || part === '.tombstones.json') return false;
    if (part.includes(':') || part.endsWith(' ') || part.endsWith('.')) return false;
    const base = part.split('.')[0].toUpperCase();
    if (reserved.has(base)) return false;
    if (/^(COM|LPT)[1-9]$/.test(base)) return false;
    return true;
  });
}

function decodeBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function readTombstones(profileRoot: string): Record<string, number> {
  const tPath = path.join(profileRoot, '.tombstones.json');
  if (!fs.existsSync(tPath)) return {};
  const raw = JSON.parse(fs.readFileSync(tPath, 'utf8'));
  if (Array.isArray(raw)) {
    const out: Record<string, number> = {};
    for (const k of raw) {
      if (typeof k === 'string') out[k] = 0;
    }
    return out;
  }
  if (raw && typeof raw === 'object') {
    return raw as Record<string, number>;
  }
  throw new Error('Invalid tombstones');
}

function updateTombstone(profileRoot: string, relKey: string, deleted: boolean): void {
  const rows = readTombstones(profileRoot);
  if (deleted) {
    rows[relKey] = Date.now();
  } else {
    delete rows[relKey];
  }
  fs.mkdirSync(profileRoot, { recursive: true });
  fs.writeFileSync(path.join(profileRoot, '.tombstones.json'), JSON.stringify(rows));
}

function getProfileStorageStats(): { profiles: number; files: number; bytes: number } {
  if (!fs.existsSync(DATA_STORE_DIR)) return { profiles: 0, files: 0, bytes: 0 };
  let profiles = 0;
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(DATA_STORE_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isValidProfileId(entry.name)) continue;
    profiles++;
    const stack = [path.join(DATA_STORE_DIR, entry.name)];
    while (stack.length) {
      const dir = stack.pop()!;
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name);
        if (item.isDirectory()) {
          stack.push(full);
        } else if (item.isFile() && item.name !== '.tombstones.json') {
          files++;
          bytes += fs.statSync(full).size;
        }
      }
    }
  }
  return { profiles, files, bytes };
}

// ---- Grand-V V2 Multiplayer Relay (port of relay.rs) ----
interface RelayPeer {
  id: string;
  ws: WebSocket;
  latest: Map<string, string>;
  lastSeq: number;
  tokens: number;
  lastTokenAt: number;
}

interface RelayRoom {
  build: string;
  map: string;
  peers: Map<string, RelayPeer>;
}

const relayState = {
  enabled: true,
  accessCode: crypto.randomBytes(12).toString('base64url'),
  rooms: new Map<string, RelayRoom>(),
};

function isRelayIdentifier(val: unknown, max: number, allowDots: boolean): val is string {
  if (typeof val !== 'string' || !val || val.length > max) return false;
  for (let i = 0; i < val.length; i++) {
    const code = val.charCodeAt(i);
    const ok =
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 95 ||
      code === 45 ||
      (allowDots && code === 46);
    if (!ok) return false;
  }
  return true;
}

function validateRelayPose(msg: unknown): Record<string, unknown> | null {
  if (!msg || typeof msg !== 'object') return null;
  const m = msg as Record<string, unknown>;
  if (m.type !== 'pose') return null;
  if (typeof m.seq !== 'number' || !Number.isInteger(m.seq) || m.seq < 0 || m.seq > 2147483647) {
    return null;
  }
  if (typeof m.model !== 'number' || !Number.isInteger(m.model) || m.model < 0 || m.model > 0xffffffff) {
    return null;
  }
  for (const [field, limit] of [
    ['position', 20000],
    ['rotation', 360],
  ] as const) {
    const arr = m[field];
    if (
      !Array.isArray(arr) ||
      arr.length !== 3 ||
      !arr.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= limit)
    ) {
      return null;
    }
  }
  return {
    type: 'pose',
    seq: m.seq,
    model: m.model,
    position: m.position,
    rotation: m.rotation,
  };
}

function handleRelayConnection(ws: WebSocket): void {
  if (!relayState.enabled) {
    ws.close(1013, 'Multiplayer relay disabled');
    return;
  }

  let initialized = false;
  let peerId = '';
  let roomName = '';
  let peerObj: RelayPeer | null = null;
  let flushTimer: NodeJS.Timeout | null = null;

  const helloTimeout = setTimeout(() => {
    if (!initialized) {
      ws.close(1008, 'Invalid or incomplete request');
    }
  }, 5000);

  const cleanup = () => {
    clearTimeout(helloTimeout);
    if (flushTimer) clearInterval(flushTimer);
    if (roomName && peerId) {
      const room = relayState.rooms.get(roomName);
      if (room && room.peers.has(peerId)) {
        room.peers.delete(peerId);
        recordDiagnostic('Relay', `Player ${peerId} left room ${roomName}`);
        for (const other of room.peers.values()) {
          other.latest.delete(peerId);
          if (other.ws.readyState === WebSocket.OPEN) {
            other.ws.send(JSON.stringify({ type: 'left', id: peerId }));
          }
        }
        if (room.peers.size === 0) {
          relayState.rooms.delete(roomName);
        }
      }
    }
  };

  ws.on('close', cleanup);
  ws.on('error', cleanup);

  ws.on('message', (raw, isBinary) => {
    if (isBinary) {
      ws.close(1008, 'Unsupported message');
      return;
    }
    const text = raw.toString('utf8');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text);
    } catch {
      ws.close(1008, 'Invalid JSON');
      return;
    }

    if (!initialized) {
      clearTimeout(helloTimeout);
      const isCheck = parsed.type === 'check';
      const isJoin = parsed.type === 'join';
      if ((!isCheck && !isJoin) || parsed.protocol !== 1) {
        ws.close(1008, 'Protocol mismatch');
        return;
      }
      const suppliedKey = typeof parsed.key === 'string' ? parsed.key.trim() : '';
      const a = Buffer.from(suppliedKey);
      const b = Buffer.from(relayState.accessCode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        recordDiagnostic('Relay', 'Request rejected: Join key rejected');
        ws.close(1008, 'Join key rejected');
        return;
      }
      if (!isRelayIdentifier(parsed.room, 32, false)) {
        ws.close(1008, 'Invalid room');
        return;
      }
      if (
        !isRelayIdentifier(parsed.build, 96, true) ||
        (parsed.map !== 'gta5' && parsed.map !== 'env_test')
      ) {
        ws.close(1008, 'Invalid build/map');
        return;
      }

      const targetRoom = parsed.room;
      const build = parsed.build;
      const map = parsed.map;
      const existing = relayState.rooms.get(targetRoom);

      if (existing && (existing.build !== build || existing.map !== map)) {
        ws.close(1008, 'Room build/map mismatch');
        return;
      }
      if (existing && existing.peers.size >= 2) {
        ws.close(1008, 'Room full');
        return;
      }

      if (isCheck) {
        const players = existing ? existing.peers.size : 0;
        recordDiagnostic('Relay', `Room ${targetRoom} checked: ${players}/2 players`);
        ws.send(JSON.stringify({ type: 'checked', players, capacity: 2 }));
        ws.close(1000, 'Check complete');
        return;
      }

      initialized = true;
      roomName = targetRoom;
      peerId = crypto.randomBytes(8).toString('hex');

      const room: RelayRoom = existing || {
        build,
        map,
        peers: new Map(),
      };
      if (!existing) relayState.rooms.set(roomName, room);

      const existingIds = Array.from(room.peers.keys());
      peerObj = {
        id: peerId,
        ws,
        latest: new Map(),
        lastSeq: -1,
        tokens: 30,
        lastTokenAt: Date.now(),
      };

      for (const other of room.peers.values()) {
        if (other.ws.readyState === WebSocket.OPEN) {
          other.ws.send(JSON.stringify({ type: 'joined', id: peerId }));
        }
      }
      room.peers.set(peerId, peerObj);
      recordDiagnostic('Relay', `Player ${peerId} joined room ${roomName}`);

      ws.send(
        JSON.stringify({
          type: 'welcome',
          protocol: 1,
          id: peerId,
          peers: existingIds,
          hz: 20,
        })
      );

      flushTimer = setInterval(() => {
        if (!peerObj || ws.readyState !== WebSocket.OPEN) return;
        if (peerObj.latest.size === 0) return;
        for (const payload of peerObj.latest.values()) {
          ws.send(payload);
        }
        peerObj.latest.clear();
      }, 50);
      return;
    }

    if (!peerObj) return;
    const now = Date.now();
    peerObj.tokens = Math.min(30, peerObj.tokens + ((now - peerObj.lastTokenAt) / 1000) * 25);
    peerObj.lastTokenAt = now;
    if (peerObj.tokens < 1) {
      ws.close(1008, 'Message rate exceeded');
      return;
    }
    peerObj.tokens -= 1;

    const pose = validateRelayPose(parsed);
    if (!pose) {
      ws.close(1008, 'Unsupported message');
      return;
    }
    const seq = pose.seq as number;
    if (seq <= peerObj.lastSeq) return;
    peerObj.lastSeq = seq;
    pose.id = peerId;
    const encoded = JSON.stringify(pose);
    const room = relayState.rooms.get(roomName);
    if (room) {
      for (const [otherId, other] of room.peers.entries()) {
        if (otherId !== peerId) {
          other.latest.set(peerId, encoded);
        }
      }
    }
  });
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/relay') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        handleRelayConnection(ws);
      });
    } else {
      socket.destroy();
    }
  });

  app.use((req, res, next) => {
    const isHtmlLike =
      req.path === '/' ||
      req.path === '/play' ||
      req.path === '/launcher.html' ||
      req.path === '/index.html' ||
      req.path.endsWith('.html');
    setIsolationHeaders(res, isHtmlLike);
    next();
  });

  app.get('/api/status', (_req, res) => {
    res.json({
      ...getMirrorStatus(),
      userdataStats: getProfileStorageStats(),
      relay: {
        enabled: relayState.enabled,
        accessCode: relayState.accessCode,
        activeRooms: relayState.rooms.size,
      },
    });
  });

  app.get('/api/manifest-summary', (_req, res) => {
    res.json(getManifestSummary());
  });

  app.get('/api/troubleshooting', (_req, res) => {
    const file = path.join(GRANDV_DIR, 'troubleshooting.json');
    if (fs.existsSync(file)) {
      res.sendFile(file);
    } else {
      res.status(404).json({ categories: [], sources: [] });
    }
  });

  app.get('/api/diagnostics', (_req, res) => {
    res.json({ logs: diagnosticLogs });
  });

  app.post('/api/relay-config', express.json(), (req, res) => {
    const body = req.body || {};
    if (typeof body.enabled === 'boolean') {
      relayState.enabled = body.enabled;
    }
    if (body.regenerate === true) {
      relayState.accessCode = crypto.randomBytes(12).toString('base64url');
    } else if (typeof body.accessCode === 'string') {
      const trimmed = body.accessCode.trim();
      if (trimmed.length >= 4 && trimmed.length <= 128) {
        relayState.accessCode = trimmed;
      }
    }
    res.json({
      enabled: relayState.enabled,
      accessCode: relayState.accessCode,
      activeRooms: relayState.rooms.size,
    });
  });

  // ---- Tech #1: Same-Origin CORP-Safe Neural Vision Model Cache/Proxy (ssdlite_mobilenet_v2) ----
  const AI_MODEL_CACHE_DIR = path.join(ROOT_DIR, '.cache', 'ai-models', 'ssdlite_mobilenet_v2');
  const COCO_UPSTREAM_BASE = 'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2';

  app.get('/ai-vision/models/ssdlite_mobilenet_v2/:fileName', async (req, res) => {
    const fileName = String(req.params.fileName || '');
    if (!/^[A-Za-z0-9._-]+$/.test(fileName) || fileName.includes('..')) {
      res.status(400).end('Invalid model asset filename');
      return;
    }

    const cachedPath = path.join(AI_MODEL_CACHE_DIR, fileName);
    const sendCached = (buf: Buffer) => {
      res.status(200);
      res.setHeader(
        'Content-Type',
        fileName.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/octet-stream'
      );
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(buf);
    };

    try {
      if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 0) {
        sendCached(fs.readFileSync(cachedPath));
        return;
      }
      const upstream = await fetch(`${COCO_UPSTREAM_BASE}/${encodeURIComponent(fileName)}`);
      if (!upstream.ok) {
        res.status(upstream.status).end(`Upstream model fetch failed: ${upstream.status}`);
        return;
      }
      const arr = Buffer.from(await upstream.arrayBuffer());
      fs.mkdirSync(AI_MODEL_CACHE_DIR, { recursive: true });
      fs.writeFileSync(cachedPath, arr);
      sendCached(arr);
    } catch (err) {
      recordDiagnostic('VisionModel', `Failed loading ${fileName}: ${err instanceof Error ? err.message : String(err)}`);
      res.status(502).end('Failed to fetch vision model asset');
    }
  });

  // ---- MOSS-ZETA System 2 Deliberate Brain + Tech #2 Spatial 2D Grounding API ----
  const ZETA_SYSTEM_INSTRUCTION = [
    'You are an intelligent, human-like GTA V player & Spatial Vision Brain watching the live game screen directly.',
    'You receive: (1) full 16:9 viewport frame, (2) bottom-left cropped GTA V minimap/radar, and (3) compact state/mode context (story vs sandbox).',
    'FIRST, read the actual screen like a human player:',
    '- Check for cutscenes (letterbox black bars, close-up character dialogue, no minimap) or pause/loading menus.',
    '- Read any bottom-center mission subtitle/objective text (yellow/white/blue/green text) and top-left dark instruction box (e.g. "Follow...", "Get in...", "Press E...", "Take out...").',
    '- Look at the minimap for yellow mission route/blip, blue ally/mission vehicle, red hostile blips, or police cones.',
    '- Check what physically blocks straight ahead (wall, pillar, car, fence) vs where the open street/corridor leads (`openRoadX`).',
    'PLAY STYLE:',
    '- If in `story` mode and a mission instruction/yellow objective/cutscene is active: FOLLOW THE STORY OBJECTIVE faithfully (do NOT shoot allies, follow NPCs, enter highlighted vehicles, press E/F/Enter/ArrowUp if prompted, shoot only hostile targets).',
    '- If in `sandbox` / free-roam combat: play aggressively like a skilled human ("Phong cách Hung bạo như người thật") — run/drive down open roads, lock onto visible pedestrians & police, shoot cleanly, hijack cars, evade police flanks when critically low HP, and NEVER walk, drive, or shoot into walls.',
    'Return strict JSON with:',
    '1. `instruction`: short concrete Vietnamese order (max 20 words) summarizing what is on screen and next exact move.',
    '2. `memory`: brief Vietnamese summary (max 40 words) of current story mission/surroundings, obstacles, and progress.',
    '3. `think`: brief tactical reasoning (max 22 words).',
    '4. `storyPhase`: one of FREE_ROAM, CUTSCENE, STORY_FOLLOW, STORY_DRIVE, STORY_SHOOTOUT, INTERACT_PROMPT, MENU_PROMPT.',
    '5. `storyObjective`: exact short Vietnamese translation/summary of any visible mission text/subtitle on screen (or "Tu do chien dau" if none).',
    '6. `recommendedKey`: one of NONE, KEY_E, KEY_F, ENTER, SPACE, ARROW_UP, TAB.',
    '7. `tactic`: one of HIGH_SPEED_CRUISE, GPS_PURSUIT, OVERTAKE_EVADE, DISMOUNT_ENGAGE, POLICE_WARFARE, DRIVE_BY_CHAOS, RELOCATE_VEHICLE, RECOVERY_CLEAR, STORY_OBJECTIVE.',
    '8. `combatPreference`: one of HOLD_FIRE, DRIVE_BY, RIFLE_BURST, HEAVY_RPG, SHOTGUN_CLOSE.',
    '9. `speedPolicy`: one of SPRINT_MAX, CRUISE_SMOOTH, CAUTION_CORNER, BRAKE_HOLD.',
    '10. `aggressionAction`: one of HUNT_SHOOT_PED, POLICE_AMBUSH, HIJACK_CAR, RAM_DRIVEBY, EVADE_FLANK_COP, SEEK_STREET, FOLLOW_STORY.',
    '11. `openRoadX`: float from -1.0 (far left) to +1.0 (far right) pointing to the clearest open road/corridor or story destination (0.0 = straight ahead).',
    '12. `wallAhead`: boolean true ONLY if a solid wall/building/barrier blocks within 3 meters straight ahead.',
    '13. `spatialTargets`: up to 5 visible enemy/ped/police/car bounding boxes on screen in 0..1000 `[ymin, xmin, ymax, xmax]` (exclude player character/own car at bottom-center).',
  ].join('\n');

  let zetaQuotaCooldownUntil = 0;
  let zetaLastCooldownMsg = '';

  app.post('/api/zeta/brain', express.json({ limit: '4mb' }), async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured in server environment secrets.',
      });
      return;
    }

    if (Date.now() < zetaQuotaCooldownUntil) {
      res.status(503).json({
        ok: false,
        error: zetaLastCooldownMsg || 'Gemini temporary cooldown active.',
      });
      return;
    }

    const body = (req.body || {}) as {
      fullFrameBase64?: unknown;
      minimapBase64?: unknown;
      triggerReason?: unknown;
      scenarioLabel?: unknown;
      gameMode?: unknown;
      currentInstruction?: unknown;
      currentMemory?: unknown;
      currentThink?: unknown;
      perception?: Record<string, unknown>;
      recentPackages?: unknown;
    };

    const stripDataUrl = (val: unknown): { mimeType: string; data: string } | null => {
      if (typeof val !== 'string' || !val.trim()) return null;
      const trimmed = val.trim();
      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
      if (match && match[2].length >= 64) {
        return { mimeType: match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase(), data: match[2] };
      }
      if (/^[A-Za-z0-9+/=]{64,}$/.test(trimmed)) {
        return { mimeType: 'image/jpeg', data: trimmed };
      }
      return null;
    };

    const fullImg = stripDataUrl(body.fullFrameBase64);
    const minimapImg = stripDataUrl(body.minimapBase64);
    if (!fullImg && !minimapImg) {
      res.status(400).json({
        ok: false,
        error: 'Missing valid fullFrameBase64 or minimapBase64 image payload.',
      });
      return;
    }

    const t0 = Date.now();
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const parts: Array<Record<string, unknown>> = [];
      if (fullImg) {
        parts.push({ inlineData: fullImg });
      }
      if (minimapImg) {
        parts.push({ inlineData: minimapImg });
      }

      const contextText = JSON.stringify({
        gameMode: String(body.gameMode || 'sandbox'),
        triggerReason: String(body.triggerReason || 'periodic_stage_refresh'),
        scenarioLabel: String(body.scenarioLabel || 'aggressive_gta'),
        previousState: {
          instruction: String(body.currentInstruction || ''),
          memory: String(body.currentMemory || ''),
          think: String(body.currentThink || ''),
        },
        perception: body.perception || {},
        recentCompactPackages: Array.isArray(body.recentPackages) ? body.recentPackages.slice(-5) : [],
      });

      parts.push({
        text: `Observe this live GTA V screen + minimap like a human gamer. Read any mission text/subtitles/key prompts, detect walls vs open road direction, and mark visible 2D boxes for threats or targets.\nContext: ${contextText}`,
      });

      const callBrainModel = async (modelName: string) =>
        ai.models.generateContent({
          model: modelName,
          contents: { parts: parts as any },
          config: {
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            systemInstruction: ZETA_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                instruction: { type: Type.STRING },
                memory: { type: Type.STRING },
                think: { type: Type.STRING },
                storyPhase: { type: Type.STRING },
                storyObjective: { type: Type.STRING },
                recommendedKey: { type: Type.STRING },
                tactic: { type: Type.STRING },
                combatPreference: { type: Type.STRING },
                speedPolicy: { type: Type.STRING },
                aggressionAction: { type: Type.STRING },
                openRoadX: { type: Type.NUMBER },
                wallAhead: { type: Type.BOOLEAN },
                spatialTargets: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      box_2d: {
                        type: Type.ARRAY,
                        items: { type: Type.NUMBER },
                      },
                    },
                    required: ['label', 'box_2d'],
                  },
                },
              },
              required: [
                'instruction',
                'memory',
                'think',
                'storyPhase',
                'storyObjective',
                'recommendedKey',
                'tactic',
                'combatPreference',
                'speedPolicy',
                'aggressionAction',
                'openRoadX',
                'wallAhead',
              ],
            },
          },
        });

      let response;
      try {
        response = await callBrainModel('gemini-3.1-flash-lite');
      } catch (liteErr: any) {
        const liteStatus = typeof liteErr?.status === 'number' ? liteErr.status : 0;
        if (liteStatus === 404 || liteStatus === 400 || liteStatus === 503 || liteStatus === 429) {
          response = await callBrainModel('gemini-4-hydrogen');
        } else {
          throw liteErr;
        }
      }

      const rawText = (response.text ?? '{}').trim();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        res.status(502).json({
          ok: false,
          error: 'Model returned non-JSON response.',
          rawText: rawText.slice(0, 300),
        });
        return;
      }

      const spatialTargets = Array.isArray(parsed.spatialTargets)
        ? parsed.spatialTargets
            .filter((item: any) => item && Array.isArray(item.box_2d) && item.box_2d.length === 4)
            .slice(0, 5)
            .map((item: any) => ({
              label: String(item.label || 'target'),
              box_2d: item.box_2d.map((n: unknown) => Math.max(0, Math.min(1000, Number(n) || 0))),
            }))
        : [];

      res.json({
        ok: true,
        instruction: String(parsed.instruction || ''),
        memory: String(parsed.memory || ''),
        think: String(parsed.think || ''),
        storyPhase: String(parsed.storyPhase || 'FREE_ROAM'),
        storyObjective: String(parsed.storyObjective || ''),
        recommendedKey: String(parsed.recommendedKey || 'NONE'),
        tactic: String(parsed.tactic || 'POLICE_WARFARE'),
        combatPreference: String(parsed.combatPreference || 'RIFLE_BURST'),
        speedPolicy: String(parsed.speedPolicy || 'CRUISE_SMOOTH'),
        aggressionAction: String(parsed.aggressionAction || 'HUNT_SHOOT_PED'),
        openRoadX: Math.max(-1, Math.min(1, Number(parsed.openRoadX) || 0)),
        wallAhead: Boolean(parsed.wallAhead),
        spatialTargets,
        latencyMs: Date.now() - t0,
      });
    } catch (err: any) {
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 502;
      const message = err instanceof Error ? err.message : 'Gemini Brain inference failed';
      if (status === 429 || status === 503) {
        zetaQuotaCooldownUntil = Date.now() + 35_000;
        zetaLastCooldownMsg = message.slice(0, 220);
      }
      recordDiagnostic('ZetaBrain', `Error (${status}): ${message}`);
      res.status(status).json({
        ok: false,
        error: message,
      });
    }
  });

  app.get('/grandv/logo.png', (_req, res) => {
    const logo = path.join(GRANDV_DIR, 'grand-logo-v2.png');
    if (fs.existsSync(logo)) {
      res.sendFile(logo);
    } else {
      res.status(404).end();
    }
  });

  app.post('/log', express.text({ type: '*/*', limit: '256kb' }), (req, res) => {
    const text = typeof req.body === 'string' ? req.body.replace(/\0/g, '').trim() : '';
    if (text) {
      recordDiagnostic('Game', text);
    }
    res.status(204).end();
  });

  // ---- Grand-V V2 /userdata save endpoints ----
  app.get('/userdata/:profileId', (req, res) => {
    const { profileId } = req.params;
    if (!isValidProfileId(profileId)) {
      res.status(400).send('Invalid profile');
      return;
    }
    const profileRoot = safeResolve(DATA_STORE_DIR, profileId);
    if (!profileRoot || !fs.existsSync(profileRoot)) {
      res.json({ files: [], tombstones: [] });
      return;
    }
    try {
      const deleted = readTombstones(profileRoot);
      const files: Array<{ path: string; data: string; mtime: number }> = [];
      let total = 0;
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.isFile() && entry.name !== '.tombstones.json') {
            const rel = path.relative(profileRoot, full).replace(/\\/g, '/');
            const gamePath = `/userdata/${rel}`;
            if (deleted[rel] !== undefined || !isValidUserdataPath(gamePath)) continue;
            const st = fs.statSync(full);
            total += st.size;
            if (st.size > MAX_SAVE_FILE || total > MAX_SAVE_PROFILE) {
              throw new Error('Profile exceeds restore limit');
            }
            files.push({
              path: gamePath,
              data: fs.readFileSync(full).toString('base64'),
              mtime: Math.round(st.mtimeMs),
            });
          }
        }
      };
      walk(profileRoot);
      const tombstones = Object.entries(deleted)
        .filter(([p]) => isValidUserdataPath(`/userdata/${p}`))
        .map(([p, t]) => ({ path: `/userdata/${p}`, mtime: t }));
      res.json({ files, tombstones });
    } catch (err) {
      res.status(400).send(err instanceof Error ? err.message : 'Restore failed');
    }
  });

  app.put(
    '/userdata/:profileId/:encodedPath',
    express.raw({ type: '*/*', limit: '33mb' }),
    (req, res) => {
      try {
        const { profileId, encodedPath } = req.params;
        if (!isValidProfileId(profileId)) {
          res.status(400).send('Invalid profile');
          return;
        }
        const decoded = decodeBase64Url(encodedPath);
        if (!isValidUserdataPath(decoded)) {
          res.status(400).send('Invalid userdata path');
          return;
        }
        const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (bodyBuf.length > MAX_SAVE_FILE) {
          res.status(413).send('Save exceeds 32 MiB');
          return;
        }
        const profileRoot = safeResolve(DATA_STORE_DIR, profileId);
        if (!profileRoot) {
          res.status(400).send('Invalid profile root');
          return;
        }
        const rel = decoded.slice(10);
        const target = safeResolve(profileRoot, rel);
        if (!target) {
          res.status(400).send('Path escapes root');
          return;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, bodyBuf);
        const mtimeHeader = Number(req.headers['x-mtime']);
        if (Number.isFinite(mtimeHeader) && mtimeHeader > 0) {
          const sec = mtimeHeader / 1000;
          fs.utimesSync(target, sec, sec);
        }
        updateTombstone(profileRoot, rel, false);
        res.status(204).end();
      } catch (err) {
        res.status(400).send(err instanceof Error ? err.message : 'Save failed');
      }
    }
  );

  app.delete('/userdata/:profileId/:encodedPath', (req, res) => {
    try {
      const { profileId, encodedPath } = req.params;
      if (!isValidProfileId(profileId)) {
        res.status(400).send('Invalid profile');
        return;
      }
      const decoded = decodeBase64Url(encodedPath);
      if (!isValidUserdataPath(decoded)) {
        res.status(400).send('Invalid userdata path');
        return;
      }
      const profileRoot = safeResolve(DATA_STORE_DIR, profileId);
      if (!profileRoot) {
        res.status(400).send('Invalid profile root');
        return;
      }
      const rel = decoded.slice(10);
      const target = safeResolve(profileRoot, rel);
      if (!target) {
        res.status(400).send('Path escapes root');
        return;
      }
      updateTombstone(profileRoot, rel, true);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
      res.status(204).end();
    } catch (err) {
      res.status(400).send(err instanceof Error ? err.message : 'Delete failed');
    }
  });

  // Exact port of serve_local.py / Grand-V server.rs POST /data/batch
  app.post(
    '/data/batch',
    express.raw({ type: '*/*', limit: '1mb' }),
    (req, res) => {
      try {
        const bodyBuf = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(JSON.stringify(req.body ?? []));
        const runs = JSON.parse(bodyBuf.toString('utf8'));
        if (!Array.isArray(runs) || runs.length > 1000) {
          res.status(400).send('invalid batch');
          return;
        }

        const dataRoot = path.resolve(MIRROR_DIR, 'data');
        if (!fs.existsSync(dataRoot)) {
          res
            .status(404)
            .send('Mirror /data directory not present on server. Mount local mirror folder in Launcher.');
          return;
        }

        const selected: Array<{ file: string; start: number; len: number }> = [];
        let total = 0;
        for (const item of runs) {
          if (!Array.isArray(item) || item.length !== 3) {
            res.status(400).send('invalid batch entry');
            return;
          }
          const [name, startRaw, endRaw] = item;
          const start = Number(startRaw);
          const end = Number(endRaw);
          const file = safeResolve(dataRoot, String(name));
          if (!file || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
            res.status(400).send('invalid file/range');
            return;
          }
          if (!fs.existsSync(file)) {
            res.status(404).send(`missing data file: ${name}`);
            return;
          }
          const fileSize = fs.statSync(file).size;
          const len = Math.max(0, Math.min(end + 1, fileSize) - start);
          total += len;
          if (total > 64 * 1024 * 1024) {
            res.status(400).send('batch exceeds 64 MiB');
            return;
          }
          selected.push({ file, start, len });
        }

        const chunks: Buffer[] = [];
        for (const { file, start, len } of selected) {
          if (len === 0) continue;
          const fd = fs.openSync(file, 'r');
          try {
            const buf = Buffer.allocUnsafe(len);
            let offset = 0;
            while (offset < len) {
              const bytesRead = fs.readSync(fd, buf, offset, len - offset, start + offset);
              if (bytesRead === 0) break;
              offset += bytesRead;
            }
            chunks.push(offset === len ? buf : buf.subarray(0, offset));
          } finally {
            fs.closeSync(fd);
          }
        }

        let payload: Buffer = Buffer.concat(chunks);
        const compressed = req.query.gz === '1';
        if (compressed) {
          payload = zlib.gzipSync(payload, { level: 1 });
        }

        res.status(200);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', String(payload.length));
        res.setHeader('X-Run-Lengths', selected.map((s) => String(s.len)).join(','));
        if (compressed) {
          res.setHeader('Content-Encoding', 'gzip');
        }
        res.send(payload);
      } catch (err) {
        res.status(400).send(err instanceof Error ? err.message : 'Batch error');
      }
    }
  );

  // Serve repo screenshots (/media/*)
  app.use('/media', express.static(path.join(ASSETS_DIR, 'media')));

  // Serve Grand-V V2 /launcher.html, /game.html and V1 /play
  app.get(['/launcher.html', '/play'], (req, res) => {
    const mirrorLauncher = path.join(MIRROR_DIR, 'launcher.html');
    const mirrorIndex = path.join(MIRROR_DIR, 'index.html');
    const target = fs.existsSync(mirrorLauncher)
      ? mirrorLauncher
      : fs.existsSync(mirrorIndex)
      ? mirrorIndex
      : path.join(ASSETS_DIR, 'homepage.html');
    if (req.headers.range) {
      sendFileWithRanges(req, res, target);
    } else {
      sendPatchedHtml(res, target);
    }
  });

  app.get('/game.html', (req, res) => {
    const mirrorGame = path.join(MIRROR_DIR, 'game.html');
    if (fs.existsSync(mirrorGame)) {
      if (req.headers.range) sendFileWithRanges(req, res, mirrorGame);
      else sendPatchedHtml(res, mirrorGame);
      return;
    }
    if (getMirrorStatus().readyToBootFromDisk) {
      const hp = path.join(ASSETS_DIR, 'homepage.html');
      if (req.headers.range) sendFileWithRanges(req, res, hp);
      else sendPatchedHtml(res, hp);
      return;
    }
    res
      .status(404)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(
        '<!doctype html><html><body style="margin:0;background:#090d16;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;padding:20px"><div><h3 style="margin:0 0 8px;color:#fbbf24">Chưa gắn thư mục GrandV-assets</h3><p style="margin:0;font-size:13px;color:#94a3b8">Hãy mở tab trình duyệt độc lập và chọn thư mục GrandV-assets trong Launcher trước khi chạy GTA V.</p></div></body></html>'
      );
  });

  // Serve any /b/<buildId>/* (V1 or V2 builds from mirror first, fallback to repo JS workers)
  app.get('/b/:buildId/*', (req, res) => {
    const { buildId } = req.params;
    const prefix = `/b/${buildId}`;
    const rel = req.path.slice(prefix.length);
    const cleanName = rel.replace(/^\/+/, '');
    const mirrorTarget = safeResolve(path.join(MIRROR_DIR, 'b', buildId), rel);
    if (mirrorTarget && fs.existsSync(mirrorTarget) && fs.statSync(mirrorTarget).isFile()) {
      if (!req.headers.range && cleanName === 'loader.js') {
        sendPatchedWorkerJs(res, mirrorTarget, LOADER_ZETA_PRELUDE);
        return;
      }
      if (!req.headers.range && cleanName === 'wgpu_worker.js') {
        sendPatchedWorkerJs(res, mirrorTarget, WGPU_ZETA_PRELUDE);
        return;
      }
      sendFileWithRanges(req, res, mirrorTarget);
      return;
    }

    if (prefix === BUILD_PREFIX) {
      const allowedFallbacks = new Set([
        'game.js',
        'loader.js',
        'io_worker.js',
        'wgpu_worker.js',
      ]);
      if (allowedFallbacks.has(cleanName)) {
        const assetPath = path.join(ASSETS_DIR, cleanName);
        if (!req.headers.range && cleanName === 'loader.js') {
          sendPatchedWorkerJs(res, assetPath, LOADER_ZETA_PRELUDE);
          return;
        }
        if (!req.headers.range && cleanName === 'wgpu_worker.js') {
          sendPatchedWorkerJs(res, assetPath, WGPU_ZETA_PRELUDE);
          return;
        }
        sendFileWithRanges(req, res, assetPath);
        return;
      }
    }

    recordDiagnostic('404', `${req.method} ${req.path}`);
    res.status(404).send(`Missing runtime asset: ${req.path}`);
  });

  // Serve /data/* from mirror/playgta5.com/data if present, fallback manifest.json
  app.get('/data/*', (req, res) => {
    const rel = req.path.slice('/data/'.length);
    const mirrorTarget = safeResolve(path.join(MIRROR_DIR, 'data'), rel);
    if (mirrorTarget && fs.existsSync(mirrorTarget) && fs.statSync(mirrorTarget).isFile()) {
      sendFileWithRanges(req, res, mirrorTarget);
      return;
    }
    if (rel === 'manifest.json') {
      sendFileWithRanges(req, res, path.join(ASSETS_DIR, 'data-manifest.json'));
      return;
    }
    recordDiagnostic('404', `${req.method} ${req.path}`);
    res.status(404).send(`Missing game data asset: ${req.path}`);
  });

  // If full V1/V2 mirror is placed on disk, boot game directly at /
  app.get('/', (req, res, next) => {
    if (getMirrorStatus().readyToBootFromDisk) {
      const mirrorLauncher = path.join(MIRROR_DIR, 'launcher.html');
      const mirrorIndex = path.join(MIRROR_DIR, 'index.html');
      const target = fs.existsSync(mirrorLauncher)
        ? mirrorLauncher
        : fs.existsSync(mirrorIndex)
        ? mirrorIndex
        : path.join(ASSETS_DIR, 'homepage.html');
      sendFileWithRanges(req, res, target);
      return;
    }
    next();
  });

  app.use('/cars', express.static(path.join(ROOT_DIR, 'public', 'cars')));
  app.use('/audio', express.static(path.join(ROOT_DIR, 'public', 'audio')));

  app.get('/sw-mirror.js', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    next();
  });

  app.get('/sw-guard.js', (req, res) => {
    const guardFile = path.join(ROOT_DIR, 'public', 'sw-guard.js');
    if (fs.existsSync(guardFile)) {
      res.setHeader('Cache-Control', 'no-store, must-revalidate');
      sendFileWithRanges(req, res, guardFile);
    } else {
      res.status(404).end();
    }
  });

  app.get('/gta-studio.js', (req, res) => {
    const studioFile = path.join(ROOT_DIR, 'public', 'gta-studio.js');
    if (fs.existsSync(studioFile)) {
      res.setHeader('Cache-Control', 'no-store, must-revalidate');
      sendFileWithRanges(req, res, studioFile);
    } else {
      res.status(404).end();
    }
  });

  app.get('/ai-vision-worker.js', (req, res) => {
    const workerFile = path.join(ROOT_DIR, 'public', 'ai-vision-worker.js');
    if (fs.existsSync(workerFile)) {
      res.setHeader('Cache-Control', 'no-store, must-revalidate');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      sendFileWithRanges(req, res, workerFile);
    } else {
      res.status(404).end();
    }
  });

  app.use((req, res, next) => {
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      /\.(wasm|bin|rpf|webp|woff2?|png|jpe?g|json|js|mjs)$/i.test(req.path) &&
      !req.path.startsWith('/src/') &&
      !req.path.startsWith('/node_modules/') &&
      !req.path.startsWith('/@') &&
      !req.path.startsWith('/assets/') &&
      !req.path.startsWith('/cars/') &&
      !req.path.startsWith('/audio/') &&
      !req.path.startsWith('/ai-vision/') &&
      req.path !== '/ai-vision-worker.js' &&
      req.path !== '/sw-mirror.js' &&
      req.path !== '/sw-guard.js' &&
      req.path !== '/gta-studio.js'
    ) {
      recordDiagnostic('404', `${req.method} ${req.path}`);
      res.status(404).send(`Missing asset: ${req.path}`);
      return;
    }
    next();
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`playgta5 + Grand-V server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
