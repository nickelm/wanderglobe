/**
 * Prints chronicles of one history as Markdown, to be read:
 *
 *   HISTORY=history-11 WHO=work/3 npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/chronicle.preview.ts
 *
 * Env: `HISTORY` (the history's seed; the snapshot's otherwise), `WHO` (entities such as `work/3`,
 * `settlement/12` or `realm/7`, or `works`, `halls`, `dwellings` for the weightiest of each, `fallen`
 * for halls that fell, `below` for dwellings beneath the farms of others; `works`),
 * `LIMIT` (events of each, 40), `COUNT` (entities of each group, 8), `SNAPSHOT` (a file), `OUT`.
 *
 * Output: apps/nornir/tools/out/history/chronicle-<history>.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { it } from 'vitest';
import type { EntityRef, PeopleKind } from '../../src/history';
import { Chronicle, decodeSnapshot, simulateHistory } from '../../src/history';
import { eventLine, nameOf, plain, splitRef } from '../../src/history/chronicle/prose';

it('prints chronicles', () => {
  const { SNAPSHOT, WHO = 'works', LIMIT = '40', COUNT = '8' } = process.env;
  const snapshot = decodeSnapshot(
    readFileSync(
      resolve(SNAPSHOT ?? join(import.meta.dirname, '../../assets/history/snapshot-1983.json')),
      'utf8',
    ),
  );
  const seed = process.env.HISTORY ?? snapshot.source.seed;
  const record = simulateHistory(snapshot, { seed });
  const chronicle = new Chronicle(record);
  const weightOf = (ref: EntityRef): number =>
    chronicle.of(ref).reduce((sum, e) => sum + e.weight, 0);
  const weightiest = (refs: EntityRef[]): EntityRef[] =>
    refs
      .map((ref) => ({ ref, weight: weightOf(ref) }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, Number(COUNT))
      .map((r) => r.ref);
  const under = (people: PeopleKind, held?: ReadonlySet<number>): EntityRef[] =>
    weightiest(
      record.settlements
        .filter((s) => s.under && record.cultures[s.culture].people === people)
        .filter((s) => !held || held.has(s.region))
        .map((s): EntityRef => `settlement/${s.id}`),
    );
  const asked = WHO.split(',').flatMap((who): EntityRef[] => {
    if (who === 'works') return weightiest(record.works.map((w): EntityRef => `work/${w.id}`));
    if (who === 'halls') return under('dvärgar');
    if (who === 'dwellings') return under('kobolds');
    if (who === 'fallen')
      return weightiest(
        record.halls
          .filter((x) => x.falls.length > 0)
          .map((x): EntityRef => `settlement/${x.settlement}`),
      );
    if (who === 'below') {
      const held = new Set(record.tenancies.flatMap((t) => t.regions.map((x) => x.region)));
      return under('kobolds', held);
    }
    return [who as EntityRef];
  });
  const lines: string[] = [`# From the history ${seed}`];
  for (const ref of asked) {
    const all = chronicle.of(ref);
    lines.push('', `## ${nameOf(record, ref)} (${ref}, ${all.length} events)`, '');
    for (const e of chronicle.ask({ who: ref, limit: Number(LIMIT) })) {
      lines.push(`- ${eventLine(record, e)}`);
      for (const c of e.because)
        lines.push(
          'fact' in c
            ? `  - ${plain(record, c.fact, e.year)}`
            : `  - ${plain(record, c.how, e.year)} (${record.events[c.event].year})`,
        );
    }
    const [kind, id] = splitRef(ref);
    for (const t of record.traces)
      if (
        (kind === 'settlement' && t.settlement === id) ||
        (kind === 'work' && record.works[id].trace === t.id)
      )
        lines.push(
          `- Today, ${t.kind}: ${plain(record, t.text, record.endYear)}`,
          `  - \`${JSON.stringify(t.edit)}\``,
        );
  }
  const file = resolve(
    process.env.OUT ?? join(import.meta.dirname, `../out/history/chronicle-${seed}.md`),
  );
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${lines.join('\n')}\n`);
  console.log(file);
}, 120_000);
