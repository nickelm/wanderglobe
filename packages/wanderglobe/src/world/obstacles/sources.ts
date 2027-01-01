/**
 * Where the obstacle records come from (WP-2.119), each an `ObstacleSource` over a host's own
 * holding: the trees and the cover a renderer has placed, or the same rules run here for a host
 * without one (`plantedTrees`, `plantedCover`); the structures along the roads; the towns' plans.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { WorldSeed } from '../../core/rng';
import { canopySeed } from '../canopy';
import type { FloorKind } from '../forestFloor';
import type { CoverKind } from '../groundCover';
import { coverPlanter, COVER_SPLIT, COVER_TILE_LEVEL } from '../placement/cover';
import type { CoverContext, CoverPart, CoverPut } from '../placement/cover';
import { floorPlanter } from '../placement/floor';
import type { FloorContext } from '../placement/floor';
import type { CoverGround, PlacementGround } from '../placement/ground';
import { plantTrees, TREE_SPLIT, TREE_TILE_LEVEL } from '../placement/trees';
import type { TreeContext, TreeKind, TreeSpacing } from '../placement/trees';
import { treeFoot, treeShaper } from '../placement/treeShapes';
import type { GrownShapes } from '../placement/treeShapes';
import { SettlementFrame } from '../settlements/frame';
import type { PackedPlan } from '../settlements/pack';
import { BLOCK_LEVEL, inBlock } from './field';
import type { ObstacleSource } from './field';
import type { Solid } from './solid';
import { COVER_OBSTACLES, coverSolid, townSolids, treeSolids } from './solids';
import type { PutSolid } from './solids';

/** The level-`level` tile over a block, and the column and row of the block's part of it, `split` a side. */
function partOf(b: TileKey, level: number, split: number): { tile: TileKey; i: number; j: number } {
  const up = BLOCK_LEVEL - level;
  const x = b.x >> up;
  const y = b.y >> up;
  const cells = 1 << up;
  return {
    tile: { face: b.face, level, x, y },
    i: Math.floor(((b.x - (x << up)) * split) / cells),
    j: Math.floor(((b.y - (y << up)) * split) / cells),
  };
}

/**
 * Whether a tree of the block's part is the block's: the jitter carries some a few meters past the
 * part's edge, and those are of the block they were carried out of, so each is kept once and no
 * other part need be placed first.
 */
function inPart(b: TileKey, p: ReturnType<typeof partOf>): (d: Readonly<Vec3d>) => boolean {
  const cells = (1 << (BLOCK_LEVEL - TREE_TILE_LEVEL)) / TREE_SPLIT;
  const n = 1 << BLOCK_LEVEL;
  const x0 = (p.tile.x * TREE_SPLIT + p.i) * cells;
  const y0 = (p.tile.y * TREE_SPLIT + p.j) * cells;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const cell = (v: number, from: number) =>
    Math.min(from + cells - 1, Math.max(from, Math.floor(v * n)));
  return (d) => {
    directionToCubeFace(d, uv);
    return uv.face === b.face && cell(uv.u, x0) === b.x && cell(uv.v, y0) === b.y;
  };
}

/** A block's middle and how far its corners lie from it (m). */
function blockExtent(b: TileKey, R: number): { center: Vec3d; reach: number } {
  const n = 1 << b.level;
  const center = cubeFaceUvToDirection(b.face, (b.x + 0.5) / n, (b.y + 0.5) / n);
  let reach = 0;
  for (const i of [0, 1])
    for (const j of [0, 1])
      reach = Math.max(
        reach,
        cubeFaceUvToDirection(b.face, (b.x + i) / n, (b.y + j) / n).distanceTo(center) * R,
      );
  return { center, reach };
}

/** A part's placed trees: its instance lists by `kind/variant` about `origin`. */
export interface PlacedTrees {
  origin: Readonly<Vec3d>;
  lists: Iterable<readonly [string, Float32Array]>;
  /** The grown trees' shapes (WP-2.248c) and which each instance has; the older models' without. */
  grown?: GrownShapes;
  shapes?: ReadonlyMap<string, Uint8Array>;
}

/** The trees placed for part (i, j) of a level-9 tile, `part` null while they are not. */
export function treeSource(
  part: (tile: TileKey, i: number, j: number) => PlacedTrees | null,
): ObstacleSource {
  const of = (b: TileKey) => {
    const p = partOf(b, TREE_TILE_LEVEL, TREE_SPLIT);
    return part(p.tile, p.i, p.j);
  };
  return {
    version: of,
    build(b, put) {
      const placed = of(b);
      if (!placed) return false;
      const keep = inPart(b, partOf(b, TREE_TILE_LEVEL, TREE_SPLIT));
      for (const [key, data] of placed.lists) {
        const grown = placed.grown?.[key.slice(0, key.indexOf('/')) as TreeKind];
        treeSolids(key, data, placed.origin, keep, put, grown, placed.shapes?.get(key));
      }
      return true;
    },
  };
}

