/**
 * The peoples as data (P-051): what a people's bodies are like and what they may be, wear and
 * grow. A record holds plain numbers and ids, so the history simulation can write real ones
 * later (phase 3); the five here are placeholders with neutral names. The troll's idea is
 * folklore's: very large, slow, long-nosed, bark-skinned, with moss on its shoulders.
 *
 * Every human-like people's skin palette spans the whole range from deep to pale: a people is
 * told by its proportions, never by a skin color.
 */

/** The bone roles a proportion or a posture names; the rig's table maps them to its bones. */
export const BONE_ROLES = [
  'pelvis',
  'spine',
  'neck',
  'head',
  'clavicle',
  'upperArm',
  'lowerArm',
  'hand',
  'thigh',
  'calf',
  'foot',
] as const;
export type BoneRole = (typeof BONE_ROLES)[number];

/**
 * Multipliers on a bone's rest shape: along the bone and across it. Absolute per role, never
 * inherited from the parent bone.
 */
export interface BoneScale {
  length: number;
  thickness: number;
}

/** The body meshes' builds, as the base characters are named. */
export const BODY_BASES = ['regular', 'teen', 'superhero'] as const;
export type BodyBase = (typeof BODY_BASES)[number];
export const BODY_FRAMES = ['masculine', 'feminine'] as const;
export type BodyFrame = (typeof BODY_FRAMES)[number];

/** The proportions a player sets, each −1 to 1 with 0 the people's own mean. */
export const SLIDERS = ['build', 'shoulders', 'hips', 'arms', 'legs', 'head', 'hands'] as const;
export type Slider = (typeof SLIDERS)[number];

/** A closed range. */
export interface Range {
  min: number;
  max: number;
}

/** A part of the people's own, beside the body, the hair and the armor. */
export interface ExtraPart {
  id: string;
  /** The bone it grows from; on both sides for a paired one. */
  at: BoneRole;
  /** Chosen per character (`Appearance.extras`); else every body of the people has it. */
  optional: boolean;
}

export interface People {
  id: string;
  name: string;
  /** The body builds it comes in. */
  bases: readonly BodyBase[];
  /** Stature (m), measured upright along the bones, before the posture bends them. */
  height: Range & { mean: number };
  /** The people's own shape against the base body; a role left out is 1 and 1. */
  proportions: Partial<Record<BoneRole, BoneScale>>;
  /** How far each slider goes, within −1 to 1. */
  limits: Record<Slider, Range>;
  /**
   * Its carriage, added to every pose: Euler angles (radians, XYZ order) per role in the
   * character's own frame, right-handed with +Y up, +Z forward and +X to its left, so positive
   * x bends an upright bone forward and swings a hanging one back. A role of several bones (the
   * spine) shares its angle out among them. Paired roles are given for the left side; the right
   * one mirrors y and z.
   */
  posture: Partial<Record<BoneRole, readonly [number, number, number]>>;
  surface: {
    kind: 'skin' | 'bark';
    /** Share of the upward-facing surface under moss, 0 to 1. */
    moss: number;
  };
  /** Palettes, sRGB hex. */
  skin: readonly string[];
  hairColors: readonly string[];
  eyeColors: readonly string[];
  /** The eyes' size against the base face. */
  eyeScale: number;
  /** Hair and facial hair ids it may have, null for any; `none` is always allowed. */
  hair: readonly string[] | null;
  facialHair: readonly string[] | null;
  extras: readonly ExtraPart[];
  /** Equipment slots it cannot use, and parts (armor models) that do not fit it. */
  forbidden: { slots: readonly string[]; parts: readonly string[] };
  /** The capsule round a body of mean height (m). */
  capsule: { radius: number; height: number };
  /**
   * Its gait against the controller's speeds and the clips' own rates: `speed` how fast it
   * moves, `rate` how fast its clips play. The stride is their quotient (`strideFactor`).
   */
  gait: { speed: number; rate: number };
}

