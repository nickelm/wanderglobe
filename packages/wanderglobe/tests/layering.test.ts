/**
 * The layering rules of eslint.config.js, checked against deliberate violations: each case lints
 * a one-line module at a path inside a layer and expects the rule to pass or fail. The modules
 * never exist on disk; ESLint resolves the config from the path alone, relative to the
 * repository's root, where `npm test` runs. The boundary between the workspaces (D-678) is
 * among them: a Wanderglobe module importing Nornir fails.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: process.cwd() });

/** The ids of the layering rules that fire on `code` placed at `filePath`. */
async function violations(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .map((m) => m.ruleId ?? 'fatal')
    .filter(
      (id) => id === 'no-restricted-imports' || id === 'no-restricted-properties' || id === 'fatal',
    );
}

const importOf = (spec: string) => `import '${spec}';\n`;

/** The two workspaces (P-047): the files are placed there, relative to the root's config. */
const E = 'packages/wanderglobe';
const N = 'apps/nornir';

/** [file, import, allowed] */
const IMPORTS: [string, string, boolean][] = [
  // the engine never imports the game (D-678): core and world sit below history and game
  [`${E}/src/core/x.ts`, 'nornir/src/history', false],
  [`${E}/src/core/x.ts`, 'nornir/src/game/index', false],
  [`${E}/src/world/x.ts`, 'nornir/src/history', false],
  [`${E}/src/world/x.ts`, 'nornir/src/game', false],
  [`${E}/src/world/graph/x.ts`, 'nornir/src/history/record', false],
  [`${E}/src/world/settlements/x.ts`, 'nornir/src/game', false],
  // history reads the world through the contract, the edit API and core
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/core', true],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/contract', true],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/internal/world/graph/graph', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/edits', true],
  [`${N}/src/history/sim/x.ts`, '@nickelm/wanderglobe/internal/world/edits/heightService', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/world', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/internal/world/graphics', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/internal/world/zones', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/internal/world/worldBuild', false],
  [`${N}/src/history/sim/x.ts`, '@nickelm/wanderglobe/internal/world/gpu/erosion', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/internal/render/world/worldScene', false],
  [`${N}/src/history/x.ts`, '../app/main', false],
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/internal/workers/worldgenClient', false],
  [`${N}/src/history/x.ts`, '../game', false],
  [`${N}/src/history/x.ts`, 'three/webgpu', false],
  [`${N}/src/history/x.ts`, '../../../../packages/wanderglobe/src/world/graph', false],
  // the history simulation moves no bodies
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/body', false],
  // and asks no ground (WP-2.118)
  [`${N}/src/history/x.ts`, '@nickelm/wanderglobe/query', false],
  // game reads the world the same way, and history
  [`${N}/src/game/x.ts`, '../history', true],
  [`${N}/src/game/x.ts`, '@nickelm/wanderglobe/contract', true],
  [`${N}/src/game/director/x.ts`, '@nickelm/wanderglobe/edits', true],
  // and moves its bodies on the engine's kinematic body (WP-2.115), not the reference one
  [`${N}/src/game/character/x.ts`, '@nickelm/wanderglobe/body', true],
  // and asks the ground and waits for events through the world queries (WP-2.118)
  [`${N}/src/game/combat/x.ts`, '@nickelm/wanderglobe/query', true],
  [`${N}/src/game/combat/x.ts`, '@nickelm/wanderglobe/query/worldQuery', false],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/query', true],
  // which are headless: no renderer, no profile under them
  [`${E}/src/world/query/x.ts`, '../../render/world/terrain/drawnGround', false],
  [`${E}/src/world/query/x.ts`, '../../profiles/ground', false],
  [`${E}/src/render/world/terrain/x.ts`, '../../../world/query/ground', true],
  [`${N}/src/game/character/x.ts`, '@nickelm/wanderglobe/reference', false],
  [`${N}/src/game/character/x.ts`, '@nickelm/wanderglobe/internal/world/body/kinematicBody', false],
  [`${N}/src/game/x.ts`, '@nickelm/wanderglobe/internal/world/zones', false],
  [`${N}/src/game/director/x.ts`, '@nickelm/wanderglobe/internal/world/settlements/plan', false],
  [`${N}/src/game/x.ts`, '../app/main', false],
  [`${N}/src/game/x.ts`, '@nickelm/wanderglobe/dev/viewer', false],
  [`${N}/src/game/x.ts`, 'lil-gui', false],
  [`${N}/src/game/x.ts`, 'three/webgpu', false],
  // the game is headless; the app wires it to the renderer
  [`${N}/src/game/x.ts`, '@nickelm/wanderglobe/internal/render/world/worldScene', false],
  [`${N}/src/game/combat/x.ts`, '@nickelm/wanderglobe/render', false],
  [`${E}/src/render/x.ts`, 'nornir/src/game', false],
  [`${E}/src/render/world/city/x.ts`, 'nornir/src/game/director', false],
  [`${E}/src/render/world/x.ts`, '../../world/graph', true],
  // the engine's workers run the engine's stages; the history runs in a worker of Nornir's
  [`${E}/src/workers/x.ts`, 'nornir/src/history', false],
  [`${N}/src/app/x.ts`, '../game', true],
  // the boundary (D-678): Wanderglobe never imports Nornir, by name or by a path into apps/
  [`${E}/src/core/x.ts`, 'nornir', false],
  [`${E}/src/dev/x.ts`, '../../../../apps/nornir/src/app/main', false],
  [`${E}/src/reference/x.ts`, 'nornir/src/app/input/inputManager', false],
  [`${E}/tools/x.preview.ts`, 'nornir/src/app/hud', false],
  [`${E}/tests/x.test.ts`, '../../../apps/nornir/src/app/hud', false],
  [`${E}/src/dev/x.ts`, '../render/world/worldScene', true],
  // the engine's façade sits above world and render
  [`${E}/src/world/x.ts`, '../engine/engine', false],
  [`${E}/src/render/x.ts`, '../engine/engine', false],
  // and Nornir reaches the engine through its package name and exports map
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/internal/world/worldStore', false],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/src/world/worldStore', false],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe', true],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/weather', true],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/dev/style.css', true],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/reference', true],
  [`${N}/src/app/x.ts`, '../../../../packages/wanderglobe/src/world/worldStore', false],
  [`${N}/tests/x.test.ts`, '@nickelm/wanderglobe/testing/weatherWorld', true],
  // engine profiles (WP-2.138, D-794): renderer-free data that core and world never read
  [`${E}/src/core/x.ts`, '../profiles', false],
  [`${E}/src/world/x.ts`, '../profiles/ground', false],
  [`${E}/src/world/settlements/x.ts`, '../../profiles', false],
  [`${E}/src/world/gpu/x.ts`, '../../profiles/layers', false],
  [`${E}/src/profiles/x.ts`, '../render/world/worldScene', false],
  [`${E}/src/profiles/x.ts`, '../render/common/terrain/quadtree', false],
  [`${E}/src/profiles/x.ts`, '../world/worldStore', false],
  [`${E}/src/profiles/x.ts`, '../core/units', false],
  [`${E}/src/profiles/x.ts`, 'three/webgpu', false],
  [`${E}/src/profiles/x.ts`, '../engine/engine', false],
  [`${E}/src/profiles/x.ts`, './ground', true],
  [`${E}/src/render/x.ts`, '../profiles', true],
  [`${E}/src/dev/x.ts`, '../profiles/ground', true],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/profiles', true],
  [`${N}/src/app/x.ts`, '@nickelm/wanderglobe/profiles/ground', false],
];

