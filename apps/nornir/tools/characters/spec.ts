/**
 * The format of our own rigid parts (P-051, section 7): a part is a list of pieces, each a small
 * solid that names its stuff (`look`) and its dye channel. `specBuild.ts` makes the meshes,
 * `specTexture.ts` paints the stuffs. `specs/README.md` tells how to write one.
 *
 * Frame: meters, the part's grip frame. +y along the haft away from the little finger, +z the way
 * the edge or the face looks, +x across. A part that hangs on another has its origin where it is
 * attached, +y away from the hand.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DYE_CHANNELS } from '../../src/game/items';
import type { DyeChannel } from '../../src/game/items';
import { STRIPS } from './specTexture';

export type Vec3 = [number, number, number];

export const LOOKS = [
  'steel',
  'mail',
  'engraved',
  'wood',
  'leather',
  'wrap',
  'cloth',
  'pages',
  'gem',
  'bone',
] as const;
export type Look = (typeof LOOKS)[number];

/** The sections a loft can have. */
export const PROFILES = ['ridge', 'fuller', 'single', 'round', 'square'] as const;
export type Profile = (typeof PROFILES)[number];

/** One cross-section of a loft: where it is and how large. Sizes are full widths. */
export interface SpecStation {
  y: number;
  /** Width toward the edge (z) and depth across it (x). Both 0 is a point. */
  w: number;
  d: number;
  x?: number;
  z?: number;
  /** Turn about the loft's own axis (deg). */
  twist?: number;
  /** How deep a `fuller` is here: 1 as drawn (default), 0 closed. */
  groove?: number;
}

/**
 * A closed outline: points [a, b], or [a, b, r] for a corner rounded to radius r; a circle; a
 * rectangle with cut corners; or the name of a shape of `shapes.json`.
 */
export type Outline =
  | (readonly [number, number] | readonly [number, number, number])[]
  | { circle: number; sides: number }
  | { rect: readonly [number, number]; corner?: number }
  | string;

interface PieceBase {
  look: Look;
  dye: DyeChannel;
  /** Placing: first `stretch`, then `turn` about x, y and z (deg), then `at`. */
  stretch?: Vec3;
  turn?: Vec3;
  at?: Vec3;
  /** Adds the mirror image across this axis' plane through the part's origin. */
  mirror?: 'x' | 'y' | 'z';
  /** Copies: each turned about +y by `turn` (deg) and moved by `step` from the one before. */
  repeat?: { count: number; turn?: number; step?: Vec3 };
  /** Faces that meet at a wider angle than this keep a hard edge (deg, default 48). */
  crease?: number;
  /** Where on the paint's scale from crevice (0) to worn edge (1) the piece runs. */
  tone?: readonly [number, number];
  /** Left out of the coarse level. */
  detail?: boolean;
}

export type Piece =
  | (PieceBase & {
      type: 'loft';
      profile: Profile;
      /** Of a `round` profile, any number; of a `square` one 12 (default) or a plainer 8. */
      sides?: number;
      stations: SpecStation[];
      /** Curves between the stations in this many steps (default 1, straight). */
      smooth?: number;
      /** Lighter raised rings along it, as a cord wrap has: how many, and how high (m). */
      ribs?: { count: number; height: number };
      /** Sections stay level instead of turning with the curve. */
      level?: boolean;
    })
  | (PieceBase & {
      type: 'lathe';
      /** [radius, y] from one end to the other; a radius of 0 closes the end to a point. */
      points: (readonly [number, number])[];
      sides: number;
    })
  | (PieceBase & {
      type: 'plate';
      outline: Outline;
      /** The plane it lies in: `edge` (a = z, b = y, thick along x) or `face` (a = x, b = y). */
      plane: 'edge' | 'face';
      thick: number;
      bevel?: number;
      /** Thickness by a: [a, thickness] pairs, ascending; over `thick`. */
      thin?: (readonly [number, number])[];
      /** Outline points from–to that are ground to an edge, and how wide the grind is. */
      sharp?: { from: number; to: number; width: number };
      /** How far the middle stands out of the rim (m); a shape's own where it has one. */
      dome?: number;
      /** Lies on the part's own shape: takes that dome, so a painted charge follows the shield. */
      drape?: boolean;
      /** Cuts it into this many boards along b. */
      planks?: number;
      /** Splits outline edges longer than this (m), for a domed plate. */
      cut?: number;
      /** The axis the grain runs along (default b). */
      grain?: 'a' | 'b';
    })
  | (PieceBase & {
      type: 'rings';
      outline: Outline;
      plane: 'edge' | 'face';
      /**
       * The outline drawn again and again: [scale, height] or, with `by: inset`, [meters
       * inward, height], from the back to the front. The first and last close it.
       */
      rings: (readonly [number, number])[];
      by?: 'scale' | 'inset';
      /** The last ring joins the first: a rim round an outline. */
      loop?: boolean;
      dome?: number;
      cut?: number;
    })
  | (PieceBase & { type: 'box'; size: Vec3; bevel?: number })
  | (PieceBase & { type: 'ball'; radius: number; sides: number; rows: number });