/** Skin from deep to pale, in cool, neutral and warm casts. */
const SKIN = [
  '#2e1c15',
  '#3f261b',
  '#523222',
  '#66402b',
  '#7b4f35',
  '#8f5f41',
  '#a47250',
  '#b88663',
  '#c99a78',
  '#d9b08f',
  '#e6c4a8',
  '#f1d7c2',
];
const HAIR = [
  '#17120f',
  '#2b1d15',
  '#46301f',
  '#6a4528',
  '#8c5a2e',
  '#a8703a',
  '#c79a5b',
  '#e0c48a',
  '#8f3f1f',
  '#77736d',
  '#b9b5ad',
  '#ece8df',
];
const EYES = ['#2f1d12', '#5a3a1f', '#7c5b2b', '#5f6b3a', '#3f6b57', '#4a7391', '#6f7f8a'];

const within = (r: number): Range => ({ min: -r, max: r });
const FULL: Record<Slider, Range> = {
  build: within(1),
  shoulders: within(1),
  hips: within(1),
  arms: within(1),
  legs: within(1),
  head: within(1),
  hands: within(1),
};
const bone = (length: number, thickness: number): BoneScale => ({ length, thickness });

/** The people of a character that names none. */
export const DEFAULT_PEOPLE = 'lowland';

