/**
 * The geology stations WP-2.69 changes (D-389, folding in WP-2.68b): per seed, the outcrops of a
 * rock family near a road where the lithology byte today's readers take changed with the
 * geology, laid out as render views (`VIEWS=geology` in tools/render.preview.ts) from the road at
 * walking height, from 300 m and from 3 km.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/geologyStations.preview.ts
 *
 * Env: SEEDS (1983,4,6,9,14), GRES (512), OUT (tools/out/wp269; the file is OUT/geology-views.json,
 * written only when it does not exist yet, so the before and after frames keep their poses),
 * STATIONS (8: how many in all), PER_SEED (2), LOW (3: how many also take a low sun),
 * BEFORE_VERSION (12: the generator whose cached worlds are the before; tools/previewWorld.ts's
 * disk cache must hold them), REPICK (seed:kind,…: lays out those stations again in the existing
 * file, keeping the others' poses and the entry's place and low sun).
 *
 * A station: the largest connected outcrop (global cells of one rock kind at the surface, a
 * cover where at least 8 m thick) whose cells within 3 km of a road changed their byte (rock or
 * the layered bit); the station's cell is the changed cell near a road closest to the outcrop's
 * middle. Stations and the road points they are seen from are dry in both worlds: no lake, salt
 * lake or playa (a lake the new eroded heights fill would put the walking camera on its water). `walk` stands on the nearest road point facing it, `near` 300 m from it and 60 m up,
 * `far` 3 km from it and 500 m up, each facing it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { hashString64 } from '../src/core/rng';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/dev/bench/path';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { newRockSample, RockFunction } from '../src/world/geology/rockAt';
import { ROCK_KIND_NAMES } from '../src/world/geology/rocks';
import { isLayered, ROCK_NAMES, rockOf } from '../src/world/lithology';
import type { PlanetParams } from '../src/world/params';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import type { StoredWorld } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

/** worldKey for another generator version (the cached before worlds). */
function keyFor(params: PlanetParams, t: number, g: number, version: number): string {
  const p = params as unknown as Record<string, unknown>;
  const sorted = Object.keys(p)
    .sort()
    .map((k) => [k, typeof p[k] === 'bigint' ? String(p[k]) : p[k]]);
  const text = JSON.stringify({ v: version, p: sorted, t, g });
  return `${String(params.seed)}-${hashString64(text).toString(16).padStart(16, '0')}`;
}

interface Candidate {
  seed: string;
  kind: number;
  score: number;
  outcrop: number;
  cell: number;
  before: number;
  after: number;
  station: Vec3d;
  road: Vec3d;
  heights: Float32Array;
  n: number;
}

