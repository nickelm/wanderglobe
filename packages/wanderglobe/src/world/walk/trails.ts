/**
 * The trails up the named peaks (WP-2.124): one line per pair of `WorldGraph.peakTrails`, from the
 * village to the highest place to stand at the peak (a top), else to a shoulder, at most 100 m
 * under it and within 1 km of it, else at the best place its search came to (short). What stopped
 * it is `slope` or `water` where every place on this side was looked at, and `effort` where the
 * search stopped at its count of places (`WIDE.most`): then there may be a way it did not come to.
 * One job per peak (`lay.ts`).
 *
 * The lines lie on the ground as `host` draws it and change nothing on it. Their order, their ends
 * and every point are the same on any number of workers: all limits are counts.
 */
import type { PeakTrails, WorldGraph } from '../graph/graph';
import type { Alignments } from '../networks/alignments';
import { WalkCancelled } from './build';
import type { WalkHost } from './build';
import { plainGround } from './ground';
import type { WalkRunner } from './jobs';
import type { Laid, LayAsk, TrailFail } from './lay';
import { LAY } from './lay';
import { byField, PEAK_TRAIL } from './trailField';
import type { TrailEnd } from './trailField';
import { NearLines, pairOf, tilesOf } from './trailPair';
import type { Pair } from './trailPair';

/** A trail as it was laid. */
export interface LaidTrail extends TrailEnd {
  /** The link in `WorldGraph.paths`, the peak in `features` and the village in `settlements`. */
  path: number;
  peak: number;
  settlement: number;
  /** The end under the highest ground within 60 m of the peak, and from it to the peak's point (m). */
  under: number;
  short: number;
  /** Along the line, the rises summed, and what of it is steeper than 45% (m). */
  length: number;
  climb: number;
  steep: number;
  /** Its turns of 90° and more at a radius under 1 m, where no wider one passed. */
  sharp: number;
  /** The places of the line, read every meter, that a walker does not pass. */
  fails: TrailFail[];
  /** The line: unit directions, the ground there (m), and per point whether the way on to the next
   * is a footpath (1) or a goat path (0). */
  points: Float64Array;
  heights: Float32Array;
  soft: Uint8Array;
  /** What it took: guides, pieces sought again, searches over the whole lattice, places read, and
   * the jobs' time (ms), the field's own with it. */
  tries: number;
  fixes: number;
  wides: number;
  reads: number;
  jobMs: number;
  fieldMs: number;
}

export interface PeakTrailsAsk {
  graph: WorldGraph;
  /** The roads and paths on the ground, which a trail joins, and the tunnels it keeps off. */
  alignments: Alignments | null;
  /** The world the lines are laid on, its edits with it. */
  host: WalkHost;
  runner: WalkRunner;
  /** The pairs asked for, by their place in `graph.peakTrails`; all by default. */
  only?: readonly number[];
  /** Asks the walkability field too for the peaks whose trail is short: a check, minutes each. */
  fields?: boolean;
  onProgress?: (done: number, total: number) => void;
  cancelled?: () => boolean;
}

export interface PeakTrailsStats {
  /** Wall time of the searches and of the fields, the synthesizer's and the jobs' time (ms). */
  layMs: number;
  fieldMs: number;
  gpuMs: number;
  jobMs: number;
  /** Trails laid along a guide, by the search over the whole lattice, and given to a field. */
  guide: number;
  wide: number;
  fields: number;
  tiles: number;
}

/**
 * Lays the trails of `graph.peakTrails` in the pairs' order; a pair with no place to stand at its
 * village or its peak is left out. Rejects with `WalkCancelled` once `cancelled` turns true.
 */
