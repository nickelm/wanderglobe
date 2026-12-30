/**
 * Faces (P-051): one head per body frame, shaped by a smooth displacement field over its bind
 * pose. Headless; a page calls `deformFace` once for each mesh when it builds a character.
 *
 * A face is a set of features, each a number: 0 is the pack's own face, −1 to 1 what a human-like
 * face may have. Each feature moves the points near its landmark by a brush: a shift, a scale or a
 * shear about the landmark, faded out to nothing at the brush's rim. The brushes add up, so their
 * order does not matter. Round each eye the sum gives way to one rigid move and one even scale,
 * so an eyeball stays a ball, in lids that go with it.
 *
 * The body, the eyes, the brows, the hair, the beard, a helmet and a hood all pass through the
 * same field, so what lay on the skin still does. Points below the neck do not move.
 */
import type { BodyFrame } from './peoples';

export const FACE_FEATURES = [
  // ---- The head's outline ----
  /** The jaw's corners, narrow to broad. */
  'jaw',
  /** The chin, short to long. */
  'chin',
  /** The chin, pointed to square. */
  'chinWidth',
  /** The chin, back to jutting. */
  'chinForward',
  /** The cheekbones, flat to wide. */
  'cheekbones',
  /** The cheeks, hollow to round. */
  'cheeks',
  /** The skull, narrow to broad. */
  'skull',
  /** The forehead, sloping back to domed. */
  'forehead',
  // ---- The nose ----
  /** The nose, short to long (forward). */
  'nose',
  /** Its tip, turned up to drooping. */
  'noseDroop',
  /** Its wings and tip, thin to broad. */
  'noseWidth',
  /** Its bridge, dished to humped. */
  'bridge',
  // ---- Eyes and brows ----
  /** The brow ridge, smooth to heavy. */
  'browRidge',
  /** The brows, low to high. */
  'browHeight',
  /** The brows' inner ends, down (stern) to up (gentle). */
  'browTilt',
  /** The eyes, close to wide set. */
  'eyeSpacing',
  /** The eyes, small to large. */
  'eyeSize',
  /** The outer corners, down to up. */
  'eyeTilt',
  /** The eyes, deep set to prominent. */
  'eyeDepth',
  // ---- The mouth ----
  /** The lips, thin to full. */
  'lips',
  /** The mouth, small to wide. */
  'mouthWidth',
  /** The corners of the mouth, down to up. */
  'smile',
  // ---- The ears ----
  /** The ears, small to large. */
  'ears',
  /** Their tips, round to drawn up and back. */
  'earTips',
] as const;
export type FaceFeature = (typeof FACE_FEATURES)[number];

/** A face: its features, one left out being 0. */
export type Face = Partial<Record<FaceFeature, number>> & {
  /** The head it lies on where that is not the frame's own. */
  head?: HeadId;
};

export interface FaceShape {
  id: string;
  name: string;
  face: Face;
}

