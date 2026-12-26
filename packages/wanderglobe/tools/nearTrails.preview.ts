/**
 * The trails up the peaks laid on demand (WP-2.124a) at places of a cached world, with the roads and
 * footpaths round them: how many lie within 20 km, the wall time to the first and to all on one
 * worker, core-seconds, tiles and the memory they add; that each is byte for byte what
 * `layPeakTrails` lays at once on three workers; and how each meets the roads: how far it runs on
 * one, where it crosses one, how far it keeps off the tunnels' mouths. Env: `SEED` (1983), `AT`
 * (villages by name, `Kyklivets,Brurdind`), `ROADS` (m: the roads and footpaths this far round a
 * place are laid first, 45,000; slow once, then kept), `EAGER=0` leaves the comparison out. Writes
 * `tools/out/wp2124/near-<seed>.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint, tunnelMouths } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { walkHostOf } from '../src/world/open/walkHost';
import { trailLayerOf } from '../src/world/open/worldTrails';
import type { WorldGraph } from '../src/world/graph/graph';
import { SettlementFrame } from '../src/world/settlements/frame';
import { layPeakTrails } from '../src/world/walk';
import type { LaidTrail } from '../src/world/walk';
import { WalkWorkers } from '../src/workers/walkPool';
import { placeOf, ROADS_ROUND } from './trailsNear';
import { walkabilityWorld } from './walkabilityWorld';
import { nodeWalkWorkers } from './walkWorkers';

const env = process.env;
const SEED = env.SEED ?? '1983';
const AT = (env.AT ?? 'Kyklivets,Brurdind').split(',');
const OUT = join(import.meta.dirname, 'out/wp2124');
const num = (v: number, d = 1) => Number(v.toFixed(d));
const MB = 1e6;

it('the trails near a place', async () => {
  mkdirSync(OUT, { recursive: true });
  const w = await walkabilityWorld(SEED, { kept: true });
  const { graph } = w.built;
  const R = w.params.radius;
  const s = graph.settlements;
  (await nodeWalkWorkers(1, OUT)).dispose();
  const report: unknown[] = [];
  for (const name of AT) {
    const from = placeOf(w, name);
    const opened = { ...(await w.open(from, Number(env.ROADS ?? ROADS_ROUND))), key: w.key };
    const al = opened.alignments!;
    let tiles = 0;
    let tileMs = 0;
    const synth = opened.synth;
    const counted = Object.assign(Object.create(synth) as typeof synth, {
      generate: async (keys: Parameters<typeof synth.generate>[0]) => {
        const t = performance.now();
        const got = await synth.generate(keys);
        tiles += keys.length;
        tileMs += performance.now() - t;
        return got;
      },
    });
    // The small streams built, 224 bytes a segment: drawn tiles hold their numbers, so they stay.
    const streams = () => ((w.water?.source.streams?.held ?? 0) * 224) / MB;
    w.water?.trimStreams(0);
    const memory = () => {
      const { arrayBuffers, rss } = process.memoryUsage();
      return { arrays: num(arrayBuffers / MB), rss: num(rss / MB), streams: num(streams()) };
    };
    const before = memory();
    const peak = { arrays: before.arrays, rss: before.rss };
    const watch = setInterval(() => {
      const now = memory();
      peak.arrays = Math.max(peak.arrays, now.arrays);
      peak.rss = Math.max(peak.rss, now.rss);
    }, 50);
    const layer = trailLayerOf(
      { ...opened, synth: counted },
      { store: null, runner: () => new WalkWorkers(1) },
    )!;
    const t0 = performance.now();
    const at: number[] = [];
    layer.onLaid(() => at.push((performance.now() - t0) / 1000));
    layer.pace = 1;
    const peaks = layer.near(from);
    const askMs = performance.now() - t0;
    await layer.idle();
    clearInterval(watch);
    const { blocked } = layer.progress;
    const after = memory();
    const trails = layer.laid();
    layer.dispose();
    /** The roads, or the footpaths, that begin or end within 100 m of the trail's village. */
    const trailLinks = new Set(graph.peakTrails!.path);
    const linesAt = (net: WorldGraph['roads'] | WorldGraph['paths'], t: LaidTrail) => {
      const v = new Vec3d(...triple(s.points, t.settlement));
      return Array.from({ length: net.count }, (_, k) => k).filter(
        (k) =>
          !(net === graph.paths && trailLinks.has(k)) &&
          [net.offsets[k]!, net.offsets[k + 1]! - 1].some(
            (q) => new Vec3d(...triple(net.points, q)).distanceTo(v) * R < 100,
          ),
      ).length;
    };
    const how = trails.map((t) => ({
      ...lineOf(t, graph.features.names[t.peak]!),
      village: s.names[t.settlement],
      roadsThere: linesAt(graph.roads, t),
      pathsThere: linesAt(graph.paths, t),
      ...onRoads(t, al, R),
    }));
    for (const h of how) console.log(JSON.stringify(h));
    let same: boolean | null = null;
    if (env.EAGER !== '0') {
      const runner = new WalkWorkers(3);
      const only = peaks.map((p) => graph.peakTrails!.peak.indexOf(p)).sort((a, b) => a - b);
      const all = await layPeakTrails({
        graph,
        alignments: al,
        host: walkHostOf(opened),
        runner,
        only,
      });
      runner.dispose();
      const bytes = (list: readonly LaidTrail[]) =>
        JSON.stringify(
          list.map(({ jobMs: _j, fieldMs: _f, ...t }) => t),
          (_, v: unknown) =>
            ArrayBuffer.isView(v)
              ? Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64')
              : v,
        );
      same = bytes(all.trails) === bytes(trails);
    }
    const row = {
      place: name,
      peaks: peaks.map((p) => graph.features.names[p]),
      blocked,
      askMs: num(askMs),
      firstS: num(at[0] ?? 0),
      allS: num(at.at(-1) ?? 0),
      coreS: num(trails.reduce((n, t) => n + t.jobMs, 0) / 1000),
      tiles,
      tileS: num(tileMs / 1000),
      memory: { before, after, peak },
      sameAsEager: same,
      trails: how,
    };
    console.log(JSON.stringify({ ...row, trails: undefined }));
    report.push(row);
  }
  writeFileSync(join(OUT, `near-${SEED}.json`), JSON.stringify(report, null, 1));
}, 7_200_000);

