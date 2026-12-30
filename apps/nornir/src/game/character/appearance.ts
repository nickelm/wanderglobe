/**
 * How a character looks (P-051): a small record of ids and numbers, headless. The page builds
 * the skinned mesh from it; the save holds it (`record.ts`).
 *
 * One function knows the rules, `clampAppearance`: it brings anything within what a people and
 * the available parts allow. `validateAppearance` names the fields it would change, so the two
 * cannot disagree.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { FACE_FEATURES, FACE_SHAPES } from './face';
import type { Face, FaceFeature } from './face';
import {
  BODY_FRAMES,
  BONE_ROLES,
  DEFAULT_PEOPLE,
  PEOPLES,
  peopleById,
  peopleIdNow,
  SLIDERS,
} from './peoples';
import type {
  BodyFrame,
  BoneRole,
  BoneScale,
  ExtraPart,
  LookKind,
  People,
  Range,
  Slider,
} from './peoples';

/** 2 added `features` and dropped the body's base (`upgradeAppearance`). */
export const APPEARANCE_VERSION = 2;
/** Longest name, in code points. */
export const NAME_LENGTH = 24;
export const DEFAULT_NAME = 'Adventurer';
/** The id of no hair and no facial hair. */
export const NONE = 'none';

/** The features of a face a player sets on top of its shape, each −1 to 1. */
export const FACE_SLIDERS = [
  'jaw',
  'cheeks',
  'nose',
  'noseWidth',
  'browTilt',
  'eyeSize',
  'lips',
  'ears',
] as const satisfies readonly FaceFeature[];
export type FaceSlider = (typeof FACE_SLIDERS)[number];
/** What a full slider adds to its feature: less than the shapes do, so a shape keeps its character. */
export const FACE_SLIDER_SHARE = 0.6;

export interface Body {
  frame: BodyFrame;
}

export interface Appearance {
  version: 2;
  name: string;
  /** The people's id. */
  people: string;
  body: Body;
  /** Stature (m), and the body's height for the character controller. */
  height: number;
  /** Each −1 to 1 within the people's limits; 0 is the people's mean. */
  proportions: Record<Slider, number>;
  /** An index into the people's palette, and a small shift of it (each −1 to 1). */
  skin: { index: number; light: number; warm: number };
  /** Colors are sRGB hex from the people's palettes. */
  hair: { style: string; color: string };
  /** A facial hair id; it takes the hair's color. */
  facialHair: string;
  /** The id of one of FACE_SHAPES. */
  face: string;
  features: Record<FaceSlider, number>;
  eyes: string;
  /** The people's optional extra parts this character has. */
  extras: string[];
}

/** The parts there are to choose from: ids of the page's asset table. */
export interface AvailableParts {
  bodies: readonly Body[];
  hair: readonly string[];
  facialHair: readonly string[];
  faces: readonly string[];
}

/** The parts assumed when the page gives no list of its own. The first of each is the default. */
export const STANDARD_PARTS: AvailableParts = {
  bodies: BODY_FRAMES.map((frame) => ({ frame })),
  hair: ['parted', 'long', 'buns', 'buzzed'],
  facialHair: ['beard', 'greatbeard'],
  faces: FACE_SHAPES.map((f) => f.id),
};

// ---- What a people allows ----

const clamp = (x: number, r: Range): number => Math.max(r.min, Math.min(r.max, x)) + 0;
const UNIT: Range = { min: -1, max: 1 };
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const object = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const isId = (x: unknown): x is string => typeof x === 'string' && /^[\w.-]{1,64}$/.test(x);

/** The hair ids open to a people, `none` last. */
function stylesFor(allowed: readonly string[] | null, there: readonly string[]): string[] {
  return [...there.filter((id) => id !== NONE && (!allowed || allowed.includes(id))), NONE];
}

