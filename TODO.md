# TODO

The live list. Detail lives in `docs/build-order.md` (packages) and `docs/decision-log.md` (decisions); this file says where things stand. Updated 2026-11-26.

## Now: Phase 1, Foundation

| Package | Title                             | Status         | Notes                                                                                                        |
| ------- | --------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| WP-1.1  | Documentation process             | in review      | This pass: CLAUDE.md, README.md, build order, decision log, proposals, archive. `docs/design.md` to commit.  |
| WP-1.2  | Vocabulary and provenance         | done           | Commit `270b6cc` (scrub test extended and encoded, provenance notes rewritten); notes archived in WP-1.1.    |
| WP-1.3  | Repository structure for the game | open           | `src/history/`, `src/game/`, layering rules in `eslint.config.js`. Code; starts after WP-1.1 sign-off.       |
| WP-1.4  | Seeds, saving and loading         | open           | Profiles hold worlds, worlds hold characters (D-047); a save record beside the world cache; start screen.    |
| WP-1.5  | Generation timing baseline        | open           | Report `StageTiming`; record the numbers in `docs/world-design.md`; set the budget for history and director. |
| WP-1.6  | Planet size                       | decided, to do | D-042: radius 500 km, landforms keep their size; `PLANET_RADIUS`, the scale section, `GENERATOR_VERSION`.    |
| WP-1.7  | Modern-era content inventory      | decided        | D-043: no modern-era content; every row removed or recast in phase 2 (inventory in the build order).         |
| WP-1.8  | Zone vocabulary                   | done           | D-044: the world's zones are the game's zones; no renaming; into the graph in phase 4.                       |
| WP-1.9  | Extraction gaps                   | open           | See _Known gaps_.                                                                                            |
| WP-1.10 | Phase exit                        | open           | `npm run check` green, CI green on `main`, documents in step, sign-off recorded.                             |

## Decisions Needed

Open entries in `docs/decision-log.md`, each with what the code does today and a recommendation.

- [ ] **D-048 Generation time budget**: how many minutes the whole pipeline may take once history and director passes exist (after WP-1.5 measures).
- [ ] **D-049 UI typeface and panels**: keep the monospaced or pixel face of the style guide for the game, or choose one for a fantasy RPG.
- [ ] **D-050 Controls**: mouse-capture look (today) or click-drag look as in the reference games, before the character work of phase 2.
- [ ] **P-016 Small-scale structure**: railways out first, four route classes, settlements at fantasy scale, a zone tier, the diorama grammar and its placement; eight decisions listed in the proposal (2026-11-27).
- [ ] **P-002** the shape of the difficulty curve (cap 100 is set, D-052); **P-005** binding versus defeating an aspect.

Decided on 2026-11-26: D-042 planet size, D-043 no modern-era content, D-044 zones, D-045 director nudges, D-046 history owns cultures and names, D-047 save model, D-051 a branch per package with `main` deploying itself, and the proposal answers D-052 to D-064.

## Known Gaps

Carried from the extraction (`docs/archive/extraction-notes.md`) and still open.

- [ ] `tests/gpu/mapSoak.test.ts` fails on a machine with a GPU: 274 relief tile geometries against a cap of 234. A cache-budget issue that predates the extraction; CI has no GPU and skips it.
- [ ] `tests/gpu/effectsScene.test.ts` times out at 30 s under a full run on a loaded machine and passes alone.
- [ ] Zone recipes store haze, grading, warmth, clouds and particles, but only the palette shift is applied (the set dresser's levers, D-060).
- [ ] No browser smoke test drives the shell; `tools/browser/launch.mjs` and `page.mjs` are the pieces it would be built from.
- [ ] The atmosphere above 20 km was never tuned; the free camera renders from orbit anyway.
- [ ] The "city" target `tools/render.preview.ts` picks on seed 1983 stands on a steep valley side; another seed or `TARGET=town` shows planned streets.
- [ ] `docs/design.md` is untracked until the WP-1.1 commit.

## Next: Phase 2, Walkable World

From `docs/design.md`, Section 15. Not broken into packages until phase 1 closes.

- A third-person character walks the globe with the day-night cycle, weather and long view distances.
- Low-polygon vegetation, rocks and settlements recast for the fantasy setting: the WP-1.7 inventory as one visual package (D-043).
- Camera and controls in the style of the reference games (D-050).
