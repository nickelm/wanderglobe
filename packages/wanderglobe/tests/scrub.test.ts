/**
 * The project is the world layer of a fantasy role-playing game and nothing else: no
 * earlier project it was cut from, and no modern weapons or modern military. This test
 * scans every text file (code, comments, docs, configs, file names) for the earlier
 * project's vocabulary and the terms of modern weapons, and fails on any hit that the
 * allowlist below does not justify. Fantasy words (a war in a history, a battle, a siege,
 * a faction, combat, a simulation of history) are not on the list.
 *
 * The terms are stored base64-encoded, so no file in the repository spells them out. To
 * add one, append `btoa(source)` of its regex source with its flags ('i': any case; '':
 * as written). The allowlist names the English words that collide with a term (a compass
 * bearing) and nothing else; docs/archive/extraction-notes.md lists the same cases.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'out', 'coverage']);
const TEXT = /\.(ts|js|mjs|json|html|css|md|yml|yaml|py|c|txt)$/;

/** Each term as a base64-encoded regex source and its flags; a plain word has word boundaries. */
const ENCODED: readonly (readonly [string, string])[] = [
  ['XGJiZWFyaW5nXGI=', 'i'],
  ['XGJwYWN0XGI=', 'i'],
  ['XGJhaXJjcmFmdFxi', 'i'],
  ['XGJhaXJiYXNl', 'i'],
  ['XGJhaXJmaWVsZA==', 'i'],
  ['XGJtaXNzaWxl', 'i'],
  ['XGJtaXNzaW9u', 'i'],
  ['XGJmcm9udCA/bGluZQ==', 'i'],
  ['XGJ0aGVhdGVy', 'i'],
  ['XGJzb3J0aWU=', 'i'],
  ['XGJzcXVhZHJvbg==', 'i'],
  ['XGJjb2NrcGl0', 'i'],
  ['XGJrZXN0cmVs', 'i'],
  ['XGJmbGlnaHQgbW9kZWw=', 'i'],
  ['XGJoZWxpY29wdGVy', 'i'],
  ['XGJydW53YXk=', 'i'],
  ['XGJmcmVlIGZsaWdodFxi', 'i'],
  ['XGJncm91bmQgY29tYmF0', 'i'],
  ['XGJncm91bmQgd2Fy', 'i'],
  ['XGJhaXIgd2Fy', 'i'],
  ['XGJmbGlnaHQgc2lt', 'i'],
  ['XGJndW5zP1xi', 'i'],
  ['XGJndW5maXJl', 'i'],
  ['XGJndW4gP3NpZ2h0', 'i'],
  ['XGJndW5zaGlw', 'i'],
  ['XGJyaWZsZQ==', 'i'],
  ['XGJwaXN0b2w=', 'i'],
  ['XGJhcnRpbGxlcnk=', 'i'],
  ['XGJib21i', 'i'],
  ['XGJleHBsb3NpdmVzP1xi', 'i'],
  ['XGJncmVuYWRl', 'i'],
  ['XGJhbW1vXGI=', 'i'],
  ['XGJhbW11bml0aW9u', 'i'],
  ['XGJzbmlwZXI=', 'i'],
  ['XGJidWxsZXQ=', 'i'],
  ['XGJhaXIgP3N0cmlrZQ==', 'i'],
  ['XGJzdHJpa2UgdGFyZ2V0', 'i'],
  ['XGJuYXBhbG0=', 'i'],
  ['XGJmbGFrXGI=', 'i'],
  ['XGJmaWdodGVyIGpldA==', 'i'],
  ['XGJmaWdodGVyIHBsYW5l', 'i'],
  ['XGJib21iZXI=', 'i'],
  ['XGJqZXQgZW5naW5l', 'i'],
  ['XGJzdWJtYXJpbmU=', 'i'],
  ['XGJtaW5lZmllbGQ=', 'i'],
  ['XGJsYW5kID9taW5l', 'i'],
  ['XGJidW5rZXI=', 'i'],
  ['XGJOQVRPXGI=', ''],
  ['XGJ3aW5nbWFu', 'i'],
  ['XGJhZnRlcmJ1cm5lcg==', 'i'],
  ['XGJjb250cmFpbA==', 'i'],
  ['XGJkb3dud2FzaA==', 'i'],
  ['XGJjYW1vXGI=', 'i'],
  ['XGJjYW1vdWZsYWdl', 'i'],
  ['XGJ3YXJoZWFk', 'i'],
  ['XGJTQU1zP1xi', ''],
  ['XGJzdXBwbHkuZGVwb3Q=', 'i'],
  ['XGJhaXJzdHJpcA==', 'i'],
  ['XGJoYW5nYXI=', 'i'],
];
const TERMS: readonly RegExp[] = ENCODED.map(
  ([source, flags]) => new RegExp(Buffer.from(source, 'base64').toString('utf8'), flags),
);

/** Justified hits: an English word that collides with a term, by file pattern and a test on the line. */
const ALLOW: readonly { file: RegExp; line: RegExp; why: string }[] = [
  {
    file: /(\.(ts|mjs)|surface\/entries\.txt)$/,
    line: /\b(main road |grid |by |compass |a |the |toward any |toward |spaced |evenly spaced |its |sixteen |of 16 )?bearings?\b/,
    why: 'a compass bearing: the direction of a road, a label or a bolt (and `bearing`, the function the surface lists)',
  },
  {
    file: /extraction-notes\.md$/,
    line: /^\| bearing\(s\) \|/,
    why: 'the notes list the compass bearings the allowlist lets through',
  },
  { file: /scrub\.test\.ts$/, line: /./, why: 'this file holds the encoded terms' },
];

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

describe('the scrub', () => {
  it('decodes every term to a pattern', () => {
    expect(TERMS.length).toBe(ENCODED.length);
    for (const t of TERMS) expect(t.source.length).toBeGreaterThan(2);
  });

  it('leaves no term of the earlier project or of modern weapons in any file, file name or comment', () => {
    const hits: string[] = [];
    for (const path of walk(ROOT)) {
      const rel = relative(ROOT, path).replaceAll('\\', '/');
      for (const term of TERMS) {
        if (term.test(rel)) hits.push(`${rel}: file name matches ${term}`);
      }
      if (!TEXT.test(rel)) continue;
      const lines = readFileSync(path, 'utf8').split('\n');
      lines.forEach((line, i) => {
        for (const term of TERMS) {
          if (!term.test(line)) continue;
          const ok = ALLOW.some((a) => a.file.test(rel) && a.line.test(line));
          if (!ok) hits.push(`${rel}:${i + 1}: ${term} in "${line.trim().slice(0, 120)}"`);
        }
      });
    }
    expect(hits, hits.join('\n')).toEqual([]);
  }, 120_000);
});
