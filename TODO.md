# TODO

The live list. Detail lives in `docs/build-order.md` (packages) and `docs/decision-log.md` (decisions); this file says where things stand. Updated 2026-11-30.

## Now: Phase 2, Walkable World

Phase 1, Foundation, closed on 2026-11-28 (D-092); its packages are in `docs/build-order.md`. Phase 2's packages in their run order (D-091):

| Package | Title                                   | Status    | Notes                                                                |
| ------- | --------------------------------------- | --------- | -------------------------------------------------------------------- |
| WP-2.1  | Railways out                            | done      | D-065; `GENERATOR_VERSION` 4; signed off 2026-11-28.                 |
| WP-2.11 | Terrain: build scheduler, cheap fixes   | done      | Walk 7.5 ms GPU (was 28), gorge 9.5 (was 44); signed off 2026-11-29. |
| WP-2.20 | Input layer                             | done      | P-019 package 1, D-090; `src/app/input/`; signed off 2026-11-29.     |
| WP-2.21 | Ground controller and camera            | done      | P-019 package 2; `src/game/character/`; signed off 2026-11-29.       |
| WP-2.22 | Free camera                             | done      | P-019 package 3; signed off 2026-11-29; D-096 open.                  |
| WP-2.9  | Sky and light                           | done      | P-018, D-089, D-098; signed off 2026-11-30.                          |
| WP-2.2  | Main and local roads that wind          | done      | D-066, D-100, D-102, D-104; 2.2a–e signed off 2026-11-30.            |
| WP-2.12 | GPU tile pages                          | in review | P-017 package 3; 2.12a budget, 2.12b pages, 2.12c meshes built.      |
| WP-2.3  | Settlements at fantasy scale            | open      | D-067.                                                               |
| WP-2.13 | CDLOD terrain                           | open      | P-017 package 4.                                                     |
| WP-2.4  | Settlement plans from organic cores     | open      | D-068; first finds why buildings do not show in the browser.         |
| WP-2.14 | Levels 11 and 12, GPU detail            | open      | P-017 package 5.                                                     |
| WP-2.24 | Movement tuning                         | open      | P-019 package 5.                                                     |
| WP-2.23 | Flying mount                            | open      | P-019 package 4.                                                     |
| WP-2.5  | The zone tier                           | open      | D-069.                                                               |
| WP-2.15 | Micro-relief by terrain type            | open      | P-017 package 6.                                                     |
| WP-2.6  | Footpaths and game trails               | open      | D-066.                                                               |
| WP-2.10 | Clouds that move with the weather       | open      | P-018 option 5.                                                      |
| WP-2.16 | GPU placement; trees for the near shell | open      | P-017 package 7, D-081.                                              |
| WP-2.17 | Local variation                         | open      | P-017 package 8; before WP-2.8.                                      |
| WP-2.7  | The diorama grammar and kit             | open      | D-070, D-073, D-074.                                                 |
| WP-2.8  | Ambient placement                       | open      | D-072, D-075.                                                        |
| WP-2.28 | Lamps and smoke                         | open      | The rest of D-043's recasting.                                       |
| WP-2.18 | Impostors for lines and singles         | open      | P-017 package 9.                                                     |
| WP-2.19 | Horizon culling, memory governor        | open      | P-017 package 10.                                                    |
| WP-2.25 | Keybindings, settings, keyboard lock    | open      | P-019 package 6.                                                     |
| WP-2.26 | Swimming                                | open      | P-019 package 7.                                                     |
| WP-2.27 | Gamepad                                 | open      | P-019 package 8.                                                     |

## Decisions Needed

Open entries in `docs/decision-log.md`, each with what the code does today and a recommendation.

