// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

/** Module paths, matched both as a directory import and as anything inside it. */
const layer = (name) => [`**/${name}`, `**/${name}/**`];

/** The two workspaces (P-047): Wanderglobe, the world engine, and Nornir, the game. */
const ENGINE = 'packages/wanderglobe';
const GAME = 'apps/nornir';

/**
 * The app pages and the engine's own tools above the renderer: the explorer (dev/, with the
 * viewer and the sandbox), the reference body (reference/) and the weather audio (audio/), which
 * lived in src/app before the split; and the engine's façade (engine/, WP-2.136), which sits on
 * the world and the renderer.
 */
const PAGES = [
  ...layer('app'),
  ...layer('engine'),
  ...layer('sandbox'),
  ...layer('viewer'),
  ...layer('dev'),
  ...layer('reference'),
  ...layer('audio'),
];
const RENDER_APP = {
  group: [...layer('render'), ...PAGES],
  message: 'World and core code must not depend on render or the app.',
};
/**
 * Wanderglobe never imports Nornir (D-678): not by the package's name, which the hoisted root
 * node_modules would resolve, and not by a relative path into apps/.
 */
const NO_GAME = {
  group: ['nornir', 'nornir/**', ...layer('apps')],
  message:
    'Wanderglobe never imports Nornir (D-678): the game imports the engine, not the reverse.',
};
/** Nornir reaches the engine through its package name and exports map, never by a relative path. */
const NO_ENGINE_PATHS = {
  group: [...layer('packages')],
  message:
    "Import Wanderglobe through its package name and exports map ('@nickelm/wanderglobe/...').",
};
/**
 * And only through the map's entries (D-783, D-788): the façade and the documented entries, no
 * deep path (the exports map refuses one as well; `internal/*` left it in WP-2.136).
 */
const ENGINE_ENTRIES_ONLY = {
  regex:
    '^@nickelm/wanderglobe(?!(/(contract|core|world|edits|body|query|profiles|render|weather|reference|dev|dev/viewer|dev/sandbox|dev/style\\.css|testing/[A-Za-z0-9_]+))?$)(/.*)?$',
  message:
    'Import Wanderglobe through its documented entries only (packages/wanderglobe/README.md): no deep path; a missing name goes on an entry.',
};
const ABOVE_WORLD = {
  group: [...layer('history'), ...layer('game')],
  message: 'Core and world sit below the history simulation and the game and must not import them.',
};
/**
 * Engine profiles (WP-2.138, D-794): a profile changes when and how much is computed, never
 * what, so no stage of the world (and nothing below it) reads one.
 */
const NO_PROFILES = {
  group: [...layer('profiles')],
  message: 'Core and world never import profiles (D-794): a profile never changes a world record.',
};
/**
 * Nornir's history simulation and game read the world through the engine's public contract, its
 * edit API and its core only (CLAUDE.md, rules 9 and 12; D-678): any import of the engine but
 * `@nickelm/wanderglobe/contract`, `@nickelm/wanderglobe/edits` and `@nickelm/wanderglobe/core`. A regular expression,
 * because gitignore-style negation cannot re-include an entry inside an excluded package.
 */
const WORLD_THROUGH_CONTRACT = {
  regex: '^@nickelm/wanderglobe(?!/(contract|edits|core)$)(/.*)?$',
  message:
    'Read the world through @nickelm/wanderglobe/contract (the graph and the height function), /edits and /core; add a missing fact to the graph builder and the contract.',
};
/**
 * The game moves its bodies on the engine's kinematic body as well (WP-2.115, P-047), and asks the
 * ground and waits for the world's events through the world queries (WP-2.118, D-703): the same
 * entries, `@nickelm/wanderglobe/body` and `@nickelm/wanderglobe/query`. The history simulation
 * moves no bodies and asks no ground.
 */
