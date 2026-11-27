// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

/** Module paths, matched both as a directory import and as anything inside it. */
const layer = (name) => [`**/${name}`, `**/${name}/**`];

const RENDER_APP = {
  group: [...layer('render'), ...layer('app'), ...layer('sandbox'), ...layer('viewer')],
  message: 'World and core code must not depend on render or the app.',
};
const PAGES = [...layer('app'), ...layer('sandbox'), ...layer('viewer')];
const ABOVE_WORLD = {
  group: [...layer('history'), ...layer('game')],
  message: 'Core and world sit below the history simulation and the game and must not import them.',
};
/**
 * The history simulation and the game read the world through the world graph and the one
 * height function only (CLAUDE.md, rules 9 and 12): any import of a world module but
 * world/graph and world/edits. A regular expression, because gitignore-style negation cannot
 * re-include a folder inside an excluded one; the renderer's own world folder is not the world
 * layer.
 */
const WORLD_THROUGH_GRAPH = {
  regex: '^(?!.*(^|/)render/world(/|$))(.*/)?world(/(?!(graph|edits)(/|$)).*)?$',
  message:
    'Read the world through src/world/graph/ and the height function in src/world/edits/; add a missing fact to the graph builder.',
};
const GRAPHICS_PACKAGES = [
  { name: 'three/webgpu', message: 'Headless layers must not depend on the renderer.' },
  { name: 'three/tsl', message: 'Headless layers must not depend on shader code.' },
  { name: 'lil-gui', message: 'Debug UI belongs in src/app.' },
];
const NO_MATH_RANDOM = [
  'error',
  {
    object: 'Math',
    property: 'random',
    message: 'Non-deterministic. Use rng(worldSeed, "stream-name") from src/core/rng.ts.',
  },
];

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'tools/out/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['*.config.{js,ts}', 'tools/**'],
    languageOptions: { globals: { ...globals.node } },
  },
  // ---- Layering and determinism (see CLAUDE.md) ----
  {
    files: ['src/core/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            RENDER_APP,
            {
              group: [...layer('world'), ...layer('workers')],
              message: 'src/core is the leaf layer and must not import world or workers.',
            },
            ABOVE_WORLD,
          ],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // world may use three/webgpu + three/tsl for GPU compute (erosion, baking).
    files: ['src/world/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'lil-gui', message: 'Debug UI belongs in src/app.' }],
          patterns: [RENDER_APP, ABOVE_WORLD],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // The settlement generator reads world data only: no renderer, no app, no workers.
    files: ['src/world/settlements/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            RENDER_APP,
            {
              group: [...layer('workers'), ...layer('weather')],
              message:
                'The settlement generator reads the world graph, rivers, canopy and biomes only.',
            },
            ABOVE_WORLD,
          ],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    files: ['src/workers/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [RENDER_APP] }],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // The history simulation: a deterministic, headless stage between the world and the game.
    files: ['src/history/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            RENDER_APP,
            WORLD_THROUGH_GRAPH,
            {
              group: [...layer('workers'), ...layer('game')],
              message:
                'The history simulation is a stage the workers run; the game reads it, not the reverse.',
            },
          ],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // The game: headless rules (D-076); the app reads its state and drives the renderer.
    files: ['src/game/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            WORLD_THROUGH_GRAPH,
            {
              group: [...layer('render'), ...PAGES],
              message:
                'The game is headless (D-076): no renderer, no app pages; the app wires the game to the view.',
            },
          ],
        },
      ],
    },
  },
  {
    // The director is a deterministic stage of the world; the rest of the game may roll freely.
    files: ['src/game/director/**'],
    rules: { 'no-restricted-properties': NO_MATH_RANDOM },
  },
  {
    files: ['src/render/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: PAGES,
              message: 'The renderer must not depend on the app pages.',
            },
            {
              group: layer('game'),
              message:
                "The renderer must not import the game's rules; the game drives the renderer.",
            },
          ],
        },
      ],
    },
  },
  prettier,
);
