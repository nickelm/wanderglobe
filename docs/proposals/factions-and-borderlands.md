# P-031: Factions and borderlands

Status: in build order
Date: 2026-12-02
Origin: Niklas, 2026-12-02, a brainstorm (`docs/design.md`, Sections 5 and 20)
Phase: 3 (factions round the shards, cultural drift, empires and technology), 4 (scarred lands as zones, borderlands, border keeps), 6 (conflicting quests), 9 (shard forts)

## Question

Where do a world's factions come from, how does the god's corruption shape them over history, and what does the player meet where two factions touch? The brainstorm of 2026-12-02 answered the frame: factions form round the shards; corruption drifts cultures, not characters, and scars the land; the history may run long and ends in a world of empires, dynasties, ruins and modest technology; every faction border has borderlands at its connecting points, guarded by border keeps; shards near borders sit in forts that change hands; conflicting quests bring hostile heroes together. Whether enemy heroes may ever slip into a heartland is pinned as open. This proposal fills in the mechanics and the work packages.

## What the code has today

- **No history, no factions.** `src/history/` is empty but for `index.ts`. P-027 (section 6) sketches factions as blocs of the record's polities, partitioned by affinity at the end of the history; D-205 revises that.
- **Connecting points in the graph.** The world graph (`src/world/graph/graph.ts`) has ports on every land node, sea lanes between them and straits, and named pass roads (`RouteKind.Pass`). P-026's first phase-3 package adds passes, narrows and isthmuses as threshold facts. Airship stations arrive with the travel network in phase 8.
- **Zones.** `src/world/zones.ts` divides the land into named zones 16–63 km across with look recipes (D-044); they are presentation data until WP-2.5 and phase 4 move them into the graph. Recipes store haze, grading, warmth and particles, of which only the palette shift is applied (`TODO.md`, Known Gaps).
- **The edit vocabulary.** The director may nudge the world locally (D-045): settlements and states through the graph, small terraforming through the edits, never a regeneration.
- **Timing.** Generation reports its stages (`src/world/timingReport.ts`); there is no binding budget (D-048).

## The decisions

| Id    | Decision                                                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-205 | Factions form in the history simulation round the shards; how the shards land decides each world's factions.                                                                               |
| D-206 | Corruption acts on cultures and factions, not characters: drift over centuries (a fire faction grows zealous, an ice faction insular), then schisms, cults and collapse.                   |
| D-207 | In the present, corruption shows as scarred land (glassed sand, frozen forests, poisoned marshes) and elemental spawns, used as high-level zones.                                          |
| D-208 | The history simulation may take a long time to run.                                                                                                                                        |
| D-209 | History produces empires, dynasties, cities that rise and fall, ruins and modest pre-industrial technology: limited firearms, bows equally strong, magic.                                  |
| D-213 | Every faction border has contested borderlands at its connecting points (ports, airship stations, mountain passes), a few zones deep on each side.                                         |
| D-214 | Border keeps, guarded by very high-level guards that kill intruders, block passage, as in Dark Age of Camelot.                                                                             |
| D-215 | Shards held near borders sit in forts that are defended and raided, which strengthens or weakens the holder's school; conflicting quests bring hostile heroes together in the borderlands. |
| D-216 | Open: may enemy heroes make rare incursions into heartland zones?                                                                                                                          |
| D-218 | Open: how shards map to factions when a world has more or fewer shards than factions.                                                                                                      |

## Recommendation

### 1. Factions round the shards

The sundering is history's first event (D-031). After it, peoples near each shard become its worshippers, wardens or exiles, and devotion to a shard is a cultural trait that spreads along rivers, roads and sea lanes like faith does. Polities form, merge and fall over the centuries; at the present, the factions are the blocs that grew round the shards (D-205).

The derivation of P-027 (section 6) keeps its steps with one change: each bloc nucleates at a **patron shard**, the shard its core polity is devoted to, and grows by affinity from there. How many factions a world has, three to five (D-153), against a shard count that varies (D-055), is D-218; the recommendation is that each faction has one patron shard and may win others in history, and that blocs merge when there are more than five patron shards near habitable land. A shard with no faction stays wild, in scarred land (section 3).

**Attitudes from aspects.** Aspects carry the property vectors of P-030 (heat, wet, motion, solid, life); opposed aspects (fire and ice, storm and stone) make a prior for hostility between the factions that serve them, which affinity and history then adjust. A world whose fire and ice shards landed on neighboring continents gets a war that has a reason the player can discover (Pillar 1).

### 2. Corruption, drift and the shape of history

