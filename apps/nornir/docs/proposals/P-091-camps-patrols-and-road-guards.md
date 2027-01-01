# P-091: Camps to hunt, patrols on the move, guards on the roads

Status: in build order
Date: 2027-01-01
Origin: Niklas, 2027-01-01 (below); builds on P-089 (WP-3.22), P-014, P-090 and D-1531
Phase: 3, after the fights in the walk (WP-3.22b)

> We will want to make sure there are both patrolling mobs as well as camps (with camp bonus xp depending on how long since you were there to "farm"). And likely patrolling or posted guards (at least in newbie areas) along road that you can bring an enemy to for it to be killed.

## Question

How do foes come to stand in camps worth a visit, to walk the land, and to meet guards on the roads, without making the first levels harder?

## What the code has today

WP-3.22a puts one group in most squares of 620 m and one beside every 1,350 m of the ways. A group stands where it is, and wakes when the hero comes within 320 m. Three things stand in the way of what Niklas asks for:

- **No camps.** A group is two wolves or a robber or two. Nothing holds several groups together.
- **No hunting in one place.** A beaten group returns after ten minutes, and only where the hero is more than 200 m away. Whoever stays sees nobody return.
- **Short chases.** Most foes turn back after 100 m, wolves after 150 m. The groups of the ways stand 60 to 125 m off the road, so a guard more than a short run along it would hardly ever see one.

## How Dark Age of Camelot does it

The game's [guide to combat](https://camelotherald.com/node/256) describes both rules, which we know from a search engine's summary of it; the page itself was out of reach. Monsters that nobody has killed for a while gather bonus experience, more the longer they are left alone. Guards attack monsters that come near, and the kill is then lost to the player. We found no figures, so those below are ours.

## Recommendation

**Camps.** A camp is a place with three to six groups, their homes 35 m apart or more (40 m for wolves, who call each other from 25 m), so that a careful hero can draw one at a time. A harder leader stands in the middle. Camps lie where the history gives a reason: a ruin, a robbed villa, an old battlefield, a den in deep forest. There is one about every 3 km, at least 400 m off the way, and from level 3 on. Beaten groups return after six to eight minutes, also while the hero is there: robbers step out of a tent, wolves come from their den, the dead rise. That needs tents, a fire and a den as models.

**The camp bonus.** A camp nobody has hunted gives 50% more experience for each kill. Every kill takes a twentieth of that away, so about twenty kills use it up. It grows back in two hours of play. It never falls below nothing: a camp hunted bare still gives the plain experience. The save keeps only the camps a hero has touched; every other camp is full, which rewards going where one has not been. When the simulated adventurers come (WP-3.9), they wear camps down too.

**Patrols.** Some groups walk: robbers between their camp and a road, wolves round their ground. Where a patrol is follows from the time and its route alone, so it is in the right place whenever a hero arrives and nothing is stored. Below level 6 no patrol comes within 60 m of a way. From there on some walk the road itself, seen from afar.

**Guards on the roads.** In the areas up to level 5, pairs of guards stand on each of the three ways: at the village's end, then about every 650 m, which puts one near every group of the way. Between two posts a third guard walks. They attack any foe within 30 m and beat one of level 5 in two or three blows, so a level of 20 to 25 is enough. Foes near these roads follow for 400 m instead of 100 to 150, so that a chase reaches a post.

A longer chase alone would make the first areas deadlier. The fight's session measured it on 2027-01-01: a hero in full health runs straight away on flat ground from foes 12 m off, 20 runs for each of three classes at levels 1, 3 and 5.

| Who follows                           | What happens                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| One robber (7.5 m/s; the hero runs 9) | All heroes live. He is 43 m behind after 150 m and 85 m after 400 m, and still follows |
| Two wolves at their 11 m/s            | Nobody reaches 325 m. The heroes fall after 124 to 191 m                               |
| Two wolves slowed to 9.5 m/s          | All heroes live to 400 m, the wolves 2 m behind                                        |

Niklas's rule of the same day settles it (D-1580): a hero can sprint at 11.7 m/s while the endurance lasts, a little faster than wolves. The wolves keep their speed. What is left to measure, once the sprint is built, is whether the endurance lasts for the 325 m to the nearest post; if it does not, the posts stand closer. A foe that has neither struck nor been struck for 25 s also gives up, so a hero who sprints far ahead brings nobody to the guard.

After level 5 guards stand only at villages, bridges and crossroads.

**What a guard's kill gives.** Nothing, neither experience nor loot, as in the original. A guard saves a life and is no way to gain levels. The simple rule is that a foe gives nothing once a guard has struck it, whoever strikes last.

## Packages

| Package     | What                                                                            | _Done when_                                                                                                                                                                                               | Who                                                                                         |
| ----------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **WP-3.25** | Guards on the roads of the first areas, posted and walking; longer chases there | A hero of level 1 to 5 who runs from a fair group beside the way reaches a guard alive in nine of ten tries, on the ways of ten seeds; a guard's kill gives nothing                                       | Places: this session. Behavior and look: with the sessions of the fight and the settlements |
| **WP-3.24** | Camps and patrols, with their tents and dens                                    | On ten seeds every area from level 3 to 20 has a camp within ten minutes' run of its way; one group can be drawn without the next; a patrol is at the same place at the same time however one comes to it | Places and routes: this session. Models: to be agreed                                       |
| **WP-3.23** | Experience (P-089), now with the camp bonus                                     | As in P-089; the bonus wears off in about twenty kills and is back after two hours                                                                                                                        | Agreed with the fight's session                                                             |
| **WP-3.26** | A few beasts for the rain forest, from P-055 (agreed by Niklas on 2027-01-01)   | On the first 10 km from Traleth at least a third of the groups are beasts                                                                                                                                 | Bodies and rules: to be agreed                                                              |

After WP-3.22b and WP-3.22c I would take them in the order of the table: guards first, since they make the first evening safer and need only the fight; then camps and patrols; then experience, which needs the camps for its bonus.

The guardians' rounds and the towns' own guards (D-1531) stay with the settlements' session and can use the same walking and posting.

## Risks

- **Frame time.** At most 14 fighters are alive at once, and a camp of six groups with guards near it may pass that. WP-3.22c measures what we can afford.
- **Heroes who run late.** Whoever fights two wolves down to half health and then runs mostly dies. Slopes, trees and water were not measured.
- **Long chases.** A foe that follows for 400 m can wake others on the way. Foes should join only within their usual reach of where the chase began.
- **The road as drawn.** Posts and patrols need the roads' real lines, which WP-3.22c hands over.

## Questions for Niklas

1. **Does a foe give nothing once a guard has struck it?** Both sessions recommend it. If only the last blow counted, a guard could do most of the work for free.
2. **Is the camp bonus only ever a gain?** I recommend it. The original also lowered the experience of a camp hunted over and over.
3. **Guards, then camps and patrols, then experience?** I recommend this order.

## Decision

Niklas, 2027-01-01: yes to all three questions, and to the beasts of WP-3.26 (D-1573 to D-1575). The villages that live (P-092) come before the guards.
