/* Service Worker for mounting a local playgta5.com / GrandV-assets mirror folder in the browser */
const SW_VERSION = 15;
const IDB_NAME = 'grandv-mirror-sw';
const IDB_STORE = 'handles';
const IDB_KEY = 'siteRoot';
const IDB_WASM_KEY = 'wasmPref';

const fileMap = new Map();
const handleCache = new Map();
const missingUrls = new Set();
const loggedErrors = new Set();

let siteRootHandle = null;
let idbLoadPromise = null;
let preferredWasmName = null;
let lastHandleError = null;

const GAME_WASM_CANDIDATES = [
  'game.wasm',
  'game.mod-support.wasm',
  'game.menyoo-mainline.wasm',
  'game.mod-traffic.pool16.wasm',
  'game.menyoo-mainline-traffic.pool16.wasm',
  'game.movie.wasm',
];

const MIME_MAP = {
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
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.bin': 'application/octet-stream',
  '.rpf': 'application/octet-stream',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wgsl': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function logSwDiagnostic(msg) {
  if (loggedErrors.size > 40 || loggedErrors.has(msg)) return;
  loggedErrors.add(msg);
  fetch('/log', {
    method: 'POST',
    body: `[sw v${SW_VERSION}] ${msg}`,
  }).catch(() => {});
}

function guessMime(pathname) {
  const idx = pathname.lastIndexOf('.');
  if (idx === -1) return 'application/octet-stream';
  const ext = pathname.slice(idx).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function baseHeaders(contentType, _isHtml) {
  return {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
}

function isEngineWasmName(name) {
  const lower = name.toLowerCase();
  if (!lower.includes('.wasm')) return false;
  if (lower.startsWith('bc_decoder') || lower.startsWith('menyoo-source')) return false;
  return lower.startsWith('game') && /\.(wasm|wasm\.gz|wasm\.br)$/.test(lower);
}

function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveIdbKey(key, val) {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (val !== null && val !== undefined) store.put(val, key);
      else store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IDB failure
  }
}

async function ensureSiteRootLoaded() {
  if (siteRootHandle || fileMap.size > 0) return;
  if (!idbLoadPromise) {
    idbLoadPromise = (async () => {
      try {
        const db = await openIdb();
        const [handle, wasmPref] = await new Promise((resolve) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const req1 = store.get(IDB_KEY);
          const req2 = store.get(IDB_WASM_KEY);
          let h = null;
          let w = null;
          req1.onsuccess = () => {
            h = req1.result || null;
          };
          req2.onsuccess = () => {
            w = typeof req2.result === 'string' && req2.result ? req2.result : null;
          };
          tx.oncomplete = () => resolve([h, w]);
          tx.onerror = () => resolve([null, null]);
        });
        db.close();
        if (handle) {
          siteRootHandle = handle;
        }
        if (wasmPref && !preferredWasmName) {
          preferredWasmName = wasmPref;
        }
      } catch {
        // ignore
      } finally {
        idbLoadPromise = null;
      }
    })();
  }
  await idbLoadPromise;
}

async function getFileFromHandle(pathname) {
  if (!siteRootHandle) return null;
  const cached = handleCache.get(pathname);
  if (cached) {
    try {
      return { file: await cached.handle.getFile(), encoding: cached.encoding, actualPath: pathname };
    } catch {
      handleCache.delete(pathname);
    }
  }

  const parts = pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.length === 0) return null;

  try {
    let dir = siteRootHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i]);
    }
    const fileName = parts[parts.length - 1];
    for (const [candidate, enc] of [
      [fileName, null],
      [fileName + '.gz', 'gzip'],
      [fileName + '.br', 'br'],
    ]) {
      try {
        const fh = await dir.getFileHandle(candidate);
        const file = await fh.getFile();
        handleCache.set(pathname, { handle: fh, encoding: enc });
        return { file, encoding: enc, actualPath: pathname };
      } catch (innerErr) {
        if (innerErr && innerErr.name && innerErr.name !== 'NotFoundError') {
          lastHandleError = `${innerErr.name}: ${innerErr.message}`;
          logSwDiagnostic(`getFileHandle(${pathname}) failed: ${lastHandleError}`);
        }
      }
    }
  } catch (err) {
    if (err && err.name && err.name !== 'NotFoundError') {
      lastHandleError = `${err.name}: ${err.message}`;
      logSwDiagnostic(`getDirectoryHandle(${pathname}) failed: ${lastHandleError}`);
    }
    return null;
  }
  return null;
}