/** The faces there are to choose from; both frames have all of them. The first is the default. */
export const FACE_SHAPES: readonly FaceShape[] = [
  { id: 'even', name: 'Even', face: { browTilt: 0.5, browHeight: 0.15, smile: 0.45 } },
  {
    id: 'keen',
    name: 'Keen',
    face: {
      jaw: -0.7,
      chin: 0.35,
      chinWidth: -0.7,
      cheekbones: 0.9,
      cheeks: -0.5,
      nose: 0.35,
      noseWidth: -0.5,
      browTilt: 0.1,
      browHeight: 0.3,
      eyeTilt: 0.7,
      lips: -0.1,
    },
  },
  {
    id: 'round',
    name: 'Round',
    face: {
      jaw: 0.4,
      chin: -0.7,
      chinWidth: 0.3,
      cheeks: 1,
      skull: 0.4,
      forehead: 0.6,
      nose: -0.6,
      noseDroop: -0.5,
      noseWidth: 0.4,
      browRidge: -0.6,
      browHeight: 0.5,
      browTilt: 0.9,
      eyeSize: 0.6,
      lips: 0.4,
      smile: 0.6,
    },
  },
  {
    id: 'stern',
    name: 'Stern',
    face: {
      jaw: 0.9,
      chin: 0.35,
      chinWidth: 0.9,
      chinForward: 0.6,
      cheeks: -0.2,
      browRidge: 0.8,
      browHeight: -0.6,
      browTilt: -0.4,
      eyeSize: -0.4,
      lips: -0.5,
      mouthWidth: 0.3,
      smile: -0.4,
    },
  },
  {
    id: 'hawk',
    name: 'Hawk',
    face: {
      jaw: -0.2,
      chinWidth: -0.3,
      chinForward: -0.4,
      cheeks: -0.8,
      skull: -0.5,
      forehead: -0.7,
      nose: 0.8,
      noseDroop: 0.6,
      noseWidth: -0.2,
      bridge: 1,
      browRidge: 0.4,
      browTilt: 0.2,
      eyeSpacing: -0.6,
      eyeDepth: -0.6,
      lips: -0.4,
    },
  },
  {
    id: 'broad',
    name: 'Broad',
    face: {
      jaw: 0.7,
      chin: -0.1,
      skull: 0.7,
      cheekbones: 0.7,
      cheeks: 0.4,
      nose: -0.3,
      noseWidth: 1,
      bridge: -0.4,
      browTilt: 0.5,
      eyeSpacing: 0.8,
      lips: 0.9,
      mouthWidth: 1,
      smile: 0.2,
    },
  },
  {
    id: 'gentle',
    name: 'Gentle',
    face: {
      jaw: -0.4,
      chinWidth: -0.4,
      cheeks: 0.4,
      forehead: 0.4,
      nose: -0.2,
      noseDroop: -0.3,
      noseWidth: -0.3,
      browRidge: -0.8,
      browHeight: 0.6,
      browTilt: 1,
      eyeSize: 0.7,
      eyeTilt: -0.6,
      lips: 0.3,
      smile: 0.5,
    },
  },
  {
    id: 'weathered',
    name: 'Weathered',
    face: {
      jaw: 0.1,
      chin: 0.4,
      chinForward: 0.7,
      cheekbones: 0.5,
      cheeks: -1,
      nose: 0.5,
      noseDroop: 0.8,
      noseWidth: 0.6,
      bridge: 0.4,
      browRidge: 0.7,
      browTilt: 0.7,
      eyeSize: -0.5,
      eyeTilt: -0.6,
      eyeDepth: -0.8,
      lips: -1,
      mouthWidth: 0.4,
      smile: -0.2,
      ears: 0.9,
    },
  },
  {
    id: 'impish',
    name: 'Impish',
    face: {
      jaw: -0.5,
      chin: -0.3,
      chinWidth: -1,
      cheekbones: 0.6,
      cheeks: 0.3,
      nose: 0.3,
      noseDroop: -0.5,
      noseWidth: -0.2,
      bridge: -0.6,
      browHeight: 0.6,
      browTilt: 0.3,
      eyeSpacing: 0.3,
      eyeSize: 0.3,
      eyeTilt: 0.7,
      mouthWidth: 0.7,
      smile: 0.8,
      ears: 0.5,
    },
  },
];

type Point = readonly [number, number, number];

/** The places of a head's features in its frame's bind pose (m), on its left side. */
export interface FaceLandmarks {
  eye: Point;
  eyeRadius: number;
  brow: Point;
  /** The root of the nose between the eyes, its tip, and the wing's outermost point. */
  nasion: Point;
  noseTip: Point;
  noseWing: Point;
  mouth: Point;
  mouthCorner: Point;
  chin: Point;
  jawCorner: Point;
  cheekbone: Point;
  cheek: Point;
  /** Where the ear grows from the head: the middle of its root. */
  ear: Point;
  earTip: Point;
  forehead: Point;
  /** The middle of the brain case. */
  skull: Point;
  /** How much larger the head is than a human-like one in the bind pose, 1 where left out. */
  size?: number;
}

/** Heads that are no frame's own: a people's, on the one frame it has or on both. */
export type HeadId = 'troll' | 'firbolg';
export type HeadMarks = 'troll' | `firbolg.${BodyFrame}`;

