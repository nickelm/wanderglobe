# Small remains of the past

Package WP-3.12 (P-080, D-1478 to D-1480), 2026-12-30. The history of seed 1983 keeps 1,035 ruined towns, which leaves most walks without a sign that anyone was ever there. Now the land between them shows it too: the footings of a farm, a ring of stones, a gable that stands alone in a field.

![The footings of a farm in a meadow by the wood](images/remains-farm.webp)

## How it works

The history counts how many people lived in each of the world's 1,565 districts, every 25 years for three thousand years. From those counts comes a small table: who lived there, from when to when, and how much they left. The game lays a grid of 800 m cells over the globe and draws for each cell, from the seed and the table, whether something stands in it, what it is, and in which year it was left. It does so only for the cells within 2.2 km of the player. About 1.2 million places follow from a table of 130 KB, and each is the same on every visit.

A place then looks for dry, even and open ground within 160 m, away from towns, roads and the larger ruins. Its state follows from its age and the climate, its stone and moss from the land it lies in.

## What there is

| Who left it | Kinds                                                                   |
| ----------- | ----------------------------------------------------------------------- |
| Everybody   | farm footings, well, sheepfold, wayside shrine, lone gable, burned hall |
| The English | field walls, watchtower, fort                                           |
| The Norse   | longhouse footings, stone ship, rune stone                              |
| The Celts   | ring fort, stone circle, passage grave                                  |

These follow the people who lived there at the time, so a rune stone in a Celtic valley says that the Norse were there first. Tall things are rare among the old ones: a gable or a tower seldom outlives a thousand years, while footings, stones and banks do.

![A hall that burned](images/remains-burned-hall.webp)

![A lone gable](images/remains-gable.webp)

![A watchtower in dry country](images/remains-watchtower.webp)

![The footings of a longhouse, its sides bowed like a ship's](images/remains-longhouse.webp)

![A stone circle](images/remains-stone-circle.webp)

![A fort in dry country, its bank still whole](images/remains-fort.webp)

![A ring fort on a heath, with the footings of its hut](images/remains-ring-fort.webp)

![A passage grave: a low mound, its kerb and the two stones of its door](images/remains-passage-grave.webp)

## Result on seed 1983

| Check                                                                  | Result                            |
| ---------------------------------------------------------------------- | --------------------------------- |
| Remains within 300 m of a 5 km walk, districts settled for 1,000 years | 3.4 on average                    |
| Such walks that pass at least two                                      | 84%                               |
| The same where many people lived (two thirds of those districts)       | 4.1 on average; 96% pass two      |
| Districts where nobody ever lived                                      | none                              |
| Places tried on the world's own ground                                 | 66, of which 28 lay in water      |
| Refused on dry land                                                    | none                              |
| Work to lay one                                                        | 18 ms on average (a town: 320 ms) |

The plan asked that every walk through land settled for 1,000 years pass two. One walk in six does not, mostly in thinly peopled country, such as deserts where a few herders lived for two thousand years. I kept that, because it is what the history says.

## Cost

The benchmark walk passes eight remains, the nearest at 132 m. It ran twice with them and twice without, on a machine without a graphics card.

| Per frame, two runs each      | Without        | With           |
| ----------------------------- | -------------- | -------------- |
| Time to draw, median          | 637 and 676 ms | 685 and 699 ms |
| Time to draw, mean            | 736 and 794 ms | 806 and 853 ms |
| Game code for all sites, mean | 3.5 and 4.2 ms | 2.6 and 2.9 ms |
| Triangles, median             | 769,000        | 784,000        |

Drawing takes about 5% longer in the median and 8% in the mean, while two equal runs differ by 2% to 8%. The game code shows no extra cost. That the frame time stays within today's is therefore shown for the game code only; drawing still has to be measured on a real graphics card.

## What is left out

- **Names and stories.** A small remain has a people and a year, but no name and no event. The finds of WP-3.15 can use both.
- **Old roads** do not know the remains, so once in a while a wall may stand on one.
- **Trees** grow inside the remains in a wood, as they do in the larger ruins. A fort in a dense forest is easy to miss.
- **Villas** and tall ruins come with WP-3.13, aqueducts with WP-3.14.
