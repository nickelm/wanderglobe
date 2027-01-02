# The settlement kit

Scripts that build the parts of a style pack's houses, fences and walls: `kit/parts/*.py` in, `assets/kits/<kit>.kit` and `src/data/settlements/<kit>.kit.json` out (P-065). There are three kits, `medieval-north`, `earthen-courts` (P-069, [below](#the-earthen-kit)) and `raised-timber` (P-069, [below](#the-raised-timber-kit)); what follows describes the northern one, and its conventions hold for all. Every shape is our own, made here from beams, sheets and stones with seeded wobble. Nothing is downloaded, and nothing imitates another work. No runes, no readable signs, no crosses, no real emblems.

The look in one line: low timber houses that have settled into the ground, under roofs too big for them.

## Running it

Blender 5.3.1 is used as a Python module (`pip install bpy`); a Blender binary works too (`blender -b -P build.py -- <options>`). From the engine's folder:

| What                                                     | Command                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The whole kit into the repository                        | `python tools/settlementKit/build.py`                                                |
| The earthen kit                                          | add `--kit earthen-courts`                                                           |
| The raised-timber kit                                    | add `--kit raised-timber`                                                            |
| Look at some parts or a family, writing nothing          | `python tools/settlementKit/build.py --only door-basket,bases --sheet /tmp/s`        |
| All three LODs side by side, and black shapes on the sky | add `--lods`, `--silhouette`                                                         |
| The engine's own material textures in the pictures       | once `node tools/settlementKit/tones.mjs /tmp/tones`, then add `--tones /tmp/tones`  |
| The kit into another folder                              | add `--out /tmp/kit`                                                                 |
| A cottage and a shop, assembled and bent                 | `python tools/settlementKit/assemble.py --out /tmp/a --views street,gable,eave,foot` |

Two builds give the same bytes: random numbers come from `b.rng(key)` and `b.noise(key, …)`, seeded by the part's id, and the files are written by `kit/export.py` and not by Blender's exporter.

The files are packed (`write_packed`; `src/render/common/kit/kitPacked.ts` reads them): whole numbers as differences, sorted by byte and compressed, which is exact and a seventh to a ninth of a GLB's size. `--glb <file>` also writes the kit as one GLB, to look at in any viewer. Parts that only one people builds with go to a file of their own, `<kit>.<people>.kit` (`FILES` in `kit/parts/__init__.py`), and a pack names the files it needs (`kitFiles` in its `houses.json`). Put a new part there if one people alone uses it; a test grows settlements of each and fails if one needs another's file. Blender is used for ray casts (occlusion) and for the pictures. A build prints triangles against budget and a `!` line for each broken convention.

`--only` skips a family whose file does not import and reports it, so several authors can work at once. The full build stops on the first error.

## Conventions

- **Frame**, in meters: +x along the wall, left to right seen from outside; +y up; +z outward. `kitManifest.ts` has the origins.
- **Walls, plinths and corners share one line.** z = 0 is the edge of the house's footprint, for the wall bay and the plinth bay under it alike. Boards and plaster lie on it, timbers stand up to 6 cm proud, plinth stones up to 14 cm, door frames 20 to 26 cm, window frames 12 to 21 cm.
- **Corner parts** (`corner-post`, `plinth-corner`) stand in an outer corner of the footprint: the corner is x = z = 0 and the walls run to −x and −z. Quarter turns about y serve all four corners.
- **No part needs mirroring.** Verges are the same on both sides, and a ridge end turns half round.
- **Joints.** Bays are 2.4 m and may be stretched in x by 0.8 to 1.25, walls in y by 0.8 to 1.5, plinths in y to the drop. Wobble is multiplied by `b.joint(x)`, which is 0 at the joints. A framed bay carries its post on its _left_ joint; the corner post or the next bay closes the right.
- **Bending.** The game bends whole houses, so a shell part is cut every 0.6 m in x at LOD 0 and every 1.2 m at LOD 1. The build checks this.
- **Nothing visible is thinner than 5 cm** at LOD 0.
- **Normals** are smooth below a crease angle, by area: about 50° on hewn timber, 60° on stone, 70° or more on straw. A folded quad shades as one face.
- **LODs** are three meshes, `<id>_lod0` to `_lod2`, whose bounds agree within 5 cm, save for backs and undersides that a lower one leaves out. Lower LODs are scaled to LOD 0's mean brightness per slot. The game draws a house beyond about 140 m as a shell of its own, so LOD 2 mostly serves props.
- **Budgets** are triangles per LOD in the `@part` line; up to 1.5 times passes.

### Color

`COLOR_0` is linear, 8 bits, and holds occlusion, wear and small variation round a neutral **0.8** (`NEUTRAL`). The engine draws `tint × color / 0.8 × material texture`. Do not paint colors: only small warm or cool shifts (a few percent) and tones from about 0.3 to 1.25. The gradient from a house's foot to its ridge is the engine's.

**Panes** (`pane`) carry the light of an oiled hide window in the same byte, from 0.29 at the sill to 0.96 at the head, with almost no occlusion. The tint is the color of the bright head: about `#CDB07C`.

### Texture coordinates

UVs are in meters. **v runs up** the face or the slope and is stored that way: `export.py` does not flip it, and a loader must not either.

- **Timber** (`post`, `board`, `paint`): u runs _along the grain_, whatever way the timber stands. Each beam or board lies on one painted board, whose 0.2 m row it fills: use `b.plank(key, length)`, which also avoids the painted butt joints.
- **Stone**: the painted courses are 0.3 m high. Lay modeled courses on the same 0.3 m, and take the vertical joints from `painted_blocks(row)`; or give a big stone a whole painted block (`painted_block`, `stones(whole=True)`).
- **Thatch**: v restarts on every strip with four painted courses to a strip; `V(s)` in `thatch.py`.
- **Shingle, turf**: u = x + 1.2, v = meters up the slope from the strip's lower edge; shakes come in rows of 0.2 m.

## The roof recipe

The **reference plane** of a slope passes through the wall's top outer edge (z = 0 of the wall, y = wall top) at the roof's pitch θ: thatch 50°, shingle and slate 46°, turf 36°. The two planes meet on the **reference ridge**, half the span × tan θ above the wall tops. Strips lie on the plane (y = 0) and are T thick over it: thatch 0.35, turf 0.30, shingle 0.12.

```
        ridge (origin on the reference ridge)
      field  n strips of 1.2 m, scaled along the slope to fit
    eave     1.2 m, never scaled much; its `wall` anchor lies on the wall's top edge
```

Along the slope, with q measured up from the wall line:

