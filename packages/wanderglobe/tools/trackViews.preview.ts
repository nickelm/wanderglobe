/**
 * Finds places that show the laid tracks well (WP-2.191a) and lays them out as shots that
 * `VIEWS=biomeshots BIOME_SHOTS=<file>` of the render preview draws: a track by a hamlet in
 * farmland, in a forest, climbing in bends, across a slope, at a ford and at a footbridge, each from
 * standing height on the track; over farmland from 30 m up; and from 250 m, where its ruts are one line.
 *
 *   ALIGNMENTS=path npx vitest run --config vitest.tools.config.ts tools/trackViews.preview.ts
 *
 * ALIGNMENTS is a whole record (`timings.preview.ts`, SAVE=path) of SEED (1983), and the world must be
 * in the tools' cache. Env: EACH (3 places a kind), OUT (tools/out/wp2191/shots-<seed>.json). Prints
 * each with what the map shows of it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { headingTo } from '../src/render/world/camera/observerStations';
import { Biome } from '../src/world/biomes';
import { hamletStart } from '../src/world/graph/graph';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CROSSING_FIELDS, NETWORK } from '../src/world/networks/link';
import { tracksAtSettlements } from '../src/world/networks/trackEnds';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const GREEN: readonly number[] = [
  Biome.TemperateForest,
  Biome.TemperateGrassland,
  Biome.TemperateRainforest,
];

interface Spot {
  kind: string;
  score: number;
  line: number;
  /** Where the eye stands and where it looks. */
  eye: Vec3d;
  to: Vec3d;
  height: number;
  pitch: number;
  note: string;
}

