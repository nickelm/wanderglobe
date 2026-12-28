/**
 * The walker's recorded input replay (WP-2.115; `tests/helpers/walkReplay.ts`): seed 1983's
 * `walk` and `tunnel` bench paths, walked by the reference walker on a recording of the drawn
 * ground along them.
 *
 *   TAPE=1 ALIGNMENTS=path npx vitest run --config vitest.tools.config.ts tools/walkReplay.preview.ts
 *   RECORD=1 npx vitest run --config vitest.tools.config.ts tools/walkReplay.preview.ts
 *   npx vitest run --config vitest.tools.config.ts tools/walkReplay.preview.ts
 *
 * `TAPE=1` (a GPU, and the roads' alignments of `tools/alignment.preview.ts`, `SAVE=`) records
 * the ground: the drawn surface's twin, the finest facets with render detail and the edits, as
 * `tools/tunnelWalk.preview.ts` builds it, every meter over a band along each path, and the
 * carved tunnel the `tunnel` path runs through. `RECORD=1` (Node) runs the steering script on
 * that ground and writes the inputs and the positions they lead to: run it on the code before a
 * change. With neither, it replays the inputs and prints the largest difference from the
 * recorded positions, as `tests/walkReplay.test.ts` checks. Output: `tests/data/walk-replay/`.
 *
 * Env: PATHS (walk,tunnel), SEED (1983), GRES, ALIGNMENTS, HALF (the band's half width, m: 12),
 * OUT (another folder for the replays).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Walker } from '../src/reference/walker';
import { dataTileFor, facetSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { localFrame, terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  boreHolds,
  tunnelDirection,
  tunnelFloor,
  tunnelInteriors,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import {
  groundWalker,
  readReplay,
  readTape,
  recordReplay,
  REPLAY_DIR,
  replayDifference,
  runReplay,
  tapeFrame,
  tunnelToJson,
} from '../tests/helpers/walkReplay';
import type { GroundTape } from '../tests/helpers/walkReplay';
import { previewWorld } from './previewWorld';

const env = process.env;
const NAMES = (env.PATHS ?? 'walk,tunnel').split(',');
const OUT = env.OUT ?? REPLAY_DIR;

interface BenchKey {
  lat: number;
  lon: number;
  floor?: number;
}

/** The bench path's points as unit directions, without repeats closer than 0.1 m. */
function benchPath(name: string, R: number): { path: Vec3d[]; floor: number | null } {
  const file = JSON.parse(
    readFileSync(join('tools', 'bench', 'paths', `${name}.json`), 'utf8'),
  ) as {
    keys: BenchKey[];
  };
  const path: Vec3d[] = [];
  for (const k of file.keys) {
    const d = latLonToDirection(k.lat, k.lon);
    if (!path.length || path.at(-1)!.distanceTo(d) * R > 0.1) path.push(d);
  }
  return { path, floor: file.keys[0]!.floor ?? null };
}

