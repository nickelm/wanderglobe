# Dossier: tools and headless rendering

Measured 2026-12-25 in this container: 4 CPUs, 15 GB RAM, no GPU, generator 41, seed 1983.
Paths are under `packages/wanderglobe/` unless absolute. `$S` = `/tmp/claude-0/s/277912194949/scratchpad/understand`.

## 1. Ready to use

| Thing | Where |
| --- | --- |
| Table of all 14,811 settlements, with field notes and 16 candidate sites | `$S/settlements-1983.json` (7.3 MB; `candidates`, `settlements`, `fields`, `counts`) |
| Query examples over that table | `$S/q.py` |
| Table tool / pose tool (vitest previews outside the repo) | `$S/table.preview.ts`, `$S/shots.preview.ts`, config `$S/vitest.scratch.config.ts`, runner `$S/t.sh <tag> <file>` |
| Render runner | `$S/r.sh <tag>` (env passes through; log in `$S/logs/<tag>.log`; images in `$S/out/`) |
| Poses for the candidates (street and air) | `$S/shots.json`, `$S/shots-alt.json` |
| Baseline images of today's settlements | `$S/baseline/` (section 6) |
| Aligned roads of seed 1983 | `$S/alignments-1983.v8` (see section 5 for its state) |
| World cache | `/tmp/wanderglobe-tools-worlds/` (179 MB, already filled) |

`$S` and `/tmp` do not survive the container. Copy what we want to keep.

## 2. Driver

- lavapipe is installed: `/usr/share/vulkan/icd.d/lvp_icd.json`, Mesa 25.2.8, LLVM 20, Vulkan 1.4; `vulkaninfo --summary` shows one device, `llvmpipe (LLVM 20.1.2, 256 bits)`, type CPU. Dawn (`webgpu` in `node_modules`) finds it with no env. `VK_ICD_FILENAMES` is unset by default; I set it to the lavapipe file for safety, so no other ICD is tried.
- `/usr/bin/time` and Blender are not installed; `import bpy` fails in system Python. Chromium 1243 is in `/opt/pw-browsers`, but per `docs/` the world view in Chromium over lavapipe grows to about 12 GB and dies. Use the Node renders, not the browser.
- A frame of a town at 960x540 costs 0.75 to 3 s of wall time here. Draw calls and triangles are meaningful; times are not. **60 FPS cannot be verified in this container.** The repo's own rule is the same (`tools/terrainBench.preview.ts` header).

## 3. Commands and measured times

All from the worktree root. `W` must be a multiple of 64 (`tests/gpu/renderer.ts:36`); 960 is.

```
export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json
VIEWS=biomeshots BIOME_SHOTS=<abs>/shots.json BIOME_SHOTS_ONLY=town-23,village-480 \
W=960 H=540 PERF=2 OUT=<abs dir> \
npx vitest run --config vitest.tools.config.ts tools/render.preview.ts --testTimeout=7200000 --disable-console-intercept
```

| Step | Wall time |
| --- | --- |
| World from nothing (`previewWorld`, GRES 512, TRES 128) | about 4 min, once; 67 MB `1983-90621a841cc9ad89.v8` |
| Drawn ground for the water plan (`keptGround`) | about 1 min, once per kernel text; 26 MB `drawn-1983-512-g41-v3-<hash>.i16` |
| Coarse pass (`buildWorld`), every run | 7 to 10 s |
| Water plan (`riverTerrain`) with cached ground, every run | 32 s alone, up to 85 s under load |
| Terrace plan, every render run | 72 s, 111 s under load (515 data tiles) |
| First view of a run (shader compile) | 131 to 176 s |
| Later views | street 68 to 183 s, air 11 to 31 s |
| 8 views, one process, PERF=2 | 10 min 2 s |
| 12 views, sharing the CPU with alignment | 17 min 8 s |
| Alignment of all 850 links, sharing the CPU | 24 min 46 s, once; 9.7 MB |
| First run: world, ground, 3 views, sharing the CPU | 16 min 2 s |
| Level-6 data tiles | about 0.15 to 0.2 s each |

Consequences:
- Start-up is 3 to 5 min per process: put many views in one run. Ten settlements at three views each is roughly 45 to 60 min in one process with today's shaders; new kit shaders and shadow draws will add to that.
- Each process uses about 1.7 to 2.6 cores and 2.5 to 3.5 GB. Two render processes at a time is the practical limit.
- `TERRACES=0` skips the 72 s plan. It changes the terraced fields in the picture, so use it for iteration only.

### Gotchas

