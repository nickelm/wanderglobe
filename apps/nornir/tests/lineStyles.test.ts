/**
 * The styles of the lines (WP-2.197; P-066, part C): what the data says, when a style is open, and
 * what a wound, a slowed swing, a snare and a stun do.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CLASS_IDS, LINE_STYLES, STYLE_LINES, STYLE_RANKS, stylesOf } from '../src/game/classes';
import type { LineStyle, LineStyleId, StyleLineId } from '../src/game/classes';
import { guardOf } from '../src/game/classes';
import { Combat, playerSwing } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';

import { foesArena, scriptedFight } from './foesArena';
import { testLayout } from './wolvesArena';

const DT = 1 / 60;
const ALL = Object.values(LINE_STYLES).flat();
const style = (id: LineStyleId): LineStyle => ALL.find((s) => s.id === id)!;

describe('the styles as data', () => {
  it('are sixteen a weapon line at the pattern’s ranks, and the shield’s ten', () => {
    for (const line of Object.keys(STYLE_LINES) as StyleLineId[])
      expect(LINE_STYLES[line].map((s) => s.rank)).toEqual(STYLE_RANKS);
    expect(LINE_STYLES.shield.map((s) => s.rank)).toEqual([1, 3, 8, 13, 18, 23, 29, 35, 42, 50]);
  });

  it('have each an id and a name of its own', () => {
    expect(new Set(ALL.map((s) => s.id)).size).toBe(ALL.length);
    expect(new Set(ALL.map((s) => s.name)).size).toBe(ALL.length);
    expect(ALL.every((s) => s.name.length > 0 && s.name.length <= 16)).toBe(true);
  });

  it('follow only a style of their own line, learned earlier', () => {
    for (const s of ALL)
      if (typeof s.opens === 'object') {
        const before = style(s.opens.after);
        expect(before.line).toBe(s.line);
        expect(before.rank).toBeLessThan(s.rank);
      }
  });

  it('grow within a line: no later effect of a kind is weaker than an earlier one', () => {
    const size = ({ does }: LineStyle) =>
      does?.kind === 'bleed'
        ? does.points
        : does?.kind === 'slowSwing'
          ? does.share
          : does && 'lasts' in does
            ? does.lasts
            : 0;
    for (const line of Object.values(LINE_STYLES))
      for (const kind of ['bleed', 'slowSwing', 'snare', 'stun']) {
        const sizes = line.filter((s) => s.does?.kind === kind).map(size);
        expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
      }
  });

  it('are a class’s by its level and by what it holds', () => {
    const at = (id: string, level: number, weapons: string[], shield = false) =>
      stylesOf({ class: id as never, level }, { weapons: weapons as never, shield });
    const lines = (l: LineStyle[]) => [...new Set(l.map((s) => s.line))];
    expect(lines(at('tank', 30, ['sword'], true))).toEqual(['sword', 'shield']);
    expect(lines(at('lightTank', 30, ['axe', 'axe']))).toEqual(['axe', 'twoWeapons']);
    // Any weapon of the class has the rank of its best line until points are spent (D-1244).
    const ranks = (w: string) => at('tank', 50, [w]).map((s) => s.rank);
    expect(ranks('sword')).toEqual(ranks('axe'));
    expect(at('tank', 5, ['sword']).length).toBeLessThan(at('tank', 30, ['sword']).length);
    for (const id of CLASS_IDS) expect(() => at(id, 1, [])).not.toThrow();
  });
});

/** The player with every style, before a foe that stands and, unless told, does not strike. */
function duel({ strikes = false, person = false, health = 1e6, vigor = 1e6 } = {}) {
  const combat = new Combat({ seed: 3, attempt: 1, styles: 'lines' });
  const swing = { ...playerSwing(['sword']), spread: [1, 1] as [number, number] };
  const spec = (id: string, side: 'player' | 'foe') => ({
    id,
    name: id,
    side,
    level: 30,
    radius: 0.35,
    height: 1.8,
    faces: Math.PI,
    health,
    vigor,
    swing,
    styles: side === 'player' ? ALL : [],
  });
  const at = (lon: number) => {
    const v = new Vec3d(lon, 0, 6.371e6);
    return v;
  };
  const me = combat.add(spec('me', 'player') as never);
  const foe = combat.add({
    ...spec('foe', 'foe'),
    ...(person ? { class: 'tank' } : {}),
  } as never);
  const place = (m: Vec3d, facing: [number, number]) => {
    me.feet.copy(m);
    foe.feet.copy(at(0));
    const len = Math.hypot(m.x, m.y);
    me.forward.set(-m.x / len, -m.y / len, 0);
    foe.forward.set(facing[0], facing[1], 0);
  };
  place(at(1.2), [1, 0]);
  const events: CombatEvent[] = [];
  const run = (seconds: number, until?: (e: CombatEvent) => boolean) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      combat.step(DT);
      const now = combat.drain();
      events.push(...now);
      if (until && now.some(until)) return true;
    }
    return !until;
  };
  combat.select('me', 'foe');
  if (strikes) combat.engage('foe', 'me');
  const landed = (id: LineStyleId) => (e: CombatEvent) => e.type === 'hit' && e.line === id;
  /** Holds a style and waits for it to land. */
  const land = (id: LineStyleId) => {
    expect(combat.useStyle('me', id)).toBe(true);
    expect(run(8, landed(id))).toBe(true);
  };
  return { combat, me, foe, events, run, land, at, place };
}
const of = <T extends CombatEvent['type']>(events: CombatEvent[], type: T) =>
  events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
