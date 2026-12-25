/**
 * The shapes a character may go in (P-056): a *hamn*, the skin of a beast on two legs that takes
 * the place of the person and of all it wears while it lasts, and leaves it its weapons. A shape is
 * no people: nobody is born one, the creator does not offer it and no save holds it. It is a record
 * of its own, from which `shapeBody` makes what the page draws a body from, and it moves on the
 * clips and the skeleton of the masculine body as a people does.
 *
 * **It has no size of its own** (D-1029). A beast stands as tall as whoever takes it, with that
 * one's build: a vätte is a small bear and a troll a huge one. The record's lengths are those of a
 * beast of `made` m, the stature its meshes were modeled at; all of them grow and shrink with the
 * bearer (`inShape`, `capsuleInShape`, `eyesInShape`), and the proportions between them stay the
 * beast's. What it holds stays as large as it was in the bearer's own hands.
 *
 * The bear, the wolf, the boar and the stag are here (D-1028).
 */
import { bodyCapsule, defaultAppearance } from './appearance';
import type { Appearance } from './appearance';
import { peopleById, PEOPLES, SLIDERS } from './peoples';
import type { BodyFrame, BoneScale, ExtraPart, Fur, People, Range, Slider } from './peoples';
import type { Equipment, Slot, WeaponClass } from '../items';

