/**
 * The shapes a character may go in (P-056): a *hamn*, the skin of a beast on two legs that takes
 * the place of the person and of all it wears while it lasts, and leaves it its weapons. A shape is
 * no people: nobody is born one, the creator does not offer it and no save holds it. It is a record
 * of its own, from which `shapeBody` makes what the page draws a body from, and it moves on the
 * clips and the skeleton of the masculine body as a people does.
 *
 * Only the bear is here (D-1028); a wolf, a boar and a stag are proposed.
 */
import { defaultAppearance } from './appearance';
import type { Appearance } from './appearance';
import { peopleById } from './peoples';
import type { BodyFrame, BoneScale, ExtraPart, Fur, People, Slider } from './peoples';
import type { Equipment, Slot, WeaponClass } from '../items';

export interface Shape {
  id: string;
  /** The word for it, and the beast's: "björnhamn", "björn". */
  name: string;
  beast: string;
  /** The body frame whose skeleton it is hung on, whoever takes it. */
  frame: BodyFrame;
  /** Upright (m), as a people's stature is measured; the ears stand a little over it. */
  height: number;
  /** Where the eyes are as it stands at ease (m): for a camera and a line of sight. */
  eyeHeight: number;
  /** As a people has them: its bones against the plain body's, its carriage, its gait. */
  proportions: People['proportions'];
  posture: People['posture'];
  gait: People['gait'];
  /** The capsule it moves as (m). */
  capsule: People['capsule'];
  /** How large what it holds is against a person's, and how far out its hands' sockets lie. */
  held: People['held'];
  /**
   * Whose clips it plays with a class of weapon (`CharacterManifest.peopleClips`); everyone's with
   * the others.
   */
  clips: Partial<Record<WeaponClass, string>>;
  /** Its meshes: `fur` takes the coat's four dyes, `eyes` the eyes' color. */
  parts: readonly { id: string; name: string; dye: 'fur' | 'eyes' }[];
  /** The coats it may have; the first is the plain one. */
  furs: readonly Fur[];
  eyes: string;
  /** The equipment that is still seen on it; the rest is under the coat. */
  shows: readonly Slot[];
}

/** A shape someone is in, and which of its coats it has. */
export interface FigureShape {
  id: string;
  /** The coat's id; the shape's first without one. */
  fur?: string | undefined;
}

const bone = (length: number, thickness: number): BoneScale => ({ length, thickness });

/** What a shape leaves in the hands: weapons and shields, and nothing that is worn or slung. */
const HANDS: readonly Slot[] = ['mainHand', 'offHand'];

export const SHAPES: readonly Shape[] = [
  {
    id: 'bear',
    name: 'björnhamn',
    beast: 'björn',
    frame: 'masculine',
    height: 2.3,
    eyeHeight: 1.98,
    // Long in the trunk and short in the leg, with a head to fit.
    proportions: {
      pelvis: bone(1.25, 2.15),
      spine: bone(1.72, 1.9),
      neck: bone(1.2, 2),
      head: bone(1.6, 1.6),
      clavicle: bone(1.6, 1.8),
      upperArm: bone(1.32, 1.8),
      lowerArm: bone(1.26, 1.8),
      hand: bone(1.65, 1.65),
      thigh: bone(0.88, 1.8),
      calf: bone(0.8, 1.8),
      foot: bone(1.45, 1.45),
    },
    // Heavy in front: the head goes before the shoulders and looks up from there.
    posture: {
      spine: [0.12, 0, 0],
      neck: [0.1, 0, 0],
      head: [-0.2, 0, 0],
      upperArm: [-0.1, 0, 0.2],
    },
    gait: { speed: 1, rate: 0.95 },
    capsule: { radius: 0.5, height: 2.3 },
    held: { size: 1.15, hand: 1.65, trunk: 1.95 },
    // A belly in the way of a long haft or a bow is what the troll's clips were made for. One in each paw it
    // swings as anybody does, and a change of shape then goes on in the middle of a blow.
    clips: { twoHanded: 'troll', staff: 'troll', bow: 'troll' },
    parts: [
      { id: 'beast.body', name: 'Body', dye: 'fur' },
      { id: 'bear.head', name: 'Head', dye: 'fur' },
      { id: 'bear.coat', name: 'Coat', dye: 'fur' },
      { id: 'bear.ruff', name: 'Ruff', dye: 'fur' },
      { id: 'bear.eyes', name: 'Eyes', dye: 'eyes' },
    ],
    furs: [
      {
        id: 'brown',
        name: 'Brown',
        coat: '#4a3424',
        pale: '#8f6b47',
        bare: '#211a18',
        horn: '#4a3f33',
      },
      {
        id: 'black',
        name: 'Black',
        coat: '#26211f',
        pale: '#8a6642',
        bare: '#151213',
        horn: '#35302b',
      },
      {
        id: 'gray',
        name: 'Gray',
        coat: '#6b6259',
        pale: '#a8998a',
        bare: '#23201f',
        horn: '#4d463e',
      },
      {
        id: 'pale',
        name: 'Pale',
        coat: '#b9a27c',
        pale: '#dccba8',
        bare: '#2a2220',
        horn: '#5c5142',
      },
    ],
    eyes: '#a5641f',
    shows: HANDS,
  },
];

