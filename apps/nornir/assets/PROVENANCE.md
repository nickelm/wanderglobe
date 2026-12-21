# Nornir's run-time assets

Every file under `apps/nornir/assets/` that Nornir loads at run time, with where it came from and under which license (D-698). Only CC0 assets are loaded; each is drawn inside the engine's light (or, on the proving ground, the page's own, D-826). Vite serves this folder as the site's public directory (`apps/nornir/vite.config.ts`), so a file here is fetched at `import.meta.env.BASE_URL` plus its path below (Rule 8).

## `models/wolf.glb`

- **What.** The wolf of Quaternius's _Ultimate Animated Animals_ pack: one skinned mesh of 1,962 triangles on 51 joints, four flat materials (`Main`, `Nose`, `Main_Light`, `Eyes_Black`), no textures; twelve clips: `Attack`, `Death`, `Eating`, `Gallop`, `Gallop_Jump`, `Idle`, `Idle_2`, `Idle_2_HeadLow`, `Idle_HitReact1`, `Idle_HitReact2`, `Jump_ToIdle`, `Walk`.
- **Author.** Quaternius (https://quaternius.com).
- **Source.** The pack's page, https://quaternius.com/packs/ultimateanimatedanimals.html, from its public download folder (glTF subfolder, file `Wolf.gltf`, made by Khronos glTF Blender I/O v1.6.16); downloaded 2026-12-21 for WP-2.127 (D-709 names the pack).
- **License.** CC0 1.0 Universal (Public Domain Dedication), https://creativecommons.org/publicdomain/zero/1.0/, as stated on the pack's page and in its `License.txt`: "LowPoly Models by @Quaternius … License: CC0 1.0 Universal (CC0 1.0) Public Domain Dedication".
- **Changed.** The format only: the glTF's embedded base64 buffer packed as the binary chunk of a GLB (1,920,232 bytes from the glTF's 3,175,890); the geometry, the skin, the materials and the clips are byte for byte the same.
- **Used by.** The proving page's wolves (`src/app/proving/gltfWolf.ts`), scaled to 1.9 m from nose to tail's tip and lit flat-shaded by the page's lights.
