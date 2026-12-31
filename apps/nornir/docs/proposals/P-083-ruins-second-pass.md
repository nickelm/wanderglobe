# P-083: The ruins, a second pass

- Status: done (WP-3.18 and WP-3.19, signed off 2026-12-31)
- Date: 2026-12-30
- Origin: Niklas's walk through WP-3.13 on his own machine, 2026-12-30
- Decision log: D-1497 onward

## Question

WP-3.13 gave the ruins tall walls, soot and moss. Seen from close by they still look built from boxes. Niklas's notes, place by place:

| Where                          | What he saw                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Haelmaed's temple              | the gable is "too blocky", like a billboard of low resolution; white specks on sooty brick look odd; wants a paved temple floor, broken floor in the houses, and drifts of dirt |
| Halacar                        | too evenly black; wants it sooty                                                                                                                                                |
| Lienar Thraeth, the desert     | stones too dark against the sand; later he accepts the bedrock's color, "but maybe we need to weather the stones somewhat so they are not so stark against the surroundings"    |
| Farv                           | wants some walls of even height, as full cover from arrows and spells                                                                                                           |
| Gogrith's villa                | the pool should be lined with stone or tile and hold less grass; "We need more organic ruins (even if I realize this will cost polygons)."                                      |
| Haelmaed, the ground around it | overgrown rather than farmed; dead trees by age; tombstones, some pushed over; perhaps a graveyard as the place of resurrection                                                 |
| Inifoze, a starting village    | wants many small things to find close to where a character starts                                                                                                               |

## What the code has today

A wall is one of three models of six or seven boxes, stretched to the wall's length and height; a gable is one model of thirteen. The stretching is what makes them read as low resolution: a gable 12 m wide and 16 m high has steps of half a meter to four meters. Soot is a threshold on noise that turns stone black within a few centimeters.

## Recommendation

**WP-3.18, masonry, color, floors, cover.**

1. Walls, gables and towers get their outline in code, in cells the size of a stone. A cell stands or has fallen; the edge between the two is broken, with a rough core where the wall is cut open. Rubble and earth lie along the foot. The solids a body meets come from the same cells.
2. Soot lies in patches that fade through gray, differs from wall to wall and covers the stone's grain. Dust, in the color of the ground around, lies at the foot and on what faces up; age and dry land bring more of it.
3. Temples and guild halls keep a paved floor with slabs missing; some houses keep a part of theirs. The villa's pool is lined. No grass grows on what is paved.
4. Some stretches of town wall and some houses keep their walls at an even height of 2.2 m or more.

**WP-3.19, graves and small remains.**

1. A graveyard by each temple, with headstones that lean or lie; its middle is a named place that the game may use for resurrection.
2. Dead trees by the ruin's age, from the engine's tree kit once it has them.
3. More small remains within 2 km of a starting village, one every 300 to 400 m, thinning to today's density at 4 km.

The world track makes the land round a ruin wild: a site says how far, by its age, and the engine keeps its fields away.

## Done when (WP-3.18)

- No wall, gable or tower of a ruin is a stretched model; a gable's steps are the size of its stones.
- What stops a body is within half a meter of what is drawn, at the crest and in the openings.
- A burned ruin shows stone, gray and black in the same view; a dark ruin in sand takes the sand's color at its foot.
- A temple has a floor, a villa a lined pool, and every ruin of more than 20 houses a wall that hides a standing figure.
- The triangles of a large ruin stay under twice today's, and the frame time of the `oldroad` path does not grow by more than a millisecond on the software renderer's scale.
