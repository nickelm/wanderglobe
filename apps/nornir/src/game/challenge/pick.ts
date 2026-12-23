/**
 * The stand-in choice of a village and a peak (WP-2.125a): D-695's rules that need no walkability
 * field. It looks at the graph and the coarse ground first, and at the fine ground (48 m a sample)
 * for the best pairs only.
 *
 * - **The village** is a village or a hamlet in a mild biome, on gentle ground, near a river, scored
 *   by its coziness times its peak's score.
 * - **The peak** is a named peak, else a height with 150 m of prominence: 4 to 12 km off, 500 to
 *   2,000 m up, seen from the village's middle, against the sky.
 * - **Every seed has one.** Where nothing fits, the bands widen twice; then it is the highest ground
 *   in sight of the coziest village. `rule` says which fired.
 *
 * What it cannot promise: that a way leads up. It prefers tops with a gentle flank
 * (`gentlestApproach`), and WP-2.125b proves the route. The same world gives the same choice: ties
 * go by the graph's order, and the one draw, an unnamed height's name, is from
 * `rng(seed, "nornir-challenge")`.
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { budgetOf, runTime } from './clock';
import {
  drawnTop,
  gentlestApproach,
  meanSlope,
  patchOf,
  prominentTops,
  summitBy,
  topPlaces,
} from './heights';
import { CHALLENGE } from './numbers';
import type { ChallengeBands } from './numbers';
import { greatWay, onSkyline, sightTop, skylineWay } from './sight';
import type {
  ChallengePick,
  ChallengeRule,
  ChallengeWorld,
  HeightAt,
  Picked,
  Triple,
} from './types';

/** The graph's code of a peak (`FeatureKind.Peak`), which the contract does not export by name. */
const PEAK = 9;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const DEG = Math.PI / 180;

/** A village that may be the start, by the graph and the coarse ground. */
interface Village {
  index: number;
  at: Vec3d;
  biome: number;
  river: number;
  /** Its comfort, 0 to 1. */
  cozy: number;
}

/** A height that may be the goal: its feature in the graph, −1 for an unnamed one. */
interface Top {
  feature: number;
  at: Vec3d;
  height: number;
  prominence: number;
}

interface Pair {
  village: Village;
  top: Top;
  score: number;
}

const point = (a: ArrayLike<number>, i: number) =>
  new Vec3d(a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!);
const triple = (v: Readonly<Vec3d>): Triple => [v.x, v.y, v.z];

/** The villages one rule lets start, coziest first. */
function villagesOf(w: ChallengeWorld, bands: ChallengeBands, any = false): Village[] {
  const s = w.graph.settlements;
  const V = CHALLENGE.village;
  const out: Village[] = [];
  for (let i = 0; i < s.population.length; i++) {
    if (!any && s.population[i]! >= V.most) continue;
    const biome = w.biome(i);
    const mild = V.mild.get(biome) ?? (any ? 0.3 : 0);
    if (mild === 0) continue;
    const at = point(s.points, i);
    const river = w.river(at, bands.river);
    if (!any && river > bands.river) continue;
    const near = 1 - 0.5 * Math.min(1, river / bands.river);
    const people = s.population[i]! >= V.hamlet ? 1 : 0.8;
    // A light wood about the village, neither bare nor buried.
    const wood = 1 - 0.3 * clamp01(Math.abs(w.forest(at) - 0.35) / 0.5);
    out.push({ index: i, at, biome, river, cozy: mild * near * people * wood });
  }
  return out.sort((a, b) => b.cozy - a.cozy || a.index - b.index);
}

function namedTops(w: ChallengeWorld): Top[] {
  const f = w.graph.features;
  const out: Top[] = [];
  for (let i = 0; i < f.count; i++)
    if (f.kind[i] === PEAK)
      out.push({
        feature: i,
        at: point(f.anchor, i),
        height: f.height[i]!,
        prominence: f.measure[i]!,
      });
  return out;
}

const within = (x: number, [a, b]: readonly [number, number], slack = 0) =>
  x >= a - slack && x <= b + slack;
