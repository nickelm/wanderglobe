/**
 * How the languages of a world sound beside each other (P-053, Section 6): whether a reader could
 * tell them apart, whether kin sound like kin, and whether the far ones sound strange. A reader is
 * stood in for by the letters: runs of three in a word.
 */
import type { LanguageId, NameType, PaletteId } from '../../src/naming';
import { PALETTES_OF_RING } from '../../src/naming';
import { unlikeness } from '../../src/naming/language';
import { Naming } from '../../src/naming/service';

const TRAIN = 500;
const TEST = 200;
const FACTS = [
  'ford', 'river', 'hill', 'marsh', 'harbor', 'sea', 'forest', 'oak', 'pine', 'stone', 'old', 'cold',
  'high', 'wolf', 'bear', 'iron', 'salt', 'pass', 'valley', 'meadow', 'black', 'white', 'red', 'deep',
  'bridge', 'lake', 'island', 'shrine', 'market',
] as const; // prettier-ignore

function trigrams(name: string): string[] {
  const text = `  ${name.toLowerCase()} `;
  return Array.from({ length: text.length - 2 }, (_, i) => text.slice(i, i + 3));
}
type Profile = Map<string, number>;
function profileOf(names: readonly string[]): Profile {
  const p: Profile = new Map();
  for (const t of names.flatMap(trigrams)) p.set(t, (p.get(t) ?? 0) + 1);
  return p;
}
/** 0 for the same runs as often, 1 for none in common. */
function apart(a: Profile, b: Profile): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (const [t, n] of a) dot += n * (b.get(t) ?? 0);
  for (const n of a.values()) aa += n * n;
  for (const n of b.values()) bb += n * n;
  return 1 - dot / Math.sqrt(aa * bb);
}
function ranks(xs: readonly number[]): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && order[j].x === order[i].x) j++;
    for (let k = i; k < j; k++) out[order[k].i] = (i + j - 1) / 2;
    i = j;
  }
  return out;
}
/** Spearman's correlation, ties shared. */
export function rankCorrelation(xs: readonly number[], ys: readonly number[]): number {
  const [a, b] = [ranks(xs), ranks(ys)];
  const mean = (xs.length - 1) / 2;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  a.forEach((x, i) => {
    ab += (x - mean) * (b[i] - mean);
    aa += (x - mean) ** 2;
    bb += (b[i] - mean) ** 2;
  });
  return ab / Math.sqrt(aa * bb);
}

export interface Sound {
  /** Part of unseen names given to their own language, and to a language of their family. */
  language: number;
  family: number;
  /**
   * How often a pair of one family sounds closer than a pair of strangers. A rank correlation over
   * all pairs, as P-053 asked, says less: most pairs are strangers and tie, so it stops at 0.39.
   */
  related: number;
  /** Mean unlikeness from home, by ring. */
  rings: number[];
  /** The least part of its draws that a language's filter passes. */
  passes: number;
}

