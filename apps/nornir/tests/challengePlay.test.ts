/** The challenge as the shell plays it (WP-2.125a): health, cards, the slot, and the words. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import { defaultEpoch, latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { WorldEvents } from '@nickelm/wanderglobe/query';
import { CAIRN, cairnGeometry } from '../src/app/challenge/cairn';
import { ChallengePlay } from '../src/app/challenge/play';
import {
  cardText,
  distanceText,
  goalText,
  nightText,
  offerText,
  timeText,
} from '../src/app/challenge/words';
import { budgetOf } from '../src/game/challenge';
import type { Challenge } from '../src/game/challenge';
import type { Landing } from '../src/game/character/movement';
import type { GameState } from '../src/game/save';

const R = 500_000;
const HOME = latLonToDirection(0.3, 0.5);
const TOP = offsetPoint(HOME, 1, 5000, 0, R);
const orbit = DEFAULT_PLANET_PARAMS;
const sun = new WorldEvents({
  radius: R,
  orbit,
  calendar: defaultEpoch(new Vec3d(0, 0.6, 0.8), orbit),
});
const challenge: Challenge = {
  rule: 'named',
  village: {
    settlement: 0,
    name: 'Home',
    kind: 'hamlet',
    spot: [HOME.x, HOME.y, HOME.z],
    height: 100,
  },
  peak: { feature: 0, name: 'Mount Tall', spot: [TOP.x, TOP.y, TOP.z], height: 900 },
  distance: 5000,
  climb: 800,
  estimate: 1200,
  budget: budgetOf(1200),
};

/** A page in small: where the character is, the clock, and the slot. */
function page() {
  const p = {
    spot: HOME.clone(),
    feet: 100,
    time: 0,
    puts: 0,
    slot: null as Pick<GameState, 'vitals' | 'challenge'> | null,
    writes: 0,
    play: null as unknown as ChallengePlay,
    run(seconds: number, step = 0.1) {
      for (let s = 0; s < seconds - 1e-9; s += step) {
        if (!p.play.holding) p.time += step;
        p.play.step(step, p.time, { spot: p.spot, feet: p.feet, eye: 1.62 });
      }
    },
  };
  p.play = new ChallengePlay(
    {
      put: (spot, _heading, time) => {
        p.spot = spot.clone();
        p.feet = 100;
        if (time !== undefined) p.time = time;
        p.puts++;
      },
      save: () => {
        p.slot = structuredClone(p.play.state);
        p.writes++;
      },
    },
    R,
    7,
  );
  return p;
}
const fall = (speed: number) => ({ speed, into: speed, height: 0, depth: 0 }) satisfies Landing;

describe('the play', () => {
  it('holds the clock at the start, then runs; the slot is written at once and every minute', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    expect(p.play.card).toBe('start');
    expect(p.writes).toBe(1);
    const t0 = p.time;
    p.run(5);
    expect(p.time).toBe(t0);
    p.play.proceed();
    p.run(125);
    expect(p.time - t0).toBeCloseTo(125, 3);
    expect(p.writes).toBe(3);
  });

  it('costs health in a fall, gives it back, and kills in a long one', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    p.play.proceed();
    p.play.landed(fall(5));
    expect(p.play.player.health).toBe(p.play.player.spec.health);
    p.play.landed(fall(15));
    const hurt = p.play.player.health;
    expect(hurt).toBeLessThan(p.play.player.spec.health);
    expect(hurt).toBeGreaterThan(0);
    p.run(10);
    expect(p.play.player.health).toBeGreaterThan(hurt);
    p.play.landed(fall(60));
    p.run(0.1);
    expect(p.play.player.dead && p.play.still).toBe(true);
    // The failure is in the slot before its card shows.
    expect(p.slot?.challenge).toMatchObject({ status: 'failed', cause: 'death' });
    expect(p.play.card).toBeNull();
    p.run(3);
    expect(p.play.card).toBe('death');
    p.play.proceed();
    expect(p.play.card).toBe('start');
    expect(p.play.player.health).toBe(p.play.player.spec.health);
    expect(p.play.attempt!.record.attempt).toBe(2);
    expect(p.spot.distanceTo(HOME)).toBeLessThan(1e-12);
  });

  it('cannot load a failure away: the slot holds it, and the next attempt counts on', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    p.play.proceed();
    p.run(61);
    expect(p.slot?.challenge?.status).toBe('open');
    p.play.landed(fall(60));
    p.run(0.1);
    // The page closes before the card, and opens again on the slot.
    const q = page();
    q.play.resume(p.slot!.challenge!, sun, p.slot!.vitals);
    expect(q.play.card).toBe('death');
    q.play.proceed();
    expect(q.play.attempt!.record).toMatchObject({ attempt: 2, status: 'open' });
    expect(q.slot?.challenge?.attempt).toBe(2);
  });

  it('ends at the top with a card, from which the walk may go on', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    p.play.proceed();
    p.run(30);
    p.spot = TOP.clone();
    p.feet = 899;
    p.run(0.1);
    expect(p.play.card).toBe('reached');
    expect(p.slot?.challenge).toMatchObject({ status: 'reached', attempt: 1 });
    expect(p.slot!.challenge!.best).toBeCloseTo(30.1, 3);
    p.play.proceed(true);
    expect(p.play.holding).toBe(false);
    const { time } = p;
    p.run(10);
    expect(p.time).toBeGreaterThan(time);
    p.play.again();
    expect(p.play.attempt!.record).toMatchObject({ attempt: 2, status: 'open' });
  });

  it('ends at nightfall, and wakes the next day', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    p.play.proceed();
    const { nightfall, start } = p.play.attempt!.record;
    p.time = nightfall - 5;
    p.run(10);
    expect(p.play.card).toBe('nightfall');
    p.play.proceed();
    expect(p.time).toBeGreaterThan(start + 0.9 * orbit.solarDay);
  });

  it('goes on with an open attempt’s health', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    p.play.proceed();
    p.play.landed(fall(15));
    const saved = structuredClone(p.play.state);
    const q = page();
    q.play.resume(saved.challenge!, sun, saved.vitals);
    expect(q.play.card).toBeNull();
    expect(q.play.player.health).toBe(p.play.player.health);
  });

  it('has health in a walk without a challenge: the dead rise where it began', () => {
    const p = page();
    const start = offsetPoint(HOME, 2, 900, 0, R);
    p.play.walk(start, 1);
    expect(p.play.attempt).toBeNull();
    p.play.landed(fall(60));
    p.run(3);
    expect(p.play.card).toBe('fallen');
    p.play.proceed();
    expect(p.puts).toBe(1);
    expect(p.spot.distanceTo(start)).toBeLessThan(1e-12);
    expect(p.writes).toBe(0);
    expect(p.play.state.challenge).toBeUndefined();
  });
});

