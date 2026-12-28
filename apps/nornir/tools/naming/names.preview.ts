/**
 * The headless name viewer (P-053, Section 6): for a seed, each palette's language card with forty
 * names and their glosses, one gloss across a parent and two daughters, and what the filters
 * refused.
 *
 *     npx vitest run --config apps/nornir/vitest.tools.config.ts tools/naming/names.preview.ts
 *
 * Env: `SEED` (1983), `PALETTES` (a list). Writes `tools/out/names-<seed>.md`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from '@nickelm/wanderglobe/core';
import { expect, it } from 'vitest';
import {
  PALETTES_OF_RING,
  type CoinRequest,
  type ConceptId,
  type Name,
  type NameType,
} from '../../src/naming';
import { concept } from '../../src/naming/concepts';
import { PALETTES } from '../../src/naming/palettes';
import { Naming } from '../../src/naming/service';

const seed = process.env.SEED ?? '1983';
const only = process.env.PALETTES?.split(',');
const out = join(import.meta.dirname, '..', 'out');

type Land = readonly (readonly [ConceptId, number])[];
const LANDS: readonly Land[] = [
  [['ford', 4], ['river', 2], ['old', 1], ['oak', 2], ['meadow', 2]],
  [['harbor', 4], ['sea', 2], ['cold', 2], ['seal', 1], ['stone', 2], ['windy', 1]],
  [['hill', 3], ['high', 2], ['granite', 1], ['eagle', 1], ['pine', 2], ['pass', 2], ['iron', 1]],
  [['marsh', 4], ['misty', 2], ['heron', 2], ['reed', 2], ['black', 1], ['willow', 1]],
  [['forest', 4], ['deep', 1], ['wolf', 2], ['birch', 2], ['green', 1], ['bear', 1]],
  [['plain', 3], ['horse', 2], ['broad', 1], ['wind', 2], ['dry', 2], ['barley', 1]],
]; // prettier-ignore

const cell = (s: string): string => s.replace(/\|/g, '/');
const row = (...cells: readonly (string | number)[]): string =>
  `| ${cells.map((c) => cell(String(c))).join(' | ')} |`;
const nameRow = (n: Name): string =>
  row(n.type, n.text, n.native, n.gloss, n.translation, n.pattern);

it('writes the page of names', () => {
  const lines: string[] = [`# Names of seed ${seed}`, ''];
  const naming = new Naming(seed);
  const r = rng(seed, 'names-preview');

  PALETTES_OF_RING.forEach((ring, at) => {
    for (const palette of ring) {
      if (only !== undefined && !only.includes(palette)) continue;
      const language = naming.found({ key: `card/${palette}`, palette, ring: at, year: 0 });
      const t = naming.tongues[language];
      const p = PALETTES[palette];
      const words = (ids: readonly ConceptId[]): string =>
        ids.map((id) => `${id} _${t.spell(t.free[concept(id).index])}_`).join(', ');
      lines.push(
        `## ${palette}: ${naming.languages[language].label}`, '', p.note, '', p.exclusions, '',
        `- Grammar: ${p.order === 'modifier' ? 'modifier first' : 'head first'}; links "${t.linkAdjective}" and "${t.linkNoun}"; suffixes for a place ${t.affixes.place.join(', ')}, a water ${t.affixes.water.join(', ')}, a people ${t.affixes.people.join(', ')}, a house ${t.affixes.dynasty.join(', ')}; women ${t.affixes.female.join(', ')}, men ${t.affixes.male.join(', ')}.`,
        `- Land: ${words(['river', 'lake', 'sea', 'marsh', 'ford', 'mountain', 'hill', 'forest', 'stone', 'field', 'island', 'valley'])}`,
        `- Qualities: ${words(['old', 'new', 'high', 'low', 'black', 'white', 'red', 'cold', 'deep', 'holy', 'far', 'broken'])}`,
        `- Works and kin: ${words(['home', 'hall', 'village', 'fort', 'king', 'people', 'oath', 'gift', 'wolf', 'eagle', 'star', 'fire'])}`,
        '', row('type', 'name', 'native', 'gloss', 'English', 'pattern'), row('-', '-', '-', '-', '-', '-'),
      ); // prettier-ignore
      let n = 0;
      const coin = (type: NameType, more: Partial<CoinRequest> = {}): Name => {
        const name = naming.coin({
          entity: `${palette}/${type}/${n++}`,
          type,
          language,
          year: 10,
          reason: { fact: 'a sample' },
          scope: palette,
          ...more,
        });
        lines.push(nameRow(name));
        return name;
      };
      const people = coin('people', {
        licensed: [
          ['river', 1],
          ['stone', 1],
          ['horse', 1],
        ],
      });
      const towns: Name[] = [];
      for (let i = 0; i < 14; i++) towns.push(coin('settlement', { licensed: r.pick(LANDS) }));
      const persons: Name[] = [];
      for (let i = 0; i < 8; i++) persons.push(coin('person', { sex: i % 2 === 0 ? 'f' : 'm' }));
      coin('settlement', { after: persons[0].id });
      coin('settlement', { after: persons[1].id });
      coin('dynasty', { after: persons[1].id });
      coin('realm', { after: people.id });
      coin('realm', { after: towns[0].id });
      coin('river', {
        licensed: [
          ['cold', 2],
          ['long', 2],
          ['salmon', 2],
        ],
      });
      coin('river', {
        licensed: [
          ['green', 2],
          ['willow', 2],
          ['quiet', 2],
        ],
      });
      coin('lake', {
        licensed: [
          ['deep', 2],
          ['swan', 2],
        ],
      });
      coin('mountain', {
        licensed: [
          ['high', 2],
          ['snow', 2],
          ['eagle', 1],
          ['ridge', 2],
        ],
      });
      coin('wood', {
        licensed: [
          ['oak', 2],
          ['dark', 2],
          ['stag', 1],
        ],
      });
      coin('god', {
        sex: 'f',
        licensed: [
          ['dawn', 1],
          ['sea', 1],
        ],
      });
      coin('god', {
        sex: 'm',
        licensed: [
          ['storm', 1],
          ['fire', 1],
        ],
      });
      coin('faith', { show: 'english' });
      coin('shard', {
        show: 'english',
        licensed: [
          ['frost', 3],
          ['deep', 1],
        ],
      });
      coin('faction', { show: 'english' });
      coin('ruin', {
        licensed: [
          ['burnt', 2],
          ['hall', 2],
          ['ash', 1],
        ],
      });
      lines.push(
        nameRow(
          naming.compose({
            entity: `${palette}/war`,
            type: 'war',
            language,
            year: 12,
            reason: { fact: 'a sample' },
            template: 'the War of {0}',
            parts: [{ name: towns[1].id }],
            scope: palette,
          }),
        ),
        '',
      );
    }
  });

  lines.push('## One gloss across a family', '');
  for (const palette of ['norse', 'celtic', 'slavic', 'steppe', 'open'] as const) {
    if (only !== undefined && !only.includes(palette)) continue;
    const family = new Naming(`${seed}`);
    const parent = family.found({
      key: palette,
      palette,
      ring: palette === 'norse' ? 0 : 1,
      year: 0,
    });
    const a = family.split(parent, { key: `${palette}/a`, year: 200 });
    const b = family.split(parent, { key: `${palette}/b`, year: 260 });
    const pairs: readonly (readonly [ConceptId, ConceptId])[] = [
      ['stone', 'marsh'], ['old', 'ford'], ['red', 'ridge'], ['cold', 'lake'], ['wolf', 'hill'], ['new', 'home'],
    ]; // prettier-ignore
    const forms = (): string[][] =>
      [parent, a, b].map((l) =>
        pairs.map(([m, h]) => family.tongues[l].spell(family.tongues[l].compound([m], h))),
      );
    const first = forms()[0];
    family.die(parent, 300);
    family.advance(1400);
    const [, x, y] = forms();
    const names = [parent, a, b].map((l) => family.languages[l].label);
    lines.push(
      `**${palette}**`,
      '',
      row('gloss', `${names[0]}, year 0`, `${names[1]}, year 1400`, `${names[2]}, year 1400`),
      row('-', '-', '-', '-'),
    );
    pairs.forEach(([m, h], i) => lines.push(row(`${m} + ${h}`, first[i], x[i], y[i])));
    lines.push('');
    for (const l of [a, b]) {
      lines.push(
        `- ${family.languages[l].label}: ${family.languages[l].laws.map((w) => `${w.year}, ${w.text}`).join('; ')}.`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## What the filters refused',
    '',
    row('language', 'draws', 'refused'),
    row('-', '-', '-'),
  );
  for (const l of naming.report().languages) {
    const why = Object.entries(l.refused).map(([k, v]) => `${k} ${v}`);
    lines.push(row(naming.languages[l.language].palette, l.draws, why.join(', ')));
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `names-${seed}.md`), `${lines.join('\n')}\n`);
  expect(naming.names.every((x) => x.gloss !== '')).toBe(true);
});
