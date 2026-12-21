# Nornir

The game: a fantasy role-playing game in the tradition of theme-park MMOs, played by one human in a world full of simulated adventurers, set on a world that Wanderglobe (`packages/wanderglobe`) generates from a seed. The design is in [docs/design.md](docs/design.md); the game's proposals are in [docs/proposals/](docs/proposals/), indexed with the engine's in the root's `docs/proposals/README.md`.

Nornir owns the deployed site (D-684): `index.html` (the shell), `viewer.html` and `effects.html` (the engine's dev pages, loaded through `@nickelm/wanderglobe/dev/viewer` and `@nickelm/wanderglobe/dev/sandbox`) and `proving.html`, built by `vite.config.ts` into `dist/` and served on GitHub Pages at `/wanderglobe/`, the same URLs as before the split. `proving.html` is the proving ground (WP-2.143, D-813): Nornir's character on a test level of ramps, rises, a wall, ledges, a bump and a pool, with no world, sized for a phone; it loads none of the world's modules (`docs/build-order.md`, WP-2.143). Since WP-2.126 three training dummies stand on it, and the character fights them with the minimal combat rules (`src/game/combat/`): Tab, a click or a tap targets, Escape clears, 1 to 3 or the touch buttons use Strike, Hamstring cut and Second wind; `?seed=` and `?attempt=` choose the rolls. The IndexedDB database `wanderglobe-worlds` keeps its name (D-689); the saves stay in the engine's world store until WP-2.116 moves them here (D-685).

## Layout

```
index.html viewer.html effects.html   the site's pages
proving.html                          the proving ground's page (no world)
vite.config.ts                        the site's build at /wanderglobe/, and this workspace's tests
src/app/                              the shell: main, start and build screens, HUD, weather line, time and
                                      touch controls, debug panel, input, the free camera, the places panel;
                                      proving/, the proving ground's page
src/pages/                            the dev pages' entries
src/history/                          the history simulation (phase 3; empty for now)
src/game/                             the director, characters, combat and quests (phases 4–9; so far the character controller, the proving ground and combat/, the minimal combat rules)
tests/                                Vitest
docs/                                 design.md and the game's proposals
```

## The rules at the boundary

- Nornir imports Wanderglobe through its package name and exports map, never by a relative path into `packages/` (`eslint.config.js`, D-678). The public entries and what they hold are listed in `packages/wanderglobe/README.md`.
- `src/history/` and `src/game/` are headless and read the world through `@nickelm/wanderglobe/contract`, `@nickelm/wanderglobe/edits` and `@nickelm/wanderglobe/core` only, and the game moves its bodies on `@nickelm/wanderglobe/body` (the kinematic body, WP-2.115); `Math.random` is banned in the history and the director (Rules 5, 6, 9).
- The shell reaches the engine through its façade (`@nickelm/wanderglobe`: `Engine`, which opens the world with `openWorld` and shows it) and the documented entries only; the transitional `internal/*` entry went in WP-2.136, and the lint refuses a deep path under the package's name.
- Nornir may ship CC0 assets loaded at run time, each listed in `assets/PROVENANCE.md` (D-698); none exists yet.

Every command runs from the repository's root (`npm run dev`, `npm test`, `npm run build`, `npm run preview`); `CLAUDE.md` lists them.
