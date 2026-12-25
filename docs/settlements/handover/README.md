# Resuming the grown settlements (WP-2.190)

Working notes for whoever continues this branch after an interruption. This folder goes away before the merge.

Read in this order: `docs/proposals/settlements.md` (P-065, the design), D-1170 to D-1179 in `docs/decision-log.md`, `notes/CONTRACT.md`, then the notes of the track you take up. `dossiers/` describe the code as the audit found it, with file and line references. `briefs/` hold the task texts of the first round. `scripts/` are helpers copied from a scratch folder: their paths need adjusting.

## State on 2026-12-25, 21:00 UTC

The first round of work stopped at 18:20 UTC, in mid-edit. `main` at a3648f41 passes all 339 test files (3353 tests), so every failure on this branch is the branch's own.

| Track                                    | Done                                                                                                   | Left                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Kit (stage 1)                            | Done: 99 parts (hedge bay and garden bed added in stage 5)                                             | –                                                                     |
| Layout (stages 2, 3)                     | Done, committed (f08e4e5e). Code of stages 6 and 7 is in it (`quarters`, `ramparts`, `past`, `traces`) | Review of 6 and 7                                                     |
| Edits (stage 3)                          | Done, committed                                                                                        | Wiring in the app                                                     |
| Grammar (stage 4)                        | Done, committed (b7052ba7)                                                                             | –                                                                     |
| Renderer                                 | `GrownLayer`, kit loading, impostors, tests                                                            | Wiring into `CityLayer`, smoke, walls and palisades not drawn; review |
| Life (stage 5)                           | Done: `grown/life.ts`, `grown/room.ts`, `tests/grownLife.test.ts`                                      | –                                                                     |
| Game data (stage 8), integration, report | Nothing                                                                                                | `grown/gameData.ts`, then the city layer, worker, colliders, report   |

## Rebuilding the tools on a new machine

- Blender: `pip install bpy` (5.x) in a virtual environment, then `python packages/wanderglobe/tools/settlementKit/build.py`; its README has the options.
- Software GPU: `apt-get update && apt-get install -y mesa-vulkan-drivers`, then `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json`.
- Aligned roads for seed 1983: `tools/alignment.preview.ts` with `SEED=1983 SAVE=<file>`.
- Ground patches of real settlements: `tools/grownSites.preview.ts` (`scripts/edits-dump.sh`).
- The ten sites and their cameras: `scripts/shots.json`.
