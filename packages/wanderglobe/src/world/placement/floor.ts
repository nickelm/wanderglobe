/**
 * Where the forest floor's things lie (WP-2.231a): the thin cover and the set pieces of
 * `forestFloor.ts` on the ground the host gives, in the ground cover's chunks. The world view draws
 * these items (a second `GroundCoverLayer`) and the obstacle records stand on the same ones.
 *
 * - **Set pieces** come from a lattice of `PIECE.cells` cells a chunk, jittered and thinned by a
 *   hash until no two stand within `PIECE.apart` m. The place decides what each is
 *   (`pieceWeights`), and the piece is turned and moved a little until its whole length keeps off
 *   trunks (`TrunkSites`), roads, paths, water and towns; one that finds no room is left out.
 * - **The thin cover** (`floorMix`) fills the chunk's cells under the canopy, off the same.
 *
 * What a kind takes of the ground is read from its model's own parts (`modelShapes`), as the
 * obstacle records are, so the room a log is given is the room it blocks.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { TILE_TEXELS } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { CANOPY_THRESHOLD, cellHash, coniferShare, standAt, tropicalShare } from '../canopy';
import { earthElevation, LAPSE_RATE } from '../climate';
import {
  FLOOR_KINDS,
  FLOOR_PIECES,
  floorMix,
  floorPattern,
  floorWet,
  pieceTaste,
  pieceWeights,
} from '../forestFloor';
import type { FloorKind, FloorPattern, FloorPieceKind, PieceSite } from '../forestFloor';
import { NO_LAKE } from '../gpu/tileSynth';
import { modelShapes } from '../obstacles/shapes';
import { COVER_SPLIT, COVER_TILE_LEVEL, coverOrigin } from './cover';
import type { CoverCell, CoverContext, CoverPart, CoverPut, PlacedCover } from './cover';
import type { CoverGround } from './ground';
import type { FallenGiant } from './giants';
import { riverGap } from './rivers';
import { forestCoverOf } from './trees';
import type { TrunkSites } from './trunkSites';

/** The set pieces' lattice and room (m but for `cells`). */
export const PIECE = {
  /** Cells along a chunk's side: about 48 m each. */
  cells: 4,
  /** The least distance between two pieces' middles. */
  apart: 46,
  /** Of the places left, the share left empty: the open stretches. */
  empty: 0.1,
  /** How far a piece may move off its place to find room. */
  shift: 6,
  /** What a trunk takes at the ground, and the lane a body needs between it and a solid. */
  trunk: 1.15,
  lane: 0.65,
  /** The open ground round a fallen giant where the trees give way for it: the gap it tore. */
  gap: 5,
  /** How far solids keep off a road's or a path's clearing, and off water. */
  clear: 0.6,
  water: 2,
  /** The steepest a log lies (m/m). */
  lean: 0.36,
  /** How far a piece's middle keeps off the edge of the data under it. */
  edge: 40,
  /** How far the thin cover's own solids keep off a piece's middle. */
  room: 17,
} as const;

/** Forest density (the map's) over which the floor begins, and where it is full. */
export const FLOOR_FROM = CANOPY_THRESHOLD;
export const FLOOR_FULL = 0.55;

/** What the floor's placement needs besides the cover's: where the trunks may stand. */
export interface FloorContext extends CoverContext {
  trunks: TrunkSites;
  /** Told of each set piece placed. */
  note?: (piece: FloorPiece) => void;
}

/** A set piece where it lies. */
export interface FloorPiece {
  kind: FloorPieceKind;
  /** Unit direction of its middle, and its ground's height (m). */
  at: Vec3d;
  height: number;
  /** Its main thing, and how that is turned (rad) and scaled. */
  main: FloorKind;
  angle: number;
  scale: number;
  items: number;
}

/** A disc of ground a model takes, in its frame at scale 1 (m). */
interface Foot {
  x: number;
  z: number;
  r: number;
}
const feet = new Map<string, readonly Foot[]>();
/** The ground a kind's solid parts take: a lying part as a row of discs; none for what blocks nothing. */
export function feetOf(kind: FloorKind): readonly Foot[] {
  let out = feet.get(kind);
  if (out) return out;
  const list: Foot[] = [];
  if (SOLID.has(kind))
    for (const s of modelShapes(kind)) {
      const r = s.r || s.halfWidth;
      // A twig, a root in the ground and a limb over a body's head take none.
      if (r < 0.12 || s.y1 < 0.15 || s.y0 > 1.9) continue;
      if (s.r > 0) {
        list.push({ x: s.x, z: s.z, r });
        continue;
      }
      const n = Math.max(1, Math.ceil(s.halfLength / 0.7));
      for (let i = 0; i <= n; i++) {
        const u = (2 * i) / n - 1;
        const along = u * s.halfLength;
        list.push({ x: s.x + along * exact.cos(s.yaw), z: s.z + along * exact.sin(s.yaw), r });
      }
    }
  feet.set(kind, (out = list));
  return out;
}

/** The kinds a body meets. */
const SOLID: ReadonlySet<FloorKind> = new Set<FloorKind>([
  'floor-log',
  'floor-boulder',
  'floor-boulder-tall',
  'floor-boulder-low',
  'floor-erratic',
  'floor-stump',
  'floor-giant-fir',
  'floor-giant-broad',
  'floor-nurse',
  'floor-snag',
]);

