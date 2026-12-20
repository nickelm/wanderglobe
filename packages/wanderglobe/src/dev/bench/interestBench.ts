/**
 * The interest metric on a benchmark path (P-039, section 7; WP-2.61), shared by the headless
 * runner (tools/terrainBench.preview.ts) and the browser's (browserBench.ts): the path's poses
 * every 5 m of travel make the route, each at the path's own eye; the features are the world
 * graph's records near it and what the detector finds on the drawn ground's data
 * (`TerrainRenderer.heightAt`, the finest resident tiles to level 6, and `groundAt`'s forest
 * and water). It runs after a path's last frame, outside the measured time, on the tiles the
 * run left resident; lookups where none is resident read 0 and are counted (`missing`).
 *
 * A path through a tunnel (a key's `floor`) has no metric: its eye is under the ground.
 */
import { Vec3d } from '../../core/vec3d';
import { localFrame } from '../../world/edits/frame';
import type { WorldGraph } from '../../world/graph/graph';
import {
  detectAlongRoutes,
  FeatureIndex,
  graphInterestFeatures,
  INTEREST,
  routeInterest,
  summarizeInterest,
} from '../../world/graph/interest';
import type {
  InterestCover,
  InterestGround,
  InterestSummary,
  RouteSample,
} from '../../world/graph/interest';
import { pathDuration, poseAt } from './path';
import type { BenchPath } from './path';

/** What the metric reads of the terrain: the scene's `TerrainRenderer` fits. */
export interface InterestTerrain {
  heightAt(dir: Readonly<Vec3d>): number | null;
  groundAt(dir: Readonly<Vec3d>): { forest: number; water: boolean } | null;
}

export interface BenchInterest {
  summary: InterestSummary;
  /** Each beat: meters along the path, seconds into it at the run, its kind. */
  beats: [number, number, string][];
  features: { records: number; detected: number };
  /** Lookups with no resident tile. */
  missing: number;
  /** What it took (ms). */
  ms: number;
}

/**
 * The path's route: a sample each `step` m the eye travels over the ground, facing the path's
 * heading, at the path's eye height; null for a path through a tunnel or one that stands.
 */
export function pathRoute(
  path: BenchPath,
  radius: number,
  step = INTEREST.step,
): RouteSample[] | null {
  if (path.keys.some((k) => k.floor !== undefined)) return null;
  const out: RouteSample[] = [];
  const duration = pathDuration(path);
  const dt = 0.02;
  let along = 0;
  let next = 0;
  let prev: Vec3d | null = null;
  for (let t = 0; t <= duration + 1e-9; t += dt) {
    const pose = poseAt(path, Math.min(t, duration));
    if (prev) along += Math.acos(Math.max(-1, Math.min(1, prev.dot(pose.dir)))) * radius;
    prev = pose.dir;
    if (along + 1e-9 < next) continue;
    const { east, north } = localFrame(pose.dir);
    const forward = north
      .clone()
      .scale(Math.cos(pose.heading))
      .addScaled(east, Math.sin(pose.heading))
      .normalize();
    out.push({ point: pose.dir.clone(), forward, along: next, eye: pose.height });
    next += step;
  }
  return out.length > 1 ? out : null;
}

/** The interest metric along a path, on the terrain as resident. */
export function benchInterest(
  path: BenchPath,
  terrain: InterestTerrain,
  graph: WorldGraph | null,
  radius: number,
  /** Heights where no tile is resident (the global grid and the edits); else 0, counted. */
  fallback?: (dir: Readonly<Vec3d>) => number,
): BenchInterest | null {
  const t0 = performance.now();
  const route = pathRoute(path, radius);
  if (!route) return null;
  let missing = 0;
  const ground: InterestGround = {
    height(d) {
      const h = terrain.heightAt(d);
      if (h !== null) return h;
      missing++;
      return fallback ? fallback(d) : 0;
    },
    canopy(d) {
      const g = terrain.groundAt(d);
      return g ? INTEREST.canopy * Math.min(1, Math.max(0, (g.forest - 0.3) / 0.4)) : 0;
    },
  };
  const cover: InterestCover = {
    forest: (d) => terrain.groundAt(d)?.forest ?? 0,
    water: (d) => terrain.groundAt(d)?.water ?? false,
  };
  const pts = route.filter((s) => s.along % 250 < INTEREST.step).map((s) => s.point);
  const near = (p: Readonly<Vec3d>, reach: number) => {
    const c = Math.cos(reach / radius);
    return pts.some((q) => q.dot(p) >= c);
  };
  const records = graph ? graphInterestFeatures(graph, ground, near) : [];
  const detected = detectAlongRoutes([route], ground, radius, cover, records);
  const features = [...records, ...detected];
  const r = routeInterest(route, features, ground, radius, {
    index: new FeatureIndex(features, radius),
  });
  return {
    summary: summarizeInterest([r]),
    beats: r.beats.map((b) => [Math.round(b.along), Math.round(b.t * 10) / 10, b.kind]),
    features: { records: records.length, detected: detected.length },
    missing,
    ms: Math.round(performance.now() - t0),
  };
}

/** A table row's cells: beats, G50, G90, Gmax, Q (excused), coverage, kinds. */
export function interestRow(name: string, i: BenchInterest | null): string {
  if (!i) return `| ${name} | — | — | — | — | — | — | — | — |`;
  const s = i.summary;
  const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
  const pct = (x: number) => `${(100 * x).toFixed(0)}%`;
  const kinds = Object.entries(s.kinds)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  return (
    `| ${name} | ${(s.length / 1000).toFixed(2)} km | ${s.beats} | ${f(s.g50)} | ${f(s.g90)} | ${f(s.gmax)} | ` +
    `${pct(s.quietExcused)} | ${pct(s.coverage)} | ${kinds || '—'} |`
  );
}

export const INTEREST_TABLE_HEAD = [
  '| path | route | beats | G50 s | G90 s | Gmax s | Q | coverage | beats by kind |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
];
