import { describe, expect, it } from 'vitest';
import { lifeOf, Population, syntheticRegion } from '../../src/game/population';
import type { Command, HeroView, Result } from '../../src/game/population';

const region = syntheticRegion({ wide: 12, high: 3 });
const ok = (r: Result): Extract<Result, { ok: true }> => {
  if (!r.ok) throw new Error(r.why);
  return r;
};
const sum = (a: ArrayLike<number>): number => Array.from(a).reduce((x, y) => x + y, 0);
/** A game whose player has reached a level. */
function game(level = 30): Population {
  const p = new Population(region, { side: 0 });
  ok(p.apply({ do: 'create', role: 'priest' }));
  if (level > 1) ok(p.apply({ do: 'gain', levels: level - 1 }));
  ok(p.apply({ do: 'leave', order: 'adventure', follow: false }));
  return p;
}
const free = (p: Population): number => sum(p.census.free);
const held = (p: Population): number => sum(p.census.held);

describe('the population (P-027)', () => {
  it('replays a log of commands to the same state', () => {
    const log: Command[] = [
      { do: 'create', role: 'tank' },
      { do: 'gain', levels: 20 },
      { do: 'leave', order: 'settle', follow: true },
      { do: 'search', query: { levels: [5, 15], classes: ['mage', 'priest'] } },
      { do: 'pass', hours: 50 },
      { do: 'refine', query: { levels: [8, 15] } },
      { do: 'look', cell: 13 },
      { do: 'pass', hours: 30 },
    ];
    const [a, b] = [0, 1].map(() => {
      const p = new Population(region, { side: 0 });
      const results = log.map((c) => p.apply(JSON.parse(JSON.stringify(c)) as Command));
      return JSON.stringify([results, p.save()]);
    });
    expect(a).toBe(b);
  });

  it('gives a slot seen once to nobody else, however its stratum shrinks and grows', () => {
    const p = game(50);
    const names = new Map<string, string>();
    for (let d = 0; d < 150; d++) {
      for (const v of ok(p.apply({ do: 'look', cell: 12 + (d % 3) })).heroes!) {
        expect(names.get(v.id) ?? v.name).toBe(v.name);
        names.set(v.id, v.name);
      }
      p.apply({ do: 'look away' });
      p.apply({ do: 'pass', hours: 24 });
    }
    const slots = [...names.keys()].map((id) => id.split('.')[2]);
    expect(slots.some((s) => Number(s) > 3)).toBe(true);
  });

  it('counts an unfollowed hero where they stand, not where they were followed', () => {
    const p = game();
    const met = ok(p.apply({ do: 'search', query: { levels: [10, 25] } })).heroes!;
    for (const v of met.slice(0, 20)) ok(p.apply({ do: 'follow', hero: v.id }));
    p.apply({ do: 'close' });
    let gone: HeroView | undefined;
    for (let d = 0; d < 60 && !gone; d++) {
      p.apply({ do: 'pass', hours: 24 });
      gone = met.slice(0, 20).map((v) => p.hero(v.id)!).find((v, k) => v.followed && v.cell !== met[k].cell); // prettier-ignore
    }
    const { free: f, held: h, strata } = p.census;
    const inCell = (a: Int32Array): number => sum(a.slice(gone!.cell * strata, (gone!.cell + 1) * strata)); // prettier-ignore
    const [f0, h0] = [inCell(f), inCell(h)];
    ok(p.apply({ do: 'unfollow', hero: gone!.id }));
    expect([inCell(f), inCell(h)]).toEqual([f0 + 1, h0 - 1]);
    expect(p.hero(gone!.id)).toMatchObject({
      level: gone!.level,
      cell: gone!.cell,
      status: 'free',
    });
  });

  it('keeps a hero who outgrows the gate out of the searches, and lets their player have them back', () => {
    const p = game(20);
    const own = p.heroes.id(0);
    let level = 20;
    while (level <= 20) {
      p.apply({ do: 'pass', hours: 24 });
      const v = p.hero(own)!;
      if (v.status === 'dead')
        return expect.unreachable('the hero fell too soon; take another seed');
      ({ level } = v);
    }
    const found = ok(p.apply({ do: 'search', query: { cells: [p.hero(own)!.cell] } })).heroes!;
    expect(found.every((v) => v.level <= 20 && v.id !== own)).toBe(true);
    ok(p.apply({ do: 'look', cell: p.hero(own)!.cell }));
    expect(p.apply({ do: 'play', hero: own }).ok).toBe(true);
  });

  it('says of a hero at any hour what a search in that hour says', () => {
    const p = game(50);
    const met = ok(p.apply({ do: 'search', query: {} })).heroes!;
    ok(p.apply({ do: 'pass', hours: 4 }));
    const told = met.map((v) => p.hero(v.id)!);
    expect(new Set(told.map((v) => v.activity)).size).toBeGreaterThan(2);
    const now = new Map(ok(p.apply({ do: 'search', query: {} })).heroes!.map((v) => [v.id, v]));
    for (const v of told) if (now.has(v.id)) expect(now.get(v.id)).toEqual(v);
  });

  it('leaves a played hero where the player had them', () => {
    const p = game();
    const met = ok(p.apply({ do: 'search', query: { activities: ['hunting'], levels: [1, 25] } }));
    const { id } = met.heroes![0];
    ok(p.apply({ do: 'play', hero: id }));
    ok(p.apply({ do: 'pass', hours: 5 }));
    const { dir, activity } = p.hero(id)!;
    ok(p.apply({ do: 'leave', order: 'adventure', follow: false }));
    expect(p.hero(id)).toMatchObject({ dir, activity });
  });

  it('does as the four orders say, and brings the retired back', () => {
    for (const order of ['rest', 'settle', 'retire'] as const) {
      const p = game();
      const before = free(p) + held(p);
      const { id } = ok(p.apply({ do: 'create', role: 'archer' })).heroes![0];
      ok(p.apply({ do: 'gain', levels: 11 }));
      const left = ok(p.apply({ do: 'leave', order, follow: true })).heroes![0];
      expect(left.status).toBe(order === 'retire' ? 'retired' : 'followed');
      expect(free(p) + held(p)).toBe(before + (order === 'retire' ? 0 : 1));
      p.apply({ do: 'pass', hours: 24 * 200 });
      // At rest or retired nobody dies or learns.
      expect(p.hero(id)).toMatchObject({ level: 12, status: left.status });
      expect(lifeOf(p, id).join(' ')).toContain('level 12');
      if (order === 'retire') {
        ok(p.apply({ do: 'unretire', hero: id }));
        expect(p.hero(id)).toMatchObject({ level: 12, status: 'followed', order: 'adventure' });
      }
    }
  });

  it('refuses what cannot be, and changes nothing by it', () => {
    const p = game();
    const other = ok(p.apply({ do: 'look', cell: 11 })).heroes!.find((v) => v.side === 1)!;
    const before = JSON.stringify(p.save());
    const bad: Command[] = [
      { do: 'play', hero: other.id },
      { do: 'play', hero: '0.0.999' },
      { do: 'follow', hero: 'nobody' },
      { do: 'unfollow', hero: other.id },
      { do: 'unretire', hero: other.id },
      { do: 'gain', levels: 1 },
      { do: 'travel', to: 1 },
      { do: 'leave', order: 'rest', follow: true },
      { do: 'return', flag: 9 },
      { do: 'search', query: { flag: -1 } },
      { do: 'pass', hours: 0.5 },
      { do: 'look', cell: 999 },
    ];
    for (const c of bad) expect(p.apply(c).ok, JSON.stringify(c)).toBe(false);
    expect(JSON.stringify(p.save())).toBe(before);
  });
});
