# P-077: Temples with healers

Status: in build order
Date: 2026-12-29
Origin: Niklas, 2026-12-29, from playing: a church or temple with healers in the towns; "Please do write a proposal."
Phase: the buildings 2, closing, or 3; the healers' service with the class sheets (P-066)

Engine paths are under `packages/wanderglobe/src/`, game paths under `apps/nornir/src/`. Nothing was built.

## Question

Every town should have a house where healers live and help the player. What does it look like in each building style, whose faith does it hold, and what do its healers do?

## What the code has today

**A small shrine in every village.** All three kits have a house type `shrine`. A settlement gets its first at 70 people and one more for every 6,000. It is a room of about 6 by 8 m that no one enters. A keeper stands at its door, as a place the game can read (`grown/places.ts`), and does nothing yet.

| Kit              | Its shrine today                                            |
| ---------------- | ----------------------------------------------------------- |
| `medieval-north` | A small house of stone or board, with a lamp on its ridge   |
| `earthen-courts` | A walled court with an arcade, benches and a room behind    |
| `raised-timber`  | An open pavilion on posts, a bowl of water and a lamp in it |

**Faiths with a history.** The historian founds faiths, spreads them, splits them and lets them die (`history/sim/faiths.ts`). A faith is about a shard of the sundered god or about the land. Toward its shard it takes one of three stances: worship, ward or shun. It has a holy place and a few tenets, for instance "a lamp is kept lit by every shore". Realms raise temples to their faith, but as monuments: a mark on the land, with no door and no one inside.

**Healing without a healer in town.** The helare (the priest class) heals, raises the fallen and takes nothing away. Whoever is raised from level 6 on deals 30% less for 60 s. D-1349 gives the cure to "the healers of settlements", and no such healer exists. Death takes no constitution today.

## Options

### Which building

- **(a) The shrine as it is**, with a healer at its door. Cheap, and ready in days. A city of 20,000 would then have its healer in a room of 6 by 8 m.
- **(b) A temple in towns, the shrine in villages.** From 1,000 people on, one great house on or near the market, which the player enters. Villages keep the shrine, and its keeper does the smaller services.
- **(c) A temple in every settlement.** A village of 200 people cannot feed one, and it would stand taller than the village.

### Whose faith shows

- **(a) None.** Every temple of a style looks the same. The history stays out of sight in the one house that is about it.
- **(b) The building follows the style, its signs follow the faith.** The house belongs to the people who built it. A few signs in it come from the faith: what stands in the middle of the hall, the color and motif of the hangings, the light in the windows. A town that changed its faith keeps the house and changes the signs.
- **(c) A building per faith.** It needs a kit per faith, for a number of faiths that no one knows before the world is made.

### What the healers do

In Dark Age of Camelot, healers in the realms' towns cure the sickness that follows a death ([a patch note of 2004](https://gamebanshee.com/k69qr)). As I remember it, a death also takes some constitution, and those healers give it back for money; I found no source for that part.

| Service                                    | Shrine | Temple | Needs                                           |
| ------------------------------------------ | ------ | ------ | ----------------------------------------------- |
| Heal wounds                                | yes    | yes    | nothing new                                     |
| Cure resurrection sickness                 | yes    | yes    | nothing new (D-1349)                            |
| Bind here: the place one wakes after death | yes    | yes    | the grave and the bind point of D-169           |
| Give back constitution lost to deaths      | no     | yes    | a rule that a death takes it, which is a choice |
| Hire a helare for the group                | no     | yes    | the group (P-070)                               |
| Tell of the faith, its tenets and its past | yes    | yes    | the record, which has it                        |

## Recommendation

**The building: (b), a temple in towns and the shrine in villages.** Three temples, one per kit, each of our own design. They borrow the material and the building craft of their kit and no form of a place of worship: no church tower or cross, no minaret or prayer niche, no pagoda, spirit house or image of a god.

| Kit              | The temple                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `medieval-north` | A long hall of dark timber on a high stone foot; three roofs one over the other, the top one open, so daylight falls on the middle of the floor     |
| `earthen-courts` | A round, thick-walled hall under one low dome with a ring of small openings; a shaded court before it, with a basin                                 |
| `raised-timber`  | A wide round floor on tall posts under one great thatch with an open crown; no walls, mats that let down, water in a ring of bowls round the middle |

