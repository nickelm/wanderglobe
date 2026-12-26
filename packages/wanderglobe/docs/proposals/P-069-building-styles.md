# P-069: Building styles of other peoples

Status: in build order
Date: 2026-12-26
Origin: Niklas, 2026-12-26: "Let's consider villages and cities that are not western. African, Asian, etc? At some point we need these kits too." and "We could see mixes of styles on boundary areas."
Phase: 2, closing, for the first kit and the rule; 3 and on for the others

Code paths are under `packages/wanderglobe/src/`. Nothing was built. The counts come from the coarse pass of five worlds, seeds 1983, 3, 4, 7 and 42, with 69,303 settlements between them. Effort is estimated.

## Question

Which building styles should the world have beyond the northern one, where does each stand, and what happens where two of them meet?

## What the code has today

**One kit.** A style is a pack: two data files (how a settlement lies, how its houses are built) and a kit of parts made by Blender scripts (P-065). `medieval-north` has 106 parts in 2.8 MB. It serves `Style.Nordic` and `Style.Western`. Mediterranean, Arid and Tropical settlements still come from the older ward planner, with generic houses in other colors.

**Northern houses stand in every climate.** 69% of the settlements are Nordic or Western; on seed 1983 it is 97%. By climate:

| Climate                                          | Share of all settlements | Of these, with the northern look |
| ------------------------------------------------ | ------------------------ | -------------------------------- |
| Savanna                                          | 27%                      | 41%                              |
| Wet tropics (rainforest, seasonal forest, coast) | 21%                      | 70%                              |
| Steppe (temperate grassland, cold desert)        | 15%                      | 73%                              |
| Temperate forest and wetland                     | 15%                      | 88%                              |
| Cold (taiga, tundra, moorland, mountain)         | 15%                      | 100%                             |
| Dry (hot, rocky and fog deserts, shrubland)      | 8%                       | 56%                              |

So 30% of the settlements lie where a northern timber house belongs without question.

**The cause is the rule, as well as the missing kits.** `styles.ts` gives a landmass at most three style regions, and one landmass holds 58 to 99% of a world's settlements. Each naming flavor lists three styles; a settlement whose climate refuses its region's style falls to the next, and Western is never refused. On seed 1983 the leading flavor lists Nordic, Western and Mediterranean, so its tropics are Western. The fall is per settlement, so neighbors in one region can differ for no reason a player could find.

**Borders exist already.** Between 9 and 26% of a world's settlements lie within 10 km of one with another style. Nothing marks the change: one village is northern and the next is not.

**What the grown planner can do for another style.**

| It has                                                     | It lacks                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| Winding or straight streets, plots, quarters, walls, gates | Courts: a house or several round an open middle, with a wall           |
| Rectangular houses with a wing, a round bay and a lean-to  | Round houses, and domes                                                |
| Pitched, half-hipped and flat roofs                        | Full hips and curved eaves; a flat roof one can stand on               |
| Plinths and exposed lower stories                          | Houses on posts; Salreiberg's decks (WP-2.200) give the floor for them |
| One pack a settlement                                      | Two packs in one settlement                                            |

**Decisions that bear on this.** History will assign cultures to regions from phase 3 on (D-046), and the interim styles were to stay until then (D-171). Strangeness grows with travel from a home seat, in four rings (D-981). Palettes give themes and sounds and never copy gods, heroes or stories, and living traditions come in through landscape and general themes, not sacred figures (D-974). For names, the second ring draws on the ancient Mediterranean, Anatolia and the steppe, and the outermost on no tradition at all (D-991).

## Options

### Which kits

A kit per continent would be too broad: a mud-brick town of the Sahel and a round-house homestead of southern Africa share neither material nor plan. I define a kit by its material, its climate and how people live round it. Its data file names the traditions it draws on and what it leaves out, as D-974 asks of a palette; the game never names them.

| Kit                  | Draws on                                        | What one sees                                                                                       | Climate                | New in the planner                        | Packages |
| -------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------- | -------- |
| **Earthen courts**   | Sahel, Maghreb, Persia, Central Asia            | Thick mud walls with timbers showing, flat roofs, shaded lanes, a covered market, granaries         | Dry, drier savanna     | Courts, roof terraces, domes              | 3        |
| **Raised timber**    | Mainland and island Southeast Asia, the Pacific | Houses on posts, steep thatch with tall gables, open verandas, boats beside the door                | Wet tropics            | Houses on posts, full hips                | 2        |
| **Tiled halls**      | China, Korea, Japan                             | Straight streets, gates, walled compounds of several halls, deep curved eaves                       | Temperate, wet tropics | Compounds, curved roofs, wards with gates | 3 to 4   |
| **Round homesteads** | Eastern and southern Africa                     | Rings of round thatched houses about a cattle pen, painted walls, dry-stone enclosures on the hills | Savanna                | Round houses, a plan of rings             | 2        |
| **Steppe camps**     | Mongolia, Kazakhstan, Anatolia's highlands      | Felt tents about a few low winter houses, pens, wagons; a town is a market with tents round it      | Steppe                 | Tents, a plan with few streets            | 2        |

