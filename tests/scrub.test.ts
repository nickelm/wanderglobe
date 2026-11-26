/**
 * The project is a world generator and nothing else: no game, no earlier project
 * it was cut from. This test scans every tracked text file (code, comments,
 * docs, configs, file names) for the terms of that cut and fails on any hit that
 * the allowlist below does not justify. The allowlist names the English words
 * that collide with a term (a compass bearing, a shadow's casting, a windmill's
 * rotor) and nothing else; docs/extraction-notes.md lists the same cases.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'out', 'coverage']);
const TEXT = /\.(ts|js|mjs|json|html|css|md|yml|yaml|py|c|txt)$/;

/** Each term as a case-insensitive pattern; a plain word gets word boundaries. */
const TERMS: readonly RegExp[] = [
  /\bbearing\b/i,
  /\balliance\b/i,
  /\bpact\b/i,
  /\bfaction/i,
  /\baircraft\b/i,
  /\bairbase/i,
  /\bairfield/i,
  /\bmissile/i,
  /\bweapon/i,
  /\bmission/i,
  /\bcampaign/i,
  /\bfront line/i,
  /\btheater/i,
  /\bcasting\b/i,
  /\bsortie/i,
  /\bsquadron/i,
  /\bHUD\b/,
  /\bcockpit/i,
  /\bkestrel/i,
  /\bflight model/i,
  /\bdecisions? \d+/i,
  /\bproposal 00/i,
  /\bhelicopter/i,
  /\brunway/i,
  /\bfree flight\b/i,
];

/** Justified hits: an English word that collides with a term, by file pattern and a test on the line. */
const ALLOW: readonly { file: RegExp; line: RegExp; why: string }[] = [
  {
    file: /\.(ts|mjs)$/,
    line: /\b(main road |grid |by |compass |a |the |toward any |toward |spaced |evenly spaced |its |sixteen |of 16 )?bearings?\b/,
    why: 'a compass bearing: the direction of a road, a label or a bolt',
  },
  { file: /\.ts$/, line: /casting a shadow/, why: 'a sample casting a shadow' },
  { file: /scrub\.test\.ts$/, line: /./, why: 'this file names the terms' },
  { file: /extraction-notes\.md$/, line: /./, why: 'the notes record what was cut and why' },
];

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

describe('the scrub of the extraction', () => {
  it('leaves no term of the cut in any file, file name or comment', () => {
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
  });
});
