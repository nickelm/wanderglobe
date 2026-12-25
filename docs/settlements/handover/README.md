# Resuming the grown settlements (WP-2.190)

Working notes for whoever continues this branch after an interruption. This folder goes away before the merge.

Read in this order: `docs/proposals/settlements.md` (P-065, the design), D-1170 to D-1183 in `docs/decision-log.md`, `notes/CONTRACT.md`, then the notes of the track you take up. `dossiers/` describe the code as the audit found it, with file and line references. `briefs/` hold the task texts of the first round. `scripts/` are helpers copied from a scratch folder: their paths need adjusting.

## State on 2026-12-25, 23:30 UTC

All eight stages are built and wired into the app; the package awaits Niklas's review. `docs/settlements/report.md` has the results and the weak points, `TODO.md` the open decisions.

What a next session may take up: the frame rate on a GPU, the camera inside the inn, and D-1176 and D-1183 once they are decided.

## Rebuilding the tools on a new machine

- Blender: `pip install bpy` (5.x) in a virtual environment, then `python packages/wanderglobe/tools/settlementKit/build.py`; its README has the options.
- Software GPU: `apt-get update && apt-get install -y mesa-vulkan-drivers`, then `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json`.
- Aligned roads for seed 1983: `tools/alignment.preview.ts` with `SEED=1983 SAVE=<file>`.
- Ground patches of real settlements: `tools/grownSites.preview.ts` (`scripts/edits-dump.sh`).
- The ten sites and their cameras: `scripts/shots.json`.
