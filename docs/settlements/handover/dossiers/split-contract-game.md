# Dossier: engine-game split, contract, exports, game data, collision (main @ a3648f4, 2026-12-25)

Paths are under `packages/wanderglobe/` unless they start with `apps/`, `docs/`, or name a root file.
Marks: [read] read in the code; [ran] tested in a scratch run; [advice] my recommendation.

## 1. The boundary as enforced

- The exports map (`package.json` `exports`) is the public API (D-679). No `internal/*`. Entries: `.`, `contract`, `core`,
  `world` (src/world/api.ts), `edits`, `body`, `query`, `profiles`, `render`, `weather`, `dev`, `dev/viewer`, `dev/sandbox`,
  `dev/style.css`, `reference`, `testing/*`. **Nothing of `src/world/settlements/` is on any entry today.**
- Lint (`eslint.config.js`), run by CI on every branch (`.github/workflows/deploy.yml`: typecheck, lint, test, build):
  - l.52 `ENGINE_ENTRIES_ONLY`: regex listing every entry Nornir may name. A new entry must be added here.
  - l.76 `WORLD_THROUGH_CONTRACT` (apps/nornir/src/history): only `contract|edits|core`.
  - l.87 `GAME_THROUGH_CONTRACT` (apps/nornir/src/game): only `contract|edits|core|body|query`. `/world` and `/render` are app-only.
  - `import type` is refused exactly like a value import [ran].
  - `src/world/settlements/**`: no three/webgpu, three/tsl, lil-gui, render, app pages, workers, weather, profiles, game.
    `three/addons/...` is not caught by lint, but keep it out (worker rule below).
  - `core`, `world`, `workers`: no `Math.random`, `sin/cos/hypot/pow/atan2/exp/log...`, no `**` except 2 to a literal, no aliasing
    `Math`. Use `src/core/exact.ts`. `src/data/**` and `src/render/**` are not under this rule.
- **File-name trap [ran].** The patterns are `**/history`, `**/game`, `**/app`, `**/dev`, `**/engine`, `**/viewer`, `**/reference`,
  `**/audio`, `**/render`, ... In `src/world/settlements/`, `import './history'` and `import './game'` are REFUSED.
  `./historyFacts`, `./gameData`, `../../data/settlements/...`, `../edits/pad` pass. Never name a file or folder with those words.
- Workers must import no bare specifier (README, "The fonts and the workers"); `city.worker.ts` -> `cityCore.ts` -> the generator.
- Rule 14: the generator is the world's, knows nothing of the game's rules, "its interface stays the same" (D-046, D-013). Shop
  types, doors and spawn points as plain facts are fine; vendor inventories, levels, factions are Nornir's.

## 2. The frozen contract (needs Niklas's approval to move)

`tests/contract.test.ts` pins for seeds 1983, 4, 7:
- `PINNED_VERSION = 41` must equal `GENERATOR_VERSION` (`src/world/worldStore.ts:101`). **A bump fails this test** until the
  approval commit changes it.
- `GRAPH_FIELDS`: the graph may gain or lose no field; `graphFingerprint` (tests/helpers/syntheticWorld.ts:56) walks everything
  inside, so a founding date, culture or wealth added to `graph.settlements` moves the digest. **Do not put history in the graph.**
- Digests of coarse fields, graph, and 10,000 heights through `terrainEditsFor({ radius })` with no other option. Settlement edits
  passed as an option to `terrainEditsFor` leave it alone; changing default behavior does not.
- `Object.keys(contract)` = 11 names. Types there are frozen by D-601/D-680 as well. Do not add to `/contract`.
- P-047 section 4: "When the historian's writer arrives, its record types join the contract." So the settlement-history interface
  is a future contract member: propose it as an open decision, keep it off `/contract` now.

Plans are not cached (made on demand in the worker), so changing plans alone does not need a version bump. Edits are not stored
either, but alignments and seams are; if pads change ground that alignments or seams were traced on, cached worlds go stale and a
bump is due by the working rules. Avoid it: apply settlement edits after alignment, keep clear of corridors and mouths.
`worldKey` (worldStore.ts:142) hashes only params, resolutions and version; `WorldKits` (D-815, WP-2.144) is not built, so a style
pack or a "new settlements" switch is not in the key.

## 3. What exists for settlements

