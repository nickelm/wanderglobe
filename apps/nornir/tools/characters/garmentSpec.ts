/**
 * What a garment of our own is made of (P-051, section 7, source 2): the types of
 * `garments/*.json` and what must hold for them. A garment is a list of pieces. Most are **wraps**:
 * a surface drawn round a limb of the fitted body, over whatever may be worn under it, at a
 * distance the spec gives. A **skin** piece is the body's own surface moved outward, and a **shoe**
 * is built up from its sole.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BODY_REGIONS, DYE_CHANNELS, itemType } from '../../src/game/items';
import type { ArmorWeight, BodyRegion, DyeChannel } from '../../src/game/items';
import type { Look } from './spec';
import { STRIPS } from './specTexture';

/**
 * The limbs a wrap can go round. All but the trunk, the cape and the head are made for both sides.
 * The cape is the trunk with the upper arms, which hang while it is laid on (`garmentHang.ts`).
 */
export const AXES = ['trunk', 'cape', 'head', 'arm', 'thumb', 'leg', 'foot'] as const;
export type Axis = (typeof AXES)[number];

/** How an edge ends: a rolled rim of a plate, a cut plate, a turned hem of cloth, a closed tip. */
export const ENDS = ['none', 'roll', 'plate', 'hem', 'cap'] as const;
export type End = (typeof ENDS)[number];

/** A value at places along the limb, straight between them and held beyond. */
export type Along = readonly (readonly [at: number, value: number])[];

interface Painted {
  look: Look;
  dye: DyeChannel;
}

/** A strip of another stuff along an edge. */
export interface Band extends Painted {
  /** Which edges: the wrap's first and last ring, or the two sides of an open one. */
  on: readonly ('start' | 'end' | 'sides')[];
  width: number;
  /** How far it stands off the piece (m). */
  lift?: number;
}

export type BoneShares = Record<string, number>;

/** What bends a wrap. */
export type Weights =
  /** The nearest skin's own weights. */
  | 'skin'
  /** The same, evened out round each ring, or over each whole plate: metal does not stretch. */
  | 'ring'
  | 'plate'
  /**
   * Bones by name at places along the limb. `_s` stands for the side of a paired limb, `_*` for
   * left and right as the cloth hangs, a share of each.
   */
  | readonly (readonly [at: number, bones: BoneShares])[]
  /**
   * A skirt: the skin's own above `from`, then the pelvis and more and more the thighs, left and
   * right by where the cloth hangs, and the calves below the knee. `leg` and `calf` are the most
   * each gets; `within` is how soon below `from` the thighs have theirs, and `split` how far from
   * the middle a leg has its side to itself (m), or that at the thighs and at the calves. `knee`
   * is where the calves begin to take over and where they have their most, as heights from the
   * knee (m, [0.12, -0.25] if left out): a hem that ends on the calf wants them sooner, or a bent
   * knee leaves the shin behind the cloth.
   */
  | {
      skirt: {
        from: number;
        leg: number;
        calf: number;
        within?: number;
        split?: number | readonly [thigh: number, calf: number];
        knee?: readonly [number, number];
      };
    };

export interface Wrap extends Painted {
  type: 'wrap';
  axis: Axis;
  /**
   * Distance from what is worn under it (m) at places along the limb. A place is counted in the
   * limb's joints (`KNOTS`), so one spec fits both frames.
   */
  profile: Along;
  /**
   * Parts it must clear as well as the body, the packs' or our own; `this` is the garment as far
   * as the pieces before this one have made it.
   */
  over?: readonly string[];
  /** Corners round the near mesh. */
  sides: number;
  /** Rings no further apart than this (m). */
  step?: number;
  /** The angles it spans (degrees), 0 in front (arm, foot and hand: on top), rising outward. */
  around?: readonly [number, number] | readonly (readonly [at: number, from: number, to: number])[];
  /** Whether the hollows of a section are bridged, as cloth and plates do. */
  taut?: boolean;
  /** How far along the limb the shape is evened out (m). */
  smooth?: number;
  /** Below this place it hangs straight down from what bears it: skirts and cloaks. */
  hang?: number;
  /** Swells and ridges: a rise of `rise` (m) about a place and an angle. */
  bumps?: readonly {
    at: number;
    angle: number;
    long: number;
    wide: number;
    rise: number;
  }[];
  folds?: { count: number; depth: Along };
  /** Overlapping plates from the first ring to the last; each stands `rise` over the next. */
  lames?: { count: number; rise: number };
  /** The dark and the light end of the painted strip along the piece. */
  tone?: readonly [number, number];
  ends?: readonly [End, End];
  edge?: End;
  /** Thickness at the edges, and the radius of a rolled one (m). */
  thick?: number;
  roll?: number;
  bands?: readonly Band[];
  weights?: Weights;
  /** The coarsest level that still has it. */
  until?: 0 | 1 | 2;
}

export interface SkinPiece extends Painted {
  type: 'skin';
  regions: readonly BodyRegion[];
  height: number;
  triangles: readonly [number, number, number];
  tone?: readonly [number, number];
}

/** Rivets: small pyramids on a wrap's surface. The near mesh only. */
export interface Studs extends Painted {
  type: 'studs';
  axis: Axis;
  over?: readonly string[];
  smooth?: number;
  /** Place along the limb, angle (degrees), distance from what is under it (m). */
  places: readonly (readonly [number, number, number])[];
  size: number;
  weights?: Weights;
}