/** The distance between two unit directions (m). */
const apart = (a: Readonly<Vec3d>, b: Readonly<Vec3d>, radius: number) =>
  2 * radius * Math.asin(Math.min(1, a.distanceTo(b) / 2));

/** How good a goal looks before the fine ground is read: how high it stands, and its prominence. */
const promise = (climb: number, distance: number, prominence: number) =>
  Math.sqrt(clamp01(Math.atan2(climb, distance) / (9 * DEG))) *
  (0.6 + 0.4 * clamp01(prominence / 800));

/** Every village with every named peak in the bands, best first, by the coarse ground. */
function namedPairs(w: ChallengeWorld, bands: ChallengeBands, tops: readonly Top[]): Pair[] {
  const out: Pair[] = [];
  for (const village of villagesOf(w, bands)) {
    const base = w.coarse(village.at);
    for (const top of tops) {
      if (village.at.dot(top.at) < 0.99) continue;
      const distance = apart(village.at, top.at, w.radius);
      if (!within(distance, bands.distance)) continue;
      const climb = top.height - base;
      if (!within(climb, bands.climb, 200)) continue;
      out.push({ village, top, score: village.cozy * promise(climb, distance, top.prominence) });
    }
  }
  return out.sort(
    (a, b) =>
      b.score - a.score || a.village.index - b.village.index || a.top.feature - b.top.feature,
  );
}

/** The fine heights of the square round a village as far as the bands go. */
async function around(w: ChallengeWorld, at: Readonly<Vec3d>, reach: number) {
  const step = CHALLENGE.peak.step;
  const k = Math.ceil(reach / step);
  const places = patchOf(at, k, step, w.radius);
  const fine = await w.fine(places);
  return { n: 2 * k + 1, places, heights: places.map(fine), fine };
}

/**
 * The villages with high ground about them on the coarse grid, coziest first. The others have no
 * unnamed height either: looking on the fine ground would only cost time.
 */
function hopefulVillages(w: ChallengeWorld, bands: ChallengeBands): Village[] {
  const [least, most] = bands.distance;
  return villagesOf(w, bands).filter((v) => {
    const base = w.coarse(v.at);
    for (let s = least; s <= most; s += 1000)
      for (let h = 0; h < 24; h++) {
        const at = offsetPoint(v.at, (h / 24) * 2 * Math.PI, s, 0, w.radius);
        if (w.coarse(at) - base >= 0.6 * bands.climb[0]) return true;
      }
    return false;
  });
}

/** These villages with the unnamed heights about them, best first. */
async function unnamedPairs(
  w: ChallengeWorld,
  bands: ChallengeBands,
  villages: readonly Village[],
): Promise<Pair[]> {
  const [, most] = bands.distance;
  const out: Pair[] = [];
  for (const village of villages) {
    const { n, places, heights, fine } = await around(w, village.at, most);
    const base = fine(village.at);
    for (const t of prominentTops(heights, n, CHALLENGE.peak.prominence)) {
      const at = places[t.at]!;
      const height = heights[t.at]!;
      const distance = apart(village.at, at, w.radius);
      if (!within(distance, bands.distance) || !within(height - base, bands.climb)) continue;
      const top = { feature: -1, at, height, prominence: t.prominence };
      const score = village.cozy * promise(height - base, distance, t.prominence);
      out.push({ village, top, score });
    }
  }
  return out.sort(
    (a, b) => b.score - a.score || a.village.index - b.village.index || b.top.height - a.top.height,
  );
}

/** A pair measured on the fine ground, whether or not a rule takes it. */
interface Measured {
  pair: Pair;
  score: number;
  slope: number;
  distance: number;
  climb: number;
  estimate: number;
  sea: number;
  angle: number;
  overHorizon: number;
  inSight: boolean;
  approach: number;
  /** Looks for the skyline; the last question, since it asks for far ground. */
  skyline(): Promise<boolean>;
}