- `planSettlement(input: SettlementInput, seed: WorldSeed, opts: PlanOptions): SettlementPlan` (plan.ts:375), pure.
- `settlementWorld(graph, radius, ground: WorldGround, biomeOf, rivers?, roads?): SettlementWorld` and
  `settlementInput(w, i, anchors?): SettlementInput` (fromGraph.ts:56, 194). Input has key `s-<i>`, name, center, population, tier,
  style, flavor, outline, arterials, ways, rivers, brooks, coasts, port, anchors, `ground: { height(x,y), water(x,y) }`.
- Types in `src/world/settlements/types.ts`: Tier, Style, StreetKind (incl. Path, Stairs), District, Ground, Roof, BuildingKind, Extra,
  LandmarkKind, PlaceKind, Street, Block, Parcel (`frontage`), Building (center, angle, halfLength, halfWidth, height, floors...),
  Landmark, CandidatePlace, SiteAnchor, Pad, TownWall/WallGate, PlanMetrics, SettlementPlan. **No doors, eras, shops, spawns.**
- `packPlan(plan): PackedPlan` (pack.ts): typed arrays, `BUILDING_FIELDS = 16`, `CHUNK = 1000`. `packedBuffers(p)` must list every
  new typed array for transfer; `CityCore.cloneArrays` copies top-level typed arrays only (nested ones are structured-cloned).
- `exportSettlement(plan, radius): SettlementExport` (exports.ts): districts, landmarks, places, gates as unit directions, "for a
  game layer". Used only by `tests/cityRender.test.ts:159`; on no entry. This is the function to extend for game data.
- `buildingColliders(plan)`, `ColliderIndex` (colliders.ts): one oriented box per building, to the eaves.
- `SettlementFrame(center, radius)`: `toPlane(x,y,z)`, `toSphere(x,y,out?)`, `.east`, `.north` (gnomonic frame).
- Worker protocol `src/workers/cityProtocol.ts`: `init | plan | field`; ground in the worker is the **global grid**
  (`globalMapSampler`), not the edited, drawn ground. Heights in a plan may differ from the drawn ground by meters.
- `CityLayer` (render/world/city/cityLayer.ts): `plan(i): PackedPlan | null`, `townsNear(d, reach): TownPlace[]`, `onPlan`,
  `prefetch(indices)`, `setLighting(i, level)`, `setRuin(i, b, state)`, `setSiteRuin(id, ruin)`. Reached as `view.cities`, public
  "through 0.x" only (D-818).
- Tests that hold today's plans: `tests/settlements.test.ts` (parcels front a street, nothing in water, 3 to 10 hamlet buildings
  within about 100 m, walls, gates, five floors at most...), `cityRender.test.ts` (12 to 200 triangles a building, ruin swap under
  2 ms), `obstacles.test.ts:370-540` (bodies against buildings, gates pass, 100 ground reads a frame), `settlementKinds.test.ts`.

## 4. How the game finds things today

- **No door, spawn, shop, inn or interior exists** in `apps/nornir/src` or on any entry. "Door" is only an animation act
  (`app/proving/actions.ts:14`, `game/animation` Act `'door'`), "spawn" only foes on the proving ground.
- `game/challenge/` (the slice, P-048): reads `WorldGraph.settlements` only; `ChallengeVillage` = `{ settlement, name, kind, spot,
  height }`, `spot` the settlement's center (`pick.ts:280-298`).
- `app/walkGround.ts` puts the body near that center: `clearPlace` probes rings 5 to 26 m for room, because "a village's middle may
  be its well". A real spawn point from the plan replaces this. It waits for `obstacles.ready(d)` (at most 12 s) and watches 3 m
  round the body for late obstacles. `apps/nornir/src/app/main.ts:559`: `walker.body.obstacles = globe.obstacles`.
- The game asks the ground by `WorldQuery` with `obstacles: view.obstacles`. The director does not exist; names are by
  `Toponymy` (`settlements/landmarks.ts`), to be replaced by P-053's naming languages in the history layer.
- `apps/nornir/src/history/index.ts` is `export {}`. **The historian is not there: a stub is needed.** Precedent for its input:
  `BuiltDam` ("the historian's order to the water plan", `world/water/dams.ts`), exported as a type on `/edits` (edits/index.ts end),
  passed as `OpenWorldOptions.dams` (openWorld.ts:233), its walls entering as `operators: damWalls(...)` (openWorld.ts:672).
  This is the pattern to copy, for history input and for pads/retaining walls (`EditOperator[]` concatenated there).

