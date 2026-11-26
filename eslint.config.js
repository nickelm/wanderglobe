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
          patterns: [RENDER_APP],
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
    files: ['src/render/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [...layer('app'), ...layer('sandbox'), ...layer('viewer')],
              message: 'The renderer must not depend on the app pages.',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