One idea holds all three together: **light and air come in from above, onto the middle of the floor.** The world's god broke, and its people leave the roof open to where it was. The player learns the sign in the first town and knows it on another continent, as with the guild's three steps. Beds stand along the walls, since these are houses for the sick first.

**The faith: (b), signs by faith.** What stands under the open roof says what the shard is: a fire that is never out, still water, a rough stone, a tree, a hanging bell, a bowl of sand. The stance says how it stands there: open to all where people worship it; behind a low rail and a watch lamp where they ward it; an empty ring of stones where they shun it. A faith of the land has a hearth. Seven aspects and three stances give 21 middles from ten or so parts.

The engine stays without a faith of its own. It takes a theme and a stance for a settlement as plain values, through the city layer, in the way it now takes a flag's color (`CityLayer.setBanner`, D-1431). The game reads both from the record. The data contract does not change.

**The healers: the table above, without a price at first.** The cure comes first, since a rule waits for it. I recommend that a death takes no constitution until Niklas has played with sickness, graves and lost experience together: three losses may be enough. The temple would then sell nothing, and a gift to it could later raise one's standing with the faith.

**The people in it.** Two to four healers stand or walk between the beds, one of them the _helare_ who speaks for the house. Hurt adventurers of the population (P-027) may lie in the beds when that layer exists.

| Package              | Track | Holds                                                                                                                      | Done when                                                                                        |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| WP-2.238             | World | The northern temple, outside and in, with the signs of all aspects and stances; its place by the market; walking inside it | Niklas approves the look from pictures; every town of 1,000 has one that a body can enter        |
| WP-2.239             | World | The temples of the earthen and the raised kit                                                                              | The same, on seeds 3 and 1983                                                                    |
| A package of phase 3 | Game  | The faith of each town given to the city layer; the healers and their services, at shrines and temples                     | A sick adventurer walks in and leaves well; two towns of different faiths differ in their middle |

The order after the bridges, Kesveg's streets and the lake jetties seems right to me. WP-2.238 does not wait for the history, since a town without a given faith has a hearth.

**Costs and risks.**

- **Changes to towns.** A new great house claims a lot by the market, so plans of towns from 1,000 people on change. Plans are made on demand and are not stored, so I expect no new world version; the package must show it.
- **Room by the market.** The guild hall already takes the best lot, and in Kel it needed a front of 13 m to fit. A round temple needs about 18 m each way. Where the market has no such lot, the temple stands on the next street or at the town's edge.
- **Care with living faiths.** The signs and forms are ours, but someone who knows the traditions would see likenesses that I miss. As in P-069, I would ask for such an eye before a release.

## Questions for Niklas

1. A temple in towns from 1,000 people, and the shrine with its keeper in villages?
2. The common sign: a roof open over the middle of the floor. Is that the idea you want on every continent?
3. Do the signs inside follow the town's faith, with the building following the style?
4. Which services come first? I recommend healing, the cure and the bind point, all free.
5. Shall a death take constitution, which the temple gives back? I recommend to wait.

## Decision

**Accepted** 2027-01-01 (Niklas: "Agree with your recommendations. Thanks. Please proceed!"), D-1533.

1. A temple in places from 1,000 people; villages keep the shrine and its keeper.
2. The common sign is a roof open to the sky over the middle of the floor; each faith adds its own signs under it (question 3 with it).
3. The cure and the bind point come first, with healing, all free.
4. A death takes no constitution yet.

**Since the proposal was written** the Norse and the Celtic realm have their own packs (`norse-longhouses`, `celtic-greens`), which the tables above do not know. Each pack gets its temple, so the work is one package more: WP-2.238 the English and the Norse temple with the signs, WP-2.280 the Celtic one, WP-2.239 the earthen and the raised-timber one. The looks are approved from pictures first. The English temple became a house of eight stone walls under an open crown, and the long hall with three roofs went to the Norse; Niklas approved both, and the signs, on 2027-01-01. The Celtic temple (WP-2.280) is a round thatched house whose posts are living trees.
