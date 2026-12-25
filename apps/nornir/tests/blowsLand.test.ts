/**
 * Nobody steps out of a blow (D-1066): a blow once begun lands on its target wherever it goes.
 * Against every kind and people of foe, calm and in a rage, a varg and a jättevarg, the player
 * stands until a blow is announced and then runs straight away from it at 9 m/s; each lands, and
 * from how far is bounded. The other way about, the player's own blows land on a foe that runs from
 * them. And who is out of reach before a swing is due is not struck. The dummy's blow is in
 * `combat.test.ts`, the troll one runs round in `foes.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { foeKind } from '../src/game/foes';
import { foesArena, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const SEEDS = [1983, 7, 4242];
type Robber = 'rovare' | 'barsark' | 'ulvhedin';

/** Runs straight away from `id` while one of its blows is on its way, and stands otherwise. */
function runsFromBlows(a: FoesArena, id: (id: string) => boolean) {
  const coming = new Map<string, number>();
  const at: Record<string, number[]> = {};
  let begun = 0;
  let seen = 0;
  const each = () => {
    a.player.health = a.player.spec.health;
    for (; seen < a.events.length; seen++) {
      const e = a.events[seen];
      if (e.type === 'miss') expect(e.target, `${e.id} misses: ${e.reason}`).not.toBe('player');
      if (!('id' in e) || !id(e.id)) continue;
      if (e.type === 'windup') {
        begun++;
        coming.set(e.id, e.time + e.duration);
      } else if (e.type === 'hit') {
        coming.delete(e.id);
        (at[e.id] ??= []).push(a.combat.distance(a.combat.get(e.id), a.player));
      }
    }
    a.stand();
    const p = a.at();
    const [from] = coming.keys();
    if (from !== undefined) {
      const q = a.ground.local(a.combat.get(from).feet);
      a.runToward((Math.atan2(p.x - q.x, p.y - q.y) * 180) / Math.PI);
    } else if (Math.hypot(p.x, p.y) > 40) a.place(0, 0, 0);
  };
  return { each, at, begun: () => begun };
}

/**
 * The most meters between the bodies as a blow lands on one who runs from it: a quarter of a meter
 * over what the seeds give. The kind's reach, and what the player gains on it in the wind-up.
 */
const FARTHEST: Record<string, number> = {
  'rovare human': 3.8,
  'rovare dvarg': 4.7,
  'rovare alv': 3.6,
  'rovare vatte': 3.1,
  'rovare troll': 5.6,
  'barsark human': 4,
  'barsark dvarg': 5.45,
  'barsark alv': 3.75,
  'barsark vatte': 3.35,
  'barsark troll': 6.8,
  'ulvhedin human': 4.05,
  'ulvhedin dvarg': 5.45,
  'ulvhedin alv': 3.75,
  'ulvhedin vatte': 3.45,
  'ulvhedin troll': 6.95,
  draug: 8.4,
};

const EVERYBODY = [
  ...(['rovare', 'barsark', 'ulvhedin'] as Robber[]).flatMap((kind) =>
    foeKind(kind).peoples!.map((people) => [kind, people] as const),
  ),
  ['draug', undefined] as const,
];

