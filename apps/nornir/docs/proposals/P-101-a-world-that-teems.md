# P-101: A world that teems

Status: open
Date: 2027-01-02
Origin: Niklas, 2027-01-02 (below); changes the course of P-093, and takes up P-091
Phase: 3

> We have a huge world; WoW and others are more compact. This means we really need to step up the density of stuff in the world. It should be teeming. I'm not too worried if this means that leveling does not follow a careful plan. This is clearly a sandbox MMO (single player) posing as a themepark one. Carefully orchestrating the number of foxes and when the player reaches the bandits is folly imo. We just create lots of life and things to explore and quests to do.

## Question

How full is the land, what fills it, and who decides, now that no hand lays it out?

## What the code has today

| Land                                       | Foes and animals per km² | What one sees at a run                             |
| ------------------------------------------ | ------------------------ | -------------------------------------------------- |
| Everywhere but Freksolm                    | 0                        | nothing                                            |
| The rule for the whole world, switched off | about 5                  | a group every two to three minutes, along the road |
| Round Freksolm, with WP-3.41               | about 7                  | sixteen grounds, with empty forest between them    |

The rule exists and needs no storage: it works out who lives in a square from the seed, when a hero comes near (WP-3.22a). It was switched off for a good reason. Near Freksolm it gave 57 pairs of wolves and 32 lone robbers, all of them hostile. Five times as many would be a thicker carpet and no livelier. Density and variety have to rise together.

Simulating the animals is cheap. Eighty idle foxes cost about 0.2 ms a frame of rules on the server. What eighty drawn animals cost on the G14 nobody has measured, and that decides how far we can go.

## Recommendation

**The director sets how much and what kind; it no longer sets who stands where.** The level of the land stays as it is, from the level map. A hero who outgrows a place finds its foes gray and moves on, along the way or off it. We drop the targets for how long a level takes, and keep two floors: a level 1 hero finds something it can beat within 400 m of its village, and nothing attacks it unasked there by day.

**The measure is what one meets.** Off the road and outside a village, something alive comes into sight every 10 seconds at a run, and something worth a stop (a camp, a ruin, a find, somebody with an errand) every minute. Within 100 m on both sides that means some 55 groups, or 110 animals and foes, per km²: fifteen times Freksolm today. About 35 of them are within 320 m of the hero at any time.

**Five layers fill the land**, each by a rule that reads it:

1. **Small life**: hares, birds, squirrels, frogs, fish that leap. They run from the hero, cannot be fought and cost almost no rules. They make up most of the count.
2. **Wildlife by biome**: deer and foxes in the woods, aurochs in the open, herds at the water, hunters near their prey. Most are neutral.
3. **Camps and lairs**: robbers by the roads, wolves at their dens, bjäror at the farms, draugar in their graves. Here danger and loot gather. P-091's bonus for a camp left alone and its patrols belong here.
4. **Things to find**: the ruins, circles and wells that WP-3.19 has laid, with herbs, ore, and small hoards among them.
5. **People with something to ask**: villagers, travelers, hermits. Errands come from the land by rule as well: this animal, near this village, for this reason. Quests written by hand stay for the chapters.

**Not evenly.** Each square of a few hundred meters draws a mood from its land: a crowded wood, a quiet heath, a wolf valley, a robbers' stretch of road. The measure holds as a mean, and quiet places remain, so that a full one is worth finding.

## What it needs

- **Cheaper animals far away.** Full rules within about 120 m; beyond that only a walk and a pose, until the hero comes near or strikes. The cap of 20 awake becomes a budget in milliseconds.
- **More kinds.** Six kinds of animal cannot fill a globe. Small life alone needs some eight simple figures, and the lands outside the north need beasts of their own.
- **Room in the frame.** Frame time belongs to the sessions that work on graphics, so the number that the G14 can carry has to be agreed with them.

## Packages

| Package                      | What it brings                                                                                             | Done when                                                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WP-3.42 How many**         | A test on the live site that puts 20, 40, 80 and 160 animals round the hero; cheap rules for those far off | Niklas has run it on the G14, and the number of animals is set from what it shows                                                                                                  |
| **WP-3.43 Wildlife by rule** | Layers 2 and 3 over the whole world, with moods; Freksolm's sheet stays as one village's extra             | Round the three starting villages and on 20 random spots of land, something alive is in sight every 10 s at a run on average; no kind makes up more than a third of what one meets |
| **WP-3.44 Small life**       | Layer 1                                                                                                    | One never stands a whole minute by day, outside of bare ice and desert, without something moving in sight                                                                          |
| **WP-3.45 Errands by rule**  | Layer 5, after the villagers of WP-3.28                                                                    | Each village on the three ways has at least five errands that can be done, and none asks for what does not live there                                                              |

Herbs, ore and hoards (layer 4) wait for the proposal on gathering.

## Questions for Niklas

- (a) Is a living thing every 10 seconds right? It is a guess at "teeming" and easy to change.
- (b) WP-3.42 and WP-3.43 before the titles of old places (WP-3.35)? Recommended: yes.

## Decision

Open.
