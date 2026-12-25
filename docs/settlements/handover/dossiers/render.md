# Dossier: render (settlement drawing, models, light, kit loading)

Paths are under `packages/wanderglobe/` of the worktree unless they name `apps/`. "Measured" and "run" mark what was executed
for this dossier; everything else was read from the code. Estimates are marked as such. Nothing was rendered.

## 0. Short version

- Today one class, `CityLayer`, draws every settlement: non-indexed merged meshes per 1 km chunk (kit, box), one prism mesh and
  one lights mesh per settlement. No instancing, no fade between levels, no shadows beyond 120 m.
- 1 km chunks with `kitRange` 600 put about 1.3 km of city in full kit. A detailed kit needs cells of 64-128 m.
- WebGPU allows 8 vertex buffers. The repo does not raise that limit. Kit data must be packed (section 9).
- The engine has no GLB loader. Nornir has two; the engine may not import them. Blender (`bpy`) is not installed here.
- Recommended: **hybrid**. Merge house shells (base, walls, roof) on the CPU per cell, because every plot has its own size, sag
  and lean and the seams must close; **instance** the repeated parts (doors, windows, chimneys, signs, fences, props).
- Conflicts needing a logged decision: D-014 and "no external assets", building class budget 12-200 triangles, settlements at
  most 40 draws and 0.3 M triangles.

## 1. `CityLayer` (`src/render/world/city/cityLayer.ts`, 1442 lines)

`new CityLayer(terrain: TerrainRenderer, lighting: PlanetLighting)`, made in `worldScene.ts:345`; `effects` set at :393.

| Thing | Where | Note |
| --- | --- | --- |
| `kitRange` 600, `boxRange` 2000, `prismRange` 12000, `maxAltitude` 15000 | :288 on | from `GROUND_PROFILE.layers.settlementDetail`; `zoom` divides distances |
| `update(eye: Readonly<Vec3d>, heightAboveGround: number, view?: CullView): void` | :818 | once a frame, from `worldScene.ts:753` |
| LOD choice and rebuild | about :900-960 | `d = (eye.distanceTo(c.center) - CHUNK*0.7)/zoom`; rebuilt when `lod !== c.lod \|\| c.dirty`; the old mesh stays until the new one is built |
| `setLighting(i, level)` | :453 | settlement's lighting 0..1 |
| `setRuin(i, b, state): boolean`, `patchRuin` | :463, :482 | rewrites one building's range in place |
| `townsNear(d, reach): TownPlace[]` | :633 | feeds the obstacle records |
| `attachPlan(p, plan)` | :725 | builds chunk lists from a `PackedPlan` |
| `groundAt(p): GroundAt` | :1076 | drawn finest ground; `null` while the tile loads, so the build is retried |
| `buildChunk` / `buildPrisms` / `toMesh` | :1110 / :1132 / :1179 | |
| `buildLights` / `placePlumes` / `buildMaterial` | :1218 / :1289 / :1343 | |

- **Visibility gate**: `enabled && world && meshOptions().mode === 'biome' && heightAboveGround < maxAltitude`.
- **Scene wiring** (`worldScene.ts`): `cities.enabled` :750, hidden with the terrain :783, shadow caster list :812, cull list
  :888, dispose :952. A new layer whose group is a child of `cities.group` needs no new wiring at those places.
- **Other hooks to keep**: `builtAt(d)` (trees keep off, :357), `onNearPlan` (forest rebuild, :360), `grassTester(center, reach)`
  (:362), `setSiteRuin(id, ruin)`, `plan(i)`, `onPlan` (map fill, set in `src/render/showWorld.ts` about :95).
- **Stats read by others**: `stats {plans, chunks, triangles, draws, pending, planMs}`. `sceneIdle` in
  `src/dev/bench/benchStats.ts` waits for `cities.stats.pending === 0`: count the kit's loading and unbuilt cells in it, or the
  headless render shoots too early.
- **Worker**: `src/workers/city.worker.ts`, messages in `cityProtocol.ts`: in `init | plan | field`, out `plan | field | error`.
  One plan in flight. In Node the same `CityCore` runs in process through `poll(budgetMs)`. Extra typed arrays for the grammar's
  output belong in `PackedPlan` and must be added to the transfer list.