/**
 * `treeSource` with the placement run here, a part at a time; `ground` null while its data is not in.
 * With `grown`, the trees have the grown trees' shapes and trunks.
 */
export function plantedTrees(
  ground: (tile: TileKey) => PlacementGround | null,
  seed: WorldSeed,
  ctx: TreeContext,
  spacing?: TreeSpacing,
  grown?: GrownShapes,
): ObstacleSource {
  const placed = new Map<string, PlacedTrees>();
  const shaped = grown
    ? { ...ctx, shape: treeShaper(grown, canopySeed(seed)), foot: treeFoot(grown) }
    : ctx;
  return treeSource((tile, i, j) => {
    const id = `${tileKeyString(tile)}/${i}${j}`;
    let p = placed.get(id);
    if (!p) {
      const at = ground(tile);
      if (!at) return null;
      placed.set(id, (p = { ...plantTrees(at, seed, shaped, { i, j }, spacing), grown }));
    }
    return p;
  });
}

/** A chunk's placed cover: per kind, `stride` floats an item, laid out as the cover layer draws them. */
export interface PlacedItems {
  origin: Readonly<Vec3d>;
  /** The items of a kind: base (3, about `origin`), its rise to the ground (3), up (3), scale, angle, …. */
  lists: { get(kind: CoverKind | FloorKind): Float32Array | undefined };
}

/** The cover placed for a block, null while it is not. */
export function coverSource(
  chunk: (tile: TileKey, i: number, j: number) => PlacedItems | null,
  stride: number,
): ObstacleSource {
  const of = (b: TileKey) => {
    const p = partOf(b, COVER_TILE_LEVEL, COVER_SPLIT);
    return chunk(p.tile, p.i, p.j);
  };
  return {
    version: of,
    build(b, put) {
      const placed = of(b);
      if (!placed) return false;
      const { origin } = placed;
      const foot = new Vec3d();
      const up = new Vec3d();
      for (const kind of COVER_OBSTACLES) {
        const d = placed.lists.get(kind);
        if (!d) continue;
        for (let o = 0; o + stride <= d.length; o += stride) {
          foot.set(origin.x + d[o]!, origin.y + d[o + 1]!, origin.z + d[o + 2]!);
          up.set(d[o + 6]!, d[o + 7]!, d[o + 8]!);
          const h = d[o + 3]! * up.x + d[o + 4]! * up.y + d[o + 5]! * up.z;
          coverSolid(kind, foot, up, h, d[o + 9]!, d[o + 10]!, put, [d[o + 17]!, d[o + 18]!]);
        }
      }
      return true;
    },
  };
}

/** A planter of the cover's chunks: `coverPlanter`, or a forest's `floorPlanter`. */
type Plant<K extends CoverKind | FloorKind> = (
  at: CoverGround,
  part: CoverPart,
  put: CoverPut<K>,
) => Generator<void, unknown, void>;

function planted<K extends CoverKind | FloorKind>(
  ground: (tile: TileKey) => CoverGround | null,
  plant: Plant<K>,
): ObstacleSource {
  const done = {};
  return {
    version: (b) => (ground(partOf(b, COVER_TILE_LEVEL, COVER_SPLIT).tile) ? done : null),
    build(b, put) {
      const { tile, i, j } = partOf(b, COVER_TILE_LEVEL, COVER_SPLIT);
      const at = ground(tile);
      if (!at) return false;
      const foot = new Vec3d();
      const it = plant(at, { i, j }, (item, p, h) => {
        foot.copy(p).scale(at.radius);
        coverSolid(item.kind, foot, p, h, item.scale, item.angle, put, item.lean);
      });
      while (!it.next().done);
      return true;
    },
  };
}

/** `coverSource` with the placement run here; `ground` null while its data is not in. */
export function plantedCover(
  ground: (tile: TileKey) => CoverGround | null,
  seed: number,
  ctx: CoverContext,
): ObstacleSource {
  return planted(ground, (at, part, put) => coverPlanter(at, part, seed, ctx, put));
}

/** The same for the forest's floor (WP-2.231a): `seed` its `floorSeed`. */
export function plantedFloor(
  ground: (tile: TileKey) => CoverGround | null,
  seed: number,
  ctx: FloorContext,
): ObstacleSource {
  return planted(ground, (at, part, put) => floorPlanter(at, part, seed, ctx, put));
}

