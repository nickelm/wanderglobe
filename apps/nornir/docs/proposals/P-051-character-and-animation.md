# P-051: The player character and its animation

Status: in build order
Date: 2026-12-22
Origin: Niklas (2026-12-22, the brief of the player character system); lands the animation proposal of 2026-11-28
Phase: 2 (its close), with parts that carry into 5 to 7

## Question

How does Nornir draw and move a configurable humanoid: a body on Quaternius's universal rig, with a people, armor, weapons and a full set of animations, sixty times a second, with thirty others on screen?

**The earlier proposal.** `P-020-character-and-creature-animation.md` was written and accepted on 2026-11-28 on `claude/sharp-ride-ewbj3d` (commit `00ad8c4`) and never reached `main`. Its ids (P-020, D-091 to D-097) now name other things. This proposal takes its place under a new id (D-133). What stands and what changed:

| In the proposal of 2026-11-28                                                            | Now                                                                          |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Rigid parts on an 18-bone toy rig, meshes from JSON specs                                | Replaced: skinned CC0 meshes on the universal rig (D-697, D-698)             |
| Clips converted to JSON; KayKit first                                                    | Replaced: both Universal Animation Libraries, as GLB                         |
| The rules lead and the animation follows; no root motion; events drive clips             | Stands (section 4)                                                           |
| Poses on flat arrays instead of `AnimationMixer`                                         | Stands (section 3)                                                           |
| Phase-synced locomotion, inertialized actions, foot IK, lean, look-at, additive flinches | Stands                                                                       |
| Death without bodies: topple, rest, dissolve                                             | Stands, by the design's tone rules                                           |
| Generated creatures on a procedural gait engine                                          | Stands for phase 5; its text is in the commit above and is not repeated here |

## What the code has today

One rigid figure of 112 triangles that bobs 3 cm (`WalkerFigure`). The proving ground draws a skinned CC0 wolf with three's `AnimationMixer`, in three's own lights. `CharacterController` gives a local velocity, a heading, `onGround` and `lastFall`; it does not swim yet (WP-2.122). `Combat` announces wind-ups, blows, heals and deaths as events. The engine has no entry that draws a skinned mesh in the world's light: `litModelMaterial` reads the model kit's own vertex attributes.

## Recommendation

### 1. Layers