export interface PartSpec {
  id: string;
  /** The part slot and the item types it fits (`items/catalog.ts`). */
  slot: string;
  types: string[];
  /** Where the item's other parts are attached, by part slot. */
  joints?: Record<string, Vec3>;
  /** The outline of a shield's face. A rim lists `shapes` and gets one mesh for each. */
  shape?: string;
  shapes?: string[];
  /** Another part's pieces taken over, scaled by `scale`; joints too where none are given. */
  like?: string;
  scale?: Vec3;
  /** Hand-made unevenness: how far a corner may be off (m, default 0.0006). */
  rough?: number;
  pieces?: Piece[];
}

/** A shield's outline, shared by the faces and rims that fit it. */
export interface Shape {
  outline: Exclude<Outline, string>;
  dome: number;
}

export interface SpecLibrary {
  parts: PartSpec[];
  shapes: Record<string, Shape>;
  /** The file each part came from, by id. */
  files: Record<string, string>;
}

const isVec = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));

/** What is wrong with a part, in words; empty if nothing. */
export function specProblems(part: PartSpec, library: SpecLibrary): string[] {
  const out: string[] = [];
  const say = (where: string, what: string) => out.push(`${part.id}${where}: ${what}`);
  if (!part.id || /[@ ]/.test(part.id)) say('', 'needs an id without spaces or @');
  if (!part.slot) say('', 'needs a slot');
  if (!Array.isArray(part.types)) say('', 'needs types');
  if (part.like && !library.parts.some((p) => p.id === part.like && !p.like))
    say('.like', `no part "${part.like}" with pieces of its own`);
  if (!part.like && !part.pieces?.length) say('', 'has no pieces');
  for (const [k, v] of Object.entries(part.joints ?? {}))
    if (!isVec(v, 3)) say(`.joints.${k}`, 'must be [x, y, z]');
  for (const s of [part.shape, ...(part.shapes ?? [])])
    if (s !== undefined && !library.shapes[s]) say('.shape', `no shape "${s}"`);
  part.pieces?.forEach((p, i) => {
    const at = `.pieces[${i}]`;
    if (!LOOKS.includes(p.look))
      say(`${at}.look`, `"${String(p.look)}" is not one of ${LOOKS.join(', ')}`);
    if (!DYE_CHANNELS.includes(p.dye)) say(`${at}.dye`, `"${String(p.dye)}" is not a dye channel`);
    else if (LOOKS.includes(p.look) && !STRIPS.some((q) => q.look === p.look && q.dye === p.dye))
      say(at, `the painted sheet has no ${p.look} in ${p.dye} (specTexture.ts)`);
    for (const k of ['stretch', 'turn', 'at'] as const)
      if (p[k] !== undefined && !isVec(p[k], 3)) say(`${at}.${k}`, 'must be [x, y, z]');
    if (p.repeat && !(p.repeat.count >= 1)) say(`${at}.repeat`, 'needs a count of 1 or more');
    switch (p.type) {
      case 'loft':
        if (!PROFILES.includes(p.profile))
          say(`${at}.profile`, `"${String(p.profile)}" is unknown`);
        if (!(p.stations?.length >= 2)) say(`${at}.stations`, 'needs two or more');
        else if (p.stations.some((s) => ![s.y, s.w, s.d].every(Number.isFinite)))
          say(`${at}.stations`, 'each needs y, w and d');
        break;
      case 'lathe':
        if (!(p.points?.length >= 2)) say(`${at}.points`, 'needs two or more');
        if (!(p.sides >= 3)) say(`${at}.sides`, 'must be 3 or more');
        break;
      case 'plate':
      case 'rings':
        if (typeof p.outline === 'string' && p.outline !== '@shape' && !library.shapes[p.outline])
          say(`${at}.outline`, `no shape "${p.outline}"`);
        if (p.type === 'rings' && !(p.rings?.length >= 2)) say(`${at}.rings`, 'needs two or more');
        if (p.type === 'plate' && !(p.thick > 0)) say(`${at}.thick`, 'must be positive');
        break;
      case 'box':
        if (!isVec(p.size, 3)) say(`${at}.size`, 'must be [x, y, z]');
        break;
      case 'ball':
        if (!(p.radius > 0 && p.sides >= 3 && p.rows >= 2)) say(at, 'needs radius, sides and rows');
        break;
      default:
        say(`${at}.type`, `"${String((p as { type: unknown }).type)}" is unknown`);
    }
  });
  return out;
}

export const SPECS_FOLDER = join(import.meta.dirname, 'specs');

/** Reads every `specs/*.json` and throws with all their mistakes at once. */
export function readSpecs(folder = SPECS_FOLDER): SpecLibrary {
  const library: SpecLibrary = { parts: [], shapes: {}, files: {} };
  for (const name of readdirSync(folder).sort()) {
    if (!name.endsWith('.json')) continue;
    const json: unknown = JSON.parse(readFileSync(join(folder, name), 'utf8'));
    if (name === 'shapes.json') library.shapes = json as Record<string, Shape>;
    else
      for (const part of (json as { parts: PartSpec[] }).parts) {
        if (library.files[part.id]) throw new Error(`Specs: two parts named ${part.id}`);
        library.parts.push(part);
        library.files[part.id] = `apps/nornir/tools/characters/specs/${name}`;
      }
  }
  const wrong = library.parts.flatMap((p) => specProblems(p, library));
  if (wrong.length > 0) throw new Error(`Specs:\n${wrong.join('\n')}`);
  return library;
}