export const marksOf = (frame: BodyFrame, head?: HeadId): FaceLandmarks =>
  FACE_LANDMARKS[head === 'firbolg' ? (`firbolg.${frame}` as const) : (head ?? frame)];

/** Read off the bodies' meshes; `tests/face.test.ts` holds them to the committed ones. */
export const FACE_LANDMARKS: Readonly<Record<BodyFrame | HeadMarks, FaceLandmarks>> = {
  masculine: {
    eye: [0.0338, 1.7098, 0.066],
    eyeRadius: 0.015,
    brow: [0.036, 1.7225, 0.082],
    nasion: [0, 1.704, 0.091],
    noseTip: [0, 1.667, 0.113],
    noseWing: [0.017, 1.661, 0.085],
    mouth: [0, 1.638, 0.09],
    mouthCorner: [0.027, 1.637, 0.075],
    chin: [0, 1.604, 0.08],
    jawCorner: [0.062, 1.638, 0.008],
    cheekbone: [0.062, 1.687, 0.045],
    cheek: [0.048, 1.658, 0.058],
    ear: [0.074, 1.692, -0.004],
    earTip: [0.088, 1.721, -0.028],
    forehead: [0, 1.765, 0.088],
    skull: [0, 1.745, -0.01],
  },
  feminine: {
    eye: [0.0345, 1.6463, 0.006],
    eyeRadius: 0.0165,
    brow: [0.036, 1.6625, 0.026],
    nasion: [0, 1.642, 0.033],
    noseTip: [0, 1.607, 0.0555],
    noseWing: [0.0165, 1.603, 0.03],
    mouth: [0, 1.58, 0.038],
    mouthCorner: [0.0275, 1.581, 0.02],
    chin: [0, 1.549, 0.024],
    jawCorner: [0.06, 1.58, -0.055],
    cheekbone: [0.06, 1.622, -0.012],
    cheek: [0.047, 1.598, 0.002],
    ear: [0.073, 1.63, -0.07],
    earTip: [0.087, 1.658, -0.092],
    forehead: [0, 1.7, 0.028],
    skull: [0, 1.68, -0.075],
  },
  troll: {
    eye: [0.0587, 1.6342, 0.2691],
    eyeRadius: 0.0205,
    brow: [0.0587, 1.676, 0.277],
    nasion: [0, 1.677, 0.31],
    noseTip: [0, 1.472, 0.415],
    noseWing: [0.0733, 1.4969, 0.3536],
    mouth: [0, 1.4969, 0.3008],
    mouthCorner: [0.0997, 1.5321, 0.248],
    chin: [0, 1.437, 0.275],
    jawCorner: [0.1173, 1.5086, 0.1717],
    cheekbone: [0.1173, 1.6025, 0.2245],
    cheek: [0.106, 1.564, 0.277],
    ear: [0.1232, 1.6201, 0.1248],
    earTip: [0.2699, 1.6025, 0.0368],
    forehead: [0, 1.7374, 0.2714],
    skull: [0, 1.6494, 0.1424],
    size: 2,
  },
  'firbolg.masculine': {
    eye: [0.043, 1.697, 0.0655],
    eyeRadius: 0.0215,
    brow: [0.045, 1.732, 0.082],
    nasion: [0, 1.695, 0.097],
    noseTip: [0, 1.657, 0.1345],
    noseWing: [0.0314, 1.649, 0.097],
    mouth: [0, 1.624, 0.098],
    mouthCorner: [0.045, 1.634, 0.078],
    chin: [0, 1.593, 0.087],
    jawCorner: [0.079, 1.63, 0.008],
    cheekbone: [0.086, 1.683, 0.035],
    cheek: [0.07, 1.657, 0.065],
    ear: [0.094, 1.687, -0.01],
    earTip: [0.128, 1.715, -0.024],
    forehead: [0, 1.765, 0.09],
    skull: [0, 1.745, -0.01],
    size: 1.25,
  },
  'firbolg.feminine': {
    eye: [0.043, 1.632, 0.0005],
    eyeRadius: 0.0215,
    brow: [0.045, 1.667, 0.017],
    nasion: [0, 1.63, 0.032],
    noseTip: [0, 1.592, 0.0615],
    noseWing: [0.0207, 1.584, 0.032],
    mouth: [0, 1.559, 0.033],
    mouthCorner: [0.045, 1.569, 0.013],
    chin: [0, 1.528, 0.024],
    jawCorner: [0.0699, 1.565, -0.057],
    cheekbone: [0.086, 1.618, -0.03],
    cheek: [0.07, 1.592, 0],
    ear: [0.094, 1.622, -0.075],
    earTip: [0.128, 1.65, -0.089],
    forehead: [0, 1.7, 0.025],
    skull: [0, 1.68, -0.075],
    size: 1.25,
  },
};