A sixth, terraced stone towns for high mountains (the Andes, the Himalaya), can follow. The Mediterranean style needs no kit of its own: whitewash, stone and low tile fit the earthen courts as a variant.

### Where each stands

- **(a) As today, with more kits.** The new kits would rarely be seen, and borders would stay ragged.
- **(b) Climate alone.** Every settlement takes the kit of its biome. The look always fits, but a culture would then be a biome's other name, and a savanna's edge would cut through a people.
- **(c) Regions of people, chosen by climate.** Each world gets 8 to 14 style regions of neighboring settlements, as many as it will have languages (D-990). A region takes one kit, the one that suits the climate most of its people live in; home and its neighbors prefer the northern kit where the climate allows it. Two regions with the same kit differ in colors, roofs and ornament. No settlement leaves its region's kit.
- **(d) Wait for history** (phase 3), as D-171 says.

### Where two styles meet

- **Whole houses.** A border town keeps the plan of its founders, and some of its houses come from the neighbor's kit: a quarter in a town, a few houses in a village.
- **Borrowed features.** A house keeps its own shape and takes a neighbor's material or roof: earthen walls under thatch, a northern hall on posts. It looks the richest. With six kits there are 15 pairs, and a mix by formula would make houses nobody would build, so each pair needs a short list written by hand.
- **Foreign quarters far from any border.** A port or a crossroads city has a quarter from the far end of its trade route.

Layouts never mix: half a grid and half a winding village read as an error.

## Recommendation

**Order: earthen courts, raised timber, tiled halls, round homesteads, steppe camps.** Earthen courts come first since they replace the poorest look of today, the planner has flat roofs already, and dry land and the drier savanna are a fifth of the settlements or so. Raised timber comes second: the wet tropics hold another fifth, and Salreiberg's decks do part of the work. Tiled halls take the most new code and change cities the most. The last two need plans unlike any we have.

**Where: (c), and history takes it over.** The engine makes the regions today, and the historian later hands over its own through the same interface, so nothing is thrown away but the rule itself.

**Borders: whole houses first.** The share of a neighbor's houses falls from a half at the border to none 15 km inside, drawn from the seed. In a town they stand together as a quarter; a village has a few among its own. Foreign quarters in ports and trading cities follow from the same code. Borrowed features come last, for the two or three pairs that meet most.

**Whole cultures, not only houses.** Fields and their boundaries follow the style already (`world/farmland/systems.ts`). Trees, props and the words for streets and inns are the pack's. Names of places are the naming system's, so its palettes should agree with the kits.

| Package                                        | Holds                                                                                                | Done when                                                                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Earthen courts, the houses                  | The kit's first half; courts, terraces and domes in the house grammar; a street of houses on a stage | Niklas approves the look from pictures, before any town is planned with it                                                              |
| 2. Earthen courts, the towns                   | Lanes, market, granaries, walls; the pack serves Arid and Mediterranean                              | A hamlet, a village, a town and a city of it stand on seed 3 or 4; every door can be reached; northern plans are the same byte for byte |
| 3. Regions and borders                         | Rule (c); two kits in one settlement; border quarters                                                | No settlement differs from its region without a reason; a walk across a border shows the change over several villages                   |
| 4 and on. Each further kit, in the order above | As 1 and 2                                                                                           | As 1 and 2                                                                                                                              |

These come after the harbors (WP-2.201) and the other pile villages (WP-2.202).

**Costs and risks.**

- **Download and memory.** Each kit adds about 3 MB, loaded when the first settlement that needs it comes near. A border town needs two at once. No phone has been measured with one.
- **What changes in a world.** Plans are made on demand and not stored, so I expect neither `GENERATOR_VERSION` nor the contract's digests to move. Package 3 must prove it, since the fields change with the styles.
- **Care with living traditions.** These are the building traditions of living peoples. No shrine, mask, script or sacred form is copied; each kit's shrine is our own design, as the northern one is. I can check a kit against written sources, but someone who knows the tradition would see more, and I would ask for that before a release.

## Questions for Niklas

1. Do these five kits, in this order, match what you have in mind?
2. May the first kit and the region rule come in phase 2, after the harbors? D-171 holds the interim styles until history owns cultures. I recommend yes, since the kits and the border code stay when history takes over.
3. Should climate decide before distance from home? On seed 1983 about 40% of the settlements in the home ring lie in savanna, wet tropics or desert. I recommend climate first, so that no northern hall stands in a rainforest.
4. Should names follow the buildings? D-991 gives the outermost ring no tradition of its own. I recommend that a people's name palette is chosen with its kit, which amends D-991.
5. Are whole houses from the neighbor enough for borders at first, with mixed houses later?

## Decision

Niklas, 2026-12-26: "Yes, these five kits are good. earthen is next with the new rule. Climate does decide a style. And names follow building style. And whole houses is good." All five questions are settled as recommended (D-1263 to D-1267). The first three packages are WP-2.209, WP-2.210 and WP-2.211.
