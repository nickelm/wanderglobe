/**
 * Builds the engine for npm (WP-2.137, D-790): `npm run build -w @nickelm/wanderglobe`, or
 * `node packages/wanderglobe/scripts/build.mjs`; `npm pack` runs it first (`prepack`).
 *
 * - **JavaScript** by Rolldown (Vite 8's bundler, used directly: Vite's library mode inlines
 *   the workers and the `new URL` assets as data URLs): ESM, ES2022, one output module per
 *   source module (`preserveModules`), every dependency external, into `dist/`, which mirrors
 *   `src/` (`src/core/rng.ts` → `dist/core/rng.js`). The six workers are entries of their own;
 *   their `new URL('./x.worker.ts', import.meta.url)` call sites are rewritten to `.js`. The
 *   fonts stay in `assets/fonts/`, which `new URL('../../../../assets/fonts/…', import.meta.url)`
 *   reaches from `dist/` as from `src/`. `tests/helpers/` builds into `dist/testing/` (the
 *   `/testing/*` entry); the bench paths' JSON into `dist/dev/bench/paths/`.
 * - **Declarations** by `tsc --emitDeclarationOnly` with declaration maps (`tsconfig.build.json`),
 *   moved into the same layout, their relative specifiers given the `.js` extension the
 *   JavaScript has, so `moduleResolution` `bundler` and `nodenext` both read them.
 * - **CSS**: `src/dev/style.css` copied to `dist/dev/style.css`; the pages' `import '../style.css'`
 *   stays an import for the consumer's bundler.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const posix = (p) => p.split(sep).join('/');

/** Where a module of the package lands in `dist/`, from its path in the package (no extension). */
export function outputName(path) {
  if (path.startsWith('src/')) return path.slice('src/'.length);
  if (path.startsWith('tests/helpers/')) return `testing/${path.slice('tests/helpers/'.length)}`;
  if (path.startsWith('tools/bench/paths/'))
    return `dev/bench/paths/${path.slice('tools/bench/paths/'.length)}`;
  throw new Error(`build: no place in dist/ for ${path}`);
}

/** The modules the build starts from: the exports map's sources, the helpers, the workers. */
function entries() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const inputs = [];
  for (const target of Object.values(pkg.exports)) {
    const source = target['wanderglobe:source'];
    if (source.endsWith('.css')) continue;
    if (source.includes('*')) {
      const [dir, suffix] = source.split('*');
      for (const f of readdirSync(join(root, dir)))
        if (f.endsWith(suffix)) inputs.push(join(root, dir, f));
    } else inputs.push(join(root, source));
  }
  for (const f of readdirSync(join(root, 'src/workers')))
    if (f.endsWith('.worker.ts')) inputs.push(join(root, 'src/workers', f));
  return [...new Set(inputs)].sort();
}