// ---- The brushes ----

/**
 * One feature's brush at its full measure (1). A point `p` within `reach` of the landmark moves
 * by `shift` + `scale` · (p − at) + `shear` · (p.x − at.x) in y, times the fade. A paired brush
 * works on the left side and mirrored on the right.
 */
interface Brush extends Stroke {
  feature: FaceFeature;
}

/** What a brush does, whatever its feature. */
interface Stroke {
  at: (l: FaceLandmarks) => Point;
  paired: boolean;
  reach: Point;
  shift?: Point;
  scale?: Point;
  shear?: number;
}

const between = (a: Point, b: Point, t: number): Point => [
  a[0] + t * (b[0] - a[0]),
  a[1] + t * (b[1] - a[1]),
  a[2] + t * (b[2] - a[2]),
];

const BRUSHES: readonly Brush[] = [
  {
    feature: 'jaw',
    at: (l) => between(l.jawCorner, l.chin, 0.25),
    paired: true,
    reach: [0.05, 0.05, 0.075],
    shift: [0.014, 0, 0],
  },
  {
    feature: 'chin',
    at: (l) => l.chin,
    paired: false,
    reach: [0.07, 0.05, 0.075],
    shift: [0, -0.013, 0.001],
  },
  {
    feature: 'chinWidth',
    at: (l) => l.chin,
    paired: false,
    reach: [0.055, 0.034, 0.055],
    scale: [0.42, 0, 0],
  },
  {
    feature: 'chinForward',
    at: (l) => l.chin,
    paired: false,
    reach: [0.06, 0.036, 0.06],
    shift: [0, 0, 0.01],
  },
  {
    feature: 'cheekbones',
    at: (l) => l.cheekbone,
    paired: true,
    reach: [0.04, 0.032, 0.05],
    shift: [0.009, 0.001, 0.003],
  },
  {
    feature: 'cheeks',
    at: (l) => l.cheek,
    paired: true,
    reach: [0.038, 0.036, 0.045],
    shift: [0.009, 0, 0.005],
  },
  {
    feature: 'skull',
    at: (l) => l.skull,
    paired: false,
    reach: [0.17, 0.13, 0.19],
    scale: [0.16, 0.03, 0],
  },
  {
    feature: 'forehead',
    at: (l) => l.forehead,
    paired: false,
    reach: [0.1, 0.05, 0.11],
    shift: [0, 0.002, 0.009],
  },
  {
    feature: 'nose',
    at: (l) => l.noseTip,
    paired: false,
    reach: [0.03, 0.034, 0.05],
    shift: [0, 0, 0.016],
  },
  {
    feature: 'noseDroop',
    at: (l) => l.noseTip,
    paired: false,
    reach: [0.034, 0.034, 0.04],
    shift: [0, -0.009, 0.001],
  },
  {
    feature: 'noseWidth',
    at: (l) => between(l.noseTip, [0, l.noseWing[1], l.noseWing[2]], 0.5),
    paired: false,
    reach: [0.036, 0.03, 0.045],
    scale: [0.5, 0, 0],
  },
  {
    feature: 'bridge',
    at: (l) => between(l.nasion, l.noseTip, 0.4),
    paired: false,
    reach: [0.022, 0.026, 0.034],
    shift: [0, 0.001, 0.008],
  },
  {
    feature: 'browRidge',
    at: (l) => [0, l.brow[1] + 0.002, l.brow[2]],
    paired: false,
    reach: [0.085, 0.027, 0.09],
    shift: [0, -0.002, 0.009],
  },
  {
    feature: 'browHeight',
    at: (l) => l.brow,
    paired: true,
    reach: [0.045, 0.026, 0.09],
    shift: [0, 0.007, 0],
  },
  {
    feature: 'browTilt',
    at: (l) => l.brow,
    paired: true,
    reach: [0.042, 0.03, 0.09],
    shear: -0.6,
  },
  {
    feature: 'lips',
    at: (l) => l.mouth,
    paired: false,
    reach: [0.04, 0.018, 0.034],
    shift: [0, 0, 0.004],
    scale: [0, 0.4, 0],
  },
  {
    feature: 'mouthWidth',
    at: (l) => l.mouth,
    paired: false,
    reach: [0.052, 0.022, 0.05],
    scale: [0.4, 0, 0],
  },
  {
    feature: 'smile',
    at: (l) => l.mouthCorner,
    paired: true,
    reach: [0.024, 0.024, 0.034],
    shift: [0.001, 0.0055, -0.001],
  },
  {
    feature: 'ears',
    at: (l) => l.ear,
    paired: true,
    reach: [0.045, 0.07, 0.06],
    scale: [0.5, 0.42, 0.36],
  },
  {
    feature: 'earTips',
    at: (l) => l.earTip,
    paired: true,
    reach: [0.026, 0.034, 0.036],
    shift: [0.005, 0.015, -0.011],
  },
];