/** One thing of a piece, in the piece's frame (m). */
interface Want {
  kind: FloorKind;
  x: number;
  z: number;
  scale: number;
  /** Its turn in the piece's frame (rad, +x toward +z). */
  turn: number;
  /** Height over its ground (m, negative sunk), or with `on` over the main thing's line. */
  lift?: number;
  on?: boolean;
  /** Half its length along its own x (m), over which it lies on the ground. */
  long?: number;
}

/** The least solid things a piece is made of; with fewer the place gets none. */
const LEAST: Partial<Record<FloorPieceKind, number>> = { stumps: 5, boulders: 5, snag: 2 };

/** Numbers 0..1 from a hash, one after another. */
export function draws(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const TURN = 2 * Math.PI;
const SEED_PIECE = 0x3f84d5b5;

/** A place of the set pieces' lattice: its face samples, its rank among its neighbors and its hash. */
export interface PieceSpot {
  U: number;
  V: number;
  rank: number;
  hash: number;
}

/** The place in cell (cu, cv) of a cube face's lattice, from its hash alone; `seed` as `floorPlanter`'s. */
export function pieceSpot(face: number, cu: number, cv: number, seed: number): PieceSpot | null {
  const wide = TILE_TEXELS / COVER_SPLIT / PIECE.cells;
  const last = (TILE_TEXELS * (1 << COVER_TILE_LEVEL)) / wide;
  if (cu < 0 || cv < 0 || cu >= last || cv >= last) return null;
  const hash = cellHash(cu, cv, face, (seed ^ SEED_PIECE) | 0);
  const r = draws(hash);
  return {
    U: (cu + 0.08 + 0.84 * r()) * wide,
    V: (cv + 0.08 + 0.84 * r()) * wide,
    rank: r(),
    hash,
  };
}

/** Meters per sample in chunk (i, j) of a cube face: its warp makes it less than nominal off its middle. */
export function pieceMetric(face: CubeFace, i: number, j: number, radius: number): number {
  const size = TILE_TEXELS * (1 << COVER_TILE_LEVEL);
  const span = TILE_TEXELS / COVER_SPLIT;
  const at = (a: number, b: number) =>
    cubeFaceUvToDirection(face, ((i + a) * span) / size, ((j + b) * span) / size);
  return (
    (Math.min(at(1, 0.5).distanceTo(at(0, 0.5)), at(0.5, 1).distanceTo(at(0.5, 0))) * radius) / span
  );
}
const SEED_CELL = 0x1f123bb5;

const ROCKS: readonly FloorKind[] = ['floor-boulder', 'floor-boulder-tall', 'floor-boulder-low'];

/** A piece's things, its main one first; `r` draws, `s` is its place, `size` a giant's where it is given. */
function layout(kind: FloorPieceKind, s: PieceSite, r: () => number, size?: number): Want[] {
  const out: Want[] = [];
  const wet = floorWet(s);
  const between = (a: number, b: number) => a + (b - a) * r();
  const round = (n: number, r0: number, r1: number, put: (x: number, z: number) => void) => {
    for (let i = 0; i < n; i++) {
      const a = r() * TURN;
      const d = Math.sqrt(between((r0 / r1) * (r0 / r1), 1)) * r1;
      put(exact.cos(a) * d, exact.sin(a) * d);
    }
  };
  const add = (k: FloorKind, x: number, z: number, scale: number, more: Partial<Want> = {}) =>
    out.push({ kind: k, x, z, scale, turn: r() * TURN, ...more });
  const fern = (x: number, z: number, big = 1) =>
    add('floor-fern', x, z, big * between(0.9, 1.5) * (0.7 + 0.5 * wet) * (1 + 0.4 * s.tropical));
  const moss = (x: number, z: number) => add('floor-moss', x, z, between(0.7, 1.5));
  const young: FloorKind = r() < s.conifer ? 'floor-sapling-fir' : 'floor-sapling-leaf';
  const caps: FloorKind =
    s.conifer > 0.5 && r() < 0.7 ? 'cover-mushrooms-red' : 'cover-mushrooms-brown';
  const ferns = Math.round(smooth(0.2, 0.7, wet) * 10);
  switch (kind) {
    case 'giant': {
      const own = between(1.15, 1.5) * (1 + 0.2 * s.tropical);
      const S = size ?? own;
      const fir = r() < s.conifer;
      add(fir ? 'floor-giant-fir' : 'floor-giant-broad', 0, 0, S, { turn: 0, long: 8 * S });
      // The pit the roots left: ferns and stones behind the plate.
      const foot = (fir ? -9.3 : -7.3) * S;
      for (let i = 0; i < ferns; i++)
        fern(foot - between(1.4, 4.2) * S, between(-2.6, 2.6) * S, 1.15);
      for (let i = 0; i < 3; i++)
        add(
          'floor-boulder-low',
          foot - between(1.2, 3.8) * S,
          between(-3, 3) * S,
          between(0.3, 0.7),
        );
      // Along the trunk, more on one side, and the crown's litter at the far end.
      const side = r() < 0.5 ? 1 : -1;
      for (let i = 0; i < ferns; i++)
        fern(between(-7, 8) * S, (r() < 0.75 ? side : -side) * between(1.2, 2.6) * S);
      for (let i = 0; i < 4; i++) moss(between(-7, 7) * S, -side * between(1, 1.9) * S);
      for (let i = 0; i < 7; i++)
        add('floor-branch', between(4, 13) * S, between(-4, 4) * S, between(0.9, 1.7));
      for (let i = 0; i < 4; i++)
        add(young, between(-4, 9) * S, between(3, 7) * -side, between(0.7, 1.7));
      break;
    }
    case 'boulders': {
      // The largest came furthest: x is downhill.
      const n = 9 + Math.floor(r() * 7);
      const set: Foot[] = [];
      for (let i = 0; i < n; i++) {
        const big = i === 0 ? 1 : exact.pow(r(), 1.6);
        const scale = 0.55 + big * between(1.3, 1.9);
        const k = ROCKS[Math.floor(r() * 3)]!;
        for (let tries = 0; tries < 6; tries++) {
          const x = i === 0 ? between(1, 4) : between(-11, 9) + 2 * big;
          const z = i === 0 ? 0 : between(-9, 9) * (1 - 0.35 * r());
          // Two either lean on each other or leave a lane.
          const near = set.every((o) => {
            const gap = exact.hypot(o.x - x, o.z - z) - o.r - scale;
            return gap > 1.3 || (gap < -0.15 * scale && gap > -0.6 * scale);
          });
          if (!near) continue;
          set.push({ x, z, r: scale });
          add(k, x, z, scale, { lift: -0.12 * scale });
          for (let f = 0; f < ferns / 5; f++) {
            const a = r() * TURN;
            fern(x + exact.cos(a) * scale * 1.35, z + exact.sin(a) * scale * 1.35, 0.9);
          }
          break;
        }
      }
      round(6, 1, 11, moss);
      break;
    }
    case 'stumps': {
      const n = 6 + Math.floor(r() * 4);
      const R = between(4.2, 6.6);
      const from = r() * TURN;
      for (let i = 0; i < n; i++) {
        const a = from + (TURN * (i + between(-0.16, 0.16))) / n;
        const d = R * between(0.9, 1.12);
        // Low enough to step on.
        add('floor-stump', exact.cos(a) * d, exact.sin(a) * d, between(0.75, 1.1));
      }
      const rings = 12 + Math.floor(r() * 6);
      const inner = R * between(0.35, 0.5);
      for (let i = 0; i < rings; i++) {
        const a = (TURN * (i + between(-0.2, 0.2))) / rings;
        add(caps, exact.cos(a) * inner, exact.sin(a) * inner, between(1.2, 2.1));
      }
      round(Math.round(ferns * 0.8), R + 1.4, R + 4, (x, z) => fern(x, z));
      round(3, 0, inner, moss);
      break;
    }
    case 'nurse': {
      const S = between(1.25, 1.75);
      add('floor-nurse', 0, 0, S, { turn: 0, long: 4.5 * S });
      const n = 5 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        const x = -4.9 + (10 * (i + between(0.15, 0.85))) / n;
        if (x > 0.5 && x < 1.8) continue;
        const top = x < 1 ? 0.9 - 0.012 * (x + 5) : 0.66 - 0.04 * (x - 1.4);
        const z = x < 1 ? 0 : -0.12 - 0.1 * (x - 1.4);
        add(young, x * S, z * S, between(0.7, 1.7), { on: true, lift: (top - 0.06) * S });
      }
      for (let i = 0; i < ferns; i++)
        fern(between(-6, 6) * S, (r() < 0.5 ? 1 : -1) * between(0.9, 2) * S);
      for (let i = 0; i < 6; i++) moss(between(-6, 6) * S, between(-1.7, 1.7) * S);
      for (let i = 0; i < 4; i++)
        add(caps, between(-5, 5) * S, between(0.75, 1.2) * S, between(1, 1.8));
      break;
    }
    case 'hollow': {
      const n = 24 + Math.floor(r() * 10);
      for (let i = 0; i < n; i++) {
        const a = r() * TURN;
        const d = Math.sqrt(r()) * 7.5;
        fern(exact.cos(a) * d, exact.sin(a) * d, 1.75 - 0.1 * d);
      }
      round(7, 5, 10, moss);
      add('floor-log', between(-3, 3), between(6, 8), between(1, 1.5), { long: 2.2 });
      break;
    }
    case 'erratic': {
      const S = between(0.85, 1.55);
      add('floor-erratic', 0, 0, S, { turn: 0, lift: -0.25 * S });
      // What broke off it, and what grows on its back.
      round(5, 4.6 * S, 7.5 * S, (x, z) => add(ROCKS[Math.floor(r() * 3)]!, x, z, between(0.4, 1)));
      for (let i = 0; i < 4; i++)
        add(
          'floor-fern',
          (-0.35 + between(-0.9, 0.9)) * S,
          (-0.1 + between(-0.8, 0.8)) * S,
          between(0.7, 1.1),
          { on: true, lift: 4.02 * S },
        );
      add(young, -0.35 * S, -0.1 * S, between(1, 1.7), { on: true, lift: 4.05 * S });
      round(ferns + 3, 3.4 * S, 5 * S, (x, z) => fern(x, z));
      round(5, 3.2 * S, 5 * S, moss);
      break;
    }
    case 'snag': {
      const S = between(1.1, 1.6);
      add('floor-snag', 0, 0, S, { turn: 0 });
      // Its top fell away from it and broke.
      add('floor-log', 5.6 * S, 0, 1.75 * S, { turn: between(-0.2, 0.2), long: 3.6 * S });
      add('floor-log', 11.5 * S, between(-1, 1), 1.1 * S, {
        turn: between(-0.6, 0.6),
        long: 2.2 * S,
      });
      for (let i = 0; i < 7; i++)
        add('floor-branch', between(3, 14) * S, between(-3.5, 3.5) * S, between(0.8, 1.6));
      round(Math.round(ferns * 0.7), 1.6 * S, 4 * S, (x, z) => fern(x, z));
      round(4, 1.2 * S, 2.6 * S, (x, z) => add(caps, x, z, between(1, 1.8)));
      round(3, 1.4 * S, 3 * S, moss);
      break;
    }
  }
  return out;
}

