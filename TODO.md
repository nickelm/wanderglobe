# TODO

The live list. Detail lives in `docs/build-order.md` (packages) and `docs/decision-log.md` (decisions); this file says where things stand. Updated 2026-11-28.

## Now: Phase 1, Foundation

| Package | Title                             | Status      | Notes                                                                                                                                                                                                    |
| ------- | --------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WP-1.1  | Documentation process             | done        | Commit `0bc2389`; signed off 2026-11-26.                                                                                                                                                                 |
| WP-1.2  | Vocabulary and provenance         | done        | Commit `270b6cc` (scrub test extended and encoded, provenance notes rewritten); notes archived in WP-1.1.                                                                                                |
| WP-1.3  | Repository structure for the game | done        | `src/history/`, `src/game/`, layering rules and `tests/layering.test.ts`; D-083; signed off 2026-11-27.                                                                                                  |
| WP-1.4  | Seeds, saving and loading         | done        | Save record and store beside the world cache; start screen lists, loads, deletes; `Ctrl S`; signed off 2026-11-27.                                                                                       |
| WP-1.5  | Generation timing baseline        | done        | Laptop: 139.5 s cold, alignment 73%; D-048, D-085 (pool stays at 8); signed off 2026-11-27.                                                                                                              |
| WP-1.6a | Planet size: the scale            | done        | D-042, D-086 to D-088: radius 500 km, relief pinned, grids 128/512, belts follow the planet; signed off 2026-11-28.                                                                                      |
| WP-1.6b | Planet size: continents, oceans   | done        | Naming bands, straits, climate reaches, weather systems and the map's bands follow the planet; signed off 2026-11-28.                                                                                    |
| WP-1.12 | Time controls                     | done        | `[` `]` hours, Shift days, Ctrl months; `,` `.` clock rate; sliders follow a drag; signed off 2026-11-28.                                                                                                |
| WP-1.7  | Modern-era content inventory      | done        | D-043: every row carried by phase 2's packages (WP-2.1, 2.2, 2.4 and the recast package); closed 2026-11-28.                                                                                             |
| WP-1.8  | Zone vocabulary                   | done        | D-044: the world's zones are the game's zones; no renaming; into the graph in phase 4.                                                                                                                   |
| WP-1.9  | Extraction gaps                   | done        | `mapSoak` was the test; `effectsScene` 120 s; `npm run smoke` passes on the G14; signed off 2026-11-28.                                                                                                  |
| WP-1.10 | Phase exit                        | open        | `npm run check` green, CI green on `main`, documents in step, sign-off recorded.                                                                                                                         |
| WP-1.11 | Terrain benchmark                 | in progress | D-082, P-017: 1.11a paths and headless runner (signed off 2026-11-28), 1.11b image checks (signed off 2026-11-28), 1.11c browser runner (built; waiting for the G14 run: `npm run bench`) and G14 table. |

## Decisions Needed

Open entries in `docs/decision-log.md`, each with what the code does today and a recommendation.

- [ ] **D-049 UI typeface and panels**: keep the monospaced or pixel face of the style guide for the game, or choose one for a fantasy RPG.
- [ ] **P-002** the shape of the difficulty curve (cap 100 is set, D-052); **P-005** binding versus defeating an aspect.

Decided on 2026-11-27: P-016, small-scale structure (D-065 to D-075), now WP-2.1 to WP-2.8 in the build order; P-017, terrain level of detail (D-076 to D-082), with its benchmark as WP-1.11 and nine terrain packages for phase 2.

Decided on 2026-11-26: D-042 planet size, D-043 no modern-era content, D-044 zones, D-045 director nudges, D-046 history owns cultures and names, D-047 save model, D-051 a branch per package with `main` deploying itself, the proposal answers D-052 to D-064, and D-083 (a headless game; only the director is deterministic). On 2026-11-27: D-048 (no binding time budget yet) and D-085 (the alignment pool stays at 8 workers; the GPU's tile synthesis sets the pace), D-086 (the grids halve with the radius; WP-1.6 split in two). On 2026-11-28: D-087 (keep Earth's air), D-088 (the tectonic belts follow the planet), D-089 (P-018: time controls now, the sky early in phase 2), D-050 and D-090 (P-019: controls in the style of the reference games).

## Known Gaps

Carried from the extraction (`docs/archive/extraction-notes.md`) and still open.

- [ ] On lavapipe in the cloud container, the world view's first frame in Chromium grows the GPU process past the container's memory (about 12 GB in two minutes) and the device is lost; the smoke test and the browser benchmark both stop there (seen 2026-11-28). Not seen on a GPU.
- [ ] On lavapipe, cancelling a build after the coarse world is on the map loses the WebGPU device (five "Instance dropped in popErrorScope" page errors; a later Load then fails). Cancelling before it no longer does (WP-1.4). Not seen on a GPU: to check on the G14 (debug panel → Cancel generation once the planet shows, then Generate).
- [x] `tests/gpu/mapSoak.test.ts`: the test, not a leak. Sixteen cycles never filled the map's 120 MiB mesh cache (319 meshes), so the count rose toward it; the test now sets a budget it fills and checks the steady state and the cap (WP-1.9, 2026-11-28).
- [x] `tests/gpu/effectsScene.test.ts`: 3 s alone; given 120 s for a full run on a loaded machine (WP-1.9).
- [ ] Zone recipes store haze, grading, warmth, clouds and particles, but only the palette shift is applied (the set dresser's levers, D-060).
- [x] A browser smoke test drives the shell: `npm run smoke` (`tools/browser.smoke.mjs`, WP-1.9). It passed on the G14 with `HEADED=1` (Niklas, 2026-11-28: walked 7.6 m, no errors, 22 s with the world cached). Headless, its first run there timed out waiting for a picked spot after a fresh build; the tool now clicks again until a spot is picked and names the adapter, warning of a software one. In the cloud container on lavapipe the world view outgrows the container's 15 GB.
- [ ] The atmosphere above 20 km was never tuned; the free camera renders from orbit anyway.
- [ ] The "city" target `tools/render.preview.ts` picks on seed 1983 stands on a steep valley side; another seed or `TARGET=town` shows planned streets.
- [ ] Some terrain facets z-fight (Niklas, 2026-11-27). Likely the canopy shell lying flat on the ground in its 9–12 km fade band; diagnosis in P-017, fix in its first phase-2 package.
- [ ] Buildings do not show in the browser (Niklas, 2026-11-27) although `buildings` and `citiesOn` default to on; WP-2.4 diagnoses it first.

## Next: Phase 2, Walkable World

From `docs/design.md`, Section 15. Starts when phase 1 closes.

- P-016's packages, in order (`docs/build-order.md`): WP-2.1 railways out, WP-2.2 winding main and local roads, WP-2.3 settlements at fantasy scale, WP-2.4 plans from organic cores, WP-2.5 the zone tier, WP-2.6 footpaths and trails, WP-2.7 the diorama grammar and kit, WP-2.8 ambient placement.
- A third-person character walks the globe with the day-night cycle, weather and long view distances; camera and controls in the style of the reference games (D-050, D-090, P-019: input layer, ground controller and camera, free camera, tuning, flying mount, bindings, swimming, gamepad). Packages at phase 1's exit.
- P-017's terrain packages (D-076 to D-081): CDLOD on GPU-resident tiles, 3 m near the player, micro-relief, local variation, trees in place of the near canopy shell, impostors; numbered at phase 1's exit.
- The rest of the WP-1.7 inventory (lamps, chimney and forge smoke), after WP-2.8.