1. **Logs vanish.** Vitest 5 detects an agent (`std-env` `isAgent`) and uses the `minimal` reporter, which hides `console.log` of passing tests. Add `--disable-console-intercept`, always after the file name (before it, it swallows the file and runs everything; CLAUDE.md).
2. **Test timeout** is 600 s (`vitest.tools.config.ts`): a long list of views fails without `--testTimeout`.
3. **Unknown view names are ignored silently.** `VIEWS=city` renders nothing (there is no such view); `town`, `village`, `hamlet`, `citycore`, `westcity`, `hilltown`, `wallcity-road/-far/-dusk`, `walltown-*`, `slopetown-road`, `eye` exist.
4. **Images go to `OUT`**, else `tools/out/` in the repo (gitignored). Name: `render-<seed>-<view>.png`.
5. **`REVIEW=<package>` writes into the repo** (`src/dev/reviewPlaces.json`, or `REVIEW_FILE`). It is how the required review places (D-643) are made: `render.preview.ts:560-606`. `REVIEW_NAMES='{"<view>":["name","look"]}'`.
6. **Day matters.** Day 0 is mid-August for the main continent, which is in the south; northern places render in late winter colors, orange forests. For summer use `day` 150 in the north and 335 in the south (`biome-shots.json` does the same per shot).
7. **Trees and settlements need `detail`.** Named views set it; `DETAIL=1` forces it. `biomeshots`, `cam` and `berms` views set it.
8. **Clouds**: named views without `weather` use live weather; the `town` view has a cloud across a third of the frame. Pass `WEATHER=clear` or set it per shot.
9. The kept drawn ground is keyed by the kernel's text including the wonders, so a tool that builds the `TileSynthesizer` with other inputs makes its own 26 MB file and spends the minute again.
10. A `GENERATOR_VERSION` bump (`src/world/worldStore.ts:101`, 41 now) invalidates the 5 min of cache. `worldKey` does not see changes to the settlement planner, so plans always come fresh. No bump is needed for iteration.
11. `CITIES=0` hides the planned towns, `OFF=`/`TRY=` switch layers, `EDITS=0` drops the edits: good for before/after pairs.
12. Read `gpu.errors`: the tool throws at the end of the run on any GPU error, after the PNGs are written.

## 4. How views are framed (`tools/render.preview.ts`)

- `PreviewView` (line 347) is the record; the list is `PREVIEW_VIEWS`; views are gathered at about 2880-3135.
- **Best hook for us: `VIEWS=biomeshots` with `BIOME_SHOTS=<file>`** (`biomeShotViews`, line 1139). JSON: `{seed:"1983", shots:[{id, day, localHours, weather, pose:{lat,lon,heading,pitch,height,fov}}]}`; angles in radians, heading clockwise from north, `height` in m over the drawn ground (observer collision on, least 2 m; `OBS_CLEARANCE` lowers it). `seed` is a string and must match, else no views. `BIOME_SHOTS_ONLY=a,b` matches substrings (`city-2-` is safer than `city-2`). No repo change needed.
- `VIEWS=cam CAM=lat,lon,altitude,heading,pitch,fov` (degrees, altitude above sea level): two frames, noon and sun 8 degrees up (`camViews`, 774). `VIEWS=berms BERM_VIEWS=<file>` takes a list of the same with `ground` (m over the level-6 ground).
- `gate: {back, aim}` (`gateStation`, 2705) and `green` (`greenStation`, 2655) call `planSettlement` themselves to find the road gate or the green. Both must be rewired to the new generator, or they will frame places that no longer exist. So must `cityTargets` (2474, `industry`).
- Targets are picked in `cityTargets`: village = nearest 750 people; hamlet = nearest 50 people on under 8% slope; `hilltown` = steepest town up to 25%, on the 1.5 km grid only.
- `PERF=n` prints per group draws and triangles (`drawStats`, 2817) and `cities: plans, chunks, M tris, draws`; `DEBUG_CITIES=1` lists chunk LODs. `MSAA=4` matches the app; default is 1 sample, so thin fences and laundry will look worse in previews than in the app.
- `src/dev/places.ts`: only `city` and `town` places exist (`townSource`, 714; `TOWN_VIEW` 512: 1.6 radii out, 160 or 80 m up). Villages and hamlets are not in the L list. The ten sites should be review places, and a village/hamlet source is a small addition.

A pose generator belongs in the repo: `$S/shots.preview.ts` plans a settlement exactly as the city layer does (rivers, brooks, `InfraScene.roadLines`, `canopySeed`) and writes street and air poses. Port it as `tools/settlementShots.preview.ts`; add rooftop and vista poses.

