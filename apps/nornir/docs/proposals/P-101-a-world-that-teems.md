# P-101: A world that teems

Status: in build order
Date: 2027-01-02
Origin: Niklas, 2027-01-02 (below); changes the course of P-093, and takes up P-091
Phase: 3

> We have a huge world; WoW and others are more compact. This means we really need to step up the density of stuff in the world. It should be teeming. I'm not too worried if this means that leveling does not follow a careful plan. This is clearly a sandbox MMO (single player) posing as a themepark one. Carefully orchestrating the number of foxes and when the player reaches the bandits is folly imo. We just create lots of life and things to explore and quests to do.

> We have decided to work from Freksolm; that's fine. I will level up from 1. Maybe the rest of the world fills in too, but the goal is that I live it from the start. Can't we use a "bubble" around the player with animals and mobs so that the rest is not simulated and despawn when too far away. And monsters are a common thing in this magical world. There will be random trolls around the big mossy boulder. Maybe dirges stalking the ruins. Evil gnome camp that gets refilled quickly by the huge tree stump.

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

**Monsters live at the things one sees.** A landmark of the land is a lair. The engine knows where its great boulders, giant stumps, springs, caves, circles and ruins stand, so a rule can ask who lives at each:

| Landmark              | Who                                                                                           | What sets it apart                                         |
| --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| A great mossy boulder | One to three wild trolls, at some of them                                                     | One never knows; slow, strong, worth a companion           |
| A giant stump         | A camp of vättar gone bad, small and many                                                     | Refilled within a minute or two: a place to stay and fight |
| A ruin or grave field | Draugar, and a _gast_, the shrieking ghost of Swedish folklore, which walks the walls at dusk | Most danger at night                                       |
| Still water           | A bäckahäst                                                                                   | Harmless until it is touched                               |

Trolls and vättar have bodies in the game already, as peoples. P-054 calls no monster a troll, but allows a troll for a foe, as a human may be a robber; these are trolls who live wild. The gast needs no new figure either. Dark Age of Camelot makes its ghosts by drawing ordinary figures nearly white and half transparent (Niklas, 2027-01-02), and we do the same with our peoples and animals (D-1694). That gives ghosts of every people a ruin remembers, and ghostly wolves and stags, for the price of a material. In the other realms the same landmarks have beings of their own myths.

**A bubble round the hero.** Only what is near exists: a group comes to life within 320 m and goes when it is 480 m away, and nothing else costs anything, however large the world (WP-3.22a has it so). Who lives where follows from the seed, so a camp is the same when one returns. What was killed stays away for its time.

**Not evenly.** Each square of a few hundred meters draws a mood from its land: a crowded wood, a quiet heath, a wolf valley, a robbers' stretch of road. The measure holds as a mean, and quiet places remain, so that a full one is worth finding.

## What it needs

- **Cheaper animals far away.** Full rules within about 120 m; beyond that only a walk and a pose, until the hero comes near or strikes. The cap of 20 awake becomes a budget in milliseconds.
- **More kinds.** Six kinds of animal cannot fill a globe. Small life alone needs some eight simple figures, and the lands outside the north need beasts of their own.
- **Room in the frame.** Frame time belongs to the sessions that work on graphics, so the number that the G14 can carry has to be agreed with them.

## Packages

Freksolm first (D-1576): each rule is walked there, by a hero from level 1, and then switched on for the rest of the world.

| Package                           | What it brings                                                                                                 | Done when                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **WP-3.42 How many**              | A test on the live site that puts 20, 40, 80 and 160 animals round the hero; cheap rules for those far off     | Niklas has run it on the G14, and the number of animals is set from what it shows                                                                            |
| **WP-3.43 Life round Freksolm**   | Wildlife, camps and lairs at landmarks by rule, with moods, within 5 km; the sheet stays as the village's core | Off the road something alive is in sight every 10 s at a run on average; no kind is more than a third of what one meets; boulder, stump and ruin have theirs |
| **WP-3.44 Small life**            | Layer 1                                                                                                        | One never stands a whole minute by day, outside of bare ice and desert, without something moving in sight                                                    |
| **WP-3.45 The rest of the world** | The same rules everywhere, with each realm's own beings                                                        | The measure of WP-3.43 holds round the two other villages and on 20 random spots of land                                                                     |

Errands by rule follow the villagers (WP-3.28, WP-3.31). Herbs, ore and hoards (layer 4) wait for the proposal on gathering.

## Decision

Niklas, 2027-01-02, in the words above: Freksolm first, a bubble round the hero, and monsters at landmarks (D-1693). Life goes before the titles of old places (WP-3.35). That something alive comes into sight every 10 seconds is a first value, to be judged in play.
