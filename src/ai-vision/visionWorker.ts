import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent) => void) | null;
  postMessage: (msg: unknown) => void;
  location: Location;
};

let detector: cocoSsd.ObjectDetection | null = null;
let loadPromise: Promise<void> | null = null;
let activeBackend = 'initializing';
let busy = false;
let rgbBuffer: Uint8Array | null = null;

async function ensureModelLoaded(modelUrl: string): Promise<void> {
  if (detector) return;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      await tf.setBackend('webgl');
      await tf.ready();
      activeBackend = tf.getBackend() || 'webgl';
    } catch {
      await tf.setBackend('cpu');
      await tf.ready();
      activeBackend = tf.getBackend() || 'cpu';
    }

    detector = await cocoSsd.load({
      base: 'lite_mobilenet_v2',
      modelUrl,
    });

    workerScope.postMessage({
      type: 'ready',
      backend: activeBackend,
    });
  })().catch((err) => {
    loadPromise = null;
    workerScope.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  });

  return loadPromise;
}

workerScope.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data as {
    type?: string;
    modelUrl?: string;
    w?: number;
    h?: number;
    pixels?: Uint8ClampedArray;
    seq?: number;
  };
  if (!msg) return;

  if (msg.type === 'init') {
    const url =
      msg.modelUrl ||
      `${workerScope.location.origin}/ai-vision/models/ssdlite_mobilenet_v2/model.json`;
    await ensureModelLoaded(url);
    return;
  }

  if (msg.type === 'detect') {
    if (busy || !msg.pixels || !msg.w || !msg.h) return;
    if (!detector) {
      const url =
        msg.modelUrl ||
        `${workerScope.location.origin}/ai-vision/models/ssdlite_mobilenet_v2/model.json`;
      await ensureModelLoaded(url);
      if (!detector) return;
    }

    busy = true;
    const t0 = performance.now();
    try {
      const w = msg.w;
      const h = msg.h;
      const src = msg.pixels;
      // Downsample 2x when input >= 512px wide -> 256x144 RGB tensor (~15-25ms WebGL inference, keeps 250+ FPS game smooth)
      const step = w >= 480 ? 2 : 1;
      const dw = Math.floor(w / step);
      const dh = Math.floor(h / step);
      const needed = dw * dh * 3;
      if (!rgbBuffer || rgbBuffer.length !== needed) {
        rgbBuffer = new Uint8Array(needed);
      }

      let dstIdx = 0;
      for (let y = 0; y < dh; y++) {
        const sy = y * step * w;
        for (let x = 0; x < dw; x++) {
          const sIdx = (sy + x * step) << 2;
          rgbBuffer[dstIdx++] = src[sIdx];
          rgbBuffer[dstIdx++] = src[sIdx + 1];
          rgbBuffer[dstIdx++] = src[sIdx + 2];
        }
      }

      const inputTensor = tf.tensor3d(rgbBuffer, [dh, dw, 3], 'int32');
      let rawDetections: cocoSsd.DetectedObject[] = [];
      try {
        rawDetections = await detector.detect(inputTensor, 14, 0.28);
      } finally {
        inputTensor.dispose();
      }

      const boxes = rawDetections.map((d) => ({
        cls: d.class,
        score: Number(d.score.toFixed(3)),
        // Normalized 0..1 coordinates on screen
        nx: Number((d.bbox[0] / dw).toFixed(4)),
        ny: Number((d.bbox[1] / dh).toFixed(4)),
        nw: Number((d.bbox[2] / dw).toFixed(4)),
        nh: Number((d.bbox[3] / dh).toFixed(4)),
      }));

      workerScope.postMessage({
        type: 'detections',
        seq: msg.seq || 0,
        inferMs: Math.round(performance.now() - t0),
        backend: activeBackend,
        boxes,
      });
    } catch (err) {
      workerScope.postMessage({
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      busy = false;
    }
  }
};