const first = (line: StyleLineId, f: (s: LineStyle) => boolean) => LINE_STYLES[line].find(f)!;

describe('an opening', () => {
  it('is a place about the foe', () => {
    const { combat, place, at } = duel();
    const side = first('sword', (s) => s.opens === 'side');
    const behind = first('sword', (s) => s.opens === 'behind');
    const open = () => [side, behind].map((s) => combat.opens('me', s));
    expect(open()).toEqual([false, false]);
    place(at(1.2), [0, 1]);
    expect(open()).toEqual([true, false]);
    place(at(1.2), [-1, 0]);
    expect(open()).toEqual([false, true]);
  });

  it('is the style before it, landed with the last swing on the same foe, and no later', () => {
    const { combat, events, run, land } = duel();
    const after = first('sword', (s) => typeof s.opens === 'object');
    const before = (after.opens as { after: LineStyleId }).after;
    expect(style(before).opens).toBe('any');
    expect(combat.checkStyle('me', after.id)).toEqual({ reason: 'opening' });
    land(before);
    expect(combat.opens('me', after)).toBe(true);
    land(after.id);
    land(before);
    // A plain swing between the two, and it is gone.
    expect(run(8, (e) => e.type === 'hit')).toBe(true);
    expect(combat.checkStyle('me', after.id)).toEqual({ reason: 'opening' });
    expect(of(events, 'hit').filter((e) => e.line).length).toBe(3);
  });

  it('is one’s own defense against that foe, until one’s next swing begins', () => {
    const { combat, me } = duel();
    const answer = first('shield', (s) => s.opens === 'block');
    expect(combat.opens('me', answer)).toBe(false);
    me.defended = { how: 'block', from: 'foe' };
    expect(combat.opens('me', answer)).toBe(true);
    me.defended = { how: 'parry', from: 'foe' };
    expect(combat.opens('me', answer)).toBe(false);
    me.defended = { how: 'block', from: 'another' };
    expect(combat.opens('me', answer)).toBe(false);
  });

  it('that is gone as the swing begins makes it a plain blow, and costs nothing', () => {
    const { combat, me, foe, events, run, place, at } = duel();
    run(8, (e) => e.type === 'hit');
    const behind = first('sword', (s) => s.opens === 'behind');
    place(at(1.2), [-1, 0]);
    expect(combat.useStyle('me', behind.id)).toBe(true);
    foe.forward.set(1, 0, 0);
    const vigor = me.vigor;
    events.length = 0;
    expect(run(8, (e) => e.type === 'hit')).toBe(true);
    expect(of(events, 'refused').map((e) => e.reason)).toEqual(['opening']);
    expect(of(events, 'hit')[0]).toMatchObject({ ability: 'auto' });
    expect(me.vigor).toBeGreaterThanOrEqual(vigor);
  });
});

