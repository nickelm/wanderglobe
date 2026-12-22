# The character import

Everything under `apps/nornir/assets/characters/` is made here (P-051, `apps/nornir/docs/proposals/P-051-character-and-animation.md`, section 7): from five CC0 packs, from specs of our own, and from models anyone adds. `src/game/character/manifest.ts` says what comes out. Where the packs come from is in `THIRD_PARTY.md` at the root.

## Run it

Unpack the five zips, each into a folder named by its id in `packs.json` (`ual1`, `ual2`, `bodies`, `outfits`, `props`), outside the repository. The tools say so when one is missing or another edition; to move to a new edition, put its `sha256` and `contents` into `packs.json` and look at everything again. Then, from the root:

```
PACKS=<that folder> npx vitest run --config apps/nornir/vitest.tools.config.ts \
  tools/characters/import.preview.ts
```

It takes about five minutes and gives the same bytes every time. `FROM=skinned` starts at a step and keeps what is before it: `textures`, `rigCheck`, `clips`, `skinned`, `rigid`, `manifest`. After it:

```
npx vitest run apps/nornir/tests/characterAssets.test.ts
npx vitest run --config apps/nornir/vitest.tools.config.ts tools/characters/look.preview.ts
```

The second draws contact sheets from the committed files to `tools/out/characters/` (`SHEETS=outfits,poses` for some). Look at them: most mistakes in a garment pass every check. Look at it bent as well (sprint, crouch, sit, arms raised): in a sheet's cell `clip` and `at` pose the figure, `bone` and `size` bring the camera close, and `holes` paints back faces green, which is a hole wherever a mesh is not double-sided.

Three more tools help with a doubt: `skinCheck.preview.ts` counts where skin comes through the packs' clothes in hard poses, `clipsLook.preview.ts` draws the libraries' clips and `authoredLook.preview.ts` our own.

## Add a rigid part

A blade, a shield's face, a buckle: `specs/README.md`. No packs are needed to try one, only to write the files.

## Add a garment of our own

Garments lie in `garments/*.json`. A garment is a list of pieces; `garmentSpec.ts` explains every field.

- `wrap`: rings laid round a limb (`trunk`, `cape`, `head`, `arm`, `thumb`, `leg`, `foot`). `profile` is a list of `[place, distance]`. A place counts the limb's joints (`KNOTS` in `garmentSurface.ts`): on the trunk 2 is the knee, 4 the waist, 6 the shoulders. The distance in meters is from the body and from what `over` lists. One spec fits both frames and both builds. A `cape` goes over trunk and upper arms while the arms hang (`garmentHang.ts`), so that it falls right on someone standing.
- `skin`: the body's own surface moved outward, by region. For gloves and hose.
- `shoe`: a sole and an upper for each foot (`garmentShoe.ts`).
- `studs`: rivets.

Edges are `roll`, `plate`, `hem` or `cap`. `around` opens a wrap, `lames` cuts it into overlapping plates, `folds` and `hang` make a skirt, `bands` add trims. `weights` says what bends it: the skin's own, a whole ring or plate at once, named bones, or a skirt that follows the thighs (`within` says how soon; a small one keeps thigh plates inside).

1. Copy the garment closest to it and give it a new `id`. `types` and `slot` are those of the item catalog; the item generator picks it up by them.
2. Once: `PLAIN=1 PACKS=… … tools/characters/skinned.preview.ts` leaves the bodies and packs' clothes for step 3.
3. `ONLY=nornir.robe … tools/characters/garments.preview.ts` makes it in half a minute; `DRAFT=1 SHEETS=garments … tools/characters/look.preview.ts` draws it.
4. Run the import from `FROM=skinned`.

Put `this` into `over` for a trim that lies on the garment's earlier pieces. List what will really be worn under it, and no more: each entry pushes it further out.

## Add a mesh from Blender

Any glTF or GLB on the universal skeleton can go into `models/`, with an entry in `models/models.json`:

```json
{
  "file": "greathelm.masculine.glb",
  "frame": "masculine",
  "kind": "gear",
  "part": "mine.greathelm",
  "types": ["helm"],
  "slot": "base",
  "texture": "nornir",
  "triangles": [1200, 450, 150]
}
```

- Gear needs one entry for each frame.
- **Rigged** to the skeleton's 65 bones, by name: any rest pose will do, it is brought into ours. Vertices without weights take those of the nearest vertex that has some.
- **Not rigged**: it must stand in our bind pose (arms level, +y up, +z forward, meters), modeled over `tools/out/characters/plain-<frame>.glb`. It takes its weights from the nearest point of the body.
- Its uvs lie on a texture set there is. On `nornir`, put each face on the strip of its stuff (`specTexture.ts`).
- `"fit": true` pushes it out where the body comes through and gives it the heavy build.
- If it is not your own work, name its `pack` and enter the pack in `packs.json`, `THIRD_PARTY.md` and `PROVENANCE.md` first. Only CC0 (D-698).

`tests/characterModels.test.ts` runs both ways through a small mesh.

## What the checks require

`tests/characterAssets.test.ts` reads the committed files:

- The files are exactly those of the manifest; textures are 1024 × 1024.
- Every skin has the rig's 65 bones in order, weights that sum to 1, three levels within the budget of its kind (gear 4,600, 1,600 and 520 triangles; a weapon put together under 900 and 250).
- Bodies have every region, and `build` exists where the record says so.
- Every item type can be made. Every people gets a body, its hair and every slot it may fill; every weapon class can be held and hung up; every clip role is filled.
- `THIRD_PARTY.md` and `PROVENANCE.md` name every pack alike.
- **Size.** `characters/` stays under 7.9 MB and all of `apps/nornir/assets/` under 10 MB (D-714). The wolf takes 1.9 MB. A garment for both frames costs about 0.06 MB, a rigid part 6 kB, a texture set 0.3 MB.
