# The ruins, a second pass

Package WP-3.18 (P-083, D-1497 to D-1500), 2026-12-31. It answers the notes from the walk through WP-3.13: gables that looked built from boxes, ruins too evenly black, stones too dark for their sand, no floors, and nowhere to hide.

![The temple of Haelmaed: its paved floor, its piers and the burned gable](images/ruin2-haelmaed-floor.webp)

## What changed, note by note

| Place          | The note                                    | Now                                                                                                                                                                                          |
| -------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Haelmaed       | The gable is too blocky                     | Walls, gables and towers are built stone by stone in code. The edge is broken where stones fell, and a door or window keeps its dressed edge                                                 |
| Haelmaed       | Paved floors, with drifts of dirt           | Temples and guild halls keep 30 to 95% of their paving, a third of the houses half as much. Earth has drifted onto it, and no grass grows there                                              |
| Haelmaed       | White specks on sooty brick                 | Soot hides the grain of the stone it covers                                                                                                                                                  |
| Halacar        | Too uniformly black                         | Smoke grays a stone before soot blackens it. Each wall has its own share, a fifth of them hardly any                                                                                         |
| Lienar Thraeth | Too dark for the sand                       | The rock's color stays, with up to 45% of the sand's mixed in. Sand covers the foot of each wall, and the shaded side takes the light that bright ground throws back                         |
| Farv           | Some even walls as full cover               | In a town's ruin, up to three pieces of the wall between two gates stand at an even 2.3 m or more, and one house in fourteen keeps a back wall and a side. Low stretches can still be jumped |
| Gogrith        | A pool lined with stone or tile, less grass | A kerb, sides and a tiled bottom with silt on one side. No grass within 3.6 m of its middle                                                                                                  |

![The pool of the villa of Gogrith](images/ruin2-gogrith-pool.webp)

![Lienar Thraeth from the side the sun does not reach](images/ruin2-lienar.webp)

Most of the darkness of Lienar Thraeth came from the light and not from the rock. The shaded side of a ruin took less light than the shaded side of a house, and none of what bright sand throws back.

![Halacar, burned in 2944](images/ruin2-halacar.webp)

![Farv: a house whose back wall kept its height](images/ruin2-farv-cover.webp)

## How a wall falls

A wall is a grid of cells the size of a stone, 62 by 42 cm, and each stands or has fallen. The drawn mesh follows the edge between the two. The boxes that stop the player come from the same cells, so a line of sight passes through a window where one is drawn. A stone at an arch that only one other holds has fallen as well.

## Cost

A sixth of the ruins and villas of seed 1983, 239 of them, before and after:

| Per ruin                            | Before | After  |
| ----------------------------------- | ------ | ------ |
| Triangles, median                   | 4,900  | 7,500  |
| Triangles, the largest              | 27,700 | 53,500 |
| Triangles, all together             | 1      | 1.73   |
| Boxes for collision, all together   | 1      | 0.42   |
| Time to build the mesh, median      |        | 15 ms  |
| Time to build the mesh, the largest |        | 111 ms |

The mesh is built for at most 1.5 ms a frame, one ruin at a time, so a large ruin takes about 75 frames to appear.
