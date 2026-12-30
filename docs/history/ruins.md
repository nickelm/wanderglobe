# Ruins and mounds in the ground

Package WP-3.8a (P-079, D-1458 to D-1460), history version 12, signed off on 2026-12-30. The history of a world leaves ruined towns and grave mounds behind. Until now they existed only in its record; they now lie in the ground, and a player can walk among them.

![The Ruins of Paenaruth: a ring bank with broken walls on it](images/ruin-paenaruth.webp)

People lived at Paenaruth for 1,460 years, in two spells, and left it 60 years ago because the harvests had failed. The ring is its old bank. Stretches of wall stand on the bank and mark the houses inside. The history says the town was built in sandstone; the stones do not show that yet, as every ruin is drawn in the bridges' stone.

## How it works

The history says what a place was, roughly where it lay, and in what state it is. As the player comes within 11 km, the game looks for level, dry ground near that spot, away from towns, roads and tunnels, and lays the bank, the mound and the stones there. The search depends on nothing the player did before, so a ruin is the same on every visit and from every side. Its stones are drawn from 2.5 km.

![The mound on the Field of Elmaed, with one stone on its top](images/mound-elmaed.webp)

About 300 people fell at Elmaed 493 years ago, and this mound lies over them.

## Result on seed 1983

| Check                                                 | Result                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------- |
| Ruins and mounds laid                                 | 1,160 of 1,166 (1,035 ruins and 131 mounds in the record)   |
| Distance from the recorded place                      | 765 m in the median, 3,000 m at most                        |
| The same ground and stones when laid in another order | 48 of 48 tried                                              |
| A body against a wall                                 | stopped; a gap or a low stretch lets it through             |
| Work to lay one                                       | 0.32 s in the median, 1.2 s at most, spread over the frames |

Six are not laid, because no dry, even ground of their size lies within reach: the Ruins of Dennog Terthon, Gelynnagy and Naumnase, the Field of the Alheck Sea, and both Fields of Aenheem.

## How the stones look

Added on 2026-12-30, after Niklas saw the ruins as gray boxes (D-1465). The walls had no masonry texture, because their models named bare colors where the texture asks for a named stone. They now have it, and three things from the history on top:

- **Their stone.** Paenaruth is of sandstone and Enden of gray stone, as the history says of each.
- **Moss** where the land is damp: on what is turned up and from the ground up the faces, in patches. 543 of the 1,035 ruins have much of it, and those in dry country none.
- **Soot** where the town ended in fire, which is so for 61 ruins. It fades over two thousand years.

Each wall is also darker toward its foot, where less of the sky reaches it. That holds for the wall alone: the ground beside it does not darken yet (P-081).

![The Ruins of Enden, which burned down: soot on the walls, moss on their tops](images/ruin-enden.webp)

![Paenaruth in its sandstone](images/ruin-paenaruth-stone.webp)

## Cost

A frame spends 1.5 ms on laying and then finishes the step it is in. On this machine, which has no graphics card, that came to about 2.5 to 3 ms a frame along the walking benchmark, and only while a site is being laid. The first version could hold a frame for 40 ms; the longest step is now usually under 10 ms. The benchmark path passes no ruin near enough to be drawn, so the cost of drawing the stones is not measured. Paenaruth is one mesh of 11,352 triangles.

## What is left out

- **Ten great mounds** wait for D-1142, which decides on the great works.
- **Old roads** came with WP-3.8b ([report](old-roads.md)).
- **Smaller remains**, villas and aqueducts are proposed in P-080, and shade between houses in P-081.
- Underground sites, mines, canals, walls and monuments wait for later packages (P-060, P-026).

![The Ruins of Codiem in the far south, under snow](images/ruin-codiem.webp)
