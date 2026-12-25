# Dossier: history, naming, decision-log conventions, constraints

Repo state read: worktree at `a3648f4` (= `origin/main`, 2026-12-25 15:16 UTC), plus every branch on GitHub, fetched into a scratch
bare repo (`/tmp/claude-0/s/277912194949/scratchpad/idscan-hist`; read a file with `git -C <that> show <branch>:<path>`).
"QN:" below = branch `claude/quirky-noether-jmjqxs` (NOT on main). Extracted copy of its history/naming/engine-world sources:
`/tmp/claude-0/s/277912194949/scratchpad/quirky-src/`. Nothing in the repo was changed.

## 0. The headline
- **On `main` the historian does not exist**: `apps/nornir/src/history/index.ts` is `export {}` with a layering comment.
- **A working first historian + naming system exists on `claude/quirky-noether-jmjqxs`** (last commit today 15:11 UTC, live session). It has
  a typed `HistoryRecord`, a `SettlementPlan`, a `WorldGiven` input into the engine, Nornir's naming service, reports in `docs/history/`.
  Niklas approved its engine contract change by name (D-1141, 2026-12-25). It merges after WP-2.124a and WP-2.174, off by default (`?history=1`).
- So: the user's fallback ("use a stub with the same interface if the historian is not ready") applies, and there IS a record to match. Make the stub produce
  an engine-side plain record, and make it a lossless projection of QN's `Settlement` + `Culture` + `HistoryEvent`. Do not import from or merge that branch.

## 1. What the historian records about a settlement (QN: `apps/nornir/src/history/record/types.ts`)
```ts
type SettlementState = 'thriving' | 'declining' | 'ruined';
type SettlementSize = 'hamlet' | 'village' | 'town' | 'city';          // sizeOf(): 100 / 1_000 / 10_000 (record/timeline.ts), = D-067
interface Settlement {
  id: number;
  names: { year: number; name: NameId }[];        // last is today's
  place: number; kind: PlaceKind;                  // 'hilltop'|'river bank'|'cove'|'open ground'|'harbor'|'ford' (snapshot/format.ts PLACE_KINDS)
  region: number; dir: [number, number, number];
  founded: number;                                  // year
  culture: number;                                  // the BUILDERS; who lives there now is regions.culture (may differ)
  states: { year: number; state: SettlementState; event: number }[];
  people: { year: number; people: number }[];       // step samples; this is the era-by-era growth curve
  peak: number; events: number[];
}
interface Culture { id; name: NameId; people: 'människor'|'dvärgar'|'alver'|'vättar'|'trolls'; language; parent; born; died; homeland; ring;
  traits: {zeal,insularity,martial,trade,piety,openness}; // each -1..1
  values: string[]; stone: string /* ROCKS name */; stoneBecause: string; motifs: string[]; burial: string; building: string /* phrase */;
  school: {shard,because}|null; crafts: { craft: 'watermills'|'masonry arches'|'deep mining'|'ocean ships'|'black powder'; year; event }[]; ... }
interface HistoryEvent { id; year; kind: EventKind; region; settlement?; who: Participant[]; because: Cause[]; effects: Effect[]; led: number[];
  weight: number /*0..1*/; war?; name?: NameId; text: string /* "{realm/3} took {settlement/12}" */ }
type Cause = { event: number; how: string } | { fact: string };
```
Event kinds that touch a settlement: `settlement-founded|grows|declines|abandoned|sacked|refounded`, `siege`, `conquest`, `realm-founded`, `realm-secedes`,
`capital-moved`, `monument`, `road-built`, `craft`, `school-founded`, `cult`, `plague`, `famine`, `drought`, `cold-years`, `eruption`, `trade`, `faction-formed`.