/** The workers' `new URL('./x.worker.ts', import.meta.url)` pointed at the built `.js`. */
const workerUrls = {
  name: 'wanderglobe:worker-urls',
  transform(code, id) {
    if (!id.endsWith('.ts') || !code.includes('.worker.ts')) return null;
    const out = code.replace(
      /new URL\((['"])([^'"]+)\.worker\.ts\1(\s*,\s*import\.meta\.url\s*)\)/g,
      'new URL($1$2.worker.js$1$3)',
    );
    return out === code ? null : { code: out, map: null };
  },
};

/** The pages' stylesheet imports aimed at the copies in `dist/` (`dist/dev/style.css`). */
const stylesheets = {
  name: 'wanderglobe:stylesheets',
  renderChunk(code, chunk) {
    const from = dirname(chunk.fileName);
    const out = code.replace(/(["'])((?:\.\.\/)+src\/[^"']+\.css)\1/g, (all, q, spec) => {
      const source = posix(join(from, spec)).replace(/^(\.\.\/)*/, '');
      let rel = posix(relative(from, `${outputName(source.replace(/\.css$/, ''))}.css`));
      if (!rel.startsWith('.')) rel = `./${rel}`;
      return `${q}${rel}${q}`;
    });
    return out === code ? null : { code: out, map: null };
  },
};

async function buildJs() {
  const bundle = await rolldown({
    input: entries(),
    cwd: root,
    platform: 'neutral',
    external: (id, importer) =>
      // Dependencies and Node's modules: everything not relative or absolute.
      (!id.startsWith('.') && !id.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(id)) ||
      // The pages' stylesheet stays an import for the consumer's bundler.
      (importer !== undefined && id.endsWith('.css')),
    resolve: { extensions: ['.ts', '.js', '.json'] },
    transform: { target: 'es2022' },
    plugins: [workerUrls, stylesheets],
    treeshake: true,
  });
  const name = (chunk) => {
    const id = chunk.facadeModuleId;
    if (!id) throw new Error(`build: a chunk without a module (${chunk.name})`);
    const path = posix(relative(root, id)).replace(/\.(ts|js)$/, '');
    return `${outputName(path)}.js`;
  };
  await bundle.write({
    dir: dist,
    format: 'es',
    preserveModules: true,
    preserveModulesRoot: root,
    entryFileNames: name,
    chunkFileNames: name,
    sourcemap: false,
  });
  await bundle.close();
}

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/**
 * A relative specifier of the declaration of `source` (its path in the package, no extension)
 * aimed from the declaration's place in `dist/` at the module it names, with the `.js`
 * extension of the JavaScript beside that module's declaration.
 */
function reaim(spec, source, sources) {
  if (/\.(js|css)$/.test(spec)) return spec;
  const named = posix(join(dirname(source), spec));
  const path = sources.has(named) ? named : sources.has(`${named}/index`) ? `${named}/index` : null;
  if (!path) throw new Error(`build: the declaration of ${source} names ${spec}, which has none`);
  let rel = posix(relative(dirname(outputName(source)), outputName(path)));
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return `${rel}.js`;
}

function buildTypes() {
  const tmp = join(dist, '.types');
  rmSync(tmp, { recursive: true, force: true });
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], {
    stdio: 'inherit',
  });
  // Move each declaration (and its map) to the JavaScript's place.
  const moved = new Map();
  const sources = new Set();
  const files = walk(tmp);
  for (const file of files) {
    const rel = posix(relative(tmp, file));
    const m = /^(.*)\.d\.ts(\.map)?$/.exec(rel);
    if (!m) continue;
    let target;
    try {
      target = join(dist, `${outputName(m[1])}.d.ts${m[2] ?? ''}`);
    } catch {
      continue; // a module outside the published layout (none expected)
    }
    mkdirSync(dirname(target), { recursive: true });
    if (m[2]) {
      // The map's sources point back at the TypeScript in the repository.
      const map = JSON.parse(readFileSync(file, 'utf8'));
      map.sources = map.sources.map((s) =>
        posix(relative(dirname(target), resolve(dirname(file), s))),
      );
      map.file = `${outputName(m[1]).split('/').pop()}.d.ts`;
      writeFileSync(target, JSON.stringify(map));
    } else {
      renameSync(file, target);
      moved.set(target, m[1]);
      sources.add(m[1]);
    }
  }
  rmSync(tmp, { recursive: true, force: true });
  // Relative specifiers: the layout moved some modules, and Node's resolution wants extensions.
  const spec = /((?:from|import)\s*\(?\s*)(['"])(\.{1,2}\/[^'"]*)\2/g;
  for (const [file, source] of moved) {
    const text = readFileSync(file, 'utf8');
    const fixed = text
      // A stylesheet's side-effect import carries no types (and TypeScript 6 checks it).
      .replace(/^import ['"][^'"]+\.css['"];\n/gm, '')
      .replace(spec, (_, lead, q, s) => `${lead}${q}${reaim(s, source, sources)}${q}`);
    if (fixed !== text) writeFileSync(file, fixed);
  }
}

rmSync(dist, { recursive: true, force: true });
await buildJs();
buildTypes();
mkdirSync(join(dist, 'dev'), { recursive: true });
copyFileSync(join(root, 'src/dev/style.css'), join(dist, 'dev/style.css'));
console.log(`built ${posix(relative(process.cwd(), dist))}/`);
