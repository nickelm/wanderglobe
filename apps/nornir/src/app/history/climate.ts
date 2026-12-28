/**
 * The climate of a district in words. The snapshot gives its rain as the mean over its cells and its
 * landscape as the commonest of them, so a desert behind one wet mountainside would seem to have the
 * rain of a jungle. These say what a district is made of, and whose the rain is.
 */
import type { HistorySnapshot } from '../../history/snapshot/format';
import { BIOMES } from '../../history/snapshot/tables';
import type { BiomeName } from '../../history/snapshot/tables';
import { count } from './dom';

export interface Landscape {
  biome: BiomeName;
  /** Of the district's cells, 0..1. */
  share: number;
}

/** What a district is made of, the commonest first. */
export function landscapesOf(snapshot: Readonly<HistorySnapshot>, region: number): Landscape[] {
  const { grid, regions } = snapshot;
  const cells = new Map<number, number>();
  let all = 0;
  grid.region.forEach((r, c) => {
    if (r !== region) return;
    all++;
    cells.set(grid.biome[c], (cells.get(grid.biome[c]) ?? 0) + 1);
  });
  // Of two as common as each other, the one the snapshot names comes first.
  const first = regions.biome[region];
  return [...cells]
    .sort((a, b) => b[1] - a[1] || Number(b[0] === first) - Number(a[0] === first) || a[0] - b[0])
    .map(([biome, n]) => ({ biome: BIOMES[biome], share: n / all }));
}

/** Dry landscapes, and the most rain a year (mm) that anyone would expect of each. */
const DRY: Partial<Record<BiomeName, number>> = {
  'hot desert': 500,
  'rocky desert': 500,
  'red rock desert': 500,
  'fog desert': 500,
  'cold desert': 500,
  shrubland: 1500,
  savanna: 1500,
  'temperate grassland': 1500,
};
/** Of a district's landscapes, those worth a word, and the most that are named. */
const NAMED = { share: 0.1, most: 3 } as const;

const listed = (words: readonly string[]): string =>
  words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** To stand after an area: "of taiga", or "of fog desert (46%), cloud forest (25%) and tropical seasonal forest (11%)". */
export function groundWords(list: readonly Landscape[]): string {
  const said = list.filter((x, k) => k === 0 || x.share >= NAMED.share).slice(0, NAMED.most);
  if (said.length === 1) return `of ${said[0].biome}`;
  return `of ${listed(said.map((x) => `${x.biome} (${Math.round(100 * x.share)}%)`))}`;
}

/** The temperature and the rain, and where it falls if that is not where most of the district lies. */
export function climateWords(
  temperature: number,
  rain: number,
  list: readonly Landscape[],
): string {
  const words = `${temperature.toFixed(0)} °C and ${count(rain)} mm of rain`.replace('-', '−');
  if (list.length < 2) return words;
  const most = list[0].biome;
  const wet = list.filter((x) => DRY[x.biome] === undefined).slice(0, 2);
  if (rain <= (DRY[most] ?? Infinity) || wet.length === 0) return `${words} on average`;
  return `${words} on average, most of it on the ${listed(wet.map((x) => x.biome))} and little on the ${most}`;
}
