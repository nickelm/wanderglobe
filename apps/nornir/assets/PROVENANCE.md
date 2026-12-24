# Nornir's run-time assets

Every file under `apps/nornir/assets/` that Nornir loads at run time, with where it came from and under which license (D-698). Only CC0 assets are loaded; each is drawn inside the engine's light (or, on the proving ground, the page's own, D-826). Vite serves this folder as the site's public directory (`apps/nornir/vite.config.ts`), so a file here is fetched at `import.meta.env.BASE_URL` plus its path below (Rule 8).

## `models/wolf.glb`

- **What.** The wolf of Quaternius's _Ultimate Animated Animals_ pack: one skinned mesh of 1,962 triangles on 51 joints, four flat materials (`Main`, `Nose`, `Main_Light`, `Eyes_Black`), no textures; twelve clips: `Attack`, `Death`, `Eating`, `Gallop`, `Gallop_Jump`, `Idle`, `Idle_2`, `Idle_2_HeadLow`, `Idle_HitReact1`, `Idle_HitReact2`, `Jump_ToIdle`, `Walk`.
- **Author.** Quaternius (https://quaternius.com).
- **Source.** The pack's page, https://quaternius.com/packs/ultimateanimatedanimals.html, from its public download folder (glTF subfolder, file `Wolf.gltf`, made by Khronos glTF Blender I/O v1.6.16); downloaded 2026-12-21 for WP-2.127 (D-709 names the pack).
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, as stated on the pack's page and in its `License.txt`: "LowPoly Models by @Quaternius … License: CC0 1.0 Universal (CC0 1.0) Public Domain Dedication".
- **Changed.** The format only: the glTF's embedded base64 buffer packed as the binary chunk of a GLB (1,920,232 bytes from the glTF's 3,175,890); the geometry, the skin, the materials and the clips are byte for byte the same.
- **Used by.** The proving page's wolves (`src/app/proving/gltfWolf.ts`), scaled to 1.9 m from nose to tail's tip and lit flat-shaded by the page's lights.

## `characters/`

- **What.** The characters of P-051: `skins/` (each frame's body with its eyes and brows, and a file for each head of hair, beard and garment, all skinned to 65 bones), `rigid/` (weapons, shields and carried things, a file for each family), `clips/` (the animations, by what a character does), eight texture sets under `textures/` and `manifest.json`, which names them all. A `.glbz` is a gzipped GLB. Every name but the manifest's carries a digest of the content, so it changes with the file.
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
- **Our own.** The source `nornir`: the meshes from the specs in `tools/characters/specs/` and `tools/characters/garments/`, the texture set `nornir`, the clips of `tools/characters/authored.ts`, `authoredTroll.ts` and `authoredFoes.ts`, and the troll with its clothes and the great beard, modeled and painted by `tools/characters/troll/` and `beard.ts` (texture set `troll`; the troll's gear besides kilt and vest, from `troll/wardrobe.ts`, on the set `nornir`). The troll's eyes are those of the pack `bodies`, set into its head.
- **Changed.** Told pack by pack in `THIRD_PARTY.md` at the repository's root.
- **Used by.** The characters of the proving ground and the game, once the page draws them.