1. **Eave strip**: origin at q = −`drop`, where `drop` = −`anchors.wall[2]` (0.94 m for thatch). It covers q from −drop to 1.2 − drop. Its lowest 1.08 m curls up by 20° (the bell-cast), so a thatch eave reaches 0.75 m out and its drip hangs 0.6 m under the wall top.
2. **Field strips**: the rest, L − (1.2 − drop) with L = half span / cos θ, in n = round(rest / 1.2) strips, each scaled along the slope by rest / n / 1.2 (keep it within 0.75 to 1.3). Strip i starts at q = 1.2 − drop + i × step.
3. **Laps are built in.** Every strip hangs a lip 4.5 cm down over the strip below, 6 to 9 cm above its straw, and runs 9 cm on under the lip above. Lay strips edge to edge and do nothing else.
4. **Across the slope** the roof runs from verge line to verge line: the length of the house plus the gable overhang on both sides (0.6 m). Divide it into round(run / 2.4) columns stretched to fit; they need not line up with the wall bays.
5. **Verges** stand with x = 0 _on_ the verge line, one beside each strip, scaled along the slope with it: `*-verge-foot` beside the eave strip, `*-verge` beside each field strip. The roll reaches 0.21 m past the line. The underside of the field and eave strips is the overhang's soffit.
6. **Ridge**: `*-ridge` bays along the reference ridge, x along it. For thatch they fill the run between the verge lines less 0.4 m at each end, and a `*-ridge-end` closes each end, its x = 0 on the verge line and +x outward. Where a pack has no `-ridge-end` the bays run from verge line to verge line and close themselves.
7. **Gable**: `gable-field`, its origin on the wall top in the middle of the gable wall, scaled in x by width / 6 and in y by rise / 3.6. Its boards run 5 cm past the reference planes into the roof.
8. **A lower roof that meets a higher one** just runs into it. **Chimneys** have y = 0 on the reference ridge and 1.5 m of buried shaft.

A shingle roof follows the same recipe with its own `drop` in the manifest; slate is the shingle parts with a slate tint.

## Openings

Doors and windows are **proud frames over a solid wall**: no bay has a hole. The leaf stands 7.8 cm and the panes 4.5 cm out, clear of a bay's sill beam and boards. Place them at z = 0 on the wall line, a door at y = 0 of the floor, a window with its sill 0.9 m up. Every wall bay keeps |x| < 0.55 free of posts and braces between y = 0.8 and 2.05, so the middle of a bay always takes a small window. A door may cover braces: its frame stands over them. Raised stones stay under 6 cm, lower than a leaf, and each lies on a whole painted block (`rubble`, `proud_stones`, `block_on`): a stone that crosses the painted joints looks stuck on.

The one exception is the inn's enterable door: `wall-open-bay` has a true opening of 1.9 × 3.35 m with finished reveals 0.3 m deep, and `door-great` is made so that its leaves can be left out (`door-great` closed; `door-great-open` is the frame alone with its leaves turned in).

## Writing a part

```python
from ..lib import BAY, part, solid, span

@part("fence-rail", "prop", (BAY, 1.0, 0.16), (80, 24, 4), tile=True, ground=0.0, pose="ground",
      solids=[solid((0, 0.5, 0), (BAY / 2, 0.5, 0.08))])
def fence_rail(b):
    for y in (0.4, 0.82):
        b.beam((-BAY / 2, y, 0), (BAY / 2, y, 0), 0.09, 0.13, "board", wobble=0.02, segs=b.segs(BAY))
```

The function runs once per LOD; `b.lod`, `b.pick(a, b, c)` and `b.segs(length)` say how much to draw. `b.beam` (a chamfered timber), `b.rib` (a timber proud of a wall), `b.grid` (any sheet of points; the workhorse), `b.sweep`, `b.stones`, `b.lathe`, `b.box` and `b.poly` add _islands_; `with b.at(pos, rx, ry, rz)` moves what is inside. `basket_arch` and `segment_arch` give the arches. `tile=True` keeps the occlusion even across joints; `ground=0.0` darkens the foot. Leave out faces that a wall or the ground hides.

Then look at it: `build.py --only <id> --sheet … --tones … --lods`. Is it readable as a black shape? Is it chunky beside the gray figure of 1.8 m? Does one thing in it lean, bulge or stand out of line?

## Parts

Ids are kebab-case and shared with `src/world/settlements/grown/grammarParts.ts`, which gives sizes. Budgets are LOD 0 / 1 / 2.

### Group A: walls, bases, roofs

