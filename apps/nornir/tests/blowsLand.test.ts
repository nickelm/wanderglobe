/**
 * Nobody steps out of a blow (D-1066): a blow once begun lands on its target wherever it goes.
 * Against every kind and people of foe, calm and in a rage, a varg and a jättevarg, the player
 * stands until a blow is announced and then runs straight away from it at 9 m/s; each lands, and
 * from how far is bounded. The other way about, the player's own blows land on a foe that runs from
 * them. Who is out of reach before a swing is due is not struck, but then does not strike either:
 * one reach is for both, and no way of moving about a foe that strikes it avoids its blows. The dummy's
 * blow is in `combat.test.ts`, the troll one runs round in `foes.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { FOES, foeKind } from '../src/game/foes';
import { fightBack, foesArena, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const SEEDS = [1983, 7, 4242];
type Robber = 'rovare' | 'barsark' | 'ulvhedin' | 'galtbarsark' | 'hjortbarsark';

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
 * over what the seeds give. Where the foe stood, and what the player gains on it in the wind-up.
 */
const FARTHEST: Record<string, number> = {
  'rovare human': 3.75,
  'rovare dvarg': 5,
  'rovare alv': 3.4,
  'rovare vatte': 3.8,
  'rovare troll': 5.65,
  'barsark human': 3.85,
  'barsark dvarg': 5.2,
  'barsark alv': 3.7,
  'barsark vatte': 3.8,
  'barsark troll': 6.7,
  'ulvhedin human': 4,
  'ulvhedin dvarg': 5.4,
  'ulvhedin alv': 3.7,
  'ulvhedin vatte': 3.8,
  'ulvhedin troll': 6.95,
  'galtbarsark human': 3.85,
  'galtbarsark dvarg': 6.7,
  'galtbarsark alv': 3.7,
  'galtbarsark vatte': 3.8,
  'galtbarsark troll': 6.7,
  'hjortbarsark human': 3.85,
  'hjortbarsark dvarg': 5.2,
  'hjortbarsark alv': 3.7,
  'hjortbarsark vatte': 3.8,
  'hjortbarsark troll': 6.7,
  draug: 8.85,
};

const EVERYBODY = [
  ...(['rovare', 'barsark', 'ulvhedin', 'galtbarsark', 'hjortbarsark'] as Robber[]).flatMap(
    (kind) => foeKind(kind).peoples!.map((people) => [kind, people] as const),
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
    if (kind !== 'rovare' && kind !== 'draug') expect(moods.has('rage')).toBe(true);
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
    // A galtbärsärk rages as its fight begins, and a hjortbärsärk would as the player runs: each is
    // calm once the shape and the rest after it are over.
    const rages = f.n.atOnce || f.n.fled;
    if (rages) {
      const keepUp = () => {
        a.player.health = a.player.spec.health;
        f.fighter.health = 0.5 * f.fighter.spec.health;
      };
      a.runUntil(5, () => f.mood === 'rage', keepUp);
      a.runUntil(45, () => f.mood === 'calm', keepUp);
    }
    const before = hits();
    a.runUntil(15, () => hits() > before);
    expect(hits()).toBe(before + 1);
    const begun = of();
    // Calm, it is slower than a player who is off before its next swing is due. One who runs as the
    // last blow lands is not off yet from an alv, who is slower by 0.4 m/s only.
    const p = a.at();
    a.place(p.x, p.y - 4, 180);
    a.run(6, () => a.runToward(180));
    expect(f.mood === 'calm' || f.mood === undefined).toBe(true);
    expect(of()).toBe(begun);
    expect(hits()).toBe(before + 1);
    expect(a.combat.distance(f.fighter, a.player)).toBeGreaterThan(f.n.swing.reach);
  });

  /** Foes that neither fall, nor flee, nor go home from a player who keeps moving off. */
  const TIRELESS = {
    ...FOES,
    variants: Object.fromEntries(
      Object.entries(FOES.variants).map(([id, n]) => [
        id,
        { ...n, health: 1e5, leash: 1e6, flee: { ...n.flee, below: 0 } },
      ]),
    ),
  } as unknown as typeof FOES;
  /** What the player does about a foe that is alive and before it; `strikes` when it may at all. */
  const WAYS = {
    stands: () => {},
    // Round and round it, facing it, 3 m between the bodies.
    'goes round it': ({ a, to, gap }: Step) => {
      a.pc.heading = to;
      a.pc.input.sidestep = 1;
      a.pc.input.forward = Math.max(-1, Math.min(1, gap - 3));
    },
    // Side on to it, 3 m off, and off as it comes.
    'keeps 3 m off': ({ a, to, gap }: Step) => {
      a.pc.heading = to + Math.PI / 2 - 0.02;
      a.pc.input.sidestep = gap > 8 ? 0 : Math.max(-0.6, Math.min(1, (3 - gap) * 2 + 0.8));
    },
    // Off after each blow of its own, and back as the next is due.
    'strikes and runs off': ({ a, to, gap }: Step) => {
      const due = a.player.swingAt <= a.combat.time + 0.3;
      a.pc.heading = due ? to : to + Math.PI;
      a.pc.input.forward = (due ? gap > 3.3 : gap <= 7) ? 1 : 0;
    },
    // Facing it, back and forth where its own reach ends.
    'keeps at the end of its reach': ({ a, to, gap }: Step) => {
      a.pc.heading = to;
      a.pc.input.forward = gap < 3.3 ? -1 : gap > 3.5 ? 0.3 : 0;
    },
  };
  interface Step {
    a: FoesArena;
    /** The bearing of the foe (rad) and the distance between the bodies (m). */
    to: number;
    gap: number;
  }

  it.each(EVERYBODY)('does not strike either, wherever it moves: %s, %s', (kind, people) => {
    const struck: Record<string, number> = {};
    const mine: Record<string, number> = {};
    for (const [way, move] of Object.entries(WAYS)) {
      const a = foesArena(testLayout([], 400), { numbers: TIRELESS });
      a.foes.night = true;
      a.place(0, 0, 0);
      const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
      const script = fightBack(a, { pursue: true });
      a.run(40, () => {
        a.player.health = a.player.spec.health;
        f.fighter.health = f.fighter.spec.health;
        script();
        if (!f.fighting) return;
        const { e, nn } = a.foes.toward(f, a.player.feet);
        a.pc.input.run = true;
        move({ a, to: Math.atan2(-e, -nn), gap: a.combat.distance(f.fighter, a.player) });
      });
      const of = (id: string) => a.events.filter((e) => e.type === 'hit' && e.id === id).length;
      struck[way] = of(f.id);
      mine[way] = of('player');
    }
    // About as often as one who stands. Who runs off for the time between is struck less by the
    // slowest (5 for 8 by the draug) and those quickest to strike (11 for 17), never by none.
    const { stands, 'strikes and runs off': off, ...near } = struck;
    expect(stands).toBeGreaterThan(5);
    for (const [way, n] of Object.entries(near)) expect(n, way).toBeGreaterThanOrEqual(stands - 1);
    expect(off).toBeGreaterThanOrEqual(0.6 * stands);
    // And each way strikes the foe as often as one who stands.
    for (const [way, n] of Object.entries(mine)) expect(n, way).toBeGreaterThanOrEqual(22);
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