/** The thin cover's sizes: its least and greatest scale per kind. */
const SIZE: Partial<Record<FloorKind, readonly [number, number]>> = {
  'floor-fern': [0.6, 1.35],
  'floor-moss': [0.6, 1.5],
  'floor-branch': [0.6, 1.4],
  'floor-cones': [0.8, 1.5],
  'floor-log': [0.8, 1.4],
  'floor-boulder-low': [0.25, 0.75],
  'floor-boulder': [0.25, 0.8],
  'floor-bush': [0.7, 1.7],
  'floor-sapling-fir': [0.5, 1.7],
  'floor-sapling-leaf': [0.5, 1.6],
  'cover-mushrooms-brown': [0.8, 1.7],
  'cover-mushrooms-red': [0.8, 1.7],
};

/** How a thing lies: what it rises per meter along its x and its z, and its middle's height (m). */
interface Lie {
  lean: number;
  across: number;
  h: number;
}

/** What lies flat on the ground and leans with it both ways, and how far it reaches at scale 1 (m). */
const FLAT: Partial<Record<FloorKind, number>> = {
  'floor-branch': 1,
  'floor-moss': 0.7,
  'floor-cones': 0.4,
};

/**
 * Places the forest floor of chunk `part` of the level-9 tile `at.tile` into `put`, a little at a
 * time (it yields after each piece and row of cells); returns the chunk's frame, as
 * `coverPlanter`. `seed` is the world's `floorSeed`; the floor needs `ctx.fieldSeed`, the canopy's.
 */