/** A shoe for each foot: a sole under it and an upper that rises to the shin (`garmentShoe.ts`). */
export interface Shoe extends Painted {
  type: 'shoe';
  over?: readonly string[];
  /** Distance from what is in it (m). */
  out: number;
  /** Where the upper ends, a place along the leg. */
  top: number;
  /** Corners round the near mesh. */
  sides: number;
  /** The sole's thickness and how far it stands out under the upper (m). */
  sole: Painted & { height: number; out: number };
}

export type GarmentPiece = Wrap | SkinPiece | Studs | Shoe;

export interface GarmentSpec {
  id: string;
  types: readonly string[];
  slot: string;
  weight?: ArmorWeight;
  /** Both sides of its surfaces draw, so that one can look into a sleeve: true if left out. */
  doubleSided?: boolean;
  /** Every vertex hangs on this one bone: helms. */
  bone?: string;
  /**
   * Regions it hides although a little of them could be seen: hair that would come through a cap.
   * What a garment covers whole is measured.
   */
  hides?: readonly BodyRegion[];
  pieces: readonly GarmentPiece[];
}

export interface GarmentLibrary {
  specs: readonly GarmentSpec[];
  /** The file of each garment, in the repository. */
  files: Readonly<Record<string, string>>;
}

export const GARMENTS_FOLDER = join(import.meta.dirname, 'garments');

/** Reads every spec: a garment after those it is worn over, else by file and place in it. */
export function readGarments(folder = GARMENTS_FOLDER): GarmentLibrary {
  const specs: GarmentSpec[] = [];
  const files: Record<string, string> = {};
  for (const name of readdirSync(folder)
    .filter((f) => f.endsWith('.json'))
    .sort())
    for (const s of JSON.parse(readFileSync(join(folder, name), 'utf8')) as GarmentSpec[]) {
      if (files[s.id]) throw new Error(`garments: two named ${s.id}`);
      files[s.id] = `apps/nornir/tools/characters/garments/${name}`;
      specs.push(s);
    }
  return { specs: inOrder(specs), files };
}

function inOrder(specs: readonly GarmentSpec[]): GarmentSpec[] {
  const byId = new Map(specs.map((s) => [s.id, s]));
  const out: GarmentSpec[] = [];
  const open = new Set<string>();
  const put = (s: GarmentSpec): void => {
    if (out.includes(s)) return;
    if (open.has(s.id)) throw new Error(`garments: ${s.id} lies over itself`);
    open.add(s.id);
    for (const p of s.pieces)
      if (p.type !== 'skin') for (const id of p.over ?? []) if (byId.has(id)) put(byId.get(id)!);
    out.push(s);
  };
  specs.forEach(put);
  return out;
}

/** What is wrong with a garment, in words; empty if nothing. */
export function garmentProblems(g: GarmentSpec): string[] {
  const out: string[] = [];
  const say = (what: string) => out.push(`${g.id}: ${what}`);
  const paint = (p: Painted, where: string) => {
    if (!STRIPS.some((s) => s.look === p.look && s.dye === p.dye))
      say(`${where} wants ${p.look} in ${p.dye}, which the nornir sheet has not`);
  };
  for (const id of g.types) {
    const type = itemType(id);
    if (!type) say(`no item type ${id}`);
    else {
      if (!type.parts.some((s) => s.id === g.slot)) say(`a ${id} has no part slot ${g.slot}`);
      for (const c of channelsOfGarment(g)) if (!type.channels[c]) say(`a ${id} has no ${c}`);
      if (g.weight && type.armorWeight !== g.weight) say(`a ${id} is ${type.armorWeight}`);
    }
  }
  for (const r of g.hides ?? []) if (!BODY_REGIONS.includes(r)) say(`no region ${r}`);
  g.pieces.forEach((p, i) => {
    const where = `piece ${i}`;
    paint(p, where);
    if (p.type === 'skin') {
      for (const r of p.regions) if (!BODY_REGIONS.includes(r)) say(`${where}: no region ${r}`);
      return;
    }
    if (p.type === 'shoe') {
      paint(p.sole, `${where}'s sole`);
      return;
    }
    if (!AXES.includes(p.axis)) say(`${where}: no limb ${p.axis}`);
    if (p.type === 'studs') return;
    if (p.profile.length < 2) say(`${where}: a profile needs two places`);
    for (let k = 1; k < p.profile.length; k++)
      if (p.profile[k][0] === p.profile[k - 1][0]) say(`${where}: two places at one`);
    for (const e of [...(p.ends ?? []), p.edge ?? 'none'])
      if (!ENDS.includes(e)) say(`${where}: no end ${e}`);
    for (const b of p.bands ?? []) paint(b, `${where}'s band`);
    const w = p.weights;
    const knee = w && typeof w === 'object' && 'skirt' in w ? w.skirt.knee : undefined;
    if (knee && !(knee[0] > knee[1]))
      say(
        `${where}: the calves have their most (${knee[1]} m) no lower than they begin (${knee[0]} m)`,
      );
  });
  return out;
}

export function channelsOfGarment(g: GarmentSpec): DyeChannel[] {
  const own = new Set<DyeChannel>();
  for (const p of g.pieces) {
    own.add(p.dye);
    if (p.type === 'wrap') for (const b of p.bands ?? []) own.add(b.dye);
    if (p.type === 'shoe') own.add(p.sole.dye);
  }
  return DYE_CHANNELS.filter((c) => own.has(c));
}
