/**
 * The crowns of the grown trees where people planted them (WP-2.294): which shape a tree of a
 * settlement's plan takes, and the places on its crown, or on a bare mass of leaves, where a lantern or
 * a string of lights can hang. Headless and pure, so the plan, the picture (`settlementTrees.ts` in the
 * renderer) and the lamps read one answer without the trees' file: `src/data/treeCrowns.json` holds
 * the leaf masses of every tree of it (`tools/treeKit/crowns.mjs` writes it).
 *
 * - **The frame** is the plan's: x and y along the ground, z up, meters from the tree's foot, for a tree
 *   at angle 0; `turned` turns a place with its tree.
 * - **The shape.** A plan gives a tree a scale, and room for a crown of `PLANTED.crown` times it. The
 *   shape is one that comes near that room, and near the height of the older model, at about the size
 *   it was grown: a street's trees are young ones, a green's are grown.
 * - **The places.** `outside` lie on the crown's skin, where lights show; `under` on the underside of a
 *   mass with nothing of the crown below it for `free` meters, where a lamp can hang in the open.
 */
import * as exact from '../../core/exact';
import { cellHash, hashBits } from '../canopy';
import crowns from '../../data/treeCrowns.json';
import { TREE_HEIGHT, TREE_KINDS } from './trees';
import type { TreeKind } from './trees';
import type { TreeShape } from './treeShapes';

/** A tree's leaves: its top and widest reach (m), and each mass's middle (y up), radius and half height. */
interface Crown {
  height: number;
  spread: number;
  clear: number;
  /** How flat the masses are below, as a share of their half height. */
  under: number;
  masses: number[][];
}

/** A lump of leaves without a tree of its own, in the plan's frame (m). */
export interface LeafMass {
  x: number;
  y: number;
  /** The height of its middle. */
  z: number;
  /** Its reach along the ground, and half its height. */
  radius: number;
  half: number;
  kind: LeafKind;
  seed: number;
}
export type LeafKind = 'leafy' | 'needle' | 'birch';

/** How a planted tree comes by its shape. */
export const PLANTED = {
  /** The reach of a crown in the plan (m), at scale 1 (`LIFE.crown`), and the most of it that is filled. */
  crown: 5,
  fill: 1,
  /** How far over the older model's its top may rise. */
  tall: 1.2,
  /** The factors off its grown size, and off its room, at which a shape is taken e^-½ as often. */
  size: 1.38,
  room: 1.3,
  /** How readily each shape is taken before that: people plant trees in the open and fell old ones. */
  shape: { young: 0.7, grown: 1, broad: 0.6, old: 0.45 },
  /** A shape this much rarer than the likeliest is not taken: fewer shapes, fewer draws. */
  least: 0.3,
} as const;

const SEED_PLANTED = 0x3ac5b7;
const SEED_PLACES = 0x19e6a3;

const CROWNS = crowns as unknown as Readonly<Record<string, Crown>>;

/** The mean over the ways round of how far a crown reaches from its bole (m). */
function meanReach(c: Crown): number {
  let sum = 0;
  for (let k = 0; k < 24; k++) {
    const [u, v] = [exact.cos((k * Math.PI) / 12), exact.sin((k * Math.PI) / 12)];
    sum += Math.max(0, ...c.masses.map((m) => m[0]! * u + m[2]! * v + 0.92 * m[3]!));
  }
  return sum / 24;
}

interface Shape {
  id: string;
  crown: Crown;
  reach: number;
}
const SHAPES = new Map<TreeKind, Shape[]>();
for (const [id, crown] of Object.entries(CROWNS)) {
  const kind = `tree-${id.slice(0, id.lastIndexOf('-'))}` as TreeKind;
  if (!TREE_KINDS.includes(kind)) continue;
  const list = SHAPES.get(kind) ?? [];
  list.push({ id, crown, reach: meanReach(crown) });
  SHAPES.set(kind, list);
}

/** The placement's kind of a plan's `tree:<species>`, or null: a palm or an acacia has no grown form. */
export function grownKind(part: string): TreeKind | null {
  if (!part.startsWith('tree:')) return null;
  const kind = `tree-${part.slice(5)}` as TreeKind;
  return SHAPES.has(kind) ? kind : null;
}

/** The grown tree that stands for one of a plan: its id in the trees' file and its size (1 as grown). */
export interface PlantedTree {
  id: string;
  size: number;
}

