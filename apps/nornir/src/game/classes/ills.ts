/**
 * What makes a foe ill and what makes a friend well again (WP-2.242): the Shaman's disease, and the cure
 * that both healers of its realm have. The figures are the original's (`tests/shaman.test.ts`); how they
 * take hold is `../combat/ills.ts`.
 *
 * - **Diseased**, one moves slower and strikes weaker, a heal gives it half, and it gets no health back
 *   by itself. No damage ends it (D-1386).
 * - **A cure** ends a disease, and from the next rank on a blight too: the original has a spell for each,
 *   and one button holds both.
 */
import type { Build } from './build';
import { ranksAt } from './guard';
import { checkLevel, LEVELS } from './levels';
import type { LineId } from './lines';
import type { ClassId } from './sheets';

export type IllId = 'disease' | 'diseaseCloud' | 'cure';

/** What such a spell does. */
export type Ailing = { kind: 'disease'; lasts: number } | { kind: 'cure'; blights: boolean };

/** What a disease does to whoever has it: the shares its speed and strength are less by, and of a heal it gets. */
export const DISEASE = { slower: 0.15, weaker: 0.075, heals: 0.5 } as const;

export interface IllSpell {
  id: IllId;
  name: string;
  /** Seconds to cast it, before dexterity; 0 for one laid at once. */
  cast: number;
  mana: number;
  waits?: number;
  /** It comes to every foe within so far (m) of its target, or of its caster where it is its `own`. */
  area?: number;
  own?: true;
  does: Ailing;
}

interface IllRule {
  name: string;
  line?: LineId;
  from: Partial<Record<ClassId, number>>;
  /** By the level, or the line's rank. */
  of: (reached: number, mana: number) => Omit<IllSpell, 'id' | 'name'>;
}

const costs = (reached: number): number => Math.round(0.64 * reached);
/** Seconds: 60 at the first of the original's five, 180 at the last. */
const lasting = (reached: number): number => 60 + 2.86 * (reached - 5);
/** The level from which a disease comes to all round its target, and how far (m). */
export const SPREADS = { from: 27, area: 6, each: 0.1 } as const;

export const ILLS: Readonly<Record<IllId, IllRule>> = {
  disease: {
    name: 'Disease',
    from: { shaman: LEVELS.classAt },
    of: (l) => ({
      cast: 3,
      mana: costs(l),
      ...(l >= SPREADS.from ? { area: SPREADS.area + SPREADS.each * (l - SPREADS.from) } : {}),
      does: { kind: 'disease', lasts: lasting(l) },
    }),
  },
  diseaseCloud: {
    name: 'Disease cloud',
    line: 'caverns',
    from: { shaman: 27 },
    of: (r) => ({
      cast: 0,
      waits: 8,
      mana: costs(r),
      area: 7,
      own: true,
      does: { kind: 'disease', lasts: lasting(r) },
    }),
  },
  cure: {
    name: 'Cure',
    line: 'healing',
    from: { priest: 6, shaman: 6 },
    // For 6% of one's mana.
    of: (r, mana) => ({
      cast: 3,
      mana: Math.max(1, Math.round(0.06 * mana)),
      does: { kind: 'cure', blights: r >= 7 },
    }),
  },
};
export const ILL_IDS = Object.keys(ILLS) as IllId[];

/** Those one of a class has by its level and its lines, with that much mana at the most. */
export function illsAt(of: Build, mana: number): IllSpell[] {
  const level = checkLevel(of.level);
  const ranks = ranksAt(of);
  return ILL_IDS.flatMap((id): IllSpell[] => {
    const { name, line, from, of: make } = ILLS[id];
    const first = from[of.class];
    if (first === undefined || (line && level < LEVELS.classAt)) return [];
    const reached = line ? (ranks[line] ?? 0) : level;
    return reached < first ? [] : [{ id, name, ...make(reached, mana) }];
  });
}
