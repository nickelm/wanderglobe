# Nornir

The game: a fantasy role-playing game in the tradition of theme-park MMOs, played by one human in a world full of simulated adventurers, set on a world that Wanderglobe (`packages/wanderglobe`) generates from a seed. The design is in [docs/design.md](docs/design.md); the game's proposals are in [docs/proposals/](docs/proposals/), indexed with the engine's in the root's `docs/proposals/README.md`.

Nornir owns the deployed site (D-684): `index.html` (the shell), `viewer.html` and `effects.html` (the engine's dev pages, loaded through `@nickelm/wanderglobe/dev/viewer` and `@nickelm/wanderglobe/dev/sandbox`) and `proving.html`, built by `vite.config.ts` into `dist/` and served on GitHub Pages at `/wanderglobe/`, the same URLs as before the split. `proving.html` is the proving ground (WP-2.143, D-813): Nornir's character on a test level of ramps, rises, a wall, ledges, a bump and a pool, with no world, sized for a phone; it loads none of the world's modules (`docs/build-order.md`, WP-2.143). Since WP-2.126 three training dummies stand on it, and the character fights them with the minimal combat rules (`src/game/combat/`): Tab, a click or a tap targets, Escape clears, 1 to 3 or the touch buttons use Strike, Hamstring cut and Second wind; `?seed=` and `?attempt=` choose the rolls, and `?styles=swing` or the panel's row _Styles_ has the two styles go with the next swing (WP-2.173). `?class=` and `?level=`, or the row _Class_, make the player one of the seven classes at a level (WP-2.195); `?foelevel=`, or the level in the row _Foes_, sets the foes' (WP-2.203). Since WP-2.122 the character slides down what is too steep to stand on, swims the pool, stops at the trunks, boulders and dummies, and pays for a hard landing with its health. The IndexedDB database `wanderglobe-worlds` keeps its name (D-689); the saves stay in the engine's world store until WP-2.116 moves them here (D-685).

## Layout

```
index.html viewer.html effects.html   the site's pages
proving.html                          the proving ground's page (no world)
gallery.html                          the character gallery and the crowd bench (no world, P-051)
interface.html                        the interface's workbench: every skin over any ground, with a made-up group (no world, no WebGPU, P-084)
vite.config.ts                        the site's build at /wanderglobe/, and this workspace's tests
src/app/                              the shell: main, the walk's ground (walkGround.ts), the trouble log's file (troubleReport.ts), start and build screens, HUD, weather line, time and
                                      touch controls, debug panel, input, the free camera, the places panel;
                                      proving/, the proving ground's page
                                       interface/, the game's interface (P-084): a read-only view of the game, skins, layouts, windows, icons
src/pages/                            the dev pages' entries
src/history/                          the history simulation, which settles the world
src/game/                             the director, characters, combat and quests (phases 4–9; so far the character controller, the proving ground and combat/, the minimal combat rules)
tests/                                Vitest
docs/                                 design.md, the game's proposals, trouble/ (trouble logs handed over as review places)
```

## How the character moves

`src/game/character/` (WP-2.122, D-700 to D-702): `movement.ts` holds the numbers and the curves, `controller.ts` the `CharacterController`, on the engine's `KinematicBody`. What a host sets: `input`, `heading`, `body`'s ground (`query.bodyGround(inset)`), `obstacles` (`view.obstacles`, or a field over a made level's own records), and `gate`, a rule of its own on where the body may go. What it reads after a step: `state` (`grounded`, `sliding`, `airborne`, `swimming`), `velocity` (along the heading, to the right, up), `climb`, `waterDepth`, `blocked` and `contact` (what held it), `landed` for the step of a landing and `lastFall` for the last one (with `into`, the speed square into the ground, which is what counts: D-1485), `atEdge` (Jump would lift it out of the water). `fallHarm(fall)` gives the share of its health a landing costs; the host takes it (`Combat.fall`).

`src/app/walkGround.ts` ties a walk to a world: the world queries with the view's obstacles, the events, the body followed by the records, and the wait until the ground and the obstacles round it are in.

**The trouble log** (D-715) runs in development builds and under `?dev`: stuck for 3 s, a slide that starts on a path, a stop where the ground could be walked on, a fall through the ground, a lift of over 0.5 m out of it. Each new entry is a line in the console and a notice; _Save trouble log_ in the debug panel downloads the log in the review places' form, and `?seed=…&goto=body:lat,lon,heading,feet` puts the character itself at an entry (degrees, and the feet's height in meters). `docs/trouble/` holds the logs handed over with a package; `appendReviewPlace` (`@nickelm/wanderglobe/dev`) merges one into the engine's list.

**Phones and tablets** (WP-2.153, D-958). `src/app/deviceBudget.ts` runs the app under the engine's `DEVICE_PROFILE` where a finger is the first pointer; `?device=1` and `?device=0` force it on and off on any machine, and `?memory` shows in a corner what the page has asked of the GPU, now and at most, with the largest parts. `src/app/lastVisit.ts` keeps the last step reached in `localStorage` (`nornir.visit`: the build's step or the mode of play, the seed, the memory) and clears it when the page closes in the ordinary way or is put in the background. Where a record is left, the start screen says in a sentence where the last visit ended, and the world waits for a click (_Load the saved world_), so a page that resets as it loads does not load itself into the same reset. `src/app/deviceLost.ts` covers the page with a message and a Reload button when the graphics device is lost. The tools: `packages/wanderglobe/tools/browser.memory.mjs` (the page's memory by part and by step, at a device's size), `tools/memory.preview.ts` (the world view's, standing and walking, with the real kernels) and `tools/browser.reset.mjs` (ends the page at each step and reads the start screen).

## The rules at the boundary

- Nornir imports Wanderglobe through its package name and exports map, never by a relative path into `packages/` (`eslint.config.js`, D-678). The public entries and what they hold are listed in `packages/wanderglobe/README.md`.
- `src/history/` and `src/game/` are headless and read the world through `@nickelm/wanderglobe/contract`, `@nickelm/wanderglobe/edits` and `@nickelm/wanderglobe/core` only, and the game moves its bodies on `@nickelm/wanderglobe/body` (the kinematic body, WP-2.115) and asks the ground through `@nickelm/wanderglobe/query` (the world queries, events and obstacles, WP-2.118 and WP-2.119); `Math.random` is banned in the history and the director (Rules 5, 6, 9).
- The shell reaches the engine through its façade (`@nickelm/wanderglobe`: `Engine`, which opens the world with `openWorld` and shows it) and the documented entries only; the transitional `internal/*` entry went in WP-2.136, and the lint refuses a deep path under the package's name.
- Nornir may ship CC0 assets loaded at run time, each listed in `assets/PROVENANCE.md` (D-698); none exists yet.

Every command runs from the repository's root (`npm run dev`, `npm test`, `npm run build`, `npm run preview`); `CLAUDE.md` lists them.