## 5. Where our parts should live [advice]

| Part | Place | Export |
| --- | --- | --- |
| Layout generator (growth, streets, plots, slopes, walls) | `src/world/settlements/` (subfolder `growth/`; not `history/`) | `/settlements` |
| Style pack interface, validator, registry | `src/world/settlements/stylePack.ts` | `/settlements` |
| Pack data `medieval-north`, `modern` (gray box) | `src/data/settlements/*.json`, static imports via a generated index | by id, `/settlements` |
| Building grammar (record -> placed parts, headless) | `src/world/settlements/grammar/` so colliders, doors and the renderer share one source | internal + types |
| Settlement history interface and seeded stub | `src/world/settlements/historyFacts.ts` | `/settlements` |
| Game data export | `src/world/settlements/gameData.ts` (extends exports.ts) | `/settlements` |
| Inn interior record (rooms, floors, walls, stairs, door gaps) | `src/world/settlements/interior.ts` | types on `/settlements` |
| Solids of houses and inn | `src/world/obstacles/solids.ts` `townSolids` | none new |
| Kit loader, instancing, impostors | `src/render/world/city/` | none, or one option on `/render` |
| Kit GLB and manifest | `assets/settlements/` | shipped in the package |
| Blender scripts | `tools/settlementKit/*.py` (tools/ never ships; previews to `tools/out/`, gitignored) | none |
| What a shop sells, who sleeps at the inn | `apps/nornir/src/game/...`, later | none |

**A new entry `@nickelm/wanderglobe/settlements`** -> `src/world/settlements/index.ts`, headless. Alternatives: `/world` pulls
workers and the GPU pipeline and `game` may not import it; `/query` is importable by `game` but is about the ground and bodies.
The `/query` route needs no lint change and is the fallback if a new entry is refused.

Who may import it: `app` and `game` yes. `history` must at least type its output: either add `settlements` to
`WORLD_THROUGH_CONTRACT`, or re-export the history types on `/edits` as `BuiltDam` is (no lint change). I recommend the `/edits`
re-export for now, plus an open decision to move the types to `/contract` with phase 3.

Suggested shapes (plain data, unit directions as `[number, number, number]`, heights in m above the sea, SI):

```ts
export interface SettlementHistoryFacts {      // one settlement; what the historian gives, the stub derives from rng(seed,'settlement-history').fork(key)
  founded: number; now: number;                // years of the world's calendar
  reason: 'ford' | 'harbor' | 'crossroads' | 'mill' | 'mine' | 'shrine' | 'hold' | 'spring';
  culture: string; buildingStone: number /* RockKind */; wealth: number /* 0..1 */;
  trades: readonly string[];
  events: readonly { year: number; kind: 'fire' | 'siege' | 'boom' | 'plague' | 'flood'; severity: number }[];
}
export type SettlementHistorySource = (settlement: number) => SettlementHistoryFacts | null; // null: use the stub
export interface SettlementDoor { id: string; building: number; direction: Triple; height: number; outward: Triple; width: number; enters?: string }
export interface SettlementGameData {
  key: string; name: string; tier: string; pack: string;
  streets: { id: string; name: string; kind: string; line: number[]; width: number }[];
  buildings: { id: string; type: string; name?: string; district: string; trade?: string; doors: string[] }[];
  doors: SettlementDoor[]; shops: { building: string; trade: string; name: string; counter?: Triple }[];
  spawns: { id: string; kind: 'arrival' | 'inn' | 'market' | 'gate' | 'person'; direction: Triple; height: number; heading: number }[];
  walkable: { nodes: number[]; edges: number[]; areas: { kind: string; outline: number[] }[] }; // graph over streets, steps, alleys, squares
  districts; landmarks; places; gates;          // today's SettlementExport, unchanged
}
export function settlementGameData(plan: PackedPlan, radius: number, ground?: GroundAt): SettlementGameData;
```

A source function cannot be posted to the worker: resolve facts on the main thread in `settlementInput` and send the record inside
`PlanRequestInput`. Send a pack by id (worker imports the data) or as plain JSON, never functions. "Building grammar as data" thus
means rule tables read by one interpreter; the `modern` stub proves there is no `if (pack === 'medieval-north')` in it.
Heights: the plan does not know the drawn ground. Either level each building's floor by a pad whose height the plan decides (then the
door height is a plan fact), or fill heights through `GroundAt` later. Pads are far better for doors, spawns and the inn's floor.
Ids must be stable: derive from the settlement key and plot, not from array index after filtering.