describe('what a style does', () => {
  const any = (s: LineStyle, id: string): LineStyle => ({
    ...s,
    id: id as LineStyleId,
    opens: 'any',
  });
  /** A duel in which the foe has been hit by `s`, whatever it waits for. */
  const hitBy = (s: LineStyle, opts = {}) => {
    const d = duel(opts);
    d.combat.teach('me', [any(s, s.id)]);
    d.land(s.id);
    return d;
  };

  it('is told with its numbers on the hit', () => {
    const { events } = hitBy(style('sword.50'));
    const hit = of(events, 'hit').at(-1)!;
    expect(hit.style).toBeGreaterThan(0);
    expect(hit.line).toBe('sword.50');
  });

  it('wounds: its points every 4 s for 20 s, whoever holds still', () => {
    const wound = ALL.find((s) => s.does?.kind === 'bleed')!;
    const d = hitBy(wound);
    d.combat.clear('me');
    d.events.length = 0;
    d.run(30);
    const ticks = of(d.events, 'bleed');
    const { points } = wound.does as { points: number };
    expect(ticks.map((e) => e.amount)).toEqual(Array(5).fill(points));
    expect(ticks[1].time - ticks[0].time).toBeCloseTo(4, 1);
    expect(d.foe.wound).toBeNull();
  });

  it('kills by its wound, and the death is whose wound it was', () => {
    const d = hitBy(
      ALL.find((s) => s.does?.kind === 'bleed')!,
      { health: 1e6 },
    );
    d.combat.clear('me');
    d.foe.health = 5;
    d.run(5);
    expect(d.foe.dead).toBe(true);
    expect(of(d.events, 'death')[0]).toMatchObject({ id: 'foe', by: 'me' });
    expect(d.foe.wound).toBeNull();
  });

  it('makes a swing the longer by its share, for 20 s', () => {
    const slow = ALL.find((s) => s.does?.kind === 'slowSwing')!;
    const d = duel();
    const before = d.combat.hasteOf(d.foe);
    d.combat.teach('me', [any(slow, slow.id)]);
    d.land(slow.id);
    const { share } = slow.does as { share: number };
    expect(d.combat.hasteOf(d.foe)).toBeCloseTo(before - share);
    d.combat.clear('me');
    d.run(21);
    expect(d.combat.hasteOf(d.foe)).toBe(before);
  });

  it('stuns: no step, no blow, no defense, and a person not again for five times as long', () => {
    const stun = style('shield.23');
    const d = hitBy(stun, { strikes: true, person: true });
    const { lasts } = stun.does as { lasts: number };
    const { combat, foe, events, run } = d;
    expect(foe.speedFactor(combat.time)).toBe(0);
    const from = combat.time;
    run(1);
    expect(combat.checkStyle('foe', 'sword.1')).toEqual({ reason: 'stunned' });
    combat.clear('me');
    events.length = 0;
    run(lasts - 1.2);
    expect(of(events, 'windup').filter((e) => e.id === 'foe')).toEqual([]);
    run(4, (e) => e.type === 'stunEnd');
    expect(combat.time - from).toBeCloseTo(lasts, 1);
    expect(foe.speedFactor(combat.time)).toBe(1);
    // Again at once: it does not take.
    combat.select('me', 'foe');
    events.length = 0;
    d.land(stun.id);
    expect(of(events, 'stun')).toEqual([]);
    expect(of(events, 'immune')[0]).toMatchObject({ target: 'foe', hold: 'stun' });
    run(5 * lasts);
    d.land(stun.id);
    expect(of(events, 'stun').length).toBe(1);
  });

  it('stuns a monster for half as long again, and never a fourth time running (D-1389)', () => {
    const stun = style('shield.23');
    const { lasts } = stun.does as { lasts: number };
    const d = hitBy(stun);
    for (const share of [1, 1 / 2, 1 / 4]) {
      if (share < 1) d.land(stun.id);
      expect(of(d.events, 'stun')[0].duration).toBeCloseTo(lasts * share, 5);
      d.combat.clear('me');
      d.run(lasts + 0.1);
      d.combat.select('me', 'foe');
      d.events.length = 0;
    }
    d.land(stun.id);
    expect(of(d.events, 'immune')[0]).toMatchObject({ target: 'foe', hold: 'stun' });
  });

  it('is off with death and with a new life', () => {
    const d = hitBy(style('shield.42'));
    d.foe.health = 1;
    d.run(8, (e) => e.type === 'death');
    expect(d.foe.out(d.combat.time)).toBe(null);
    d.combat.revive('foe');
    expect(d.foe.speedFactor(d.combat.time)).toBe(1);
  });
});

