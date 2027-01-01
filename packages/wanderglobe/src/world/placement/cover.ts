/**
 * Where the ground cover stands (WP-2.4 to WP-2.109; moved here from the renderer's cover layer in
 * WP-2.119): `coverInCell`'s items of a chunk of a level-9 tile, with each cell's site read from
 * the ground the host gives and the masks that need the world beyond it (water, roads, towns).
 * The cover layer (`src/render/world/ground/groundCoverLayer.ts`) draws these items and the
 * obstacle records (`src/world/obstacles/`) stand on them, so what blocks is what is drawn.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import { TILE_TEXELS } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { fieldAt } from '../canopy';
import { earthElevation, LAPSE_RATE } from '../climate';
import { FIELD_BIOMES } from '../farmland/furlongs';
import { NO_LAKE } from '../gpu/tileSynth';
import { coverClass, coverInCell } from '../groundCover';
import type { CoverClass, CoverItem, CoverKind, CoverSite } from '../groundCover';
import type { CoverGround } from './ground';
import { riverGap } from './rivers';
import type { FallenGiants } from './giants';
import type { RiverStretch } from './rivers';

/** Quads along a tile's edge, as its mesh has them (`TILE_SEGMENTS` of the renderer's quadtree). */
const MESH_QUADS = 64;

/** How far (mesh quads, about 24 m each) a cell looks for a cliff above it. */
const TALUS_REACH = 2;

/** Half the length of the kinds that lie along the ground, at scale 1 (m), and the steepest they lie. */
const LYING: Partial<Record<CoverKind, number>> = { 'cover-log-3': 1.5, 'cover-log-6': 3 };
const LYING_MOST = 0.5;
/** What lies on the slope as it is, leaned both ways, and how far it reaches at scale 1 (m). */
const RESTS: Partial<Record<CoverKind, number>> = {
  'cover-boulder-small': 0.35,
  'cover-boulder': 0.85,
  'cover-boulder-large': 1.5,
  'cover-boulder-lichen': 0.85,
  'cover-slab': 0.9,
};
const RESTS_MOST = 0.8;
/** What an item's frame is turned from, as its shader has it. */
const AXIS = new Vec3d(0.0001, 1, 0.0002);

/** Chunks: the level-9 tiles, cut COVER_SPLIT ways along each axis. */
export const COVER_TILE_LEVEL = 9;
export const COVER_SPLIT = 8;

