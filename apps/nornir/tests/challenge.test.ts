/**
 * The challenge without a page (WP-2.125a): the choice of a village and a peak by D-695's rules on
 * made ground, the clock (D-696), the attempt's ways to end, and what a save keeps (D-712).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { defaultEpoch, latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { Biome, horizonDip, sunAngle, WorldEvents } from '@nickelm/wanderglobe/query';
import {
  Attempt,
  attemptTimes,
  bearingTo,
  budgetOf,
  CHALLENGE,
  pickChallenge,
  readChallenge,
  runTime,
  spotOf,
  villageEye,
} from '../src/game/challenge';
import type { Challenge, ChallengeRecord, ChallengeWorld } from '../src/game/challenge';
import { drawnTop, prominentTops, summitBy } from '../src/game/challenge/heights';
import { defaultGameState, readGameState } from '../src/game/save';

const R = 500_000;
const DEG = Math.PI / 180;
const MIN = 60;
const DAY = DEFAULT_PLANET_PARAMS.solarDay;
const orbit = DEFAULT_PLANET_PARAMS;
const calendar = defaultEpoch(new Vec3d(0, 0.6, 0.8), orbit);
const sun = () => new WorldEvents({ radius: R, orbit, calendar });

/** A cone on the plain: its top at `at`, `height` m over the plain, its foot `foot` m out. */
interface Hill {
  at: Vec3d;
  height: number;
  foot: number;
  name?: string;
}
interface Home {
  at: Vec3d;
  people?: number;
  biome?: number;
  river?: number;
}

const PLAIN = 100;
const HOME = latLonToDirection(20 * DEG, 30 * DEG);
const from = (heading: number, m: number, p = HOME) => offsetPoint(p, heading * DEG, m, 0, R);

/** A world of a plain, hills and homes; `sea` drowns the ground where it says so. */
function madeWorld(
  homes: Home[],
  hills: Hill[],
  sea: (d: Readonly<Vec3d>) => boolean = () => false,
  seed = 7,
): ChallengeWorld & { asked: number } {
  const height = (d: Readonly<Vec3d>) => {
    if (sea(d)) return 0;
    let h = PLAIN;
    for (const m of hills) {
      const s = 2 * R * Math.asin(Math.min(1, d.distanceTo(m.at) / 2));
      h = Math.max(h, PLAIN + m.height * (1 - s / m.foot));
    }
    return h;
  };
  const named = hills.filter((h) => h.name);
  const xyz = (list: Vec3d[]) => Float64Array.from(list.flatMap((p) => [p.x, p.y, p.z]));
  const graph = {
    settlements: {
      points: xyz(homes.map((h) => h.at)),
      population: Float32Array.from(homes.map((h) => h.people ?? 400)),
      names: homes.map((_, i) => `Home ${i}`),
    },
    features: {
      count: named.length,
      kind: Uint8Array.from(named.map(() => 9)),
      anchor: xyz(named.map((h) => h.at)),
      height: Float32Array.from(named.map((h) => PLAIN + h.height)),
      measure: Float32Array.from(named.map((h) => h.height)),
      names: named.map((h) => h.name),
    },
  } as unknown as WorldGraph;
  const world = {
    seed,
    radius: R,
    graph,
    asked: 0,
    coarse: height,
    biome: (i: number) => homes[i]!.biome ?? Biome.TemperateForest,
    forest: () => 0.35,
    river: (d: Readonly<Vec3d>, reach: number) => {
      const own = homes.find((h) => h.at.distanceTo(d) < 1e-9)?.river ?? 300;
      return own <= reach ? own : Infinity;
    },
    fine: (places: readonly Readonly<Vec3d>[]) => {
      world.asked += places.length;
      return Promise.resolve(height);
    },
    drawn: () => Promise.resolve(height),
  };
  return world;
}