describe('the words', () => {
  it('writes distances and times', () => {
    expect([7, 142, 996, 8240].map(distanceText)).toEqual(['7 m', '140 m', '1.0 km', '8.2 km']);
    expect([9, 125, 3725].map(timeText)).toEqual(['9 s', '2 min 5 s', '1 h 2 min']);
  });

  it('says where the goal is, and of the night only in its last minutes', () => {
    const { name, way } = goalText(challenge, { across: 5000, up: 800, bearing: -Math.PI / 4 });
    expect(name).toBe('Mount Tall');
    expect(way).toBe('5.0 km NW · 800 m above you');
    expect(nightText(301)).toBeNull();
    expect(nightText(290)).toBe('Night falls in 5 minutes');
    expect(nightText(30)).toBe('Night is falling');
  });

  it('says how an attempt ended', () => {
    const p = page();
    p.play.begin(challenge, sun, 0);
    const a = () => p.play.attempt!;
    const to = () => a().toGoal(p.spot, p.feet);
    const start = cardText('start', a(), to());
    expect(start.title).toBe('Reach Mount Tall before nightfall');
    expect(start.lines.join(' ')).toContain('Night falls in about 37 minutes');
    p.play.proceed();
    p.play.landed(fall(60));
    p.run(3);
    expect(cardText('fallen', null, null).lines).toEqual(['The fall killed you.']);
    expect(cardText('fallen', null, null, 'Rövare').lines).toEqual(['Rövare killed you.']);
    const died = cardText('death', a(), to());
    expect(died.title).toBe('You died');
    expect(died.lines.join(' ')).toContain('Mount Tall was 5.0 km away, 800 m above you.');
    expect(offerText(a().record)).toEqual({
      text: 'From Home to Mount Tall before nightfall. Attempt 1: failed.',
      go: 'Try again the next day',
    });
    expect(offerText(null).go).toBe('Begin the challenge');
  });
});

describe('the cairn', () => {
  it('is one mesh of painted stones, a man high, with its foot under the ground', () => {
    const g = cairnGeometry();
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(max.y).toBeGreaterThan(CAIRN.height - 0.15);
    expect(max.y).toBeLessThan(CAIRN.height + 0.15);
    // On a top that falls off by 35° the lowest stones still stand in the ground.
    expect(min.y).toBeLessThan(-CAIRN.radius * Math.tan(35 * (Math.PI / 180)));
    const p = g.getAttribute('position');
    expect(g.getAttribute('stone').count).toBe(p.count);
    expect((g.index?.count ?? p.count) / 3).toBeLessThan(40_000);
    const n = g.getAttribute('normal');
    for (let i = 0; i < n.count; i += 97)
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
  });
});