/** A stroke that widens all there is of a head by these shares, from behind the nose. */
function wider(scale: Point): Stroke {
  return {
    at: (l) => between(l.skull, l.mouth, 0.3),
    paired: false,
    reach: [0.24, 0.2, 0.25],
    scale,
  };
}

/** How a frame's skull grows into the one a people's head is modeled over. */
const HEAD_FITS: Partial<Record<HeadId, Readonly<Record<BodyFrame, readonly Stroke[]>>>> = {
  firbolg: {
    masculine: [wider([0.36, 0.03, 0.04])],
    // The hair of this frame lies closer at the back.
    feminine: [wider([0.36, 0.03, 0.1])],
  },
};

/** What the eyes' features do at 1: m sideways, share of the size, radians, m forward. */
const EYE = { spacing: 0.005, size: 0.26, tilt: 0.2, depth: 0.004 };
/** The eye's rigid ball and where it has faded out, in radii of the eye. */
const EYE_CORE = 1.2;
const EYE_RIM = 2.8;
/** Points further than this from the skull's middle are no part of a head (m). */
const HEAD_REACH = 0.4;

/** A brush laid on a frame at a face's measure: 13 numbers a row. */
const ROW = 13;

/** What `deformPoint` leaves: the shift and its gradient, row by row. */
interface Field {
  rows: Float64Array;
  count: number;
  marks: FaceLandmarks;
  eye: { x: number; z: number; size: number; tilt: number };
}

function layBrushes(marks: FaceLandmarks, face: Face): Field {
  const { size = 1 } = marks;
  return {
    ...laid(
      marks,
      BRUSHES.map((b) => [b, face[b.feature] ?? 0] as const).filter(([, k]) => k !== 0),
    ),
    marks,
    eye: {
      x: size * EYE.spacing * (face.eyeSpacing ?? 0),
      z: size * EYE.depth * (face.eyeDepth ?? 0),
      size: EYE.size * (face.eyeSize ?? 0),
      tilt: EYE.tilt * (face.eyeTilt ?? 0),
    },
  };
}

/** Strokes, each with how much of it, as rows of numbers at a head's measure. */
function laid(
  marks: FaceLandmarks,
  live: readonly (readonly [Stroke, number])[],
): Pick<Field, 'rows' | 'count'> {
  const { size = 1 } = marks;
  const rows = new Float64Array(ROW * live.reduce((n, [b]) => n + (b.paired ? 2 : 1), 0));
  let o = 0;
  for (const [b, k] of live) {
    const c = b.at(marks);
    for (const side of b.paired ? [1, -1] : [1]) {
      rows.set(
        [
          c[0] * side,
          c[1],
          c[2],
          ...b.reach.map((r) => 1 / (r * size)),
          ...(b.shift ?? [0, 0, 0]).map((v, i) => (i === 0 ? side : 1) * v * k * size),
          ...(b.scale ?? [0, 0, 0]).map((v) => v * k),
          (b.shear ?? 0) * side * k,
        ],
        o,
      );
      o += ROW;
    }
  }
  return { rows, count: rows.length / ROW };
}