| Module          | Part                | Size (m)          | Budget     | Notes                                                                                       |
| --------------- | ------------------- | ----------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `bases`         | plinth-bay          | 2.4 × 0.6 × 0.45  | 60/12/4    |                                                                                             |
| `bases`         | plinth-corner       | 0.6 × 0.6 × 0.6   | 48/14/6    |                                                                                             |
| `walls_bases`   | plinth-tall-bay     | 2.4 × 2.4 × 0.5   | 110/20/4   | exposed lower story; tiles upward                                                           |
| `walls_bases`   | undercroft-door-bay | 2.4 × 2.4 × 0.6   | 190/50/8   | the same with a low arched door                                                             |
| `walls`         | wall-board-bay      | 2.4 × 2.5 × 0.22  | 70/12/2    |                                                                                             |
| `walls`         | wall-plaster-bay    | 2.4 × 2.5 × 0.22  | 90/18/2    | two bent blades: the kit's own figure                                                       |
| `walls_bays`    | wall-log-bay        | 2.4 × 2.5 × 0.3   | 110/14/2   | round logs, slot `board`; ends flush                                                        |
| `walls_bays`    | wall-stone-bay      | 2.4 × 2.5 × 0.4   | 110/18/4   | rubble, few stones modeled                                                                  |
| `walls_bays`    | wall-half-bay       | 1.2 × 2.5 × 0.22  | 44/8/2     | boards                                                                                      |
| `walls_bays`    | wall-upper-bay      | 2.4 × 2.2 × 0.22  | 90/16/2    | plaster, a lighter frame than below                                                         |
| `walls_bays`    | wall-open-bay       | 2.4 × 3.7 × 0.3   | 130/30/8   | true opening 1.9 × 3.35                                                                     |
| `walls`         | corner-post         | 0.32 × 2.5 × 0.32 | 40/12/4    |                                                                                             |
| `walls_bays`    | jetty-beam-bay      | 2.4 × 0.35 × 0.55 | 70/16/4    | beam ends under an upper story; y = 0 at its underside, z from the lower wall line outward  |
| `walls_bays`    | bracket-carved      | 0.2 × 0.7 × 0.5   | 44/12/4    |                                                                                             |
| `walls`         | gable-field         | 6 × 3.6 × 0.22    | 130/30/4   |                                                                                             |
| `walls_bays`    | gable-wave-board    | 1.2 of slope      | 48/12/4    | carved in one long wave; lies on the verge line as a verge does, below the roll             |
| `walls_drum`    | bay-drum            | 7.2 × 3.7 × 3.6   | 450/110/28 | half round, open to −z; origin at the round's center on the wall line                       |
| `thatch`        | thatch-eave         | 2.4 × 1.2         | 110/22/4   |                                                                                             |
| `thatch`        | thatch-field        | 2.4 × 1.2         | 70/10/2    |                                                                                             |
| `thatch`        | thatch-ridge        | 2.4               | 90/18/4    |                                                                                             |
| `thatch`        | thatch-ridge-end    | 0.66              | 90/26/8    |                                                                                             |
| `thatch`        | thatch-verge        | 0.42 × 1.2        | 90/18/4    |                                                                                             |
| `thatch`        | thatch-verge-foot   | 0.42 × 1.2        | 110/24/6   |                                                                                             |
| `roofs_cone`    | thatch-hip-cone     | r 4.4 × 4.2       | 360/90/24  | half cone over `bay-drum`, eave as `thatch-eave`; origin at the drum's center, y = wall top |
| `roofs_shingle` | shingle-eave        | 2.4 × 1.2         | 90/14/4    | bell-cast gentler (10°); anchor `wall`                                                      |
| `roofs_shingle` | shingle-field       | 2.4 × 1.2         | 60/8/2     | also slate                                                                                  |
| `roofs_shingle` | shingle-ridge       | 2.4               | 60/12/4    | two boards and pegs; closes its own ends                                                    |
| `roofs_shingle` | shingle-verge       | 0.3 × 1.2         | 70/14/4    | barge board, slot `board`                                                                   |
| `roofs_shingle` | shingle-verge-foot  | 0.3 × 1.2         | 70/14/4    | anchor `wall`                                                                               |
| `roofs_turf`    | turf-eave           | 2.4 × 1.2         | 110/20/4   | a birch log holds the sods; anchor `wall`                                                   |
| `roofs_turf`    | turf-field          | 2.4 × 1.2         | 60/8/2     |                                                                                             |
| `roofs_turf`    | turf-ridge          | 2.4               | 60/12/4    | a soft hump; closes its own ends                                                            |
| `roofs_turf`    | turf-verge          | 0.36 × 1.2        | 80/16/4    | edge log, slot `post`                                                                       |
| `roofs_turf`    | turf-verge-foot     | 0.36 × 1.2        | 80/16/4    | anchor `wall`                                                                               |
| `roofs_dormers` | dormer-gabled       | 1.6 × 1.8 × 1.9   | 260/64/14  | stands upright on the slope; origin at its sill's middle, goes 1.9 m back into the roof     |
| `roofs_dormers` | dormer-eyebrow      | 2.4 × 0.9 × 1.4   | 240/60/12  | the thatch swells over a low window                                                         |
| `roofs_dormers` | lean-to-bay         | 2.4 × 2.2 × 2.4   | 220/54/12  | open front on posts, own roof; from the wall line outward                                   |

### Group B: openings and attachments