function findEngineWasmInMap(preferredDirPrefix) {
  const candidates = [];
  if (preferredWasmName) candidates.push(preferredWasmName);
  candidates.push(...GAME_WASM_CANDIDATES);

  for (const name of candidates) {
    for (const [suffix, enc] of [
      ['', null],
      ['.gz', 'gzip'],
      ['.br', 'br'],
    ]) {
      if (preferredDirPrefix) {
        const k = `${preferredDirPrefix}/${name}${suffix}`;
        if (fileMap.has(k)) return { key: k, encoding: enc };
      }
      for (const key of fileMap.keys()) {
        if (key.endsWith(`/${name}${suffix}`) || key === `/${name}${suffix}`) {
          return { key, encoding: enc };
        }
      }
    }
  }

  for (const key of fileMap.keys()) {
    const base = key.split('/').pop() || '';
    if (isEngineWasmName(base)) {
      const enc = key.endsWith('.gz') ? 'gzip' : key.endsWith('.br') ? 'br' : null;
      return { key, encoding: enc };
    }
  }
  return null;
}

async function findEngineWasmInHandle(buildDir) {
  const dirPrefix = buildDir ? `/b/${buildDir}` : '';
  const candidates = [];
  if (preferredWasmName) candidates.push(preferredWasmName);
  candidates.push(...GAME_WASM_CANDIDATES);

  for (const name of candidates) {
    const found = await getFileFromHandle(`${dirPrefix}/${name}`);
    if (found) return found;
  }

  try {
    const dir = buildDir
      ? await (await siteRootHandle.getDirectoryHandle('b')).getDirectoryHandle(buildDir)
      : siteRootHandle;
    for await (const entry of dir.values()) {
      if (entry.kind === 'file' && isEngineWasmName(entry.name)) {
        const found = await getFileFromHandle(`${dirPrefix}/${entry.name}`);
        if (found) return found;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function resolveFile(pathname) {
  const isGameWasmReq =
    pathname === '/game.wasm' || /^\/b\/([^/]+)\/game\.wasm$/.test(pathname);
  const wasmBuildMatch = /^\/b\/([^/]+)\/game\.wasm$/.exec(pathname);

  if (fileMap.size > 0) {
    if (isGameWasmReq && preferredWasmName) {
      const prefDir = wasmBuildMatch ? `/b/${wasmBuildMatch[1]}` : null;
      const wasmFound = findEngineWasmInMap(prefDir);
      if (wasmFound) {
        return { file: fileMap.get(wasmFound.key), encoding: wasmFound.encoding };
      }
    }

    let file = fileMap.get(pathname);
    let encoding = null;
    if (!file && fileMap.has(pathname + '.gz')) {
      file = fileMap.get(pathname + '.gz');
      encoding = 'gzip';
    } else if (!file && fileMap.has(pathname + '.br')) {
      file = fileMap.get(pathname + '.br');
      encoding = 'br';
    }
    if (!file && isGameWasmReq) {
      const prefDir = wasmBuildMatch ? `/b/${wasmBuildMatch[1]}` : null;
      const wasmFound = findEngineWasmInMap(prefDir);
      if (wasmFound) {
        file = fileMap.get(wasmFound.key);
        encoding = wasmFound.encoding;
      }
    }
    if (file) return { file, encoding };
  }

  if (siteRootHandle) {
    if (isGameWasmReq && preferredWasmName) {
      if (wasmBuildMatch) {
        const prefInBuild = await getFileFromHandle(`/b/${wasmBuildMatch[1]}/${preferredWasmName}`);
        if (prefInBuild) return prefInBuild;
      }
      const prefInRoot = await getFileFromHandle(`/${preferredWasmName}`);
      if (prefInRoot) return prefInRoot;
    }

    const direct = await getFileFromHandle(pathname);
    if (direct) return direct;

    if (isGameWasmReq) {
      if (wasmBuildMatch) {
        const inBuild = await findEngineWasmInHandle(wasmBuildMatch[1]);
        if (inBuild) return inBuild;
      }
      try {
        const bDir = await siteRootHandle.getDirectoryHandle('b');
        for await (const entry of bDir.values()) {
          if (entry.kind === 'directory') {
            const inBuild = await findEngineWasmInHandle(entry.name);
            if (inBuild) return inBuild;
          }
        }
      } catch {
        // ignore
      }
      const inRoot = await findEngineWasmInHandle(null);
      if (inRoot) return inRoot;
    }
  }

  return null;
}

async function inspectMounted() {
  await ensureSiteRootLoaded();

  let hasWasm = false;
  let hasPipelines = false;
  let buildId = null;
  let wasmPath = null;
  let incompleteFiles = 0;
  let hasLauncherHtml = false;
  let hasBootset = false;
  let count = fileMap.size;
  let permissionState = 'unknown';

  if (siteRootHandle && typeof siteRootHandle.queryPermission === 'function') {
    try {
      permissionState = await siteRootHandle.queryPermission({ mode: 'read' });
    } catch {
      permissionState = 'unknown';
    }
  }

  if (fileMap.size > 0) {
    permissionState = 'granted';
    hasLauncherHtml = fileMap.has('/launcher.html');
    hasBootset =
      fileMap.has('/data/bootset.json') ||
      fileMap.has('/data/bootset.json.gz') ||
      fileMap.has('/data/bootset_low.json') ||
      fileMap.has('/data/manifest.json');

    const found = findEngineWasmInMap(null);
    if (found) {
      hasWasm = true;
      wasmPath = found.key;
      const bm = /^\/b\/([^/]+)\//.exec(found.key);
      if (bm) buildId = bm[1];
    }

    for (const key of fileMap.keys()) {
      if (key.endsWith('.!qb') || key.endsWith('.!qB') || key.endsWith('.part')) {
        incompleteFiles++;
      }
      if (/\/pipelines\.json(\.gz|\.br)?$/.test(key)) {
        hasPipelines = true;
      }
    }
  } else if (siteRootHandle) {
    count = 1;
    hasLauncherHtml = Boolean(await getFileFromHandle('/launcher.html'));
    hasBootset = Boolean(
      (await getFileFromHandle('/data/bootset.json')) ||
        (await getFileFromHandle('/data/bootset_low.json')) ||
        (await getFileFromHandle('/data/manifest.json'))
    );
    try {
      const bDir = await siteRootHandle.getDirectoryHandle('b');
      for await (const entry of bDir.values()) {
        if (entry.kind !== 'directory') continue;
        const found = await findEngineWasmInHandle(entry.name);
        if (found) {
          hasWasm = true;
          buildId = entry.name;
          wasmPath = `/b/${entry.name}/${found.file.name}`;
        }
        const p = await getFileFromHandle(`/b/${entry.name}/shaders/pipelines.json`);
        if (p) hasPipelines = true;
      }
    } catch {
      const found = await findEngineWasmInHandle(null);
      if (found) {
        hasWasm = true;
        wasmPath = `/${found.file.name}`;
      }
    }
  }

  return {
    swVersion: SW_VERSION,
    mode: siteRootHandle ? 'directory-handle' : fileMap.size > 0 ? 'file-map' : 'none',
    permissionState,
    preferredWasmName,
    lastHandleError,
    count,
    hasWasm,
    wasmPath,
    buildId,
    incompleteFiles,
    hasLauncherHtml,
    hasBootset,
    hasPipelines,
    missingUrls: Array.from(missingUrls).slice(-30),
  };
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'PING') {
    event.ports[0]?.postMessage({ ok: true, swVersion: SW_VERSION });
    return;
  }
  if (data.type === 'SET_WASM_PREF') {
    preferredWasmName = typeof data.name === 'string' && data.name ? data.name : null;
    handleCache.clear();
    saveIdbKey(IDB_WASM_KEY, preferredWasmName).then(() => {
      event.ports[0]?.postMessage({ ok: true, preferredWasmName });
    });
    return;
  }
  if (data.type === 'CLEAR') {
    fileMap.clear();
    handleCache.clear();
    missingUrls.clear();
    loggedErrors.clear();
    lastHandleError = null;
    siteRootHandle = null;
    saveIdbKey(IDB_KEY, null).then(() => {
      event.ports[0]?.postMessage({ ok: true, count: 0, swVersion: SW_VERSION });
    });
    return;
  }
  if (data.type === 'SET_DIR_HANDLE' && data.handle) {
    fileMap.clear();
    handleCache.clear();
    missingUrls.clear();
    loggedErrors.clear();
    lastHandleError = null;
    siteRootHandle = data.handle;
    saveIdbKey(IDB_KEY, data.handle).then(() => {
      event.ports[0]?.postMessage({ ok: true, swVersion: SW_VERSION });
    });
    return;
  }
  if (data.type === 'ADD_FILES' && Array.isArray(data.entries)) {
    siteRootHandle = null;
    lastHandleError = null;
    for (const [key, file] of data.entries) {
      fileMap.set(key, file);
    }
    event.ports[0]?.postMessage({ ok: true, count: fileMap.size, swVersion: SW_VERSION });
    return;
  }
  if (data.type === 'GET_STATUS') {
    inspectMounted().then((status) => {
      event.ports[0]?.postMessage(status);
    });
  }
});

async function handleBatch(request) {
  await ensureSiteRootLoaded();
  try {
    const runs = await request.json();
    if (!Array.isArray(runs) || runs.length > 1000) {
      return new Response('invalid batch', { status: 400 });
    }
    const buffers = [];
    const lengths = [];
    let total = 0;

    for (const item of runs) {
      if (!Array.isArray(item) || item.length !== 3) {
        return new Response('invalid batch entry', { status: 400 });
      }
      const name = String(item[0]).replace(/^\/+/, '');
      const start = Number(item[1]);
      const end = Number(item[2]);
      const resolved = await resolveFile('/data/' + name);
      if (!resolved) {
        logSwDiagnostic(`batch missing /data/${name}`);
        return fetch(request);
      }
      const file = resolved.file;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
        return new Response('invalid range', { status: 400 });
      }
      const clampedEnd = Math.min(end + 1, file.size);
      const len = Math.max(0, clampedEnd - start);
      total += len;
      if (total > 64 * 1024 * 1024) {
        return new Response('batch exceeds 64 MiB', { status: 400 });
      }
      const buf = len > 0 ? await file.slice(start, clampedEnd).arrayBuffer() : new ArrayBuffer(0);
      buffers.push(new Uint8Array(buf));
      lengths.push(len);
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of buffers) {
      out.set(part, offset);
      offset += part.byteLength;
    }

    return new Response(out, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(out.byteLength),
        'X-Run-Lengths': lengths.join(','),
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  } catch (err) {
    return new Response(String(err), { status: 400 });
  }
}

const LOADER_ZETA_PRELUDE = `;(function(){try{var zc=new URLSearchParams(self.location.search).get('zeta_chan');if(zc&&typeof self.Worker==='function'){var OW=self.Worker;var WW=function(u,o){var s=typeof u==='string'?u:String(u||'');if(s.indexOf('wgpu_worker')!==-1&&s.indexOf('zeta_chan=')===-1){s+=(s.indexOf('?')!==-1?'&':'?')+'zeta_chan='+encodeURIComponent(zc);}return arguments.length>1?new OW(s,o):new OW(s);};WW.prototype=OW.prototype;try{Object.setPrototypeOf(WW,OW);}catch(e){}self.Worker=WW;}}catch(e){}})();\n`;

const WGPU_ZETA_PRELUDE = `;(function(){try{var zc=new URLSearchParams(self.location.search||'').get('zeta_chan');if(!zc||typeof BroadcastChannel==='undefined'||typeof GPUAdapter==='undefined'||typeof GPUDevice==='undefined'||typeof GPUCommandEncoder==='undefined'||typeof GPUQueue==='undefined'||typeof GPUTexture==='undefined'||typeof GPUCanvasContext==='undefined')return;var zBc=new BroadcastChannel(zc);var zDev=null,zSwap=null,zSrc=null,zSeen=false,zBusy=false,zLastAt=0,zTex=null,zView=null,zBuf=null,zPipe=null,zPipeSrgb=null,zLayout=null,zLayoutSrgb=null;var v2t=new WeakMap(),bg2t=new WeakMap();var oReq=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=function(){return oReq.apply(this,arguments).then(function(d){zDev=d;zTex=null;zView=null;zBuf=null;zPipe=null;zPipeSrgb=null;zLayout=null;zLayoutSrgb=null;try{d.lost.then(function(){zDev=null;zTex=null;zView=null;zBuf=null;zPipe=null;zPipeSrgb=null;zLayout=null;zLayoutSrgb=null;});}catch(e){}return d;});};var oGetCur=GPUCanvasContext.prototype.getCurrentTexture;GPUCanvasContext.prototype.getCurrentTexture=function(){var t=oGetCur.call(this);zSwap=t;return t;};var oCreView=GPUTexture.prototype.createView;GPUTexture.prototype.createView=function(){var v=oCreView.apply(this,arguments);v2t.set(v,this);return v;};var oCreBG=GPUDevice.prototype.createBindGroup;GPUDevice.prototype.createBindGroup=function(desc){var bg=oCreBG.apply(this,arguments);try{if(desc&&desc.entries&&desc.entries.length<=4){for(var i=0;i<desc.entries.length;i++){var t=v2t.get(desc.entries[i].resource);if(t&&t.dimension==='2d'&&(t.sampleCount||1)===1&&(t.usage&GPUTextureUsage.TEXTURE_BINDING)){bg2t.set(bg,t);break;}}}}catch(e){}return bg;};var oBegRP=GPUCommandEncoder.prototype.beginRenderPass;GPUCommandEncoder.prototype.beginRenderPass=function(desc){var p=oBegRP.apply(this,arguments);try{var v0=desc&&desc.colorAttachments&&desc.colorAttachments[0]&&desc.colorAttachments[0].view;if(v0&&zSwap&&v2t.get(v0)===zSwap){var oSetBG=p.setBindGroup;p.setBindGroup=function(slot,bg){if(bg){var t=bg2t.get(bg);if(t&&(t.width||0)>=160&&(t.height||0)>=120){zSrc=t;zSeen=true;}}return oSetBG.apply(this,arguments);};}}catch(e){}return p;};function ensurePipe(d){if(zPipe&&zPipeSrgb)return true;try{if(!zTex){zTex=d.createTexture({size:[512,288,1],format:'rgba8unorm',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});zView=zTex.createView();zBuf=d.createBuffer({size:512*288*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});}var vs='@group(0) @binding(0) var src: texture_2d<f32>;\\n@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {\\n  var p = array<vec2f, 3>(vec2f(-1.0,-1.0),vec2f(3.0,-1.0),vec2f(-1.0,3.0));\\n  return vec4f(p[i],0.0,1.0);\\n}\\n';var modLin=d.createShaderModule({code:vs+'@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {\\n  let uv = clamp(pos.xy / vec2f(512.0, 288.0), vec2f(0.0), vec2f(0.9999));\\n  let dim = vec2f(textureDimensions(src, 0));\\n  return textureLoad(src, vec2i(uv * dim), 0);\\n}'});var modSrgb=d.createShaderModule({code:vs+'@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {\\n  let uv = clamp(pos.xy / vec2f(512.0, 288.0), vec2f(0.0), vec2f(0.9999));\\n  let dim = vec2f(textureDimensions(src, 0));\\n  let c = textureLoad(src, vec2i(uv * dim), 0);\\n  return vec4f(pow(max(c.rgb, vec3f(0.0)), vec3f(0.454545)), c.a);\\n}'});zPipe=d.createRenderPipeline({layout:'auto',vertex:{module:modLin,entryPoint:'vs'},fragment:{module:modLin,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});zLayout=zPipe.getBindGroupLayout(0);zPipeSrgb=d.createRenderPipeline({layout:'auto',vertex:{module:modSrgb,entryPoint:'vs'},fragment:{module:modSrgb,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});zLayoutSrgb=zPipeSrgb.getBindGroupLayout(0);return true;}catch(e){return false;}}var oSub=GPUQueue.prototype.submit;GPUQueue.prototype.submit=function(cbs){var r=oSub.apply(this,arguments);if(zSeen&&zSrc&&!zBusy&&zDev){zSeen=false;var now=performance.now();if(now-zLastAt>=140&&ensurePipe(zDev)){zLastAt=now;zBusy=true;try{var isSrgb=typeof zSrc.format==='string'&&zSrc.format.indexOf('srgb')!==-1;var sv=zSrc.createView({dimension:'2d',baseMipLevel:0,mipLevelCount:1});var bg=zDev.createBindGroup({layout:isSrgb?zLayoutSrgb:zLayout,entries:[{binding:0,resource:sv}]});var enc=zDev.createCommandEncoder();var rp=enc.beginRenderPass({colorAttachments:[{view:zView,loadOp:'clear',storeOp:'store'}]});rp.setPipeline(isSrgb?zPipeSrgb:zPipe);rp.setBindGroup(0,bg);rp.draw(3);rp.end();enc.copyTextureToBuffer({texture:zTex},{buffer:zBuf,bytesPerRow:2048,rowsPerImage:288},{width:512,height:288});oSub.call(this,[enc.finish()]);zBuf.mapAsync(GPUMapMode.READ).then(function(){var mv=new Uint8Array(zBuf.getMappedRange());var out=new Uint8ClampedArray(mv.length);out.set(mv);zBuf.unmap();zBc.postMessage({type:'zeta-frame',w:512,h:288,pixels:out});}).catch(function(){try{zBuf.unmap();}catch(_){}}).finally(function(){zBusy=false;});}catch(e){zBusy=false;}}}return r;};}catch(e){}})();\n`;

function injectSwGuard(html) {
  let out = html
    // Strip any meta tags inside mirrored HTML that could block same-origin iframe embedding
    .replace(/<meta[^>]*http-equiv\s*=\s*["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi, '');

  if (!out.includes('/sw-guard.js')) {
    const tag = '<script src="/sw-guard.js?v=zeta6"></script>';
    if (/<head(\s[^>]*)?>/i.test(out)) {
      out = out.replace(/<head(\s[^>]*)?>/i, (m) => `${m}\n${tag}`);
    } else {
      out = `${tag}\n${out}`;
    }
  }
  if (!out.includes('/gta-studio.js')) {
    const studioTag = '<script src="/gta-studio.js?v=zeta6" defer></script>';
    if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, `${studioTag}\n</head>`);
    } else {
      out = `${out}\n${studioTag}`;
    }
  }
  return out;
}

async function readTextMaybeGzip(file, encoding) {
  if (!encoding) return await file.text();
  if (encoding === 'gzip' && typeof DecompressionStream !== 'undefined') {
    const ds = file.stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(ds).text();
  }
  return null;
}

async function handleFileGetOrHead(request, file, pathname, encoding = null) {
  const isHead = request.method === 'HEAD';
  const rangeHeader = request.headers.get('range');
  const mime = guessMime(pathname);
  const isHtml = pathname.endsWith('.html') || pathname.endsWith('.htm');
  const isLoaderJs = /(^|\/)loader\.js$/i.test(pathname);
  const isWgpuWorkerJs = /(^|\/)wgpu_worker\.js$/i.test(pathname);
  const headers = baseHeaders(mime, isHtml);

  // Inject sw-guard.js & gta-studio.js into plain HTML pages
  if (isHtml && !rangeHeader) {
    const rawHtml = await readTextMaybeGzip(file, encoding);
    if (rawHtml !== null) {
      const patched = injectSwGuard(rawHtml);
      const bytes = new TextEncoder().encode(patched);
      headers['Content-Length'] = String(bytes.byteLength);
      return new Response(isHead ? null : bytes, { status: 200, headers });
    }
  }

  // Inject channel propagator into loader.js and WebGPU frame tap into wgpu_worker.js
  if ((isLoaderJs || isWgpuWorkerJs) && !rangeHeader) {
    const rawJs = await readTextMaybeGzip(file, encoding);
    if (rawJs !== null) {
      const patchedJs = (isLoaderJs ? LOADER_ZETA_PRELUDE : WGPU_ZETA_PRELUDE) + rawJs;
      const bytes = new TextEncoder().encode(patchedJs);
      headers['Content-Length'] = String(bytes.byteLength);
      headers['Cache-Control'] = 'no-store, must-revalidate';
      return new Response(isHead ? null : bytes, { status: 200, headers });
    }
  }

  if (encoding) {
    headers['Content-Encoding'] = encoding;
  }

  if (!rangeHeader || encoding) {
    headers['Content-Length'] = String(file.size);
    return new Response(isHead ? null : file, { status: 200, headers });
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) {
    return new Response(null, { status: 416 });
  }

  const start = match[1] ? Number(match[1]) : Math.max(0, file.size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(file.size - 1, Number(match[2])) : file.size - 1;

  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= file.size || end < start) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${file.size}` },
    });
  }

  const slice = file.slice(start, end + 1);
  headers['Content-Range'] = `bytes ${start}-${end}/${file.size}`;
  headers['Content-Length'] = String(end - start + 1);
  return new Response(isHead ? null : slice, { status: 206, headers });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === 'POST' && url.pathname === '/data/batch') {
    event.respondWith(handleBatch(request));
    return;
  }

  if (request.method === 'GET' || request.method === 'HEAD') {
    let lookupPath = url.pathname;
    try {
      lookupPath = decodeURIComponent(lookupPath);
    } catch {
      // keep raw
    }

    if (
      lookupPath === '/' ||
      lookupPath.startsWith('/api/') ||
      lookupPath.startsWith('/ai-vision/') ||
      lookupPath.startsWith('/grandv/') ||
      lookupPath.startsWith('/media/') ||
      lookupPath.startsWith('/cars/') ||
      lookupPath.startsWith('/audio/') ||
      lookupPath.startsWith('/userdata/') ||
      lookupPath.startsWith('/src/') ||
      lookupPath.startsWith('/node_modules/') ||
      lookupPath.startsWith('/@') ||
      lookupPath === '/ai-vision-worker.js' ||
      lookupPath === '/sw-mirror.js' ||
      lookupPath === '/sw-guard.js' ||
      lookupPath === '/gta-studio.js'
    ) {
      return;
    }

    event.respondWith(
      (async () => {
        await ensureSiteRootLoaded();
        if (fileMap.size === 0 && !siteRootHandle) {
          if (
            lookupPath.startsWith('/b/') ||
            lookupPath.startsWith('/data/') ||
            lookupPath.endsWith('.wasm')
          ) {
            logSwDiagnostic(`no handle/fileMap on ${lookupPath}`);
          }
          return fetch(request);
        }

        if (lookupPath === '/play' || lookupPath === '/launcher.html') {
          if (await resolveFile('/launcher.html')) lookupPath = '/launcher.html';
          else if (await resolveFile('/index.html')) lookupPath = '/index.html';
        } else if (lookupPath === '/game.html') {
          if (await resolveFile('/game.html')) lookupPath = '/game.html';
          else if (await resolveFile('/index.html')) lookupPath = '/index.html';
          else if (await resolveFile('/launcher.html')) lookupPath = '/launcher.html';
        } else if (lookupPath.endsWith('/') && (await resolveFile(lookupPath + 'index.html'))) {
          lookupPath = lookupPath + 'index.html';
        }

        const resolved = await resolveFile(lookupPath);
        if (resolved) {
          return handleFileGetOrHead(request, resolved.file, lookupPath, resolved.encoding);
        }

        if (
          lookupPath.startsWith('/b/') ||
          lookupPath.startsWith('/data/') ||
          lookupPath.endsWith('.wasm')
        ) {
          if (missingUrls.size < 50) {
            missingUrls.add(lookupPath);
          }
          logSwDiagnostic(`resolveFile miss: ${lookupPath} (mode=${siteRootHandle ? 'handle' : 'map'}, err=${lastHandleError || 'none'})`);
        }
        return fetch(request);
      })()
    );
  }
});