## 5. What the render tool assembles, and where new settlement edits must plug in

The world's assembly is written out **four times**: `src/world/open/openWorld.ts` (`editsOf`, 636; the app), `src/render/showWorld.ts:60-109` (scene), `tools/render.preview.ts:3410-3570`, and `tools/benchScene.ts` (`cities.setWorld` at 240). About 30 more tools and tests call `terrainEditsFor`. Settlement terraforming has to be added to all four, best as one shared function (`settlementEdits(...)`) returning the operators.

- `terrainEditsFor(o)` (`src/world/edits/assemble.ts:25`) hard-codes `pads: []`. The planner's `plan.pads` are packed but **never applied anywhere**. Its open inputs for us are `operators` (any `EditOperator[]`), `terraces` and `walls`.
- Existing pattern to copy: `planWorldTerraces({graph, maps, radius, seed, synthesize, rivers, avoid})` plans on level-6 data tiles before the edits are assembled, for 124 settlements, at a known cost.
- The scene plans towns lazily, by distance (`CityLayer.update`, 818), one at a time in the worker, after the terrain is up. Edits are baked per level-6 tile when the terrain is set. So a town's terraces cannot come from today's lazy plan: either plan before `terrainEditsFor`, or allow adding operators and dropping the tiles they touch. Planning all 14,811 up front is too slow in tiles alone (6,682 level-6 tiles; 20 min here, less on a GPU).

**Plans depend on the alignment record.** `cities.setWorld({roads: infra.roadLines})` passes aligned roads when there are any, else the coarse straight lines. Same seed, two plans: previews without `ALIGNMENTS` do not show the town the app shows. "Identical output for identical seeds" must be stated for one road input, and the ten demo renders should use the alignments, so roads, bridges and gates meet:

```
SEED=1983 SAVE=<abs>/alignments-1983.v8 npx vitest run --config vitest.tools.config.ts tools/alignment.preview.ts --testTimeout=7200000 --disable-console-intercept
ALIGNMENTS=<abs>/alignments-1983.v8 ... render.preview.ts
```

`NEAR=lat,lon,km` aligns only links near one place. The full record is done: all 850 links, 24 min 46 s, exit 0, 9.7 MB at `$S/alignments-1983.v8`. It loads: a three-view run with it took 9 min 16 s, of which the tunnel seams 10.6 s (then cached) (`$S/out-aligned/`). Taunmath's roads curve through the town with it; Bonvurn, on straight tracks, looks the same. The alignment tool spells its parameters differently, so it generated and cached a second copy of the world (`1983-b01c735e011d8923.v8`, 5 min); I compared the two height maps and they are byte-identical.

## 6. Baseline: what today's settlements look like

Files in `$S/baseline/`, 960x540, summer, 15:00, clear, no alignments, 1 sample.

| File | What it shows |
| --- | --- |
| `city-2-krakoz-street.png` | Four-story flat-front blocks, dark flat panes, no doors at all, brown ground cover growing over the red dirt street. |
| `city-2-krakoz-air.png` | Readable old core, wards, wall with towers. The wall runs straight across a wide drawn river (the planner sees it as a brook); empty brown wards; large blank paved courtyards. |
| `town-23-grauvuth-street.png` | Inside the wall: good ashlar and conical towers, but the houses are near-black in shade, no doors, eaves clean and straight. |
| `town-23-grauvuth-air.png` | The best of today's plans: radial streets, market, suburbs along the road. Generic polygon wards, tiny houses in rows, checkerboard gardens. |
| `village-480-bradrei-street.png` | 17% slope: lanes run straight up and across it, houses sit on level bases with their foot along the slope; barns are blank boxes. |
| `village-480-bradrei-air.png` | Same polygon lanes as on flat ground; three-story white temple; purple heath texture ends hard at the plot edge, with stray triangles of cover between plots. |
| `hamlet-3154-teikest-street.png`, `-air.png` | Nine boxes round nothing in a forest clearing, no path, no green, no fence, no well. |
| `town-69-taunmath-street.png`, `-air.png` | Steep town: streets climb without steps or walls; row houses step up well. Heavy brown cover on the street. |
| `village-386-bedeirstad-street.png`, `-air.png` | **Eight or more houses and the temple stand in the sea.** |
| `hamlet-6742-kogran-*.png` | A stream that begins as a wedge at the hamlet; red barns on gravel. |
| `village-881-bonvurn-*.png` | The nicest site: rapids below a shelf. A lane stops dead at the water; temple cuts into the bank. |
| `hamlet-12691-thorfek-air.png` | Four houses on a tongue between streams, no paths, no crossing drawn. |
| `village-196-wirdistad-air.png` | **A star of bare paving and two roads: no building at all for 860 people.** |
| `town-33-mevostad-air.png` | The road crosses a braided 370 m river as a painted strip on the gravel (no alignments: no bridge). |
| `town-47-vaubaastby-air.png` | Port town with no link to its shore, 400 m off. |
| `city-5-krenstad-*.png` | Walled city in open savanna; wards empty; the wall bulges in unmotivated spikes. |
| `village-840-krunness-*.png` | 13% slope, same plan as anywhere; stray cover triangles; no props. |
| `tool-town.png`, `tool-village.png`, `tool-hamlet.png` | The render tool's own `town`, `village`, `hamlet` views, day as listed there. |

