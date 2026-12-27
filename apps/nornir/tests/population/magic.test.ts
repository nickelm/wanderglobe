import { describe, expect, it } from 'vitest';
import { Population, syntheticRegion } from '../../src/game/population';
import { reachLevel } from './checks';
import type { Setting, Verdict } from './checks';
import { MAGIC_FAULTS } from './faults';
import { Judge } from './judge';
import * as magic from './magic';
import type { MagicCheck } from './magic';

/** As many people as a real region has: the checks ask for shares of the use. */
const region = syntheticRegion({ wide: 12, high: 3, people: 4000 });
const RUN: Record<MagicCheck, (Kind?: Setting['Kind']) => Verdict> = {
  steady: (Kind) => magic.steady({ region, Kind }),
  rollCall: (Kind) => magic.rollCall({ region, Kind }, 120),
  convergence: (Kind) => magic.convergence({ region, Kind }),
  recovery: (Kind) => magic.recovery({ region, Kind }),
  forgetting: (Kind) => magic.forgetting({ region, Kind }),
};

describe('schools and resonance in the population (P-030, package 1)', () => {
  it.each(magic.MAGIC_CHECKS)('%s holds', (name) => {
    expect(RUN[name]().wrong).toEqual([]);
  });

  it('gives a hero their spell whoever else is looked at first, and after a reload in between', () => {
    const [a, b] = [0, 1].map(() => new Population(region, { side: 0 }));
    const cells = [3, 5, 7, 15, 20, 31];
    const met = (p: Population, order: readonly number[]): Map<string, string | undefined> => {
      const out = new Map<string, string | undefined>();
      let game = p;
      for (const cell of order) {
        const r = game.apply({ do: 'look', cell });
        if (r.ok) for (const v of r.heroes!) out.set(v.id, v.spell);
        game = Population.load(region, structuredClone(game.save()));
      }
      return out;
    };
    const [x, y] = [met(a, cells), met(b, [...cells].reverse())];
    expect(x.size).toBeGreaterThan(100);
    for (const [id, spell] of x) expect(y.get(id), id).toBe(spell);
  });

  it('teaches a recovered spell to the hero in hand first, and refuses what cannot be', () => {
    const j = new Judge(new Population(region, { side: 0 }));
    reachLevel(j, 10);
    const id = j.apply({ do: 'create', role: 'mage' });
    const hero = id.ok ? id.heroes![0].id : '';
    const lost = j.p.spells().find((s) => s.form === 'bolt' && !s.taught.some(Boolean))!.id;
    expect(j.apply({ do: 'recover', spell: lost }).ok).toBe(true);
    expect(j.p.hero(hero)!.spell).toBe(lost);
    expect(j.p.spells().find((s) => s.id === lost)!.users).toEqual([1, 0]);
    const before = JSON.stringify(j.p.save());
    expect(j.apply({ do: 'recover', spell: lost }).ok).toBe(false);
    expect(j.apply({ do: 'recover', spell: 'bolt.steam.1' }).ok).toBe(false);
    expect(j.apply({ do: 'forget', spell: lost, side: 1 }).ok).toBe(false);
    expect(j.apply({ do: 'forget', spell: lost, side: 7 }).ok).toBe(false);
    expect(JSON.stringify(j.p.save())).toBe(before);
    // The player's hero keeps it, whatever the trainers do.
    j.apply({ do: 'pass', hours: 24 * 90 });
    expect(j.p.hero(hero)!.spell).toBe(lost);
    expect(j.found()).toEqual([]);
  });
});

describe('a planted fault in the spells is caught', () => {
  it.each(MAGIC_FAULTS)('$check: $name', ({ check, name, Kind, says }) => {
    const { wrong } = RUN[check](Kind);
    if (process.env.SAY) console.log(`${check}: ${name}\n  ${wrong.slice(0, 3).join('\n  ')}`);
    expect(wrong.join('\n')).toMatch(says);
  });
});