describe('what the bar offers', () => {
  it('is the last learned that is open, and a stun first while it takes', () => {
    const { combat, me, foe, place, at } = duel();
    const plain = combat.offered('me', 'plain')!;
    expect(plain.does?.kind).toBe('stun');
    foe.holds.safe.stun = 1e9;
    const other = combat.offered('me', 'plain')!;
    expect(other.rank).toBe(
      Math.max(
        ...ALL.filter((s) => s.opens === 'any' && s.does?.kind !== 'calm').map((s) => s.rank),
      ),
    );
    expect(combat.offered('me', 'answer')).toBeNull();
    me.defended = { how: 'parry', from: 'foe' };
    expect(combat.offered('me', 'answer')!.opens).toBe('parry');
    place(at(1.2), [-1, 0]);
    expect(combat.offered('me', 'place')!.opens).toBe('behind');
  });
});

describe('a fight with the lines', () => {
  it('from the front goes as one with Strike does, for a tank and a light tank', () => {
    const worn = {
      tank: { weapons: ['sword'], shield: true, armor: 'mail' },
      lightTank: { weapons: ['axe', 'axe'], shield: false, armor: 'leather' },
    } as const;
    for (const id of ['tank', 'lightTank'] as const) {
      const of = { class: id, level: 30 };
      const mean = (styles: 'swing' | 'lines') => {
        const rs = [1, 2, 3, 4].flatMap((seed) =>
          [1, 2, 3].map((k) =>
            scriptedFight('rovare', { people: 'human', count: 1 }, seed, k, {
              styles,
              chances: true,
              guard: guardOf(of, worn[id]),
              lines: stylesOf(of, worn[id]),
            }),
          ),
        );
        expect(rs.every((r) => r.won)).toBe(true);
        return rs.reduce((a, r) => a + r.time, 0) / rs.length;
      };
      expect(Math.abs(mean('lines') / mean('swing') - 1), id).toBeLessThan(0.15);
    }
  }, 60_000);
});

describe('a stunned foe', () => {
  it('stands where it is, and comes on again after', () => {
    const a = foesArena(testLayout(), { seed: 1, attempt: 1 });
    a.place(0, 0, 0);
    a.spawn('rovare', 0, 12, { people: 'human', count: 1 });
    const [f] = a.foes.all;
    a.runUntil(8, () => f.state === 'chase' && f.speed > 2);
    f.fighter.holds.until.stun = a.combat.time + 2;
    a.run(0.5);
    const from = a.at(f);
    a.run(1.3);
    expect(Math.hypot(a.at(f).x - from.x, a.at(f).y - from.y)).toBeLessThan(0.05);
    a.run(1.5);
    expect(a.apart(f)).toBeLessThan(Math.hypot(from.x, from.y) - 0.5);
    expect(f.fighting).toBe(true);
  });
});
