/**
 * The layering rules of eslint.config.js, checked against deliberate violations: each case lints
 * a one-line module at a path inside a layer and expects the rule to pass or fail. The modules
 * never exist on disk; ESLint resolves the config from the path alone.
 */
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

/** [file, import, allowed] */
const IMPORTS: [string, string, boolean][] = [
  // core and world sit below history and game
  ['src/core/x.ts', '../history', false],
  ['src/core/x.ts', '../game/index', false],
  ['src/world/x.ts', '../history', false],
  ['src/world/x.ts', '../game', false],
  ['src/world/graph/x.ts', '../../history/record', false],
  ['src/world/settlements/x.ts', '../../game', false],
  // history reads the world through the graph and the height function
  ['src/history/x.ts', '../core/rng', true],
  ['src/history/x.ts', '../world/graph', true],
  ['src/history/x.ts', '../world/graph/graph', true],
  ['src/history/x.ts', '../world/edits', true],
  ['src/history/sim/x.ts', '../../world/edits/heightService', true],
  ['src/history/x.ts', '../world', false],
  ['src/history/x.ts', '../world/graphics', false],
  ['src/history/x.ts', '../world/zones', false],
  ['src/history/x.ts', '../world/worldBuild', false],
  ['src/history/sim/x.ts', '../../world/gpu/erosion', false],
  ['src/history/x.ts', '../render/world/worldScene', false],
  ['src/history/x.ts', '../app/main', false],
  ['src/history/x.ts', '../workers/worldgenClient', false],
  ['src/history/x.ts', '../game', false],
  ['src/history/x.ts', 'three/webgpu', false],
  // game reads world the same way, and history
  ['src/game/x.ts', '../history', true],
  ['src/game/x.ts', '../world/graph/roads', true],
  ['src/game/director/x.ts', '../../world/edits', true],
  ['src/game/x.ts', '../world/zones', false],
  ['src/game/director/x.ts', '../../world/settlements/plan', false],
  ['src/game/x.ts', '../app/main', false],
  ['src/game/x.ts', '../viewer/main', false],
  ['src/game/x.ts', 'lil-gui', false],
  ['src/game/x.ts', 'three/webgpu', false],
  // the game is headless; the app wires it to the renderer
  ['src/game/x.ts', '../render/world/worldScene', false],
  ['src/game/combat/x.ts', '../../render/common/palette', false],
  ['src/render/x.ts', '../game', false],
  ['src/render/world/city/x.ts', '../../../game/director', false],
  ['src/render/world/x.ts', '../../world/graph', true],
  // the workers run the stages
  ['src/workers/x.ts', '../history', true],
  ['src/app/x.ts', '../game', true],
];

describe('layering rules', () => {
  it.each(IMPORTS)('%s importing %s: allowed %s', async (file, spec, allowed) => {
    const hits = await violations(file, importOf(spec));
    expect(hits.includes('fatal')).toBe(false);
    expect(hits.length === 0).toBe(allowed);
  });

  it.each(['src/history/x.ts', 'src/game/director/x.ts', 'src/core/x.ts', 'src/world/x.ts'])(
    'Math.random is banned in %s',
    async (file) => {
      expect(await violations(file, 'export const r = Math.random();\n')).toEqual([
        'no-restricted-properties',
      ]);
    },
  );

  it.each(['src/game/x.ts', 'src/game/combat/x.ts'])(
    'Math.random is allowed in %s',
    async (file) => {
      expect(await violations(file, 'export const r = Math.random();\n')).toEqual([]);
    },
  );
});
