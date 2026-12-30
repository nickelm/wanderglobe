# Aqueducts

Package WP-3.14 (P-080, D-1493 to D-1496), 2026-12-30. Large towns of the past had water brought from the hills. Seed 1983 keeps 78 of their aqueducts, of which 40 still carry water and 38 are ruins.

![The Aqueduct of Dinog, dry since the year 2193, where it crossed a river in two rows of arches](images/aqueduct-dinog.webp)

The Aqueduct of Dinog was finished in 2061, after six years of work. It lasted 132 years. The record says that farmers had bored so many holes in it that nothing was left for the town.

## How it works

The history decides which town gets an aqueduct, who orders it and why. A town needs at least 2,600 people and hills nearby; it is likelier away from a river, and likelier still in the thirty years after a siege, a drought, a famine or a plague. An aqueduct then ends by age, by an army that cuts it, or with its town. A town that still has its people may mend it.

The history does not know where the spring is, since it sees the land only to a few kilometers. The game finds the line when a player comes near. It starts at the town's edge and climbs 2 m with every kilometer, looking for ground that needs neither very tall arches nor deep digging, until it meets a hillside. There it puts the spring. Over a valley the channel stands on arches, near the ground on a wall, and in a hill it runs in a covered trench with a shaft about every 70 m.

![The Aqueduct of Meiga, in use since 1888: three rows of arches over its river](images/aqueduct-meiga.webp)

![Two wide arches of the Aqueduct of Resolm let roads through](images/aqueduct-resolm-road.webp)

A dry aqueduct loses its arches a few at a time. What is left depends on its state: seven eighths of one that still stands, a fifth of a buried one.

## Is it seen from 3 km?

![The Aqueduct of Akewodan from 3 km, a walker's eye](images/aqueduct-akewodan-3km.webp)

Akewodan's aqueduct has been a ruin for nineteen centuries. In open country its arches break the line of the hills at 3 km. Stones of an aqueduct are drawn from 6 km. For 76 of the 78 a spot 3 km away has a free line of sight over the land to the tallest arch. That test leaves out trees, and from inside a wood nothing is seen.

## Result on seed 1983

| Check                                            | Result                                                      |
| ------------------------------------------------ | ----------------------------------------------------------- |
| Aqueducts laid on the world's own ground         | 78 of 78                                                    |
| Channel falls all the way from spring to town    | 78 of 78                                                    |
| Length, first stone above the ground to the last | 4.3 km in the median, 2.0 to 6.6 km                         |
| Tallest arch above the ground                    | 23 m in the median, 11 to 45 m                              |
| Rows of arches                                   | one in 38, two in 36, three in 4                            |
| Work to find a line                              | 0.1 s, spread over the frames in steps of 4 to 12 ms        |
| Triangles of a whole aqueduct                    | 55,000 in the median, 132,000 at most (a scene has 770,000) |
| Towns, realms and names of the world             | the same as before                                          |

On worlds 1 to 25 a history has 47 to 88 aqueducts, 65 on average, and half of them still run. All that was asked of those worlds before still holds, with the one miss known from WP-3.11 (world 25).

## Cost

The benchmark ride along the old road passes the Aqueduct of Roher Carthin, 300 m away at the nearest. It ran once with the aqueducts and twice without, on a machine without a graphics card, with forest and grass switched off.

| Per frame                     | Without        | With     |
| ----------------------------- | -------------- | -------- |
| Time to draw, median          | 778 and 839 ms | 885 ms   |
| Time to draw, mean            | 923 and 940 ms | 1,017 ms |
| Draw calls, median            | 43             | 57       |
| Triangles, median             | 720,000        | 832,000  |
| Game code for all sites, mean | 0.8 and 0.9 ms | 1.1 ms   |

Drawing takes about 9% longer near an aqueduct, while the two equal runs differ by 2% in the mean and 8% in the median. What that means on a real graphics card is unmeasured; `?bench=oldroad` shows it.

An aqueduct is laid as the player comes near, and then takes its turn among the ruins within 11 km. After a jump across the world it can therefore appear some seconds late. Somebody who rides there should not notice, since the work begins kilometers ahead.

## What is left out

- **Low walls at roads.** Where a road crosses a stretch that is lower than 7.5 m, the wall is left open and the water has no visible way over. Three of the 40 in use have such a gap longer than 30 m.
- **The town's end.** The aqueduct stops at a tower at the edge of the town. It does not know the streets, and no fountain in the town shows its water.
- **Other things in its way.** A small remain or a villa may stand in the line.
- **No water** is drawn in the channel, which has a cover.