/**
 * The brushes' sum at a point: `out[0..2]` the shift, `out[3..11]` its gradient, d(shift i) by
 * d(axis j) at 3 + 3 i + j.
 */
function brushSum(
  r: Float64Array,
  count: number,
  x: number,
  y: number,
  z: number,
  out: Float64Array,
): void {
  out.fill(0, 0, 12);
  for (let n = 0, o = 0; n < count; n++, o += ROW) {
    const dx = x - r[o];
    const dy = y - r[o + 1];
    const dz = z - r[o + 2];
    const qx = dx * r[o + 3];
    const qy = dy * r[o + 4];
    const qz = dz * r[o + 5];
    const e = 1 - qx * qx - qy * qy - qz * qz;
    if (e <= 0) continue;
    // The fade (1 − q²)² and its gradient.
    const w = e * e;
    const gx = -4 * e * qx * r[o + 3];
    const gy = -4 * e * qy * r[o + 4];
    const gz = -4 * e * qz * r[o + 5];
    const vx = r[o + 6] + r[o + 9] * dx;
    const vy = r[o + 7] + r[o + 10] * dy + r[o + 12] * dx;
    const vz = r[o + 8] + r[o + 11] * dz;
    out[0] += w * vx;
    out[1] += w * vy;
    out[2] += w * vz;
    out[3] += gx * vx + w * r[o + 9];
    out[4] += gy * vx;
    out[5] += gz * vx;
    out[6] += gx * vy + w * r[o + 12];
    out[7] += gy * vy + w * r[o + 10];
    out[8] += gz * vy;
    out[9] += gx * vz;
    out[10] += gy * vz;
    out[11] += gz * vz + w * r[o + 11];
  }
}

