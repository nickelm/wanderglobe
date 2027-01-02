/**
 * The published package (WP-2.137, D-790): the build runs, `npm pack --dry-run --json` lists
 * exactly the allowlist (the build, the fonts with their license, the README and the notices;
 * never `src/`, `tests/`, `tools/`, `docs/` or `examples/`), every exports target is in the
 * tarball, and the built ESM of the entries that need no GPU or page imports in plain Node.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const pkg = join(__dirname, '..');
const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as {
  files: string[];
  exports: Record<string, Record<string, string>>;
};

/** What the tarball may hold: the `files` allowlist and what npm always adds. */
const ALLOWED =
  /^(dist\/|assets\/fonts\/|assets\/kits\/|README\.md$|LICENSE$|THIRD_PARTY\.md$|CHANGELOG\.md$|package\.json$)/;

let files: string[] = [];

beforeAll(() => {
  execFileSync(process.execPath, [join(pkg, 'scripts/build.mjs')], { cwd: pkg, stdio: 'pipe' });
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const out = execFileSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: pkg,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  files = (JSON.parse(out) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path);
}, 300_000);

describe('the package', () => {
  it('names its allowlist in files', () => {
    expect(manifest.files).toEqual([
      'dist',
      'assets',
      'README.md',
      'LICENSE',
      'THIRD_PARTY.md',
      'CHANGELOG.md',
    ]);
  });

  it('packs exactly the allowlist', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => !ALLOWED.test(f))).toEqual([]);
    for (const dir of ['src/', 'tests/', 'tools/', 'docs/', 'examples/', 'scripts/'])
      expect(files.filter((f) => f.startsWith(dir) || f.includes(`/${dir}`))).toEqual([]);
    expect(files).toEqual(
      expect.arrayContaining([
        'README.md',
        'package.json',
        'assets/fonts/OFL.txt',
        'assets/fonts/eb-garamond-latin-500-italic.woff',
        'assets/fonts/fira-sans-latin-500-normal.woff',
        'assets/fonts/fira-sans-latin-600-normal.woff',
      ]),
    );
  });

  it('packs no declaration maps', () => {
    // D-819: the maps would point at src/, which the package does not ship.
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([]);
  });

  it('asks for webgpu as an optional peer, not a dependency', () => {
    // D-817: Dawn's binaries install only for a consumer who asks (the CLI, headless rendering).
    const m = manifest as unknown as Record<string, Record<string, unknown> | undefined>;
    expect(m.peerDependencies?.webgpu).toBeDefined();
    expect(m.peerDependenciesMeta?.webgpu).toEqual({ optional: true });
    expect(m.dependencies?.webgpu).toBeUndefined();
    expect(m.optionalDependencies?.webgpu).toBeUndefined();
  });

  it('packs every exports target and the workers', () => {
    const have = new Set(files);
    const missing: string[] = [];
    for (const [key, conditions] of Object.entries(manifest.exports)) {
      for (const [condition, target] of Object.entries(conditions)) {
        if (condition === 'wanderglobe:source') continue;
        const path = target.replace(/^\.\//, '');
        if (path.includes('*')) {
          const [before, after] = path.split('*') as [string, string];
          if (!files.some((f) => f.startsWith(before) && f.endsWith(after)))
            missing.push(`${key} ${condition}`);
        } else if (!have.has(path)) missing.push(`${key} ${condition}: ${path}`);
      }
    }
    expect(missing).toEqual([]);
    for (const w of [
      'worldgen',
      'water',
      'alignment',
      'city',
      'paint',
      'forestKit',
      'materialKit',
      'walk',
    ])
      expect(have.has(`dist/workers/${w}.worker.js`), w).toBe(true);
    // The water sheets' worker builds with the renderer's own modules, and stands beside them.
    expect(have.has('dist/render/world/water/surface/sheet.worker.js')).toBe(true);
    expect(have.has('dist/render/map/parchment/parchment.worker.js')).toBe(true);
  });

  it('imports the built entries that need no GPU or page in plain Node', () => {
    // Outside Vitest's transform: Node's own ESM loader reads dist/ as a consumer's would.
    const urls = ['contract', 'core', 'edits', 'body', 'query', 'settlements'].map(
      (e) =>
        pathToFileURL(
          join(pkg, 'dist', manifest.exports[`./${e}`]!.default!.slice('./dist/'.length)),
        ).href,
    );
    const script = `for (const u of ${JSON.stringify(urls)}) await import(u);`;
    expect(() =>
      execFileSync(process.execPath, ['--input-type=module', '-e', script], { stdio: 'pipe' }),
    ).not.toThrow();
  });
});
