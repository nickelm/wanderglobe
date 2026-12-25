# Resuming the grown settlements (WP-2.190)

Working notes for whoever continues this branch after an interruption. This folder goes away before the merge.

Read in this order: `docs/proposals/settlements.md` (P-065, the design), D-1170 to D-1179 in `docs/decision-log.md`, `notes/CONTRACT.md`, then the notes of the track you take up. `dossiers/` describe the code as the audit found it, with file and line references. `briefs/` hold the task texts of the first round. `scripts/` are helpers copied from a scratch folder: their paths need adjusting.

## State on 2026-12-25, 20:45 UTC

The first round of work stopped at 18:20 UTC, in mid-edit. `main` at a3648f41 passes all 339 test files (3353 tests), so every failure on this branch is the branch's own.

| Track                                              | Done                                                                                              | Left                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Kit (stage 1)                                      | Library, export, 16 exemplar parts, looks approved by Niklas; modules drafted for the other parts | Defenses unjudged; loader does not name the new modules; one contact sheet, critique, fixes; stones of the rubble wall poke through the door |
| Layout (stages 2, 3, 6, 7)                         | `growSettlement` runs on real ground, tests pass                                                  | Last look at cities 1, 2, 5, 8, gates, lint; review                                                                                          |
| Edits (stage 3)                                    | `EditStack.adopt`, patches, `groundOps`, GPU twin test passes                                     | `refreshGround` GPU test to confirm, three scratch tools to delete, review                                                                   |
| Grammar (stage 4)                                  | `composeHouse`, `meshHouse`, warp, solids, inn interior, validation, tests                        | Check against the finished kit; review                                                                                                       |
| Renderer                                           | `GrownLayer`, kit loading, impostors, tests                                                       | Wiring into `CityLayer`, smoke, walls and palisades not drawn; review                                                                        |
| Life, game data, integration, report (stages 5, 8) | Nothing                                                                                           | Everything                                                                                                                                   |

## Rebuilding the tools on a new machine

- Blender: `pip install bpy` (5.x) in a virtual environment, then `python packages/wanderglobe/tools/settlementKit/build.py`; its README has the options.
- Software GPU: `apt-get update && apt-get install -y mesa-vulkan-drivers`, then `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json`.
- Aligned roads for seed 1983: `tools/alignment.preview.ts` with `SEED=1983 SAVE=<file>`.
- Ground patches of real settlements: `tools/grownSites.preview.ts` (`scripts/edits-dump.sh`).
- The ten sites and their cameras: `scripts/shots.json`.
