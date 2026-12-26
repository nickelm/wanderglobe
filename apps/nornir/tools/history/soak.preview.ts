/**
 * Runs many histories on one snapshot, checks each record and gathers the statistics:
 *
 *   SEEDS=24 PART=1/3 npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/soak.preview.ts
 *
 * Env: `SEEDS` (a count or a list, 24), `PART` (`k/n`, to share the seeds between processes),
 * `SNAPSHOT` (a file; seed 1983's otherwise), `TWICE=1` runs each seed again and compares, `OUT`.
 * Each seed leaves `tools/out/history/<world>/<seed>.json`; every process then writes the table and
 * the distributions of all seeds found there to `soak.md`.
 *
 * With a list of worlds it judges each by the criteria of WP-3.2 (`verify/worlds.ts`) instead:
 *
 *   WORLDS=1,2,3 PART=1/2 npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/soak.preview.ts
 *
 * `SEEDS` is then how many histories to tell on each: 1 is the world's own, the one a player gets,
 * and those after it are `history-1`, `history-2` … The snapshot of a world is built once, about 16 s,
 * into `CACHE` (`tools/out/history/snapshots`), under a name with the versions it depends on. `OUT` is
 * `tools/out/history/worlds`: `<world>.<history>.json`, `empires-<world>.md` and the table `worlds.md`.
 * `KEEP=1` lets the run pass when a criterion fails, for a count of failures.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HistoryRecord, HistoryStats } from '../../src/history';
import {
  checkRecord,
  decodeSnapshot,
  FALL_CAUSES,
  HALL_BEINGS,
  PEOPLES,
  quantile,
  SIEGE_ENDS,
  simulateHistory,
  statsOf,
  WORK_KINDS,
} from '../../src/history';
import { soakWorlds } from './worlds';

const worlds = process.env.WORLDS?.split(',').filter((w) => w !== '');
const file = resolve(
  process.env.SNAPSHOT ?? join(import.meta.dirname, '../../assets/history/snapshot-1983.json'),
);
const text = readFileSync(file, 'utf8');
const snapshot = decodeSnapshot(text);
const out = resolve(
  process.env.OUT ?? join(import.meta.dirname, `../out/history/${snapshot.source.seed}`),
);
const asked = process.env.SEEDS ?? '24';
const seeds = asked.includes(',')
  ? asked.split(',')
  : Array.from({ length: Number(asked) }, (_, i) => `history-${i + 1}`);
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);

const digestOf = (record: HistoryRecord): string =>
  createHash('sha256').update(JSON.stringify(record)).digest('hex').slice(0, 16);

interface Run {
  stats: HistoryStats;
  wrong: string[];
  digest: string;
  ms: number;
}

describe.runIf(worlds)('worlds', () => soakWorlds(worlds ?? []));

describe.skipIf(worlds)('histories', () => {
  it.each(seeds.filter((_, i) => i % parts === part - 1))('%s holds', (seed) => {
    const t0 = performance.now();
    const record = simulateHistory(snapshot, { seed });
    const ms = performance.now() - t0;
    const digest = digestOf(record);
    if (process.env.TWICE) expect(digestOf(simulateHistory(snapshot, { seed }))).toBe(digest);
    const run: Run = { stats: statsOf(record, snapshot), wrong: checkRecord(record), digest, ms };
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${seed}.json`), JSON.stringify(run));
    expect(run.wrong).toEqual([]);
  });

  it('reports', () => {
    const runs = readdirSync(out)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(out, f), 'utf8')) as Run)
      .sort((a, b) => a.stats.seed.localeCompare(b.stats.seed, 'en', { numeric: true }));
    const report = tell(runs);
    writeFileSync(join(out, 'soak.md'), report);
    console.log(report);
  });
});

function tell(runs: readonly Run[]): string {
  const all = runs.map((r) => r.stats);
  const pct = (x: number): string => `${Math.round(100 * x)}%`;
  const fine = (x: number): string => `${(100 * x).toFixed(1)}%`;
  const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
  const rule = (n: number): string => row(Array.from({ length: n }, () => '---'));
  const spread = (
    name: string,
    values: readonly number[],
    show: (x: number) => string = String,
  ): string => {
    const v = [...values].sort((a, b) => a - b);
    return row([name, ...[0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((q) => show(quantile(v, q)))]);
  };
  const flat = (f: (s: HistoryStats) => readonly number[]): number[] => all.flatMap((s) => f(s));
  return [
    `${runs.length} histories on the snapshot of seed ${snapshot.source.seed} (${snapshot.digest}); ${runs.filter((r) => r.wrong.length > 0).length} with broken invariants, ${all.filter((s) => s.flags.length > 0).length} flagged, ${new Set(runs.map((r) => r.digest)).size} distinct.`,
    '',
    row(['Measure', 'Least', '10%', '25%', 'Median', '75%', '90%', 'Most']),
    rule(8),
    spread(
      'Realm lifespan, ended realms (years)',
      flat((s) => s.lifespans),
    ),
    spread(
      'Realm size at its peak (districts)',
      flat((s) => s.peaks),
    ),
    spread(
      'Realms per history',
      all.map((s) => s.realms),
    ),
    spread(
      'Realms today',
      all.map((s) => s.living),
    ),
    spread(
      'Wars per history',
      all.map((s) => s.wars),
    ),
    spread(
      'War length (years)',
      flat((s) => s.warYears),
    ),
    spread(
      'Dead in war per history',
      all.map((s) => s.warDead),
    ),
    spread(
      'Empires proclaimed',
      all.map((s) => s.empires),
    ),
    spread(
      'Collapses',
      all.map((s) => s.collapses),
    ),
    spread(
      'Plagues',
      all.map((s) => s.plagues),
    ),
    spread(
      'Schisms',
      all.map((s) => s.schisms),
    ),
    spread(
      'Times a shard stirred',
      all.map((s) => s.corruptions),
    ),
    spread(
      'Cultures today',
      all.map((s) => s.livingCultures),
    ),
    spread(
      'Faiths today',
      all.map((s) => s.livingFaiths),
    ),
    spread(
      'Factions',
      all.map((s) => s.factions.length),
    ),
    spread(
      'Faction size (share of the people)',
      flat((s) => s.factions),
      pct,
    ),
    spread(
      'Largest realm ever (share of peopled land)',
      all.map((s) => s.dominance.most),
      pct,
    ),
    spread(
      'Largest realm today',
      all.map((s) => s.dominance.now),
      pct,
    ),
    spread(
      'Longest quiet after year 500 (years)',
      all.map((s) => s.quiet.years),
    ),
    spread(
      'People today',
      all.map((s) => Math.round(s.people)),
    ),
    spread(
      'Settlements today',
      all.map((s) => s.standing),
    ),
    spread(
      'Cities today',
      all.map((s) => s.cities),
    ),
    spread(
      'Kinds of people, of five',
      all.map((s) => s.peoples),
    ),
    ...PEOPLES.map((kind) =>
      spread(
        `Share of the people: ${kind}`,
        all.map((s) => s.kinds[kind]),
        fine,
      ),
    ),
    ...(['dvärgar', 'vättar'] as const).flatMap((kind) => [
      spread(
        `Under the ground (mostly by rule), of the ${kind}`,
        all.map((s) => s.under[kind].share),
        pct,
      ),
      spread(
        `Counted in a named settlement there, of the ${kind}`,
        all.map((s) => s.under[kind].named),
        pct,
      ),
      spread(
        `Settlements under the ground: ${kind}`,
        all.map((s) => s.under[kind].settlements),
      ),
    ]),
    spread(
      'Levels of a hall today',
      flat((s) => s.levels),
    ),
    spread(
      'Median relief where dvärgar live (m)',
      all.map((s) => s.relief!.dvärgar),
      (x) => x.toFixed(1),
    ),
    spread(
      'Median relief of the peopled land (m)',
      all.map((s) => s.relief!.land),
      (x) => x.toFixed(1),
    ),
    spread(
      'Halls a war left hungry',
      all.map((s) => s.hungry),
    ),
    ...FALL_CAUSES.map((cause) =>
      spread(
        `Halls that fell: ${cause}`,
        all.map((s) => s.falls[cause]),
      ),
    ),
    spread(
      'Halls that fell in all',
      all.map((s) => FALL_CAUSES.reduce((n, k) => n + s.falls[k], 0)),
    ),
    spread(
      'Fallen halls today',
      all.map((s) => s.fallen.today),
    ),
    spread(
      'Of them held by something',
      all.map((s) => s.fallen.held),
    ),
    spread(
      'Fallen halls lived in again',
      all.map((s) => s.fallen.again),
    ),
    ...HALL_BEINGS.map((being) =>
      spread(
        `Halls ever held by: ${being}`,
        all.map((s) => s.holders[being]),
      ),
    ),
    ...SIEGE_ENDS.map((end) =>
      spread(
        `Sieges of halls ended by: ${end}`,
        all.map((s) => s.sieges[end]),
      ),
    ),
    spread(
      'Deep roads',
      all.map((s) => s.deepRoads),
    ),
    spread(
      'Wars for the valley that feeds a hall',
      all.map((s) => s.hallWars.valley),
    ),
    spread(
      'Wars for a vein',
      all.map((s) => s.hallWars.vein),
    ),
    ...(['vättar', 'dvärgar'] as const).map((kind) =>
      spread(
        `Of the ${kind}, those who live beneath others`,
        all.map((s) => s.below[kind]),
        pct,
      ),
    ),
    spread(
      'Districts with a stratum below today',
      all.map((s) => s.below.districts),
    ),
    spread(
      'Of them under another lord than the fields',
      all.map((s) => s.below.otherLord),
    ),
    spread(
      'Of them under none',
      all.map((s) => s.below.noLord),
    ),
    spread(
      'Terms agreed with those below',
      all.map((s) => s.below.tenancies),
    ),
    spread(
      'Of them in force today',
      all.map((s) => s.below.inForce),
    ),
    spread(
      'Caves ever used',
      all.map((s) => s.caves.used),
    ),
    spread(
      'Caves used today',
      all.map((s) => s.caves.today),
    ),
    ...WORK_KINDS.flatMap((kind) =>
      (
        [
          ['begun', 'begun'],
          ['finished', 'finished'],
          ['givenUp', 'given up'],
          ['failed', 'failed after they were done'],
        ] as const
      ).map(([key, words]) =>
        spread(
          `Works ${words}: ${kind}`,
          all.map((s) => s.works[kind][key]),
        ),
      ),
    ),
    spread(
      'Works begun in all',
      all.map((s) => WORK_KINDS.reduce((n, k) => n + s.works[k].begun, 0)),
    ),
    spread(
      'Fleets lost on the way round a neck',
      all.map((s) => s.fleets.lost),
    ),
    spread(
      'Canals dug for a lost fleet',
      all.map((s) => s.fleets.canals),
    ),
    spread(
      'Events that name a canal or causeway as a cause (its end and tombs aside)',
      all.map((s) => s.ledBy.ways),
    ),
    spread(
      'Events that name any work so',
      all.map((s) => s.ledBy.works),
    ),
    spread(
      'Share of the events that are about works',
      all.map((s) => s.workShare.events),
      fine,
    ),
    spread(
      'Districts whose capacity a work changes today',
      all.map((s) => s.workShare.regions),
      fine,
    ),
    spread(
      'Most people at one work',
      all.map((s) => s.labor.most),
    ),
    spread(
      'Dead at works',
      all.map((s) => s.labor.dead),
    ),
    spread(
      'Time of a run (s)',
      runs.map((r) => r.ms / 1000),
      (x) => x.toFixed(1),
    ),
    spread(
      'Hostile pairs of factions',
      all.map((s) => s.hostilePairs),
    ),
    spread(
      'Allied pairs of factions',
      all.map((s) => s.alliedPairs),
    ),
    spread(
      'Ruins',
      all.map((s) => s.ruins),
    ),
    spread(
      'Unclaimed deeds',
      all.map((s) => s.deeds),
    ),
    '',
    `${all.filter((s) => s.works.canal.begun > 0).length} of ${all.length} histories began a canal, ${all.filter((s) => s.works.canal.finished > 0).length} finished one, ${all.filter((s) => s.ledBy.ways > 0).length} have an event that follows from a way a work opened.`,
    '',
    row([
      'Seed',
      'Realms (today)',
      'Median life',
      'Wars',
      'Largest realm',
      'Factions',
      'Flags',
      'Digest',
    ]),
    rule(8),
    ...runs.map(({ stats: s, wrong, digest }) =>
      row([
        s.seed,
        `${s.realms} (${s.living})`,
        quantile(s.lifespans, 0.5),
        s.wars,
        `${pct(s.dominance.most)} in ${s.dominance.year}`,
        s.factions.map(pct).join(', '),
        [...s.flags, ...wrong].join('; ') || 'none',
        digest,
      ]),
    ),
    '',
  ].join('\n');
}