**Drift** (D-206). Each culture carries a few trait axes: zeal, insularity, martial pride, trade, piety, openness. A shard's aspect pulls them in its direction (fire toward zeal, ice toward insularity, storm toward martial pride, the deep toward secrecy, bloom toward fecundity and sprawl) at a rate set by the culture's devotion and its distance from the shard (P-030's field _f_). Drift is slow: a few percent of an axis per generation.

**Crises.** Drift builds stress, and crises release it. A **schism** splits a polity when its provinces have drifted apart, the near ones far, the distant ones little. A **cult** forms where a sub-culture drifts past an extreme. A **collapse** comes when drift exceeds what the polity's institutions tolerate and an outside pressure (war, plague, a failed harvest) arrives at the same time. Empires rise in the calm between crises and fall in them. The structure resembles the secular cycles of cliodynamics (Turchin and Nefedov, _Secular Cycles_, 2009): stress accumulates slowly and releases suddenly, which gives history a rhythm rather than a random walk.

**Outputs** (D-209). The record holds empires with their extents over time, dynasties with lines of rulers named by the naming system (P-013), cities that rise and fall (settlement states through the graph: thriving, declining, ruined, refounded), ruins with causes (P-026's works, P-025's traces), and a technology level per culture. Technology stays pre-industrial: mills, forges, kilns, quarries; a culture with mines and alchemy may field a few early firearms, which are slow, rare and no stronger than a good bow; and magic everywhere. Documents say "firearm" because the scrub test bans the shorter word.

**Time** (D-208). The history may run long; depth matters more than speed. It runs in a worker, reports its stages into the timing report, shows its progress on the build screen, and its result is cached with the world, so a world's history runs once per seed and machine.

### 3. Scarred lands and elemental spawns

Corruption in the present (D-207) is a per-cell intensity: the shard's field times the history's corruption events there (a cult's seat, a collapse, a binding gone wrong). Above a threshold a zone takes a scar by aspect: glassed sand and ash fields for fire, frozen forests and rime for ice, poisoned marshes for the deep, shattered, lightning-scored stone for storm. Under Rule 13 a scar is surface character and disturbance: it never changes the province, rock or biome maps. It reaches the ground through the zone's look recipe (palette, haze, particles; D-060's levers) and the director's bounded edits (D-045), such as a glassed crater or a ring of frozen trees.

Elemental spawns are mob families by aspect (P-014's list), placed where the scar is deepest. The director gives scarred zones high level bands, so the land round a shard reads as dangerous from afar: the player sees the white forest on the horizon at level 20 and knows to come back at 60.

### 4. Borderlands

**Finding the border.** Once factions hold territory (P-027, package 5), a faction border is every pair of adjacent zones held by different factions, plus every sea lane whose ends lie in different factions' territories. **Connecting points** are where travel crosses it (D-213): the ports at the ends of such lanes; the named pass roads and P-026's passes, narrows and isthmuses that cross it; and, from phase 8, airship stations.

**Depth.** The zones within two or three steps of a connecting point, on each side, are **borderland**: contested, open to PvP (P-027, section 6), with level bands in the upper middle of the curve. The director keeps every faction's start at least four zones from any borderland, so the cozy start stays cozy.

### 5. Border keeps

At each connecting point, on the inner edge of the borderland, the director places a border keep (D-214): a fortress the director inserts through the graph (D-045), on the road where it leaves the borderland. Its guards outclass any adventurer (the level cap plus ten, say) and attack hostile adventurers on sight. In the field, a keep closes its connecting point to hostile migration; at full fidelity its guards kill intruders. Dark Age of Camelot had two kinds of keep: the border keeps at the realms' gates, which nobody could take, and the frontier keeps out in the contested land, which changed hands. Here the border keeps play the first role and the shard forts the second.

### 6. Shard forts

A shard that a faction holds within its borderlands, or within a few zones of a border, sits in a fort (D-215). The fort's state (holder, garrison, walls) lives in the live record (P-027, package 3). Hostile factions raid it: in the field, as P-027's fortress fall (pressure against defense over ticks); at full fidelity, when the player's heroes join the attack or the defense. Holding the fort gives the holder's school a bonus (+10% recommended) on top of P-030's field and resonance, inside their combined cap; losing it takes the bonus away. A fort that changes hands is a world event, and the news reaches the player: "The Ember Covenant took the Glass Fort; fire burns hotter in the Covenant's hands."

### 7. Conflicting quests

The quest writer (P-012) pairs quests across a border: at a borderland hub, one faction is sent to light the beacon on the pass and the other to put it out; one to escort a salt caravan and the other to waylay it; one to gather moonwort in a glade and the other to burn the glade. Both sides' simulated heroes take these quests like any other (D-150), so the player who takes one meets hostile heroes on the same objective, at a rate that the field's presence sets.

### 8. Heartland incursions

Whether enemy heroes may make rare incursions into heartland zones is pinned as open (D-216). The recommendation there: rare raids as world events, announced and bounded in time, through a gap that a fallen shard fort or a keep's siege opens, so an incursion is a story with a cause, and the heartland stays cozy the rest of the time.

## Work packages

Numbered here; each takes a `WP-<phase>.<n>` id when its phase opens (D-157).

**Phase 3, History simulation**

1. **Factions round the shards.** P-027's package 2, revised: blocs nucleated at patron shards (D-205, D-218), names, capitals, sanctuaries, attitudes with the aspects' prior, territories; in the record's public face; a map overlay. _Needs:_ P-030 package 2 and the history's peoples and polities. _Done when:_ on ten seeds every world has three to five factions, each with a patron shard, a capital, at least 15% of the population and a start-zone candidate.
2. **Drift, crises, empires and technology.** Cultural drift by aspect, schisms, cults and collapses; empires, dynasties and settlement states over time; technology levels; the history's progress on the build screen and its cache. _Needs:_ package 1's inputs (P-030 package 2) and the history's peoples, polities and wars. _Done when:_ on ten seeds every faction's culture has drifted toward its patron's aspect, every world has at least one schism or collapse, dynasties carry named rulers, and a report (`tools/out/history-<seed>.md`) shows the arc of empires.

**Phase 4, Director and zones**

3. **Scarred lands and elemental spawns.** Corruption's intensity per cell, scars by aspect through zone recipes and bounded edits, elemental mob families, high bands for scarred zones. _Needs:_ package 2, WP-2.5 (the zone tier), zones in the graph (phase 4), P-014. _Done when:_ headless renders show each scar kind from the ground and from a distance, and scarred zones carry bands above their neighbors'.
4. **Borderlands and border keeps.** Faction borders, connecting points, borderland depth, keeps on the roads with their guards, starts kept clear. _Needs:_ package 1, P-027 package 5, P-026's thresholds package (passes in the graph). _Done when:_ on ten seeds every faction border has borderlands at its connecting points and a keep at each, every start lies at least four zones from a borderland, and the field's hostile flows stop at the keeps.

**Phase 6, Quests, settlements and chronicles**

5. **Conflicting quests.** Opposed pairs at borderland hubs; both sides' heroes take them. _Needs:_ package 4, P-012, P-027 package 15. _Done when:_ every borderland hub offers at least one opposed pair, and in a soak of a simulated season hostile heroes meet on them at a rate that follows the field's presence.

**Phase 9, The sundered god**

6. **Shard forts.** Forts round shards near borders, their state in the live record, raids in the field and at full fidelity, the school bonus. _Needs:_ package 4, P-030 package 4, P-027 packages 13 and 19. _Done when:_ in a soak of a simulated year, forts change hands as world events, the holder's school bonus follows, and the news reports each change.

## Open questions

1. **Heartland incursions** (D-216). Never, rare announced raids (recommended), or lone heroes slipping through?
2. **Shards and factions** (D-218). One faction per patron shard with merges to five (recommended), wild shards beyond, or factions as many as shards?
3. **Aspect opposition.** Should opposed aspects set a prior for hostility (recommended), or should attitudes come from affinity and history alone?
4. **Borderland depth and bands.** Two or three zones on each side, and which bands?
5. **Keeps' guards.** The level cap plus ten, or untouchable by rule? May a keep ever fall, in a war the historian runs?
6. **The history's length.** How many simulated years, and how long may it take on the reference laptop before the build screen needs a "come back later"?

## Decision

2026-12-02, Niklas, in a brainstorm: factions form round the shards (D-205); corruption drifts cultures and factions over centuries, with schisms, cults and collapse (D-206), and scars the land in the present, with elemental spawns, as high-level zones (D-207); the history may run long (D-208) and produces empires, dynasties, rising and falling cities, ruins and modest pre-industrial technology (D-209); borderlands at every faction border's connecting points (D-213); border keeps with guards of very high level (D-214); shard forts near borders and conflicting quests (D-215). Open: heartland incursions (D-216, pinned) and how shards map to factions (D-218). The mechanics above (patron shards, drift axes, crises, borderland depth, the fort's bonus) are recommendations awaiting review.
