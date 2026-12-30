/**
 * The firbolg's head (WP-2.243): big, round and merry, after folklore and no picture. A ball of a
 * skull, apple cheeks, a potato for a nose, a wide mouth that turns up, and ears like handles. It
 * is modeled in the bind pose of each frame, on that frame's skull, so that the common hair and
 * helmets go on it (`HEAD_FITS` in `face.ts`), and its throat goes into the common neck.
 */
import { FACE_LANDMARKS } from '../../../src/game/character/face';
import type { FaceLandmarks } from '../../../src/game/character/face';
import type { BodyFrame } from '../../../src/game/character/peoples';
import { chain, egg, limb, rope } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { V3 } from '../vec';

/** What differs between the man's head and the woman's, against the numbers below. */
interface Shape {
  /** The jaw and the chin: how broad, and how far forward (m). */
  jaw: number;
  chin: number;
  nose: number;
  brow: number;
  lips: number;
  /** The neck: how thick, and how far forward of the man's (m). */
  neck: number;
  neckForward: number;
  cheeks: number;
}
const SHAPES: Record<BodyFrame, Shape> = {
  masculine: {
    jaw: 1.04,
    chin: 0.005,
    nose: 1.12,
    brow: 1,
    lips: 0.8,
    cheeks: 1,
    neck: 1,
    neckForward: 0,
  },
  feminine: {
    jaw: 0.92,
    chin: 0.007,
    nose: 0.74,
    brow: 0.35,
    lips: 0.95,
    cheeks: 0.9,
    neck: 0.74,
    neckForward: 0.004,
  },
};

/** Where the features lie, from the middle of the frame's skull (m), on the left. */
const EYE: V3 = [0.043, -0.048, 0.0755];
export const EYE_RADIUS = 0.0215;
const NOSE: V3 = [0, -0.088, 0.121];
const MOUTH_Y = -0.121;
const EAR: V3 = [0.094, -0.058, 0.0];

const HEAD = [['Head', 1]] as const;
const carry = () => HEAD;

/** The way from a skull's middle to a place in the bind pose. */
const placed =
  (frame: BodyFrame) =>
  (x: number, y: number, z: number): V3 => {
    const [, sy, sz] = FACE_LANDMARKS[frame].skull;
    return [x, sy + y, sz + z];
  };

/** The places the paint and the features ask for. */
export function firbolgMarks(frame: BodyFrame): FaceLandmarks {
  const p = placed(frame);
  const s = SHAPES[frame];
  return {
    eye: p(...EYE),
    eyeRadius: EYE_RADIUS,
    brow: p(0.045, -0.013, 0.092),
    nasion: p(0, -0.05, 0.107),
    noseTip: p(0, NOSE[1], NOSE[2] + 0.021 * s.nose),
    noseWing: p(0.028 * s.nose, -0.096, 0.107),
    mouth: p(0, MOUTH_Y, 0.108),
    mouthCorner: p(0.045, -0.111, 0.088),
    chin: p(0, -0.152, 0.092 + s.chin),
    jawCorner: p(0.076 * s.jaw, -0.115, 0.018),
    cheekbone: p(0.086, -0.062, 0.045),
    cheek: p(0.07, -0.088, 0.075),
    ear: p(...EAR),
    earTip: p(0.128, -0.03, -0.014),
    forehead: p(0, 0.02, 0.1),
    skull: p(0, 0, 0),
    size: 1.25,
  };
}

/** The line of the mouth with its depth, from the skull's middle. */
const MOUTH: readonly (readonly [number, number, number, number])[] = [
  [-0.045, -0.106, 0.0885, 0.0024],
  [-0.033, -0.1165, 0.0985, 0.003],
  [-0.017, -0.121, 0.1055, 0.0028],
  [0, -0.1222, 0.1075, 0.0026],
  [0.017, -0.121, 0.1055, 0.0028],
  [0.033, -0.1165, 0.0985, 0.003],
  [0.045, -0.106, 0.0885, 0.0024],
];

/** The distance to the middle of that line. */
export function mouthLine(frame: BodyFrame) {
  const p = placed(frame);
  return chain(
    rope(
      MOUTH.map(([x, y, z]) => [...p(x, y, z), 0] as const),
      4,
    ),
  );
}