The game reaches it by `view.cities.plan(i)` (near the camera) or headless through `planSettlement` for the director. Seed 1983 has
14,811 settlements (P-053, naming.md), so nothing may plan all of them at world open.

## 6. Checklist for the new entry

1. `package.json` `exports["./settlements"]` with `wanderglobe:source`, `types`, `default` (same three-key form; `listing.ts` throws
   without `wanderglobe:source`). `scripts/build.mjs` reads the map itself.
2. `eslint.config.js`: `ENGINE_ENTRIES_ONLY` and `GAME_THROUGH_CONTRACT` regexes and their messages.
3. `tests/layering.test.ts` `IMPORTS`: add app, game (allowed), history (as decided), deep path `/settlements/plan` (refused).
   l.89 (`internal/world/settlements/plan` refused) stays.
4. `tests/surface/entries.txt`: regenerate with `npx vitest run packages/wanderglobe/tests/contract.test.ts -u` and read the diff.
   `-u` in this file touches only that snapshot; the digests are literals. The same applies to any name added to `/edits`, `/query`,
   `/dev`, `/render`. Vitest does not write snapshots in CI, so a missed update fails there.
5. `tests/pack.test.ts`: add `settlements` to the "plain Node" import list (it must import without a GPU).
6. `README.md` (API table, "What Wanderglobe takes from a game", tree), `CLAUDE.md` Rule 6 and 16 lists and Repository Structure,
   `docs/world-design.md` l.99 and 139 on, `docs/visual-style.md` (Buildings l.184, budgets l.169, l.300) in the same commit.

## 7. Assets: what the rule says and what must change

- `CLAUDE.md` Stack: "The engine loads no external assets beyond its three open-license label fonts." Rule 11: engine models are
  built in code from JSON specs. D-014 (holds for the engine): "no hand-modeled or photographic assets", "reviewable as text".
  D-698 title: "Assets in the game, code in the engine". `visual-style.md` l.199 says the same.
- **Our kit conflicts with all of these as written.** The user's request asks for Blender scripts and committed GLBs, so build it, but
  say so: log a decision dated 2026-12-25 that amends D-014 and D-698 for this kit. Arguments that hold: the parts are generated by
  committed Python scripts (still text, still reproducible), are our own work (no license), and carry no photographic texture. Update
  the Stack line, Rule 11, D-014's amendment line, visual-style l.199, README "The fonts and the workers", root `THIRD_PARTY.md` only
  if anything third-party enters (nothing should). Add `assets/settlements/PROVENANCE.md` with script, Blender version, digest.
- Alternative with less conflict: ship the GLBs from `apps/nornir/assets/`. Rejected: Rule 16's test (another game on this world wants
  the towns), engine tools would render without the kit, the engine may not know the path.
- Loading pattern (`src/render/map/labels/fontFiles.ts`, `src/core/assets.ts`):
  `assetUrl('assets/settlements/medieval-north.glb') ?? new URL('../../../../assets/settlements/medieval-north.glb', import.meta.url)`.
  The literal must be written out (bundlers read it statically); from `src/render/world/city/` four `../` reach the package root and
  `dist/` mirrors that. So use **one GLB per pack** (all parts and LODs as named nodes) and one literal per pack, not 60 URLs.
  No `import.meta.glob`, no `?url`, no `import.meta.env`, no root-absolute URLs (Rule 8).
- `setAssetBase(url)` then serves it from `<base>/assets/settlements/...` with no more work.
- In Node (Vitest, previews) the URL is `file:`; `fetch` does not read it, use `readFile` there, as the font tools do
  (`readFileSync(labelFontUrls().sans)`). Put a "bytes provider" in the loader so render previews can pass bytes.