async function measure(w: ChallengeWorld, rough: Pair, highest: number): Promise<Measured> {
  const { radius } = w;
  const { step, eye: tall } = CHALLENGE.sight;
  const reach = CHALLENGE.peak.top;
  const mountain = await w.fine(patchOf(rough.top.at, 1, reach + step, radius));
  const top = { ...rough.top, at: summitBy(rough.top.at, mountain, reach, radius) };
  const { village } = rough;
  const pair = { ...rough, top };
  const way = greatWay(village.at, top.at, radius);
  const n = Math.max(1, Math.ceil(way.length / step));
  const line = Array.from({ length: n + 1 }, (_, i) => way.at((i / n) * way.length));
  const about = CHALLENGE.village.slopeReach + step;
  const flank = CHALLENGE.approach.reach;
  const fine = await w.fine([
    ...line,
    ...patchOf(village.at, 1, about, radius),
    ...patchOf(top.at, 1, flank, radius),
  ]);
  const heights = line.map(fine);
  const height = heights[n]!;
  const sight = sightTop(village.at, top.at, height, fine, radius);
  const slope = meanSlope(village.at, fine, radius);
  const approach = gentlestApproach(top.at, fine, radius);
  const estimate = CHALLENGE.clock.detour * runTime(heights, way.length / n);
  // A flank under 30° is as good as any; from 45° on no straight way leads up.
  const flankScore = 1 - 0.7 * clamp01((approach - 30 * DEG) / (15 * DEG));
  const seen = 0.5 + 0.5 * clamp01(sight.overHorizon / (6 * DEG));
  const named = top.feature >= 0 ? 1 : 0.9;
  return {
    pair,
    score: pair.score * (1 - 0.4 * clamp01(slope / (18 * DEG))) * flankScore * seen * named,
    slope,
    distance: way.length,
    climb: height - heights[0]!,
    estimate,
    sea: heights.filter((h) => h <= 0).length / heights.length,
    angle: sight.angle,
    overHorizon: sight.overHorizon,
    inSight: sight.inSight,
    approach,
    skyline: async () => {
      const eye = heights[0]! + tall;
      const behind = skylineWay(village.at, top.at, height, eye, highest, radius);
      const far = await w.fine(behind.map((b) => b.at));
      return onSkyline(village.at, top.at, height, eye, behind, far, radius);
    },
  };
}

const fits = (m: Measured, b: ChallengeBands, strict: boolean) =>
  within(m.distance, b.distance) &&
  within(m.climb, b.climb) &&
  m.slope <= b.slope &&
  m.sea <= CHALLENGE.water &&
  m.inSight &&
  m.overHorizon >= b.overHorizon &&
  (!strict || m.estimate <= CHALLENGE.clock.longest);

const KINDS = ['Crag', 'Tor', 'Fell', 'Pike', 'Height'];

/** Turns the choice into a challenge: the drawn top, the names, the clock. */
async function finish(
  w: ChallengeWorld,
  m: Measured,
  rule: ChallengeRule,
  onSky: boolean,
  looked: number,
): Promise<Picked> {
  const { village, top } = m.pair;
  const s = w.graph.settlements;
  const people = s.population[village.index]!;
  const name = s.names[village.index]!;
  const drawn: HeightAt = await w.drawn([village.at, ...topPlaces(top.at, w.radius)]);
  const summit = drawnTop(top.at, drawn, w.radius);
  const height = drawn(village.at);
  const kind = rng(w.seed, 'nornir-challenge').fork('name');
  return {
    challenge: {
      rule,
      village: {
        settlement: village.index,
        name,
        kind:
          people >= CHALLENGE.village.most
            ? 'town'
            : people >= CHALLENGE.village.hamlet
              ? 'village'
              : 'hamlet',
        spot: triple(village.at),
        height,
      },
      peak: {
        feature: top.feature,
        name:
          top.feature >= 0
            ? w.graph.features.names[top.feature]!
            : `${name} ${KINDS[kind.int(KINDS.length)]!}`,
        spot: triple(summit.at),
        height: summit.height,
      },
      distance: apart(village.at, summit.at, w.radius),
      climb: summit.height - height,
      estimate: m.estimate,
      budget: budgetOf(m.estimate),
    },
    facts: {
      biome: village.biome,
      slope: m.slope,
      river: village.river,
      angle: m.angle,
      overHorizon: m.overHorizon,
      inSight: m.inSight,
      onSkyline: onSky,
      approach: m.approach,
      looked,
    },
  };
}

