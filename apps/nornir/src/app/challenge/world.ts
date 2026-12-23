/**
 * What the challenge's choice asks of an opened world (WP-2.125a): `ChallengeWorld` over the graph, the
 * coarse maps, the rivers as drawn, and the level-6 data tiles, which the world's tile synthesizer
 * makes on the GPU as they are asked for. A choice reads some dozens of tiles, a megabyte each: the last few
 * are kept, and all are let go with the object.
 */
import {
  directionToCubeFace,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
  Vec3d,
} from '@nickelm/wanderglobe/core';
import { globalMapSampler } from '@nickelm/wanderglobe/edits';
import { fineReliefOf, tileGround } from '@nickelm/wanderglobe/query';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';
import type { ChallengeWorld, HeightAt } from '../../game/challenge';

type Tile = Awaited<ReturnType<OpenedWorld['synth']['generate']>>[number];
type Tiles = Map<string, Tile>;

/** The finest level of the data tiles (48 m a sample). */
const LEVEL = 6;
/** Tiles kept between questions, and made in one batch: a batch holds the GPU for a frame or two. */
const KEEP = 48;
const BATCH = 4;
/** A tile's lake level where there is none lies far under this (m). */
const NO_LAKE_UNDER = -1e29;

/** The parts of an opened world it reads. */
export type ChallengeSource = Pick<
  OpenedWorld,
  'params' | 'tectonic' | 'graphWorld' | 'global' | 'riverIndex' | 'synth' | 'edits'
>;

/** The surface of a data tile at a direction in it: the ground, bilinear, or the water over it. */
function surfaceOf(tiles: Tiles, d: Readonly<Vec3d>): number {
  const t = tiles.get(tileKeyString(tileForDirection(d, LEVEL)));
  if (!t) throw new Error('The challenge read ground it did not ask for');
  const uv = directionToCubeFace(d);
  const size = TILE_TEXELS << LEVEL;
  const fx = uv.u * size - t.key.x * TILE_TEXELS;
  const fy = uv.v * size - t.key.y * TILE_TEXELS;
  const x = Math.min(TILE_TEXELS, Math.max(0, Math.floor(fx)));
  const y = Math.min(TILE_TEXELS, Math.max(0, Math.floor(fy)));
  const o = (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER;
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const h = t.height;
  const ground = mix(
    mix(h[o]!, h[o + 1]!, fx - x),
    mix(h[o + TILE_STRIDE]!, h[o + TILE_STRIDE + 1]!, fx - x),
    fy - y,
  );
  const lake = t.lake[o]!;
  return Math.max(0, ground, lake > NO_LAKE_UNDER ? lake : 0);
}

/** The distance to the nearest drawn river (m), Infinity beyond `reach`. */
function riverDistance(
  rivers: OpenedWorld['riverIndex'],
  radius: number,
): (d: Readonly<Vec3d>, reach: number) => number {
  const CELL = 4000 / radius;
  const { data, count } = rivers.segments;
  const fields = data.length / Math.max(1, count);
  const cell = (x: number) => Math.floor(x / CELL);
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const cells = new Map<string, number[]>();
  for (let s = 0; s < count; s++) {
    const seen = new Set<string>();
    for (const e of [0, 3]) {
      const o = s * fields + e;
      seen.add(key(cell(data[o]!), cell(data[o + 1]!), cell(data[o + 2]!)));
    }
    for (const k of seen) {
      const list = cells.get(k);
      if (list) list.push(s);
      else cells.set(k, [s]);
    }
  }
  const a = new Vec3d();
  const ab = new Vec3d();
  const ap = new Vec3d();
  return (d, reach) => {
    const r = Math.ceil(reach / 4000);
    let best = Infinity;
    const [cx, cy, cz] = [cell(d.x), cell(d.y), cell(d.z)];
    for (let x = cx - r; x <= cx + r; x++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let z = cz - r; z <= cz + r; z++)
          for (const s of cells.get(key(x, y, z)) ?? []) {
            const o = s * fields;
            a.set(data[o]!, data[o + 1]!, data[o + 2]!);
            ab.set(data[o + 3]!, data[o + 4]!, data[o + 5]!).sub(a);
            ap.subVectors(d, a);
            const t = Math.min(1, Math.max(0, ap.dot(ab) / Math.max(1e-18, ab.lengthSq())));
            best = Math.min(best, ap.addScaled(ab, -t).length());
          }
    return best * radius <= reach ? best * radius : Infinity;
  };
}

export function challengeWorld(w: ChallengeSource): ChallengeWorld {
  const { params, tectonic, graphWorld, global } = w;
  const { radius } = params;
  const { graph } = graphWorld;
  const kept: Tiles = new Map();

  /** The tiles under the places, each made once. */
  const tilesAt = async (places: readonly Readonly<Vec3d>[]): Promise<Tiles> => {
    const out: Tiles = new Map();
    const missing = new Map<string, ReturnType<typeof tileForDirection>>();
    for (const p of places) {
      const t = tileForDirection(p, LEVEL);
      const k = tileKeyString(t);
      const have = kept.get(k);
      if (have) {
        out.set(k, have);
        // The oldest leave first: one asked for again is young.
        kept.delete(k);
        kept.set(k, have);
      } else missing.set(k, t);
    }
    const keys = [...missing.values()];
    for (let i = 0; i < keys.length; i += BATCH)
      for (const t of await w.synth.generate(keys.slice(i, i + BATCH))) {
        const k = tileKeyString(t.key);
        out.set(k, t);
        kept.set(k, t);
      }
    for (const k of kept.keys()) {
      if (kept.size <= KEEP) break;
      kept.delete(k);
    }
    return out;
  };

  const { forest } = global.finish;
  const n = global.n;
  return {
    seed: params.seed,
    radius,
    graph,
    coarse: globalMapSampler(global.height, n),
    biome: (i) => tectonic.maps.biome[graph.settlements.cells[i]!]!,
    forest: (d) => {
      const uv = directionToCubeFace(d);
      const i = Math.min(n - 1, Math.floor(uv.u * n));
      const j = Math.min(n - 1, Math.floor(uv.v * n));
      return forest[(uv.face * n + j) * n + i]! / 255;
    },
    river: riverDistance(w.riverIndex, radius),
    fine: async (places) => {
      const tiles = await tilesAt(places);
      return (d) => surfaceOf(tiles, d);
    },
    drawn: async (places): Promise<HeightAt> => {
      const tiles = await tilesAt(places);
      const ground = tileGround({
        radius,
        seed: params.seed,
        tile: (k) => tiles.get(tileKeyString(k)),
        edits: w.edits,
        // The shapes of 6 to 50 m, as the view has them; no tunnel's mouth lies by a top.
        fineRelief: fineReliefOf({
          seed: params.seed,
          radius,
          geology: w.synth.geology,
          maps: tectonic.maps,
          mapsN: tectonic.info.resolution,
          settlements: graph.settlements,
        }),
      });
      const read = { surface: 0, bed: 0, water: null, level: 0 };
      return (d) => {
        if (!ground.read(d, read)) throw new Error('The challenge read ground it did not ask for');
        return read.surface;
      };
    },
  };
}
