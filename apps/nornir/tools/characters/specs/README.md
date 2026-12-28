# Rigid parts from a spec

The weapons, shields and carried gear of Nornir's characters that no pack has are built from the JSON files in this folder. A part is a list of small solids. Each solid names the stuff it is made of and the dye channel that colors it. The builder turns every part into two meshes, a near and a far one, and all parts share one painted sheet, the texture set `nornir`.

```
PACKS=<folder of the unpacked packs> npx vitest run \
  --config apps/nornir/vitest.tools.config.ts tools/characters/rigid.preview.ts
```

writes a GLB for each family (the first word of a part's id) into `tools/out/characters/files/rigid/`, the texture set `nornir` beside them and `tools/out/characters/rigid.json`; the step `manifest` puts them into `assets/characters/`. It reads the texture set `props`, so `textures.preview.ts` must have run before. `npx vitest run apps/nornir/tests/characterRigid.test.ts` checks the specs without the packs: every mistake is named with its part and piece.

## Files

| File            | Parts                                               |
| --------------- | --------------------------------------------------- |
| `blades.json`   | blades of swords, daggers and greatswords           |
| `hilts.json`    | grips, guards and pommels                           |
| `hafted.json`   | heads and hafts of axes, maces, greataxes and mauls |
| `bows.json`     | bow limbs and grips                                 |
| `staves.json`   | staff shafts, heads and feet                        |
| `spears.json`   | spear shafts and heads                              |
| `shields.json`  | shield faces, bosses and rims                       |
| `carried.json`  | tomes, orbs, quivers, packs                         |
| `fittings.json` | clasps, buckles, pouches                            |
| `shapes.json`   | the outlines of shields, shared by faces and rims   |

Which file a part is in does not matter to the builder. Tables of parts from the packs are in `../grips.ts`.

## The frame

Meters, right-handed. `+y` runs along the haft away from the little finger, `+z` is the way the edge or the face looks, `+x` goes across. The middle of the closed hand is the origin, so a grip or a haft lies on the y axis with some 9 cm of it inside the fist, 2.5 to 3.5 cm thick.

A part that hangs on another has its own origin where it is attached: a blade starts at `y = 0` (let it begin a little below, so that no gap shows), a pommel ends there.

`joints` of the part in the hand say where the others go, by part slot:

```json
"joints": { "guard": [0, 0.07, 0], "pommel": [0, -0.066, 0] }
```

A guard has a joint for the blade in turn. Parts are moved to their joint and never turned.

## A part

```json
{
  "id": "sword.pommel.acorn",
  "slot": "pommel",
  "types": ["sword", "dagger"],
  "pieces": [
    {
      "type": "lathe",
      "look": "steel",
      "dye": "metal",
      "sides": 8,
      "points": [
        [0, -0.045],
        [0.018, -0.03],
        [0.022, -0.012],
        [0.014, 0.004]
      ]
    }
  ]
}
```

- `slot` and `types` are the part slot and the item types of `src/game/items/catalog.ts`. A part may only use dye channels that all its types have.
- `like` takes over the pieces and joints of another part, stretched by `scale: [x, y, z]`.
- `shape` names the outline of a shield's face. `shapes` on a rim makes one mesh for each outline; an item takes the one that fits its face.
- `rough` is how far a corner may be off (m, default 0.0006), for a hand-made look.

## Pieces

| `type`  | What it is                                                                                                                                                                 |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loft`  | Cross-sections along a curve. `stations` are `{ y, w, d, x, z, twist, groove }`: place, width toward the edge, depth across it. A width and depth of 0 is a point.         |
| `lathe` | `points` `[radius, y]` turned round the y axis in `sides` steps.                                                                                                           |
| `plate` | An `outline` cut from a sheet `thick`, in the plane of the edge (`edge`: z, y) or of the face (`face`: x, y), with a `bevel`, a ground edge (`sharp`), a `dome`, `planks`. |
| `rings` | An `outline` drawn again at each `[scale, height]` of `rings`, or `[inset, height]` with `by: "inset"`; `loop` closes it to a rim.                                         |
| `box`   | `size` `[x, y, z]` with a `bevel`.                                                                                                                                         |
| `ball`  | `radius`, `sides`, `rows`.                                                                                                                                                 |

A loft's `profile` is `ridge` (a blade with a middle ridge), `fuller` (with a groove, closed where `groove` is 0), `single` (edge at +z, back at −z), `round` or `square`. `smooth` curves it between its stations, `ribs` swell it as a cord wrap does, `level` keeps its sections level.

An `outline` is a list of `[a, b]` or `[a, b, corner radius]`, `{ "circle": radius, "sides": n }`, `{ "rect": [a, b], "corner": c }`, or the name of a shape; `"@shape"` is the part's own.

Every piece can be placed and copied: `stretch`, then `turn` (degrees about x, y, z), then `at`; `mirror` adds the mirror image, `repeat` copies it with a `turn` about y and a `step`. `crease` is the angle from which an edge stays hard (48°). Every piece is closed; pieces may run into each other.

## Looks and dyes

| Dye         | Looks                                              |
| ----------- | -------------------------------------------------- |
| `primary`   | `steel`, `mail`, `wood`, `leather`, `cloth`, `gem` |
| `secondary` | `wrap`, `leather`, `cloth`, `wood`, `pages`        |
| `metal`     | `steel`, `engraved`                                |
| `accent`    | `wrap`, `gem`, `bone`, `cloth`                     |

The sheet has a strip for each pair (`../specTexture.ts`). The strip's width runs along the grain; its height goes from the dark of a crevice to the light of a worn edge, and the builder places each corner on it by where it lies in the section. `tone: [from, to]` keeps a piece to a part of that range. A new pair is one more row in the table of `specTexture.ts`, whose heights must add up to 1024.

## The far mesh

It is built from the same spec with half the sides, no bevels and no ribs, and without the stations that hardly bend the piece. `"detail": true` leaves a piece out of it: rivets, small gems, collars.

A complete weapon or shield has fewer than 900 triangles near and 250 far, whichever parts are drawn. As a guide: blade 200 / 60, guard 260 / 70, grip 270 / 70, pommel 130 / 30; haft 400 / 60, head 350 / 110; shield face 430 / 100, boss 220 / 60, rim 240 / 90.

## A new variant

1. Copy a part that is close, give it a new `id`, change the outline first. A shape should be told from its neighbors by its silhouette alone.
2. Keep the joint: the part must meet the others at its origin or at its `joints`.
3. Run the test, then the preview.
4. The item generator picks the part up through its `slot` and `types`.
