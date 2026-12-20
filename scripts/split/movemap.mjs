// The move map of WP-2.114 (P-047, Section 1 and 5): old path -> new path. Exported for the codemod.
export const E = 'packages/wanderglobe/';
export const N = 'apps/nornir/';
const NORNIR_APP = [
  'main.ts',
  'startScreen.ts',
  'buildScreen.ts',
  'hud.ts',
  'weatherLine.ts',
  'timeControls.ts',
  'touchControls.ts',
  'pageClose.ts',
  'buildStamp.ts',
  'debugGui.ts',
  'app.css',
  // Driven by the input layer and styled by app.css: with the game until the engine has an explorer page.
  'freeCamera.ts',
  'placesPanel.ts',
];
const DEV_APP = [
  'places.ts',
  'reviewPlaces.ts',
  'editsDebugView.ts',
  'frameTimeOverlay.ts',
  'atmosphereSettings.ts',
];
export const NORNIR_TESTS = [
  'hud',
  'input',
  'touchControls',
  'weatherLine',
  'pageClose',
  'buildStamp',
  'freeCamera',
];
/** The game's proposals (P-047, Section 5); P-048, the gameplay slice, is Nornir's too. Every other is the engine's. */
export const NORNIR_PROPOSALS = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 19, 20, 21, 27, 30, 31, 48,
];
export function move(p) {
  const pre = (a, b) => (p === a || p.startsWith(a + '/') ? b + p.slice(a.length) : null);
  let r;
  if ((r = pre('src/app/input', N + 'src/app/input'))) return r;
  if ((r = pre('src/app/bench', E + 'src/dev/bench'))) return r;
  if ((r = pre('src/app/audio', E + 'src/audio'))) return r;
  if (p.startsWith('src/app/')) {
    const b = p.slice('src/app/'.length);
    if (NORNIR_APP.includes(b)) return N + p;
    if (DEV_APP.includes(b)) return E + 'src/dev/' + b;
    if (b === 'walker.ts') return E + 'src/reference/walker.ts';
    throw new Error('unmapped ' + p);
  }
  if (p === 'src/game/character/controller.ts') return E + 'src/reference/controller.ts';
  if (p.startsWith('src/game/') || p.startsWith('src/history/')) return N + p;
  if (p === 'src/data/reviewPlaces.json') return E + 'src/dev/reviewPlaces.json';
  if ((r = pre('src/sandbox', E + 'src/dev/sandbox'))) return r;
  if ((r = pre('src/viewer', E + 'src/dev/viewer'))) return r;
  for (const d of ['src/core', 'src/world', 'src/render', 'src/workers', 'src/data'])
    if ((r = pre(d, E + d))) return r;
  if (p === 'src/env.d.ts') return N + p;
  if (p === 'src/style.css') return E + 'src/dev/style.css';
  if (['index.html', 'viewer.html', 'effects.html'].includes(p)) return N + p;
  if (p.startsWith('public/')) return N + p;
  const t = /^tests\/([^/]+)\.test\.ts$/.exec(p);
  if (t && NORNIR_TESTS.includes(t[1])) return N + p;
  if ((r = pre('tests', E + 'tests'))) return r;
  if ((r = pre('tools', E + 'tools'))) return r;
  if (p === 'vite.config.ts') return N + p;
  if (p === 'vitest.tools.config.ts') return E + p;
  // The documents by side (P-047, Section 5; D-681).
  if (p === 'docs/design.md') return N + p;
  if (p === 'docs/world-design.md' || p === 'docs/visual-style.md') return E + p;
  if ((r = pre('docs/art-references', E + 'docs/art-references'))) return r;
  if ((r = pre('docs/art-loop', E + 'docs/art-loop'))) return r;
  const prop =
    /^docs\/proposals\/(P-(\d{3})-[^/]+\.md|engine-game-split\.md|gameplay-slice\.md)$/.exec(p);
  if (prop) {
    const n = prop[2] ? Number(prop[2]) : prop[1] === 'engine-game-split.md' ? 47 : 48;
    return (NORNIR_PROPOSALS.includes(n) ? N : E) + p;
  }
  return null; // stays
}