/** What the creator screen offers for a people. */
export function appearanceChoices(
  people: People,
  parts: AvailableParts = STANDARD_PARTS,
): AvailableParts {
  const faces = parts.faces.filter((id) => !people.faces || people.faces.includes(id));
  const bodies = parts.bodies.filter((b) => people.frames.includes(b.frame));
  return {
    bodies: bodies.length > 0 ? bodies : people.frames.map((frame) => ({ frame })),
    hair: stylesFor(people.hair, parts.hair),
    facialHair: stylesFor(people.facialHair, parts.facialHair),
    faces: faces.length > 0 ? faces : (people.faces ?? STANDARD_PARTS.faces),
  };
}

// ---- Colors ----

/** The channels of an sRGB hex color, 0 to 255; null if it is none. */
function channels(hex: unknown): [number, number, number] | null {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** The palette's color nearest to `hex`; its first if that is no color. */
function nearest(palette: readonly string[], hex: unknown): string {
  const c = channels(hex);
  if (!c) return palette[0];
  let best = palette[0];
  let least = Infinity;
  for (const p of palette) {
    const q = channels(p);
    if (!q) continue;
    const d = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2;
    if (d < least) {
      least = d;
      best = p;
    }
  }
  return best;
}

/** The share a full shift moves the skin's channels by. */
const SKIN_LIGHT = 0.1;
const SKIN_WARM = 0.05;

/** The skin's color (sRGB hex): the palette's, shifted. */
export function skinColor(a: Appearance, people: People): string {
  const [r, g, b] = channels(people.skin[a.skin.index]) ?? [128, 128, 128];
  const light = 1 + SKIN_LIGHT * a.skin.light;
  const warm = SKIN_WARM * a.skin.warm;
  return (
    '#' +
    [r * light * (1 + warm), g * light, b * light * (1 - warm)]
      .map((x) => Math.min(255, Math.round(x)).toString(16).padStart(2, '0'))
      .join('')
  );
}

// ---- Clamp and validate ----

function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_NAME;
  // Control and format characters out, then white space runs to one space: a character left out
  // between two spaces must not leave both.
  const s = raw.replace(/\s/gu, ' ').replace(/\p{C}/gu, '').replace(/ +/g, ' ').trim();
  return [...s].slice(0, NAME_LENGTH).join('').trim() || DEFAULT_NAME;
}

/**
 * The nearest valid appearance to `raw` for a people, a missing or wrong field at the people's
 * default. Without `parts`, an id is kept as it is if the people allows it, so a record read
 * before the asset table is known loses nothing. Never throws; a valid record comes back equal.
 */
export function clampAppearance(raw: unknown, people: People, parts?: AvailableParts): Appearance {
  const a = object(raw);
  const choices = appearanceChoices(people, parts);
  const body = object(a.body);
  const hair = object(a.hair);
  const skin = object(a.skin);
  const sliders = object(a.proportions);
  const traits = object(a.features);

  const pick = (id: unknown, from: readonly string[], allowed: readonly string[] | null) => {
    if (id === NONE && from.includes(NONE)) return NONE;
    if (!isId(id)) return from[0];
    const ok = parts ? from.includes(id) : !allowed || allowed.includes(id);
    return ok ? id : from[0];
  };
  const bodyOf = choices.bodies.find((b) => b.frame === body.frame) ?? choices.bodies[0];
  const proportions = {} as Record<Slider, number>;
  for (const s of SLIDERS)
    proportions[s] = clamp(finite(sliders[s]) ? sliders[s] : 0, people.limits[s]);
  const features = {} as Record<FaceSlider, number>;
  for (const s of FACE_SLIDERS) features[s] = clamp(finite(traits[s]) ? traits[s] : 0, UNIT);
  const worn = Array.isArray(a.extras) ? (a.extras as unknown[]) : [];

  return {
    version: APPEARANCE_VERSION,
    name: cleanName(a.name),
    people: people.id,
    body: { frame: bodyOf.frame },
    height: clamp(finite(a.height) ? a.height : people.height.mean, people.height),
    proportions,
    skin: {
      index: clamp(finite(skin.index) ? Math.round(skin.index) : people.skin.length >> 1, {
        min: 0,
        max: people.skin.length - 1,
      }),
      light: clamp(finite(skin.light) ? skin.light : 0, UNIT),
      warm: clamp(finite(skin.warm) ? skin.warm : 0, UNIT),
    },
    hair: {
      style: pick(hair.style, choices.hair, people.hair),
      color: nearest(people.hairColors, hair.color),
    },
    // Facial hair defaults to none.
    facialHair: isId(a.facialHair)
      ? pick(a.facialHair, [NONE, ...choices.facialHair], people.facialHair)
      : NONE,
    face: pick(a.face, choices.faces, people.faces),
    features,
    eyes: nearest(people.eyeColors, a.eyes),
    extras: people.extras.filter((e) => e.optional && worn.includes(e.id)).map((e) => e.id),
  };
}