/** One world of thirteen living languages: ten peoples, three of which have parted, 900 years on. */
export function soundOf(seed: string): Sound {
  const naming = new Naming(seed);
  const protos = PALETTES_OF_RING.flatMap((ps, ring) =>
    ps.map((palette) => naming.found({ key: palette, palette, ring, year: 0 })),
  );
  // Two peoples part early and one late, and one of the daughters parts again.
  const daughters: LanguageId[] = [];
  const part = (of: LanguageId, year: number): LanguageId => {
    const d = naming.split(of, { key: `daughter/${of}/${year}`, year });
    daughters.push(d);
    return d;
  };
  naming.advance(200);
  const early = part(protos[0], 200);
  part(protos[2], 200);
  naming.advance(500);
  part(early, 500);
  part(protos[5], 500);
  naming.advance(900);
  const all = [...protos, ...daughters];
  const names = all.map((language) => {
    const out: string[] = [];
    for (let i = 0; out.length < TRAIN + TEST; i++) {
      const type: NameType = i % 2 === 0 ? 'settlement' : 'person';
      const n = naming.coin({
        entity: `${type}/${language}/${i}`,
        type,
        language,
        year: 900,
        reason: { fact: 'a test' },
        licensed: type === 'person' ? undefined : FACTS.map((c, k) => [c, 1 + ((i + k) % 3)] as const), // prettier-ignore
        scope: `of/${language}`,
      });
      out.push(n.native);
    }
    return out;
  });
  const families = all.map((l) => naming.languages[l].family);
  const learned = names.map((n) => profileOf(n.slice(0, TRAIN)));
  const sizes = learned.map((p) => [...p.values()].reduce((a, b) => a + b, 0));
  const kinds = new Set(learned.flatMap((p) => [...p.keys()])).size;
  let right = 0;
  let kin = 0;
  names.forEach((of, l) =>
    of.slice(TRAIN).forEach((name) => {
      const scores = learned.map(
        (p, k) =>
        trigrams(name).reduce((s, t) => s + Math.log(((p.get(t) ?? 0) + 0.1) / (sizes[k] + 0.1 * kinds)), 0), // prettier-ignore
      );
      const guess = scores.indexOf(Math.max(...scores));
      if (guess === l) right++;
      if (families[guess] === families[l]) kin++;
    }),
  );
  const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b, k) => ({ a, b, i, j: i + 1 + k })));
  const sounds = pairs.map((p) => apart(learned[p.i], learned[p.j]));
  const tree = pairs.map((p) => naming.distance(p.a, p.b));
  const near = sounds.filter((_, k) => tree[k] < 0.85);
  const strange = sounds.filter((_, k) => tree[k] >= 0.85);
  const closer =
    near.reduce((n, x) => n + strange.filter((y) => x < y).length, 0) /
    (near.length * strange.length);
  const letters = names.map((n) => {
    const p: Profile = new Map();
    for (const c of n.join('').toLowerCase()) p.set(c, (p.get(c) ?? 0) + 1);
    return p;
  });
  const rings = [1, 2, 3].map((ring) => {
    const far = protos.filter((p) => naming.languages[p].ring === ring);
    return far.reduce((s, p) => s + apart(letters[0], letters[all.indexOf(p)]), 0) / far.length;
  });
  const passes = naming.report().languages.map(({ draws, refused }) => {
    const no = Object.entries(refused).reduce((s, [k, n]) => (k.includes('/') || k === 'taken' || k === 'taboo' ? s : s + n), 0); // prettier-ignore
    return (draws - no) / draws;
  });
  return {
    language: right / (all.length * TEST),
    family: kin / (all.length * TEST),
    related: closer,
    rings,
    passes: Math.min(...passes),
  };
}

/**
 * Rank correlation, within one family of nine languages, of how unlike the same words are in two of
 * them with how far apart the two stand in the tree, by the sound laws between them.
 */
export function kinOf(seed: string, palette: PaletteId): number {
  const naming = new Naming(`${seed}/kin`);
  const root = naming.found({ key: palette, palette, ring: 1, year: 0 });
  const all = [root];
  // Whose daughter each is, and when: two old branches with branches of their own.
  const splits = [[0, 200], [0, 400], [1, 500], [2, 600], [1, 800], [0, 900], [3, 1000], [2, 1100]]; // prettier-ignore
  for (const [of, year] of splits) {
    naming.advance(year);
    all.push(naming.split(all[of], { key: `kin/${all.length}`, year }));
  }
  naming.advance(1500);
  // The same word in both, as a traveler hears it: "Kessmoor" and "Kestamora".
  const free = all.map((l) => naming.tongues[l].free);
  const unlike = (i: number, j: number): number =>
    free[i].reduce((sum, w, k) => sum + unlikeness(w, free[j][k]), 0) / free[i].length;
  const pairs = all.flatMap((_, i) => all.slice(i + 1).map((_b, k) => [i, i + 1 + k] as const));
  return rankCorrelation(
    pairs.map(([i, j]) => unlike(i, j)),
    pairs.map(([i, j]) => naming.distance(all[i], all[j])),
  );
}