export const PEOPLES: readonly People[] = [
  {
    id: 'lowland',
    name: 'Lowland people',
    bases: ['regular', 'teen', 'superhero'],
    height: { min: 1.5, max: 2, mean: 1.75 },
    proportions: {},
    limits: FULL,
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: HAIR,
    eyeColors: EYES,
    eyeScale: 1,
    hair: null,
    facialHair: null,
    extras: [],
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.3, height: 1.75 },
    gait: { speed: 1, rate: 1 },
  },
  {
    id: 'hill',
    name: 'Hill people',
    bases: ['regular', 'superhero'],
    height: { min: 1.2, max: 1.5, mean: 1.35 },
    proportions: {
      pelvis: bone(1, 1.3),
      spine: bone(1.05, 1.32),
      neck: bone(0.8, 1.3),
      head: bone(1.22, 1.22),
      clavicle: bone(1.22, 1.2),
      upperArm: bone(0.98, 1.3),
      lowerArm: bone(0.98, 1.35),
      hand: bone(1.25, 1.25),
      thigh: bone(0.82, 1.3),
      calf: bone(0.8, 1.3),
      foot: bone(1.2, 1.2),
    },
    // The broad build stays broad.
    limits: { ...FULL, build: { min: -0.5, max: 1 }, shoulders: { min: -0.5, max: 1 } },
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: HAIR,
    eyeColors: EYES,
    eyeScale: 1,
    hair: null,
    facialHair: null,
    extras: [],
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.34, height: 1.35 },
    gait: { speed: 1, rate: 1.25 },
  },
  {
    id: 'forest',
    name: 'Forest people',
    bases: ['regular', 'teen'],
    height: { min: 1.8, max: 2.2, mean: 2 },
    proportions: {
      pelvis: bone(1, 0.86),
      spine: bone(0.98, 0.84),
      neck: bone(1.2, 0.84),
      head: bone(0.92, 0.92),
      clavicle: bone(0.94, 0.88),
      upperArm: bone(1.06, 0.82),
      lowerArm: bone(1.08, 0.82),
      hand: bone(1, 1),
      thigh: bone(1.08, 0.84),
      calf: bone(1.1, 0.82),
      foot: bone(0.95, 0.95),
    },
    limits: { ...FULL, build: { min: -1, max: 0.5 }, shoulders: { min: -1, max: 0.6 } },
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: HAIR,
    eyeColors: EYES,
    eyeScale: 1.08,
    hair: null,
    facialHair: null,
    extras: [],
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.28, height: 2 },
    gait: { speed: 1, rate: 0.85 },
  },
  {
    id: 'river',
    name: 'River people',
    bases: ['regular', 'superhero'],
    height: { min: 1.45, max: 1.8, mean: 1.62 },
    proportions: {
      pelvis: bone(1, 1.12),
      spine: bone(1.1, 1.15),
      neck: bone(0.85, 1.15),
      head: bone(1.05, 1.05),
      clavicle: bone(1.12, 1.1),
      upperArm: bone(1.14, 1.12),
      lowerArm: bone(1.18, 1.15),
      hand: bone(1.2, 1.2),
      thigh: bone(0.88, 1.15),
      calf: bone(0.88, 1.12),
      foot: bone(1.18, 1.18),
    },
    limits: { ...FULL, build: { min: -0.7, max: 1 }, arms: { min: -0.4, max: 1 } },
    posture: { spine: [0.06, 0, 0], neck: [-0.03, 0, 0], head: [-0.03, 0, 0] },
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: HAIR,
    eyeColors: EYES,
    eyeScale: 1,
    hair: null,
    facialHair: null,
    extras: [],
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.34, height: 1.62 },
    gait: { speed: 1, rate: 1.1 },
  },
  {
    id: 'troll',
    name: 'Troll',
    bases: ['regular', 'superhero'],
    height: { min: 2.6, max: 3.2, mean: 2.9 },
    proportions: {
      pelvis: bone(1, 1.25),
      spine: bone(1.08, 1.3),
      neck: bone(0.9, 1.35),
      head: bone(1.1, 1.1),
      clavicle: bone(1.18, 1.25),
      upperArm: bone(1.24, 1.15),
      lowerArm: bone(1.32, 1.3),
      hand: bone(1.5, 1.5),
      thigh: bone(0.84, 1.2),
      calf: bone(0.84, 1.25),
      foot: bone(1.45, 1.45),
    },
    limits: { ...FULL, arms: { min: -0.3, max: 1 }, hands: { min: -0.3, max: 1 } },
    // The back bends, the head lifts to look ahead, the arms hang plumb and clear of the thighs,
    // and the knees stay bent over level feet (thigh, calf and foot add to zero).
    posture: {
      spine: [0.32, 0, 0],
      neck: [0.2, 0, 0],
      head: [-0.42, 0, 0],
      upperArm: [-0.36, 0, 0.14],
      lowerArm: [-0.12, 0, 0],
      thigh: [-0.22, 0, 0.05],
      calf: [0.4, 0, 0],
      foot: [-0.18, 0, -0.05],
    },
    surface: { kind: 'bark', moss: 0.45 },
    skin: [
      '#2f2a22',
      '#40372b',
      '#4f4535',
      '#5c4a38',
      '#6b5b46',
      '#5a5b45',
      '#4a5240',
      '#6f6f5c',
      '#7d7466',
      '#8d8676',
    ],
    hairColors: ['#1d1a14', '#33291c', '#4a3b26', '#3c4424', '#56602f', '#6f6a58', '#8f8b78'],
    eyeColors: ['#1a1410', '#3b2a14', '#8a6a1f', '#a8892e', '#5d6b34'],
    eyeScale: 0.6,
    hair: ['long', 'parted'],
    facialHair: ['beard'],
    extras: [
      { id: 'troll.nose', at: 'head', optional: false },
      { id: 'troll.moss', at: 'clavicle', optional: false },
      { id: 'troll.tusks', at: 'head', optional: true },
      { id: 'troll.tail', at: 'pelvis', optional: true },
    ],
    // No helm fits over the nose and no boot over the feet.
    forbidden: { slots: ['head', 'feet'], parts: [] },
    capsule: { radius: 0.7, height: 2.9 },
    gait: { speed: 0.8, rate: 0.55 },
  },
];

/** The shipped people of an id; null when there is none. */
export function peopleById(id: string): People | null {
  return PEOPLES.find((p) => p.id === id) ?? null;
}

/** The people's stride against the base body's: speed over rate. */
export function strideFactor(people: People): number {
  return people.gait.speed / people.gait.rate;
}