export async function layPeakTrails(
  o: PeakTrailsAsk,
): Promise<{ trails: LaidTrail[]; stats: PeakTrailsStats }> {
  const { graph, host, runner } = o;
  const pairs = graph.peakTrails;
  const stats: PeakTrailsStats = {
    layMs: 0,
    fieldMs: 0,
    gpuMs: 0,
    jobMs: 0,
    guide: 0,
    wide: 0,
    fields: 0,
    tiles: 0,
  };
  if (!pairs) return { trails: [], stats };
  const only = o.only ?? Array.from({ length: pairs.count }, (_, k) => k);
  const near = new NearLines(o.alignments);
  runner.world(host.data);
  const check = () => {
    if (o.cancelled?.()) throw new WalkCancelled();
  };
  let done = 0;
  const step = () => o.onProgress?.(++done, only.length);

  // One job waits beside those that run.
  let t0 = performance.now();
  const laid = new Map<number, LaidTrail>();
  const hard: { pair: Pair; first: Laid; ms: number }[] = [];
  const running = new Set<Promise<void>>();
  let failed: unknown = null;
  try {
    for (const k of only) {
      if (failed !== null) break;
      check();
      const pair = pairOf(graph, pairs, k, host.radius);
      const g0 = performance.now();
      const ask = await askOf(pair, host, near, check);
      stats.gpuMs += performance.now() - g0;
      stats.tiles += ask.ground.tiles.length;
      const job = runner
        .run({ kind: 'lay', ask })
        .then(({ result, ms }) => {
          stats.jobMs += ms;
          const how = howOf(result);
          if (result.found) {
            laid.set(k, trailOf(pairs, k, result, { ...how, jobMs: ms }));
            stats[result.by]++;
          }
          if (o.fields && (!result.found || how.end === 'short')) {
            hard.push({ pair, first: result, ms });
            return;
          }
          step();
        })
        .catch((err: unknown) => {
          failed ??= err;
        })
        .finally(() => running.delete(job));
      running.add(job);
      while (running.size > runner.size) await Promise.race(running);
    }
  } finally {
    await Promise.all(running);
  }
  if (failed !== null) throw failed instanceof Error ? failed : new Error('trails: a job failed');
  check();
  stats.layMs = performance.now() - t0;

  // The fields one after another: each one's jobs fill the workers.
  t0 = performance.now();
  hard.sort((a, b) => a.pair.k - b.pair.k);
  for (const { pair, first, ms } of hard) {
    const got = await byField(pair, first, o, near, check);
    const { line, end, by, reason } = got;
    stats.fields++;
    stats.gpuMs += got.gpuMs;
    stats.jobMs += got.jobMs;
    const jobMs = ms + got.jobMs;
    const had = laid.get(pair.k);
    const better = !had || end !== 'short' || line.under < had.under;
    const trail = better ? trailOf(pairs, pair.k, line, { end, by, reason, jobMs }) : had;
    Object.assign(trail, { jobMs, fieldMs: got.ms, reads: first.reads + got.reads });
    trail.tries = first.tries;
    trail.fixes = first.fixes;
    trail.wides = first.wides;
    laid.set(pair.k, trail);
    step();
  }
  stats.fieldMs = performance.now() - t0;
  const trails = only.flatMap((k) => laid.get(k) ?? []);
  return { trails, stats };
}

/** Where a laid line ends. */
function howOf({ under, short, by, reason }: Laid): TrailEnd {
  const top = under <= LAY.top && short <= LAY.endWithin + LAY.lattice;
  if (top) return { end: 'top', by, reason: null };
  const shoulder = under <= LAY.shoulder && short <= LAY.shoulderWithin;
  return { end: shoulder ? 'shoulder' : 'short', by, reason };
}

function trailOf(
  pairs: PeakTrails,
  k: number,
  line: Laid,
  how: TrailEnd & { jobMs: number },
): LaidTrail {
  const { points, heights, soft, length, climb, steep, sharp, fails, under, short } = line;
  const { tries, fixes, wides, reads } = line;
  return {
    path: pairs.path[k]!,
    peak: pairs.peak[k]!,
    settlement: pairs.settlement[k]!,
    ...how,
    ...{ under, short, length, climb, steep, sharp, fails },
    ...{ points, heights, soft, tries, fixes, wides, reads },
    fieldMs: 0,
  };
}

/** What a pair's job is asked. */
async function askOf(
  pair: Pair,
  host: WalkHost,
  near: NearLines,
  check: () => void,
): Promise<LayAsk> {
  const { a, b, frame } = pair;
  const room = Math.max(PEAK_TRAIL.leastRoom, PEAK_TRAIL.room * pair.distance);
  const box: LayAsk['box'] = [
    Math.min(a[0], b[0]) - room,
    Math.min(a[1], b[1]) - room,
    Math.max(a[0], b[0]) + room,
    Math.max(a[1], b[1]) + room,
  ];
  const tiles = await tilesOf(pair, box, host, check);
  const center: LayAsk['center'] = [frame.cx, frame.cy, frame.cz];
  return { ground: plainGround(host, tiles), center, box, from: a, to: b, ...near.of(frame, box) };
}
