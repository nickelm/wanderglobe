/**
 * Building a walkability field (WP-2.123): the region cut into patches of 5 km, each filled by a
 * job from the data tiles under it. The main thread synthesizes the tiles on the GPU, one batch at
 * a time, and keeps a tile only until the last patch that needs it is sent, so the build holds two
 * rows of tiles at most, however large the region.
 */
import { directionToCubeFace } from '../../core/coords';
import { neighborTile, tileForDirection, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { TileData } from '../gpu/tileSynth';
import type { Alignments } from '../networks/alignments';
import { PROFILE_GROUND_LEVEL } from '../networks/fineGround';
import { SettlementFrame } from '../settlements/frame';
import { WALK_FIELD } from './field';
import type { WalkFieldData, WalkLimits } from './field';
import { emptyField, putPatch } from './fill';
import type { WalkPatch } from './fill';
import { plainGround } from './ground';
import type { WalkGroundSource, WalkWorldData } from './ground';
import type { WalkRunner } from './jobs';
import { walkLinks } from './links';

export const WALK_BUILD = {
  /** Cells per patch edge: 5.1 km. */
  patch: 320,
  /** Data tiles per call of the synthesizer. */
  batch: 8,
  /** The ground a patch reads past its cells, and between two places looked at for its tiles (m). */
  margin: 40,
  look: 64,
} as const;

/** A world the fields and ways are read from: `walkHostOf` (`/world`) makes one of an opened world. */
export interface WalkHost extends WalkGroundSource {
  data: WalkWorldData;
  alignments: Alignments | null;
  /** The data tiles (level 6) of some keys, in their order. */
  synthesize(keys: TileKey[]): Promise<TileData[]>;
}

export class WalkCancelled extends Error {
  constructor() {
    super('walk field cancelled');
  }
}

export interface WalkBuildStats {
  /** Wall time, the synthesizer's (the GPU's), the main thread's cutting and the jobs' summed (ms). */
  ms: number;
  gpuMs: number;
  cutMs: number;
  jobMs: number;
  slowestMs: number;
  patches: number;
  tiles: number;
  /** The most data tiles held at once. */
  held: number;
  cells: number;
  finer: number;
  unknown: number;
}

/** The level-6 tiles within `margin` m of a rectangle of the plane (m). */
export function tilesUnder(
  frame: SettlementFrame,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  margin: number,
  out = new Map<string, TileKey>(),
): Map<string, TileKey> {
  const look = WALK_BUILD.look;
  const nx = Math.max(1, Math.ceil((x1 - x0) / look));
  const ny = Math.max(1, Math.ceil((y1 - y0) / look));
  const d = new Vec3d();
  const p: [number, number, number] = [0, 0, 0];
  const size = 1 << PROFILE_GROUND_LEVEL;
  // The margin and the places skipped between two looks, as a share of a tile.
  const near = (margin + look) / ((Math.PI / 2 / size) * frame.radius);
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      frame.toSphere(x0 + ((x1 - x0) * i) / nx, y0 + ((y1 - y0) * j) / ny, p);
      d.set(p[0], p[1], p[2]);
      const k = tileForDirection(d, PROFILE_GROUND_LEVEL);
      const uv = directionToCubeFace(d);
      const fx = uv.u * size - k.x;
      const fy = uv.v * size - k.y;
      for (let dy = fy < near ? -1 : 0; dy <= (fy > 1 - near ? 1 : 0); dy++)
        for (let dx = fx < near ? -1 : 0; dx <= (fx > 1 - near ? 1 : 0); dx++) {
          const n = dx === 0 && dy === 0 ? k : neighborTile(k, dx, dy);
          out.set(tileKeyString(n), n);
        }
    }
  return out;
}

