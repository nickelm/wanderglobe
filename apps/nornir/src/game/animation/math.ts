/**
 * Quaternion and vector arithmetic on flat arrays (P-051, section 3): every function reads and
 * writes at an offset and allocates nothing. Quaternions are x, y, z, w.
 */
export type Floats = Float32Array | Float64Array | number[];

/** out = a · b (b applied first). `out` may be `a` or `b`. */
export function quatMul(
  out: Floats,
  o: number,
  a: Readonly<Floats>,
  i: number,
  b: Readonly<Floats>,
  j: number,
): void {
  const ax = a[i];
  const ay = a[i + 1];
  const az = a[i + 2];
  const aw = a[i + 3];
  const bx = b[j];
  const by = b[j + 1];
  const bz = b[j + 2];
  const bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** out = a · b⁻¹ for unit quaternions. */
export function quatMulInv(
  out: Floats,
  o: number,
  a: Readonly<Floats>,
  i: number,
  b: Readonly<Floats>,
  j: number,
): void {
  const ax = a[i];
  const ay = a[i + 1];
  const az = a[i + 2];
  const aw = a[i + 3];
  const bx = -b[j];
  const by = -b[j + 1];
  const bz = -b[j + 2];
  const bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** out = q applied to the vector (x, y, z). */
export function rotate(
  out: Floats,
  o: number,
  q: Readonly<Floats>,
  i: number,
  x: number,
  y: number,
  z: number,
): void {
  const qx = q[i];
  const qy = q[i + 1];
  const qz = q[i + 2];
  const qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out[o] = x + qw * tx + qy * tz - qz * ty;
  out[o + 1] = y + qw * ty + qz * tx - qx * tz;
  out[o + 2] = z + qw * tz + qx * ty - qy * tx;
}

/** Scales a quaternion to length 1; one of no length becomes the identity. */
export function quatNormalize(q: Floats, o: number): void {
  const x = q[o];
  const y = q[o + 1];
  const z = q[o + 2];
  const w = q[o + 3];
  const n = x * x + y * y + z * z + w * w;
  if (!(n > 1e-12)) {
    q[o] = q[o + 1] = q[o + 2] = 0;
    q[o + 3] = 1;
    return;
  }
  const k = 1 / Math.sqrt(n);
  q[o] = x * k;
  q[o + 1] = y * k;
  q[o + 2] = z * k;
  q[o + 3] = w * k;
}

/** The rotation by `angle` (rad) about a unit axis. */
export function quatAxis(
  out: Floats,
  o: number,
  x: number,
  y: number,
  z: number,
  angle: number,
): void {
  const s = Math.sin(angle / 2);
  out[o] = x * s;
  out[o + 1] = y * s;
  out[o + 2] = z * s;
  out[o + 3] = Math.cos(angle / 2);
}

/** The shortest rotation taking direction a to direction b; neither need be of length 1. */
export function quatBetween(
  out: Floats,
  o: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): void {
  const n = Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
  if (!(n > 1e-12)) {
    out[o] = out[o + 1] = out[o + 2] = 0;
    out[o + 3] = 1;
    return;
  }
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.999999 * n) {
    // Opposite: half a turn about any axis across a.
    if (Math.abs(ax) < Math.abs(az)) {
      out[o] = 0;
      out[o + 1] = -az;
      out[o + 2] = ay;
    } else {
      out[o] = -ay;
      out[o + 1] = ax;
      out[o + 2] = 0;
    }
    out[o + 3] = 0;
  } else {
    out[o] = ay * bz - az * by;
    out[o + 1] = az * bx - ax * bz;
    out[o + 2] = ax * by - ay * bx;
    out[o + 3] = n + d;
  }
  quatNormalize(out, o);
}

/** The angle between two unit quaternions' orientations (rad). */
export function quatAngle(a: Readonly<Floats>, i: number, b: Readonly<Floats>, j: number): number {
  const d = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3];
  return 2 * Math.acos(Math.min(1, Math.abs(d)));
}

/** The length of (x, y). `Math.hypot` makes garbage at each call, too much for every frame. */
export const flatLength = (x: number, y: number): number => Math.sqrt(x * x + y * y);

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const smoothstep = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The share of `v` past the last whole number, in [0, 1). */
export const frac = (v: number): number => {
  const f = v - Math.floor(v);
  return f < 1 ? f : 0;
};

/** An angle in (−π, π]. */
export const wrapAngle = (a: number): number =>
  a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