async function tape(): Promise<void> {
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path (tools/alignment.preview.ts SAVE=)');
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: env.SEED ?? '1983' });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
  const records = tunnelRecords(al);
  const rivers = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: rivers,
    settlements: tileSettlements(built.graph.settlements),
  });
  const edits = terrainEditsFor({
    radius: R,
    channels: rivers,
    corridors: alignmentCorridors(al, params.seed),
    mouths: mouthTerraform(al),
    bores: boreHolds(records),
    interiors: tunnelInteriors(records, R),
  });
  const opts: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits,
  };
  const half = Number(env.HALF ?? 12);
  mkdirSync(OUT, { recursive: true });
  for (const name of NAMES) {
    const bench = benchPath(name, R);
    let { path, floor } = bench;
    // The carved tunnel the path runs through: the record whose line passes nearest its middle.
    // The bench path keeps the line of the generator it was laid out for; the replay follows the
    // tunnel as it is now, as the path was laid out: from 30 m out in the cutting to 200 m in.
    let tunnel: TunnelRecord | null = null;
    if (floor !== null) {
      const mid = path[Math.floor(path.length / 2)]!;
      let best = Infinity;
      for (const t of records)
        for (const p of t.points)
          if (p.distanceTo(mid) * R < best) [best, tunnel] = [p.distanceTo(mid) * R, t];
      if (best > 200) tunnel = null;
      if (tunnel) {
        const t = tunnel;
        const at = (s: number) => tunnelDirection(t, s);
        const e =
          path[0]!.distanceTo(at(t.portals[0])) <= path[0]!.distanceTo(at(t.portals[1])) ? 0 : 1;
        const sign = e === 0 ? 1 : -1;
        const face = t.portals[e];
        const ap = t.approaches[e];
        const pts: Vec3d[] = [];
        if (ap) {
          for (let q = ap.points.length - 1; q >= 0; q--)
            if (ap.d[q]! <= 30) {
              if (!pts.length) floor = ap.floor[q]!;
              pts.push(ap.points[q]!.clone());
            }
        } else {
          floor = tunnelFloor(t, face - 30 * sign);
          pts.push(at(face - 30 * sign));
        }
        for (let k = 1; k <= 50; k++) pts.push(at(face + sign * 4 * k));
        console.log(
          `${name}: tunnel of link ${t.link}, ${t.length.toFixed(0)} m, its line ${best.toFixed(1)} m ` +
            `from the bench path's middle; the replay enters at its ${e === 0 ? 'entry' : 'exit'}, ` +
            `${(path[0]!.distanceTo(pts[0]!) * R).toFixed(1)} m from the bench path's start`,
        );
        path = pts;
      }
    }
    // The grid's axis: from the first point to the farthest, in the first point's frame.
    const o = path[0]!;
    const { east, north } = localFrame(o);
    let far = path[0]!;
    for (const p of path) if (p.distanceTo(o) > far.distanceTo(o)) far = p;
    const fx = R * far.dot(east);
    const fy = R * far.dot(north);
    const fl = Math.hypot(fx, fy);
    const frameOf = {
      origin: [o.x, o.y, o.z] as [number, number, number],
      axis: [fx / fl, fy / fl] as [number, number],
      radius: R,
    };
    const frame = tapeFrame(frameOf);
    let vMin = 0;
    let vMax = 0;
    let uMax = 0;
    for (const p of path) {
      const [u, v] = frame.uv(p);
      vMin = Math.min(vMin, v);
      vMax = Math.max(vMax, v);
      uMax = Math.max(uMax, u);
    }
    const step = 1;
    const u0 = -half;
    const v0 = Math.floor(vMin) - half;
    const nu = Math.ceil(uMax + 2 * half) + 1;
    const nv = Math.ceil(vMax - vMin + 2 * half) + 1;
    // The data tiles under the band, synthesized up front.
    const wanted = new Map<string, TileKey>();
    for (let i = 0; i < nu; i += 10)
      for (let j = 0; j < nv; j += 10) {
        const k = dataTileFor(tileForDirection(frame.dir(u0 + i, v0 + j), MAX_TILE_LEVEL));
        wanted.set(tileKeyString(k), k);
      }
    for (const [i, j] of [
      [nu - 1, 0],
      [0, nv - 1],
      [nu - 1, nv - 1],
    ] as const) {
      const k = dataTileFor(tileForDirection(frame.dir(u0 + i, v0 + j), MAX_TILE_LEVEL));
      wanted.set(tileKeyString(k), k);
    }
    const keys = [...wanted.values()];
    const tiles = new Map<string, TileData>();
    for (let i = 0; i < keys.length; i += 8) {
      const batch = keys.slice(i, i + 8);
      const out = await synth.generate(batch);
      batch.forEach((k, j) => tiles.set(tileKeyString(k), out[j]!));
    }
    const facets = new Map<string, (d: Readonly<Vec3d>) => number>();
    let missing = 0;
    const surface = (d: Readonly<Vec3d>): number => {
      const tk = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(tk);
      let f = facets.get(key);
      if (!f) {
        const data = tiles.get(tileKeyString(dataTileFor(tk)));
        if (!data) {
          missing++;
          return 0;
        }
        f = facetSampler(tk, data, opts);
        facets.set(key, f);
      }
      return Math.max(0, f(d));
    };
    const h = new Float64Array(nu * nv);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const z = surface(frame.dir(u0 + i * step, v0 + j * step));
        h[i * nv + j] = z;
        lo = Math.min(lo, z);
        hi = Math.max(hi, z);
      }
    const base = Math.round((lo + hi) / 2);
    if (hi - base > 320 || base - lo > 320) throw new Error(`${name}: relief over ±320 m`);
    const q = Int16Array.from(h, (z) => Math.round((z - base) * 100));
    const out: GroundTape = {
      name,
      seed: String(params.seed),
      generatorVersion: GENERATOR_VERSION,
      ...frameOf,
      u0,
      v0,
      step,
      nu,
      nv,
      base,
      heights: Buffer.from(q.buffer).toString('base64'),
      path: path.map((p) => [p.x, p.y, p.z]),
      floor,
      tunnel: tunnel ? tunnelToJson(tunnel) : null,
    };
    writeFileSync(join(OUT, `${name}.ground.json`), JSON.stringify(out));
    console.log(
      `${name}: ${nu} × ${nv} samples, ${keys.length} data tiles, heights ${lo.toFixed(1)} to ` +
        `${hi.toFixed(1)} m, tunnel ${tunnel ? `link ${tunnel.link}, ${tunnel.length.toFixed(0)} m` : 'none'}, ` +
        `queries off the tiles ${missing}`,
    );
  }
}

it('records the ground, records the replay, or replays it', { timeout: 3_600_000 }, async () => {
  if (env.TAPE === '1') return tape();
  for (const name of NAMES) {
    const t = readTape(name);
    if (env.RECORD === '1') {
      const w0 = new Walker(t.radius);
      groundWalker(w0, t);
      const replay = recordReplay(w0, t);
      const w1 = new Walker(t.radius);
      const g = groundWalker(w1, t);
      replay.positions = runReplay(w1, t, replay).map(
        (p) => p.map((x) => Math.round(x * 1e6) / 1e6) as [number, number, number, number],
      );
      const [u, v] = tapeFrame(t).uv(w0.spot);
      const end = replay.positions.at(-1)!;
      console.log(
        `${name}: ${replay.inputs.length} input runs, ${replay.positions.length} positions; ` +
          `the recording run ended ${Math.hypot(u - end[0], v - end[1]).toExponential(2)} m from the replay's end; ` +
          `walked ${w1.walked.toFixed(1)} m, ground queries off the tape ${g.off.count}`,
      );
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, `${name}.replay.json`), JSON.stringify(replay));
    } else {
      const replay = readReplay(name);
      const w = new Walker(t.radius);
      groundWalker(w, t);
      const d = replayDifference(runReplay(w, t, replay), replay.positions);
      console.log(
        `${name}: ${d.count} positions; largest difference ${(d.horizontal * 1000).toFixed(3)} mm ` +
          `across, ${(d.vertical * 1000).toFixed(3)} mm in height, ${d.heading.toExponential(2)} rad in heading`,
      );
    }
  }
});
