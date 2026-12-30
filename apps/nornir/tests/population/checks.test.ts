import { describe, expect, it } from 'vitest';
import { syntheticRegion } from '../../src/game/population';
import * as checks from './checks';
import type { Setting, Verdict } from './checks';
import { FAULTS } from './faults';
import type { CheckName } from './faults';

/** Two sides on 300 km by 75, so that a flag at a start does not reach the far end. */
const small = syntheticRegion({ wide: 12, high: 3 });
const others = ['1', '2', '3'].map((seed) => syntheticRegion({ wide: 12, high: 3, seed }));
/** 500 km across: most of it is out of reach, where the levels are still low. */
const wide = syntheticRegion({ wide: 20, high: 3 });
/** The same with as many people as a real region has, for what must hold within a tenth. */
const large = syntheticRegion({ wide: 12, high: 3, people: 5000 });

/**
 * The seven checks at a size for every run of the tests. The numbers of P-027 are the soak tool's
 * (`tools/population.preview.ts`), but where they fit here they stand.
 */
const RUN: Record<CheckName, (Kind?: Setting['Kind']) => Verdict> = {
  determinism: (Kind) => {
    const found = checks.determinism({ region: small, Kind }, Kind ? 40 : 1000);
    // A fault may need somebody on the road just as the game is saved, which not every world has.
    if (!Kind || found.wrong.length) return found;
    const wrong = others.flatMap((region) => checks.determinism({ region, Kind }, 8).wrong);
    return { ...found, wrong };
  },
  accounting: (Kind) => checks.accounting({ region: small, Kind }, Kind ? 1_500 : 10_000),
  balance: (Kind) => checks.balance({ region: large, Kind }, Kind ? 180 : 365),
  consistency: (Kind) => checks.consistency({ region: small, Kind }, Kind ? 1_000 : 1_500, Kind ? 60 : 120), // prettier-ignore
  agreement: (Kind) => checks.agreement({ region: large, Kind }, 150),
  gates: (Kind) => checks.gates({ region: wide, Kind }, Kind ? 200 : 1_000),
  budgets: (Kind) => checks.budgets({ region: small, Kind }, 3),
};

/** The time budgets hold on a quiet machine; the tests may share theirs, so the tool checks them. */
describe('the seven checks of the population (P-027, section 14)', () => {
  it.each(Object.keys(RUN).filter((k) => k !== 'budgets') as CheckName[])('%s holds', (name) => {
    expect(RUN[name]().wrong).toEqual([]);
  });
});

describe('a planted fault is caught', () => {
  it.each(FAULTS)('$check: $name', ({ check, name, Kind }) => {
    const { wrong } = RUN[check](Kind);
    if (process.env.SAY)
      console.log(`${check}: ${name}\n  ${wrong.slice(0, 3).join('\n  ').slice(0, 700)}`);
    expect(wrong).not.toEqual([]);
  });
});