- `PackedPlan` (`src/world/settlements/pack.ts`): `BUILDING_FIELDS` 16: x, y, angle, half length, half width, height, roof
  rise, roof, wall, roof color, extras, kind, block, landmark, floors, 0. `CHUNK` 1000 m, `FIELD_TEXELS` 128, `MASK_CELL` 40 m.
  A cottage hamlet sets whole 40 m mask cells as built, so trees and orchards near houses come from the kit layer, not the forest.

### Material today (`buildMaterial`, :1343)

`MeshBasicNodeMaterial({ side: DoubleSide })`. Vertex stage: `lighting.atmosphere.aerialPerspective(rel, 6, true)` into varyings.
Fragment: `materialTone(paint.z, paint.xy)` times color, `lighting.shadeDiffuse(...)`, procedural window grid (3 m floors, 3.2 m
bays, about 35% lit), then `applyAerial(shaded.add(emissive), inscatter, transmittance)`. Emissive (1, 0.72, 0.4).
`windowRange` 1400 m, beyond it specks on a 14 m lattice. The new kit has modeled windows: switch the procedural grid off per
vertex (window flag 0) wherever modeled windows exist, and keep it for box and prism levels.

Vertex attributes (one buffer each, 7 of 8): `position`3, `normal`3, `color`3, `cityGround`1, `cityWall`4, `cityPaint`3,
`citySoft`4, all f32 and non-indexed: 84 bytes a vertex, 252 a triangle. 0.3 M triangles are 76 MB. New meshes should pack.

## 2. `cityMesh.ts` (1003 lines): the geometry writer to reuse

```ts
class GeometryWriter { constructor(frame: SettlementFrame, origin: Vec3d); tri(...); quad(...); box(...); finish(): CityGeometry }
writeBuilding(w, plan: PackedPlan, i: number, lod: Lod, ground: GroundAt, ruin = 0): boolean   // false: ground not loaded
writeModel(w, m: BuiltModel, x, y, angle, scale, ground, sink, dropBottoms = false): void
writeWallSection / writeWallTower / writeWallGate / writeLandmark / writePrisms / patchRange
Lod = { None: 0, Prism: 1, Box: 2, Kit: 3 };  Ruin = { Intact: 0, Damaged: 1, Ruined: 2 };  PLINTH = [0, 24, 20, 20]
```

- Lines: `cityMaterials` :55, `Lod` :88, `PLINTH` :97, `GeometryWriter` :176, `tri` :250, `box` :329, `writeBuilding` :397,
  `writeModel` :570, `writeWallSection` :641, `writeLandmark` :784, `writePrisms` :898, `patchRange` :981.
- Plan frame: x, y level (m), z up. Model frame: +x forward, +y up, +z right (`rx = sin a, ry = -cos a`).
- `PLINTH` sinks walls 20-24 m under the lowest ground so nothing floats. With the kit's visible stone bases and exposed lower
  stories the same trick still guards the seam: run a plain skirt below the base part. It is hidden, so cheap.
- Footing: `src/world/settlements/footing.ts`: `type GroundAt = (x, y) => number | null`, `outlineGround(g, cs)`,
  `corners(x, y, a, hl, hw)`, `footprintGround(g, cs, x, y): [lo, hi] | null`, `FOOT_STEP` 3 m. The obstacle records call the
  same functions (`solids.ts` `townSolids`), so a changed floor rule must change there too or bodies stand off the picture.
- Ground height is written to its own attribute because `terrain.exaggerationUniform` scales it in the shader. Keep it separate.

## 3. Urban ground (`cityGround.ts`, 442 lines)

Streets and plots are painted in the terrain fragment shader from a 128 x 128 u32 field per 1 km chunk (texel 7.8 m, signed
distance in quarter meters, `Ground` class, street kind, district; colors `GROUND_HEX`). Slots: 16 plans, 128 fields.

- The terrain fragment stage already binds 8 storage buffers. **Do not add one.** New ground classes fit the existing bytes.
- 7.8 m texels cannot show a 2 m alley, a step or a cobbled strip inside a dirt street. Options: (a) draw stairs, alleys and
  cobbled lanes as kit strips a few centimeters over the graded ground (the pragmatic one, standard decals or paving parts);
  (b) finer fields for small settlements, same buffer layout with a smaller chunk. Recommended: (a) for steps, alleys and
  squares, keep the field for the wide streets.