/**
 * A record of an earlier version as this one has it, else `raw` itself. Version 1 had no
 * features, and a body base that was never drawn.
 */
export function upgradeAppearance(raw: unknown): unknown {
  const { people } = object(raw);
  // The peoples had placeholders for names once (D-916).
  if (typeof people === 'string' && peopleIdNow(people) !== people)
    return upgradeAppearance({ ...object(raw), people: peopleIdNow(people) });
  if (object(raw).version !== 1) return raw;
  const features = Object.fromEntries(FACE_SLIDERS.map((s) => [s, 0]));
  return { ...object(raw), version: APPEARANCE_VERSION, features };
}

/** Whether two plain JSON values are equal, the first's further keys aside. */
function same(a: unknown, b: unknown): boolean {
  if (typeof b !== 'object' || b === null) return a === b;
  if (typeof a !== 'object' || a === null) return false;
  if (Array.isArray(b) && !(Array.isArray(a) && a.length === b.length)) return false;
  return Object.entries(b).every(([k, v]) => same((a as Record<string, unknown>)[k], v));
}

/**
 * The fields of `raw` that break the people's limits or name a part there is none of, as
 * `height` or `proportions.arms`; empty when it is valid. Without `parts`, ids are checked
 * against the people alone.
 */
export function validateAppearance(raw: unknown, people: People, parts?: AvailableParts): string[] {
  const a = object(raw);
  const bad: string[] = [];
  for (const [key, want] of Object.entries(clampAppearance(raw, people, parts))) {
    if (typeof want === 'object' && !Array.isArray(want)) {
      for (const [k, v] of Object.entries(want as Record<string, unknown>))
        if (!same(object(a[key])[k], v)) bad.push(`${key}.${k}`);
    } else if (!same(a[key], want)) bad.push(key);
  }
  return bad;
}

// ---- Making one ----

/** The people a character has when nothing says otherwise. */
export function defaultPeople(): People {
  return peopleById(DEFAULT_PEOPLE) ?? PEOPLES[0];
}

/** The looks a people's plain member has where the player has chosen none. */
export function typicalLook(
  people: People,
  frame: BodyFrame,
): Pick<Appearance, 'face' | 'hair' | 'facialHair' | 'eyes'> {
  const t = people.typical;
  return {
    face: t.face,
    hair: { style: t.hair[frame], color: t.hairColor },
    facialHair: frame === 'masculine' ? t.facialHair : NONE,
    eyes: t.eyes,
  };
}

/** The people's plain adventurer: mean height and proportions, its typical looks. */
export function defaultAppearance(
  people: People = defaultPeople(),
  parts: AvailableParts = STANDARD_PARTS,
): Appearance {
  const frame = appearanceChoices(people, parts).bodies[0].frame;
  return clampAppearance({ body: { frame }, ...typicalLook(people, frame) }, people, parts);
}

const NAME_START = ['Al', 'Bre', 'Da', 'El', 'Fa', 'Hal', 'Il', 'Ka', 'Lo', 'Mi', 'Or', 'Ru', 'Ta'];
const NAME_MID = ['', '', 'da', 'le', 'lo', 'mi', 'ne', 'ra', 're', 'vi'];
const NAME_END = ['dan', 'len', 'lin', 'mar', 'na', 'ric', 'ra', 'ren', 'ril', 'th', 'wen'];