it('finds the geology stations WP-2.69 changes', async () => {
  const env = process.env;
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp269');
  mkdirSync(out, { recursive: true });
  const file = join(out, 'geology-views.json');
  const repick = env.REPICK
    ? env.REPICK.split(',').map((e) => e.split(':') as [string, string])
    : null;
  if (existsSync(file) && !repick) {
    console.log(`${file} exists: the views keep their poses`);
    return;
  }
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seeds = repick
    ? [...new Set(repick.map(([seed]) => seed))]
    : (env.SEEDS ?? '1983,4,6,9,14').split(',');
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const total = Number(env.STATIONS ?? 8);
  const perSeed = Number(env.PER_SEED ?? 2);
  const lows = Number(env.LOW ?? 3);
  const beforeVersion = Number(env.BEFORE_VERSION ?? 12);
  const candidates: Candidate[] = [];
  for (const name of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const beforeFile = join(
      tmpdir(),
      'wanderglobe-tools-worlds',
      `${keyFor(params, COARSE_RESOLUTION, gres, beforeVersion)}.v8`,
    );
    if (!existsSync(beforeFile)) throw new Error(`no before world: ${beforeFile}`);
    const stored = deserialize(readFileSync(beforeFile)) as StoredWorld;
    const before = stored.global.finish.lithology!;
    const after = global.finish.lithology!;
    const h = global.height;
    // Standing water in either world: a lake, a salt lake or a playa.
    const wetIn = (g: StoredWorld['global'], c: number) =>
      g.finish.drainage.lakeDepth[c]! > 0 || (g.finish.drainage.basinCell?.[c] ?? 0) > 0;
    const dry = (c: number) => h[c]! > 5 && !wetIn(global, c) && !wetIn(stored.global, c);
    const n = global.n;
    const nn = n * n;
    const rocks = new RockFunction(built.world.info.geology!);
    const s = newRockSample();
    const d = new Vec3d();
    const dirOf = (c: number, o = new Vec3d()) => {
      const f = Math.floor(c / nn);
      const r = c - f * nn;
      const j = Math.floor(r / n);
      return cubeFaceUvToDirection(f as CubeFace, (r - j * n + 0.5) / n, (j + 0.5) / n, o);
    };
    const uv = { face: 0 as CubeFace, u: 0, v: 0 };
    const cellOf = (p: Vec3d) => {
      directionToCubeFace(p, uv);
      const i = Math.min(n - 1, Math.floor(uv.u * n));
      const j = Math.min(n - 1, Math.floor(uv.v * n));
      return (uv.face * n + j) * n + i;
    };
    // Within 3 km of a road (two global cells): the roads' points, stepped every 500 m.
    const nearRoad = new Uint8Array(h.length);
    const roadPoints: Vec3d[] = [];
    const roads = built.graph.roads;
    for (let k = 0; k < roads.count; k++) {
      const a = roads.offsets[k]!;
      const b = roads.offsets[k + 1]!;
      for (let q = a; q + 1 < b; q++) {
        const p0 = new Vec3d(
          roads.points[3 * q]!,
          roads.points[3 * q + 1]!,
          roads.points[3 * q + 2]!,
        );
        const p1 = new Vec3d(
          roads.points[3 * q + 3]!,
          roads.points[3 * q + 4]!,
          roads.points[3 * q + 5]!,
        );
        const len = Math.acos(Math.min(1, p0.dot(p1))) * R;
        const steps = Math.max(1, Math.ceil(len / 500));
        for (let t = 0; t <= steps; t++) {
          const p = p0
            .clone()
            .scale(1 - t / steps)
            .addScaled(p1, t / steps)
            .normalize();
          roadPoints.push(p);
          const c = cellOf(p);
          const f = Math.floor(c / nn);
          const r = c - f * nn;
          const j = Math.floor(r / n);
          const i = r - j * n;
          for (let dj = -2; dj <= 2; dj++)
            for (let di = -2; di <= 2; di++) {
              const ii = i + di;
              const jj = j + dj;
              if (ii >= 0 && jj >= 0 && ii < n && jj < n) nearRoad[f * nn + jj * n + ii] = 1;
            }
        }
      }
    }
    // The surface rock per cell, as the maps draw it.
    const kind = new Uint8Array(h.length);
    for (let c = 0; c < h.length; c++) {
      const g = h[c]!;
      if (g <= 0) continue;
      dirOf(c, d);
      rocks.sample(d, g, s, g);
      if (s.cover && s.coverDepth >= 8) kind[c] = s.rock;
      else {
        if (s.cover) rocks.sample(d, g - s.coverDepth, s);
        kind[c] = s.bedrock;
      }
    }
    const changed = (c: number) =>
      rockOf(before[c]!) !== rockOf(after[c]!) || isLayered(before[c]!) !== isLayered(after[c]!);
    // Outcrops: connected cells of one kind within a face.
    const label = new Int32Array(h.length).fill(-1);
    let next = 0;
    const stack: number[] = [];
    const best = new Map<number, Candidate>();
    for (let c0 = 0; c0 < h.length; c0++) {
      if (label[c0]! >= 0 || h[c0]! <= 0 || !kind[c0]) continue;
      const k = kind[c0]!;
      const cells: number[] = [];
      label[c0] = next;
      stack.push(c0);
      while (stack.length) {
        const c = stack.pop()!;
        cells.push(c);
        const f = Math.floor(c / nn);
        const r = c - f * nn;
        const j = Math.floor(r / n);
        const i = r - j * n;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          const nb = f * nn + jj * n + ii;
          if (label[nb]! >= 0 || h[nb]! <= 0 || kind[nb] !== k) continue;
          label[nb] = next;
          stack.push(nb);
        }
      }
      next++;
      const hits = cells.filter((c) => nearRoad[c] && changed(c) && dry(c));
      if (!hits.length) continue;
      const mid = new Vec3d();
      for (const c of cells) mid.add(dirOf(c, d));
      mid.normalize();
      let cell = hits[0]!;
      for (const c of hits) if (dirOf(c, d).dot(mid) > dirOf(cell, new Vec3d()).dot(mid)) cell = c;
      const prev = best.get(k);
      if (!prev || hits.length > prev.score) {
        const station = dirOf(cell);
        let road: Vec3d | null = null;
        for (const p of roadPoints)
          if ((!road || p.dot(station) > road.dot(station)) && dry(cellOf(p))) road = p;
        if (!road) continue;
        best.set(k, {
          seed: name,
          kind: k,
          score: hits.length,
          outcrop: cells.length,
          cell,
          before: before[cell]!,
          after: after[cell]!,
          station,
          road: road.clone(),
          heights: h,
          n,
        });
      }
    }
    candidates.push(...best.values());
    console.log(
      `seed ${name}: ${[...best.values()]
        .sort((a, b) => b.score - a.score)
        .map((c) => `${ROCK_KIND_NAMES[c.kind]} ${c.score}/${c.outcrop}`)
        .join(', ')}`,
    );
  }
  // The stations: the highest scores, one family once, at most PER_SEED a seed.
  candidates.sort((a, b) => b.score - a.score);
  const chosen: Candidate[] = [];
  if (!repick)
    for (const c of candidates) {
      if (chosen.length >= total) break;
      if (chosen.some((x) => x.kind === c.kind)) continue;
      if (chosen.filter((x) => x.seed === c.seed).length >= perSeed) continue;
      chosen.push(c);
    }
  const R = DEFAULT_PLANET_PARAMS.radius;
  const groundOf = (c: Candidate, p: Vec3d) => {
    const n = c.n;
    const uv = directionToCubeFace(p);
    const i = Math.min(n - 1, Math.floor(uv.u * n));
    const j = Math.min(n - 1, Math.floor(uv.v * n));
    return Math.max(0, c.heights[(uv.face * n + j) * n + i]!);
  };
  const ll = (p: Vec3d) => ({ lat: Math.asin(p.y), lon: Math.atan2(p.x, p.z) });
  const viewOf = (c: Candidate, lowSun: boolean) => {
    const target = groundOf(c, c.station);
    const fromRoad = c.road.dot(c.station) < Math.cos(150 / R) ? bearing(c.road, c.station) : 0;
    const pose = (eye: Vec3d, up: number) => {
      const g = groundOf(c, eye);
      const dist = Math.max(1, Math.acos(Math.min(1, eye.dot(c.station))) * R);
      return {
        ...ll(eye),
        heading: bearing(eye, c.station),
        pitch: Math.max(-25 * DEG, Math.min(15 * DEG, Math.atan2(target - (g + up), dist))),
      };
    };
    const near = offsetPoint(c.station, fromRoad, -300, 0, R).normalize();
    const far = offsetPoint(c.station, fromRoad, -3000, 0, R).normalize();
    const walk = pose(c.road, 1.7);
    return {
      seed: c.seed,
      kind: ROCK_KIND_NAMES[c.kind]!.replace(/ /g, '-'),
      lowSun,
      changed: `${ROCK_NAMES[rockOf(c.before)]}${isLayered(c.before) ? ' (layered)' : ''} → ${ROCK_NAMES[rockOf(c.after)]}${isLayered(c.after) ? ' (layered)' : ''}`,
      outcropCells: c.outcrop,
      changedNearRoad: c.score,
      walk: { ...walk, pitch: walk.pitch / 2, height: 1.7 },
      near: { ...pose(near, 60), ground: 60 },
      far: { ...pose(far, 500), ground: 500 },
    };
  };
  type View = ReturnType<typeof viewOf>;
  let views: View[];
  if (repick) {
    views = JSON.parse(readFileSync(file, 'utf8')) as View[];
    for (const [seed, kind] of repick) {
      const k = views.findIndex((v) => v.seed === seed && v.kind === kind);
      const c = candidates.find(
        (x) => x.seed === seed && ROCK_KIND_NAMES[x.kind]!.replace(/ /g, '-') === kind,
      );
      if (k < 0 || !c) throw new Error(`no station ${seed}:${kind} to lay out again`);
      views[k] = viewOf(c, views[k]!.lowSun);
    }
  } else views = chosen.map((c, idx) => viewOf(c, idx < lows));
  writeFileSync(file, JSON.stringify(views, null, 2) + '\n');
  console.log(`wrote ${file}: ${views.map((v) => `${v.seed} ${v.kind}`).join(', ')}`);
}, 7_200_000);