export const shapeById = (id: string): Shape | null => SHAPES.find((s) => s.id === id) ?? null;

/** The shape an address names, with a coat after a dot: `bear`, `bear.black`; null for none. */
export function shapeNamed(word: string): FigureShape | null {
  const [id, fur] = word.trim().split('.');
  return shapeById(id) ? { id, fur } : null;
}

const NONE = { min: 0, max: 0 };
const FIXED = Object.fromEntries(
  (['build', 'shoulders', 'hips', 'arms', 'legs', 'head', 'hands'] satisfies Slider[]).map((s) => [
    s,
    NONE,
  ]),
) as Record<Slider, typeof NONE>;

const bodies = new Map<string, People>();

/** A shape as the page's own code takes a body, where that asks for a people. */
export function shapeBody(s: Shape): People {
  const known = bodies.get(s.id);
  if (known) return known;
  const coats = s.furs.map((f) => f.coat);
  const body: People = {
    id: s.id,
    name: s.beast,
    plural: s.beast,
    frames: [s.frame],
    build: NONE,
    height: { min: s.height, max: s.height, mean: s.height },
    proportions: s.proportions,
    limits: FIXED,
    posture: s.posture,
    surface: { kind: 'fur', moss: 0, furs: s.furs },
    skin: coats,
    hairColors: coats,
    eyeColors: [s.eyes],
    face: {},
    faces: null,
    typical: {
      face: 'even',
      hair: { masculine: 'none', feminine: 'none' },
      hairColor: coats[0],
      facialHair: 'none',
      eyes: s.eyes,
    },
    hair: [],
    facialHair: [],
    extras: s.parts.map((p, i): ExtraPart => ({
      id: p.id,
      name: p.name,
      optional: false,
      dye: p.dye === 'eyes' ? 'eyes' : 'hair',
      replaces: i === 0 ? ['body', 'eyes', 'brows', 'hair', 'facialHair'] : [],
    })),
    held: s.held,
    forbidden: { slots: [], parts: [], others: true },
    capsule: s.capsule,
    gait: s.gait,
  };
  bodies.set(s.id, body);
  return body;
}

/** The people of a look, or the body of the shape it is of (`inShape`); null for an id of neither. */
export function bodyById(id: string): People | null {
  const shape = shapeById(id);
  return shape ? shapeBody(shape) : peopleById(id);
}

/** What someone looks like in a shape: the beast, whoever it was, in one of its coats. */
export function inShape(s: Shape, fur?: string): Appearance {
  const body = shapeBody(s);
  const index = Math.max(
    0,
    s.furs.findIndex((f) => f.id === fur),
  );
  return { ...defaultAppearance(body), name: s.beast, skin: { index, light: 0, warm: 0 } };
}

/** What is still seen of a character's gear: what it holds. */
export function gearInShape(s: Shape, e: Equipment): Equipment {
  const items: Equipment['items'] = {};
  for (const slot of s.shows) if (e.items[slot]) items[slot] = e.items[slot];
  return { ...e, items };
}

/** Whose clips someone in this shape plays with what it holds: a people's id, or its own. */
export function clipsInShape(shape: Shape, weapon: WeaponClass | undefined): string {
  return (weapon && shape.clips[weapon]) ?? shape.id;
}
