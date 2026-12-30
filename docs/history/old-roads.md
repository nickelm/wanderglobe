# Old roads

Package WP-3.8b (P-079, D-1461 to D-1464), built on 2026-12-30. The history of a world leaves roads that nobody keeps up: a town died, a realm fell, and the traffic went another way. A player can now find such a road and follow it from a ruin to the next place it led to.

![The Old Buaugre Road where it reaches the gate of the Ruins of Roher Thaeth](images/old-road-gate.webp)

The Old Buaugre Road once led to Roher Thaeth. The town is a ruin now, and the road still ends at its gate.

## How it works

The history knows only the places a road joined. The engine finds the line between them when the player comes near, with the method it uses for cart tracks: round lakes, away from the steepest ground, through rivers at fords. It works in pieces of about 8 km, and a piece depends on nothing the player did before, so a road is the same from either end. Where two old roads run together, they are one road until they part.

The state of the road decides what is left of it, a stretch of about 220 m at a time. A road that still stands kept every stretch, and a buried one a third of them. Stones are missing in patches, grass grows between the others, and kerbstones and a milestone about every kilometer stand at the side.

![The same road in the wood south of the ruin](images/old-road-wood.webp)

In a wood the road is a narrow lane, since nobody has kept the young trees off its edge.

## Can the eye follow it?

The hard case is a stretch where nothing of the paving is left. A real road would be gone there. We keep a strip of short grass instead, as wide as the road was, with a stone at its edge about every 70 m (D-1463). The picture below shows the longest lost stretch on one piece of an overgrown road near the Ruins of Laragnath, from a walker's height.

![A lost stretch near the Ruins of Laragnath: no paving, a lane of short grass](images/old-road-lost.webp)

From 30 m up the line shows far ahead.

![An old road west of the Ruins of Laragnath, from 30 m](images/old-road-grass.webp)

## Result on seed 1983

| Check                                 | Result                                                              |
| ------------------------------------- | ------------------------------------------------------------------- |
| Old roads with a line                 | 189 of 194; the other five have no way over land                    |
| Length                                | 5,255 km as the crow flies, in 705 pieces                           |
| Pieces laid without fail              | 100 of 100 in a sample, 1.07 times their straight length on average |
| Steepest place of a piece             | 11% in the median, 31% at the 90th percentile                       |
| Joints between pieces, on three roads | 11 of 11 meet exactly                                               |
| Ends at a ruin                        | at the ruin's gate, in the pictures and in the app                  |

## Cost

We walked the last 860 m of the Old Buaugre Road three times on a machine without a graphics card, once with the road and twice without it, with trees and grass switched off so that the road is a larger share of the picture.

| Walk          | Graphics, mean | Graphics, median | Game code, mean |
| ------------- | -------------- | ---------------- | --------------- |
| without       | 902 ms         | 740 ms           | 35.2 ms         |
| without       | 911 ms         | 759 ms           | 39.3 ms         |
| with the road | 946 ms         | 799 ms           | 35.3 ms         |

The road costs about 4% of the graphics time in the mean and 7% in the median; the two walks without it differ by 1% and 3%. The game code shows no difference. A real graphics card has not been measured, so "within the same frame time" is shown for the game code and is still open for the graphics. The walk is kept as the benchmark path `oldroad`: opening the game with `?bench=oldroad` measures it.

A piece takes about half a second to lay, in workers. When the view takes a set of new pieces, setting out their paving and stones holds the page for about 3 ms a piece.

## What is left out

- **Broken bridges.** An old road fords every river (D-1464).
- **The map** does not show old roads. A player finds them on foot, and no quest or journey is planned along one (D-1461).
- **Very steep ground.** Paving fades out on slopes over 37°. One piece in the hundred we measured crosses a mountainside too steep to walk, and there the road is lost for a while.
- **Milestones without names.** They are plain stones; writing on them would need a text on a model.
