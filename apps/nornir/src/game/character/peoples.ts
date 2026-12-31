/**
 * The peoples as data (P-051): what a people's bodies are like and what they may be, wear and
 * grow. A record holds plain numbers and ids, so the history simulation can write real ones
 * later (phase 3). They are the Norse realm's (P-075), after myth and folklore: humans, dvärgar,
 * frostalver, kobolds and trolls, with the Celtic realm's firbolgs. Their ids are plain letters, and
 * older than two of the names: saved characters and the seeded draws hold `alv` and `vatte`. The
 * troll is folklore's: very large, strong, long-nosed, bark-skinned, with moss on its shoulders.
 *
 * Every human-like people's skin palette spans the whole range from deep to pale: a people is
 * told by its proportions, never by a skin color.
 */

import type { Face, HeadId } from './face';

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

/** The body meshes there are, one for each rig; `build` runs from the regular to the heavy one. */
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

/** The kinds of part a head and a body are drawn from. */
/** `head` is the body's own: its face, its ears and its scalp. */
export type LookKind = 'body' | 'head' | 'eyes' | 'brows' | 'hair' | 'facialHair';

/** A part of the people's own, beside the body, the hair and the armor: a skinned mesh. */
export interface ExtraPart {
  id: string;
  /** Its name in words, for the creator screen. */
  name: string;
  /** Chosen per character (`Appearance.extras`); else every body of the people has it. */
  optional: boolean;
  /**
   * What color its primary dye takes: the skin's, with the flush of the lips as its accent, the
   * hair's, the eyes', or its own as the texture has it; a `hide` has its own too, unless who
   * wears it has it dyed (`FigureOptions.kilt`). The other dyes are the texture's own.
   */
  dye: 'skin' | 'hair' | 'eyes' | 'own' | 'hide';
  /** What it stands in for: these are not drawn on a body that has it. */
  replaces: readonly LookKind[];
}

/** A coat's four colors (sRGB hex), one for each dye channel of a beast's texture set. */
export interface Fur {
  id: string;
  name: string;
  /** The coat itself (primary), and the muzzle and the light places of it (secondary). */
  coat: string;
  pale: string;
  /** Nose, lips and pads (accent), and claws and teeth (metal). */
  bare: string;
  horn: string;
}