describe('the choice (D-695)', () => {
  const peak = { at: from(60, 7000), height: 1000, foot: 3000, name: 'Mount Tall' };

  it('takes a named peak in the bands, and the same one twice', async () => {
    const make = () => madeWorld([{ at: HOME }], [peak, { ...peak, at: from(200, 9000) }]);
    const a = await pickChallenge(make());
    expect(a.challenge.rule).toBe('named');
    expect(a.challenge.peak.name).toBe('Mount Tall');
    expect(a.challenge.village.name).toBe('Home 0');
    expect(a.challenge.distance).toBeCloseTo(7000, -1);
    expect(a.challenge.climb).toBeCloseTo(1000, -1);
    expect(a.facts.inSight && a.facts.onSkyline).toBe(true);
    expect(await pickChallenge(make())).toEqual(a);
  });

  it('starts in no town, in no harsh biome, on no steep ground and far from no river', async () => {
    const steep = from(10, 60_000);
    const homes = [
      { at: HOME, people: 5000 },
      { at: from(90, 40_000), biome: Biome.HotDesert },
      { at: from(270, 40_000), river: 9000 },
      { at: steep },
      { at: from(180, 40_000) },
    ];
    // Each home has a peak 6 km east of it; the steep one stands on a flank of its own as well.
    const hills = homes.map((h, i) => ({
      at: from(90, 6000, h.at),
      height: 900,
      foot: 2500,
      name: `Peak ${i}`,
    }));
    const flank = { at: from(270, 1200, steep), height: 700, foot: 2600 };
    const { challenge } = await pickChallenge(madeWorld(homes, [...hills, flank]));
    expect(challenge.village.name).toBe('Home 4');
    expect(challenge.peak.name).toBe('Peak 4');
  });

  it('passes over a peak behind a nearer hill, and one against a higher mountain', async () => {
    const hidden = { at: from(0, 9000), height: 700, foot: 2500, name: 'Hidden' };
    const screen = { at: from(0, 3000), height: 400, foot: 1200 };
    const low = { at: from(120, 7000), height: 700, foot: 2000, name: 'Low' };
    const wall = { at: from(120, 14_500), height: 2600, foot: 5000 };
    const open = { at: from(240, 9000), height: 600, foot: 2500, name: 'Open' };
    const w = madeWorld([{ at: HOME }], [hidden, screen, low, wall, open]);
    const { challenge } = await pickChallenge(w);
    expect(challenge.peak.name).toBe('Open');
    expect(challenge.rule).toBe('named');
  });

  it('takes an unnamed height where no peak has a name, and names it for the village', async () => {
    const hill = { at: from(60, 6000), height: 700, foot: 2500 };
    const { challenge } = await pickChallenge(madeWorld([{ at: HOME }], [hill]));
    expect(challenge.rule).toBe('unnamed');
    expect(challenge.peak.feature).toBe(-1);
    expect(challenge.peak.name).toMatch(/^Home 0 \w+$/);
    const off = spotOf(challenge.peak.spot).distanceTo(hill.at) * R;
    expect(off).toBeLessThan(160);
  });

  it('widens the bands once and twice, and says so', async () => {
    const at = (distance: number, height: number) =>
      pickChallenge(
        madeWorld([{ at: HOME }], [{ at: from(60, distance), height, foot: 2500, name: 'P' }]),
      ).then((p) => p.challenge.rule);
    expect(await at(8000, 420)).toBe('wider named');
    expect(await at(8000, 260)).toBe('widest named');
  });

  it('falls back to the highest ground in sight, and on flat land to the highest', async () => {
    const mound = { at: from(60, 5000), height: 90, foot: 1500 };
    const a = await pickChallenge(madeWorld([{ at: HOME }], [mound]));
    expect(a.challenge.rule).toBe('highest in sight');
    expect(a.challenge.climb).toBeGreaterThan(60);
    const flat = await pickChallenge(
      madeWorld([{ at: HOME, people: 5000, biome: Biome.Tundra }], []),
    );
    expect(flat.challenge.rule).toBe('highest');
    expect(flat.challenge.village.kind).toBe('town');
    expect(flat.challenge.budget).toBeGreaterThanOrEqual(CHALLENGE.clock.least);
    // An island no wider than its village.
    const alone = await pickChallenge(
      madeWorld([{ at: HOME }], [], (d) => d.distanceTo(HOME) * R > 600),
    );
    expect(alone.challenge.rule).toBe('highest');
    expect(Number.isFinite(alone.challenge.budget)).toBe(true);
  });

  it('takes no peak across the sea', async () => {
    const isle = { at: from(60, 8000), height: 900, foot: 2500, name: 'Isle' };
    const near = { at: from(240, 5000), height: 550, foot: 2000, name: 'Near' };
    const strait = (d: Readonly<Vec3d>) => {
      const s = d.distanceTo(HOME) * R;
      return s > 2000 && s < 5000 && Math.abs(bearingTo(HOME, d) - 60 * DEG) < 0.6;
    };
    const { challenge } = await pickChallenge(madeWorld([{ at: HOME }], [isle, near], strait));
    expect(challenge.peak.name).toBe('Near');
  });
});