export function* floorPlanter(
  at: CoverGround,
  part: CoverPart,
  seed: number,
  ctx: FloorContext,
  put: CoverPut<FloorKind>,
): Generator<void, PlacedCover, void> {
  const { tile: t, radius: R } = at;
  const size = TILE_TEXELS * (1 << t.level);
  const sampleM = ((Math.PI / 2) * R) / size;
  const span = TILE_TEXELS / COVER_SPLIT;
  const U0 = t.x * TILE_TEXELS + part.i * span;
  const V0 = t.y * TILE_TEXELS + part.j * span;
  const origin = coverOrigin(t, part, R);
  const none: PlacedCover = { origin, lift: 0, fields: new Uint8Array(span * span) };
  const dirAt = (U: number, V: number, out: Vec3d) =>
    cubeFaceUvToDirection(t.face, U / size, V / size, out);
  const forestAt = (U: number, V: number): number => {
    const [fx, fy] = at.source(U - t.x * TILE_TEXELS, V - t.y * TILE_TEXELS);
    return at.forest(fx, fy);
  };

  // Land without a forest costs a look.
  let woods = 0;
  for (let b = -1; b <= 5; b++)
    for (let a = -1; a <= 5; a++)
      woods = Math.max(woods, forestAt(U0 + (a * span) / 4, V0 + (b * span) / 4));
  if (woods < FLOOR_FROM) return none;

  // The trunks' sites round the chunk, a part of the forest at a time.
  const { trunks } = ctx;
  while (trunks.prepare(t.face, U0 + span / 2, V0 + span / 2, span / 2 + 40 / sampleM)) yield;

  // The ground on a grid of 24 m, a grid's step beyond the chunk, for the lie of the land.
  const step = 4;
  const n = span / step + 5;
  const grid = new Float64Array(n * n);
  const d = new Vec3d();
  let lift = 0;
  for (let b = 0; b < n; b++) {
    for (let a = 0; a < n; a++) {
      const U = U0 + (a - 2) * step;
      const V = V0 + (b - 2) * step;
      const h = Math.max(0, at.mesh(U - t.x * TILE_TEXELS, V - t.y * TILE_TEXELS, dirAt(U, V, d)));
      grid[b * n + a] = h;
      lift += h / (n * n);
    }
    yield;
  }
  const gridAt = (U: number, V: number): number => {
    const x = Math.min(n - 1.001, Math.max(0, (U - U0) / step + 2));
    const y = Math.min(n - 1.001, Math.max(0, (V - V0) / step + 2));
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = x - i;
    const v = y - j;
    const k = j * n + i;
    return (
      (grid[k]! * (1 - u) + grid[k + 1]! * u) * (1 - v) +
      (grid[k + n]! * (1 - u) + grid[k + n + 1]! * u) * v
    );
  };

  const half = (span * sampleM) / Math.SQRT2 + 45;
  const middle = origin.clone().normalize();
  yield;
  const clear = ctx.clearNear ? ctx.clearNear(middle, half) : ctx.clear;
  yield;
  const stretches = ctx.rivers?.(t) ?? [];
  yield;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const sample = (p: Readonly<Vec3d>): readonly [number, number] | null => {
    directionToCubeFace(p, uv);
    return uv.face === t.face ? [uv.u * size, uv.v * size] : null;
  };
  /** Meters per sample here: the face's warp makes it less than `sampleM` off its middle. */
  const metric = pieceMetric(t.face, U0 / span, V0 / span, R);
  const coverAt = forestCoverOf(at, ctx.fieldSeed ?? 0);
  const dataSpan = TILE_TEXELS * (1 << (t.level - at.data.key.level));
  /** Whether face sample `x` lies `edge` samples inside the data under the tile. */
  const inData = (x: number, edge: number) => {
    const m = x - Math.floor(x / dataSpan) * dataSpan;
    return m > edge && m < dataSpan - edge;
  };
  const held = new Map<number, boolean>();
  /**
   * Whether a site may hold its tree: the crowns stand where the forest's cover closes, the open
   * lattice's trees where it does not, so a glade is open ground. Past the data's edge, either may.
   */
  const holds = (u: number, v: number, crown: boolean): boolean => {
    const key = Math.round(u * 64) * 2 ** 26 + Math.round(v * 64);
    let h = held.get(key);
    if (h === undefined) {
      h =
        !inData(u, 4) ||
        !inData(v, 4) ||
        coverAt(u - t.x * TILE_TEXELS, v - t.y * TILE_TEXELS) >= CANOPY_THRESHOLD === crown;
      held.set(key, h);
    }
    return h;
  };
  /** Whether the tree of a site is left out for a giant among the trees. */
  const gaveWay = (u: number, v: number): boolean =>
    ctx.giants !== undefined &&
    forestAt(u, v) >= CANOPY_THRESHOLD &&
    ctx.giants.over(dirAt(u, v, wayDir));
  const wayDir = new Vec3d();
  /** The distance (m) from face sample (U, V) to the nearest place a trunk may stand, up to `most`. */
  const trunkGap = (U: number, V: number, most: number): number => {
    let gap = most;
    trunks.forEachNear(t.face, U, V, most / metric, (u, v, crown) => {
      const g = metric * exact.hypot(u - U, v - V);
      if (g < gap && holds(u, v, crown) && !gaveWay(u, v)) gap = g;
    });
    return gap;
  };
  /** Whether ground `r` m round `p` (its height `h`) is dry and clear of ways and towns. */
  const open = (p: Vec3d, h: number, r: number): boolean => {
    if (h <= 0.3) return false;
    const s = sample(p);
    if (!s || tilled(s[0], s[1])) return false;
    const level = at.lake(s[0] - t.x * TILE_TEXELS, s[1] - t.y * TILE_TEXELS);
    if (level > NO_LAKE / 2 && level > h - 0.3) return false;
    if (clear?.(p, r + PIECE.clear, 'tall')) return false;
    return stretches.length === 0 || riverGap(stretches, p, R, h) > r + PIECE.water;
  };

  const e0 = new Vec3d();
  /** Settled country: its glades may be fields (`farmCover`, landShading.ts), which stay as they are. */
  const settled = Math.max(
    ...[0, 0.5, 1].flatMap((b) =>
      [0, 0.5, 1].map((a) => ctx.habitability?.(dirAt(U0 + a * span, V0 + b * span, d)) ?? 0),
    ),
  );
  const tilled = (U: number, V: number): boolean =>
    settled > 0.25 &&
    coverAt(U - t.x * TILE_TEXELS, V - t.y * TILE_TEXELS) < CANOPY_THRESHOLD + 0.03 &&
    (ctx.habitability?.(dirAt(U, V, e0)) ?? 0) > 0.27;

  const climate = new Float32Array(4);
  const cell: CoverCell = {
    d: new Vec3d(),
    h: 0,
    material: 0,
    climate,
    meanT: 0,
    habitability: 0,
  };
  const cSeed = ctx.fieldSeed ?? 0;
  const siteOf = (U: number, V: number, dir: Readonly<Vec3d>, h: number): PieceSite => {
    (cell.d as Vec3d).copy(dir);
    cell.h = h;
    const sx = U - t.x * TILE_TEXELS;
    const sy = V - t.y * TILE_TEXELS;
    const [fx, fy] = at.source(sx, sy);
    cell.material = at.drawnMaterial(Math.floor(sx), Math.floor(sy), fx, fy);
    ctx.climate(dir, climate);
    cell.meanT = climate[0]! - earthElevation(h, climate[3]!, at.reliefScale) * LAPSE_RATE;
    cell.habitability = ctx.habitability?.(dir) ?? 0;
    const tropical = tropicalShare(cell.meanT);
    const stand = standAt(
      dir.x * R,
      dir.y * R,
      dir.z * R,
      coniferShare(cell.meanT),
      tropical,
      cSeed,
    );
    const e = gridAt(U + 4, V);
    const w = gridAt(U - 4, V);
    const s = gridAt(U, V + 4);
    const o = gridAt(U, V - 4);
    const run = 8 * metric;
    return {
      moisture: climate[2]!,
      meanT: cell.meanT,
      conifer: stand.coniferFrac,
      tropical,
      steep: exact.hypot(e - w, s - o) / run,
      hollow: (e + w + s + o) / 4 - gridAt(U, V),
      above: 0,
      bowl: 0,
    };
  };

  // ---- The set pieces ----

  const wide = span / PIECE.cells;
  const cu0 = Math.round(U0 / wide);
  const cv0 = Math.round(V0 / wide);
  const spots = new Map<number, PieceSpot | null>();
  /** Lattice cell (a, b) of the chunk (its neighbors' too): its place, from its hash alone. */
  const spotAt = (a: number, b: number): PieceSpot | null => {
    const key = (b + 8) * 64 + a + 8;
    let s = spots.get(key);
    if (s === undefined) spots.set(key, (s = pieceSpot(t.face, cu0 + a, cv0 + b, seed)));
    return s;
  };
  /** Whether the place of cell (a, b) is kept: no better one within `PIECE.apart` of it. */
  const kept = (a: number, b: number): PieceSpot | null => {
    const s = spotAt(a, b);
    if (!s) return null;
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) {
        const o = x || y ? spotAt(a + x, b + y) : null;
        if (o && o.rank > s.rank && exact.hypot(o.U - s.U, o.V - s.V) * metric < PIECE.apart)
          return null;
      }
    return s;
  };

  const c = new Vec3d();
  const t0 = new Vec3d();
  const t1 = new Vec3d();
  const ax = new Vec3d();
  const az = new Vec3d();
  const p = new Vec3d();
  const q = new Vec3d();
  const AXIS = new Vec3d(0.0001, 1, 0.0002);
  /** The frame at a piece's middle: the instances' own tangents, turned by `angle`. */
  const frameAt = (U: number, V: number) => {
    dirAt(U, V, c);
    t0.copy(c).cross(AXIS).normalize();
    t1.copy(c).cross(t0);
  };
  const turned = (angle: number) => {
    const ca = exact.cos(angle);
    const sa = exact.sin(angle);
    ax.set(0, 0, 0).addScaled(t0, ca).addScaled(t1, sa);
    az.set(0, 0, 0).addScaled(t0, sa).addScaled(t1, -ca);
  };
  const spot = (x: number, z: number, out: Vec3d) =>
    out
      .copy(c)
      .addScaled(ax, x / R)
      .addScaled(az, z / R)
      .normalize();
  /**
   * Whether a thing's solid feet find room at (x, z) of the frame, turned by `turn` in it; a `given`
   * one has no trunks to ask for, only that it lies in the wood where they gave way.
   */
  const fits = (w: Want, given = false): boolean => {
    const main = w.kind === 'floor-giant-fir' || w.kind === 'floor-giant-broad';
    const ct = exact.cos(w.turn);
    const st = exact.sin(w.turn);
    const list = feetOf(w.kind);
    // A giant in a wood whose trees give way finds its gap made, or takes one that is as wide.
    const lane = main && ctx.giants ? PIECE.gap : PIECE.lane;
    // The trunks first: they turn most places down, and cost the least to ask.
    for (const f of list) {
      const x = w.x + (f.x * ct - f.z * st) * w.scale;
      const z = w.z + (f.x * st + f.z * ct) * w.scale;
      const s = sample(spot(x, z, q));
      if (!s) return false;
      if (given) {
        if (forestAt(s[0], s[1]) < CANOPY_THRESHOLD + 0.03) return false;
        continue;
      }
      const need = f.r * w.scale + PIECE.trunk + lane;
      if (trunkGap(s[0], s[1], need + 0.01) < need) return false;
    }
    for (const f of list) {
      const x = w.x + (f.x * ct - f.z * st) * w.scale;
      const z = w.z + (f.x * st + f.z * ct) * w.scale;
      spot(x, z, q);
      if (!open(q, at.facet(q), f.r * w.scale)) return false;
    }
    return true;
  };
  /** How what is flat rests on the ground at (x, z), turned by `turn`: its lean both ways, its height. */
  const rests = (x: number, z: number, turn: number, far: number): Lie => {
    const ct = exact.cos(turn) * far;
    const st = exact.sin(turn) * far;
    const on = (u: number, v: number) =>
      at.facet(spot(x + ct * u - st * v, z + st * u + ct * v, q));
    const [w, e, n, s] = [on(-1, 0), on(1, 0), on(0, -1), on(0, 1)];
    return {
      lean: (e - w) / (2 * far),
      across: (s - n) / (2 * far),
      h: on(0, 0) / 2 + (w + e + n + s) / 8,
    };
  };
  /** How a thing of half length `long` lies at (x, z): its lean along its x, and its middle's height. */
  const lies = (w: Want): Lie | null => {
    const flat = (FLAT[w.kind] ?? 0) * w.scale;
    if (flat > 0) return rests(w.x, w.z, w.turn, flat);
    const h0 = at.facet(spot(w.x, w.z, q));
    if (!w.long) return { lean: 0, across: 0, h: h0 };
    const ct = exact.cos(w.turn);
    const st = exact.sin(w.turn);
    const on = (u: number) => at.facet(spot(w.x + ct * u * w.long!, w.z + st * u * w.long!, q));
    const a = on(-1);
    const b = on(1);
    const lean = (b - a) / (2 * w.long);
    if (Math.abs(lean) > PIECE.lean) return null;
    // It bridges a dip and rides on a hump, sunk into that a little.
    let up = 0;
    let down = 0;
    for (const u of [-0.7, -0.4, 0, 0.4, 0.7]) {
      const over = on(u) - ((a + b) / 2 + lean * u * w.long);
      up = Math.max(up, over);
      down = Math.min(down, over);
    }
    if (up > 1.1 || down < -0.9) return null;
    return { lean, across: 0, h: (a + b) / 2 + 0.55 * up + 0.35 * down };
  };

  const edge = PIECE.edge / sampleM;
  /** What the solid things put so far take of the ground: nothing grows through them. */
  const taken: { p: Vec3d; r: number }[] = [];
  const take = (w: Want) => {
    const ct = exact.cos(w.turn);
    const st = exact.sin(w.turn);
    for (const f of feetOf(w.kind))
      taken.push({
        p: spot(
          w.x + (f.x * ct - f.z * st) * w.scale,
          w.z + (f.x * st + f.z * ct) * w.scale,
          new Vec3d(),
        ),
        r: (0.85 * f.r * w.scale) / R,
      });
  };
  /** The pieces' middles near the chunk, which the thin cover's solids keep off. */
  const middles: PieceSpot[] = [];
  for (let b = -1; b <= PIECE.cells; b++)
    for (let a = -1; a <= PIECE.cells; a++) {
      const s = kept(a, b);
      if (s) middles.push(s);
    }
  yield;

  for (let b = 0; b < PIECE.cells; b++)
    for (let a = 0; a < PIECE.cells; a++) {
      const s = kept(a, b);
      if (!s || !inData(s.U, edge) || !inData(s.V, edge)) continue;
      const r = draws(s.hash ^ 0x5f356495);
      // A giant the trees gave way for lies there before the place's own choice.
      const giant = ctx.giants?.of(t.face, cu0 + a, cv0 + b) ?? null;
      if ((r() < PIECE.empty && !giant) || forestAt(s.U, s.V) < FLOOR_FULL) continue;
      frameAt(s.U, s.V);
      const h = at.facet(c);
      if (h <= 0.5) continue;
      const site = siteOf(s.U, s.V, c, h);
      // The lie of the ground round it, from what is drawn: the bowl it lies in, the slope over it.
      turned(0);
      let ring = 0;
      let gx = 0;
      let gz = 0;
      for (let k = 0; k < 8; k++) {
        const x = exact.cos((k * Math.PI) / 4);
        const z = exact.sin((k * Math.PI) / 4);
        const g = at.facet(spot(16 * x, 16 * z, q));
        ring += g / 8;
        gx += (g * x) / 64;
        gz += (g * z) / 64;
      }
      const grade = exact.hypot(gx, gz);
      site.steep = grade;
      site.bowl = ring - h;
      if (grade > 0.02)
        for (const far of [30, 45, 60]) {
          const g = at.mesh(
            ...toTile(sample(spot((far * gx) / grade, (far * gz) / grade, q)) ?? [s.U, s.V], t),
            q,
          );
          site.above = Math.max(site.above, (g - h) / far);
        }
      const pattern: FloorPattern = floorPattern(c.x * R, c.y * R, c.z * R, seed);
      const weights = pieceWeights(site, pattern);
      const taste = pieceTaste(c.x * R, c.y * R, c.z * R, seed);
      // What the place offers, best luck first; the next where the first finds no room.
      const order = FLOOR_PIECES.map((kind) => ({
        kind,
        w: weights[kind] * taste[kind],
        luck: r(),
      }))
        .filter((o) => o.w > 0.02)
        .sort((m, o) => exact.log(m.luck + 1e-9) / m.w - exact.log(o.luck + 1e-9) / o.w)
        .reverse()
        .slice(0, 3);
      yield;
      let done = false;
      const picks: { kind: FloorPieceKind; given?: FallenGiant }[] = order;
      if (giant) picks.unshift({ kind: 'giant', given: giant });
      for (const { kind, given } of picks) {
        const things = layout(
          kind,
          site,
          draws(s.hash ^ (FLOOR_PIECES.indexOf(kind) * 0x9e3779b1)),
          given?.scale,
        );
        const main = things[0]!;
        const down = exact.atan2(-gz, -gx);
        const from = given?.angle ?? r() * TURN;
        for (let k = 0; k < (given ? 1 : 28) && !done; k++) {
          if (k % 5 === 4) yield;
          // Boulders spread downhill; the rest turn until they fit, moving a little.
          const angle = kind === 'boulders' ? -down : from + (k * TURN) / 9.3;
          const far = k === 0 ? 0 : PIECE.shift * Math.sqrt(k / 28);
          frameAt(s.U, s.V);
          turned(0);
          const mu = sample(spot(far * exact.cos(k * 2.4), far * exact.sin(k * 2.4), q));
          if (!mu) continue;
          frameAt(mu[0], mu[1]);
          turned(angle);
          if (!fits(main, given !== undefined)) continue;
          const lie = lies(main);
          if (!lie) continue;
          // All of it before any of it is put: a ring wants its stumps and a field its boulders.
          const set: (Lie & { w: Want })[] = [{ ...lie, w: main, h: lie.h + (main.lift ?? 0) }];
          let solids = 1;
          let asked = 0;
          for (const w of things.slice(1)) {
            if (++asked % 6 === 0) yield;
            if (w.on) {
              set.push({ w, h: lie.h + lie.lean * w.x + w.lift!, lean: 0, across: 0 });
              continue;
            }
            const solid = feetOf(w.kind).length > 0;
            if (solid) {
              if (!fits(w)) continue;
            } else {
              const s1 = sample(spot(w.x, w.z, p));
              if (!s1 || trunkGap(s1[0], s1[1], 1.2) < 1.1 || !open(p, at.facet(p), 0.4)) continue;
              // The ferns of a piece keep out of its solid things' middles.
              if (set.some((o) => inside(o.w, w))) continue;
            }
            const l = lies(w);
            if (!l) continue;
            if (solid) solids++;
            set.push({ ...l, w, h: l.h + (w.lift ?? 0) });
          }
          if (solids < (LEAST[kind] ?? 1)) continue;
          (cell.d as Vec3d).copy(c);
          for (const { w, h: height, lean, across } of set) {
            // The host reads the water under the point its ground was last asked for.
            at.facet(spot(w.x, w.z, p));
            put(
              {
                kind: w.kind,
                u: 0,
                v: 0,
                scale: w.scale,
                angle: angle - w.turn,
                shade: 0.9 + 0.2 * r(),
                height: 0,
                ...(lean || across ? { lean: [lean, across] as const } : {}),
              },
              p,
              height,
              cell,
            );
            if (!w.on) take(w);
          }
          ctx.note?.({
            kind,
            at: c.clone(),
            height: lie.h,
            main: main.kind,
            angle,
            scale: main.scale,
            items: set.length,
          });
          done = true;
        }
        yield;
        if (done) break;
      }
    }

  // ---- The thin cover ----

  const kinds = FLOOR_KINDS.filter((k) => SIZE[k]);
  let tried = 0;
  for (let b = 0; b < span; b++) {
    for (let a = 0; a < span; a++) {
      const U = U0 + a + 0.5;
      const V = V0 + b + 0.5;
      const f = forestAt(U, V);
      if (f < FLOOR_FROM) continue;
      if (tilled(U, V)) continue;
      const full = smooth(FLOOR_FROM, FLOOR_FULL, f);
      dirAt(U, V, d);
      const h = gridAt(U, V);
      if (h <= 0.5) continue;
      const site = siteOf(U, V, d, h);
      const hold = 1 - smooth(0.6, 0.85, site.steep);
      if (hold <= 0) continue;
      const mix = floorMix(site, floorPattern(d.x * R, d.y * R, d.z * R, seed));
      const r = draws(cellHash(U0 + a, V0 + b, t.face, (seed ^ SEED_CELL) | 0));
      let counted = -1;
      let beside = taken;
      const nearClear = clear?.(d, 7) ?? false;
      const nearWater = stretches.length > 0 && riverGap(stretches, d, R) < 12;
      for (const kind of kinds) {
        const many = (mix[kind] ?? 0) * full * hold;
        for (let k = Math.floor(many + r()); k > 0; k--) {
          if (++tried % 12 === 0) yield;
          const iu = U0 + a + r();
          const iv = V0 + b + r();
          const [lo, hi] = SIZE[kind]!;
          const big = r();
          const scale =
            (lo + (hi - lo) * big * big) * (kind === 'floor-fern' ? 1 + 0.45 * site.tropical : 1);
          const angle = r() * TURN;
          const shade = 0.88 + 0.24 * r();
          dirAt(iu, iv, p);
          let lean = 0;
          let across = 0;
          let hp = at.facet(p);
          const flat = (FLAT[kind] ?? 0) * scale;
          if (feetOf(kind).length > 0) {
            if (middles.some((m) => exact.hypot(m.U - iu, m.V - iv) * metric < PIECE.room))
              continue;
            frameAt(iu, iv);
            turned(angle);
            const w: Want = {
              kind,
              x: 0,
              z: 0,
              scale,
              turn: 0,
              long: kind === 'floor-log' ? 2 * scale : 0,
            };
            if (!fits(w)) continue;
            const l = lies(w);
            if (!l) continue;
            lean = l.lean;
            hp = l.h - (kind === 'floor-log' ? 0 : 0.1 * scale);
            take(w);
            at.facet(p);
          } else {
            if (trunkGap(iu, iv, 1.2) < 1.1) continue;
            if (taken.length !== counted) {
              counted = taken.length;
              beside = taken.filter((o) => o.p.distanceTo(d) < o.r + 7 / R);
            }
            if (beside.some((o) => o.p.distanceTo(p) < o.r)) continue;
            if (nearClear || nearWater ? !open(p, hp, 0.3) : hp <= 0.3) continue;
            if (flat > 0) {
              frameAt(iu, iv);
              turned(angle);
              ({ lean, across, h: hp } = rests(0, 0, 0, flat));
              at.facet(p);
            }
          }
          put(
            {
              kind,
              u: 0,
              v: 0,
              scale,
              angle,
              shade,
              height: 0,
              ...(lean || across ? { lean: [lean, across] } : {}),
            },
            p,
            hp,
            cell,
          );
        }
      }
    }
    yield;
  }
  return { ...none, lift };
}

/** A face sample in a tile's own. */
function toTile(s: readonly [number, number], t: { x: number; y: number }): [number, number] {
  return [s[0] - t.x * TILE_TEXELS, s[1] - t.y * TILE_TEXELS];
}

/** Whether a small thing stands well inside the main one's solid parts. */
function inside(main: Want, w: Want): boolean {
  const ct = exact.cos(main.turn);
  const st = exact.sin(main.turn);
  return feetOf(main.kind).some((f) => {
    const x = main.x + (f.x * ct - f.z * st) * main.scale;
    const z = main.z + (f.x * st + f.z * ct) * main.scale;
    return exact.hypot(w.x - x, w.z - z) < f.r * main.scale * 0.8;
  });
}
