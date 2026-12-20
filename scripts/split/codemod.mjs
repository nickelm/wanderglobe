/**
 * WP-2.114's import codemod (P-047, Section 5a, step 6). The files moved by `git mv` alone;
 * this rewrites their relative imports for the new layout. Each relative specifier (static and
 * dynamic imports, `export … from`, `new URL(…, import.meta.url)`, `vi.mock`,
 * `import.meta.glob`) is resolved in the tree before the moves, mapped through `move()` and
 * written again: relative within a workspace, and through the package's exports map where a
 * Nornir file reaches the engine (`wanderglobe/internal/<path under src>`, or
 * `wanderglobe/testing/<name>` for the engine's test helpers). The configs and the pages are
 * edited by hand.
 *
 *   node scripts/split/codemod.mjs [<commit before the moves>]   (default 58011c6)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { E, N, move } from './movemap.mjs';

const root = join(import.meta.dirname, '..', '..');
const before = process.argv[2] ?? '58011c6';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const oldFiles = new Set(git('ls-tree', '-r', '--name-only', before).trim().split('\n'));
const SKIP = new Set(['vite.config.ts', 'vitest.tools.config.ts']);
const EXTS = ['', '.ts', '.mts', '.mjs', '.js', '.json', '/index.ts'];
const IMPORT =
  /((?:from\s+|import\s*\(\s*|import\s+|new URL\(\s*|vi\.mock\(\s*|import\.meta\.glob(?:<[^>]*>)?\(\s*)['"`])(\.{1,2}\/[^'"`]*)(['"`])/g;
const side = (p) => (p.startsWith(E) ? 'E' : p.startsWith(N) ? 'N' : 'root');

let changed = 0;
let crossings = 0;
for (const oldPath of oldFiles) {
  if (!/\.(ts|mts|mjs|js)$/.test(oldPath) || SKIP.has(oldPath)) continue;
  const newPath = move(oldPath) ?? oldPath;
  const text = readFileSync(join(root, newPath), 'utf8');
  const out = text.replace(IMPORT, (all, head, spec, tail) => {
    const target = posix.normalize(posix.join(posix.dirname(oldPath), spec));
    let suffix = null;
    let resolved = null;
    if (spec.includes('*')) {
      // A glob: map its directory.
      resolved = target;
      suffix = '';
    } else {
      for (const e of EXTS) {
        if (oldFiles.has(target + e)) {
          resolved = target + e;
          suffix = e;
          break;
        }
      }
    }
    if (resolved === null) throw new Error(`${oldPath}: cannot resolve ${spec}`);
    let moved;
    if (spec.includes('*')) {
      const dir = posix.dirname(resolved);
      moved = posix.join(
        move(dir + '/x') ? posix.dirname(move(dir + '/x')) : dir,
        posix.basename(resolved),
      );
    } else moved = move(resolved) ?? resolved;
    const bare = suffix ? moved.slice(0, moved.length - suffix.length) : moved;
    // The exports map names files, not folders: a folder's index is named in full across the boundary.
    const entry = suffix === '/index.ts' ? bare + '/index' : bare;
    const from = side(newPath);
    const to = side(moved);
    let next;
    if (from === to) {
      next = relative(dirname(newPath), bare).replaceAll('\\', '/');
      if (!next.startsWith('.')) next = './' + next;
    } else if (from === 'N' && to === 'E') {
      crossings++;
      const helpers = E + 'tests/helpers/';
      if (entry.startsWith(helpers)) next = 'wanderglobe/testing/' + entry.slice(helpers.length);
      else if (entry.startsWith(E + 'src/'))
        next = 'wanderglobe/internal/' + entry.slice((E + 'src/').length);
      else throw new Error(`${newPath}: no entry for ${moved}`);
    } else throw new Error(`${newPath} (${from}) must not import ${moved} (${to})`);
    return head + next + tail;
  });
  if (out !== text) {
    writeFileSync(join(root, newPath), out);
    changed++;
  }
}
console.log(`rewrote ${changed} files; ${crossings} imports cross from Nornir into Wanderglobe`);