/** Builds the field round `center`. Rejects with `WalkCancelled` once `cancelled` turns true. */
export async function buildWalkField(
  host: WalkHost,
  o: {
    center: Readonly<Vec3d>;
    limits: WalkLimits;
    runner: WalkRunner;
    /** The region's side (m); 40 km by default. */
    side?: number;
    onProgress?: (share: number) => void;
    cancelled?: () => boolean;
  },
): Promise<{ field: WalkFieldData; stats: WalkBuildStats }> {
  const t0 = performance.now();
  const field = emptyField(o.center, host.radius, o.limits, o.side);
  const frame = new SettlementFrame(field.center, field.radius);
  const { runner } = o;
  runner.world(host.data);
  const P = WALK_BUILD.patch;
  const patches: { patch: WalkPatch; keys: [string, TileKey][] }[] = [];
  const wanted = new Map<string, number>();
  for (let j = 0; j < field.h; j += P)
    for (let i = 0; i < field.w; i += P) {
      const patch = { i, j, w: Math.min(P, field.w - i), h: Math.min(P, field.h - j) };
      const x = (field.ox + i) * field.cell;
      const y = (field.oy + j) * field.cell;
      const under = tilesUnder(
        frame,
        x,
        y,
        x + patch.w * field.cell,
        y + patch.h * field.cell,
        WALK_BUILD.margin,
      );
      const keys = [...under];
      patches.push({ patch, keys });
      for (const [key] of keys) wanted.set(key, (wanted.get(key) ?? 0) + 1);
    }
  const stats: WalkBuildStats = {
    ms: 0,
    gpuMs: 0,
    cutMs: 0,
    jobMs: 0,
    slowestMs: 0,
    patches: patches.length,
    tiles: wanted.size,
    held: 0,
    cells: field.w * field.h,
    finer: 0,
    unknown: 0,
  };
  const tiles = new Map<string, TileData>();
  const running = new Set<Promise<void>>();
  let failed: unknown = null;
  let done = 0;
  const check = () => {
    if (failed !== null) throw failed instanceof Error ? failed : new Error('walk: a job failed');
    if (o.cancelled?.()) throw new WalkCancelled();
  };
  try {
    for (const { patch, keys } of patches) {
      check();
      const missing = keys.filter(([key]) => !tiles.has(key));
      for (let i = 0; i < missing.length; i += WALK_BUILD.batch) {
        const part = missing.slice(i, i + WALK_BUILD.batch);
        const s0 = performance.now();
        const got = await host.synthesize(part.map(([, k]) => k));
        stats.gpuMs += performance.now() - s0;
        got.forEach((t, q) => tiles.set(part[q]![0], t));
        check();
      }
      stats.held = Math.max(stats.held, tiles.size);
      const c0 = performance.now();
      const ground = plainGround(
        host,
        keys.map(([key]) => tiles.get(key)!),
      );
      stats.cutMs += performance.now() - c0;
      const { center, radius, cell, ox, oy, limits } = field;
      const job = runner
        .run({ kind: 'fill', ground, region: { center, radius, cell, ox, oy, limits }, patch })
        .then(({ result, ms }) => {
          putPatch(field, result);
          stats.jobMs += ms;
          stats.slowestMs = Math.max(stats.slowestMs, ms);
          stats.finer += result.finer;
          stats.unknown += result.unknown;
          o.onProgress?.(++done / patches.length);
        })
        .catch((err: unknown) => {
          failed ??= err;
        })
        .finally(() => running.delete(job));
      running.add(job);
      for (const [key] of keys) {
        const left = wanted.get(key)! - 1;
        wanted.set(key, left);
        if (left === 0) tiles.delete(key);
      }
      // One job waits beside those that run.
      while (running.size > runner.size) await Promise.race(running);
    }
  } finally {
    await Promise.all(running);
  }
  check();
  if (host.alignments) field.links = walkLinks(field, host.alignments);
  stats.ms = performance.now() - t0;
  return { field, stats };
}

/** A field's shape without its cells: what a refined way needs of it. */
export function bareField(f: WalkFieldData): WalkFieldData {
  const none = new Uint8Array(0);
  const flat = new Float32Array(0);
  return { ...f, cells: none, rise: none, base: flat, step: flat };
}

/** The level-6 tiles under a way's corridor. */
export function tilesAlong(f: WalkFieldData, cells: Int32Array, reachM: number): TileKey[] {
  const frame = new SettlementFrame(f.center, f.radius);
  const out = new Map<string, TileKey>();
  for (let k = 0; k < cells.length; k++) {
    // Every fourth cell: 64 m, as far as `tilesUnder` allows for.
    if (k % 4 !== 0 && k !== cells.length - 1) continue;
    const c = cells[k]!;
    const x = (f.ox + (c % f.w) + 0.5) * WALK_FIELD.cell;
    const y = (f.oy + Math.floor(c / f.w) + 0.5) * WALK_FIELD.cell;
    tilesUnder(frame, x, y, x, y, reachM + WALK_FIELD.cell * 4, out);
  }
  return [...out.values()];
}