What it does **not** hold, though the brief asks for it:
| We need | In the record? | How to fill |
|---|---|---|
| founding date | `founded` | direct |
| founding reason | first event's `because` + `kind` (PlaceKind) | direct; map the kind (below) |
| culture | `culture` (builders), region's culture (today) | direct; old core in the builders' style, later quarters in today's |
| building stone | per **culture homeland** only (`Culture.stone`), not per settlement | P-040 l.223: the settlement takes the stone of its own ground (best within 15 km); culture sets the form. Read rock from the engine, history as override |
| wealth | none | derive: people now/peak, state, seat (`capitalOf`), port, crafts, `traits.trade` |
| trades | none per settlement; region `goods` are internal to `sim/land.ts` (salt, ore, marble, timber, furs, fish, amber, horses, grain, spice, wool, dates) | derive from site (rock, ore, coast, river, forest) and crafts; reuse those words |
| fire | **no event kind.** Only `effects`/facts such as "it had burned down one dry night" for places already abandoned | our kind `'fire'` comes from the stub, or from `settlement-sacked`; ask the historian for `settlement-burned` later |
| boom | `settlement-grows`, or a steep stretch of `people` | direct |

Measured by running QN's simulation on its seed-1983 snapshot (14 s, year 3000; script in scratchpad `hist-tools/probe.ts`). Use it to calibrate the stub:
| today | count | founded p10 / median / p90 | events in `Settlement.events` | events pointing at them |
|---|---|---|---|---|
| city | 4 (10,011 to 12,617 people) | 515 / 605 / 635 | 4 (median) | 5 sieges, 2 sacks, 9 monuments, 12 realms founded |
| town | 71 | 155 / 825 / 1400 | 3 | 22 sieges, 5 sacks, 58 monuments, 68 declines, 65 growths |
| village | 2,937 | 410 / 975 / 1875 | 1 | 78 sieges, 14 sacks, 779 abandoned and 782 refounded |
| hamlet | 91 (engine adds the rest) | 525 / 1535 / 2555 | 1 | none |
- Settlements are **about 450 to 2,850 years old** (p10 to p90 over all sizes), and the ten largest have 9 to 32 population samples (46 at most anywhere). Eras must come from the people curve, not from "founded 200 years ago".
- `siege`, `monument`, `road-built` and `capital-moved` carry `settlement` but are **not** in `Settlement.events`; an adapter must filter `record.events` by `e.settlement === id`.
- 394 of 2,937 villages and 12 of 71 towns are lived in by a culture other than their builders.