/** One structure: where it stands, how far it reaches (m), and its solids; false while its ground is not known. */
export interface StructureItem {
  center: Readonly<Vec3d>;
  reach: number;
  solids(put: PutSolid): boolean;
}

/**
 * The structures along the roads and paths — bridges, footbridges, fords, retaining walls, the
 * tunnel mouths' kerbs — each made once when a body first comes near it.
 */
export function structureSource(items: readonly StructureItem[], radius: number): ObstacleSource {
  const built = new Map<StructureItem, Solid[]>();
  const near = new Map<string, StructureItem[]>();
  const of = (b: TileKey): StructureItem[] => {
    const id = tileKeyString(b);
    let list = near.get(id);
    if (!list) {
      const { center, reach } = blockExtent(b, radius);
      list = items.filter((s) => s.center.distanceTo(center) * radius <= s.reach + reach);
      near.set(id, list);
    }
    return list;
  };
  const done = {};
  return {
    version: () => done,
    build(b, put) {
      const list = of(b);
      if (list.length === 0) return true;
      const keep = inBlock(b);
      for (const item of list) {
        let solids = built.get(item);
        if (!solids) {
          const made: Solid[] = [];
          if (!item.solids((s) => made.push(s))) return false;
          built.set(item, (solids = made));
        }
        for (const s of solids) if (keep(s.at)) put(s);
      }
      return true;
    },
  };
}

/** Points of the ground read for a town's records in a frame. */
const TOWN_READS = 100;
/** Unfinished blocks whose readings are kept. */
const HALF_BLOCKS = 16;

/** A town, village or hamlet near a block: its middle, its reach (m), and its plan, null while it is not laid out. */
export interface TownPlace {
  center: Readonly<Vec3d>;
  reach: number;
  plan: PackedPlan | null;
}

const ids = new WeakMap<object, number>();
let given = 0;
/** A number for a plan as it is: one changed since (`CityLayer.setFaith`) is another object. */
function idOf(plan: object): number {
  let id = ids.get(plan);
  if (id === undefined) ids.set(plan, (id = given++));
  return id;
}

/**
 * The settlements' buildings, walls and landmarks. `near` gives those within `reach` m of a
 * direction; `ground` the drawn ground (m), null where it is not known, asked at every build: a
 * function other than the last says the ground has changed. The ground under a block of houses takes
 * some milliseconds to read, so a build reads `TOWN_READS` new points at most and goes on in the
 * next frame.
 */
export function townSource(
  near: (d: Readonly<Vec3d>, reach: number) => readonly TownPlace[],
  ground: () => (d: Readonly<Vec3d>) => number | null,
  radius: number,
): ObstacleSource {
  const none = {};
  // What has been read of the ground under the blocks not finished yet, by block.
  const reads = new Map<string, Map<string, number>>();
  let height: ((d: Readonly<Vec3d>) => number | null) | null = null;
  const of = (b: TileKey) => {
    const { center, reach } = blockExtent(b, radius);
    return { center, reach, towns: near(center, reach) };
  };
  return {
    version(b) {
      const { towns } = of(b);
      if (towns.length === 0) return none;
      if (towns.some((t) => t.plan === null)) return null;
      return towns.length === 1 ? towns[0]!.plan : towns.map((t) => idOf(t.plan!)).join();
    },
    build(b, put) {
      const { center, reach, towns } = of(b);
      if (towns.length === 0) return true;
      const keep = inBlock(b);
      const id = tileKeyString(b);
      const now = ground();
      if (now !== height) reads.clear();
      height = now;
      let read = reads.get(id);
      if (!read) {
        // Blocks a body left behind before they were done.
        if (reads.size >= HALF_BLOCKS) reads.delete(reads.keys().next().value!);
        reads.set(id, (read = new Map()));
      }
      let left = TOWN_READS;
      const d = new Vec3d();
      const out: [number, number, number] = [0, 0, 0];
      for (const { plan } of towns) {
        if (!plan) return false;
        const f = new SettlementFrame(plan.center, radius);
        const [x, y] = f.toPlane(center.x, center.y, center.z);
        const at = (px: number, py: number) => {
          const key = `${plan.key}:${px},${py}`;
          const known = read!.get(key);
          if (known !== undefined) return known;
          if (left === 0) return null;
          left--;
          f.toSphere(px, py, out);
          const h = now(d.set(out[0], out[1], out[2]));
          if (h !== null) read!.set(key, h);
          return h;
        };
        if (!townSolids(plan, radius, { x, y, reach }, at, (s) => keep(s.at) && put(s), keep)) {
          return left === 0 ? 'more' : false;
        }
      }
      reads.delete(id);
      return true;
    },
  };
}