- `tests/pack.test.ts` `ALLOWED` admits only `assets/fonts/`: extend the regex and the `arrayContaining` list. `package.json` `files`
  already ships all of `assets`, so size matters: keep the pack to a few MB (Nornir's whole asset folder is 7.9 MB).
- `.gitattributes` marks `*.glb` binary (not `.glbz` or `.webp`; add them if used).
- three's `GLTFLoader` (`three/addons/loaders/GLTFLoader.js`) is a peer already present; the engine has no glTF code today. Nornir's
  own reader (`apps/nornir/src/app/character/glb.ts`, meshopt) cannot be imported by the engine. A plain, uncompressed GLB with
  position/normal/color needs about 80 lines of reader and no decoder; the site is gzipped by Pages.
- Fall back to today's meshes until the kit is there and if it fails; the layer must not block the world on a fetch.
- Colliders and doors must not need the GLB: the generator runs headless. Have the Blender step also write a small JSON manifest
  (part id, size, origin, sockets, door opening, LOD triangle counts) into `src/data/settlements/`, checked against the GLB by a test.
  `src/world/obstacles/shapes.ts` already imports model specs from `src/data/` this way. If files join `src/data/models/`, run
  `node packages/wanderglobe/scripts/indexes.mjs` (`tests/generatedIndexes.test.ts`); for `src/data/settlements/` extend that script.
- Blender is not installed here (`which blender` empty, no `bpy`): installing it is stage 1's first risk.
- `withinBudget` and `MODEL_BUDGETS.building` (12 to 200 triangles, `render/common/models/spec.ts:75`) and visual-style l.300 (a city
  view at most 40 draw calls and 0.3 M triangles) will not hold for the kit near the camera: restate budgets in the same commit.

## 8. Collision for buildings and the enterable inn

How it works [read]: `KinematicBody.step` -> `obstacles.slide` (disc of `radius` swept against upright solids), then ground column merged
with `obstacles.support` (highest top within a step of the feet = floor; lowest base over the feet = ceiling). Solids
(`world/obstacles/solid.ts`): upright disc or box, `base`, `top`, `grade` along its length, class:
- `block`: stops from the side until the feet are over its top; its base is a ceiling, and it does not stop a body wholly under it.
- `step`: stepped onto when its top is within `step` (0.35 m) of the feet, else blocks.
- `floor`: only carries (also graded); never stops, is never a ceiling. Good for invisible ramps.
Nornir's body (`apps/nornir/src/game/character/movement.ts`): height 1.8, radius 0.35, step 0.35, stepDown 0.3, climb 40 degrees, stand 46,
run 9 m/s. The reference body differs: verify with Nornir's numbers.

**So an interior needs no new collision system [ran].** I built an inn 12 x 8 m from boxes in an `ObstacleField` and drove a
`KinematicBody` with Nornir's tuning through it at 2.5 and 9 m/s: over a doorstep, through the door, up a 2.9 m stair to an upper
floor, about, and back out. Everything worked, both with 14 `step` boxes and with one graded `floor` box as the stair.
Recipe: ground slab `step`; walls `block` split round door gaps; lintel `block` with base = top of the opening; upper floor `step`
boxes (0.3 m thick) split round a stair hole; roof `block`. Findings:
- Gaps of 0.75, 0.9 and 1.2 m all pass when aimed dead straight; make doors at least 1.2 m clear for play.
- **If the terrain stands above the floor, nobody gets in** (blocked `'ceiling'` at the door with ground 0.3 m over the slab). The inn
  needs a pad that holds the drawn ground at or under its floor over the whole footprint.
- **Placing a body indoors needs an explicit height.** `body.place(dir)` with the default feet = Infinity takes the bare ground under
  the slab. Pass `feet` = floor + 0.1 (`WalkGround.put(..., feet)`); hence spawn points must carry `height`.
- Solid tops are flat: no walkable pitched roofs; a body landing on a building box stands at eave height, as today.

Where to put it: `townSolids` (`world/obstacles/solids.ts:501`) puts one box per building today. For an enterable building emit its
interior solids instead of that box; add stairs, retaining walls, porches, fences, stalls and wells too. Rules to respect:
- A solid goes to the block its middle lies in; `mine(d)`/`near(...)` skip others. Read the ground through `ground(x, y)` only;
  null means return false. `townSource` allows `TOWN_READS = 100` new points a frame (`sources.ts:226`), so compute one
  `footprintGround` per building and derive all its parts from that, or better from the pad's height.
- `townSource.version` is the plan object (one town) or joined keys (several): a door that opens and shuts, or a ruined house, does
  not refresh the records. Leave the inn's door open, or extend `version`.
- Records exist only within 64 m of a followed body. Drawn and collided parts must come from the same grammar output; lean, sag and
  jetties are visual, keep the solid at the ground-floor wall line.
- The walk field counts a quarter of a town's ground as taken and sees no houses (README). "Every door reachable" must be proven by us:
  a graph check on the plan, plus `KinematicBody` runs over `townSolids` (copy `cross` in `tests/obstacles.test.ts:396`), or `nearWay`
  for the last tens of meters.

What an interior does NOT get for free [read]:
- **Camera.** `ChaseCamera` pulls in only against ground layers (`chaseLayers()`, worldScene.ts:562), not obstacles, so it passes through
  the inn's walls and roof. Either merge `obstacles.support`/`raycast` near a building into the pull-in, or hide roof and near walls
  while the player is inside. The observer camera clamps to the ground layers alone.
- **Light, rain, fog.** Interior light, exposure and dry air are tunnel features: `TunnelLayer.enclosure`, `boxes(eye, out)` ->
  `pipeline.interiors.set(...)` (worldScene.ts:723), `IndoorLight`. The inn needs its box appended there and its own warm lit material.
- `LayeredGround` interiors (`BoreInterior`, `CuttingInterior`) are for tunnels; do not extend them for a house above ground.
- D-112's "entered without a load" fits: build the inn's inside in place, drawn only near its door.
The interior is the engine's (geometry, solids, door ids, spawn); who stands in it is Nornir's. P-028 deferred interiors to phase 6; the
request asks for one inn, which overrides.

## 9. Review places and the places list

- `src/dev/reviewPlaces.json`: entries `{ seed: "1983", package: "WP-2.nnn", date: "2026-12-25", name, look, and exactly one of eye | cam |
  place, view? }`; `reviewEntryProblem` (tests/reviewPlaces.test.ts:31) requires `package` to match `^WP-\d+\.\d+[a-z]?$`. The ten
  settlements belong there (house rule: always at handover). The render preview writes them with `REVIEW=<package>`.
- `src/dev/places.ts` lists `city` and `town` only. For `village`, `hamlet` or `inn` kinds add to `PLACE_KINDS`, `PLACE_LABELS` and a
  `PlaceSource`; `tests/places.test.ts:66-68` needs `PLACE_SOURCES` in `PLACE_KINDS` order; Nornir's `placesPanel.ts` follows by itself.
  `worldPlaces.ts` sees the opened world, not plans, so an inn place needs its plan first. Cap villages: there are thousands.

## 10. Conflicts with the plan, and what I would do

1. **Id reservation pushes to `main`** (CLAUDE.md, D-133), but the user said never push to main. The user wins: take ids above all in use
   and mark them unreserved in the handover. Highest seen: P-058, WP-2.175, D-1152 (D-1125, D-1131 to 1134, D-1147 to 1152 are held).
   Leave a gap, for example WP-2.180 and D-1160 on; renumber at merge if they collide.
2. `docs/proposals/` holds only the index; proposals live per side. The user named `docs/proposals/settlements.md`, so put it there and say
   why in its head, as `engine-game-split.md` does (P-047). It still needs a P id and a row in `docs/proposals/README.md`.
   `docs/settlements/report.md` has a precedent in `docs/water/`. Nothing under `docs/` may be imported by the app (vite plugin).
3. Kit GLBs against D-014, D-698, Rule 11: section 7. Record as a decision by request, not silently.
4. History facts belong in the graph by Rule 9, but the graph is frozen: section 2. Keep a separate source; log an open decision.
5. The medieval pack against Rule 14 and the five interim `Style`s (D-171): `medieval-north` maps to `Style.Nordic` regions first; what the
   other styles get (all medieval-north, or today's generator) is a visible choice to log.
6. The `modern` stub against D-043 ("no modern-era content"): keep it a gray-box test fixture that no world selects; D-043's 2026-12-23
   amendment removed the scrub test, so names do not trip anything.
7. Turning the new generator on changes `urban` map fills (`showWorld.ts:111` `onPlan`), the grass mask, tree clearing (`builtAt`), the
   terraces and field boundaries round settlements, and `tests/settlements.test.ts`. Keep `PackedPlan`'s existing fields filled so these
   consumers keep working, and add beside them.
8. Rule 10/12: every ground change is an operator of the edit stack; no operator raises ground in a protected channel, pads included, and
   "a road crosses a river on a bridge". Harbor quays and river-ford steps must respect that.
9. CI has no GPU and skips GPU tests: every verification (doors, overlap, grade, determinism) should be plain Node tests. Also add the new
   determinism test file to the `determinism` job in `deploy.yml`, which lists `settlements.test.ts` by name.