Quality overall: clean, legible massing from the air, no life at street level. No doors, thatch, yards, fences, props, steps or terraces. Unlit sides read as black or very dark blue, so timber detail on shaded walls will be lost unless the materials are kept light: judge kit colors in the engine, not in Blender.

Baseline cost (PERF, 960x540):

| View | City layer | Whole frame, approx. |
| --- | --- | --- |
| Krakoz street / air | 8 / 11 draws, 0.036 / 0.039 M tris | 53 / 39 draws, 0.24 / 0.15 M tris |
| Grauvuth street / air | 8 / 10 draws, 0.019 / 0.024 M tris | 52 / 28 draws, 0.10 / 0.06 M tris |
| Krenstad street / air | 6 / 6 draws, 0.022 / 0.040 M tris | about 66 / 19 draws |
| Bradrei street / air | 5 / 5 draws, 0.002 M tris | about 59 / 69 draws |

Object shadows add 7 to 9 draws. Today a whole town is about 20,000 triangles. A kit town will be 50 to 200 times that near the camera, so the budget is ours to set and must be measured here by counts. For a moving test add a path `tools/bench/paths/town.json` (format `BenchPath`, `src/dev/bench/path.ts:35`) and run `PATHS=town tools/terrainBench.preview.ts`; no existing path crosses a town.

## 7. The ground problem (most important finding)

The planner never sees the drawn ground. `CityCore.ground` (`src/workers/cityCore.ts`) and `settlementWorld` read `globalMapSampler(global.height, 512)`, cells of about 1.5 km, for height, slope and water. Meshes are then set on the drawn surface (`CityLayer.groundAt`, 1076).

- Bradrei's drawn slope is 17%, yet the plan has no stairs (0 m) and only 269 m of paths.
- Bedeirstad is built into the sea; 133 of 14,811 settlements have their center below sea level on the drawn ground, among them the city Eroa (3; -4.8 m) and the towns Hon (9), Rewime (31), Woawokipo (36), Waurailo (49), Heikrorby (59; -22 m) and Kolodal (65). Do not use these as showcases.
- Krakoz's wall crosses a river; Wirdistad (196, 860 people) plans to **zero buildings** today.

The new generator must be given a fine ground: level-6 data tiles through `drawnGroundSampler(tiles, radius, noise)` (`src/world/networks/fineGround.ts:71`), with `planGroundTiles`, `drawnTileOf` and `drawnLakeSampler` beside it. A level-6 tile is about 12 km wide at 48 m samples, plus the render detail's octaves; one settlement needs 1 to 4 tiles, about 0.2 to 0.8 s here. Slopes under 48 m are detail noise. Two cautions: tiles come from the GPU, so the worker must be sent their heights; and the GPU stage is exact across drivers only through `exactKernel`, which the plan's determinism now depends on.

A center on water has to be handled: move the center to dry ground within a few hundred meters, as part of the founding step, without touching the graph (its digests are pinned).

## 8. Seed 1983's settlements

6 cities, 65 towns, 2,863 villages, 11,877 hamlets.

| Tier | Slope over 300 m: median | 90th percentile | Max |
| --- | --- | --- | --- |
| city | 1.9% | 4.9% | 4.9% |
| town | 2.4% | 8.4% | 24% (Bensast, 54, desert) |
| village | 2.9% | 13% | 185% |
| hamlet | 3.7% | 16% | 130% |