/** A draw about `mean` within a range, denser near it. */
function about(rng: Rng, r: Range, mean: number): number {
  const t = rng.nextFloat() + rng.nextFloat() - 1;
  return clamp(mean + t * (t < 0 ? mean - r.min : r.max - mean), r);
}

/**
 * A random member of a people, always valid. It draws from `rng` in sequence, so the same
 * stream gives another character each call.
 */
export function randomAppearance(
  rng: Rng,
  people: People,
  parts: AvailableParts = STANDARD_PARTS,
): Appearance {
  const choices = appearanceChoices(people, parts);
  const body = rng.pick(choices.bodies);
  const proportions = {} as Record<Slider, number>;
  for (const s of SLIDERS)
    proportions[s] = about(rng, people.limits[s], clamp(0, people.limits[s]));
  const face = rng.pick(choices.faces);
  const features = {} as Record<FaceSlider, number>;
  for (const s of FACE_SLIDERS) features[s] = about(rng, UNIT, 0);
  return clampAppearance(
    {
      name: rng.pick(NAME_START) + rng.pick(NAME_MID) + rng.pick(NAME_END),
      body,
      height: about(rng, people.height, people.height.mean),
      proportions,
      skin: {
        index: rng.int(people.skin.length),
        light: rng.range(-1, 1),
        warm: rng.range(-1, 1),
      },
      hair: { style: rng.pick(choices.hair), color: rng.pick(people.hairColors) },
      facialHair: body.frame === 'masculine' ? rng.pick(choices.facialHair) : NONE,
      face,
      features,
      eyes: rng.pick(people.eyeColors),
      extras: people.extras.filter((e) => e.optional && rng.chance(0.5)).map((e) => e.id),
    },
    people,
    parts,
  );
}

// ---- What is drawn ----

export interface LookPart {
  /** The skinned mesh's `part` in the manifest. */
  part: string;
  /** What color its primary dye takes (`ExtraPart.dye`). */
  dye: ExtraPart['dye'];
  /**
   * Whether it is the body: the triangles whose `_REGION` is under a worn piece are left out. A
   * hair part goes whole when the `hair` region is covered.
   */
  body: boolean;
}

/**
 * The skinned parts of a character without its gear, in the order to draw them: the body, eyes,
 * brows, hair and beard, or what its people has in their place. All of them take the face
 * (`deformFace` with `faceOf`) and, where the mesh has the morph, the build (`buildShare`).
 */
export function lookParts(a: Appearance, people: People): LookPart[] {
  const extras = people.extras.filter((e) => !e.optional || a.extras.includes(e.id));
  const own = (kind: LookKind) => !extras.some((e) => e.replaces.includes(kind));
  const out: LookPart[] = [];
  const add = (part: string, dye: LookPart['dye'], body = false) => out.push({ part, dye, body });
  if (own('body')) add('body', 'skin', true);
  if (own('eyes')) add('eyes', 'eyes');
  if (own('brows')) add('brows', 'hair');
  if (own('hair') && a.hair.style !== NONE) add(a.hair.style, 'hair');
  if (own('facialHair') && a.facialHair !== NONE) add(a.facialHair, 'hair');
  for (const e of extras)
    add(e.id, e.dye, e.replaces.includes('body') || e.replaces.includes('head'));
  return out;
}

/** The share of the `build` morph (0 to 1): the build slider over the people's range. */
export function buildShare(a: Pick<Appearance, 'proportions'>, people: People): number {
  const { min, max } = people.build;
  return min + (max - min) * (0.5 + 0.5 * a.proportions.build);
}

/** The features of a character's face, for `deformFace`: its shape, its people's own, its sliders. */
export function faceOf(a: Pick<Appearance, 'face' | 'features'>, people: People): Face {
  const shape = (FACE_SHAPES.find((f) => f.id === a.face) ?? FACE_SHAPES[0]).face;
  const out: Face = people.head ? { head: people.head } : {};
  for (const k of FACE_FEATURES) {
    const own = people.face[k] ?? 0;
    const slider = FACE_SLIDER_SHARE * (a.features[k as FaceSlider] ?? 0);
    // The people's own may lie outside the range; what is added to it may not.
    const v = own + clamp((shape[k] ?? 0) + slider, UNIT);
    if (v !== 0)
      out[k] = own === 0 ? v : clamp(v, { min: Math.min(-1, own), max: Math.max(1, own) });
  }
  return out;
}