- [ ] **D-116** the shared build budget's size: 8 ms now; measure on the G14 with the Builds line, then lower toward 4 ms if streaming keeps up.
- [ ] **D-117** which cell a vertex on a cell's edge takes its zone from: the CPU's float64 choice, handed to the GPU, until WP-2.13 takes it from integer face coordinates on both paths.
- [ ] **D-103** a floor inside tunnels for characters: a layered query beside the height function (the bore's floor, else the surface); take it up with the character work that needs it.
- [ ] **D-099** the terrain's depth pre-pass, off since distant tiles showed holes: re-measure without it; take it up in WP-2.13 if needed.
- [ ] **D-096** the free camera: every build until phase 4, then `?dev`; P copies the view, G toggles collision; the wheel sets speed, not the field of view.
- [ ] **P-002** the shape of the difficulty curve (cap 100 is set, D-052); **P-005** binding versus defeating an aspect.

Decided on 2026-11-27: P-016, small-scale structure (D-065 to D-075), now WP-2.1 to WP-2.8 in the build order; P-017, terrain level of detail (D-076 to D-082), with its benchmark as WP-1.11 and nine terrain packages for phase 2.

Decided on 2026-11-26: D-042 planet size, D-043 no modern-era content, D-044 zones, D-045 director nudges, D-046 history owns cultures and names, D-047 save model, D-051 a branch per package with `main` deploying itself, the proposal answers D-052 to D-064, and D-083 (a headless game; only the director is deterministic). On 2026-11-27: D-048 (no binding time budget yet) and D-085 (the alignment pool stays at 8 workers; the GPU's tile synthesis sets the pace), D-086 (the grids halve with the radius; WP-1.6 split in two). On 2026-11-30: D-104 (steep tunnels, jumping to places; delves as P-021), D-102 (stone arches over valleys, rope bridges, causeways, winding carved tunnels), D-101 (winding roads' review: no folds, avenues in runs; few roads and summit stairs later), D-100 (roads in the soil's colors, carved tunnels, few bridges), D-098 (WP-2.9b's targets). On 2026-11-29: D-097 (the free camera looks on the right button; Backspace, F8, Mouse 5), D-093 (WP-2.11b leads with the terrain's fragment cost), D-094 (the shared build budget into WP-2.12, the per-node error into WP-2.13), D-095 ("strafe" allowed). On 2026-11-28: D-087 (keep Earth's air), D-088 (the tectonic belts follow the planet), D-089 (P-018: time controls now, the sky early in phase 2), D-050 and D-090 (P-019: controls in the style of the reference games), D-049 (the game's interface deferred to phase 5), D-091 (phase 2's run order) and D-092 (phase 1 closed).

## Known Gaps

Carried from the extraction (`docs/archive/extraction-notes.md`) and still open.

- [x] **Terrain gaps in the browser** (Niklas, 2026-11-29): from the depth pre-pass alone, a precision mismatch between its depth copy and the shaded pass. Fixed (the shaded pass's own vertex code, a push for the rounding of large coordinates); confirmed by Niklas the same day, the pre-pass on again.
- [x] On the G14 at standing height over covered ground the scene pass was GPU-bound (walk 33 fps, gorge 21). WP-2.11b: per-level segment lists and the depth pre-pass bring them to 110 and 87 fps (P-017, appendix).
- [ ] On lavapipe, cancelling a build after the coarse world is on the map loses the WebGPU device (five "Instance dropped in popErrorScope" page errors; a later Load then fails). Cancelling before it no longer does (WP-1.4). Not seen on a GPU: to check on the G14 (debug panel → Cancel generation once the planet shows, then Generate).
- [x] `tests/gpu/mapSoak.test.ts`: the test, not a leak. Sixteen cycles never filled the map's 120 MiB mesh cache (319 meshes), so the count rose toward it; the test now sets a budget it fills and checks the steady state and the cap (WP-1.9, 2026-11-28).
- [x] `tests/gpu/effectsScene.test.ts`: 3 s alone; given 120 s for a full run on a loaded machine (WP-1.9).
- [ ] Zone recipes store haze, grading, warmth, clouds and particles, but only the palette shift is applied (the set dresser's levers, D-060).
- [x] A browser smoke test drives the shell: `npm run smoke` (`tools/browser.smoke.mjs`, WP-1.9). It passed on the G14 with `HEADED=1` (Niklas, 2026-11-28: walked 7.6 m, no errors, 22 s with the world cached). Headless, its first run there timed out waiting for a picked spot after a fresh build; the tool now clicks again until a spot is picked and names the adapter, warning of a software one. In the cloud container on lavapipe the world view outgrows the container's 15 GB at its first frame (about 12 GB in Chromium's GPU process after two minutes); the browser benchmark (`npm run bench`) stops there too.
- [ ] The atmosphere above 20 km was never tuned; the free camera renders from orbit anyway.
- [ ] The "city" target `tools/render.preview.ts` picks on seed 1983 stands on a steep valley side; another seed or `TARGET=town` shows planned streets.
- [x] Some terrain facets z-fight (Niklas, 2026-11-27): the canopy shell lying flat on the ground in its 9–12 km fade band. Fixed in WP-2.11a (the shell is cut where it would lie on the ground; the coplanarity check reports zero); to confirm in the browser.
- [ ] Some tunnel entrances do not meet their surroundings (Niklas, 2026-11-30, signing off WP-2.2e): holes and gaps around portals, and road and portal out of line. The terrain's 24 m mesh cannot draw the cuttings; WP-2.14's finer levels, then P-025's opening record (WP-2.35), take it up.
- [ ] Tunnel interiors are too bright in places (Niklas, 2026-11-30): the torch and mouth-daylight terms in `tunnelLayer.ts` want toning down; with WP-2.35 or earlier as a small fix.
- [x] The console filled with "Unable to preventDefault inside passive event listener invocation" while Space or an arrow was held (Niklas, 2026-11-30): the keydown listener was passive. Fixed: keydown is not passive; `tests/input.test.ts` checks every Space, arrow and side-button press is stopped.
- [ ] Buildings do not show in the browser (Niklas, 2026-11-27) although `buildings` and `citiesOn` default to on; WP-2.4 diagnoses it first.

## Next: Phase 3, History Simulation

From `docs/design.md`, Section 15. Starts when phase 2 closes: peoples, cultures, factions, religions, wars and ruins over simulated millennia, with a readable history record and a naming system (D-046; P-013). The sundering is its first event.