export interface Shape {
  id: string;
  /** The word for it, and the beast's: "björnhamn", "björn". */
  name: string;
  beast: string;
  /** The body frame whose skeleton it is hung on, whoever takes it. */
  frame: BodyFrame;
  /**
   * The stature its meshes are made at (m), measured upright as a people's is; the ears stand a
   * little over it. No one's height: the lengths below are for a beast of this one.
   */
  made: number;
  /** Where the eyes are as it stands at ease (m): for a camera and a line of sight. */
  eyeHeight: number;
  /** As a people has them: its bones against the plain body's, its carriage, its gait. */
  proportions: People['proportions'];
  posture: People['posture'];
  /** How it holds itself besides while it roars. */
  cry?: People['posture'];
  /** How it holds itself besides while it charges (D-1070). */
  rush?: People['posture'];
  /** The capsule round it (m). */
  capsule: People['capsule'];
  /**
   * What it holds stays as large as in the bearer's hands, but no larger than `size` times a grown
   * man's on the beast as it is made, so that a small bear's blade does not go through its belly;
   * and how far out the sockets of its hands and its trunk lie.
   */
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
    made: 2.3,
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
  {
    id: 'wolf',
    name: 'varghamn',
    beast: 'varg',
    frame: 'masculine',
    made: 2.3,
    eyeHeight: 2.04,
    // Lean, with long limbs and a long neck: two thirds of the bear across.
    proportions: {
      pelvis: bone(1.1, 1.85),
      spine: bone(1.32, 1.35),
      neck: bone(1.5, 1.5),
      head: bone(1.45, 1.45),
      clavicle: bone(1.42, 1.4),
      upperArm: bone(1.24, 1.35),
      lowerArm: bone(1.27, 1.35),
      hand: bone(1.5, 1.5),
      thigh: bone(1.04, 1.35),
      calf: bone(1.06, 1.35),
      foot: bone(1.4, 1.4),
    },
    // It leans into its way, its head low before its shoulders, and looks up from there.
    posture: {
      spine: [0.1, 0, 0],
      neck: [0.24, 0, 0],
      head: [-0.32, 0, 0],
      upperArm: [-0.08, 0, 0.08],
    },
    // It howls: its muzzle goes up to the sky with its weapons.
    cry: { neck: [-0.22, 0, 0], head: [-0.45, 0, 0] },
    capsule: { radius: 0.42, height: 2.3 },
    held: { size: 1.05, hand: 1.55, trunk: 1.4 },
    // Its haunches, not its belly, are in the way of a long haft, and the troll's clips go round them.
    clips: { twoHanded: 'troll', staff: 'troll', bow: 'troll' },
    parts: [
      { id: 'wolf.body', name: 'Body', dye: 'fur' },
      { id: 'wolf.head', name: 'Head', dye: 'fur' },
      { id: 'wolf.coat', name: 'Coat', dye: 'fur' },
      { id: 'wolf.ruff', name: 'Ruff', dye: 'fur' },
      { id: 'wolf.eyes', name: 'Eyes', dye: 'eyes' },
    ],
    furs: [
      {
        id: 'gray',
        name: 'Gray',
        coat: '#6f6c69',
        pale: '#b8ad9b',
        bare: '#1c1a1b',
        horn: '#3b3733',
      },
      {
        id: 'black',
        name: 'Black',
        coat: '#2b2a2d',
        pale: '#6d6863',
        bare: '#121113',
        horn: '#2c2a2a',
      },
      {
        id: 'brown',
        name: 'Brown',
        coat: '#654a35',
        pale: '#c2a27c',
        bare: '#1e1917',
        horn: '#3f362d',
      },
      {
        id: 'pale',
        name: 'Pale',
        coat: '#b3a690',
        pale: '#e6dcc8',
        bare: '#231e1d',
        horn: '#544b40',
      },
    ],
    eyes: '#d08a1e',
    shows: HANDS,
  },
  {
    id: 'boar',
    name: 'galthamn',
    beast: 'galt',
    frame: 'masculine',
    made: 2.3,
    eyeHeight: 1.92,
    // All in front: a deep chest and a long, heavy head over narrower haunches.
    proportions: {
      pelvis: bone(1.18, 1.95),
      spine: bone(1.62, 1.8),
      neck: bone(1.25, 2),
      head: bone(1.6, 1.6),
      clavicle: bone(1.6, 1.75),
      upperArm: bone(1.28, 1.75),
      lowerArm: bone(1.24, 1.7),
      hand: bone(1.6, 1.6),
      thigh: bone(0.94, 1.6),
      calf: bone(0.88, 1.5),
      foot: bone(1.15, 1.3),
    },
    // It carries its head low before high shoulders, and looks out from under its brow.
    posture: {
      spine: [0.13, 0, 0],
      neck: [0.3, 0, 0],
      head: [-0.36, 0, 0],
      upperArm: [-0.1, 0, 0.17],
    },
    // It bellows with its tusks to the front, and does not throw its head back as the others do.
    cry: { neck: [0.06, 0, 0], head: [0.14, 0, 0] },
    // Its back level, its brow down and its tusks before it; the weapons trail low behind.
    rush: {
      spine: [0.42, 0, 0],
      neck: [0.22, 0, 0],
      head: [-0.1, 0, 0],
      upperArm: [0.85, 0, 0.3],
    },
    capsule: { radius: 0.48, height: 2.3 },
    held: { size: 1.12, hand: 1.6, trunk: 1.8 },
    // Its chest is in the way of a long haft as the bear's belly is.
    clips: { twoHanded: 'troll', staff: 'troll', bow: 'troll' },
    parts: [
      { id: 'boar.body', name: 'Body', dye: 'fur' },
      { id: 'boar.head', name: 'Head', dye: 'fur' },
      { id: 'boar.coat', name: 'Coat', dye: 'fur' },
      { id: 'boar.ruff', name: 'Ruff', dye: 'fur' },
      { id: 'boar.eyes', name: 'Eyes', dye: 'eyes' },
    ],
    furs: [
      {
        id: 'black',
        name: 'Black-brown',
        coat: '#3f322a',
        pale: '#a8957a',
        bare: '#5b4541',
        horn: '#4b4038',
      },
      {
        id: 'rust',
        name: 'Rust',
        coat: '#6f4229',
        pale: '#c29c70',
        bare: '#6b4a43',
        horn: '#4f3d30',
      },
      {
        id: 'gray',
        name: 'Gray',
        coat: '#66625e',
        pale: '#b5ac9e',
        bare: '#564a4a',
        horn: '#474340',
      },
      {
        id: 'pale',
        name: 'Pale',
        coat: '#b09c7d',
        pale: '#e0d2b6',
        bare: '#8c635b',
        horn: '#6b5d4c',
      },
    ],
    eyes: '#c0561d',
    shows: HANDS,
  },
  {
    id: 'stag',
    name: 'hjorthamn',
    beast: 'hjort',
    frame: 'masculine',
    made: 2.3,
    eyeHeight: 2.02,
    // Tall and slight: a long neck and long shins, two thirds of the bear across.
    proportions: {
      pelvis: bone(1.02, 1.75),
      spine: bone(1.26, 1.3),
      neck: bone(2.3, 1.6),
      head: bone(1.35, 1.35),
      clavicle: bone(1.36, 1.4),
      upperArm: bone(1.22, 1.3),
      lowerArm: bone(1.27, 1.3),
      hand: bone(1.5, 1.5),
      thigh: bone(1.05, 1.35),
      calf: bone(1.16, 1.3),
      foot: bone(1.3, 1.3),
    },
    // Upright, its neck a little forward out of the shoulders and its head level on it.
    posture: {
      spine: [0.05, 0, 0],
      neck: [0.2, 0, 0],
      head: [-0.18, 0, 0],
      upperArm: [-0.06, 0, 0],
    },
    // It bells: its neck goes out to the front and its muzzle up, and the antlers stay off its back.
    cry: { neck: [0.12, 0, 0], head: [-0.2, 0, 0], upperArm: [0, 0, -0.12] },
    capsule: { radius: 0.42, height: 2.3 },
    held: { size: 1.05, hand: 1.55, trunk: 1.4 },
    clips: { twoHanded: 'troll', staff: 'troll', bow: 'troll' },
    parts: [
      { id: 'stag.body', name: 'Body', dye: 'fur' },
      { id: 'stag.head', name: 'Head', dye: 'fur' },
      { id: 'stag.coat', name: 'Coat', dye: 'fur' },
      { id: 'stag.ruff', name: 'Ruff', dye: 'fur' },
      { id: 'stag.eyes', name: 'Eyes', dye: 'eyes' },
    ],
    furs: [
      {
        id: 'red',
        name: 'Red-brown',
        coat: '#80492a',
        pale: '#cfac7e',
        bare: '#1f1a19',
        horn: '#5b4633',
      },
      {
        id: 'brown',
        name: 'Dark brown',
        coat: '#4b3527',
        pale: '#b0946f',
        bare: '#181516',
        horn: '#4d3e30',
      },
      {
        id: 'gray',
        name: 'Gray',
        coat: '#77706a',
        pale: '#c4b9a7',
        bare: '#1f1d1e',
        horn: '#544a40',
      },
      {
        id: 'pale',
        name: 'Pale',
        coat: '#c0a988',
        pale: '#ece0c8',
        bare: '#2b2422',
        horn: '#6d5b46',
      },
    ],
    eyes: '#4a2a14',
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
/** The bearer's sliders are the beast's too, whatever its people allows. */
const ITS_OWN = Object.fromEntries(SLIDERS.map((s) => [s, { min: -1, max: 1 }])) as Record<
  Slider,
  Range
>;
/** From the smallest of the peoples to the largest. */
const STATURES: Range = {
  min: Math.min(...PEOPLES.map((p) => p.height.min)),
  max: Math.max(...PEOPLES.map((p) => p.height.max)),
};
/** A beast goes at its bearer's pace (`playerBody`, a foe's row); this is nobody's. */
const GAIT: People['gait'] = { speed: 1, rate: 1 };

const bodies = new Map<string, People>();

/**
 * A shape as the page's own code takes a body, where that asks for a people. Its mean height is the
 * one it is made at: its plain member is the beast as it was modeled.
 */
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
    height: { ...STATURES, mean: s.made },
    proportions: s.proportions,
    limits: ITS_OWN,
    posture: s.posture,
    ...(s.cry && { cry: s.cry }),
    ...(s.rush && { rush: s.rush }),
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
    gait: GAIT,
  };
  bodies.set(s.id, body);
  return body;
}

/** The people of a look, or the body of the shape it is of (`inShape`); null for an id of neither. */
export function bodyById(id: string): People | null {
  const shape = shapeById(id);
  return shape ? shapeBody(shape) : peopleById(id);
}

/**
 * What someone looks like in a shape: the beast in one of its coats, as tall as whoever takes it
 * and of that one's build. Without a bearer it is the beast as it was modeled.
 */
export function inShape(
  s: Shape,
  fur?: string,
  bearer?: Readonly<Pick<Appearance, 'height' | 'proportions'>>,
): Appearance {
  const index = Math.max(
    0,
    s.furs.findIndex((f) => f.id === fur),
  );
  const plain = defaultAppearance(shapeBody(s));
  const { height, proportions } = bearer ?? plain;
  return { ...plain, name: s.beast, height, proportions, skin: { index, light: 0, warm: 0 } };
}

/** The capsule round a shape that is this tall (m). */
export function capsuleInShape(s: Shape, height: number): { radius: number; height: number } {
  return bodyCapsule({ height }, shapeBody(s));
}

/** Where the eyes of a shape are that is this tall (m over the feet). */
export const eyesInShape = (s: Shape, height: number): number => (s.eyeHeight * height) / s.made;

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