| Where                                             | What                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/wanderglobe/src/render/world/entities/` | `EntityLayer` and `entityMaterial`: a game's rigid and skinned meshes in the world's sun, sky, shadows, tunnels and fog; nothing else |
| `apps/nornir/src/game/items/`                     | slots, item types, weapon classes, rarity, materials, the seeded gear generator and its names; headless                               |
| `apps/nornir/src/game/character/appearance.ts`    | peoples, body parameters and their limits, the saved record; headless                                                                 |
| `apps/nornir/src/game/animation/`                 | the pose core: rig, clips, sampling, blending, masks, additive layers, IK, the state machine; plain numbers, tested in Node           |
| `apps/nornir/src/app/character/`                  | loading the GLBs, building one merged skinned mesh per character, materials, sockets, the creator screen, the gallery                 |
| `apps/nornir/tools/characters/`                   | the offline import pipeline and the checks                                                                                            |

### 2. Body, peoples and equipment

A character draws as **one merged skinned mesh** (body, hair, worn armor) plus one mesh for its held items. Triangles of the body under a worn piece are left out when the mesh is built, by body region, so skin cannot show through a sleeve. Dyes come from a mask texture with four dye channels (D-908), so a recolor needs no new texture and no new draw.

A **people** is a record: proportions per bone (length and thickness), limits for height and build, skin palettes, parts it may wear, and extra parts of its own. Peoples are data the history simulation can later write; the ones shipped now are placeholders with neutral names. The troll takes its idea from folklore and from the mood of John Bauer's paintings: very large, slow, long-nosed, bark-skinned, with moss on the shoulders. No drawing of his is copied or traced.

### 3. The pose core

Clips resample at load to 30 Hz on flat `Float32Array`s: one quaternion per bone and a translation for the root and pelvis. A pose is a weighted, normalized sum; finding a key is an index, not a search. Order of evaluation each frame:

1. **Locomotion**: a blend over the local velocity, all clips on one phase that runs from left footfall to left footfall; or jump, fall, land, swim, sit, dead.
2. **Upper body**: stance, attacks, casts, blocks, talk; masked at the spine while moving, whole-body while standing.
3. **Additive**: breathing, flinches.
4. **Procedural**: hips toward the motion and chest toward the facing, lean, look-at, foot IK with the pelvis dropped to the lower foot.

Actions enter by inertialization: the new clip plays at once and the difference from the old pose decays.

### 4. In place, not root motion

The controller moves the body and the clip never does. In tab-target combat the rules place a fighter; a lunge that moved its body would change who is in reach. The import strips horizontal root travel and stores each locomotion clip's own speed, from which the playback rate follows. The price is foot sliding whenever the two disagree, so a check measures it for each clip. The library's sword blows and hook lunge up to 1.7 m, so the one-handed cuts and the hook are our own, struck from planted feet.

### 5. Rules to clips

Combat and movement events pick clips; no input waits for one. An attack's `impact` marker is placed on the rules' wind-up end by its playback rate. Clips are named by **role** (`attack.oneHanded.1`), and one table maps roles to library clips, so a missing clip shows in a check rather than in play. A blow told while another is on its way waits for that one to land; two that land within 0.1 s show as one. A spell goes with what the hands hold: a free left hand, a staff, a raised blade beside a shield or on a two-handed weapon, or the free right hand of an archer.

A long thing in the hand or on the back lies on the ground where it would go into it, when its bearer sits or falls (`aground.ts`).

### 6. Level of detail

Full pose and IK near the camera; then half and quarter rate with the last pose held; then no IK. For the population of living adventurers, a documented plan only: bake the roles a crowd needs (idle, walk, run, sit, talk) to a texture of bone matrices, one row per frame, and draw each body and outfit kind as one instanced mesh whose vertex shader reads its row. A 65-bone rig at 30 Hz takes 65 × 3 × 8 bytes, about 1.6 KB, a frame in half floats; twenty seconds of clips fit in 1 MB.

### 7. Our own parts

The packs are a starting stock. Nornir will need weapons, armor, hair, faces and whole peoples that Quaternius does not make (Niklas, 2026-12-22), so the pipeline treats a pack as one source among several. A part is a mesh and a manifest record (slot, body regions covered, dye channels, item types, peoples), and nothing after the manifest knows where the part came from. Three sources, in order of cost:

1. **Rigid parts in code**: weapons, shields, buckles, lanterns, tusks. A JSON spec becomes a mesh, as the engine's models do, with a grip frame that says where the hand closes and which way the edge points. Blade, guard, grip and pommel are separate pieces, so a culture's style can combine them.
2. **Skinned parts derived from the body**: tunics, robes, bracers, masks. A region of the body mesh is pushed outward, cut and shaped by a spec, and keeps the body's bone weights; it then bends with every clip without hand-painted weights.
3. **Skinned parts from a file**: anything modeled in Blender by Niklas or another author. The importer accepts any glTF on the universal skeleton; where a mesh has no weights, it copies them from the nearest point of the body.

Every part, ours included, passes the same checks: skeleton, weights that sum to one, region cover, triangle budget and clipping. The troll is the first test of sources 1 and 2: its nose, moss, tusks and tail are in no pack.

### 8. Crowds: the plan for baked figures (not built)

**When.** The live figures carry the player and thirty others (`gallery.html?bench=31` measures them). A market, a pilgrimage or a siege in phase 5 needs hundreds. Build this when a place in the game wants more than about sixty people within 60 m, or when the bench fails its 16.7 ms on the player's machine with the pose or the draws to blame; not before, and not for looks.

**Why baked.** Each live figure costs the page a pose and the GPU two draws, one of them for the shadow. A pose takes about 0.17 ms (measured in the cloud's Chromium, on a shared processor). A thousand people at one pose in six frames would take 1000 / 6 × 0.17 = 28 ms a frame and 2,000 draws. A baked figure costs the page 32 bytes a frame and no draw of its own.

**What is baked.** The clips a crowd does: idle, walk, run, sit, rest on the ground, two ways of talking, gather and cheer. At the clips' own 30 frames a second these are 76 + 41 + 29 + 51 + 97 + 89 + 76 + 157 + 58 = 674 rows. A row holds the skin's matrices, bind pose worked in, of one body. The rig has 65 bones; the 30 of the fingers follow the hand at that distance, which leaves 35, and the two things a hand holds make 37.

| Form                         | A bone   | A row | 674 rows | Nine bodies |
| ---------------------------- | -------- | ----- | -------- | ----------- |
| 3 × 4 matrix, half floats    | 24 bytes | 888 B | 0.60 MB  | 5.4 MB      |
| Dual quaternion, half floats | 16 bytes | 592 B | 0.40 MB  | 3.6 MB      |

The matrices win: a people's proportions stretch its bones, which a dual quaternion cannot hold, and 1.8 MB is not worth a second kind of skinning. Half floats step by 1 mm between 1 and 2 m from the middle and by 2 mm up to 4 m, a troll's size. Nine bodies are the four human-like peoples in two frames and the troll in one, each at its regular build. Heights differ by a scale per person, builds not at all. The texture is an array of nine layers, 111 texels (37 bones × 3) by 674 rows, `rgba16float`. The page's worker bakes it with the pose core that is there: 9 × 674 × 0.17 ms is about a second, once, in the background; nothing is added to the download.

**The vertex shader.** An instance is 32 bytes: the place from the camera (3 floats) and the heading; the clip's first row and length, its rate and the instance's phase; the dye row, the body's layer, the size and the dissolve. The row is `first + floor(fract(phase + time × rate) × length)`, so a person who goes on doing the same thing needs no word from the page. There is no blend between rows: at 30 rows a second and 28 m nobody sees a step. Two bones a vertex are enough there (80% of the far meshes' vertices have no more today), so a vertex reads 2 × 3 = 6 texels in place of the 12 of four bones. The rest of the material is the live figure's.

**How looks vary.** Whole outfits merged ahead of time, by the worker that merges the live ones: for each body four outfits of the culture (two of common clothes, one of the watch, one of the well-off), so 9 × 4 = 36 meshes a culture. Hair and skin come with the dyes: an instance names a row of the dye table, which holds 128 characters today and at 1,024 rows of 8 texels takes 131 KB. Two hundred rows a culture, and a street has no twins next to each other. The far mesh of a figure has on average 1,750 triangles and 2,035 vertices (36 bytes each); a fourth level of about 500 triangles and 700 vertices is new work for the import. Together 2,735 × 36 + 2,250 × 3 × 2 bytes are 112 KB an outfit, 4 MB a culture, 12 MB for three.

**Near and far.**

| From the camera           | Drawn as                                                    |
| ------------------------- | ----------------------------------------------------------- |
| to 28 m (16 body heights) | live, at most 40; the live levels of detail as today        |
| 28 to 60 m                | baked, the far mesh, with a shadow                          |
| 60 to 250 m               | baked, the fourth level, no shadow; 17 pixels tall at 120 m |
| beyond                    | not drawn: 8 pixels at 250 m and 1080 lines                 |

The border lies at 16 body heights because the live figure takes the far mesh there itself: both draw the same triangles.

**Going over and back.** Walk and run are baked from left footfall to left footfall, and the live blend runs on the same phase, so a walker goes over by handing on its phase, its speed and its place, in one frame. Whoever does something without a row stays live until it is over; a fight is live to its end, within the 40. Where the poses differ (a talk that began with a turned head), both are drawn for 0.2 s and exchange pixels through the dissolve the material has. Back again: the live figure is asked for at 32 m, takes 27 ms in the worker and is made at two a frame; its animator starts at the instance's phase with `snap`, and takes over at 28 m or when it is ready. A border is crossed again only 10% further on. Baked feet do not find the ground: on a slope of 20° a stride of 0.35 m is off by up to 13 cm, which is 5 pixels at 28 m and the price of the plan.

**Cost of a thousand** (150 of them between 28 and 60 m, 850 beyond, and the 40 live ones as today), counted, not measured:

| What                  | Sum                                                                     |
| --------------------- | ----------------------------------------------------------------------- |
| Triangles             | 150 × 1,750 × 2 (shadow) + 850 × 500 = 0.95 million; 31 live ones: 0.31 |
| Vertices, texels read | 150 × 2,035 × 2 + 850 × 700 = 1.2 million, 7.2 million texels           |
| Draws                 | one per outfit and level in the picture: 36 × 2 + 36 for shadows = 108  |
| Sent to the GPU       | 1,000 × 32 bytes = 32 KB a frame, where people move                     |
| The page's work       | culling and sorting 1,000 places into 72 lists: under 0.5 ms            |
| Memory                | 5.4 MB of poses, 4 to 12 MB of meshes, 0.1 MB of dyes                   |

That should be one to two milliseconds on a laptop's GPU and three to four on a phone's, where 400 is the better number. These two are guesses from the vertex count until the bench says otherwise; it takes `?bench=` for baked figures as its first test.

**What the engine would need.** `entityMaterial` draws an `InstancedMesh` already, in the world's light. Three things are missing, all on the world track: an entity that stands for many places (`EntityLayer` keeps one float64 place, one sphere to cull by and one light under the rock per entity; a batch needs them per instance, and the place written camera-relative each frame), the objects' shadow pass for such a batch with its own count of instances, and a position and normal from the game's vertex shader in both passes, as the live figures hand in theirs. The game keeps the rest: who stands where, which clip, which outfit.

## Decision

Niklas, 2026-12-22 (the brief): the system above, its assets, stages and budgets. The choices within it are D-899 onward in the decision log.