const GAME_THROUGH_CONTRACT = {
  regex: '^@nickelm/wanderglobe(?!/(contract|edits|core|body|query)$)(/.*)?$',
  message:
    'Read the world through @nickelm/wanderglobe/contract (the graph and the height function), /edits, /core, /body and /query; add a missing fact to the graph builder and the contract.',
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
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/tools/out/**'] },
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
    files: [
      '*.config.{js,ts}',
      '**/*.config.{js,ts}',
      `${ENGINE}/tools/**`,
      `${ENGINE}/scripts/**`,
      `${GAME}/tools/**`,
      'scripts/**',
    ],
    languageOptions: { globals: { ...globals.node } },
  },
  // ---- Layering and determinism (see CLAUDE.md) ----
  {
    // The whole engine: no Nornir. The blocks below repeat NO_GAME, because a later block's
    // no-restricted-imports replaces an earlier one's for the files both match.
    files: [`${ENGINE}/**`],
    rules: { 'no-restricted-imports': ['error', { patterns: [NO_GAME] }] },
  },
  {
    files: [`${ENGINE}/src/core/**`],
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
            NO_PROFILES,
            NO_GAME,
          ],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // world may use three/webgpu + three/tsl for GPU compute (erosion, baking).
    files: [`${ENGINE}/src/world/**`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'lil-gui', message: 'Debug UI belongs in src/app.' }],
          patterns: [RENDER_APP, ABOVE_WORLD, NO_PROFILES, NO_GAME],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // The settlement generator reads world data only: no renderer, no app, no workers.
    files: [`${ENGINE}/src/world/settlements/**`],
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
            NO_PROFILES,
            NO_GAME,
          ],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // The engine's workers; the history simulation runs in a worker of Nornir's own (P-047).
    files: [`${ENGINE}/src/workers/**`],
    rules: {
      'no-restricted-imports': ['error', { patterns: [RENDER_APP, NO_GAME] }],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // Engine profiles: renderer-free data (WP-2.138, D-794). Nothing of the engine but the
    // profiles' own modules: no renderer, no world, no workers, no pages, no graphics packages.
    files: [`${ENGINE}/src/profiles/**`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            RENDER_APP,
            {
              group: [
                ...layer('world'),
                ...layer('workers'),
                ...layer('core'),
                ...layer('weather'),
              ],
              message:
                'Profiles are data (D-794): they import nothing of the engine, so any layer may read them.',
            },
            ABOVE_WORLD,
            NO_GAME,
          ],
        },
      ],
    },
  },
  {
    // Nornir: the engine through its package name only.
    files: [`${GAME}/**`],
    rules: {
      'no-restricted-imports': ['error', { patterns: [NO_ENGINE_PATHS, ENGINE_ENTRIES_ONLY] }],
    },
  },
  {
    // The history simulation: a deterministic, headless stage between the world and the game.
    files: [`${GAME}/src/history/**`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            RENDER_APP,
            WORLD_THROUGH_CONTRACT,
            NO_ENGINE_PATHS,
            {
              group: [...layer('workers'), ...layer('game')],
              message:
                'The history simulation is a stage its worker runs; the game reads it, not the reverse.',
            },
          ],
        },
      ],
      'no-restricted-properties': NO_MATH_RANDOM,
    },
  },
  {
    // The game: headless rules (D-083); the app reads its state and drives the renderer.
    files: [`${GAME}/src/game/**`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GRAPHICS_PACKAGES,
          patterns: [
            GAME_THROUGH_CONTRACT,
            NO_ENGINE_PATHS,
            {
              group: [...layer('render'), ...PAGES],
              message:
                'The game is headless (D-083): no renderer, no app pages; the app wires the game to the view.',
            },
          ],
        },
      ],
    },
  },
  {
    // The director is a deterministic stage of the world; the rest of the game may roll freely.
    files: [`${GAME}/src/game/director/**`],
    rules: { 'no-restricted-properties': NO_MATH_RANDOM },
  },
  {
    files: [`${ENGINE}/src/render/**`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            NO_GAME,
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
