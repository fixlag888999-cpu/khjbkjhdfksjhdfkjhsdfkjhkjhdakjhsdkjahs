/* Early <head> bootstrap: protects sw-mirror.js, propagates per-window ZETA channel, and maintains iframe input focus */
(function () {
  if (typeof window === 'undefined') return;

  // 1. Protect sw-mirror.js from legacy dropOldCache() unregistration
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    var isMirrorRegistration = function (reg) {
      if (!reg) return false;
      var workers = [reg.active, reg.waiting, reg.installing];
      for (var i = 0; i < workers.length; i++) {
        var w = workers[i];
        if (w && typeof w.scriptURL === 'string' && w.scriptURL.indexOf('sw-mirror.js') !== -1) {
          return true;
        }
      }
      return false;
    };

    try {
      var swc = navigator.serviceWorker;
      if (typeof swc.getRegistrations === 'function') {
        var origGetRegs = swc.getRegistrations.bind(swc);
        swc.getRegistrations = function () {
          return origGetRegs().then(function (regs) {
            return regs.filter(function (r) {
              return !isMirrorRegistration(r);
            });
          });
        };
      }

      if (typeof ServiceWorkerRegistration !== 'undefined' && ServiceWorkerRegistration.prototype.unregister) {
        var origUnregister = ServiceWorkerRegistration.prototype.unregister;
        ServiceWorkerRegistration.prototype.unregister = function () {
          if (isMirrorRegistration(this)) {
            return Promise.resolve(false);
          }
          return origUnregister.apply(this, arguments);
        };
      }
    } catch (err) {
      console.warn('[sw-guard] SW guard warning:', err);
    }
  }

  // 2. Per-window ZETA vision BroadcastChannel ID (prevents cross-stream frame collisions in 10-tile factory)
  try {
    var params = new URLSearchParams(window.location.search || '');
    var sId = params.get('stream') || '1';
    if (!window.__ZETA_CHAN__) {
      window.__ZETA_CHAN__ = 'zeta-' + sId + '-' + Math.random().toString(36).slice(2, 9);
    }
    var autoFlag = params.get('autopilot');
    var zetaFlag = params.get('zeta');
    var savedAuto = '';
    try {
      savedAuto = window.sessionStorage.getItem('gta_zeta_autopilot') || window.localStorage.getItem('gta_zeta_autopilot') || '';
    } catch (e) {}
    window.__ZETA_ACTIVE__ = autoFlag === '1' || zetaFlag === '1' || (autoFlag !== '0' && savedAuto === '1');
  } catch (e) {}

  // 3. Wrap window.Worker so loader.js passes zeta_chan down to wgpu_worker.js + Tech #4 WasmInputBlock SharedArrayBuffer Bridge
  try {
    window.__ZETA_WASM_STATE__ = { connected: false, winW: 1280, winH: 720, lastHud: '' };
    window.__ZETA_WASM_BRIDGE__ = null;

    var bindWasmInputBlock = function (memory, block) {
      if (!memory || !memory.buffer || typeof block !== 'number') return;
      try {
        var keys = new Uint8Array(memory.buffer, block, 256);
        var words = new Int32Array(memory.buffer, block + 256, 10); // MX=0, MY=1, DX=2, DY=3, DZ=4, BTN=5, FOCUS=6, LOCKED=7
        var ext = new Int32Array(memory.buffer, block + 424, 4);   // dbgDrawLimit, dbgFrameDraws, winW, winH
        var bridge = {
          connected: true,
          holdFocusAndLock: function () {
            if (!window.__ZETA_ACTIVE__) return;
            try {
              Atomics.store(words, 6, 1); // FOCUS = 1
              Atomics.store(words, 7, 1); // LOCKED = 1 (bypasses browser pointerLock requirement)
            } catch (e) {}
          },
          setKey: function (vk, down) {
            if (!vk || vk < 0 || vk >= 256) return;
            try {
              Atomics.store(keys, vk, down ? 0x80 : 0);
            } catch (e) {}
          },
          addMouseDelta: function (dx, dy) {
            var rx = Math.round(dx);
            var ry = Math.round(dy);
            if (!rx && !ry) return;
            try {
              Atomics.store(words, 6, 1);
              Atomics.store(words, 7, 1);
              if (rx) Atomics.add(words, 2, rx);
              if (ry) Atomics.add(words, 3, ry);
            } catch (e) {}
          },
          setMouseButtonMask: function (bit, down) {
            try {
              Atomics.store(words, 6, 1);
              if (down) Atomics.or(words, 5, bit);
              else Atomics.and(words, 5, ~bit);
            } catch (e) {}
          },
          clearAllInputs: function () {
            try {
              for (var i = 0; i < 256; i++) Atomics.store(keys, i, 0);
              Atomics.store(words, 5, 0);
            } catch (e) {}
          },
          getEngineStats: function () {
            try {
              return {
                connected: true,
                winW: Atomics.load(ext, 2) || 1280,
                winH: Atomics.load(ext, 3) || 720,
                frameDraws: Atomics.load(ext, 1) || 0,
                focus: Atomics.load(words, 6),
                locked: Atomics.load(words, 7),
                btnMask: Atomics.load(words, 5),
                lastHud: window.__ZETA_WASM_STATE__.lastHud || ''
              };
            } catch (e) {
              return { connected: true, winW: 1280, winH: 720, frameDraws: 0, focus: 1, locked: 1, btnMask: 0, lastHud: '' };
            }
          }
        };
        window.__ZETA_WASM_BRIDGE__ = bridge;
        window.__ZETA_WASM_STATE__.connected = true;
        bridge.holdFocusAndLock();
      } catch (err) {
        console.warn('[sw-guard] WasmInputBlock bind warning:', err);
      }
    };

    if (typeof window.Worker === 'function' && !window.__ZETA_WORKER_WRAPPED__) {
      var NativeWorker = window.Worker;
      var WrappedWorker = function (scriptURL, options) {
        var urlStr = typeof scriptURL === 'string' ? scriptURL : String(scriptURL || '');
        var isLoader = urlStr.indexOf('loader') !== -1;
        if (window.__ZETA_CHAN__ && isLoader && urlStr.indexOf('zeta_chan=') === -1) {
          urlStr += (urlStr.indexOf('?') !== -1 ? '&' : '?') + 'zeta_chan=' + encodeURIComponent(window.__ZETA_CHAN__);
        }
        var instance = arguments.length > 1 ? new NativeWorker(urlStr, options) : new NativeWorker(urlStr);
        if (isLoader && instance && typeof instance.addEventListener === 'function') {
          instance.addEventListener('message', function (ev) {
            try {
              if (ev && ev.data) {
                if (typeof ev.data.hud === 'string') {
                  window.__ZETA_WASM_STATE__.lastHud = ev.data.hud;
                }
                if (ev.data.input && ev.data.input.memory && typeof ev.data.input.block === 'number') {
                  setTimeout(function () {
                    bindWasmInputBlock(ev.data.input.memory, ev.data.input.block);
                  }, 15);
                }
              }
            } catch (e) {}
          });
        }
        return instance;
      };
      WrappedWorker.prototype = NativeWorker.prototype;
      try {
        Object.setPrototypeOf(WrappedWorker, NativeWorker);
      } catch (e) {}
      window.Worker = WrappedWorker;
      window.__ZETA_WORKER_WRAPPED__ = true;
    }
  } catch (err) {
    console.warn('[sw-guard] Worker hook warning:', err);
  }

  // 4. Maintain WasmInputBlock focus & synthetic PointerLock mouse deltas when ZETA AI is active in iframes
  try {
    var nativeHasFocus = typeof Document !== 'undefined' && Document.prototype && typeof Document.prototype.hasFocus === 'function'
      ? Document.prototype.hasFocus
      : null;
    if (nativeHasFocus) {
      Document.prototype.hasFocus = function () {
        if (window.__ZETA_ACTIVE__) return true;
        return nativeHasFocus.call(this);
      };
    }

    var lockDesc = typeof Document !== 'undefined' && Document.prototype
      ? Object.getOwnPropertyDescriptor(Document.prototype, 'pointerLockElement')
      : null;
    if (lockDesc && lockDesc.get && lockDesc.configurable) {
      Object.defineProperty(Document.prototype, 'pointerLockElement', {
        configurable: true,
        enumerable: lockDesc.enumerable,
        get: function () {
          if (window.__ZETA_SYNTHETIC_MOUSE__) {
            var c = document.getElementById('canvas') || document.querySelector('canvas');
            if (c) return c;
          }
          return lockDesc.get.call(this);
        },
      });
    }

    var nativeWinAdd = window.addEventListener.bind(window);
    window.addEventListener = function (type, listener, options) {
      if (type === 'blur' && typeof listener === 'function') {
        var wrappedBlur = function (ev) {
          if (window.__ZETA_ACTIVE__) return;
          return listener.call(this, ev);
        };
        return nativeWinAdd(type, wrappedBlur, options);
      }
      return nativeWinAdd(type, listener, options);
    };

    window.__ZETA_RESTORE_FOCUS__ = function () {
      try {
        window.dispatchEvent(new Event('focus'));
      } catch (e) {}
    };

    window.__ZETA_DISPATCH_MOUSE_MOVE__ = function (clientX, clientY, dx, dy) {
      var mx = Math.round(dx);
      var my = Math.round(dy);
      var ev = new MouseEvent('mousemove', {
        clientX: clientX,
        clientY: clientY,
        movementX: mx,
        movementY: my,
        bubbles: true,
        cancelable: true
      });
      if (ev.movementX !== mx || ev.movementY !== my) {
        try {
          Object.defineProperty(ev, 'movementX', { get: function () { return mx; } });
          Object.defineProperty(ev, 'movementY', { get: function () { return my; } });
        } catch (e) {}
      }
      window.__ZETA_SYNTHETIC_MOUSE__ = true;
      try {
        window.dispatchEvent(ev);
      } finally {
        window.__ZETA_SYNTHETIC_MOUSE__ = false;
      }
    };
  } catch (err) {
    console.warn('[sw-guard] Focus/PointerLock guard warning:', err);
  }
})();