describe('layering rules', () => {
  it.each(IMPORTS)('%s importing %s: allowed %s', async (file, spec, allowed) => {
    const hits = await violations(file, importOf(spec));
    expect(hits.includes('fatal')).toBe(false);
    expect(hits.length === 0).toBe(allowed);
  });

  it.each([
    `${N}/src/history/x.ts`,
    `${N}/src/game/director/x.ts`,
    `${E}/src/core/x.ts`,
    `${E}/src/world/x.ts`,
  ])('Math.random is banned in %s', async (file) => {
    expect(await violations(file, 'export const r = Math.random();\n')).toEqual([
      'no-restricted-properties',
    ]);
  });

  it.each([`${N}/src/game/x.ts`, `${N}/src/game/combat/x.ts`])(
    'Math.random is allowed in %s',
    async (file) => {
      expect(await violations(file, 'export const r = Math.random();\n')).toEqual([]);
    },
  );
});

describe("Nornir's imports of the engine", () => {
  // The files as they are, without the lint's word for it (WP-2.118's done-when).
  const root = resolve(import.meta.dirname, '../../..');
  const files = ['src', 'tests'].flatMap((dir) =>
    readdirSync(join(root, N, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.m?tsx?$/.test(f))
      .map((f) => join(root, N, dir, f)),
  );
  const imports = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => ({
      file: file.slice(root.length + 1),
      spec: m[1]!,
    })),
  );

  it('go through the exports map and never past it', () => {
    const manifest = JSON.parse(readFileSync(join(root, E, 'package.json'), 'utf8')) as {
      name: string;
      exports: Record<string, unknown>;
    };
    const entries = Object.keys(manifest.exports).map((k) => manifest.name + k.slice(1));
    const known = (spec: string) =>
      entries.some((e) => (e.endsWith('*') ? spec.startsWith(e.slice(0, -1)) : e === spec));
    const engine = imports.filter((i) => i.spec.startsWith(manifest.name));
    expect(engine.length).toBeGreaterThan(20);
    expect(engine.filter((i) => !known(i.spec))).toEqual([]);
    expect(imports.filter((i) => /packages\/|wanderglobe\/src/.test(i.spec))).toEqual([]);
  });

  it("take the game layer's from the entries open to it alone", () => {
    const own = imports.filter(
      (i) => i.file.startsWith(`${N}/src/game/`) && i.spec.startsWith('@nickelm/wanderglobe'),
    );
    expect(own.length).toBeGreaterThan(0);
    expect(own.filter((i) => !/\/(contract|edits|core|body|query)$/.test(i.spec))).toEqual([]);
  });
});