const lineOf = (t: LaidTrail, peak: string) => ({
  peak,
  end: t.end,
  reason: t.reason,
  under: num(t.under),
  km: num(t.length / 1000, 2),
  climb: num(t.climb, 0),
  points: t.heights.length,
  notWalkable: t.fails.length,
  coreS: num(t.jobMs / 1000),
});

/**
 * How a trail lies to the roads and footpaths: how far off the nearest one it starts (m), the length
 * of it within a meter of one (joined), what of it runs beside one at 1 to 6 m (m), the times it
 * meets one's middle line, and the nearest tunnel mouth (m).
 */
function onRoads(t: LaidTrail, al: Alignments, R: number) {
  const n = t.heights.length;
  const at = (i: number) => new Vec3d(t.points[i * 3]!, t.points[i * 3 + 1]!, t.points[i * 3 + 2]!);
  const mid = at(n >> 1);
  const frame = new SettlementFrame([mid.x, mid.y, mid.z], R);
  const P = Array.from({ length: n }, (_, i) => frame.toPlane(...xyz(at(i))));
  const lo = [0, 1].map((a) => Math.min(...P.map((p) => p[a]!)) - 50);
  const hi = [0, 1].map((a) => Math.max(...P.map((p) => p[a]!)) + 50);
  const segs: { a: [number, number]; b: [number, number]; road: boolean }[] = [];
  const p = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    let last: [number, number] | null = null;
    for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
      const d = alignedPoint(al, k, i, p);
      const q = d.dot(mid) > 0.99 ? frame.toPlane(d.x, d.y, d.z) : null;
      const ground = al.structure[i] === STRUCTURE.Corridor;
      if (q && last && ground) {
        const near = [0, 1].every(
          (a) => Math.max(q[a]!, last![a]!) > lo[a]! && Math.min(q[a]!, last![a]!) < hi[a]!,
        );
        if (near) segs.push({ a: last, b: q, road: al.network[k] === NETWORK.Road });
      }
      last = q && ground ? q : null;
    }
  }
  let joined = 0;
  let beside = 0;
  let onRoad = 0;
  let meets = 0;
  let on = false;
  for (let i = 1; i < n; i++) {
    const [a, b] = [P[i - 1]!, P[i]!];
    const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let best = Infinity;
    let road = false;
    for (const s of segs) {
      const d = toSegment(m, s.a, s.b);
      if (d < best) {
        best = d;
        road = s.road;
      }
    }
    if (best < 1) {
      joined += len;
      if (road) onRoad += len;
    } else if (best < 6) beside += len;
    if (best < 1 && !on) meets++;
    on = best < 1;
  }
  let mouth = Infinity;
  for (const o of tunnelMouths(al)) {
    const d = alignedPoint(al, o.link, o.apex);
    if (d.dot(mid) < 0.99) continue;
    const q = frame.toPlane(d.x, d.y, d.z);
    for (let i = 1; i < n; i++) mouth = Math.min(mouth, toSegment(q, P[i - 1]!, P[i]!));
  }
  const start = Math.min(...segs.map((s) => toSegment(P[0]!, s.a, s.b)));
  return {
    startToLineM: start === Infinity ? null : num(start, 1),
    joinedM: num(joined, 0),
    ofItRoadM: num(onRoad, 0),
    besideM: num(beside, 0),
    meets,
    nearestMouthM: mouth === Infinity ? null : num(mouth, 0),
  };
}

const triple = (a: ArrayLike<number>, i: number): [number, number, number] => [
  a[i * 3]!,
  a[i * 3 + 1]!,
  a[i * 3 + 2]!,
];

const xyz = (d: Vec3d): [number, number, number] => [d.x, d.y, d.z];

function toSegment(
  p: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const [vx, vy] = [b[0] - a[0], b[1] - a[1]];
  const l2 = vx * vx + vy * vy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
}