/** What placement needs beyond the tile's data. */
export interface CoverContext {
  /** Climate at a direction: (sea-level °C, half-range K, moisture, valley floor m). */
  climate: (d: Readonly<Vec3d>, out: Float32Array) => Float32Array;
  /**
   * Directions where nothing may stand (towns, pads, roads), widened by `extra` m; with `cover`,
   * a road keeps that class of cover off by its profile (`profileKeepsOff`, WP-2.30).
   */
  clear?: (d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean;
  /**
   * `clear` for the directions within `reach` m of `center`, with the clearings near it
   * gathered once; used per chunk when given.
   */
  clearNear?: (
    center: Readonly<Vec3d>,
    reach: number,
  ) => (d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean;
  /** Habitability 0..1: fields on settled, farmable, flat land. */
  habitability?: (d: Readonly<Vec3d>) => number;
  /** River stretches near a level-9 tile. */
  rivers?: (tile: TileKey) => readonly RiverStretch[];
  /** The world's canopy seed, for the fields' boundaries (verges). */
  fieldSeed?: number;
  /**
   * Whether the items keep off ground under a river's surface beside its channel (D-357), which
   * the terrain draws as water too; they do by default.
   */
  banks?: boolean;
  /** More bushes and the understory (WP-2.54b, `CoverSite.understory`): 0 (absent) the mix before. */
  understory?: number;
  /**
   * What stands within `reach` m of `center` by plan and not by the rules (WP-2.210: the tufts
   * and stones of an earthen settlement), on whatever ground the masks clear.
   */
  planted?: (center: Readonly<Vec3d>, reach: number) => readonly PlantedCover[];
  /** The fallen giants among the trees, where the trees give way (WP-2.248c); without, only in glades. */
  giants?: FallenGiants;
}

/** One item placed by plan. */
export interface PlantedCover {
  kind: CoverKind;
  /** Unit direction. */
  d: Readonly<Vec3d>;
  scale: number;
  angle: number;
  /** The color (linear) its stone lies under and is of, where it is not the kit's own gray. */
  tone?: readonly [number, number, number];
}

/** A cell inside a field (farmland at least half, away from the field's boundary). */
export const FIELD_CELL_FIELD = 1;
/** A cell of farmland on a field's verge, near its boundary. */
export const FIELD_CELL_VERGE = 2;

/** A chunk of a tile: column `i`, row `j` of COVER_SPLIT². */
export interface CoverPart {
  i: number;
  j: number;
}

/** The cell an item stands in, as the rules read it; reused from cell to cell. */
export interface CoverCell {
  /** Its center's direction, and the drawn mesh's height there (m). */
  d: Readonly<Vec3d>;
  h: number;
  /** The material word the ground draws. */
  material: number;
  /** The climate there: (sea-level °C, half-range K, moisture, valley floor m). */
  climate: Float32Array;
  /** The annual mean temperature (°C) and the habitability (0..1). */
  meanT: number;
  habitability: number;
}

/** Takes an item at unit direction `p` (reused) on ground `h` m high. */
export type CoverPut<K extends string = CoverKind> = (
  it: CoverItem<K>,
  p: Readonly<Vec3d>,
  h: number,
  cell: CoverCell,
) => void;

/** A chunk's middle on the sphere (planet frame, m). */
export function coverOrigin(t: TileKey, part: CoverPart, radius: number): Vec3d {
  const size = TILE_TEXELS * (1 << t.level);
  const span = TILE_TEXELS / COVER_SPLIT;
  return cubeFaceUvToDirection(
    t.face,
    (t.x * TILE_TEXELS + part.i * span + span / 2) / size,
    (t.y * TILE_TEXELS + part.j * span + span / 2) / size,
  ).scale(radius);
}

/** A placed chunk's frame. */
export interface PlacedCover {
  /** Its middle on the sphere (planet frame, m). */
  origin: Vec3d;
  /** Mean height of its ground (m, before exaggeration). */
  lift: number;
  /** FIELD_CELL_* per cell, row by row. */
  fields: Uint8Array;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Rows of cells `coverPlacer` places between yields. */
const PLACER_ROWS = 1;

/**
 * Places the items of chunk `part` of the level-9 tile `at.tile`, deterministically, into `put`,
 * a few rows at a time: yields after every PLACER_ROWS rows of cells, so a caller can spread a
 * chunk over frames; returns the chunk's frame and fields. `seed` is the world's `coverSeed`.
 */
export function* coverPlanter(
  at: CoverGround,
  part: CoverPart,
  seed: number,
  ctx: CoverContext,
  put: CoverPut,
): Generator<void, PlacedCover, void> {
  const { tile: t, radius: R } = at;
  const size = TILE_TEXELS * (1 << t.level);
  const sampleM = ((Math.PI / 2) * R) / size;
  const span = TILE_TEXELS / COVER_SPLIT;
  const step = TILE_TEXELS / MESH_QUADS;
  const x0 = part.i * span;
  const y0 = part.j * span;
  const dirAt = (sx: number, sy: number, out: Vec3d) =>
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      out,
    );
  const origin = coverOrigin(t, part, R);

  // The mesh's vertices over the chunk (the same samples and heights as tileMesh.ts).
  const q0 = Math.floor(x0 / step);
  const r0 = Math.floor(y0 / step);
  const nq = span / step + 1;
  const vh = new Float64Array(nq * nq);
  const vd = new Float64Array(nq * nq * 3);
  const d = new Vec3d();
  for (let b = 0; b < nq; b++) {
    for (let a = 0; a < nq; a++) {
      const sx = (q0 + a) * step;
      const sy = (r0 + b) * step;
      dirAt(sx, sy, d);
      const k = b * nq + a;
      // Displayed height before exaggeration: the sea flat at 0 (cover never stands in water).
      vh[k] = Math.max(0, at.mesh(sx, sy, d));
      vd[k * 3] = d.x;
      vd[k * 3 + 1] = d.y;
      vd[k * 3 + 2] = d.z;
    }
  }
  /** Weights of the three vertices of the drawn triangle under (sx, sy), and their indices. */
  const tri = { k: [0, 0, 0], w: [0, 0, 0] };
  const triangleAt = (sx: number, sy: number) => {
    const fx = sx / step - q0;
    const fy = sy / step - r0;
    const a = Math.min(nq - 2, Math.max(0, Math.floor(fx)));
    const b = Math.min(nq - 2, Math.max(0, Math.floor(fy)));
    const u = fx - a;
    const v = fy - b;
    const k00 = b * nq + a;
    const k10 = k00 + 1;
    const k11 = k00 + nq + 1;
    const k01 = k00 + nq;
    // Split along (i, j)–(i+1, j+1), as buildTileIndex.
    if (u >= v) {
      tri.k = [k00, k10, k11];
      tri.w = [1 - u, u - v, v];
    } else {
      tri.k = [k00, k11, k01];
      tri.w = [1 - v, u, v - u];
    }
    return tri;
  };

  // Cliffs just above: the mesh's quads over the chunk and MARGIN quads round
  // it, each with its steepness and mean height, so a cell below a cliff takes its talus.
  const M = TALUS_REACH;
  const nx = nq + 2 * M;
  const eh = new Float64Array(nx * nx);
  for (let b = 0; b < nx; b++) {
    for (let a = 0; a < nx; a++) {
      const sx = (q0 + a - M) * step;
      const sy = (r0 + b - M) * step;
      eh[b * nx + a] = Math.max(0, at.mesh(sx, sy, dirAt(sx, sy, d)));
    }
  }
  const quadM = step * sampleM;
  const nqx = nx - 1;
  const qSteep = new Float64Array(nqx * nqx);
  const qMean = new Float64Array(nqx * nqx);
  for (let b = 0; b < nqx; b++) {
    for (let a = 0; a < nqx; a++) {
      const h00 = eh[b * nx + a]!;
      const h10 = eh[b * nx + a + 1]!;
      const h01 = eh[(b + 1) * nx + a]!;
      const h11 = eh[(b + 1) * nx + a + 1]!;
      qSteep[b * nqx + a] = exact.hypot(h10 - h00 + h11 - h01, h01 - h00 + h11 - h10) / (2 * quadM);
      qMean[b * nqx + a] = (h00 + h10 + h01 + h11) / 4;
    }
  }
  /** Talus 0..1 at (cx, cy) of height h: steep quads nearby that stand above it. */
  const talusAt = (cx: number, cy: number, h: number): number => {
    const qa = Math.floor(cx / step) - q0 + M;
    const qb = Math.floor(cy / step) - r0 + M;
    let best = 0;
    for (let db = -M; db <= M; db++) {
      for (let da = -M; da <= M; da++) {
        const dist = exact.hypot(da, db);
        if (dist > M + 0.5) continue;
        const a = qa + da;
        const b = qb + db;
        if (a < 0 || b < 0 || a >= nqx || b >= nqx) continue;
        const k = b * nqx + a;
        if (qMean[k]! < h + 2) continue;
        const cliff = smooth(0.7, 1.2, qSteep[k]!) * (1 - dist / (M + 1));
        if (cliff > best) best = cliff;
      }
    }
    return best;
  };

  // The clearings near the chunk, gathered once: a level-6 tile's list holds every road and
  // road segment for about 12 km.
  const half = (span * sampleM) / Math.SQRT2 + 2 * sampleM;
  const clear = ctx.clearNear ? ctx.clearNear(origin.clone().normalize(), half) : ctx.clear;
  const stretches = ctx.rivers?.(t) ?? [];
  /** Distance (m) from unit direction `p` to the nearest river's water, or Infinity. */
  const waterGap = (p: Vec3d): number => riverGap(stretches, p, R);
  const inWater = (p: Vec3d, margin: number): boolean => {
    for (const o of stretches) {
      const ab = o.b.clone().sub(o.a);
      const k = Math.min(1, Math.max(0, p.clone().sub(o.a).dot(ab) / Math.max(ab.dot(ab), 1e-30)));
      if (o.a.clone().addScaled(ab, k).distanceTo(p) * R < o.width / 2 + margin) return true;
    }
    return false;
  };

  // Items placed by plan, by the cell they stand in.
  const planted = new Map<number, PlantedCover[]>();
  for (const it of ctx.planted?.(origin.clone().normalize(), half) ?? []) {
    const uv = directionToCubeFace(it.d);
    const a = Math.floor(uv.u * size - t.x * TILE_TEXELS - x0);
    const b = Math.floor(uv.v * size - t.y * TILE_TEXELS - y0);
    if (uv.face !== t.face || a < 0 || b < 0 || a >= span || b >= span) continue;
    const list = planted.get(b * span + a);
    if (list) list.push(it);
    else planted.set(b * span + a, [it]);
  }

  const fields = new Uint8Array(span * span);
  const climate = new Float32Array(4);
  const cell: CoverCell = { d, h: 0, material: 0, climate, meanT: 0, habitability: 0 };
  const items: CoverItem[] = [];
  const p = new Vec3d();
  const along = new Vec3d();
  const end = new Vec3d();
  /**
   * How a log at `p` lies on the ground under its two ends and its middle, of which `hp` is the
   * height: what it rises per meter and its middle's height, or null where it would slide. It
   * bridges a dip and sinks a little into a hump.
   */
  const lies = (half: number, angle: number, hp: number): { lean: number; h: number } | null => {
    const t0 = p.clone().cross(AXIS).normalize();
    along.copy(t0).scale(exact.cos(angle)).addScaled(p.clone().cross(t0), exact.sin(angle));
    const on = (u: number) =>
      at.facet(
        end
          .copy(p)
          .addScaled(along, (u * half) / R)
          .normalize(),
      );
    const [a, b] = [on(-1), on(1)];
    const lean = (b - a) / (2 * half);
    if (Math.abs(lean) > LYING_MOST) return null;
    const over = hp - (a + b) / 2;
    return { lean, h: (a + b) / 2 + (over > 0 ? 0.6 : 0.3) * over };
  };
  /** How the ground under something `far` m wide to each side leans along its own x and z. */
  const rests = (far: number, angle: number): readonly [number, number] => {
    const t0 = p.clone().cross(AXIS).normalize();
    const t1 = p.clone().cross(t0);
    const slope = (c: number, s: number): number => {
      along.copy(t0).scale(c).addScaled(t1, s);
      const on = (u: number) =>
        at.facet(
          end
            .copy(p)
            .addScaled(along, u / R)
            .normalize(),
        );
      const rise = (on(far) - on(-far)) / (2 * far);
      return Math.max(-RESTS_MOST, Math.min(RESTS_MOST, rise));
    };
    const [c, s] = [exact.cos(angle), exact.sin(angle)];
    return [slope(c, s), slope(s, -c)];
  };
  const cellM = sampleM;
  for (let b = 0; b < span; b++) {
    for (let a = 0; a < span; a++) {
      const sx = x0 + a;
      const sy = y0 + b;
      const cx = sx + 0.5;
      const cy = sy + 0.5;
      dirAt(cx, cy, d);
      // The drawn surface's height here (the triangle's, as the items stand on it).
      const tc = triangleAt(cx, cy);
      const h = tc.w[0]! * vh[tc.k[0]!]! + tc.w[1]! * vh[tc.k[1]!]! + tc.w[2]! * vh[tc.k[2]!]!;
      if (h <= 0) continue;
      const level = at.lake(cx, cy);
      if (level > NO_LAKE / 2 && level > h) continue;
      // Where the ground came from (layer 0, WP-2.101b): the cover goes with a pushed bank.
      const [fx, fy] = at.source(cx, cy);
      // The material as the ground draws it: warped below the finest bake (D-245).
      const mat = at.drawnMaterial(sx, sy, fx, fy);
      const cover = mat & 0xff;
      // The forest's density as the trees and the canopy take it: the nearest sample.
      const own = at.material(fx, fy);
      ctx.climate(d, climate);
      const meanT = climate[0]! - earthElevation(h, climate[3]!, at.reliefScale) * LAPSE_RATE;
      // The drawn triangle's slope: k = [00, 10, 11] below the diagonal, [00, 11, 01] above.
      const tr = triangleAt(cx, cy);
      const [ka, kb, kc] = tr.k as [number, number, number];
      const below = kb === ka + 1;
      const hu = below ? vh[kb]! - vh[ka]! : vh[kb]! - vh[kc]!;
      const hv = below ? vh[kc]! - vh[kb]! : vh[kc]! - vh[ka]!;
      const steep = exact.hypot(hu, hv) / (step * sampleM);
      const hab = ctx.habitability?.(d) ?? 0;
      const farmland =
        smooth(0.25, 0.45, hab) * (FIELD_BIOMES.has(cover) ? 1 : 0) * smooth(0.16, 0.08, steep);
      // Verges: near a field's boundary (hedgerows' fields).
      const verge =
        farmland > 0 && ctx.fieldSeed !== undefined
          ? smooth(5, 1.5, fieldAt(d.x * R, d.y * R, d.z * R, ctx.fieldSeed).edge)
          : 0;
      if (farmland >= 0.5)
        fields[b * span + a] = verge >= 0.5 ? FIELD_CELL_VERGE : FIELD_CELL_FIELD;
      // Banks: a few meters from a river's water or above a lake's shore.
      const gap = stretches.length > 0 ? waterGap(d) : Infinity;
      const riverBank = gap > 0 ? smooth(10, 1.5, gap) : 0;
      const lakeBank = level > NO_LAKE / 2 ? smooth(3, 0.3, h - level) : 0;
      const site: CoverSite = {
        cover,
        moisture: climate[2]!,
        meanT,
        steep,
        forest: (own >>> 24) / 255,
        aridity: ((mat >>> 17) & 15) / 15,
        farmland,
        verge,
        bank: Math.max(riverBank, lakeBank),
        talus: steep < 0.6 ? talusAt(cx, cy, h) : 0,
        understory: ctx.understory ?? 0,
      };
      items.length = 0;
      coverInCell(t.x * TILE_TEXELS + sx, t.y * TILE_TEXELS + sy, t.face, seed, site, items);
      const byPlan = planted.get(b * span + a);
      if (items.length === 0 && !byPlan) continue;
      // Near a clearing or water, test each item; elsewhere the cell is clear.
      const nearClear = clear?.(d, cellM) ?? false;
      const nearWater = stretches.length > 0 && inWater(d, cellM);
      cell.h = h;
      cell.material = mat;
      cell.meanT = meanT;
      cell.habitability = hab;
      for (const it of items) {
        const isx = sx + it.u;
        const isy = sy + it.v;
        dirAt(isx, isy, p);
        if (nearClear && clear!(p, 1, coverClass(it.kind))) continue;
        if (nearWater && inWater(p, 1)) continue;
        // On the finest mesh's facets, which the terrain draws near a low camera (WP-2.14c).
        let hp = at.facet(p);
        // Nor on ground under a river's surface beside its channel (D-357), which the terrain
        // draws as water too.
        if (nearWater && ctx.banks !== false && riverGap(stretches, p, R, hp) < 1) continue;
        // A log lies along its slope, not level on it.
        const half = (LYING[it.kind] ?? 0) * it.scale;
        if (half > 0) {
          const lie = lies(half, it.angle, hp);
          if (!lie) continue;
          it.lean = [lie.lean, 0];
          hp = lie.h;
          // The ground's facet under its middle is the one its roots read.
          at.facet(p);
        }
        // Nor does a rock: level, the far one of a pair would stand in the air.
        const far = (RESTS[it.kind] ?? 0) * it.scale;
        if (far > 0) {
          it.lean = rests(far, it.angle);
          at.facet(p);
        }
        put(it, p, hp, cell);
      }
      for (const it of byPlan ?? []) {
        const item = { ...it, u: 0, v: 0, shade: 1, height: 0 };
        put(item, it.d, at.facet(it.d), cell);
      }
    }
    if (b % PLACER_ROWS === PLACER_ROWS - 1) yield;
  }
  let lift = 0;
  for (const h of vh) lift += h;
  return { origin, lift: lift / vh.length, fields };
}