/** The shape and size of a planted tree of a kind with grown forms. */
export function plantedTree(kind: TreeKind, seed: number, scale: number): PlantedTree {
  const room = PLANTED.crown * PLANTED.fill * scale;
  const top = TREE_HEIGHT[kind] * PLANTED.tall * scale;
  const off = (x: number, by: number): number => {
    const e = exact.log(x) / exact.log(by);
    return exact.exp(-0.5 * e * e);
  };
  const all = SHAPES.get(kind)!.map(({ id, crown, reach }) => {
    const size = Math.min(room / reach, top / crown.height);
    const shape = id.slice(id.lastIndexOf('-') + 1) as TreeShape;
    const fits = off(size, PLANTED.size) * off((size * reach) / room, PLANTED.room);
    return { id, size, w: PLANTED.shape[shape] * fits };
  });
  const most = Math.max(...all.map((s) => s.w));
  const some = all.filter((s) => s.w >= PLANTED.least * most);
  let left = hashBits(cellHash(seed, 0, 0, SEED_PLANTED), 0) * some.reduce((s, q) => s + q.w, 0);
  for (const { id, size, w } of some) {
    left -= w;
    if (left <= 0) return { id, size };
  }
  const last = some[some.length - 1]!;
  return { id: last.id, size: last.size };
}

/** A place on a crown: where, and the way out of the leaves (unit). */
export interface CrownPlace {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}
/** A place under a crown, and how far below it the next leaves are or, on a tree, the ground (m). */
export interface HangingPlace extends CrownPlace {
  free: number;
}
export interface CrownPlaces {
  /** In no order: any run of it is spread over the whole crown. */
  outside: CrownPlace[];
  under: HangingPlace[];
}

/** How the places are laid on a crown. */
export const PLACES = {
  /** Places to a square meter of a mass's radius squared. */
  each: 5,
  /** How far out of a mass's middle the leaves' skin lies, as a share of its radius: outside, below. */
  skin: 1.02,
  below: 0.86,
  /** The air before a place outside (m). */
  before: 0.4,
  /** The air a hanging lamp has round it (m). */
  room: 0.45,
} as const;

/** An ellipsoid of leaves, z up. */
interface Lump {
  x: number;
  y: number;
  z: number;
  radius: number;
  up: number;
  down: number;
}

/** A point's place in a lump grown by `more` meters: under 1 inside it. */
function within(m: Lump, x: number, y: number, z: number, more = 0): number {
  const [u, v, w] = [
    (x - m.x) / (m.radius + more),
    (y - m.y) / (m.radius + more),
    (z - m.z) / ((z > m.z ? m.up : m.down) + more),
  ];
  return u * u + v * v + w * w;
}

/** The height of the top of the highest lump under a point, from which the air is free; `ground` if none. */
function topUnder(lumps: readonly Lump[], x: number, y: number, z: number, ground: number): number {
  let top = ground;
  for (const m of lumps) {
    const r = m.radius + PLACES.room;
    const [u, v] = [(x - m.x) / r, (y - m.y) / r];
    const q = u * u + v * v;
    if (q >= 1) continue;
    const at = m.z + (m.up + PLACES.room) * Math.sqrt(1 - q);
    if (m.z < z && at > top) top = Math.min(at, z);
  }
  return top;
}

