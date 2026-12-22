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

A character draws as **one merged skinned mesh** (body, hair, worn armor) plus one mesh for its held items. Triangles of the body under a worn piece are left out when the mesh is built, by body region, so skin cannot show through a sleeve. Dyes and wear are per-vertex material indices into a small palette, so a recolor needs no new texture and no new draw.

A **people** is a record: proportions per bone (length and thickness), limits for height and build, skin palettes, parts it may wear, and extra parts of its own. Peoples are data the history simulation can later write; the ones shipped now are placeholders with neutral names. The troll takes its idea from folklore and from the mood of John Bauer's paintings: very large, slow, long-nosed, bark-skinned, with moss on the shoulders. No drawing of his is copied or traced.

### 3. The pose core

Clips resample at load to 30 Hz on flat `Float32Array`s: one quaternion per bone and a translation for the root and pelvis. A pose is a weighted, normalized sum; finding a key is an index, not a search. Order of evaluation each frame:

1. **Locomotion**: a blend over the local velocity, all clips on one phase that runs from left footfall to left footfall; or jump, fall, land, swim, sit, dead.
2. **Upper body**: stance, attacks, casts, blocks, talk; masked at the spine while moving, whole-body while standing.
3. **Additive**: breathing, flinches.
4. **Procedural**: hips toward the motion and chest toward the facing, lean, look-at, foot IK with the pelvis dropped to the lower foot.

Actions enter by inertialization: the new clip plays at once and the difference from the old pose decays.

### 4. In place, not root motion

The controller moves the body and the clip never does. In tab-target combat the rules place a fighter; a lunge that moved its body would change who is in reach. The import strips horizontal root travel and stores each locomotion clip's own speed, from which the playback rate follows. The price is foot sliding whenever the two disagree, so a check measures it for each clip.

### 5. Rules to clips

Combat and movement events pick clips; no input waits for one. An attack's `impact` marker is placed on the rules' wind-up end by its playback rate. Clips are named by **role** (`attack.oneHanded.1`), and one table maps roles to library clips, so a missing clip shows in a check rather than in play.

### 6. Level of detail

Full pose and IK near the camera; then half and quarter rate with the last pose held; then no IK. For the population of living adventurers, a documented plan only: bake the roles a crowd needs (idle, walk, run, sit, talk) to a texture of bone matrices, one row per frame, and draw each body and outfit kind as one instanced mesh whose vertex shader reads its row. A 65-bone rig at 30 Hz takes 65 × 3 × 8 bytes, about 1.6 KB, a frame in half floats; twenty seconds of clips fit in 1 MB.

### 7. Our own parts

The packs are a starting stock. Nornir will need weapons, armor, hair, faces and whole peoples that Quaternius does not make (Niklas, 2026-12-22), so the pipeline treats a pack as one source among several. A part is a mesh and a manifest record (slot, body regions covered, dye channels, item types, peoples), and nothing after the manifest knows where the part came from. Three sources, in order of cost:

1. **Rigid parts in code**: weapons, shields, buckles, lanterns, tusks. A JSON spec becomes a mesh, as the engine's models do, with a grip frame that says where the hand closes and which way the edge points. Blade, guard, grip and pommel are separate pieces, so a culture's style can combine them.
2. **Skinned parts derived from the body**: tunics, robes, bracers, masks. A region of the body mesh is pushed outward, cut and shaped by a spec, and keeps the body's bone weights; it then bends with every clip without hand-painted weights.
3. **Skinned parts from a file**: anything modeled in Blender by Niklas or another author. The importer accepts any glTF on the universal skeleton; where a mesh has no weights, it copies them from the nearest point of the body.

Every part, ours included, passes the same checks: skeleton, weights that sum to one, region cover, triangle budget and clipping. The troll is the first test of sources 1 and 2: its nose, moss, tusks and tail are in no pack.

## Decision

Niklas, 2026-12-22 (the brief): the system above, its assets, stages and budgets. The choices within it are D-899 onward in the decision log.