describe('heights', () => {
  it('finds tops by prominence, and none on a slope that leaves the patch', () => {
    const n = 21;
    const h = new Float64Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const cone = (cx: number, cy: number, top: number) =>
          Math.max(0, top - 60 * Math.hypot(x - cx, y - cy));
        h[y * n + x] = Math.max(cone(6, 10, 400), cone(13, 10, 300), x === 20 ? 900 : 0);
      }
    const tops = prominentTops(h, n, 120);
    expect(tops.map((t) => t.at)).toEqual([10 * n + 6, 10 * n + 13]);
    // The two cones meet half way: the lower stands over the saddle only.
    expect(tops[1]!.prominence).toBeLessThan(tops[0]!.prominence);
    expect(prominentTops(h, n, 250).map((t) => t.at)).toEqual([10 * n + 6]);
  });

  it('goes up from a peak’s place to the mountain’s top, but not to the next mountain’s', () => {
    const top = from(45, 400);
    const other = from(45, 1500);
    const cone = (d: Readonly<Vec3d>, c: Vec3d, h: number) => h - d.distanceTo(c) * R * 0.5;
    const ground = (d: Readonly<Vec3d>) => Math.max(cone(d, top, 800), cone(d, other, 1100));
    expect(summitBy(HOME, ground, 600, R).distanceTo(top) * R).toBeLessThan(17);
  });

  it('moves to the drawn top where the peak’s place lies beside it', () => {
    const top = from(45, 55);
    const ground = (d: Readonly<Vec3d>) => 800 - d.distanceTo(top) * R * 0.5;
    const found = drawnTop(HOME, ground, R);
    expect(found.at.distanceTo(top) * R).toBeLessThan(1.5);
    expect(found.height).toBeGreaterThan(799);
  });
});

/** A challenge in hand: a village at the plain's level and a peak 5 km off. */
const challengeAt = (village: Vec3d, estimate = 20 * MIN): Challenge => {
  const top = offsetPoint(village, 60 * DEG, 5000, 0, R);
  return {
    rule: 'named',
    village: {
      settlement: 0,
      name: 'Home',
      kind: 'village',
      spot: [village.x, village.y, village.z],
      height: PLAIN,
    },
    peak: { feature: 0, name: 'Tall', spot: [top.x, top.y, top.z], height: 900 },
    distance: 5000,
    climb: 800,
    estimate,
    budget: budgetOf(estimate),
  };
};