| Module             | Part              | Size (m)           | Budget        | Notes                                                                                                                                                                                                                                                                                           |
| ------------------ | ----------------- | ------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doors`            | door-basket       | 1.66 × 2.4 × 0.35  | 220/50/6      | opening 1.1 × 2.1; anchor `lamp`                                                                                                                                                                                                                                                                |
| `openings_doors`   | door-great        | 2.5 × 3.65 × 0.5   | 420/100/10    | two leaves, opening 1.9 × 3.35                                                                                                                                                                                                                                                                  |
| `openings_doors`   | door-great-open   | 2.5 × 3.65 × 0.5   | 420/100/10    | the same frame, leaves turned in against the reveals                                                                                                                                                                                                                                            |
| `openings_doors`   | door-barn         | 2.8 × 2.6 × 0.3    | 200/44/6      | opening 2.4 × 2.4                                                                                                                                                                                                                                                                               |
| `openings_doors`   | door-plain        | 1.1 × 2.0 × 0.2    | 90/20/4       | opening 0.9 × 1.9, slot `board`                                                                                                                                                                                                                                                                 |
| `windows`          | window-small      | 0.9 × 0.9 × 0.25   | 120/26/4      |                                                                                                                                                                                                                                                                                                 |
| `openings_windows` | window-shuttered  | 1.7 × 1.1 × 0.3    | 190/40/6      | shutters slot `paint`                                                                                                                                                                                                                                                                           |
| `openings_windows` | window-row        | 2.3 × 1.2 × 0.3    | 260/60/6      | three lights under one lintel                                                                                                                                                                                                                                                                   |
| `attach_porches`   | porch-small       | 2.0 × 2.6 × 1.4    | 280/70/16     | from the wall line outward; clears `door-basket`                                                                                                                                                                                                                                                |
| `attach_porches`   | porch-wide        | 4.8 × 3.9 × 2.2    | 520/130/28    | clears `door-great`; bench; anchors `lamp`, `lamp2`                                                                                                                                                                                                                                             |
| `attach_porches`   | stoop-steps       | 1.6 × 0.4 × 0.7    | 48/20/6       | two risers; solids of kind `step`                                                                                                                                                                                                                                                               |
| `attach_porches`   | stair-outside     | 1.2 × 3.3 × 4.0    | 340/90/16     | timber, rises 2.4 m along −x to +x                                                                                                                                                                                                                                                              |
| `attach_norse`     | entry-gabled      | 2.7 × 3.9 × 3.1    | 400/110/36    | a gabled box round a door, breaks low eaves; anchors `door` (its face), `lamp`                                                                                                                                                                                                                  |
| `attach_norse`     | entry-carved      | 4.3 × 6.1 × 4.3    | 1500/260/60   | the hall's, clears `door-great`; ears of wheat cut in its posts; anchors `door`, `lamp`, `lamp2`                                                                                                                                                                                                |
| `attach_norse`     | smoke-hood        | 1.6 × 1.6 × 1.3    | 190/70/30     | a little roof over an opening in the ridge; anchor `smoke`                                                                                                                                                                                                                                      |
| `attach_norse`     | post-raking       | 0.2 × 1.6 × 0.95   | 32/12/4       | leans on a wall from outside; origin at the wall line, its foot at +z                                                                                                                                                                                                                           |
| `attach_norse`     | barge-board       | 0.08 × 0.4 × 1.2   | 24/12/8       | a plain board outside the verge; lies on the slope as a verge does                                                                                                                                                                                                                              |
| `attach_norse`     | barge-horn        | 0.08 × 0.4 × 1.1   | 40/16/12      | its end over the ridge, where it crosses the other; drawn in to a slim end, cut plumb                                                                                                                                                                                                           |
| `greens`           | pavilion-round    | 6.8 × 6.9 × 6.8    | 1900/480/110  | a round roof on seven posts over a stone floor; anchor `lamp`                                                                                                                                                                                                                                   |
| `greens`           | pavilion-long     | 12.4 × 7.6 × 7.4   | 2600/700/150  | the meeting hall, the same roof drawn out; anchors `lamp`, `lamp2`                                                                                                                                                                                                                              |
| `greens`           | spire-tower       | 5 × 21.5 × 5       | 1900/520/110  | a slender tower with an open lookout and a pointed cap; anchors `door`, `lamp`                                                                                                                                                                                                                  |
| `greens`           | bank-tower        | 5.6 × 13 × 5.6     | 1700/460/110  | the same, low and broad, for the bank; anchors `door`, `lamp`                                                                                                                                                                                                                                   |
| `greens`           | stone-tall        | 1.2 × 2.9 × 0.8    | 70/30/14      | plain, uncut; no script                                                                                                                                                                                                                                                                         |
| `greens`           | stone-broad       | 1.6 × 2.1 × 0.8    | 70/30/14      | the same                                                                                                                                                                                                                                                                                        |
| `greens`           | stone-low         | 1.3 × 1.2 × 0.8    | 70/30/14      | the same                                                                                                                                                                                                                                                                                        |
| `greens`           | post-carved       | 0.7 × 3.6 × 0.7    | 330/110/14    | a winding band by our own rule                                                                                                                                                                                                                                                                  |
| `greens`           | lamp-bough        | 0.6 × 3 × 1.2      | 300/80/16     | a bent bough with a pale globe; anchor `lamp`                                                                                                                                                                                                                                                   |
| `greens`           | lamp-hung         | 0.4 × 1.4 × 0.4    | 150/24/12     | a globe on a cord, hung from its origin; anchor `lamp`                                                                                                                                                                                                                                          |
| `greens`           | lamp-bracket      | 0.4 × 0.75 × 0.55  | 190/40/10     | the globe on a crooked arm, by a door; anchor `lamp`                                                                                                                                                                                                                                            |
| `greens`           | lamp-ridge        | 0.8 × 1.4 × 0.8    | 150/40/14     | the guild hall’s ridge lantern with a pale pane; anchor `lamp`                                                                                                                                                                                                                                  |
| `greens`           | end-wattle        | 7.6 × 2.6 × 3.9    | 900/80/20     | an oval house’s half-round end of wattle, daub and posts, drawn out to the house’s width; `thatch-hip-cone` lies over it                                                                                                                                                                        |
| `greens`           | end-stone         | 7.6 × 2.6 × 3.9    | 500/60/20     | the same end of rubble stone                                                                                                                                                                                                                                                                    |
| `greens`           | wall-wattle-bay   | 2.4 × 2.5 × 0.22   | 300/24/2      | daub over wattle, bare in places; tiles; bends with the wall                                                                                                                                                                                                                                    |
| `greens`           | ivy-wall          | 2.2 × 2.6 × 0.3    | 230/60/10     | hangs on a wall from outside                                                                                                                                                                                                                                                                    |
| `greens`           | bank-bay          | 7.2 × 3.5 × 3.9    | 900/110/24    | a turf bank with a hedge on its crest; tiles                                                                                                                                                                                                                                                    |
| `greens`           | bank-end          | 3.6 × 3.4 × 3.9    | 420/90/24     | its end at a gate or a breach                                                                                                                                                                                                                                                                   |
| `greens`           | bank-gate         | 10.1 × 10.6 × 4.6  | 2400/620/150  | two timber towers and a gate, clear 3.6 × 4.2; anchors `door`, `lamp`, `lamp2`                                                                                                                                                                                                                  |
| `guardians`        | guardian-tree     | 8.2 × 11.9 × 7.7   | 5200/1100/220 | the Celtic guardian at rest: three roots in one bole, two boughs, a light in the hollow; anchor `lamp`                                                                                                                                                                                          |
| `guardians`        | guardian-mason    | 7.2 × 7.8 × 6.6    | 3500/1600/700 | the Norse guardian at rest: a seated giant as a heap of boulders, turf and two pines on him, his maul beside him                                                                                                                                                                                |
| `guardians`        | guardian-hound    | 5.0 × 5.1 × 7.8    | 3600/1500/550 | the English guardian at rest: a great hound as a worn carving on a rough slab, its head broad, its ears pricked                                                                                                                                                                                 |
| `temples`          | temple-long       | 14.0 × 11.8 × 24.4 | 5940/1980/412 | the Norse temple, outside: three roofs of shingle and turf over each other, the top one open, on a stone foot; a stoop under a porch; anchor `door`; `opening` 2.5 × 3.35; `roofs`, its slabs for what meets them                                                                               |
| `temples`          | temple-long-room  | 11.2 × 9.4 × 20.0  | 4846/2058/452 | its inside: floor, posts, walls, eight beds; anchors `sign`, `healer-0`, `healer-1` (each with `-to`, what they look at), `lamp-0` to `-3`                                                                                                                                                      |
| `temples`          | temple-crown      | 19.0 × 13.6 × 20.5 | 4380/1609/176 | the English temple, outside: eight walls of stone with buttresses, a roof with an open crown; the same anchor; `opening` 2.6 × 3.3                                                                                                                                                              |
| `temples`          | temple-crown-room | 15.2 × 10.4 × 15.2 | 4307/2193/396 | its inside; the same anchors                                                                                                                                                                                                                                                                    |
| `temple_grove`     | temple-grove      | 19.0 × 17.5 × 20.5 | 6715/2711/543 | the Celtic temple, outside: thatch on a round wall, six trees out of its open roof, whose boughs are its own and whose leaves are the forest’s: `masses` in the manifest; the same anchors; `opening` 2.6 × 3.3; `roofs`                                                                        |
| `temple_grove`     | temple-grove-room | 15.4 × 9.6 × 15.9  | 7102/2984/442 | its inside: the trees and their boughs under the roof, eight beds; the same anchors                                                                                                                                                                                                             |
| `temple_signs`     | sign-hearth       | 2.6 × 2.5 × 2.6    | 692/403/100   | what stands in the middle where no faith is given: a hearth; anchor `fire`                                                                                                                                                                                                                      |
| `temple_signs`     | sign-fire         | 2.5 × 2.1 × 2.5    | 676/354/140   | a fire in a basket; anchor `fire`                                                                                                                                                                                                                                                               |
| `temple_signs`     | sign-ice          | 2.5 × 2.9 × 2.5    | 410/255/97    | standing ice; anchor `glow`                                                                                                                                                                                                                                                                     |
| `temple_signs`     | sign-deep         | 3.1 × 1.0 × 3.1    | 604/204/118   | a basin of dark water; anchor `water`                                                                                                                                                                                                                                                           |
| `temple_signs`     | sign-storm        | 3.1 × 3.6 × 1.4    | 486/327/134   | a hanging bell; anchor `bell`                                                                                                                                                                                                                                                                   |
| `temple_signs`     | sign-stone        | 2.2 × 3.1 × 1.9    | 358/162/40    | a rough standing stone                                                                                                                                                                                                                                                                          |
| `temple_signs`     | sign-bloom        | 3.4 × 4.9 × 3.3    | 1256/630/179  | a small tree                                                                                                                                                                                                                                                                                    |
| `temple_signs`     | sign-sand         | 2.9 × 1.1 × 2.9    | 1136/260/133  | a bowl of sand                                                                                                                                                                                                                                                                                  |
| `temple_signs`     | round-worship     | 5.5 × 0.6 × 5.5    | 648/192/48    | round a sign that people worship: low seats, open on every side                                                                                                                                                                                                                                 |
| `temple_signs`     | round-ward        | 5.5 × 2.4 × 5.5    | 504/391/137   | round one they ward: a low rail and a watch lamp; anchor `lamp`                                                                                                                                                                                                                                 |
| `temple_signs`     | round-shun        | 5.3 × 1.1 × 5.3    | 204/186/90    | an empty ring of stones, without a sign                                                                                                                                                                                                                                                         |
| `chimneys`         | chimney-rubble    | 1.1 × 2.7 × 0.9    | 220/60/14     | anchor `smoke`                                                                                                                                                                                                                                                                                  |
| `attach_chimneys`  | chimney-twin      | 1.8 × 3.5 × 1.1    | 320/80/18     | two flues on one stack; anchor `smoke`                                                                                                                                                                                                                                                          |
| `attach_chimneys`  | forge-hood        | 2.4 × 3.6 × 1.8    | 260/76/16     | anchors `smoke`, `lamp` (the embers)                                                                                                                                                                                                                                                            |
| `attach_trade`     | shop-counter      | 2.4 × 2.5 × 1.0    | 260/60/10     | fold-down counter under a propped shutter                                                                                                                                                                                                                                                       |
| `attach_signs`     | sign-bracket      | 0.12 × 0.9 × 1.0   | 120/30/6      | bracket and blank board, seen from both sides; anchor `sign`                                                                                                                                                                                                                                    |
| `attach_signs`     | sign-`<trade>`    | 0.14 × 0.9 × 1.0   | 180/44/6      | the same with a raised pictogram: ale (jar with a wave), iron (horn and flame), flour (sheaf), bread (loaf with three cuts), meat (ham), cloth (folded cloth), leather (boot sole), barrels (split hoop), pots (jug), salt-and-spice (bowl), candles (three candles), remedies (leaf in a bowl) |
| `attach_trade`     | lantern-bracket   | 0.4 × 0.6 × 0.5    | 130/30/4      | anchor `lamp`                                                                                                                                                                                                                                                                                   |
| `attach_trade`     | lantern-post      | 0.5 × 2.7 × 0.5    | 170/40/10     | freestanding; anchor `lamp`                                                                                                                                                                                                                                                                     |
| `attach_trade`     | ridge-lantern     | 0.8 × 1.3 × 0.8    | 150/40/14     | the shrine's, on the ridge; anchor `lamp`                                                                                                                                                                                                                                                       |
| `attach_mill`      | mill-wheel        | 4.2 × 4.2 × 1.0    | 460/110/24    | origin at the axle, on the wall line                                                                                                                                                                                                                                                            |
| `attach_mill`      | sack-hoist        | 0.8 × 1.0 × 1.6    | 110/28/6      | a beam, a rope and a sack, over a mill's loft                                                                                                                                                                                                                                                   |

### Group C: props and defenses

| Module             | Part            | Size (m)         | Budget      | Notes                                                                  |
| ------------------ | --------------- | ---------------- | ----------- | ---------------------------------------------------------------------- |
| `fences`           | fence-wattle    | 2.4 × 1.05       | 130/24/4    | both sides                                                             |
| `props_fences`     | fence-rail      | 2.4 × 1.0        | 80/24/6     | split rails on leaning stakes                                          |
| `props_fences`     | fence-board     | 2.4 × 1.7        | 100/20/4    | a privacy fence of uneven boards                                       |
| `props_fences`     | garden-gate     | 1.2 × 1.3        | 110/26/4    |                                                                        |
| `props_masonry`    | yard-wall       | 2.4 × 1.2 × 0.5  | 100/18/6    | dry stone, both sides                                                  |
| `props_masonry`    | retaining-wall  | 2.4 × 1.2 × 0.6  | 80/16/4     | one face; stacks upward; its top at y = 1.2                            |
| `props_masonry`    | wall-coping     | 2.4 × 0.25 × 0.7 | 60/16/4     | crowns both                                                            |
| `props_masonry`    | step-flight     | 2.4 × 0.9 × 1.6  | 96/36/8     | five risers of 0.18, treads 0.32; origin at the foot, climbs toward −z |
| `defense_walls`    | town-wall-bay   | 7.2 × 7.5 × 2.2  | 420/110/20  | walk and parapet; seen from both sides                                 |
| `defense_walls`    | town-wall-tower | 7 × 11 × 7       | 1150/180/40 |                                                                        |
| `defense_walls`    | town-gate       | 9 × 10 × 6       | 1400/280/64 | passage 3.6 × 4.2                                                      |
| `defense_palisade` | palisade-bay    | 2.4 × 3.2        | 160/36/6    |                                                                        |
| `defense_palisade` | palisade-gate   | 4.8 × 4.2        | 300/70/14   | passage 3.2 × 3.4                                                      |
| `props_market`     | well-roofed     | 2.6 × 3.0 × 2.6  | 380/90/20   |                                                                        |
| `props_market`     | market-stall    | 3.0 × 2.8 × 2.2  | 340/80/14   | awning slot `canvas`; goods                                            |
| `props_market`     | handcart        | 2.6 × 1.3 × 1.3  | 360/90/16   |                                                                        |
| `props_market`     | notice-board    | 1.6 × 2.1 × 0.4  | 120/30/6    | blank sheets, no letters                                               |
| `props_market`     | bench           | 1.8 × 0.5 × 0.45 | 60/16/4     |                                                                        |
| `props_market`     | trough          | 2.0 × 0.6 × 0.7  | 90/24/6     | a hollowed log                                                         |
| `props_yard`       | woodpile        | 2.0 × 1.2 × 0.7  | 200/40/8    | stands against a wall                                                  |
| `props_yard`       | laundry-line    | 4.0 × 1.9        | 150/40/6    | three cloths, both sides                                               |
| `props_yard`       | barrels         | 1.4 × 1.0 × 1.2  | 260/60/10   | two barrels, a crate, sacks                                            |
| `props_yard`       | haystack        | 2.8 × 2.6 × 2.8  | 140/36/8    | round, on a pole                                                       |
| `props_yard`       | beehives        | 1.8 × 1.0 × 0.6  | 160/40/8    | three straw skeps on a plank                                           |
| `props_yard`       | rowboat         | 1.4 × 0.7 × 4.2  | 260/64/12   | its bow toward +z                                                      |
| `props_yard`       | pier-bay        | 2.4 × 1.0 × 2.4  | 180/44/8    | deck at y = 0, posts to −2.5; bays chain in x                          |
| `props_training`   | anvil           | 0.9 × 0.9 × 0.5  | 190/50/14   | on its block; the smith's hand at `work`                               |
| `props_training`   | armor-stand     | 0.9 × 1.8 × 0.6  | 300/76/14   | a tunic, a belt and a cap on a post                                    |
| `props_training`   | practice-post   | 1.3 × 1.9 × 0.6  | 210/56/14   | a post bound in straw, two arms and a shield                           |
| `props_training`   | straw-butt      | 1.4 × 1.7 × 1.0  | 240/54/14   | a round target on three legs, its middle at `mark`                     |
| `props_training`   | weapon-rack     | 2.0 × 2.0 × 0.5  | 330/84/16   | spears, staves and a shield                                            |
| `props_training`   | great-chair     | 0.95 × 1.6 × 0.8 | 190/56/16   | the high seat on a guild hall's dais; `seat`                           |

Trees, hedges and flowers are the engine's own (`tree-*`, `field-hedge`).

## The earthen kit

`kit/parts/earthen/`, WP-2.209. It draws on the mud building of the Sahel, the Maghreb, Persia and Central Asia: thick walls of plastered or bare brick, roof poles left long, flat roofs lived on, walled courts, plain domes. It leaves out places of worship and their forms (minarets, prayer niches, the pegged fronts of the great mud mosques, saints' tombs), masks, script, tile and the ornament of known schools. The row of small hollows over a great door is our own.

It differs from the northern kit in this:

- **Openings are holes.** A door, a window, a shop front or an open room is a whole bay of wall, 2.4 m wide, with its hole 0.4 m deep or more. The grammar lays it in place of a blind bay. The anchor `far` is the foot of the opening, which the shell seen from afar draws as a flat quad.
- **Corners are round.** Wall runs stop `CORNER` (0.35 m) before an outer corner, and `corner-post`, `corner-upper`, `plinth-corner` and a parapet's corner fill it, their origin on the corner itself.
- **Walls swell at the foot** by `FLARE` (0.1 m) over 1.1 m. Every bay has its joint vertices at the heights of `mud.heights`, so any two meet.
- **One slot for all masonry.** Mud is `plaster`; `stone` would take the color of the settlement's rock.
- **Every wall bay is plain plaster.** Cracks, straw, streaks and brick showing through are the shader's (`src/render/world/city/earthMaterial.ts`), from tiles that `src/workers/earthKit.ts` bakes at run time, so no bay repeats a patch.
- **The stair, roofs, court floor and a ruin's stumps** are drawn by the grammar (`composeTerraces.ts`, `composeRuin.ts`), not by parts.
- **`defense` and `market` serve the towns** (WP-2.210): the town wall of rammed earth, which leans back, has two low ribs and a crown worn into waves, with round towers, an arched gate and a breach's melted end; a stall under cloth, a well, a cistern, a granary on short legs, a trough, a lamp, a notice board and the yard's wall with rounded ends. Where the north has a part for the same purpose, the part carries the north's id, so the plan's code asks for one name.
- **`colors` holds the accents** (WP-2.225): what is painted or dyed takes `paint` and `cloth`, the town's own dyes. The guild's mast, banner and portal are the slot `leaf`, one red in every town, with three pale steps as its sign.
- **`yard` holds what stands about**: the ladder and its sill, the open arch, the heap at a ruin's foot, a buttress, stacked fuel, a drying line, and the shade's bay and single post.

| Module         | Part                      | Size (m)          | Triangles     |
| -------------- | ------------------------- | ----------------- | ------------- |
| `colors`       | door-surround             | 1.8 × 2.75 × 0.2  | 32/24/8       |
| `colors`       | guild-banner              | 1.1 × 3.9 × 0.3   | 244/100/12    |
| `colors`       | guild-mast                | 1.7 × 10 × 0.4    | 324/180/22    |
| `colors`       | guild-portal              | 3.4 × 4.7 × 0.55  | 214/129/24    |
| `colors`       | lane-cloth                | 4 × 0.7 × 2.4     | 344/120/8     |
| `colors`       | pots-dyed                 | 1.3 × 0.95 × 0.7  | 390/162/48    |
| `colors`       | rug-parapet               | 1.1 × 1.5 × 0.45  | 48/30/4       |
| `colors`       | wall-band                 | 2.4 × 0.42 × 0.08 | 18/2/2        |
| `colors`       | wall-banner               | 1 × 3.2 × 0.3     | 120/32/4      |
| `court`        | bench-mud                 | 1.8 × 0.46 × 0.55 | 40/12/8       |
| `court`        | court-wall-bay            | 2.4 × 2.1 × 0.36  | 80/20/6       |
| `court`        | court-wall-post           | 0.52 × 2.3 × 0.52 | 110/35/12     |
| `court`        | gate-mud                  | 2.4 × 2.9 × 0.6   | 420/166/46    |
| `court`        | jars-mud                  | 1.3 × 0.85 × 0.7  | 403/162/72    |
| `court`        | lean-to-bay               | 2.4 × 2.4 × 2.4   | 396/76/4      |
| `court`        | oven-mud                  | 1.2 × 1.05 × 1.2  | 238/67/5      |
| `defense`      | town-gate                 | 10.1 × 10.2 × 6.4 | 2406/880/144  |
| `defense`      | town-wall-bay             | 7.2 × 8.1 × 2.4   | 526/110/18    |
| `defense`      | town-wall-ruin            | 3.6 × 6.4 × 3.4   | 218/78/16     |
| `defense`      | town-wall-tower           | 7 × 11.2 × 7      | 664/232/47    |
| `market`       | cistern-mud               | 4.4 × 1.9 × 4.4   | 366/103/18    |
| `market`       | garden-gate               | 1.3 × 1.85 × 1    | 196/70/20     |
| `market`       | granary-mud               | 2.5 × 3.7 × 2.5   | 514/149/30    |
| `market`       | lantern-post              | 0.6 × 2.7 × 0.6   | 136/79/56     |
| `market`       | market-stall              | 3 × 2.75 × 2.2    | 1070/360/10   |
| `market`       | notice-board              | 1.6 × 2.3 × 0.6   | 224/52/20     |
| `market`       | trough                    | 2 × 0.6 × 0.7     | 106/30/14     |
| `market`       | well-roofed               | 2.7 × 3.1 × 2.2   | 468/169/43    |
| `market`       | yard-wall                 | 2.4 × 2.4 × 0.5   | 108/28/10     |
| `openings`     | arcade-mud-bay            | 2.4 × 3 × 2       | 198/76/18     |
| `openings`     | door-mud-bay              | 2.4 × 3 × 0.45    | 402/96/14     |
| `openings`     | door-mud-great-bay        | 2.4 × 3 × 0.45    | 486/168/16    |
| `openings`     | shop-front-bay            | 2.4 × 3 × 0.9     | 1011/96/18    |
| `openings`     | undercroft-door-bay       | 2.4 × 2.4 × 0.45  | 302/96/14     |
| `openings`     | wall-mud-upper-window-bay | 2.4 × 2.8 × 0.45  | 362/84/18     |
| `openings`     | wall-mud-vent-bay         | 2.4 × 3 × 0.45    | 250/66/18     |
| `openings`     | wall-mud-window-bay       | 2.4 × 3 × 0.45    | 344/82/18     |
| `roofs`        | dome-mud                  | 4 × 1.75 × 4      | 520/180/36    |
| `roofs`        | parapet-corner            | 0.35 × 0.8 × 0.35 | 72/32/12      |
| `roofs`        | parapet-horn              | 0.35 × 1.2 × 0.35 | 72/32/12      |
| `roofs`        | parapet-mud-bay           | 2.4 × 0.8 × 0.3   | 58/22/6       |
| `roofs`        | roof-vent                 | 0.6 × 0.85 × 0.6  | 153/36/8      |
| `roofs`        | spout-wood                | 0.2 × 0.18 × 0.85 | 42/26/10      |
| `temple_court` | temple-court              | 13 × 10 × 21.4    | 6692/2881/677 |
| `temple_court` | temple-court-room         | 11.6 × 7.2 × 11.9 | 4120/2300/284 |
| `trade`        | anvil                     | 0.7 × 0.75 × 0.4  | 69/44/34      |
| `trade`        | awning-cloth              | 2.4 × 0.6 × 1.5   | 216/72/12     |
| `trade`        | forge-hood                | 2.4 × 3.6 × 1.6   | 87/83/36      |
| `trade`        | lantern-bracket           | 0.4 × 0.6 × 0.5   | 76/55/28      |
| `trade`        | sign-bracket              | 0.12 × 0.9 × 1    | 72/24/12      |
| `walls`        | beam-ends-bay             | 2.4 × 0.3 × 0.42  | 64/28/2       |
| `walls`        | corner-post               | 0.35 × 3 × 0.35   | 32/8/2        |
| `walls`        | corner-upper              | 0.35 × 2.8 × 0.35 | 32/8/2        |
| `walls`        | plinth-bay                | 2.4 × 0.6 × 0.45  | 16/4/2        |
| `walls`        | plinth-corner             | 0.35 × 0.6 × 0.35 | 8/4/2         |
| `walls`        | plinth-tall-bay           | 2.4 × 2.4 × 0.45  | 16/4/2        |
| `walls`        | wall-mud-bay              | 2.4 × 3 × 0.45    | 32/8/2        |
| `walls`        | wall-mud-half             | 1.2 × 3 × 0.45    | 16/4/2        |
| `walls`        | wall-mud-upper-bay        | 2.4 × 2.8 × 0.45  | 32/8/2        |
| `yard`         | buttress-mud              | 0.8 × 2.4 × 0.62  | 35/9/5        |
| `yard`         | drying-line               | 2.8 × 1.75 × 0.34 | 220/48/6      |
| `yard`         | fuel-stack                | 1.6 × 0.8 × 0.62  | 310/120/10    |
| `yard`         | gate-arch-mud             | 2.4 × 2.9 × 0.6   | 398/122/34    |
| `yard`         | heap-mud                  | 1.7 × 0.5 × 1.7   | 107/21/4      |
| `yard`         | ladder-poles              | 0.56 × 4 × 1.72   | 284/46/2      |
| `yard`         | ladder-sill               | 0.9 × 0.12 × 0.42 | 60/48/2       |
| `yard`         | shade-bay                 | 2.4 × 2.4 × 2.4   | 300/60/4      |
| `yard`         | shade-post                | 0.18 × 2.4 × 2.4  | 48/8/2        |

Both far kits also hold the signs of the faiths (`temple_signs`, above), which their temples show as the northern ones do. `FAMILIES` in `kit/lib.py` says which modules of one kit another may take.

## The raised-timber kit

`kit/parts/raised/`, WP-2.212, with what a village needs beside its houses (`village.py`, WP-2.229). It draws on houses of mainland and island Southeast Asia, Micronesia and Melanesia: floors on posts, steep palm thatch, light walls, verandas, and the ground underneath in use. It leaves out places of worship and their forms, spirit houses, carving, masks, script and named textile patterns, and the gable horns, saddle-backed ridges and prow gables by which single peoples are known.

It differs from the northern kit in this:

- **y = 0 is the floor**, and what stands on the ground hangs from it: posts and flights go down from 0. The grammar scales a flight to the house's height, one flight a meter.
- **Round poles** come from `poles.py`: `pole`, `ring` and `tie`, a lashing.
- **The roof is laid by the slope**: `palm-field` strips of 1.2 m, `palm-eave` at the drip, `palm-verge` at a free gable, `palm-ridge` on top. Where two slopes meet, the grammar cuts the strips on the hip's upright plane and lays `hip-roll` over the joint.
- **Slots.** Plaited mats are `plaster`, split bamboo is `shingle`, thatch is `thatch`; the pack's `damp` skin (`src/render/world/city/dampMaterial.ts`, with tiles from `src/workers/dampKit.ts`) draws the plait, the stems and the leaves, so a wall part is flat.
- **`kit/banner.py`** holds the guild's long banner and its three steps, which this kit and the earthen one share.

| Module        | Part             | Size (m)          | Triangles      |
| ------------- | ---------------- | ----------------- | -------------- |
| `frame`       | beam-bay         | 2.4 × 0.24 × 0.2  | 32/8/8         |
| `frame`       | eave-strut       | 0.1 × 0.9 × 0.9   | 16/10/2        |
| `frame`       | edge-bay         | 2.4 × 0.3 × 0.3   | 96/36/6        |
| `frame`       | floor-bay        | 2.4 × 0.2 × 2.4   | 56/20/4        |
| `frame`       | foot-stone       | 0.62 × 0.3 × 0.62 | 35/15/3        |
| `frame`       | ladder-flight    | 0.95 × 1 × 0.7    | 88/48/16       |
| `frame`       | pen-bay          | 2.4 × 1.3 × 0.12  | 170/72/4       |
| `frame`       | rail-bay         | 2.4 × 0.9 × 0.12  | 160/56/8       |
| `frame`       | rail-slat-bay    | 2.4 × 0.95 × 0.14 | 224/52/8       |
| `frame`       | stair-flight     | 1.5 × 1 × 1       | 168/72/4       |
| `frame`       | stair-hand       | 0.12 × 2 × 1      | 36/15/8        |
| `frame`       | stilt-post       | 0.32 × 2.4 × 0.32 | 48/10/8        |
| `frame`       | veranda-post     | 0.2 × 2.1 × 0.2   | 54/8/6         |
| `frame`       | veranda-post-cut | 0.24 × 2.1 × 0.24 | 76/60/8        |
| `goods`       | basket-stack     | 1.4 × 0.9 × 0.9   | 300/132/32     |
| `goods`       | bench-low        | 1.7 × 0.45 × 0.45 | 92/44/12       |
| `goods`       | boat-trestle     | 5.2 × 1.05 × 1.1  | 520/216/16     |
| `goods`       | firewood-stack   | 1.9 × 1 × 0.7     | 580/144/10     |
| `goods`       | fish-rack        | 2.6 × 1.7 × 0.8   | 304/146/24     |
| `goods`       | hen-basket       | 0.9 × 0.7 × 0.9   | 99/35/12       |
| `goods`       | jar-cluster      | 1.3 × 0.95 × 0.9  | 429/147/24     |
| `goods`       | lamp-stake       | 0.4 × 2 × 0.4     | 93/47/36       |
| `goods`       | loom-frame       | 1.5 × 1.6 × 1.5   | 276/168/12     |
| `goods`       | mat-rolls        | 1.5 × 0.6 × 0.7   | 84/48/12       |
| `goods`       | net-line         | 3 × 1.9 × 0.5     | 260/64/16      |
| `goods`       | rice-mortar      | 0.9 × 1.5 × 0.7   | 124/46/12      |
| `goods`       | rice-rack        | 2.6 × 2.1 × 0.9   | 156/72/24      |
| `goods`       | veranda-cloth    | 2 × 1.1 × 0.2     | 140/24/4       |
| `goods`       | water-bowl       | 1.7 × 1.15 × 1.7  | 347/177/35     |
| `goods`       | work-bench       | 2 × 1.1 × 0.8     | 267/134/44     |
| `openings`    | door-cloth       | 1.3 × 2.3 × 0.22  | 116/44/2       |
| `openings`    | door-mat         | 1.3 × 2.3 × 0.22  | 58/34/2        |
| `openings`    | door-plank       | 1.5 × 2.45 × 0.24 | 62/46/2        |
| `openings`    | window-prop      | 1.2 × 1.2 × 0.75  | 118/58/2       |
| `openings`    | window-shutter   | 2.1 × 1.3 × 0.2   | 100/46/2       |
| `openings`    | window-slat      | 1.1 × 1.1 × 0.16  | 78/60/2        |
| `roofs`       | hip-roll         | 0.6 × 0.34 × 1.2  | 56/4/2         |
| `roofs`       | palm-eave        | 2.4 × 0.58 × 1.2  | 146/18/4       |
| `roofs`       | palm-field       | 2.4 × 0.29 × 1.2  | 60/10/2        |
| `roofs`       | palm-ridge       | 2.4 × 0.79 × 1.1  | 212/12/6       |
| `roofs`       | palm-ridge-end   | 0.9 × 0.99 × 1.1  | 80/22/8        |
| `roofs`       | palm-verge       | 0.4 × 0.6 × 1.2   | 26/12/6        |
| `roofs`       | palm-verge-foot  | 0.4 × 0.6 × 1.2   | 32/16/6        |
| `roofs`       | ridge-sheaf      | 0.8 × 1 × 0.5     | 92/40/4        |
| `trade`       | guild-banner     | 1.1 × 3.9 × 0.3   | 252/100/12     |
| `trade`       | guild-mast       | 1.7 × 10 × 0.4    | 340/160/22     |
| `trade`       | lantern-basket   | 0.4 × 0.7 × 0.6   | 124/56/40      |
| `trade`       | shop-counter     | 2.2 × 1 × 0.8     | 285/153/10     |
| `trade`       | sign-bracket     | 0.12 × 0.9 × 1    | 80/48/44       |
| `village`     | fence-slat       | 2.4 × 1.1 × 0.2   | 112/38/4       |
| `village`     | landing-steps    | 2.6 × 1 × 5.4     | 462/220/70     |
| `village`     | market-stall     | 3 × 2.9 × 2.4     | 765/307/52     |
| `village`     | notice-board     | 1.7 × 2.3 × 0.6   | 132/56/12      |
| `village`     | palisade-bay     | 2.4 × 3.2 × 0.5   | 328/78/4       |
| `village`     | palisade-gate    | 4.9 × 4.7 × 2.3   | 728/244/86     |
| `village`     | pier-bay         | 2.4 × 1 × 2.4     | 194/44/32      |
| `village`     | pounding-shed    | 6.4 × 4.6 × 5     | 1606/454/98    |
| `village`     | rowboat          | 1.2 × 0.75 × 4.3  | 416/192/16     |
| `village`     | well-roofed      | 2.6 × 3 × 2.3     | 572/178/52     |
| `walls`       | corner-post      | 0.24 × 3 × 0.24   | 48/20/8        |
| `walls`       | gable-mat-bay    | 2.4 × 2.4 × 0.12  | 74/34/2        |
| `walls`       | gable-slat-bay   | 2.4 × 2.4 × 0.14  | 78/26/2        |
| `walls`       | wall-mat-bay     | 2.4 × 3 × 0.2     | 162/60/2       |
| `walls`       | wall-panel-bay   | 2.4 × 3 × 0.22    | 198/72/4       |
| `walls`       | wall-plank-bay   | 2.4 × 3 × 0.2     | 186/36/2       |
| `walls`       | wall-split-bay   | 2.4 × 3 × 0.2     | 184/56/2       |
| `temple_open` | temple-open      | 18 × 15.2 × 22    | 12434/3462/464 |
| `temple_open` | temple-open-room | 13 × 1.4 × 13     | 1706/1208/100  |