## 4. Model kit in code (`src/render/common/models/`, `src/data/models/`)

- `spec.ts` `MODEL_BUDGETS`: person 60-150, craft 150-800, building 12-200, tree 12-420, cover 8-40. Enforced on JSON specs
  only (`tests/models.test.ts`). GLB parts need their own budget table and test.
- `builder.ts` `buildModel(spec, { scheme, noAo }): BuiltModel` with position, normal, color, ao, soft(4), tint(3), paint(3),
  material, emissives, bounds. Measured in Node: 8-30 ms per model of 28-140 triangles, mostly the baked AO. Too slow to run per
  house at run time; bake AO into the kit's colors offline.
- `threeModel.ts`: `modelGeometry(m)` :26, `libraryModel(id, scheme?)` :42, `litModelMaterial(lighting, ramp?)` :72.
- `softForms.ts` `soften(flat, soft)` :36: blends face and smooth normal by the `SOFT_FORMS` switch. Kit parts should ship
  smooth-where-round normals from Blender and may skip this.
- `palettes.ts`: `MODEL_COLORS` (plaster #D8CDB8, thatch #A8905A, timber #6B4F32, timber-dark #4E3A26, stone #9D9486, roof-red
  #8E5A48, ...), `EMISSIVE_COLORS` (window #FFC98A, lamp #FFD27A), `hexToLinear`. Colors in buffers are linear.

### Painted materials

`src/workers/materialKit.ts` `MATERIAL`: plaster 0, stone 1, timber 2, thatch 3, tile 4, rock 5, endgrain 6, gravel 7, earth 8,
sett 9, bore 254, none 255. A 256² texture array, mean tone 1, so it multiplies vertex color. In the shader:
`materialTone(material: F, uv: V2): V3` (`materialPaint.ts:179`), uv in **meters** (u across, v up the slope, `faceUv` in
`materials.ts:40`). It fades with distance by its mipmaps. Call it in uniform control flow, not in an `If`.

- **No turf and no wood-shingle layer.** Turf: `earth` or `none` with green vertex colors plus grass-tuft geometry at the eaves.
  Shingle: `tile` with timber tint is the cheap start. New layers mean changing `MATERIAL_KIT.layers`, the layer arrays in
  `materialTone` and `tests/materialKit.test.ts`.
- Material id must be flat per triangle: give all three corners the same id (non-indexed or split vertices), else it interpolates.

## 5. Light, shadow, lamps, smoke

- `PlanetLighting` (`src/render/world/lighting/planetLighting.ts`): `shadeDiffuse(albedo, normal, relative, at?, ramp = RAMP.ground)`
  :635, `at(relative, normal?, receive?, own?): LightAt` :685, `atVertex` :695 (no shadow map in the vertex stage),
  `applyAerial(radiance, inscatter, transmittance)` :744, `RAMP` :145, `localLight` :460 (one hook, used by the effects: do not
  overwrite it). Buildings use `RAMP.ground`.
- **Rule 4**: every GPU position is `world - eye`, subtracted in float64 on the CPU. `placeCameraRelative(mesh, origin, eye)`.
- **Object shadow** (`objectShadow.ts`): `castShadows(mesh, 'buildings')` :130; reach 120 m, one map (size from the profile's
  budget), off above 400 m altitude and under 1° of sun. It uses `castShadowPositionNode ?? positionNode` (:399): give the kit
  material the lean node (position only). Each caster mesh is a second draw. Cast from LOD0/1 shells and large props only.
- **Night**: `nightFactor(up, sunDirection)` (`infra/roadShading.ts:1364`), `lightsOn(up, sunDirection)` (`infra/lightPoints.ts:72`).
- **Lamp glow**: `lightPointMaterial(lighting, exaggeration, range, brightness)` :81, `lightQuad()` :61, `LIGHT_KINDS`
  lamp/flood/window/beacon, attributes `lBase`, `lUp`, `lOffset`(4), `lColor`(4). `buildLights` strings lamps along streets
  every 40 m at 7 m height: for lantern parts feed the lantern positions instead (2.2-3 m), or lamps float over cottages. These
  are sprites; they do not light walls. Fake warm pools with an additive ground decal or a baked glow term on the wall under it.
- **Smoke**: `effects.fixed(key: string, preset: PresetId, source: EmitterSource): Emitter | null`, `effects.remove(key)`
  (`effectsSystem.ts:212`). Preset `'chimney'` (`presets.ts:486`): 0.6 puffs a second, life 20-28 s, so about 15 puffs of 3-4 m each;
  sized for kilns and visible to 15 km. Ordinary chimneys do not smoke today. For cottages add a smaller preset with a short
  range and cap the number (say 24 nearest hearths). `'burning-building'` serves a fresh fire.
- **Enterable inn**: `entityMaterial(lighting, {..., indoor})` (`entities/entityMaterial.ts:80`) shows how an indoor light replaces
  the outdoor one; `INDOOR` in `infra/tunnelLight.ts` raises exposure underground by enclosure. The renderer has no notion of a
  room: outdoor sky light and haze reach a building's inside. Practical: a vertex "indoor" weight that swaps sky light for a
  baked warm ambient, no exposure change.

## 6. Patterns to copy

- **Best instancing pattern: `src/render/world/fields/boundaryLayer.ts`.** One mesh per kit model for the whole layer.
  `InstancePool` (:239, not exported) holds one `InstancedInterleavedBuffer`; ranges are allocated, written once, uploaded alone
  with `addUpdateRange` (:349) and zeroed when freed. Each instance carries a slot index; `uniformArray` (:438) gives the slot's
  chunk origin minus eye, updated each frame, so instances are never rewritten as the camera moves. About 11 draws for all.
  Extract the pool into `src/render/common/instancePool.ts` and use it from both.
- Freed and hidden instances still run the vertex shader. A pool culls nothing by view; `frustumCulled = false` (:507). So keep
  pools short-ranged (150-250 m), and fold instances beyond their band to a point in the vertex stage.
- `src/render/world/instanceBounds.ts` `instanceSphere(origin, extent, exaggeration, tall, center?)`; `sphereOutsideView(center,
  radius, view)` (`src/render/common/terrain/quadtree.ts:416`); `dropMesh(mesh)`, `forgetMesh(mesh)` (`src/render/common/dropMesh.ts`).
- **Build budget**: `layerLease(shared, own, budgetMs, layer: string)` (`src/render/common/buildScheduler.ts:276`), then
  `lease.next()` before each unit and `close()`. Units must be small: one cell of about 10 houses, not a square kilometer.
- **Crossfade**: `screenDither(offset)` and the smoothstep share as in `forestTierShare` (`forest/impostorMaterial.ts:121-137`). Both
  levels draw in the fade band; discard complementary pixels.

### Impostors: can the forest's serve buildings?

`forest/impostors.ts`: `interface ImpostorSource { position; normal; color }`, `impostorBounds(src)` :97, `bakeImpostor(src, bounds?)`
:118, `buildImpostorAtlas(sources): ImpostorAtlas` :327. 8 x 8 hemi-octahedral frames of 64 px, CPU, deterministic, headless.

- **Baker: yes. Material: no** (`impostorMaterial.ts` is seasons, leaves, snow and canopy light). Write a building material on the
  same frame lookup with `shadeDiffuse`.
- Measured in Node on this container, with today's kit models: 56 ms (townhouse, 50 triangles) to 99 ms (keep, 140) per model.
  A few-hundred-triangle house will cost more. Not on the main thread at run time: bake offline into the kit file or in a worker.
- 64 px over a 12 m house is 0.19 m a pixel: right from about 150 m at 1080p, soft closer. No channel for lit windows; the
  color's alpha is coverage. Put the window mask into the normal's alpha or a third small atlas.
- Generated houses do not repeat, so a per-house impostor makes no sense. Use impostors for **props and archetypes** (carts,
  stalls, wells, street and orchard trees, haystacks). For houses the far tier is the merged shell.

## 7. Limits

- **Vertex buffers: 8** (WebGPU default). `src/render/common/webgpuSupport.ts` raises only maxStorageBufferBindingSize, maxBufferSize,
  maxComputeWorkgroupsPerDimension and maxStorageBuffersPerShaderStage. Vertex attributes: 16 by default. Pack.
- Varyings: 16 inter-stage by default; aerial perspective takes two vec3.
- Storage buffers: 8 per stage by default, and other machines may not offer more.
- three r187 has `BatchedMesh`; on WebGPU it issues one draw call per item in a loop (`WebGPUBackend.js:2147` on). It saves
  state changes, not draws. Not recommended.
- **Budgets** (`docs/visual-style.md` :163-176, :292-300): under 500 draws and 2 M triangles a frame; settlements in the standard
  city views at most **40 draws, 0.3 M triangles, 1.5 ms**. No street-level budget exists. Propose one and write it down:
  about 120 draws and 0.6 M triangles for settlements at street level in a town, shadow pass included (my estimate, unmeasured).
- 60 FPS cannot be proved here: this container has lavapipe only. Report draws and triangles, and leave frame time to
  `npm run bench` on a GPU.

## 8. Loading the kit

What exists:
- Engine `src/` and `tools/`: no GLB loader, no `three/addons` import found.
- Nornir: `apps/nornir/src/app/character/glb.ts` (`Glb.open`, `.read(accessor)`, three-free), `packed.ts` `unpacked()` (gunzip by
  `DecompressionStream`, works in Node), `apps/nornir/src/app/proving/gltfWolf.ts` (`GLTFLoader.parseAsync`). Rule 16 forbids importing them.
- Run here: `GLTFLoader.parseAsync(buffer, '')` works in Node 22 on an untextured GLB. It **lowercases custom attributes**
  (`_PAINT` arrives as `_paint`) and **strips dots from node names** (`wall.LOD0` arrives as `wallLOD0`). Name nodes with `_` or
  `-`, for example `wall-timber_lod0`.

Recommendation: a small engine parser, no three, so the same code serves the main thread, a worker, Node tools and tests.

```ts
// src/render/common/kit/kitGlb.ts
export interface KitPart { id: string; lods: KitMesh[]; bounds: Float32Array }          // 6: min, max
export interface KitMesh { position: Float32Array; normal: Float32Array; color: Float32Array; paint: Float32Array; index: Uint32Array }
export function parseKit(glb: ArrayBuffer): Map<string, KitPart>
// src/render/common/kit/kitFiles.ts   (follow src/render/map/labels/fontFiles.ts: labelFontUrls, fetchLabelFonts)
export function kitUrl(style: string): URL     // assetUrl('assets/kits/…') ?? new URL('../../../../assets/kits/…', import.meta.url)
```

- `new URL('literal', import.meta.url)`: the string must be literal for Vite and for the npm build (Rule 8, D-790). `import.meta.glob`,
  `?url` and `import.meta.env` are banned in the engine.
- Node's `fetch` does not read `file://`: tools and tests use `readFileSync(url)`, as `tools/render.preview.ts:6773` does for
  fonts. So `CityLayer` takes the parsed kit by a setter (`cities.setKit(kit)`), the façade fetches it, the tool reads it.
- Until the kit is there, draw today's box level. Never block the world on it. A failed fetch must leave the boxes and clear `pending`.
- **Part facts the layout needs** (size, sockets, footprint) must not come from the GLB, because `world/settlements/` may import
  nothing of the renderer (lint) and must be synchronous. Have the Blender export write a JSON of sizes into `src/data/kits/`,
  imported by the style pack, and test that it matches the GLB.
- Export: meters, +Y up, +x forward, pivot at ground center (walls: bottom left). `COLOR_0` linear with AO baked in,
  `_PAINT` = (u m, v m, material id, flags: 1 glass, 2 tintable, 4 indoor). Turn Draco and Meshopt off; gzip the file.
- `bpy` is absent (`import bpy` fails, no `blender`). pip does resolve it for this Python 3.13 with
  `--extra-index-url https://download.blender.org/pypi/` (5.3.1 is offered; checked, not installed). Install outside the
  repository. `apps/nornir/tools/characters/README.md` documents the same route. Cycles on CPU for the contact sheet.
- Blender output is not guaranteed bit-identical between versions. Pin the version, commit the GLB, and hash the GLB, not the rerun.

Packaging and tests that will fail otherwise:
- `tests/pack.test.ts:20` `ALLOWED` admits only `assets/fonts/`: add `assets/kits/`. `package.json` `files` already has `assets`.
- `scripts/indexes.mjs` and `tests/generatedIndexes.test.ts` if the kit gets a generated index; `tests/surface/entries.txt` for any new
  public export; `tests/profiles.test.ts:83` and :218 pin `bands { kit: 600, boxes: 2000 }`.
- New worker (not recommended; extend `city.worker.ts`): add to `src/core/assets.ts` and `pack.test.ts`.
- `THIRD_PARTY.md` lists other people's work only. The kit is made by our scripts, so it needs no entry; say so in the kit's README.

## 9. Proposed renderer

```
world/settlements (pure)                         render/world/city
  grammar(plot, style, rng) -> PartList    ->     kitCells.ts   shells merged per cell, LOD0..2
  PartList: Float32Array per building             kitProps.ts   InstancePool per part x LOD
                                                  kitMaterial.ts one material, two vertex layouts
                                                  cityLayer.ts  owns them; box/prism levels stay for 600 m +
```

**Why not instance everything.** Plots differ in width, depth and slope, ridges sag, walls lean, and "no seam gaps" is a stated
check. Instanced wall and roof bays under per-instance shear do not close at corners. Merging lets the grammar deform parts with
one shared function, so neighbors agree on their common edge:

`deform(p) = p + lean * h + sag * (1 - (x / hl)^2) * roofWeight + eaveWobble(x, z)` in the house frame, applied to all shell parts.

Doors, windows and chimneys take the same `deform` at their anchor plus its tilt, and are then rigid instances.

| Band (tune) | House shell | Detail and props |
| --- | --- | --- |
| 0-50 m | LOD0, merged per cell | LOD0 instances |
| 50-200 m | LOD1, merged per cell | LOD1 instances; small props fade at 120 m |
| 200-600 m | LOD2 shell with windows as flagged quads | impostors of trees, carts, stalls, wells |
| 600 m-2 km | box level (`writeBuilding`), given the pack's roof pitch and colors | none |
| 2-12 km | prisms, unchanged | none |

- **Cell** 128 m, 64 m in cities. Key `(settlement, ci, cj)`; origin on the sphere, as `Chunk.origin`. One mesh per cell and level.
- **The box level must hide what cells draw.** Today a 1 km chunk is one level. Either split chunks to cells for all levels under
  2 km (simplest, more draws), or keep chunk boxes with a per-vertex cell index and fold cells that the kit draws. Recommended:
  cells of 256 m for boxes, so no mask is needed; bands choose per cell.
- **Shell vertex, 32 bytes in 6 separate buffers**: position f32 x3 (12), normal Int8 x4 normalized (4; w = glass flag), color
  Uint8 x4 normalized (4; a = tint weight), paint uv `Float16BufferAttribute` x2 (4), ground height f32 (4), id Uint8 x4 normalized
  (4: material, building hash, state, indoor; times 255 in the shader). Indexed. Today's is 84 bytes, not indexed. Store
  color sRGB-encoded and decode in the shader, or dark timbers band.
- **Do not interleave mixed types.** three takes an interleaved attribute's format from its one backing typed array
  (`WebGPUAttributeUtils._getVertexFormat`), so f32 and snorm8 cannot share an interleaved buffer. Small integer attributes that are
  not `normalized` are widened to 32 bits on upload. Hence separate normalized buffers for vertices, all-f32 interleaving for instances.
- **Instance, 16 f32 interleaved in one buffer** (kit mesh 5 buffers + 1 = 6 of 8): position in cell xyz, ground height, basis as quaternion (4), scale xyz, slot, tint rgb
  packed, hash, state, anchor's lit level. Normals by inverse scale (`infra/structureLayer.ts` about :442-650 shows it).
- **One material** with `shadeDiffuse(RAMP.ground)`, aerial varyings and the emissive rule of today. Windows glow by
  `hash < share * level` times `nightFactor`; the settlement's level goes in the slot's uniform so `setLighting` rewrites nothing.
- **State** (fire, siege, boom): soot and moss as the vertex state byte, scorched roof as another part. Keep `setRuin`: store each
  building's vertex range per cell and mark the cell dirty instead of patching in place, unless `tests/cityRender.test.ts` demands 2 ms.
- **Draws at street level in a town** (estimate): cells within 200 m in view about 8-12, to 600 m about 25, boxes and prisms
  about 10, detail pools 25-40 parts x 1-2 levels about 50, impostors 1, lights 1: near 100, plus the shadow pass (shells within
  120 m and large props, about 20). Merge rarely seen props into one "misc" pool with several parts in one geometry if it runs over.
- **Triangles** (estimate): LOD0 house 1500 with details x 10, LOD1 500 x 70, LOD2 120 x 300: about 90 k, plus props. Well
  under 0.6 M. A city core is 3-4 times that.
- **Build cost** (estimate): a cell of 10 houses at LOD1 is about 5000 triangles to deform and pack, 1-3 ms in JS. If it is worse
  in measurement, move it into `city.worker.ts`; heights must then be sent along, since `groundAt` lives on the main thread.
- **Popping**: dither shell levels over 15% of the band. Hold the coarse cell until the fine one is built, as `CityLayer` does.

### Terraces, steps, retaining walls

They reach the renderer twice: the edit stack changes the ground, the kit draws the faces. Read the wall's foot and top from
`groundAt` after the edits are in (`meshOptions().edits`), not from the plan's numbers, and sink the foot by a skirt. The finest
terrain mesh has about 3 m vertex spacing, so a terrace edge in the terrain is a 3 m slope: set the wall face at the slope's foot
and cover the slope with a coping or paving part. That is the only way to avoid gaps without changing the terrain mesh.

## 10. Render tools and measuring

- `tools/render.preview.ts` views today: `city5k`, `city1k`, `town300`, `citynight`, `citycore`, `hilltown`, `hamlet`, `wallcity-*`,
  `walltown-*`; targets from the graph. Add views `settle-<n>-street|roof|vista` with a JSON of poses, as other packages do.
- `drawStats` (:2817) prints draws and triangles per group, but counts instances only for `isInstancedBufferAttribute`. **An
  interleaved instance buffer counts as one instance**, so kit triangles would be underreported. Use `renderer.info.render.drawCalls`
  and `.triangles` (`tools/layers.preview.ts:90-99`) or fix `drawStats`; keep `cities.stats` truthful either way.
- Kit contact sheet in the engine's light: extend `tools/models.preview.ts`; it is the honest look check, Cycles is not.

## 11. Conflicts with the plan, for the decision log

1. **D-014 (holds)**, `docs/visual-style.md` :199 and CLAUDE.md ("nothing is modeled by hand", "the engine loads no external assets
   beyond its three label fonts"): a GLB kit in the engine contradicts all three. The user asked for it; log the decision and
   edit those lines in the same commit. Mitigation: parts come from committed scripts, so they stay generated in code.
2. **Where the kit lives.** D-698 reads "assets in the game, code in the engine". The layout generator is the engine's by request;
   kit and style pack could sit in Nornir and be injected through `setKit`. Rule 16's test (would another game on this world need
   it?) says engine for settlements. Recommended: engine, with the setter open so a game may replace the kit.
3. **Building class 12-200 triangles** and **40 draws / 0.3 M triangles**: raise by a new class and a street-level budget.
4. **`GENERATOR_VERSION`** (`src/world/worldStore.ts:101`, 41): terraces and pads that change the ground change output and need a
   bump; drawing alone does not.
5. **Style "medieval-north"** beside today's cultural styles (`src/world/settlements/styles.ts`): the user's brief replaces the look
   everywhere, or only in northern regions? The code keys styles to cultural regions (Rule 14). Needs a decision.
6. **Rooftop views and shadows**: object shadows end at 120 m, so rooftop pictures of a town have unshadowed mid-ground. Bake
   AO into LOD2; do not widen the map.

## 12. Order of work suggested for the renderer

1. `parseKit`, `kitFiles`, pack test, a gray three-part test GLB written by a unit test (no Blender needed).
2. `kitMaterial` and one house on the proving ground of `models.preview.ts`.
3. Shell cells at one LOD in `CityLayer`, boxes beyond; `stats.pending`; street view render.
4. Extract `InstancePool`; doors, windows, props.
5. LODs with dither, shadow caster node, night windows, lanterns, hearth smoke.
6. Impostors for props last; drop them if draws and triangles are fine without.

Not verified: frame times, the proposed vertex layout drawn on Dawn (its formats were read in three's source), bpy's install.