describe('a blow once begun', () => {
  it.each(EVERYBODY)('lands on a player who runs from it: %s, %s', (kind, people) => {
    const all: number[] = [];
    const moods = new Set<string>();
    for (const seed of SEEDS) {
      const a = foesArena(testLayout(), { seed });
      a.foes.night = true;
      a.place(0, 0, 0);
      const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
      const run = runsFromBlows(a, (id) => id === f.id);
      // The foe does not fall, nor does it flee: it goes on through its rage and its rest.
      a.run(60, () => {
        f.fighter.health = f.fighter.spec.health;
        if (a.events.at(-1)?.type === 'hit') moods.add(f.mood);
        run.each();
      });
      const landed = run.at[f.id] ?? [];
      expect(landed.length, `${seed}`).toBeGreaterThan(5);
      // The last may be on its way as the clock stops.
      expect(run.begun() - landed.length, `${seed}`).toBeLessThanOrEqual(1);
      all.push(...landed);
    }
    if (kind === 'barsark' || kind === 'ulvhedin') expect(moods.has('rage')).toBe(true);
    const id = people ? `${kind} ${people}` : kind;
    const most = Math.max(...all);
    expect(most, id).toBeLessThan(FARTHEST[id]);
    expect(most, id).toBeGreaterThan(FARTHEST[id] - 0.6);
  });

  it.each([
    [false, 2.05],
    [true, 3.3],
  ])('lands on a player who runs from it: vargar, a jättevarg over them: %s', (leader, far) => {
    const a = foesArena(testLayout());
    a.place(0, 0, 0);
    a.wolves.spawn(a.ground.direction(0, 12), 2, { leader });
    const run = runsFromBlows(a, (id) => id.startsWith('wolf-'));
    a.run(60, run.each);
    const landed = Object.values(run.at).flat();
    expect(landed.length).toBeGreaterThan(40);
    expect(run.begun() - landed.length).toBeLessThanOrEqual(leader ? 3 : 2);
    expect(Math.max(...landed)).toBeLessThan(far);
  });

  it('of the player’s lands on a foe that runs from it', () => {
    const at: number[] = [];
    for (const seed of SEEDS)
      for (const ability of ['strike', 'auto'] as const) {
        const a = foesArena(testLayout(), { seed });
        a.place(0, 0, 0);
        const [f] = a.spawn('rovare', 0, 12, { people: 'human', count: 1 }).foes;
        a.runUntil(10, () => a.events.some((e) => e.type === 'hit' && e.id === f.id));
        // The blow is on its way as the rövare takes to its heels.
        a.combat.select('player', f.id);
        a.pc.heading = Math.atan2(a.at(f).x - a.at().x, a.at(f).y - a.at().y);
        a.run(1 / 120);
        if (ability === 'strike') {
          a.player.swingAt = a.combat.time + 60;
          expect(a.combat.use('player', 'strike')).toBe(true);
        }
        a.runUntil(1, () => a.events.some((e) => e.type === 'windup' && e.id === 'player'));
        f.fighter.health = 20;
        a.foes.startFlee(f);
        a.runUntil(1, () => a.events.some((e) => e.type === 'hit' && e.id === 'player'));
        expect(f.state === 'flee' || f.state === 'dead').toBe(true);
        const blow = a.events.find((e) => e.type === 'hit' && e.id === 'player');
        expect(blow, `${seed} ${ability}`).toMatchObject({ target: f.id, ability });
        expect(a.events.some((e) => e.type === 'miss' && e.id === 'player')).toBe(false);
        at.push(a.combat.distance(a.player, f.fighter));
      }
    // It lands within the reach here: the foe begins its flight from close by.
    expect(Math.max(...at)).toBeLessThan(3.5 + 7.5 * 0.35);
  });
});

describe('one who is out of reach before a swing is due', () => {
  it.each(EVERYBODY)('is not struck: %s, %s', (kind, people) => {
    const a = foesArena(testLayout());
    a.foes.night = true;
    a.place(0, 0, 0);
    const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
    const of = () => a.events.filter((e) => e.type === 'windup' && e.id === f.id).length;
    const hits = () => a.events.filter((e) => e.type === 'hit' && e.id === f.id).length;
    a.runUntil(15, () => hits() > 0);
    expect(hits()).toBe(1);
    const begun = of();
    // Calm, it is slower than the player who runs from it as its last blow lands.
    a.run(6, () => a.runToward(180));
    expect(f.mood === 'calm' || f.mood === undefined).toBe(true);
    expect(of()).toBe(begun);
    expect(hits()).toBe(1);
    expect(a.combat.distance(f.fighter, a.player)).toBeGreaterThan(f.n.swing.reach);
  });

  it('is not bitten', () => {
    const a = foesArena(testLayout([], 400));
    a.place(0, 0, 0);
    a.wolves.spawn(a.ground.direction(0, 30), 2, {});
    // 30 m ahead of vargar 2 m/s faster than it, the player is out of their reach for the 4 s.
    a.runUntil(5, () => a.wolves.all.some((w) => w.fighting));
    a.run(4, () => a.runToward(180));
    expect(a.events.filter((e) => e.type === 'windup')).toEqual([]);
  });
});