- **No city stands on a real hillside, and none is nordic.** The six cities are in savanna or tropical forest: four western, two tropical styles. Styles by count: western 10,772, nordic 3,565, mediterranean 449, tropical 25. Medieval-north on the ten sites therefore means either forcing the pack for non-nordic sites or mapping every style to it for now; that needs a logged decision.
- Port flags: 3 cities, 27 towns, 2 villages, no hamlets. The flag comes from the coarse coast, so check `water.dist`. Village harbors must be found by drawn water.
- Rivers in `WaterIndex.segments` are mostly 18 m and wider. Smaller streams come only through `brooks`. The roads code fords only footpaths, up to 24 m (`CROSSING_TUNING.fordWidth`, `networks/riverCrossings.ts:66`). "River ford" sites are therefore ours to build: ford stones exist in `structures/fordLine.ts`.

### Ten proposed settlements

| Site | Index | Name | Tier, people | Lat, lon | Elev. | Slope 300 m | Why |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Hillside | 69 | Taunmath | town, 1,200 | -20.83700, -52.38281 | 918 m | 12.5% | Steepest usable town, nordic, forest, road through it |
| Hillside | 480 | Bradrei | village, 700 | 52.88927, -143.44392 | 488 m | 17.1% | Even slope (1.1 m rough), on a road, nordic: the terrace and step test |
| Harbor | 2 | Krakoz | city, 19,900 | 28.85021, -163.47656 | 29 m | 4.9% | Walled, river to the sea, port |
| Harbor | 386 | Bedeirstad | village, 750 | 42.53853, -89.64844 | 9 m | 12.5% | Bay at 75 m, nordic; today it drowns, so the best before/after |
| River ford | 12691 | Thorfek | hamlet, 17 | -15.76457, -47.93825 | 832 m | 11.1% | A tongue of land between streams; 20 m rapids at 54 m with a track crossing, nordic |
| River ford | 881 | Bonvurn | village, 520 | -34.77991, 177.53906 | 460 m | 16.9% | 21 m river at 70 m, two track crossings; ford plus footbridge |
| Plain | 23 | Grauvuth | town, 3,100 | 43.23734, -88.94531 | 30 m | 1.0% | Walled, 13 m relief, nordic; use as the performance town |
| Plain | 3154 | Teikest | hamlet, 87 | 44.33966, 95.67542 | 23 m | 0.5% | Flat grassland and wood; smallest tier |
| Mountain | 5 | Krenstad | city, 10,700 | 14.80436, 138.86719 | 286 m | 3.7% | Walled, 842 m of rise within 10 km |
| Mountain | 840 | Krunness | village, 530 | 55.02382, -127.04082 | 348 m | 13.2% | 1,541 m of rise within 10 km, nordic |

Two cities, two towns, four villages, two hamlets. Alternates in the JSON: Mevostad (33, town on a 370 m river: a bridge town, 45 buildings today), Vaubaastby (47, nordic port town), Vanvul (55, hill town), Brurdind (64, high town), Wirdistad (196), Pevaina (0, 52,600 people: worst-case cost).

Rejected after looking at the pictures: Kogran (6742) and Heikinberg (5814) read well in the numbers, but their drawn stream begins as a sharp wedge beside the hamlet. Thorfek has only 4 buildings today; if that is too small to show, make Mevostad the second river site (a bridge town, not a ford).

Table caveats: heights are the drawn ground before edits; `crossings500` uses the graph's straight links, so aligned crossings move; `bridge` is the coarse graph's nearest, often tens of km; `water.kind: "lake"` includes the water plan's ponds.

## 9. Advice

1. Give the planner a `ground` built from level-6 tiles first; everything in the slopes stage depends on it.
2. Decide early where town edits are planned (before `terrainEditsFor`, near the camera) and route the four assemblies through one function.
3. Use one fixed `ALIGNMENTS` record for all demo renders and verification, and say so in the report.
4. Keep a `settlements` pose file in the repo (`tools/bench/settlements.json`, as `saga.json` does) so before and after use the same eyes; `VIEWS=biomeshots BIOME_SHOTS=` renders it without new code.
5. Iterate on plans with `tools/cities.preview.ts` (CPU only, seconds; draws plan PNGs) and on kit parts with `tools/modelRaster.ts` or Blender Cycles; save lavapipe for milestones. `cities.preview.ts` runs on the coarse world's heights, so it needs the fine ground too.
6. Kit GLBs: the engine loads no external assets today beyond fonts (CLAUDE.md, Stack; Rule 11 has models built from JSON specs), and nothing in `src/` or `tools/` reads GLB. Node's `fetch` does not read `file:` URLs, so the headless renderer needs a file-based path beside the browser's (the label-font tests pass `readFileSync` buffers, `tests/gpu/mapSoak.test.ts:34`). Both need a design choice and a logged decision.
7. Commit images as WebP and small: the art references use about 0.5 MB each. Ten sites at three views is 30 images.