describe('the clock (D-696)', () => {
  it('estimates a run by the character’s own speed, slower uphill', () => {
    expect(runTime([0, 0, 0], 90)).toBeCloseTo(20, 6);
    expect(runTime([20, 10, 0], 90)).toBeCloseTo(20, 6);
    expect(runTime([0, 30, 60], 90)).toBeGreaterThan(40);
  });

  it('gives 1.6 times the estimate and five minutes, from 25 to 60', () => {
    expect(budgetOf(20 * MIN)).toBeCloseTo(37 * MIN, 6);
    expect(budgetOf(5 * MIN)).toBe(25 * MIN);
    expect(budgetOf(50 * MIN)).toBe(60 * MIN);
  });

  it('sets nightfall with the sun 6° under the apparent horizon at the village', () => {
    const c = challengeAt(HOME);
    const { start, nightfall } = attemptTimes(sun(), villageEye(c), c.budget, 2 * DAY);
    expect(nightfall - start).toBeCloseTo(c.budget, 3);
    expect(start).toBeGreaterThanOrEqual(2 * DAY);
    expect(nightfall).toBeLessThan(3 * DAY + c.budget);
    expect(sunAngle(nightfall, villageEye(c), R, orbit, calendar) / DEG).toBeCloseTo(-6, 3);
  });

  it('takes the first day that has a nightfall, where summer has none', () => {
    const north = latLonToDirection(75 * DEG, 0);
    const c = challengeAt(north);
    const eye = villageEye(c);
    // A day of the year on which the sun stays over −6° there.
    const s = sun();
    let after = 0;
    for (let day = 0; day < 365 && after === 0; day++) {
      const next = s.next('night', day * DAY, eye);
      const light = s.phase(day * DAY, eye) !== 'night';
      if (light && (next === null || next > (day + 30) * DAY)) after = day * DAY;
    }
    expect(after).toBeGreaterThan(0);
    const { start, nightfall } = attemptTimes(s, eye, c.budget, after);
    expect(nightfall).toBeGreaterThan(after + 30 * DAY);
    expect(nightfall - start).toBeCloseTo(c.budget, 3);
    for (let t = after; t < nightfall - 60; t += DAY / 48)
      expect(s.phase(t, eye)).not.toBe('night');
  });

  it('starts in daylight where the polar night leaves a day shorter than the attempt', () => {
    const eye = villageEye(challengeAt(latLonToDirection(75 * DEG, 0)));
    const s = sun();
    for (let day = 0; day < 365; day += 5) {
      const { start, nightfall } = attemptTimes(s, eye, 60 * MIN, day * DAY);
      expect(s.phase(start, eye)).not.toBe('night');
      expect(nightfall - start).toBeCloseTo(60 * MIN, 3);
    }
  });
});

describe('the attempt (D-694, D-696)', () => {
  const c = challengeAt(HOME);
  const top = spotOf(c.peak.spot);
  const begin = () => Attempt.begin(c, sun(), R, 2 * DAY);
  const at = (spot: Vec3d, feet: number, dead = false) => ({ spot, feet, eye: 1.62, dead });

  it('succeeds within 15 m across and 5 m up or down of the top, and not beyond', () => {
    const off = (across: number, up: number) => {
      const a = begin();
      return a.step(a.record.start + 60, at(offsetPoint(top, 1, across, 0, R), 900 + up));
    };
    expect(off(14.9, 0)).toBe(true);
    expect(off(15.1, 0)).toBe(false);
    expect(off(0, -4.9)).toBe(true);
    expect(off(0, 4.9)).toBe(true);
    expect(off(0, -5.1)).toBe(false);
    expect(off(0, 5.1)).toBe(false);
  });

  it('keeps the best time and the count', () => {
    const a = begin();
    a.step(a.record.start + 1800, at(top, 900));
    expect(a.record).toMatchObject({ status: 'reached', attempt: 1, best: 1800 });
    expect(a.took).toBe(1800);
    expect(a.step(a.record.start + 1900, at(top, 900))).toBe(false);
    a.next();
    expect(a.record).toMatchObject({ status: 'open', attempt: 2, best: 1800 });
    a.step(a.record.start + 2000, at(top, 900));
    expect(a.record.best).toBe(1800);
    a.next();
    a.step(a.record.start + 1500, at(top, 900));
    expect(a.record).toMatchObject({ attempt: 3, best: 1500 });
  });

  it('fails at nightfall where the player stands: later at the top than in the village', () => {
    const night = (spot: Vec3d, feet: number) => {
      const a = begin();
      let t = a.record.nightfall - 300;
      while (!a.step(t, at(spot, feet))) t += 1;
      expect(a.record).toMatchObject({ status: 'failed', cause: 'nightfall' });
      const eye = { dir: spot, height: feet + 1.62 };
      expect(sunAngle(t, eye, R, orbit, calendar) / DEG).toBeCloseTo(-6, 1);
      return t - a.record.nightfall;
    };
    expect(Math.abs(night(HOME, PLAIN))).toBeLessThanOrEqual(1.5);
    const high = night(offsetPoint(top, 0, 40, 0, R), 880);
    // The horizon dips by 3.4° at 880 m against 1.1° at 100 m.
    expect(horizonDip(882, R) - horizonDip(102, R)).toBeGreaterThan(2 * DEG);
    expect(high).toBeGreaterThan(5 * MIN);
  });

  it('fails when the clock was set past the night', () => {
    const a = begin();
    expect(a.step(a.record.nightfall + 0.6 * DAY, at(HOME, PLAIN))).toBe(true);
    expect(a.record.cause).toBe('nightfall');
  });

  it('fails at a death, even at the top', () => {
    const a = begin();
    expect(a.step(a.record.start + 60, at(top, 900, true))).toBe(true);
    expect(a.record).toMatchObject({ status: 'failed', cause: 'death' });
    expect(a.record.best).toBeUndefined();
  });

  it('begins again at the next day’s start in the village', () => {
    const a = begin();
    const first = a.record;
    a.step(first.start + 60, at(HOME, PLAIN, true));
    a.next();
    const { start, nightfall, attempt, cause, end } = a.record;
    expect(attempt).toBe(2);
    expect(cause).toBeUndefined();
    expect(end).toBeUndefined();
    expect(Math.abs(start - first.start - DAY)).toBeLessThan(5 * MIN);
    expect(nightfall - start).toBeCloseTo(c.budget, 3);
    expect(a.village.distanceTo(HOME)).toBeLessThan(1e-12);
  });
});

