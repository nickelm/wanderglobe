/** Tells histories on a list of worlds and judges each; `soak.preview.ts` with `WORLDS` runs it. */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildWorld,
  DEFAULT_PLANET_PARAMS,
  GENERATOR_VERSION,
} from '@nickelm/wanderglobe/contract';
import { expect, it } from 'vitest';
import type { Criterion, Drift, HistorySnapshot, Verdict } from '../../src/history';
import {
  checkRecord,
  CRITERIA,
  decodeSnapshot,
  driftOf,
  driftOfLargest,
  empireReport,
  encodeSnapshot,
  judgeWorld,
  livesOf,
  simulateHistory,
  statsOf,
} from '../../src/history';
import { buildSnapshot } from '../../src/history/snapshot/build';
import { SNAPSHOT_VERSION } from '../../src/history/snapshot/format';

const root = join(import.meta.dirname, '../out/history');
const cache = resolve(process.env.CACHE ?? join(root, 'snapshots'));
const out = resolve(process.env.OUT ?? join(root, 'worlds'));

interface Judged {
  world: string;
  history: string;
  verdicts: Record<Criterion, Verdict>;
  drifts: Drift[];
  /** The drift of each faction's largest culture, which nothing chose by its drift. */
  largest: number[];
  flags: string[];
  ms: number;
}

/** The snapshot of a world, built the first time it is asked for. */
function snapshotOf(world: string): HistorySnapshot {
  const file = join(cache, `${world}-g${GENERATOR_VERSION}-s${SNAPSHOT_VERSION}.json`);
  if (!existsSync(file)) {
    const seed = /^\d+$/.test(world) ? Number(world) : world;
    const text = encodeSnapshot(buildSnapshot(buildWorld({ ...DEFAULT_PLANET_PARAMS, seed })));
    mkdirSync(cache, { recursive: true });
    // Whole or not at all: another process may look for it.
    writeFileSync(`${file}.${process.pid}`, text);
    renameSync(`${file}.${process.pid}`, file);
  }
  return decodeSnapshot(readFileSync(file, 'utf8'));
}

export function soakWorlds(worlds: readonly string[]): void {
  const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
  const told = Number(process.env.SEEDS ?? '1');
  it.each(worlds.filter((_, i) => i % parts === part - 1))(
    'world %s holds',
    (world) => {
      const snapshot = snapshotOf(world);
      const failed: string[] = [];
      for (let k = 0; k < told; k++) {
        const history = k === 0 ? 'own' : `history-${k}`;
        const t0 = performance.now();
        const record = simulateHistory(snapshot, k === 0 ? {} : { seed: history });
        const ms = performance.now() - t0;
        const stats = statsOf(record, snapshot);
        const verdicts = judgeWorld(
          record,
          stats,
          checkRecord(record),
          livesOf(record, snapshot.source.radius),
        );
        const run: Judged = {
          world,
          history,
          verdicts,
          drifts: driftOf(record),
          largest: driftOfLargest(record),
          flags: stats.flags,
          ms,
        };
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, `${world}.${history}.json`), JSON.stringify(run));
        if (k === 0) writeFileSync(join(out, `empires-${world}.md`), empireReport(record));
        for (const c of CRITERIA)
          if (!verdicts[c].passes) failed.push(`${history}, ${c}: ${verdicts[c].found}`);
      }
      if (!process.env.KEEP) expect(failed).toEqual([]);
    },
    60_000 + 60_000 * told,
  );

  it('reports', () => {
    mkdirSync(out, { recursive: true });
    const runs = readdirSync(out)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(out, f), 'utf8')) as Judged)
      .sort((a, b) =>
        `${a.world} ${a.history}`.localeCompare(`${b.world} ${b.history}`, 'en', { numeric: true }),
      );
    const report = table(runs);
    writeFileSync(join(out, 'worlds.md'), report);
    console.log(report);
  });
}

function table(runs: readonly Judged[]): string {
  const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
  const drifts = runs.flatMap((r) => r.drifts);
  const largest = runs.flatMap((r) => r.largest);
  return [
    `${runs.length} histories on ${new Set(runs.map((r) => r.world)).size} worlds; ${runs.filter((r) => CRITERIA.every((c) => r.verdicts[c].passes)).length} pass every criterion; ${drifts.filter((d) => d.by > 0).length} of ${drifts.length} factions drifted toward their patron, by their leading culture; ${largest.filter((d) => d > 0).length} by their largest.`,
    '',
    row(['World', 'History', ...CRITERIA, 'Flags', 'Seconds']),
    row(Array.from({ length: CRITERIA.length + 4 }, () => '---')),
    ...runs.map((r) =>
      row([
        r.world,
        r.history,
        ...CRITERIA.map((c) => `${r.verdicts[c].passes ? '' : '**FAILS** '}${r.verdicts[c].found}`),
        r.flags.join('; ') || 'none',
        (r.ms / 1000).toFixed(1),
      ]),
    ),
    row([
      'Pass',
      '',
      ...CRITERIA.map(
        (c) => `${runs.filter((r) => r.verdicts[c].passes).length} of ${runs.length}`,
      ),
      '',
      '',
    ]),
    '',
  ].join('\n');
}