/** The stand-in choice; WP-2.125b's generator takes its place. */
export const pickChallenge: ChallengePick = async (w) => {
  const tops = namedTops(w);
  // No ground stands higher than the highest named peak by much: where the skyline's ray may end.
  const highest = tops.reduce((h, t) => Math.max(h, t.height), 3000) + 300;
  let looked = 0;
  const NAMES = ['named', 'wider named', 'widest named'] as const;
  const UNNAMED = ['unnamed', 'wider unnamed', 'widest unnamed'] as const;
  for (const [k, bands] of CHALLENGE.bands.entries()) {
    let hopeful: Village[] | null = null;
    for (let round = 0; round <= CHALLENGE.rounds; round++) {
      const rule = round === 0 ? NAMES[k]! : UNNAMED[k]!;
      let pairs: Pair[];
      if (round === 0) pairs = namedPairs(w, bands, tops);
      else {
        hopeful ??= hopefulVillages(w, bands);
        const from = (round - 1) * CHALLENGE.cozy;
        if (from >= hopeful.length) break;
        pairs = await unnamedPairs(w, bands, hopeful.slice(from, from + CHALLENGE.cozy));
      }
      const good: Measured[] = [];
      for (const pair of pairs.slice(0, CHALLENGE.tries)) {
        looked++;
        const m = await measure(w, pair, highest);
        if (!fits(m, bands, k === 0) || !(await m.skyline())) continue;
        good.push(m);
        if (good.length >= CHALLENGE.enough) break;
      }
      // The first of the best: the pairs came in the order of their promise.
      good.sort((a, b) => b.score - a.score);
      if (good[0]) return finish(w, good[0], rule, true, looked);
    }
  }
  return lastResort(w, highest, looked);
};

/**
 * No band gave one: the highest ground the coziest village sees within the widest distances; of the
 * eight coziest the first that sees any 50 m over itself; else the highest near the first.
 */
async function lastResort(w: ChallengeWorld, highest: number, looked: number): Promise<Picked> {
  const bands = CHALLENGE.bands[CHALLENGE.bands.length - 1]!;
  const mild = villagesOf(w, { ...bands, river: Infinity });
  const villages = mild.length ? mild : villagesOf(w, { ...bands, river: Infinity }, true);
  if (!villages.length)
    throw new Error('The world has no settlement for a challenge to start from');
  let spare: Pair | null = null;
  for (const village of villages.slice(0, CHALLENGE.cozy)) {
    const { places, heights, fine } = await around(w, village.at, bands.distance[1]);
    const base = fine(village.at);
    const order = places
      .map((at, i) => ({ at, height: heights[i]!, distance: apart(village.at, at, w.radius) }))
      .filter((p) => within(p.distance, bands.distance) && p.height > 0)
      .sort((a, b) => b.height - a.height);
    for (const [i, p] of order.entries()) {
      const top = { feature: -1, at: p.at, height: p.height, prominence: 0 };
      const pair = { village, top, score: village.cozy };
      if (i === 0) spare ??= pair;
      if (p.height < base + 50) break;
      if (!sightTop(village.at, p.at, p.height, fine, w.radius).inSight) continue;
      const m = await measure(w, pair, highest);
      return finish(w, m, 'highest in sight', await m.skyline(), looked + 1);
    }
  }
  // An island too small for any ground that far: the village's own ground is the goal.
  const v = villages[0]!;
  const at = offsetPoint(v.at, 0, CHALLENGE.peak.step, 0, w.radius);
  const top = { feature: -1, at, height: w.coarse(at), prominence: 0 };
  const m = await measure(w, spare ?? { village: v, top, score: v.cozy }, highest);
  return finish(w, m, 'highest', false, looked + 1);
}
