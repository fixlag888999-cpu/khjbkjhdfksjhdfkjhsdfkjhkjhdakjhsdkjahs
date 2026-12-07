import * as THREE from 'three';

/**
 * Safely normalizes curve parameter U into range [0, 1] without NaN or out of bounds.
 */
export function getSafeCurveU(u: number): number {
  if (typeof u !== 'number' || isNaN(u) || !isFinite(u)) {
    return 0;
  }
  let safe = u % 1.0;
  if (safe < 0) safe += 1.0;
  return Math.min(Math.max(safe, 0), 1);
}

/**
 * Safely samples a point along a 3D curve with fallback to avoid crashes.
 * Supports optional target vector to eliminate GC overhead.
 */
export function safeGetPointAt(
  curve: THREE.Curve<THREE.Vector3>,
  u: number,
  target?: THREE.Vector3
): THREE.Vector3 {
  const out = target || new THREE.Vector3();
  if (!curve) return out.set(0, 2.5, 0);
  const safeU = getSafeCurveU(u);
  try {
    const pt = curve.getPointAt(safeU, out);
    if (!pt || isNaN(pt.x) || isNaN(pt.y) || isNaN(pt.z)) {
      return out.set(0, 2.5, 0);
    }
    return out;
  } catch {
    return out.set(0, 2.5, 0);
  }
}

/**
 * Safely samples tangent vector along a 3D curve with normalization and fallback.
 * Supports optional target vector to eliminate GC overhead.
 */
export function safeGetTangentAt(
  curve: THREE.Curve<THREE.Vector3>,
  u: number,
  target?: THREE.Vector3
): THREE.Vector3 {
  const out = target || new THREE.Vector3();
  if (!curve) return out.set(0, 0, 1);
  const safeU = getSafeCurveU(u);
  try {
    const tan = curve.getTangentAt(safeU, out);
    if (!tan || isNaN(tan.x) || isNaN(tan.y) || isNaN(tan.z) || tan.lengthSq() < 1e-6) {
      return out.set(0, 0, 1);
    }
    return out.normalize();
  } catch {
    return out.set(0, 0, 1);
  }
}

const _sm0 = new THREE.Vector3();
const _sm1 = new THREE.Vector3();
const _sm2 = new THREE.Vector3();
const _sm3 = new THREE.Vector3();
const _sm4 = new THREE.Vector3();

/**
 * Zero-phase symmetric 5-point Gaussian filter along a closed Three.js spline.
 * Eliminates C1 Catmull-Rom knot curvature discontinuities with 0.000s phase lag.
 */
export function safeGetSmoothPointAt(
  curve: THREE.Curve<THREE.Vector3>,
  u: number,
  trackLength: number,
  spanMeters: number,
  target?: THREE.Vector3
): THREE.Vector3 {
  const out = target || new THREE.Vector3();
  if (!curve || spanMeters <= 0 || trackLength <= 1) {
    return safeGetPointAt(curve, u, out);
  }
  const du = spanMeters / trackLength;
  safeGetPointAt(curve, u - 2.0 * du, _sm0);
  safeGetPointAt(curve, u - du, _sm1);
  safeGetPointAt(curve, u, _sm2);
  safeGetPointAt(curve, u + du, _sm3);
  safeGetPointAt(curve, u + 2.0 * du, _sm4);
  return out
    .set(0, 0, 0)
    .addScaledVector(_sm0, 0.1)
    .addScaledVector(_sm1, 0.2)
    .addScaledVector(_sm2, 0.4)
    .addScaledVector(_sm3, 0.2)
    .addScaledVector(_sm4, 0.1);
}