describe('the challenge in a save (D-712)', () => {
  const c = challengeAt(HOME);
  const record = (): ChallengeRecord => {
    const a = Attempt.begin(c, sun(), R, 2 * DAY);
    a.step(a.record.start + 1700, { spot: a.goal, feet: 900, eye: 1.6, dead: false });
    a.next();
    return a.record;
  };

  it('keeps count and best time through a save, a load and an end', () => {
    const raw: unknown = JSON.parse(JSON.stringify({ ...defaultGameState(), challenge: record() }));
    const { game, notes } = readGameState(raw);
    expect(notes).toEqual([]);
    expect(game.challenge).toEqual(record());
    const a = new Attempt(game.challenge!, sun(), R);
    a.step(a.record.start + 60, { spot: HOME, feet: PLAIN, eye: 1.6, dead: true });
    expect(a.record).toMatchObject({ attempt: 2, status: 'failed', cause: 'death', best: 1700 });
    a.next();
    expect(a.record).toMatchObject({ attempt: 3, status: 'open', best: 1700 });
  });

  it('reads a save without one, and leaves out what it cannot read with a note', () => {
    expect(readGameState(defaultGameState()).game.challenge).toBeUndefined();
    const bad = (raw: unknown) => {
      const notes: string[] = [];
      expect(readChallenge(raw, notes)).toBeNull();
      return notes.join();
    };
    const r = record();
    expect(bad({ ...r, v: 2 })).toMatch(/another version \(2\)/);
    expect(bad('x')).toMatch(/unreadable/);
    expect(bad({ ...r, attempt: 0.5 })).toMatch(/unreadable/);
    expect(bad({ ...r, status: 'won' })).toMatch(/unreadable/);
    expect(bad({ ...r, challenge: { ...c, peak: { ...c.peak, spot: [1, 1, 1] } } })).toMatch(
      /unreadable/,
    );
  });

  it('keeps an attempt without a night', () => {
    const raw: unknown = JSON.parse(JSON.stringify({ ...record(), nightfall: Infinity }));
    expect(readChallenge(raw, [])!.nightfall).toBe(Infinity);
  });
});