// ---- The bones ----

/** The roles stacked from the sole to the crown: their lengths make the stature. */
export const STATURE_ROLES = ['foot', 'calf', 'thigh', 'pelvis', 'spine', 'neck', 'head'] as const;

/**
 * The base body's own heights (m) in its rest pose, sole to crown: the ankle over the sole, the
 * knee over the ankle, the hip over the knee, the spine's root over the hip, the neck's root
 * over that, the head's root over the neck's, the crown over the head's root. The page reads
 * them off the loaded rig, per body mesh.
 */
export type BodyMeasures = Record<(typeof STATURE_ROLES)[number], number>;

/** Plain measures of a body of 1.8 m, for tests and before a rig is loaded. */
export const REFERENCE_MEASURES: BodyMeasures = {
  foot: 0.09,
  calf: 0.42,
  thigh: 0.42,
  pelvis: 0.09,
  spine: 0.47,
  neck: 0.09,
  head: 0.22,
};

/** What a full slider (1) adds to a role's length and thickness, as a share; −1 takes it off. */
const EFFECT: Record<Slider, Partial<Record<BoneRole, readonly [number, number]>>> = {
  build: {
    pelvis: [0, 0.16],
    spine: [0, 0.2],
    neck: [0, 0.12],
    upperArm: [0, 0.22],
    lowerArm: [0, 0.18],
    thigh: [0, 0.2],
    calf: [0, 0.18],
  },
  shoulders: { clavicle: [0.16, 0.06] },
  hips: { pelvis: [0, 0.12], thigh: [0, 0.05] },
  arms: { upperArm: [0.1, 0], lowerArm: [0.1, 0] },
  legs: { thigh: [0.1, 0], calf: [0.1, 0] },
  head: { head: [0.1, 0.1] },
  hands: { hand: [0.15, 0.15] },
};

export type BoneProportions = Record<BoneRole, BoneScale>;

/**
 * Each role's length and thickness against the base body's, such that the stature
 * (`statureOf`) is the appearance's height exactly: the people's and the sliders' proportions
 * are kept and one common scale brings the whole body to size. Head, hands and feet scale alike
 * in length and thickness, so faces and grips keep their shape and the ankle's height does not
 * depend on how the rig turns the foot's bone. The hip joints' spread goes with the pelvis's
 * thickness, the shoulders' with the clavicle's length.
 */
export function toBoneProportions(
  a: Appearance,
  people: People,
  base: BodyMeasures = REFERENCE_MEASURES,
): BoneProportions {
  const out = {} as BoneProportions;
  for (const role of BONE_ROLES) {
    const own = people.proportions[role] ?? { length: 1, thickness: 1 };
    let { length, thickness } = own;
    for (const s of SLIDERS) {
      const e = EFFECT[s][role];
      if (!e) continue;
      length *= 1 + e[0] * a.proportions[s];
      thickness *= 1 + e[1] * a.proportions[s];
    }
    out[role] = { length, thickness };
  }
  const scale = a.height / statureOf(out, base);
  for (const role of BONE_ROLES) {
    out[role].length *= scale;
    out[role].thickness *= scale;
  }
  return out;
}

/** The stature (m) of a base body under the proportions, upright. */
export function statureOf(p: BoneProportions, base: BodyMeasures = REFERENCE_MEASURES): number {
  let h = 0;
  for (const role of STATURE_ROLES) h += base[role] * p[role].length;
  return h;
}

/**
 * The capsule the body moves as (m). The host sets the controller's `bodyHeight` to the height,
 * which is the stature: a stooped people keeps the room to straighten up.
 */
export function bodyCapsule(
  a: Pick<Appearance, 'height'>,
  people: People,
): { radius: number; height: number } {
  return {
    radius: (people.capsule.radius * a.height) / people.capsule.height,
    height: a.height,
  };
}
