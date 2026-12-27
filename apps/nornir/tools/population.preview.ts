/**
 * The soak of the population (P-027, section 14, package 1; WP-3.3): the seven checks at the numbers
 * the proposal gives, on real regions of real worlds, and a report a person can read.
 *
 *   npx vitest run --config apps/nornir/vitest.tools.config.ts tools/population.preview.ts
 *
 * env: `WORLDS` a list of seeds (1983 by default, whose snapshot is committed); `SNAPSHOTS` a folder of
 * other worlds' snapshots, `s-<seed>.json` (one that is not there is built, about a minute, and kept in
 * tools/out/history/snapshots); `CHECKS` a list of the checks to run; `SIDE` the player's side.
 * After the seven come the five of the spells (P-030, package 1); `CHECKS=sensitivity` pushes their laws to
 * where resonance begins to swing by itself, which is a study and no check (a minute and a half).
 * Writes tools/out/population-<seed>.md with its picture, resonance-<seed>.svg, and a table of all worlds, population-checks.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import {
  buildWorld,
  DEFAULT_PLANET_PARAMS,
  GENERATOR_VERSION,
} from '@nickelm/wanderglobe/contract';
import { expect, it } from 'vitest';
import { ACTIVITIES, BANDS, lifeOf, regionOf } from '../src/game/population';
import type { Region } from '../src/game/population';
import { decodeSnapshot, encodeSnapshot, simulateHistory } from '../src/history';
import type { HistorySnapshot } from '../src/history';
import { buildSnapshot } from '../src/history/snapshot/build';
import { SNAPSHOT_VERSION } from '../src/history/snapshot/format';
import * as checks from '../tests/population/checks';
import type { Day, Verdict } from '../tests/population/checks';
import * as magic from '../tests/population/magic';
import { describeResonance, drawResonance, storyYear } from './population/resonance';

const NAMES = ['determinism', 'accounting', 'balance', 'consistency', 'agreement', 'gates', 'budgets', ...magic.MAGIC_CHECKS] as const; // prettier-ignore
type Name = (typeof NAMES)[number];

const root = join(import.meta.dirname, 'out');
const worlds = (process.env.WORLDS ?? '1983').split(',');
const chosen = (process.env.CHECKS?.split(',') ?? NAMES) as readonly (Name | 'sensitivity')[];
const side = Number(process.env.SIDE ?? '0');

function snapshotOf(world: string): HistorySnapshot {
  const given = process.env.SNAPSHOTS && resolve(process.env.SNAPSHOTS, `s-${world}.json`);
  const committed = join(import.meta.dirname, `../assets/history/snapshot-${world}.json`);
  const built = join(root, 'history/snapshots', `${world}-g${GENERATOR_VERSION}-s${SNAPSHOT_VERSION}.json`); // prettier-ignore
  const file = [given, committed, built].find((f) => f && existsSync(f));
  if (file) return decodeSnapshot(readFileSync(file, 'utf8'));
  const seed = /^\d+$/.test(world) ? Number(world) : world;
  const snapshot = buildSnapshot(buildWorld({ ...DEFAULT_PLANET_PARAMS, seed }));
  mkdirSync(join(root, 'history/snapshots'), { recursive: true });
  writeFileSync(built, encodeSnapshot(snapshot));
  return snapshot;
}

const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
const table = (
  head: readonly string[],
  rows: readonly (readonly (string | number)[])[],
): string[] => [row(head), row(head.map(() => '---')), ...rows.map(row)];
const sums: { world: string; verdicts: Partial<Record<Name, Verdict>> }[] = [];

it.each(worlds)(
  'the population of world %s',
  (world) => {
    mkdirSync(root, { recursive: true });
    const snapshot = snapshotOf(world);
    const region = regionOf(simulateHistory(snapshot), snapshot);
    const s = { region, side };
    const load = loadavg()[0].toFixed(1);
    const verdicts: Partial<Record<Name, Verdict>> = {};
    const out: string[] = [`# The population of world ${world}`, '', ...describeRegion(region), ''];
    const wants = (n: Name): boolean => chosen.includes(n);

    // The budgets first, before the long runs fill the heap.
    const budgets = wants('budgets') ? checks.budgets(s) : undefined;
    if (wants('determinism')) verdicts.determinism = checks.determinism(s);
    if (wants('accounting')) verdicts.accounting = checks.accounting(s);
    const year = wants('balance') ? checks.balance(s) : undefined;
    const lives = wants('consistency') || wants('gates') ? checks.consistency(s) : undefined;
    const agreement = wants('agreement') ? checks.agreement(s) : undefined;
    if (year) verdicts.balance = year;
    if (lives) {
      const { judge } = lives;
      verdicts.consistency = lives;
      verdicts.gates = {
        wrong: lives.gates,
        found: `${judge.searches} searches, ${judge.flags.length} flags, the best level at the end ${judge.best}`,
      };
    }
    if (agreement) verdicts.agreement = agreement;
    if (budgets) verdicts.budgets = budgets;
    for (const n of magic.MAGIC_CHECKS) if (wants(n)) verdicts[n] = magic[n](s);
    sums.push({ world, verdicts });

    out.push('## The checks', '');
    out.push(...table(['Check', 'Holds', 'Measured'], NAMES.filter((n) => verdicts[n]).map((n) => [n, verdicts[n]!.wrong.length === 0 ? 'yes' : `**no**: ${verdicts[n]!.wrong.join('; ')}`, verdicts[n]!.found])), ''); // prettier-ignore
    if (budgets)
      out.push(`## Budgets`, '', `Load of the machine at the start ${load}, on ${cpus().length} cores.`, '', ...table(['What', 'Measured', 'At most', ''], budgets.budgets.map((b) => [b.what, b.got.toFixed(2), b.most.toFixed(2), b.unit])), ''); // prettier-ignore
    if (agreement)
      out.push('## The seen and the field', '', `Standard errors apart at most ${checks.TOLERANCE}.`, '', ...table(['What', 'Seen heroes', 'By the field’s rate', 'Standard errors'], agreement.rates.map((x) => [x.what, x.got, x.expected.toFixed(0), x.z.toFixed(1)])), ''); // prettier-ignore
    if (wants('steady')) {
      const story = storyYear(s);
      const picture = `resonance-${world}.svg`;
      writeFileSync(join(root, picture), drawResonance(story, `The spells of world ${world} over a year`)); // prettier-ignore
      out.push(...describeResonance(region, story, picture, table));
    }
    if (chosen.includes('sensitivity'))
      out.push('## Where resonance begins to swing by itself', '', 'From 1 on the edge foretells a swing that never dies out.', '', ...table(['Laws', 'Edge', 'Widest swing', 'Spread beside chance', 'Echo'], magic.sensitivity(s).map((t) => [t.what, t.edge.toFixed(2), `${(100 * t.swing).toFixed(1)}%`, t.noise.toFixed(2), t.echo.toFixed(2)])), ''); // prettier-ignore
    if (year) out.push(...describeYear(region, year.days));
    if (lives) out.push(...describeLives(lives.judge));

    writeFileSync(join(root, `population-${world}.md`), out.join('\n'));
    const failed = NAMES.flatMap((n) => verdicts[n]?.wrong.map((w) => `${n}: ${w}`) ?? []);
    expect(failed).toEqual([]);
  },
  1_200_000,
);

it('reports', () => {
  const lines = table(
    ['World', ...NAMES.filter((n) => chosen.includes(n))],
    sums.map(({ world, verdicts }) => [
      world,
      ...NAMES.filter((n) => chosen.includes(n)).map((n) => {
        const v = verdicts[n];
        return v ? `${v.wrong.length === 0 ? 'holds' : `**FAILS** ${v.wrong.join('; ')}`}: ${v.found}` : ''; // prettier-ignore
      }),
    ]),
  );
  writeFileSync(join(root, 'population-checks.md'), lines.join('\n'));
  console.log(lines.join('\n'));
});

function describeRegion(region: Region): string[] {
  const { cells, sides } = region;
  const roads = cells.flatMap((c) => c.ways).filter((w) => w.road).length / 2;
  return [
    `${cells.length} cells, ${cells.filter((c) => c.border).length} of them borderland; ${roads} of ${cells.flatMap((c) => c.ways).length / 2} ways between them follow a road; ${region.deeds.length} deeds of the history with room for a claimant.`,
    '',
    ...table(
      ['Side', 'Cells', 'People', 'Start', 'Stances'],
      sides.map((x, k) => [
        x.name,
        cells.filter((c) => c.side === k).length,
        Math.round(x.people),
        cells[x.start].settlements[0].name,
        x.stances.join(', '),
      ]),
    ),
  ];
}

function describeYear(region: Region, days: readonly Day[]): string[] {
  const out: string[] = ['## The field over a year', ''];
  region.sides.forEach((x, k) => {
    const rows: (string | number)[][] = [];
    for (let d = 0; d < days.length; d += 28) {
      const part = days.slice(Math.max(1, d - 27), d + 1);
      const sum = (of: 'arrivals' | 'losses' | 'retirements'): number =>
        part.reduce((n, day) => n + (day[of][k] ?? 0), 0);
      const day = days[d];
      rows.push([
        d,
        day.total[k],
        ...day.bands[k],
        sum('arrivals'),
        sum('losses'),
        sum('retirements'),
      ]);
    }
    out.push(`### ${x.name}`, '', 'By band of levels; arrivals, losses and retirements of the 28 days before.', ''); // prettier-ignore
    out.push(...table(['Day', 'All', ...Array.from({ length: BANDS }, (_, b) => `${5 * b + 1}–${5 * b + 5}`), 'Arrived', 'Lost', 'Retired'], rows), ''); // prettier-ignore
    out.push(...table(['At noon of day', ...ACTIVITIES], days.flatMap((day, d) => (d > 0 && d % 60 === 0 ? [[d, ...day.noon[k]]] : []))), ''); // prettier-ignore
  });
  return out;
}

/**
 * Ten lives: the player's first hero, four of those with a deed to their name and five of all, each spread
 * evenly over those who were seen on four days or more, in the order they were first met.
 */
function describeLives(j: ReturnType<typeof checks.consistency>['judge']): string[] {
  const daysOf = (seen: readonly { hour: number }[]): number =>
    new Set(seen.map((s) => Math.floor(s.hour / 24))).size;
  const often = [...j.sightings].filter(([, seen]) => daysOf(seen) >= 4).map(([id]) => id);
  const doers = new Set(j.p.deeds().flatMap((d) => d.claimants));
  const some = (from: readonly string[], n: number): string[] =>
    Array.from({ length: n }, (_, k) => from[Math.floor(((k + 0.5) * from.length) / n)]);
  const ten = new Set([
    [...j.sightings.keys()][0],
    ...some(
      often.filter((id) => doers.has(id)),
      4,
    ),
    ...some(often, 5),
  ]);
  const out = ['## Ten lives', '', 'The first is the player’s own; four have a deed to their name; five are any.', '']; // prettier-ignore
  for (const id of ten) {
    if (!id) continue;
    const [first, ...rest] = lifeOf(j.p, id, j.sightings.get(id));
    out.push(`### ${first.split(',')[0]} (${id})`, '', first, '', ...rest.map((x) => `- ${x}`), '');
  }
  return out;
}