export interface People {
  id: string;
  /** What one of them is called, and several. */
  name: string;
  plural: string;
  /** The bodies it has; one for a people whose own body is modeled once. */
  frames: readonly BodyFrame[];
  /** The build morph's share (0 regular, 1 heavy) at the ends of the build slider. */
  build: Range;
  /** Stature (m), measured upright along the bones, before the posture bends them. */
  height: Range & { mean: number };
  /** The people's own shape against the base body; a role left out is 1 and 1. */
  proportions: Partial<Record<BoneRole, BoneScale>>;
  /**
   * What single bones of a role have besides, times the role's: a trunk that is broad at the chest and
   * narrow at the waist. Rig roles' names (`RIG_ROLES`).
   */
  bones?: Readonly<Record<string, BoneScale>>;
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
  /** What is added to it while it roars, in the same measures. */
  cry?: Partial<Record<BoneRole, readonly [number, number, number]>>;
  /** What is added while it charges (D-1070): the trunk's and the head's, and the arms' as long as no
   * blow has them. */
  rush?: Partial<Record<BoneRole, readonly [number, number, number]>>;
  surface: {
    /** `fur` is a shape's (`shapes.ts`), no people's. */
    kind: 'skin' | 'bark' | 'fur';
    /** Share of the upward-facing surface under moss, 0 to 1. */
    moss: number;
    /** The coats of a body in fur, in the order of `skin`. */
    furs?: readonly Fur[];
  };
  /** Palettes, sRGB hex. */
  skin: readonly string[];
  hairColors: readonly string[];
  eyeColors: readonly string[];
  /** The head its face lies on (`FACE_LANDMARKS`); without it that of the body's frame. */
  head?: HeadId;
  /** The people's own face, added to each of the shapes; past 1 where no human-like face goes. */
  face: Face;
  /** Face shape ids it may have, null for any. */
  faces: readonly string[] | null;
  /**
   * Its plain member's face, hair, beard and eyes, where a player has chosen none: so that
   * peoples side by side are not one person in five sizes. Never a skin color.
   */
  typical: {
    face: string;
    hair: Readonly<Record<BodyFrame, string>>;
    hairColor: string;
    /** On the masculine body. */
    facialHair: string;
    eyes: string;
  };
  /** Hair and facial hair ids it may have, null for any; `none` is always allowed. */
  hair: readonly string[] | null;
  facialHair: readonly string[] | null;
  extras: readonly ExtraPart[];
  /**
   * What hangs on its bones against a grown man's: how large the things are that it holds, and
   * how far from the bone the sockets of its hands and of its trunk lie.
   */
  held: { size: number; hand: number; trunk: number };
  /**
   * Equipment slots it cannot use, and parts (armor models) that do not fit it; with `others`
   * none does that is worn and does not name it.
   */
  forbidden: { slots: readonly string[]; parts: readonly string[]; others?: boolean };
  /** The capsule round a body of mean height (m). */
  capsule: { radius: number; height: number };
  /**
   * Its gait against the controller's speeds and the clips' own rates: `speed` how fast it
   * moves, which is the same for every people (D-1214), `rate` how fast its clips play. The stride is their quotient (`strideFactor`).
   */
  gait: { speed: number; rate: number };
}

