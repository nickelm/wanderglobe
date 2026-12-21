/**
 * WP-2.136's rename codemod (D-789): the engine's workspace takes its published name,
 * `@nickelm/wanderglobe`, and every specifier of an entry follows: `wanderglobe/<entry>` becomes
 * `@nickelm/wanderglobe/<entry>` where it stands in quotes or backticks (imports, the lint
 * rules' messages, the layering test's cases, the documents' inline code). The site's path,
 * `/wanderglobe/`, and the engine's prose name are untouched: a specifier is matched only after a
 * quote or a backtick. The manifests and the lint rules' regular expressions are edited by hand.
 * A branch that crosses the rename runs this over its files.
 *
 *   node scripts/split/scope.mjs [<path> …]   (default: the files below)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const DEFAULT = ['apps/nornir', 'packages/wanderglobe', 'eslint.config.js', 'CLAUDE.md'];
/** The documents of the record (the root and workspace `docs/`: the decision log, the build order, the designs, the proposals) and the art loop keep their text as written. */
const KEEP = [/^docs\//, /\/docs\//, /\/tools\/artloop\//, /^scripts\/split\/(codemod|movemap)\.mjs$/];
const SPEC =
  /(['"`])wanderglobe\/(contract|core|world|edits|body|render|dev|reference|testing|internal|weather|profiles)\b/g;

const paths = process.argv.slice(2);
const files = git('ls-files', '--', ...(paths.length ? paths : DEFAULT))
  .trim()
  .split('\n')
  .filter((f) => /\.(ts|mts|mjs|js|json|html|css|md)$/.test(f) && !KEEP.some((k) => k.test(f)));
let changed = 0;
for (const f of files) {
  const text = readFileSync(join(root, f), 'utf8');
  const out = text.replace(SPEC, (_all, q, entry) => `${q}@nickelm/wanderglobe/${entry}`);
  if (out !== text) {
    writeFileSync(join(root, f), out);
    changed++;
  }
}
console.log(`${changed} of ${files.length} files rewritten`);