/** The whole shift at a point, the eyes made rigid, in the same places of `out`. */
function shiftAt(
  f: Field,
  middles: readonly Float64Array[],
  x: number,
  y: number,
  z: number,
  out: Float64Array,
): void {
  brushSum(f.rows, f.count, x, y, z, out);
  const { eye, eyeRadius } = f.marks;
  for (let k = 0; k < 2; k++) {
    const side = k === 0 ? 1 : -1;
    const dx = x - eye[0] * side;
    const dy = y - eye[1];
    const dz = z - eye[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / eyeRadius;
    if (d >= EYE_RIM) continue;
    // 1 within the core, then a smooth fall to 0 at the rim.
    const t = d <= EYE_CORE ? 0 : (d - EYE_CORE) / (EYE_RIM - EYE_CORE);
    const w = 1 - t * t * (3 - 2 * t);
    const slope =
      t === 0 ? 0 : (-6 * t * (1 - t)) / (EYE_RIM - EYE_CORE) / (d * eyeRadius * eyeRadius);
    const m = middles[k];
    const c = (1 + f.eye.size) * Math.cos(f.eye.tilt) - 1;
    const s = (1 + f.eye.size) * Math.sin(f.eye.tilt) * side;
    const vx = m[0] + f.eye.x * side + c * dx - s * dy;
    const vy = m[1] + s * dx + c * dy;
    const vz = m[2] + f.eye.z + f.eye.size * dz;
    const gx = slope * dx;
    const gy = slope * dy;
    const gz = slope * dz;
    const u = 1 - w;
    out[3] = u * out[3] + gx * (vx - out[0]) + w * c;
    out[4] = u * out[4] + gy * (vx - out[0]) - w * s;
    out[5] = u * out[5] + gz * (vx - out[0]);
    out[6] = u * out[6] + gx * (vy - out[1]) + w * s;
    out[7] = u * out[7] + gy * (vy - out[1]) + w * c;
    out[8] = u * out[8] + gz * (vy - out[1]);
    out[9] = u * out[9] + gx * (vz - out[2]);
    out[10] = u * out[10] + gy * (vz - out[2]);
    out[11] = u * out[11] + gz * (vz - out[2]) + w * f.eye.size;
    out[0] = u * out[0] + w * vx;
    out[1] = u * out[1] + w * vy;
    out[2] = u * out[2] + w * vz;
  }
}

/** The field of a face on a head, ready to ask for points. */
export interface FaceField {
  /**
   * Where the point goes: `out[0..2]` its shift (m), `out[3..11]` the shift's gradient by rows.
   */
  at(x: number, y: number, z: number, out: Float64Array): void;
}

export function faceField(marks: FaceLandmarks, face: Face): FaceField {
  const f = layBrushes(marks, face);
  const { eye } = marks;
  const middles = [1, -1].map((side) => {
    const m = new Float64Array(12);
    brushSum(f.rows, f.count, eye[0] * side, eye[1], eye[2], m);
    return m;
  });
  return { at: (x, y, z, out) => shiftAt(f, middles, x, y, z, out) };
}

/**
 * Gives a mesh in a frame's bind pose the face, on the frame's head or the one the face names, in
 * place: any mesh of the frame, since points off the head stay. Positions in meters, xyz after xyz;
 * the normals go with them and may be left out. A mesh with a morph target of the build goes
 * through twice, as it is and with the target added, and the difference is the new target.
 */
export function deformFace(
  positions: Float32Array,
  normals: Float32Array | null,
  frame: BodyFrame | FaceLandmarks,
  face: Face,
): void {
  const marks = typeof frame === 'string' ? marksOf(frame, face.head) : frame;
  if (!FACE_FEATURES.some((k) => (face[k] ?? 0) !== 0)) return;
  deform(positions, normals, marks, faceField(marks, face));
}

/**
 * Brings what was made for a frame's own head (hair, a beard, a hood, a helmet) onto a people's
 * head modeled over the same skull, in place. A head without a fit takes it as it is.
 */
export function fitToHead(
  positions: Float32Array,
  normals: Float32Array | null,
  frame: BodyFrame,
  head: HeadId,
): void {
  const strokes = HEAD_FITS[head]?.[frame];
  if (!strokes) return;
  const marks = FACE_LANDMARKS[frame];
  const { rows, count } = laid(
    marks,
    strokes.map((s) => [s, 1]),
  );
  deform(positions, normals, marks, { at: (x, y, z, out) => brushSum(rows, count, x, y, z, out) });
}

function deform(
  positions: Float32Array,
  normals: Float32Array | null,
  marks: FaceLandmarks,
  field: FaceField,
): void {
  const { skull, size = 1 } = marks;
  const d = new Float64Array(12);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (Math.hypot(x - skull[0], y - skull[1], z - skull[2]) > HEAD_REACH * size) continue;
    field.at(x, y, z, d);
    positions[i] = x + d[0];
    positions[i + 1] = y + d[1];
    positions[i + 2] = z + d[2];
    if (!normals) continue;
    // A normal goes by the cofactors of I + gradient.
    const a = 1 + d[3];
    const e = 1 + d[7];
    const k = 1 + d[11];
    const nx = normals[i];
    const ny = normals[i + 1];
    const nz = normals[i + 2];
    const mx =
      (e * k - d[8] * d[10]) * nx + (d[8] * d[9] - d[6] * k) * ny + (d[6] * d[10] - e * d[9]) * nz;
    const my =
      (d[5] * d[10] - d[4] * k) * nx + (a * k - d[5] * d[9]) * ny + (d[4] * d[9] - a * d[10]) * nz;
    const mz =
      (d[4] * d[8] - d[5] * e) * nx + (d[5] * d[6] - a * d[8]) * ny + (a * e - d[4] * d[6]) * nz;
    const l = Math.hypot(mx, my, mz) || 1;
    normals[i] = mx / l;
    normals[i + 1] = my / l;
    normals[i + 2] = mz / l;
  }
}