/** Skin from deep to pale, in cool, neutral and warm casts. */
const SKIN = [
  '#33221a',
  '#452e23',
  '#5a3c2c',
  '#6b4833',
  '#7d533a',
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

/** What some peoples have besides (Niklas, 2026-12-29): the blue of frost, the green of the woods, and purple. */
const BLUE_HAIR = ['#24385c', '#3f6494', '#7fa3c4', '#b9d0e0'];
const PURPLE_HAIR = ['#3a2350', '#64407f', '#9473ad'];
const GREEN_HAIR = ['#24452f', '#47754a', '#86a873'];
const BLUE_EYES = ['#2f5fae', '#63b0dc'];
const PURPLE_EYES = ['#5b3b9c', '#9a6cc9'];
const GREEN_EYES = ['#2f8a4a', '#8fbf4d'];

const within = (r: number): Range => ({ min: -r, max: r });
const HELD = { size: 1, hand: 1, trunk: 1 };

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
export const DEFAULT_PEOPLE = 'human';

export const PEOPLES: readonly People[] = [
  {
    id: 'human',
    name: 'Människa',
    plural: 'Människor',
    frames: BODY_FRAMES,
    build: { min: 0, max: 1 },
    height: { min: 1.5, max: 2, mean: 1.75 },
    proportions: {},
    limits: FULL,
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: HAIR,
    eyeColors: EYES,
    face: {},
    typical: {
      face: 'even',
      hair: { masculine: 'parted', feminine: 'long' },
      hairColor: '#46301f',
      facialHair: 'none',
      eyes: '#5a3a1f',
    },
    faces: null,
    hair: null,
    facialHair: ['beard'],
    extras: [],
    held: HELD,
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.3, height: 1.75 },
    gait: { speed: 1, rate: 1 },
  },
  {
    id: 'dvarg',
    name: 'Dvärg',
    plural: 'Dvärgar',
    frames: BODY_FRAMES,
    build: { min: 0.4, max: 1 },
    height: { min: 1.2, max: 1.5, mean: 1.35 },
    proportions: {
      pelvis: bone(1, 1.34),
      spine: bone(1.08, 1.4),
      neck: bone(0.7, 1.45),
      head: bone(1.28, 1.28),
      clavicle: bone(1.3, 1.25),
      upperArm: bone(1, 1.4),
      lowerArm: bone(0.98, 1.45),
      hand: bone(1.32, 1.32),
      thigh: bone(0.78, 1.34),
      calf: bone(0.76, 1.36),
      foot: bone(1.25, 1.25),
    },
    // The broad build stays broad.
    limits: { ...FULL, build: { min: -0.5, max: 1 }, shoulders: { min: -0.5, max: 1 } },
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: HAIR,
    eyeColors: EYES,
    // Heavy bones: a broad nose under a ledge of a brow.
    face: {
      jaw: 0.6,
      cheeks: 0.3,
      cheekbones: 0.3,
      nose: 0.6,
      noseWidth: 0.8,
      bridge: 0.3,
      browRidge: 0.8,
      browHeight: -0.3,
      eyeSize: -0.3,
      eyeDepth: -0.5,
      ears: 0.5,
    },
    typical: {
      face: 'broad',
      hair: { masculine: 'long', feminine: 'buns' },
      hairColor: '#8f3f1f',
      facialHair: 'greatbeard',
      eyes: '#7c5b2b',
    },
    faces: null,
    hair: null,
    facialHair: null,
    extras: [],
    held: HELD,
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.34, height: 1.35 },
    gait: { speed: 1, rate: 1.25 },
  },
  {
    id: 'alv',
    name: 'Frostalv',
    plural: 'Frostalver',
    frames: BODY_FRAMES,
    build: { min: 0, max: 0.35 },
    height: { min: 1.85, max: 2.25, mean: 2.05 },
    proportions: {
      pelvis: bone(1, 0.84),
      spine: bone(0.96, 0.82),
      neck: bone(1.3, 0.8),
      head: bone(0.9, 0.9),
      clavicle: bone(0.94, 0.86),
      upperArm: bone(1.08, 0.78),
      lowerArm: bone(1.12, 0.78),
      hand: bone(1.02, 1.02),
      thigh: bone(1.1, 0.82),
      calf: bone(1.14, 0.8),
      foot: bone(0.95, 0.95),
    },
    limits: { ...FULL, build: { min: -1, max: 0.5 }, shoulders: { min: -1, max: 0.6 } },
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    // Of the frost and of the woods alike, until each has a people of its own (P-076).
    hairColors: [...HAIR, ...BLUE_HAIR, ...GREEN_HAIR, ...PURPLE_HAIR],
    eyeColors: [...EYES, ...BLUE_EYES, ...GREEN_EYES, ...PURPLE_EYES],
    // Long and narrow, with a high brow and wide-set heavy-lidded eyes.
    face: {
      jaw: -0.5,
      chin: 0.7,
      chinWidth: -0.4,
      cheekbones: 0.6,
      cheeks: -0.5,
      skull: -0.5,
      forehead: 0.6,
      nose: 0.2,
      noseWidth: -0.5,
      browHeight: 0.5,
      eyeSpacing: 0.4,
    },
    typical: {
      face: 'keen',
      hair: { masculine: 'long', feminine: 'long' },
      hairColor: '#b9b5ad',
      facialHair: 'none',
      eyes: '#3f6b57',
    },
    faces: null,
    hair: null,
    facialHair: ['beard'],
    extras: [],
    held: HELD,
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.28, height: 2.05 },
    gait: { speed: 1, rate: 0.85 },
  },
  {
    id: 'vatte',
    name: 'Kobold',
    plural: 'Kobolds',
    frames: BODY_FRAMES,
    build: { min: 0, max: 0.6 },
    height: { min: 0.95, max: 1.25, mean: 1.1 },
    proportions: {
      pelvis: bone(1, 1.05),
      spine: bone(1, 1),
      neck: bone(0.75, 0.9),
      head: bone(1.5, 1.5),
      clavicle: bone(0.92, 0.95),
      upperArm: bone(0.98, 0.98),
      lowerArm: bone(0.98, 1),
      hand: bone(1.2, 1.2),
      thigh: bone(0.92, 1),
      calf: bone(0.88, 1),
      foot: bone(1.2, 1.2),
    },
    limits: { ...FULL, build: { min: -0.7, max: 1 }, head: { min: -1, max: 0.4 } },
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: [...HAIR, ...BLUE_HAIR, ...PURPLE_HAIR],
    eyeColors: [...EYES, ...BLUE_EYES, ...PURPLE_EYES],
    // Grown, and not to be taken for children: big ears, a sharp nose, a wide mouth.
    face: {
      jaw: 0.2,
      chinWidth: -0.4,
      cheekbones: 0.7,
      nose: 0.7,
      noseDroop: 0.2,
      browHeight: 0.4,
      eyeSize: 0.5,
      mouthWidth: 0.4,
      smile: 0.4,
      ears: 1,
    },
    typical: {
      face: 'impish',
      hair: { masculine: 'parted', feminine: 'parted' },
      hairColor: '#a8703a',
      facialHair: 'none',
      eyes: '#5f6b3a',
    },
    faces: null,
    hair: null,
    facialHair: ['beard'],
    extras: [],
    held: HELD,
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.22, height: 1.1 },
    gait: { speed: 1, rate: 1.47 },
  },
  {
    id: 'firbolg',
    name: 'Firbolg',
    plural: 'Firbolgs',
    frames: BODY_FRAMES,
    build: { min: 0, max: 0.35 },
    height: { min: 2.15, max: 2.6, mean: 2.4 },
    // Tall and not fat: a chest like a barrel on a narrow waist, long limbs, a big round head.
    proportions: {
      pelvis: bone(1, 0.98),
      spine: bone(1, 1.18),
      neck: bone(0.7, 1.6),
      head: bone(1.5, 1.5),
      clavicle: bone(1.5, 1.4),
      upperArm: bone(1.08, 1.36),
      lowerArm: bone(1.06, 1.36),
      hand: bone(1.42, 1.42),
      thigh: bone(1.02, 1.16),
      calf: bone(1.02, 1.2),
      foot: bone(1.3, 1.3),
    },
    bones: { spine1: bone(1, 0.74), spine2: bone(1, 1), spine3: bone(1, 1.3) },
    limits: { ...FULL, build: { min: -1, max: 0.5 } },
    posture: {},
    surface: { kind: 'skin', moss: 0 },
    skin: SKIN,
    hairColors: [...HAIR, ...GREEN_HAIR, ...PURPLE_HAIR],
    eyeColors: [...EYES, ...GREEN_EYES, ...PURPLE_EYES],
    face: {},
    typical: {
      face: 'round',
      hair: { masculine: 'long', feminine: 'buns' },
      hairColor: '#8f3f1f',
      facialHair: 'none',
      eyes: '#2f8a4a',
    },
    faces: null,
    hair: null,
    facialHair: null,
    // Hair, beards and helmets are the common ones: the head is modeled over the common skull.
    extras: [
      { id: 'firbolg.head', name: 'Head', optional: false, dye: 'skin', replaces: ['head'] },
      { id: 'firbolg.eyes', name: 'Eyes', optional: false, dye: 'eyes', replaces: ['eyes'] },
      { id: 'firbolg.brows', name: 'Brows', optional: false, dye: 'hair', replaces: ['brows'] },
    ],
    head: 'firbolg',
    held: HELD,
    forbidden: { slots: [], parts: [] },
    capsule: { radius: 0.42, height: 2.4 },
    gait: { speed: 1, rate: 0.78 },
  },
  {
    id: 'troll',
    name: 'Troll',
    plural: 'Troll',
    frames: ['masculine'],
    build: { min: 0.1, max: 1 },
    height: { min: 2.6, max: 3.2, mean: 2.9 },
    // Two meters and nine of it are trunk, head and arms; the legs are a grown man's.
    proportions: {
      pelvis: bone(1.6, 2.3),
      spine: bone(2.05, 2.2),
      neck: bone(1.4, 2.2),
      head: bone(2.1, 2.1),
      clavicle: bone(2.3, 2.2),
      upperArm: bone(1.95, 2),
      lowerArm: bone(1.95, 2),
      hand: bone(2.4, 2.4),
      thigh: bone(1.05, 2),
      calf: bone(1.05, 2),
      foot: bone(1.9, 1.9),
    },
    limits: { ...FULL, arms: { min: -0.3, max: 1 }, hands: { min: -0.3, max: 1 } },
    // The trunk leans and the head lifts to look ahead; the arms hang clear of the belly. The
    // stoop itself is in the body's shape.
    posture: {
      spine: [0.14, 0, 0],
      neck: [0.06, 0, 0],
      head: [-0.18, 0, 0],
      upperArm: [-0.12, 0, 0.16],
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
      '#66654f',
      '#736a5a',
    ],
    hairColors: ['#1d1a14', '#33291c', '#4a3b26', '#3c4424', '#56602f', '#6b6450', '#7d7862'],
    eyeColors: ['#1a1410', '#3b2a14', '#8a6a1f', '#a8892e', '#5d6b34'],
    // Always a little gentle, whatever the shape.
    face: { browTilt: 0.5, lips: 0.4, noseWidth: 0.3 },
    typical: {
      face: 'even',
      hair: { masculine: 'none', feminine: 'none' },
      hairColor: '#4a3b26',
      facialHair: 'none',
      eyes: '#8a6a1f',
    },
    faces: null,
    hair: [],
    facialHair: [],
    extras: [
      {
        id: 'troll.body',
        name: 'Body',
        optional: false,
        dye: 'skin',
        replaces: ['body', 'brows'],
      },
      { id: 'troll.eyes', name: 'Eyes', optional: false, dye: 'eyes', replaces: ['eyes'] },
      { id: 'troll.hair', name: 'Hair', optional: false, dye: 'hair', replaces: ['hair'] },
      { id: 'troll.tufts', name: 'Tufts', optional: false, dye: 'hair', replaces: [] },
      { id: 'troll.kilt', name: 'Hide kilt', optional: false, dye: 'hide', replaces: [] },
      { id: 'troll.garden', name: 'Ferns', optional: false, dye: 'own', replaces: [] },
      { id: 'troll.beard', name: 'Beard', optional: true, dye: 'hair', replaces: ['facialHair'] },
      { id: 'troll.tusks', name: 'Tusks', optional: true, dye: 'own', replaces: [] },
    ],
    head: 'troll',
    held: { size: 1.6, hand: 1.6, trunk: 2.3 },
    // It wears what it made for itself, over the kilt it never takes off, and takes up what it
    // finds lying about; nothing else was ever cut its size.
    forbidden: { slots: ['cloak', 'belt', 'back'], parts: [], others: true },
    capsule: { radius: 0.7, height: 2.9 },
    gait: { speed: 1, rate: 0.69 },
  },
];

/** The ids of the placeholders, in characters kept before the peoples had their names. */
const FORMER: ReadonlyMap<string, string> = new Map([
  ['lowland', 'human'],
  ['hill', 'dvarg'],
  ['forest', 'alv'],
  ['river', 'vatte'],
]);

/** An id as it is today. */
export const peopleIdNow = (id: string): string => FORMER.get(id) ?? id;

/** The shipped people of an id, or of the one it had; null when there is none. */
export function peopleById(id: string): People | null {
  const now = peopleIdNow(id);
  return PEOPLES.find((p) => p.id === now) ?? null;
}

/** The people's stride against the base body's: speed over rate. */
export function strideFactor(people: People): number {
  return people.gait.speed / people.gait.rate;
}