it('places for the tracks', async () => {
  const gpu = await testGpu();
  if (!gpu) return;
  const seed = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: Number(seed) });
  const { graph } = built;
  const R = graph.radius;
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const n = graph.resolution;
  const { global } = await previewWorld(gpu, params, n, DEFAULT_GLOBAL_RESOLUTION, graph);
  const al = deserialize(readFileSync(env.ALIGNMENTS!)) as Alignments;
  const fine = new CubeGrid(global.n);
  const coarse = new CubeGrid(n);
  const at = tracksAtSettlements(graph);
  const hamlets = hamletStart(graph.settlements);
  const middle = (i: number) => new Vec3d(...graph.settlements.points.slice(3 * i, 3 * i + 3));
  const hamletAt = (d: Vec3d): string | null => {
    let best: string | null = null;
    let least = 400;
    for (let i = hamlets; i < graph.settlements.population.length; i++) {
      const off = middle(i).distanceTo(d) * R;
      if (off < least) [least, best] = [off, graph.settlements.names[i] ?? ''];
    }
    return best;
  };
  const spots: Spot[] = [];
  const crossings = new Map<number, number[]>();
  al.crossingLink.forEach((k, c) => crossings.set(k, [...(crossings.get(k) ?? []), c]));
  for (let k = 0; k < al.count; k++) {
    if (al.network[k] !== NETWORK.Track) continue;
    const [o, e] = [al.offsets[k]!, al.offsets[k + 1]!];
    const pts = Array.from({ length: e - o }, (_, i) => alignedPoint(al, k, o + i));
    const s = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!) * R);
    const long = s.at(-1)!;
    if (long < 300) continue;
    const line = al.line[k]!;
    const from = (m: number): Vec3d => {
      let i = 1;
      while (i + 1 < s.length && s[i]! < m) i++;
      const t = Math.max(0, Math.min(1, (m - s[i - 1]!) / (s[i]! - s[i - 1]!)));
      return pts[i - 1]!.clone()
        .scale(1 - t)
        .addScaled(pts[i]!, t)
        .normalize();
    };
    const level = (m: number): number => {
      let i = 1;
      while (i + 1 < s.length && s[i]! < m) i++;
      const t = Math.max(0, Math.min(1, (m - s[i - 1]!) / (s[i]! - s[i - 1]!)));
      return al.ground[o + i - 1]! * (1 - t) + al.ground[o + i]! * t;
    };
    const turned = (a: number, b: number): number => {
      let sum = 0;
      for (let m = a; m + 20 <= b; m += 10) {
        const [p, q, r] = [from(m), from(m + 10), from(m + 20)];
        const [u, v] = [q.clone().sub(p), r.clone().sub(q)];
        sum += Math.acos(Math.max(-1, Math.min(1, u.dot(v) / (u.length() * v.length()))));
      }
      return sum;
    };
    const ground = (d: Vec3d) => {
      const c = fine.cellOfDirection(d);
      return {
        biome: global.finish.biome[c]!,
        forest: global.finish.forest[c]!,
        lived: graph.habitability[coarse.cellOfDirection(d)]!,
      };
    };
    const put = (
      kind: string,
      score: number,
      m: number,
      height: number,
      pitch: number,
      note: string,
    ) => {
      const [eye, to] = [from(m), from(Math.min(long, m + 30))];
      spots.push({ kind, score, line, eye, to, height, pitch, note });
    };
    // Close to a settlement's end, and away from it.
    const ends: [number, 1 | -1][] = [];
    if (at[line]! & 1) ends.push([0, 1]);
    for (const c of crossings.get(k) ?? []) {
      const width = al.crossings[c * CROSSING_FIELDS + 5]!;
      const p = new Vec3d(...al.crossings.slice(c * CROSSING_FIELDS + 1, c * CROSSING_FIELDS + 4));
      let best = 0;
      for (let m = 0; m < long; m += 5)
        if (from(m).distanceTo(p) < from(best).distanceTo(p)) best = m;
      // Clear of a rope bridge's landing, and over its rail.
      const back = best - width / 2 - (width > 24 ? 34 : 16);
      if (back < 20) continue;
      const g = ground(p);
      const green = GREEN.includes(g.biome) ? 1 : 0;
      const ford = width <= 24;
      const good = ford ? 1 - Math.abs(width - 8) / 20 : 1 - Math.abs(width - 32) / 60;
      put(
        ford ? 'ford' : 'footbridge',
        2 * green + good - g.forest / 400,
        back,
        ford ? 1.7 : 6,
        -10,
        `${width.toFixed(0)} m wide`,
      );
    }
    for (let m = 40; m + 160 < long; m += 60) {
      const d = from(m);
      const g = ground(d);
      if (!GREEN.includes(g.biome)) continue;
      const bends = turned(m, m + 120);
      const graceful = 1 - Math.min(1, Math.abs(bends - 0.8) / 0.8);
      const rise = Math.abs(level(m + 120) - level(m)) / 120;
      const near = (at[line]! & 1 && m < 300) || (at[line]! & 2 && long - m < 300) ? 0.6 : 0;
      const note = `${((bends * 180) / Math.PI).toFixed(0)}° in 120 m, ${(100 * rise).toFixed(0)}% climb`;
      if (g.lived > 100 && g.forest < 110 && rise < 0.08) {
        put('farmland', graceful + near + g.lived / 255, m, 1.7, -10, note);
        put('air', graceful + near + g.lived / 255, m, 30, -24, note);
        put('far', graceful + g.lived / 255 - near, m, 250, -22, note);
      }
      if (g.forest > 190 && rise < 0.12) put('forest', graceful + g.forest / 255, m, 1.7, -9, note);
      if (rise > 0.07)
        put(
          'climb',
          Math.min(2.5, bends) + 4 * Math.min(0.12, rise) - g.forest / 500,
          m,
          4,
          -12,
          note,
        );
    }
  }
  const shots: unknown[] = [];
  const each = Number(env.EACH ?? 3);
  for (const kind of ['farmland', 'forest', 'climb', 'ford', 'footbridge', 'air', 'far']) {
    const taken: Spot[] = [];
    for (const p of spots.filter((q) => q.kind === kind).sort((a, b) => b.score - a.score)) {
      if (taken.length === each) break;
      if (taken.some((q) => q.line === p.line)) continue;
      taken.push(p);
    }
    taken.forEach((p, i) => {
      const pose = {
        lat: Math.asin(p.eye.y),
        lon: Math.atan2(p.eye.x, p.eye.z),
        heading: headingTo(p.eye, p.to),
        pitch: p.pitch * DEG,
        height: p.height,
        fov: 60 * DEG,
      };
      const id = `track-${kind}-${i}`;
      shots.push({
        id,
        day: pose.lat > 0 ? 200 : 17,
        localHours: 15,
        weather: 'clear',
        pose,
      });
      const [lat, lon, heading] = [pose.lat, pose.lon, pose.heading].map((v) =>
        (v / DEG).toFixed(6),
      );
      console.log(
        `${id}: track ${p.line} by ${hamletAt(p.eye) ?? 'no hamlet'}, eye ${lat},${lon} ` +
          `${p.height} m, heading ${Number(heading).toFixed(1)}, ${p.note}`,
      );
    });
  }
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2191', `shots-${seed}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ seed, shots }, null, 1));
  global.grid.dispose();
}, 600_000);