## 2. The channel into the engine that already exists on QN
`packages/wanderglobe/src/world/graph/given.ts` (exported from `/contract` as `GivenCulture, GivenSettlements, StyleName, WorldGiven`):
```ts
interface WorldGiven { settlements?: { points: Float64Array; population: Float32Array; names?; culture?: Int16Array };
  cultures?: { style?: StyleName; names?: string[]; country?: string[] }[]; links?: Float64Array[]; featureNames?: (string|undefined)[] }
type StyleName = (typeof STYLE_NAMES)[number];           // 'western'|'mediterranean'|'nordic'|'arid'|'tropical'
```
- Passed as `openWorld({ history: { key, settle } })`, between `coarseLand` and `coarseGraph`. `SettlementList` gains optional `given?: Int32Array` (index into the
  given settlements, -1 for the engine's own), `culture?`, `style?`. `fromGraph.ts` then calls `settlementStyles(graph, biomeOf)` (new in `styles.ts`) instead of
  `styleRegions` + `styleFor`.
- `GivenSettlements` carries **population, name, culture; no age, no events**. That is our gap to fill.
- Game side: `settlementPlan(record, snapshot)` (`history/plan.ts`) → `PlannedSettlement { id, name, dir, people, kind, port, river, coast, age, culture, builders, capitalOf }`,
  largest first; `worldGiven()` (`history/given.ts`) keeps that order, so `SettlementList.given[i]` indexes `plan.settlements`, whose `.id` finds the record.
- `styleOf(building)` in `given.ts` maps a culture's building phrase to a style: `/timber|turf|hill|rock|trees|unhewn/` → **`nordic`**; `gabled` → `western`; `tower houses|terraces` → `mediterranean`;
  `flat-roofed` → `arid`; `stilts` → `tropical`. So "medieval-north" is the pack behind `Style.Nordic` (and probably `Western`, the fallback).
- **Name clash:** QN's `SettlementPlan` (nornir) and the engine's `SettlementPlan` (`world/settlements/types.ts:397`) are different types. Do not add a third.

**Files both branches would edit** (merge conflicts later): `world/settlements/fromGraph.ts`, `world/settlements/styles.ts`, `world/open/openWorld.ts`, `world/worldStore.ts`,
`src/contract/index.ts`, `tests/contract.test.ts`, `docs/decision-log.md`, `TODO.md`, `docs/proposals/README.md`. `claude/vigilant-bohr-26kl2c` (trails) also edits `openWorld.ts`,
`worldStore.ts` and `contract.test.ts`. Keep our touch in these to a few additive lines; put new code in new files.

## 3. Calendar and dates
- History counts **years since the sundering (year 0); the present is year 3000** (D-1105, QN; at least 1500, `HistoryOptions.years`). Ages: `age = endYear - founded`. No months or days.
- The engine's clock is separate: `WorldTime` float64 seconds, `packages/wanderglobe/src/core/calendar.ts` (`WorldCalendar { startDay, startTimeOfDay }`, Earth month abbreviations). No year number and
  no link to history years. Use a plain integer `year` and `presentYear`; never convert to `WorldTime`.

## 4. Where our interface should live, and a proposal
Rules that decide it: `world/settlements/**` may import nothing of the renderer, app, workers, weather, profiles, history, game (`eslint.config.js:227-250`) and must use `core/exact` math, no `Math.random`, no `**`
(D-1010). Nornir may import only the entries in the exports map; `history` only `/contract`, `/edits`, `/core` (`eslint.config.js:71-80, 310-333`); `game` also `/body`, `/query`. The generator
"knows nothing of the game's rules"; the caller hands it plain data (Rule 14, D-013). A different game must get towns without a history (D-1140: "the engine's own versions stay for a game without one").

Therefore:
1. **Type + default stub in the engine**: new file `packages/wanderglobe/src/world/settlements/past.ts`. No game words (no människor, shards, realms).
2. **Optional field on the input**: `SettlementInput.past?: SettlementPast` (`types.ts:186`); absent → `defaultPast(input, seed)` from the site and the seed. Additive.
3. **Adapter in Nornir** when QN lands: `apps/nornir/src/history/past.ts`, `settlementPast(record, id): SettlementPast`. Now: a stub in Nornir is not needed; the engine default is the stub. Document the mapping in the proposal.
4. **Crossing**: `WorldGiven.settlements.past?: (SettlementPast | undefined)[]` later, on QN's side, resolved through `SettlementList.given`. Until then through a caller-supplied `pastOf?(i)` on `SettlementWorld`
   (`fromGraph.ts:29-45`). Do not put it in `WorldGraph`: the graph's field list is frozen (section 7).

Proposed shape (JSON-cloneable; each field says where the record has it):
```ts
export type FoundingKind = 'ford' | 'harbor' | 'cove' | 'river bank' | 'hilltop' | 'open ground'   // = QN PLACE_KINDS, same words, same meaning
  | 'crossroads' | 'mine' | 'shrine' | 'mill';                                                   // ours, for the stub; an adapter never emits them
export interface SettlementPast {
  founded: number; presentYear: number;            // years, any epoch; QN: 0 = sundering, 3000 = now
  founding: FoundingKind; because: string;          // Settlement.kind, and the first event's cause as prose
  builders: string; people: string;                 // culture keys: Settlement.culture, region culture today
  stone: string;                                    // rock name as in world/geology/rocks.ts
  wealth: number;                                   // 0..1, derived
  trades: { good: string; weight: number }[];       // derived
  state: 'thriving' | 'declining' | 'ruined';
  population: { year: number; people: number }[];   // step samples, ascending; drives the eras
  events: { year: number; kind: PastEventKind; weight: number; text: string }[];
}
export type PastEventKind = 'fire' | 'siege' | 'sack' | 'boom' | 'decline' | 'abandoned' | 'refounded' | 'plague' | 'flood' | 'monument' | 'seat' | 'road';
```
Mapping: `settlement-sacked`→`sack` (draw burnt plots), `siege`→`siege`, `settlement-grows`→`boom`, `settlement-declines`→`decline`, `settlement-abandoned`/`-refounded`, `monument`→`monument`, `capital-moved`→`seat`,
`road-built`→`road`, `plague`→`plague`. Text: resolve `{kind/id}` through QN's `chronicle/prose.ts` before it crosses.
Rules for the stub: its randomness from `rng(seed, 'settlements/past').fork(input.key)`; a stream of its own (Rule 5); numbers within section 1's table; `because` must be true of the site (Pillar 1).
Cache note: if the past changes plans, whatever stores plans must key on it (QN uses `HISTORY_VERSION` + seed in `worldKey`, known before the history runs).

## 5. Naming today
**Engine (main)**: `world/names/{flavors,toponymy,index}.ts`. Five syllable flavors (0 northern, 1 eastern, 2 southern, 3 steppe, 4 islands), one per land node.
- `class Toponymy(r: Rng)`: `proper(flavor, minSyllables = 1)`, `town(flavor)`, `land(flavor)`, `word`, `chance(p)`. Unique only within one instance.
- Settlement names: `nameWorld(graph, seed)` from `rng(seed,'names').fork('settlements')`; in `graph.settlements.names`, hence `SettlementInput.name` and `.flavor` (`types.ts:186` on).
- In town: `landmarkName(kind, settlement, flavor, style, r)` and `placeName(kind, settlement, flavor, r)` in `world/settlements/landmarks.ts:11,50` ("Temple of X", "X Mill", "`<settlement>` Market"). Each makes a **new** `Toponymy`, so
  nothing guarantees uniqueness within a town. Gates: "North Gate" (`WallGate.name`).
- **Streets and inns have no names anywhere.** No inn exists as a kind: `BuildingKind` and `PlaceKind` have none, `LandmarkKind` has none. `core/names.ts` (`NameGenerator`) is imported by nobody.
- Exports for the game: `exportSettlement(plan: PackedPlan, radius): SettlementExport` (`exports.ts:31`), read today only by `tests/cityRender.test.ts`.

**Decided naming system** (P-053, D-972 to D-992; not on main, built in a first version on QN at `apps/nornir/src/naming/`): "every generated name has provenance: a language, an era, a meaning, and the entity it names. Names are never random syllables" (D-972).
Relevant to us (`naming.md`, Section 3): settlements show the native name; a **building** is named by "patron, function or donor; inns by a sign" ("the Hall of Nine Oaths", "the Lame Heron"); every gloss must be true when given;
names in English for buildings; ASCII only (D-985, the label atlas); map label at most 28 characters; a village name unique within 100 km.
QN service: `NamingService.coin(CoinRequest)`, `.compose({ entity, type, language, year, reason, template: 'the {0} {1}', parts })`; its `NameType` has no building, street or inn type. Hamlet and country names come as per-culture stocks.
The engine may **not** contain palettes of this kind (D-979: they fail the engine test); its syllables stay as neutral defaults (D-980), and the game's names lie **over** them by entity (P-053.7).

Advice:
- Streets and inns take **descriptive English names from facts of the plan**, never syllables: "Ford Street", "Mill Lane", "Steep Steps", "Tanners' Row", "Northgate"; inns = sign of adjective + animal, plant or tool
  ("the Lame Heron"). Word lists in the **style pack** (data). This obeys P-053 and is fit for the engine. Check for duplicates in the town. Avoid real pub names ("the Prancing Pony", "Green Dragon", "Red Lion").
- Give every named thing a stable entity key: `settlement/<i>/street/<k>`, `.../building/<k>`, plus `{ text, reason, meaning }`, so P-053.7's overlay can replace it by key. Keys must be stable under later additions.
- Never put names inside the graph; they belong to the plan's export.

## 6. Decision log, ids, proposals: how to write
File: `docs/decision-log.md`, 7,185 lines. Header states: nothing is deleted; status words **holds**, **superseded**, **open**; ids never reused. In use also: `holds (awaits review)` (work done while Niklas is away) and `holds (amended by D-nnnn)`.
New entries are appended at the **end of the file** (not sorted by id). The precedent for our situation is `## The overnight water session (2026-12-23)` (line 6607): a group heading, then entries marked
`holds (awaits review)` with **Decision** / **Rationale**. Write ours as `## The settlement generator (2026-12-25)`, one entry per real choice, status `holds (awaits review)`; genuine questions for Niklas as `open` with Question / Today / Options / Recommendation.
Never write "Decided (Niklas …)" for what he did not say; quote his brief for what he did.

Verbatim examples:
```
### D-1124 · 2026-12-25 · holds · Roads by region wait

**Question** (P-058 (7)). When are roads by region worth their packages? **Recommendation.** Not yet. They need streams released during play, an edit stack held per tile and towns that wait for their roads. Shorten the scenes first, if the timings show how, and take up the roads if the wait still bothers Niklas then or a phone still fails among them.

**Decided** 2026-12-25 (Niklas: "Accept P-058 with your recommendations"). Holds as recommended.
```
```
### D-1007 · 2026-12-23 · holds (awaits review) · Houses keep out of streams, towns do not plan around them

**Decision.** The settlement planner gets the small streams near a town (`SettlementInput.brooks`) and drops a building that would stand in one. Streets, plots and walls run over streams as before. **Rationale.** Nine of the 1,066 buildings of the first plans looked at stood in a stream. Laying a town out along its brook would change every plan, and roads would need culverts, which belong to a package of their own.
```
```
### D-158 · 2026-12-01 · open · Can a player switch factions?

**Question.** D-153 fixes one faction per game. Can a player ever leave it? **Today.** No code. **Options.** (a) Only by starting a new game; (b) a costly defection: a quest chain that moves the player and the controlled adventurer to another faction, with renown lost, the old faction hostile and its other adventurers out of reach; (c) one adventurer defects and leaves the player's control, joining the other side under the simulation. **Recommendation.** (a) in phase 5; let the simulation produce (c) among uncontrolled adventurers as a story; revisit (b) after playtests.
```

**Highest ids in use, all branches and `TODO.md`:**
| | on main (used or reserved) | on any branch | next free |
|---|---|---|---|
| D | D-1152 (reserved, line 324; highest entry written D-1124) | D-1152; QN has written D-1100 to D-1117, D-1126 to D-1130, D-1140 to D-1146 **without a reservation on main** | **D-1153** |
| P | P-058 | P-060 (QN: P-059 towns from history, P-060 land and history) | **P-061** |
| WP-2 | WP-2.175 | WP-2.175 | **WP-2.176** |
`TODO.md` reserved list (lines 315 to 326): D-628 to D-632, D-690 to D-692, D-967 to D-971, D-1057 to D-1064, D-1070 to D-1072, D-1125, D-1131 to D-1134, D-1147 to D-1152; WP-2.110e, 2.117, 2.158 to 2.160, 2.175. No WP-3 id is in use.

**Conflict: reserving.** D-133 says an id is reserved by one line committed alone to **`main`** and pushed. The user says never push to main. So do not reserve on main: put the reservation line in `TODO.md` on our branch, push the branch if pushing is allowed,
and say in the handover that the ids are unreserved. D-133's own remedy covers a collision (the branch not yet on main renumbers). Three sessions are active today, so scan the branches again right before the first commit and take a block, for example
D-1153 to D-1182, P-061, WP-2.176.

**Proposal path.** The brief says `docs/proposals/settlements.md`. That folder holds only the index `README.md`; since P-047/D-681 a proposal lives with its side. Niklas named `docs/proposals/naming.md` too, and it went to `apps/nornir/docs/proposals/naming.md` with a sentence saying why
(naming.md, line 9); `engine-game-split.md` did the same in the engine. Follow it: `packages/wanderglobe/docs/proposals/settlements.md`, titled `# P-061: …`, the template's sections (Status, Date, Origin, Phase, Question, What the code has today, Options, Recommendation, Decision), and a row in `docs/proposals/README.md`.
If the literal path must resolve, the index row is the link. **Report path** `docs/settlements/report.md` fits as it is (precedents `docs/water/`, `docs/history/`). Dates absolute; U.S. English.
`CLAUDE.md` requires in the same change: `world-design.md`, `visual-style.md` (never reformat either), `build-order.md`, `TODO.md`, review places in `packages/wanderglobe/src/dev/reviewPlaces.json` (D-643).

## 7. Decisions that constrain or conflict
**Assets**
- **D-014 (holds; reaffirmed for the engine by D-698, 2026-12-18)**: engine models are "built in code from JSON specs … no hand-modeled or photographic assets". Rule 11 and CLAUDE.md's Stack line ("The engine loads no external assets beyond its three label fonts") repeat it. **Blender GLBs in the engine contradict this.**
  The user's brief asks for Blender explicitly, so it overrides; record it as an entry that amends D-014 for the settlement kit. The case for it: procedural Python in the repository keeps assets generated and reviewable as text, nobody models by hand, D-347 already allows "offline-generated images in the repository".
  The alternative is to keep the GLBs in Nornir (D-698 allows "CC0 assets loaded at run time", listed in `apps/nornir/assets/PROVENANCE.md`; our own work can stand there under a source `nornir`, as the characters' does) and have the engine take a kit by injection. By Rule 16's test (would a different game want it?) the pack
  interface and the gray-box stub are the engine's; the medieval-north kit is arguable. **Recommended: the engine defines `StylePack` and loads a kit by URL; files are found with `new URL(…, import.meta.url)` or `setAssetBase` (Rule 8, D-790), and `assets` is already in the npm `files` list.** Ship size matters: engine-publishing.md l.233.
- `MODEL_BUDGETS.building` is 12 to 200 triangles (`render/common/models/spec.ts:75`); P-028 keeps 200 per building. Our houses will exceed it near the camera: state new budgets in `visual-style.md` in the same commit (Rule 11).
- D-926: no cap on asset totals, but count what a page downloads first and what stays on the GPU; load per pack on demand.
- D-817/D-861: `GLTFLoader` is already in the shared chunk through Nornir; importing it into the engine's `render` is new.

**Look**
- **P-028 "Cozy houses" is open** and describes our brief almost word for word (sagging ridges, leaning walls, oversized roofs, crooked chimneys, a house grammar under 1 km plus kit models for the inn and smithy; its recommended option 3). WP-2.55c waits on it. The brief decides it in effect: cite P-028, set out what we build of it, and do not mark it decided.
- **D-328 (holds): "homely houses", no brush daubs**; soft forms, wrapped light, flat color per part with gentle gradients. **D-331, D-347: procedural material textures baked once** (`src/workers/materialKit.ts`: plaster, stone, timber, thatch, tile, rock, end grain), fading to the mean color. So GLBs should carry geometry, UVs in meters, a material slot and vertex tints, **not** image textures, and draw with `materialPaint.ts`.
  Shingle and turf have no layer yet. D-287: no ink outline. D-374: the renderer guesses material from color; the generator should export a material per wall and roof (WP-2.76's plan).
- **Tone**: P-053's "rhyme with Earth, never quote it"; D-974 no gods or heroes; no Norse sacred signs, no real runes, no crosses on shrines. The peoples come from Norse myth (D-916) and stay in Nornir: the engine's pack must not say dvärg or alv. QN's dvärgar and vättar dwell mainly underground (D-1143, D-112), which this kit does not cover; leave them to that work.
- P-053 also bars the `medieval-north` pack from quoting real morphemes in names; it is a style id, fine as a label.

**Plans**
- **D-068: no grids**; plans grow from organic cores; `metrics.gridOrder` measures it. Our growth model must keep that. The gray-box "modern" stub touches **D-043 (no modern-era content), D-171 (grid, tower and microdistrict styles removed) and the Tone Rules**: keep the stub in tests and dev tools, never reachable from a Nornir world, call it a test pack, and give it plain boxes without modern props. Log it as an entry, since Niklas asked for it by name.
- **D-171**: the five interim styles "stay as built until the history simulation owns cultures". QN's contract types `StyleName` from `STYLE_NAMES`. Do not rename or extend `Style`; keep a separate map from `Style` (or culture) to pack id, so Mediterranean, Arid and Tropical keep today's look.
- D-067 / D-142 sizes: city ≥ 10,000, town ≥ 1,000, village ≥ 100, hamlet < 100; built-up radius 10 m × √population from 200 m; hamlet 3 to 10 buildings within 100 m. Populations are not building counts: do not build 2,500 houses.
- Walls, D-173, D-186 to D-188: every city and every town of 2,500 people or more is walled today; from phase 3 the history may wall or open by role and decide which are ruined. Walls stop at water and at slopes over 70% with a tower; no house within 2 m of the wall; lanes end at it; posterns and water gates "wanted later". The brief's "walls and gates for the largest" fits.
- D-1007: no building in a stream (`SettlementInput.brooks`). D-059: every zone has a quest hub with an inn and a notice board. D-193, P-027: heroes gather at the inn, market, shrine and gate; the settlement's trades take retired heroes, so export trades and their places. A bind point is "the shrine or inn".
- D-209: technology stays pre-industrial (mills, forges, kilns).

**Ground**
- D-507: planar pads under buildings in settlements were chosen; D-640 (holds) says they are **not built**: plinths reach 24/20/20 m under the ground instead, and D-507 waits "if the review asks for exact seams". The brief ("terraces, retaining walls … all through the terrain edit API … no seam gaps") reopens it; log it.
- `terrainEditsFor` already takes extra operators: `operators?: readonly EditOperator[]` (`world/edits/assemble.ts:51`); `openWorld` passes only dams. Operators need a **source kind of their own**: `editsExcerpt` (`world/networks/seamBake.ts`) reads the refs of `road` and `terraform` as indices into the engine's lists (P-059, step 3).
- D-745: the retaining walls of the road kit are switched off because they "read as dark monoliths". Rule 12: no operator raises a protected channel; grade limits per class D-503.

**Contract and versions**
- D-601, D-680: types, export names and digests of `/contract` (coarse fields, `WorldGraph`, sampled heights at seeds 1983, 4 and 7) move only with Niklas's named approval. `tests/contract.test.ts` lists the graph's allowed fields and calls `terrainEditsFor({ radius })` without extra operators, so town operators passed as options leave the digests alone.
  Therefore: **no field on `WorldGraph`, nothing added to `src/contract/`, no change to settlement siting or names.** Stay at `GENERATOR_VERSION` 41 (`worldStore.ts:101`); give plans a `SETTLEMENT_VERSION` of their own, as the water stage did (`WATER_VERSION`).
- New exports go on `/world` (`src/world/api.ts`) or a new documented entry; either way regenerate `tests/surface/entries.txt` and the README (D-783).
- D-812: a track never edits the other's workspace; one package in flight on each. This work spans both (game data types in Nornir). Keep the engine part complete in itself, and Nornir's part thin and in its own commits. The brief's stages in one go override "wait for sign-off before the next package".

## 8. Docs worth quoting in the proposal
- `design.md` §2 Pillar 1: "Each feature of the world should have a reason that the player can discover"; §3: "Settlements wear the stone they stand on"; §5: "settlements grow at good harbors and fertile valleys"; §8: "Coziness comes from set dressing as much as from biome".
- P-010 (settlement planner, prioritized): style, size, district mix, ruin state, then quest-hub furniture (an inn, a notice board, a quest giver's house) "flagged as places the quest writer reads". Our stage 8 is its input.
- P-012: quests read settlements' landmarks and places. P-007: zone brief = level band, story role, mood, landmarks; no brief exists in code.
- `gameplay-slice.md` l.74: the start village is a village or hamlet in a mild biome with a river within 2 km; the player starts at its "central place", so export one (`square` or `green`) and spawn points.
- P-026/D-123: monuments and great works belong to the historian; a town's own plan should not invent colossi or keeps beyond today's landmarks.
- TODO.md l.441 (Niklas, 2026-12-08): "Smaller hovels and one-story medieval houses … in the theme-park style". l.467: town walls barely read from 2.5 to 3.5 km and towers' shaded faces are near black.

## 9. Gotchas
- `docs/build-order.md` still calls phase 3 "next"; the QN history has no WP number. Phase-2 order now on the world track: WP-2.124a, WP-2.155, WP-2.174 (D-1056). Ours is out of that order by Niklas's brief: say so in `TODO.md`.
- `ROCKS` on QN copies the engine's rock names (`world/geology/rocks.ts:16-`): granite, gneiss, schist, slate, quartzite, marble, sandstone, shale, limestone, dolomite, evaporite, basalt, tuff, serpentine, conglomerate; from alluvium on they are loose covers with no building stone (P-040 l.235: brick, timber or rammed earth).
- P-053's strict filters live on QN. For the engine's word lists, a human check of the lists suffices, plus the existing `BANNED` set in `toponymy.ts` for syllables.
- `apps/nornir/src/game/director/` does not exist; `eslint.config.js` already bans `Math.random` there. Data "for the director" is an export type, not a director.