export function firbolgForms(frame: BodyFrame): Form[] {
  const p = placed(frame);
  const s = SHAPES[frame];
  const out: Form[] = [];
  const add = (name: string, at: Form['at'], join: number) => out.push({ name, at, join, carry });
  const e = (x: number, y: number, z: number, r: V3, turn?: readonly [V3, V3, V3]) =>
    egg(p(x, y, z), r, turn);
  const l = (a: V3, ra: number, b: V3, rb: number) => limb(p(...a), ra, p(...b), rb);
  const line = (points: readonly (readonly [number, number, number, number])[], n = 3) =>
    chain(
      rope(
        points.map(([x, y, z, r]) => [...p(x, y, z), r] as const),
        n,
      ),
    );
  const both = [1, -1];

  // ---- The ball: a skull, a face as wide, a small chin in a soft jaw ----
  add('head', e(0, 0.001, -0.003, [0.092, 0.076, 0.094]), 0.03);
  add('head', e(0, -0.03, 0.012, [0.095, 0.08, 0.09]), 0.04);
  add('head', e(0, -0.088, 0.022, [0.083 * s.jaw, 0.066, 0.078]), 0.05);
  add('jaw', e(0, -0.122, 0.04, [0.062 * s.jaw, 0.038, 0.052]), 0.045);
  add('chin', e(0, -0.146, 0.079 + s.chin, [0.026 * s.jaw, 0.019, 0.02]), 0.03);
  // The nape, over the common neck's rim.
  add('nape', e(0, -0.1, -0.03 + 3 * s.neckForward, [0.058 * s.neck, 0.062, 0.054 * s.neck]), 0.03);
  // The throat, which the common neck takes over.
  add(
    'throat',
    l([0, -0.21, s.neckForward - 0.02 * s.neck], 0.05 * s.neck, [0, -0.1, -0.012], 0.052 * s.neck),
    0.025,
  );

  // ---- Cheeks like apples ----
  for (const x of both)
    add(
      'cheek',
      e(0.053 * x, -0.086, 0.071, [0.031 * s.cheeks, 0.025 * s.cheeks, 0.025 * s.cheeks]),
      0.034,
    );

  // ---- Eyes: round sockets, soft lids, a brow that means well ----
  for (const x of both)
    add(
      'brow',
      l(
        [0.022 * x, -0.013, 0.09],
        0.008 * s.brow + 0.004,
        [0.066 * x, -0.022, 0.07],
        0.008 * s.brow + 0.003,
      ),
      0.022,
    );
  for (const x of both)
    add('socket', e(EYE[0] * x, EYE[1], EYE[2] + 0.022, [0.027, 0.021, 0.019]), -0.012);
  for (const x of both) {
    const [ex, ey, ez] = EYE;
    const r = EYE_RADIUS;
    // A fold above and a cushion below, over the ball of the eye.
    const lid = (up: number, thick: number) =>
      line(
        [-1, -0.6, 0, 0.6, 1].map((t) => {
          const side = r * 1.06 * Math.sin(t * 1.25);
          const high = up * r * 0.74 * Math.cos(t * 1.25);
          const front = Math.sqrt(Math.max(0, (r * 1.03) ** 2 - side ** 2 - high ** 2));
          return [(ex + side) * x, ey + high, ez + front, thick * (1 - 0.35 * Math.abs(t))];
        }),
      );
    add('lid', lid(1, 0.0052), 0.006);
    add('lid', lid(-1, 0.0042), 0.008);
  }

  // ---- The nose: a short bridge to a potato ----
  const n = s.nose;
  add('nose', l([0, -0.045, 0.091], 0.009 * n, [0, -0.078, 0.114], 0.013 * n), 0.016);
  add('nose', e(...NOSE, [0.0225 * n, 0.019 * n, 0.021 * n]), 0.01);
  for (const x of both)
    add('nose', e(0.0185 * n * x, -0.0945, 0.107, [0.0125 * n, 0.011 * n, 0.014 * n]), 0.008);
  for (const x of both)
    add(
      'nostril',
      e(0.0105 * n * x, -0.1065 * (n > 1 ? 1.01 : 0.99), 0.116, [0.0052, 0.005, 0.0068]),
      -0.004,
    );

  // ---- The mouth: a cushion of flesh, a lip above and a fuller one below a thin line ----
  add('head', e(0, -0.12, 0.078, [0.042, 0.022, 0.026]), 0.022);
  const lip = 0.0062 * s.lips;
  const lips = (up: number, r: number) =>
    add(
      'lip',
      line(
        MOUTH.slice(1, -1).map(([x, y, z], i) => {
          const mid = [0.3, 0.8, 1, 0.8, 0.3][i];
          return [x, y + up * mid, z - 0.0035, r * (0.45 + 0.55 * mid)];
        }),
      ),
      0.007,
    );
  lips(0.0048, lip);
  lips(-0.0062, lip * 1.25);
  add('mouth', line(MOUTH, 4), -0.0025);

  // ---- The ears: round, and well out from the head ----
  for (const x of both) {
    const u = unit([0.8 * x, 0.12, -0.5]);
    const f = unit([0.5 * x, 0, 0.8]);
    const v = cross(f, u);
    const at = (a: number, up: number, front: number): V3 => {
      const o: V3 = [EAR[0] * x, EAR[1], EAR[2]];
      const w = [0, 1, 2].map((k) => o[k] + a * u[k] + up * v[k] * x + front * f[k]);
      return [w[0], w[1], w[2]];
    };
    const turn = [u, v, f] as const;
    add('ear', e(...at(0.016, 0.004, 0), [0.027, 0.034, 0.0085], turn), 0.007);
    add('ear', e(...at(0.007, -0.024, 0.001), [0.013, 0.013, 0.0075], turn), 0.007);
    add('earCup', e(...at(0.016, 0.005, 0.0095), [0.0185, 0.0245, 0.0085], turn), -0.004);
    add('ear', e(...at(-0.002, -0.004, 0.0065), [0.007, 0.009, 0.006], turn), 0.005);
  }
  return out;
}

/** The brows: thick strokes over the eyes, higher in the middle. */
export function browForms(frame: BodyFrame): Form[] {
  const p = placed(frame);
  const w = frame === 'masculine' ? 1 : 0.72;
  return [1, -1].map((x) => ({
    name: 'brow',
    join: 0.002,
    side: x,
    carry,
    at: chain(
      rope(
        (
          [
            [0.018, -0.0085, 0.1005, 0.0052],
            [0.032, -0.0045, 0.0985, 0.0066],
            [0.05, -0.0065, 0.0895, 0.0058],
            [0.068, -0.0165, 0.0735, 0.003],
          ] as const
        ).map(([a, b, c, r]) => [...p(a * x, b, c), r * w] as const),
        4,
      ),
    ),
  }));
}

const unit = (a: V3): V3 => {
  const n = Math.hypot(...a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
