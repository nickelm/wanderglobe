# Third-party assets

The assets that the game and the engine ship and that someone else made, or that were made from someone else's work, each with its author, its license and what was done to it. Not listed here: the libraries that npm installs (`package-lock.json` names them), the engine's two borrowed pieces of shader code, whose licenses WP-2.141 settles (P-049), and the paint-overs of `packages/wanderglobe/docs/art-references/concept/`, which never ship (their own `index.json`). A new asset gets its entry here in the commit that adds it, and one that Nornir loads at run time also in `apps/nornir/assets/PROVENANCE.md` (D-698).

## Nornir: characters

`apps/nornir/assets/characters/` is written by the import in `apps/nornir/tools/characters/` (P-051) from five packs by Quaternius. The packs themselves are not in the repository. `manifest.json` names the pack and the file each mesh, clip and texture came from; the source `nornir` is our own work, made from the specs and the code in `apps/nornir/tools/characters/`. Our own garments are laid on the bodies of the pack `bodies` and take their skin weights. CC0 asks for no credit; it is given all the same.

### `ual1`: Universal Animation Library

- **What.** Animations of the universal skeleton, 65 bones.
- **Edition.** Standard, the free one.
- **Author.** Quaternius (https://quaternius.com).
- **Page.** https://quaternius.com/packs/universalanimationlibrary.html
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, read 2026-12-22 in the pack's own license file.
- **Zip.** sha256 `cc73fc4e495b82958207316596317a3f40b9fa38065bde1027937452da537724`
- **Made of it.** 42 clips of the files in `characters/clips/`: resampled, thinned out and quantized. The canonical rest pose of both frames is this library's own, and the poses of some of our own clips start from it.

### `ual2`: Universal Animation Library 2

- **What.** More animations of the same skeleton.
- **Edition.** Standard, the free one.
- **Author.** Quaternius (https://quaternius.com).
- **Page.** https://quaternius.com/packs/universalanimationlibrary2.html
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, read 2026-12-22 in the pack's own license file.
- **Zip.** sha256 `4008ea208a604773a2b2177d965f0f5d3195498b5bf838c3f5785d68e95f2a68`
- **Made of it.** 10 clips of the same files, made the same way; four of them are the draug's (`Draug_*`).

### `bodies`: Universal Base Characters

- **What.** Rigged and textured bodies, eyes, brows and hair.
- **Edition.** Standard, the free one.
- **Author.** Quaternius (https://quaternius.com).
- **Page.** https://quaternius.com/packs/universalbasecharacters.html
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, read 2026-12-22 in the pack's own license file.
- **Zip.** sha256 `fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40`
- **Made of it.** The bodies, eyes, brows, hair and the beard among the files in `characters/skins/`: brought into one bind pose, the regular and the heavy build made one mesh with a morph target, the body cut into regions, two coarser levels added. The texture sets `body.masculine`, `body.feminine` and `head` (the eyes and the hair, made of `T_Eye_Brown`, `T_Hair_1` and `T_Hair_2`), rebuilt from the painted textures as a dye mask and a surface map.

### `outfits`: Modular Character Outfits - Fantasy

- **What.** Rigged and textured clothes of a peasant and a ranger.
- **Edition.** Standard, the free one.
- **Author.** Quaternius (https://quaternius.com).
- **Page.** https://quaternius.com/packs/modularcharacteroutfitsfantasy.html
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, read 2026-12-22 in the pack's own license file.
- **Zip.** sha256 `d7d1196601ddeadedfb7288f8e5624c35ad1a7287fc68de97c223b6e8ce2b926`
- **Made of it.** The parts `peasant.*` and `ranger.*`, a file for each in the same folder: fitted over both builds of the bodies, two coarser levels added. The texture sets `peasant` and `ranger`, rebuilt likewise.

### `props`: Fantasy Props MegaKit

- **What.** Tools, weapons and things of the household.
- **Edition.** Standard, the free one.
- **Author.** Quaternius (https://quaternius.com).
- **Page.** https://quaternius.com/packs/fantasypropsmegakit.html
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, read 2026-12-22 in the pack's own license file.
- **Zip.** sha256 `8b6f7e806d222e585478f0e1bdc6b271bbc7bc6f84dd6af8ca703a7c64f0cb1e`
- **Made of it.** The fifteen meshes in `characters/rigid/` whose record names the pack (cut from a sword, an axe, a pickaxe, a shield, a knife, a torch, a bag, a pouch and a book): turned into the hand's frame, a far level added. The texture set `props`, rebuilt likewise.

## Nornir: models

### Ultimate Animated Animals

- **File.** `apps/nornir/assets/models/wolf.0ec785de64.glbz`, packed by `apps/nornir/tools/models/wolf.preview.ts` from the pack's model in `apps/nornir/tools/models/source/wolf.glb`
- **Files.** `apps/nornir/assets/animals/` (fox, deer, stag, bull and horse), packed by `apps/nornir/tools/models/animals.preview.ts`
- **Author.** Quaternius (https://quaternius.com).
- **Page.** https://quaternius.com/packs/ultimateanimatedanimals.html
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/
- **More.** What it holds, when it was fetched and what was changed: `apps/nornir/assets/PROVENANCE.md`.

## Nornir: the interface's fonts

In `apps/nornir/assets/fonts/`, unchanged from the npm packages named: Alegreya and Alegreya Sans by Juan Pablo del Peral. Both are under the SIL Open Font License 1.1, whose text with the copyright line is beside them in `OFL-Alegreya.txt` and `OFL-AlegreyaSans.txt`. D-698 allows CC0 alone; the exception for fonts is D-1509, open.

| File                                       | Font                               | From                              | sha256                                                             |
| ------------------------------------------ | ---------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| `alegreya-latin-700-normal.woff2`          | Alegreya, 700, Latin               | `@fontsource/alegreya` 6.0.2      | `8f4b041f802ecd547cbc9c90e4f6fe5403201245d8ac58ef1a130ce5b66d0c74` |
| `alegreya-latin-ext-700-normal.woff2`      | Alegreya, 700, Latin extended      | `@fontsource/alegreya` 6.0.2      | `60afbdd1eed3cadcfabab8b16a91a098f2838141deea61b1ed41752b29522837` |
| `alegreya-sans-latin-500-normal.woff2`     | Alegreya Sans, 500, Latin          | `@fontsource/alegreya-sans` 6.0.2 | `3641edd8cc8ab69b47f4a93e56deb03d0351dc142a0ef59b2931708836e1d413` |
| `alegreya-sans-latin-700-normal.woff2`     | Alegreya Sans, 700, Latin          | `@fontsource/alegreya-sans` 6.0.2 | `2c71b1491caeda4f4da959e27b037d4e7df5ca463c002a8764bc3a4713e2dfbf` |
| `alegreya-sans-latin-800-normal.woff2`     | Alegreya Sans, 800, Latin          | `@fontsource/alegreya-sans` 6.0.2 | `21be5dd433239ba527bb20ad32fa9b10f442aaaa3bbc65abecbbbdbd2fade5fa` |
| `alegreya-sans-latin-ext-500-normal.woff2` | Alegreya Sans, 500, Latin extended | `@fontsource/alegreya-sans` 6.0.2 | `4030f427e2bb968f3e64ac104173e5a36b05f1cd363050275d94d72c56097dcc` |
| `alegreya-sans-latin-ext-700-normal.woff2` | Alegreya Sans, 700, Latin extended | `@fontsource/alegreya-sans` 6.0.2 | `55c4e29bb2149d5aee9984355cf91e74afd4af934ba5a73c89e8bcd690cc618b` |
| `alegreya-sans-latin-ext-800-normal.woff2` | Alegreya Sans, 800, Latin extended | `@fontsource/alegreya-sans` 6.0.2 | `5955f4fb8ab70554831429b1d2f11855456ba685310ff38c290dd3a143293b91` |

## Wanderglobe: label fonts

In `packages/wanderglobe/assets/fonts/`, from the npm packages named. All are under the SIL Open Font License 1.1, whose text with the copyright lines is `OFL.txt` in the same folder and ships with the package.

| File                                | Font                     | Copyright                                                                                  | From                            |
| ----------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------ | ------------------------------- |
| `eb-garamond-latin-500-italic.woff` | EB Garamond, 500, italic | 2017 The EB Garamond Project Authors                                                       | `@fontsource/eb-garamond` 5.3.0 |
| `fira-sans-latin-500-normal.woff`   | Fira Sans, 500           | 2012-2016 The Mozilla Foundation and Telefonica S.A. (the font); Google Inc. (the package) | `@fontsource/fira-sans` 5.3.0   |
| `fira-sans-latin-600-normal.woff`   | Fira Sans, 600           | 2012-2016 The Mozilla Foundation and Telefonica S.A. (the font); Google Inc. (the package) | `@fontsource/fira-sans` 5.3.0   |
