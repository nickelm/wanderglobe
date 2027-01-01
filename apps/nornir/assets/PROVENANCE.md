# Nornir's run-time assets

Every file under `apps/nornir/assets/` that Nornir loads at run time, with where it came from and under which license (D-698). Only CC0 assets are loaded; each is drawn inside the engine's light (or, on the proving ground, the page's own, D-826). Vite serves this folder as the site's public directory (`apps/nornir/vite.config.ts`), so a file here is fetched at `import.meta.env.BASE_URL` plus its path below (Rule 8).

## `models/wolf.0ec785de64.glbz`

- **What.** The wolf of Quaternius's _Ultimate Animated Animals_ pack: one skinned mesh of 1,962 triangles on 51 joints, four flat materials (`Main`, `Nose`, `Main_Light`, `Eyes_Black`), no textures; ten clips: `Attack`, `Death`, `Eating`, `Gallop`, `Idle`, `Idle_2`, `Idle_2_HeadLow`, `Idle_HitReact1`, `Idle_HitReact2`, `Walk`. A gzipped GLB of plain glTF, named with a digest of its content as the characters' files are.
- **Author.** Quaternius (https://quaternius.com).
- **Source.** The pack's page, https://quaternius.com/packs/ultimateanimatedanimals.html, from its public download folder (glTF subfolder, file `Wolf.gltf`, made by Khronos glTF Blender I/O v1.6.16); downloaded 2026-12-21 for WP-2.127 (D-709 names the pack). The glTF's embedded base64 buffer packed as the binary chunk of a GLB, otherwise byte for byte the pack's, lies outside the served folder at `apps/nornir/tools/models/source/wolf.glb` (1,920,232 bytes, sha256 `bdfb3064b2d6d552bc03b07e4757c4e77cfff98f8c7f1058d6341c0eabcb5d5d`).
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, as stated on the pack's page and in its `License.txt`: "LowPoly Models by @Quaternius … License: CC0 1.0 Universal (CC0 1.0) Public Domain Dedication".
- **Made by.** `tools/models/wolf.preview.ts` (`npx vitest run --config apps/nornir/vitest.tools.config.ts tools/models/wolf.preview.ts`), which gives the same bytes from the same source; `tests/wolfModel.test.ts` holds the file against it. Not edited by hand.
- **Changed.** The geometry, the skin, the materials and the nodes are byte for byte the source's. Of its twelve clips the ten the game plays are kept (`Gallop_Jump` and `Jump_ToIdle` are left out). Of their channels, those that only repeat the rest pose and those of the four pole targets, which move no vertex, are left out (312 of 1,530 stay; the loader holds the others at rest); a channel that holds still keeps one key, every other key is kept. Rotations are written as 16-bit integers instead of floats. A figure posed from it is within 0.1 mm of one posed from the source. 133,625 bytes fetched (408,340 unpacked) from the source's 1,920,232.
- **Used by.** The proving page's wolves (`src/app/proving/gltfWolf.ts`), scaled to 1.9 m from nose to tail's tip and lit flat-shaded by the page's lights.

## `animals/`

- **What.** Five more animals of Quaternius's _Ultimate Animated Animals_ pack, each a skinned mesh with the ten motions the game plays; the hoofed ones attack with a butt of the head (`Attack_Headbutt`). Flat materials, no textures.
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, as the wolf's.
- **Source.** The pack's page, https://quaternius.com/packs/ultimateanimatedanimals.html, from its public download folder (glTF subfolder); downloaded 2027-01-01 for WP-3.22c. The files as they came are some 3 MB each and are not kept in the repository; their digests are below and in `tools/models/animals.ts`, which refuses any other.
- **Made by.** `tools/models/animals.preview.ts` (`PACK=<folder with the .gltf files> npx vitest run --config apps/nornir/vitest.tools.config.ts tools/models/animals.preview.ts`): the unused motions and the meshes' vertex colors are left out, the rest is packed as the wolf's is. Not edited by hand.
- **Used by.** The animals of the walk (`src/app/proving/animals.ts`).

| File                        | In the pack  | Triangles | sha256 of the pack's file                                          |
| --------------------------- | ------------ | --------- | ------------------------------------------------------------------ |
| `rav.33177b0803.glbz`       | `Fox.gltf`   | 1,848     | `2f36e3c9c75ecddda85c5f9944e98ee1e88e7c679a546534aff1cea8ecde64c7` |
| `hind.723acf9468.glbz`      | `Deer.gltf`  | 2,098     | `b8afd0647e7a74332ce802c8326dfefe1a2b76da67ab925a631aaddb5ae9bdd4` |
| `kronhjort.defd0d9631.glbz` | `Stag.gltf`  | 3,670     | `170b964909d16d1ab4d428b1d714f25016913d32481acd9c3d62923192583be6` |
| `tjur.0b1661e3ab.glbz`      | `Bull.gltf`  | 2,418     | `535da2992eb125d517725159a2eddeb520b72595bcb3021985fc43d2c84bff76` |
| `hast.efc2abc74f.glbz`      | `Horse.gltf` | 2,182     | `3deb61550dff1d2786d04b6e8559d63ad3907d6ab606ba28ce0af074ed96341b` |

## `characters/`

- **What.** The characters of P-051: `skins/` (each frame's body with its eyes and brows, and a file for each head of hair, beard and garment, all skinned to 65 bones), `rigid/` (weapons, shields and carried things, a file for each family), `clips/` (the animations, by what a character does), twelve texture sets under `textures/` and `manifest.json`, which names them all. A `.glbz` is a gzipped GLB. Every name but the manifest's carries a digest of the content, so it changes with the file.
- **Made by.** The import in `tools/characters/` (`README.md` there), which gives the same bytes from the same packs. Nothing here is edited by hand.
- **Source.** `manifest.json` gives each mesh, clip and texture its pack and file. The texture set `head` is made of three images of the pack `bodies`, `T_Eye_Brown`, `T_Hair_1` and `T_Hair_2` (base color and normal); the manifest names the first. The packs, all by Quaternius (https://quaternius.com):

| Id        | Pack                                           | Page                                                             | sha256 of the zip                                                  |
| --------- | ---------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| `ual1`    | Universal Animation Library (Standard)         | https://quaternius.com/packs/universalanimationlibrary.html      | `cc73fc4e495b82958207316596317a3f40b9fa38065bde1027937452da537724` |
| `ual2`    | Universal Animation Library 2 (Standard)       | https://quaternius.com/packs/universalanimationlibrary2.html     | `4008ea208a604773a2b2177d965f0f5d3195498b5bf838c3f5785d68e95f2a68` |
| `bodies`  | Universal Base Characters (Standard)           | https://quaternius.com/packs/universalbasecharacters.html        | `fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40` |
| `outfits` | Modular Character Outfits - Fantasy (Standard) | https://quaternius.com/packs/modularcharacteroutfitsfantasy.html | `d7d1196601ddeadedfb7288f8e5624c35ad1a7287fc68de97c223b6e8ce2b926` |
| `props`   | Fantasy Props MegaKit (Standard)               | https://quaternius.com/packs/fantasypropsmegakit.html            | `8b6f7e806d222e585478f0e1bdc6b271bbc7bc6f84dd6af8ca703a7c64f0cb1e` |

- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, for all five, read 2026-12-22 in each pack's own license file.
- **Our own.** The source `nornir`: the meshes from the specs in `tools/characters/specs/` and `tools/characters/garments/`, the texture set `nornir`, the clips of `tools/characters/authored.ts`, `authoredDual.ts`, `authoredTroll.ts`, `authoredTrollDual.ts` and `authoredFoes.ts`, and the troll with its clothes and the great beard, modeled and painted by `tools/characters/troll/` and `beard.ts` (texture set `troll`; the troll's gear besides kilt and vest, from `troll/wardrobe.ts`, on the set `nornir`). The troll's eyes are those of the pack `bodies`, set into its head. The firbolg's two heads and its brows are ours too, modeled and painted by `tools/characters/firbolg/` (meshes `firbolg.`, texture set `firbolg`), with that pack's eyes, on that pack's bodies. The shapes a bärsärk goes into (P-056) are our own as well, down to the eyes and teeth: the common body, the bear, the wolf, the boar and the stag, modeled and painted by `tools/characters/beasts/` (meshes `beast.`, `bear.`, `wolf.`, `boar.` and `stag.`, texture sets `beast`, `wolf`, `boar` and `stag`).
- **Changed.** Told pack by pack in `THIRD_PARTY.md` at the repository's root.
- **Used by.** The characters of the proving ground and the game, once the page draws them.

## `fonts/`

- **What.** The fonts of the game's interface (P-084): Alegreya Sans for its text and Alegreya for the names of places, as eight WOFF2 files.
- **Author.** Juan Pablo del Peral.
- **License.** SIL Open Font License 1.1, https://openfontlicense.org, with its text beside the files (`OFL-Alegreya.txt`, `OFL-AlegreyaSans.txt`). Not CC0: the exception to D-698 is D-1509, open.
- **Source.** The npm packages `@fontsource/alegreya` and `@fontsource/alegreya-sans`, 6.0.2; the bytes are theirs. `THIRD_PARTY.md` lists each file with its sha256.
- **Used by.** `src/app/interface/fonts.ts`. Without them a font of the system stands in.