function placesOn(lumps: readonly Lump[], ground: number, seed: number): CrownPlaces {
  const outside: { key: number; at: CrownPlace }[] = [];
  const under: { key: number; at: HangingPlace }[] = [];
  const golden = Math.PI * (1 + Math.sqrt(5));
  lumps.forEach((m, k) => {
    const turn = hashBits(cellHash(k, 0, seed, SEED_PLACES), 0) * 2 * Math.PI;
    const n = Math.max(12, Math.round(PLACES.each * m.radius * m.radius));
    for (let i = 0; i < n; i++) {
      const w = 1 - (2 * (i + 0.5)) / n;
      const s = Math.sqrt(Math.max(0, 1 - w * w));
      const [u, v] = [s * exact.cos(golden * i + turn), s * exact.sin(golden * i + turn)];
      const tall = w < 0 ? m.down : m.up;
      const at = (deep: number) =>
        [m.x + m.radius * u * deep, m.y + m.radius * v * deep, m.z + tall * w * deep] as const;
      const key = cellHash(k, i, seed, SEED_PLACES);
      const [nu, nv, nw] = [u / m.radius, v / m.radius, w / tall];
      const l = Math.sqrt(nu * nu + nv * nv + nw * nw);
      const way = { nx: nu / l, ny: nv / l, nz: nw / l };
      const out = at(PLACES.skin);
      // Not where another mass has its leaves, nor the air before it.
      const before = [0, 1, 2].map(
        (c) => out[c]! + PLACES.before * [way.nx, way.ny, way.nz][c]!,
      ) as [number, number, number];
      if (lumps.every((o) => o === m || Math.min(within(o, ...out), within(o, ...before)) > 1))
        outside.push({ key, at: { x: out[0], y: out[1], z: out[2], ...way } });
      if (w > -0.6) continue;
      const low = at(PLACES.below);
      if (lumps.some((o) => o !== m && within(o, ...low) < 0.85)) continue;
      const free = low[2] - topUnder(lumps, low[0], low[1], low[2] - 1e-3, ground);
      if (free > PLACES.room)
        under.push({ key, at: { x: low[0], y: low[1], z: low[2], ...way, free } });
    }
  });
  const order = <T>(list: { key: number; at: T }[]): T[] =>
    list.sort((a, b) => (a.key >>> 0) - (b.key >>> 0)).map((q) => q.at);
  return { outside: order(outside), under: order(under) };
}

/** The leaf masses of a grown tree, at the size it was grown; z up. */
function lumpsOf(c: Crown): Lump[] {
  return c.masses.map(([x, y, z, radius, half]) => ({
    x: x!,
    y: z!,
    z: y!,
    radius: radius!,
    up: half!,
    down: half! * c.under,
  }));
}

const GROWN = new Map<string, CrownPlaces>();

/** The places on a grown tree of the trees' file, at the size it was grown. */
export function placesOnTree(id: string): CrownPlaces {
  let p = GROWN.get(id);
  if (!p) GROWN.set(id, (p = placesOn(lumpsOf(CROWNS[id]!), 0, 1)));
  return p;
}

const scaled = <T extends CrownPlace>(p: T, k: number): T => ({
  ...p,
  x: p.x * k,
  y: p.y * k,
  z: p.z * k,
  ...('free' in p ? { free: (p as unknown as HangingPlace).free * k } : {}),
});

/**
 * The places on the crown of a planted tree of a species with a grown form, from its foot and for angle
 * 0. `species` is a plan's: `oak`, `birch`.
 */
export function crownPlaces(species: string, seed: number, scale: number): CrownPlaces {
  const kind = grownKind(`tree:${species}`);
  if (!kind) return { outside: [], under: [] };
  const { id, size } = plantedTree(kind, seed, scale);
  const p = placesOnTree(id);
  return {
    outside: p.outside.map((q) => scaled(q, size)),
    under: p.under.map((q) => scaled(q, size)),
  };
}

/** How flat a loose mass is below, as a share of its half height. */
export const MASS_UNDER: Readonly<Record<LeafKind, number>> = { leafy: 0.8, needle: 0.6, birch: 1 };

/** A list of masses as lumps. */
const loose = (masses: readonly LeafMass[]): Lump[] =>
  masses.map((m) => ({
    x: m.x,
    y: m.y,
    z: m.z,
    radius: m.radius,
    up: m.half,
    down: m.half * MASS_UNDER[m.kind],
  }));

/**
 * The places on masses of leaves that make one crown, in the plan's frame. Under them `free` counts to
 * the height `ground`.
 */
export const massPlaces = (masses: readonly LeafMass[], ground: number): CrownPlaces =>
  placesOn(loose(masses), ground, masses[0]?.seed ?? 0);

/** A place turned with its tree by `angle` (rad), over the tree's foot at (x, y, z). */
export function turned<T extends CrownPlace>(
  p: T,
  foot: Readonly<{ x: number; y: number; z: number; angle: number }>,
): T {
  const [c, s] = [exact.cos(foot.angle), exact.sin(foot.angle)];
  return {
    ...p,
    x: foot.x + c * p.x - s * p.y,
    y: foot.y + s * p.x + c * p.y,
    z: foot.z + p.z,
    nx: c * p.nx - s * p.ny,
    ny: s * p.nx + c * p.ny,
  };
}
