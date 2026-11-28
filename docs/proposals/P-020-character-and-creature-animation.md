# P-020: Character and creature animation

Status: prioritized
Date: 2026-11-28
Origin: Niklas (2026-11-28); `docs/design.md`, Section 14 ("animation, character models and combat feel are acknowledged challenges")
Phase: 2 (the player's locomotion), 5 (combat, mobs, creatures), 6 (townsfolk and emotes), 8 (mounts)

## Question

How do Wanderglobe's characters and creatures move, so that motion reads as believable and charming in the low-poly, flat-shaded, toy-like style, with as much procedural behavior as practical? The brief asks for a hybrid: canned clips as the base for humanoids (idle, walk, run, jump, swim, attack, cast, hit, death, emotes), with procedural layers on top (foot IK on uneven terrain, lean on turns, head look-at, hit reactions, smooth blending), and fully procedural locomotion for creatures that are not humanoid, whose body plans may themselves be generated. The proposal also covers where clips may come from and under which licenses, the animation state machine and its fit with tab-target, stick-and-face combat, performance budgets for many actors, level of detail for distant actors, and the work packages.

## What the code has today

An audit of the repository on 2026-11-28 finds one figure and no animation system.

- **The walker's figure.** `src/data/models/figure-walker.json` is a spec of class `person`: a six-sided torso cylinder, an icosphere head, and mirrored boxes for the legs, arms and boots. By my count of its parts it has 112 triangles (torso 20, head 20, six boxes of 12), inside the class budget of 60–150 (`MODEL_BUDGETS.person` in `src/render/common/models/spec.ts`, and `docs/visual-style.md`, "Polygon Budgets"). The limbs are single boxes: no elbows, knees, hands or neck.
- **How it moves.** `WalkerFigure.place` in `src/app/walker.ts` places one rigid group at the feet, turned to the walker's heading in the local east-north-up frame, and adds a vertical bob of 3 cm on `|sin(4 · walked)|`. Nothing swings, bends or leans. The figure is a lit mesh plus an inverted-hull ink mesh, both camera-relative (Rule 4), with `frustumCulled` off.
- **The walker.** Walk 1.6 m/s, run 5.5 m/s, a slope limit of 50°, a wading depth of 0.6 m; one ground query per frame through `groundAt`, the drawn surface where a tile is resident (Rule 12). No jump, swim, mount or backpedal. P-019 (D-090) sets new speeds (walk 2.5, run 9, swim 4 m/s; ground mounts 18–25, flying mounts 40–60 m/s) and adds jump, swim and a flying mount in phase 2.
- **Hinged parts.** The spec format already has animation channels (`swing`, `hinge`, `turn`, `fold`, `extend`) on parts that turn about a hinge, and `buildAnimatedModel` in `src/render/common/models/builder.ts` splits a spec into a static body and one piece per hinged part, mirrored pieces included. Nothing in `src/render/` drives these pieces today; the rotors (windmills, waterwheels) use the same builder. This is a rigid, one-joint-per-part mechanism with no hierarchy.
- **No skinning, clips or loaders.** No file in `src/` or `tools/` uses `SkinnedMesh`, `Skeleton`, `AnimationMixer`, `GLTFLoader` or a `.glb`. The repository loads no external asset beyond two fonts (D-014: figures come from specs, "no hand-modeled or photographic assets").
- **No creatures, mobs or townsfolk.** `src/game/` and `src/history/` hold only an `index.ts`. P-014 and D-063 define mob families per biome and god aspect; P-016 (D-070, D-073) asks that no diorama state shows a body.
- **Instancing.** Trees draw as `InstancedBufferGeometry` with per-instance attributes (`src/render/world/forest/forestLayer.ts`); that pattern extends to actors.
- **three.js r187.** I unpacked `three@0.187.0` from npm to check. `src/nodes/accessors/Skinning.js` skins one `SkinnedMesh` per draw (bone matrices per skeleton) and offers `computeSkinning` into a storage buffer; `BatchedMesh` has no skinning path. The addons include `CCDIKSolver` and `SkeletonUtils` (with `retargetClip`).
- **Frame budget.** The render scale holds a target of 33 ms (`renderScale.ts`, `targetMs = 1000 / 30`) on the reference laptop (the G14, D-077).

In short: the figure is a rigid statue that bobs. Everything below is new.

## Principles

Five principles follow from the pillars and the style guide. Each later choice refers back to one of them.

1. **Toys, not people.** The figures are blocky and toy-like (`docs/visual-style.md`, "People"). Toys animate as rigid parts on joints, like a Playmobil figure or a wooden artist's mannequin, never as soft skin. Flat shading makes every bent triangle visible, so rigid parts look clean where smooth skinning on a 150-triangle mesh looks broken.
2. **Pose-to-pose with snap.** Charm comes from clear key poses, anticipation before an action, overshoot after it, and squash on landing: the old Disney principles, which work on rigid parts too (a box scales). Motion capture alone looks floaty on a toy; clips get a "toy pass" that sharpens them.
3. **The rules lead, the animation follows.** In tab-target combat the rules decide when a swing lands or a spell releases (D-054). The animation never delays input, never moves the character (no root motion), and always shows a rule event within one frame.
4. **Procedural where the world varies.** The ground, the target, the turn and the size of a creature vary without end; clips cannot cover them. Clips cover what is authored and repeats (a sword swing, a wave); procedure covers what the world decides (where a foot lands, where the head looks, how a seven-legged thing walks).
5. **Cheap at a distance.** Most actors on screen are far away. A figure 1.8 m tall seen with a 50° vertical field of view at 1080p is 74 px tall at 30 m, 19 px at 120 m, 6 px at 400 m and 2 px at 1 km. Detail follows those pixels, as the terrain's level of detail follows screen-space error.

## Options

### A. How a figure is bound to its skeleton

1. **Rigid parts on bones (recommended).** Each spec part names a bone; every vertex of the part follows that one bone. The builder writes a bone index per vertex; there are no weights. Joints hide behind overlapping parts and the ink outline, as on a toy. Long lofted bodies (a serpent, a tail, a caterpillar) bind each cross-section ring to its own bone, so the faces between two rings stretch between two bones: a chain of rigid rings that bends smoothly enough at a few dozen triangles.
2. **Smooth skinning with weights.** Standard for realistic characters. On 150 triangles it gives rubbery elbows and kinked facets, needs weight painting that a JSON spec cannot express well, and costs four bone fetches per vertex instead of one.
3. **The existing hinged pieces.** One joint per part and no hierarchy: a forearm cannot follow an upper arm. Good enough for doors and windmills, and it stays for them.

### B. Where the humanoid clips come from

1. **CC0 clips, converted offline into the repository's own clip format (recommended).** A tool reads a CC0 GLB, retargets its clips onto the toy rig, applies the toy pass, and writes compact JSON under `src/data/anims/`, with a provenance file naming the source, the pack, the version and the license text. The game never loads a GLB at run time and ships no external mesh. Clips stay reviewable as text and diffable, as D-014 wants of models.
2. **Load GLBs at run time** with `GLTFLoader` and `AnimationMixer`. Fastest to try, but it ships external meshes the game would not use, brings three's animation system with its per-object property bindings (costly for hundreds of actors), and breaks the rule of no external assets.
3. **Author every clip in house as key poses.** A clip as a handful of poses with easing ("contact, down, passing, up" for a walk), written as JSON degrees per bone or posed in the model viewer. Fully original and very much in the toy spirit, but slow for 40 or more clips, and hard to make a run or a swim look weighty.

The recommendation combines B1 and B3: import the bulk, then hand-tune and add stylized clips as key poses in the same format.

### C. Creature locomotion

1. **Procedural gaits on IK legs (recommended)** for everything with legs that is not a humanoid, and for humanoid monsters with odd proportions where clips break.
2. **Canned clips per creature,** as Quaternius's monster packs provide. Each clip fits one body; generated body plans would need a clip per variant.

### D. Creature bodies

1. **Generated body plans from family templates (recommended).** A family template (wolf-like, spider, beetle, wyrm, bird, brute) gives ranges; a seeded draw gives one body plan; the plan yields a model spec, a rig and gait parameters at once.
2. **Hand-written specs per creature.** Simple, but it contradicts pillar 1 and limits variety to what someone writes.

## Recommendation

### 1. The toy rig

**One canonical humanoid rig** of 18 bones and four sockets:

| Bones                                                          | Count | Notes                                                      |
| -------------------------------------------------------------- | ----- | ---------------------------------------------------------- |
| root, pelvis, spine, chest, neck, head                         | 6     | root on the ground under the pelvis, never animated in X/Z |
| upperArm, foreArm, hand (left and right)                       | 6     | hands are mittens; no fingers                              |
| thigh, shin, foot (left and right)                             | 6     | the foot includes the toes                                 |
| sockets: weapon (right hand), offhand (left hand), back, crown | 4     | no geometry; gear and sheathed weapons attach here         |

The spec gains `rig: "humanoid"` and a `bone` on each part; the builder emits a `boneIndex` attribute and the rest pose. `figure-walker` grows elbows, knees, hands and a neck: twelve boxes and two blobs come to about 184 triangles, or about 160 with the hidden end faces at joints dropped. **The `person` budget should rise to 60–200 for rigged figures** (a decision below).

**Proportions vary by bone length.** Generated peoples (phase 3) differ in build: short legs and a wide chest, long arms, a big head. Because clips store rotations, not positions, the same clip plays on every build; root height scales with leg length, and foot IK fixes the remaining contact. The style guide's rule holds: variation from color groups and scale, never finer geometry.

**Creature rigs** come from their body plans (section 5): a spine chain, legs of two or three segments, a neck chain, a tail chain, jaw and wing hinges.

### 2. Clip sources and licenses

**Caveat on verification.** This session's network could not reach the creators' pages (quaternius.com, its itch.io pages, kenney.nl, kaylousberg.itch.io, helpx.adobe.com and opengameart.org all failed to resolve on 2026-11-28). The facts below come from search-engine extracts of those pages and from secondary reports. The import package (AN-2) reads each primary page, stores its license text with the clips, and stops if any fact below turns out wrong.

| Source                                     | License (as reported)                        | Commercial | Raw files in a public repo | Attribution | Rig and content                                                                                                 | Verdict                                                      |
| ------------------------------------------ | -------------------------------------------- | ---------- | -------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Quaternius, Universal Animation Library 2  | CC0 1.0                                      | yes        | yes                        | no          | 130+ clips on one humanoid rig, root motion on and off; FBX, GLB, Blend; the free tier is a subset (about 70%)  | **primary candidate**                                        |
| Quaternius, Universal Animation Library    | CC0 1.0                                      | yes        | yes                        | no          | 120+ clips; a 65-bone rig with names in the style of the Unreal mannequin (one unverified report)               | candidate                                                    |
| KayKit Character Animations (Kay Lousberg) | CC0 ("no attribution required")              | yes        | yes                        | no          | 133 clips on `Rig_Medium` and `Rig_Large`, made for chunky stylized adventurers; melee, ranged and spellcasting | **primary candidate**, closest in proportion                 |
| Kenney, Mini Characters, Blocky Characters | CC0                                          | yes        | yes                        | no          | 32 and 27 clips on Kenney's own simple rigs; blocky, short-limbed figures                                       | proportion reference and fallback locomotion                 |
| Quaternius, Ultimate Monsters              | CC0                                          | yes        | yes                        | no          | 50 monsters with walk, run, attack, death                                                                       | reference for creature timing only                           |
| three.js RobotExpressive                   | CC0                                          | yes        | yes                        | no          | a dozen clips, a small rig                                                                                      | test fixture for the importer                                |
| Mixamo (Adobe)                             | Adobe terms; royalty-free use in games       | yes        | **no**                     | no          | `mixamorig:` rig, about 65 bones; the FAQ forbids distributing "character or animation raw files"               | **excluded**: a public repo and static site expose the files |
| CMU motion capture database                | "free for all uses" (reported)               | reportedly | reportedly                 | requested   | raw realistic mocap in BVH/ASF, needs heavy cleanup                                                             | not worth the cleanup                                        |
| Bandai Namco Research motion dataset       | CC BY-NC 4.0                                 | no         | —                          | yes         | stylized mocap                                                                                                  | excluded (non-commercial)                                    |
| Ready Player Me animation library          | custom license                               | —          | —                          | —           | about 200 clips; the service was reported closing on 2026-01-31 after an acquisition                            | excluded                                                     |
| Rokoko free packs                          | commercial use allowed; full terms not found | yes        | unclear                    | —           | mocap                                                                                                           | excluded until the terms are clear                           |

**Why Mixamo is out.** The static site and the public repository would serve every clip as a downloadable file. Even converted to JSON, the data is the animation itself, and Adobe's FAQ, as reported, bans redistributing raw animation files outside an embedded product. Converting a clip does not change who owns the motion. Mixamo may still serve as a reference to look at, never as a source of numbers.

**Why KayKit and UAL2 side by side.** UAL2 has the broadest library (swimming, climbing, emotes, many combat sets) but realistic proportions; KayKit's clips were made for chunky figures much like ours, so arm swings clear a wide torso and two-handed grips meet. AN-2 converts both, renders contact sheets on the toy rig, and picks per clip. Each clip's JSON names its source.

**Retargeting onto the toy rig.** The import tool (`tools/anims.import.ts`):

1. **Maps bones.** pelvis to pelvis; the first spine bone to `spine`; the upper spine bones composed into `chest`; the clavicle's rotation folded into `upperArm`; fingers dropped; toes folded into `foot`. The map is a small table per source rig.
2. **Transfers rotations as deltas from the rest pose** in a shared, world-aligned frame, so a T-pose source drives an A-pose target correctly; the toy rig's rest pose has the arms angled 20° out from the body, as a toy stands.
3. **Scales the root's vertical motion** by the ratio of hip heights and discards its horizontal motion (in-place clips; the controller moves the character).
4. **Marks footfalls automatically.** A foot whose height and speed both fall under a threshold is planted; the tool writes `footDown` and `footUp` markers, the phase markers the blender syncs on (left foot down at phase 0, right at 0.5).
5. **Applies the toy pass:** arm swing and spine bend amplified by about 1.2, holds on key poses, a squash of 6–10% on landings and hits (bone scale), and a 2–3 frame overshoot on arrivals. The factors are per-clip tuning values in the JSON.
6. **Bakes to 30 Hz** quaternion tracks, reduced to the keys needed for a 0.5° tolerance, quantized to four decimals, with a loop flag and named markers (`impact`, `release`, `footDown`, `footUp`).

A second-of-motion clip of 18 bones comes to roughly 3–8 KB of JSON after key reduction; fifty clips stay under half a megabyte before gzip.

**Optional: animating on twos.** Stepping a figure's pose at 12 or 15 poses per second, while the camera and world move at full rate, gives a stop-motion toy look (the film _Spider-Verse_ made it famous). It also halves the pose cost of distant actors. Worth a render test in AN-3; off by default.

### 3. The animation state machine

**Layers, evaluated in order each frame:**

| Layer         | Bones                          | Content                                                                                                                            |
| ------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1. Locomotion | all                            | a blend space over speed and direction; jump, fall, land; swim; seated (mounted, bench); dead                                      |
| 2. Upper body | spine, chest, arms, neck, head | combat stance, attacks, cast loops and releases, channels, emotes; masked to the upper body while moving, full body while standing |
| 3. Additive   | spine, chest, head, arms       | breathing (chest scale 1–2%), hit flinches by direction, weapon-weight offsets                                                     |
| 4. Procedural | per section 4                  | lean, torso twist, look-at, foot IK and pelvis, springs on secondary parts                                                         |

```mermaid
stateDiagram-v2
  [*] --> Ground
  state Ground {
    [*] --> Idle
    Idle --> Move: speed > 0.1 m/s
    Move --> Idle: speed < 0.1 m/s
    Idle --> TurnInPlace: facing off the feet by over 60°
    TurnInPlace --> Idle
  }
  Ground --> Air: jump or no ground
  Air --> Land: ground contact
  Land --> Ground
  Ground --> Swim: water deeper than wading
  Swim --> Ground
  Ground --> Seated: mount or sit
  Seated --> Ground
  Ground --> Dead: die event
  Air --> Dead: die event
  Dead --> [*]: dissolved
```

**Locomotion blend space.** Clips for forward walk and run, sidestep left and right, backpedal, and the diagonals by blending neighbors. The controller's local velocity picks the weights; the playback rate matches stride to speed (rate = speed / the clip's own speed, clamped to 0.8–1.25, beyond which the next clip takes over). All locomotion clips share a phase through their `footDown` markers, so walk blends into run without a foot skipping (sync groups, in the terminology of the big engines).

**Transitions.** Crossfades of 0.1–0.25 s inside the locomotion layer. Between actions (idle to swing, swing to flinch), inertialization: the new clip plays at once and the difference from the old pose decays over about 0.15 s. Inertialization evaluates one clip instead of two and never shows a half-blended mush pose, which matters for snappy toy motion and for cost.

**Jump.** Takeoff (0.1 s anticipation crouch; the controller lifts on the rule's frame, not after the crouch, so input never lags), a rising and a falling pose blended by vertical speed, and a landing whose squash and knee bend scale with impact speed. A small jump stays playful; a long fall lands heavy.

**Swim.** Idle treading and forward strokes, with the body pitched by the swim direction; the head stays above the water line by an IK offset.

**Clocks.** Animation runs on real elapsed time, never on world time, which the time controls speed up to 256× (WP-1.12).

**The driver interface.** D-083 keeps the game headless and lets the app drive the view. The animation layer therefore declares its own input type, and the app fills it each frame from the game's state:

```ts
interface ActorDrive {
  velocity: { forward: number; right: number; up: number }; // m/s, actor frame
  facing: number; // rad, the rules' heading
  ground: 'ground' | 'air' | 'water' | 'seated';
  stance: 'relaxed' | 'combat';
  lookAt: Vec3d | null; // planet-centered, m
  action: { clip: string; start: number; duration: number; mask: 'upper' | 'full' } | null;
  events: ActorEvent[]; // since last frame: hit, crit, block, parry, dodge, release, interrupt, die
}
```

### 4. Procedural layers

- **Foot IK on the one height function.** Each foot's target comes from the clip; while a foot is planted (from its `footDown` to its `footUp` marker), its ground point is sampled once at the plant and held, so a planted foot never slides. Analytic two-bone IK (law of cosines) bends the knee toward a pole ahead of the knee; the foot turns to the ground normal, clamped to ±30°. The pelvis drops by the lower foot's deficit so both feet reach, eased by a critically damped spring. Cost: two ground queries per step, plus the body's one per frame that the walker makes already. On today's 24 m facets this shows mostly on steep slopes; P-017's 3 m mesh near the player and its micro-relief make it matter more. Facet edges give normals that jump, so the foot's normal averages three samples across its length.
- **Lean.** Into turns, by lateral acceleration (about 1° per m/s², at most 12°), and forward with acceleration; a spring with slight overshoot returns it. A sprint start pitches forward, a stop rocks back: two small details that sell weight.
- **Torso twist.** The legs follow the motion direction and the chest follows the facing, split across pelvis, spine and chest up to 60°. A warrior circling a wolf sidesteps with the legs while the chest keeps facing the wolf.
- **Turn in place.** When the facing leaves the feet's heading by more than 60°, two quick steps of the foot planner (section 5) bring the feet round, as in the reference games' shuffle.
- **Head look-at.** Toward the current target in combat, toward the player for a townsfolk within 6 m, toward points of interest otherwise (a griffin overhead, a fire). Limits of ±70° yaw and ±40° pitch, split between neck and head, with a 0.2 s delay and a spring. A villager who turns to watch the player pass is one of the cheapest cozy cues there is.
- **Hit reactions.** A rule's hit event carries a direction and a severity. It plays an additive flinch chosen by direction (front, back, left, right) and adds an impulse to a spring on the spine and head; a critical hit adds a squash and a bigger impulse. Flinches never interrupt the upper-body action the rules keep running.
- **Springs on secondary parts.** Capes, tails, ears, antennae, plumes and hanging bags as damped spring chains (Verlet with angle limits), up to four links each, near actors only.
- **Blob shadow.** A soft, dark disc under each actor, shrinking and fading with the height of the feet above the ground. The style guide says figures cast no shadows yet; without a contact shadow, a jump or a hop reads as floating. One instanced draw for all actors.
- **Charm details.** Weight shifts and fidgets on long idles, a blink if a face has eyes (two tiny boxes that scale to zero), a little hop on a quest completed, a stretch after a long ride.

### 5. Procedural creatures

**A gait engine for any number of legs.** A gait is a cycle period T, a duty factor β (the fraction of the cycle a foot is planted) and a phase offset per leg. Patterns for the common plans:

| Plan                     | Gait                    | Phase offsets                                           | β         |
| ------------------------ | ----------------------- | ------------------------------------------------------- | --------- |
| Biped monster            | walk, run               | L 0, R 0.5                                              | 0.6, 0.35 |
| Quadruped                | walk (lateral sequence) | LH 0, LF 0.25, RH 0.5, RF 0.75                          | 0.7       |
| Quadruped                | trot                    | LF and RH 0, RF and LH 0.5                              | 0.5       |
| Quadruped                | gallop (rotary)         | LH 0, RH 0.1, RF 0.45, LF 0.55                          | 0.35      |
| Six legs                 | tripod                  | L1, R2, L3 at 0; R1, L2, R3 at 0.5                      | 0.55      |
| Eight legs               | alternating tetrapod    | L1, R2, L3, R4 at 0; R1, L2, R3, L4 at 0.5              | 0.65      |
| Many legs (centipede)    | metachronal wave        | leg i at i · 0.12 mod 1, the right side half a cycle on | 0.7       |
| Odd counts (five, seven) | metachronal wave        | as above, per side                                      | 0.65      |

**Size sets the pace.** Animals of very different sizes switch gaits at about the same Froude number, Fr = v² / (g h), with h the leg length: walk to trot near 0.5, trot to gallop near 2.5 (R. McNeill Alexander's dynamic similarity). The engine picks gaits by Froude number with hysteresis and sets the period from T ∝ √(h / g). A wolf with 0.5 m legs breaks into a trot at about 1.6 m/s; a troll with 2.5 m legs does at about 3.5 m/s and strides with a slower, heavier cadence. Generated creatures of any size then move plausibly without tuning, and a cartoon factor (cadence 10–20% quicker than nature) keeps them lively.

**Each foot.** While planted, a foot holds its ground point. When its phase says lift, or when it lags its rest point by more than a step length (for instance, after a sharp turn), it swings along an arc to a landing point predicted from the body's velocity: half the stance duration ahead of its hip's rest point, sampled on the one height function. Lift height is 15–30% of leg length, with a small overshoot on landing.

**Legs.** Two segments solve analytically with a pole (knees forward for biped legs, hocks backward for digitigrade hind legs, knees up and out for spiders). Three segments solve with FABRIK under joint limits, or analytically with the third segment at a fixed share of the reach. three.js's `CCDIKSolver` operates on `SkinnedMesh` bones, so the pose core carries its own solvers on flat arrays.

**Body.** Height and tilt come from the planted feet: front and rear pairs set pitch, left and right set roll, eased by a spring. A beetle climbing a slope tilts with it; a spider on a ridge drapes its legs down both sides.

**Spines.** Long bodies (wyrms, centipedes, serpents) follow the leader: each segment follows the path the head traced, from a ring buffer of head positions. Legless serpents add a lateral sine along that path.

**Actions.** Creatures have no clips. An attack is a short curve over a few procedural channels, timed to the same rule markers as a humanoid's swing: a lunge (body offset forward, head aimed at the target by IK, legs planted), a bite (the jaw hinge of the spec's `hinge` channel), a pounce (a ballistic arc), rearing up, a tail sweep, a wing buffet. Hit reactions are spring impulses on the body and the head. Death is a topple and the same dissolve as a humanoid's.

**Generated body plans.** A plan is a plain, seeded record:

- **Body:** 1–3 segments (a spider's head and abdomen, a beetle's three) as lofts with length, width, height and taper.
- **Legs:** pairs (0, 1, 2, 3, 4, or many), attachment points along the body, 2–3 segments with length ratios, stance width, knee direction.
- **Neck and head:** length in segments, a head preset (snout, beak, round, mandibles), a jaw.
- **Tail:** 0–8 segments with taper.
- **Appendages:** wings (the spec's `wing` part), horns and spikes (frustums), antennae.
- **Colors:** the family's palette, tinted by a god aspect (D-055).

Constraints keep plans sound: the rest body height lies at 70–85% of the legs' reach; the body's center lies inside the support polygon of the feet (so nothing looks as if it must fall over); the triangle budget of the class holds; and families stay distinct in silhouette (style principle 2), checked on silhouette renders. Family templates live as data (`src/data/creatures/*.json`) with ranges per parameter.

**Plans with reasons.** In keeping with pillar 1, the body follows the world: animals of a family grow larger in cold zones and keep shorter limbs and ears there (Bergmann's and Allen's rules), desert beetles carry pale chitin, and creatures near a fire aspect show emissive cracks. A player who notices that northern wolves are bulkier has discovered a rule, not a coincidence.

**Where it lives.** A body plan is world content, so it is drawn deterministically from the seed (Rule 5) by the encounter designer in `src/game/director/`. The renderer must not import `game` (Rule 6), so the plan crosses through the app as a plain record into a structurally identical type that the render side declares; a type-level test in `tests/` keeps the two in step.

### 6. Combat in tab-target, stick-and-face style

The rules (P-004, D-054) decide; the animation shows. Concrete cases:

- **Auto-attack.** Swings come every weapon speed (two to four seconds in the reference games). The clip's playback rate is set so its `impact` marker lands on the rule's hit time, within a frame; the wind-up stretches, the follow-through does not. Clips alternate (left, right, overhead) so a long fight does not repeat.
- **Cast-time spells.** On cast start, a precast loop holds the hands and gathers an effect (`src/render/world/effects/`); its length follows the cast time. On completion, a release clip of at most 0.5 s fires on its `release` marker. Moving cancels a cast in the rules; the animation then plays a 0.2 s fizzle back to the locomotion pose.
- **Instant spells and the global cooldown.** A release over the moving legs, masked to the upper body: a mage backpedals and flicks a frost bolt without breaking stride. Releases fit within the 1.5 s global cooldown with room to spare, so a chain of instants never queues animation behind the rules.
- **Channels.** A loop for as long as the channel lasts, arms held toward the target by IK.
- **Facing.** The player faces by turning the camera (P-019). Mobs turn toward their target at a limited rate (about 360° per second for a wolf, 120° for an ogre), with the turn-in-place shuffle; a ponderous boss that turns slowly gives the player a reason to move behind it.
- **Avoidance.** Dodge (a quick hop to the side), parry (the weapon snaps up), block (the shield arm comes up): short upper-body clips, so that the rules' outcomes read without a combat log.
- **Control effects.** Stun: a dazed sway with stars from the effects kit; fear: the locomotion layer runs away; root: the legs hold while the upper body keeps acting.
- **Telegraphs.** Big enemies wind up long and readable: an anticipation of 0.6–1.2 s before a heavy blow, in keeping with theme-park clarity. The wind-up length is a field of the ability, not of the clip.
- **Combat stance.** Entering combat switches idle and locomotion to a ready variant (weapon raised, knees bent); leaving combat eases back after a few seconds.
- **Death, without bodies.** The tone rules forbid gore and bodies that stay (`CLAUDE.md`, Tone Rules; `docs/visual-style.md`, "What to Avoid"; D-073: remains are graves and belongings, never bodies). A defeated actor topples (backward, with one small bounce), lies for about 1.5 s, then dissolves through the same ordered 4 × 4 dither that fades smoke puffs, with a small burst of puffs. A loot sparkle stays where it lay. Nothing bleeds.

### 7. Performance and level of detail

**Rendering many actors.** Because binding is rigid, an actor's skin needs one bone matrix per vertex. All actors of one model kind draw in one instanced draw (and one for the ink hull): the vertex node reads `boneMatrices[instanceIndex · B + boneIndex]` from a storage buffer, in TSL, as the forest layer reads its per-instance data. With B = 22 and a 3 × 4 matrix of 48 bytes, an actor costs about 1 KB a frame; 300 actors upload about 300 KB. Variation by color groups (a palette index per instance) and scale costs nothing. Gear (weapons, shields, helmets) draws as instanced parts bound to a socket bone. Per-actor `SkinnedMesh`es, by contrast, would cost two draws each, 600 draws for 300 actors.

**Evaluating poses.** A pose core on flat `Float32Array`s (clips at a fixed 30 Hz, so sampling needs no key search; normalized linear interpolation of quaternions; IK on the same arrays) instead of three's `AnimationMixer`, whose property bindings and `Object3D` bone hierarchy allocate and traverse far more than 22 bones need. A rough estimate on the reference laptop: 10–20 µs for a full near actor (three clips, IK, springs), 3–5 µs for a mid-range one, nothing on the CPU for distant ones.

**Tiers, by projected height.** Tiers follow pixels, not meters, so a 20 m dragon keeps detail as far as it deserves:

| Tier | Projected height                              | Distance for a 1.8 m figure | Content                                                        | Update           | Cap   |
| ---- | --------------------------------------------- | --------------------------- | -------------------------------------------------------------- | ---------------- | ----- |
| A0   | ≥ 60 px, or the player, the target, the party | under ~35 m                 | all layers: blending, IK, look-at, springs, flinches           | every frame      | 12    |
| A1   | 20–60 px                                      | 35–110 m                    | two clips, pelvis offset from one ground sample, head look-at  | every frame      | 48    |
| A2   | 6–20 px                                       | 110–370 m                   | one clip sampled on the GPU by a compute pass; no IK           | GPU, every frame | 250   |
| A3   | 2–6 px                                        | 370 m–1.1 km                | one pose per state (stand, walk, sit) with the bob, on the GPU | GPU              | 1,000 |
| —    | under 2 px                                    | beyond ~1.1 km              | not drawn                                                      | —                | —     |

Tiers switch with 15% hysteresis. Every tier samples the same clips at the same phase, so a change of tier changes the motion's detail, not its pose: no pop. When a tier is over its cap, its farthest actors drop a tier. Creatures follow the same tiers; the gait engine runs at A0 and A1, and A2 creatures play a gait baked from the engine at their size into a short loop.

**Budget.** On the reference laptop, at the 33 ms target, actors may take:

| Resource    | Budget                                          | Reference scene                                                                 |
| ----------- | ----------------------------------------------- | ------------------------------------------------------------------------------- |
| Main thread | ≤ 1.5 ms                                        | a market town: the player, 10 near, 40 mid, 150 far townsfolk; a camp of 8 mobs |
| GPU         | ≤ 1.0 ms                                        | the same, with ink outlines and blob shadows                                    |
| Draw calls  | ≤ 2 per model kind per tier, plus 1 for shadows | at most about 30                                                                |
| Memory      | ≤ 4 MB                                          | all clips, all rigs, all instance buffers                                       |

The benchmark of WP-1.11 gains a "market day" path through that scene, and the quality governor may lower the A0 and A1 caps before it lowers the render scale.

### 8. Where the code goes

| Path                                                                        | Contents                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/render/common/anim/`                                                   | the pose core: rigs, clips, blending, sync groups, inertialization, IK solvers, springs, the gait engine, body plan to spec. Plain TypeScript on typed arrays, tested in Node |
| `src/render/world/actors/`                                                  | the actor layer: instanced rigid skinning in TSL, tiers, caps, blob shadows, the GPU clip pass                                                                                |
| `src/render/common/models/`                                                 | the spec gains `rig` and `bone`; the builder emits `boneIndex` and the rest pose                                                                                              |
| `src/data/anims/`                                                           | clips as JSON, with `PROVENANCE.md` and the license texts                                                                                                                     |
| `src/data/creatures/`                                                       | creature family templates                                                                                                                                                     |
| `src/game/director/`                                                        | the seeded body-plan draw (phase 5)                                                                                                                                           |
| `src/app/`                                                                  | maps the game's state onto `ActorDrive` each frame                                                                                                                            |
| `tools/anims.import.ts`, `tools/anims.preview.ts`, `tools/gaits.preview.ts` | import, contact sheets, gait diagrams and filmstrips                                                                                                                          |

The model viewer (`viewer.html`) gains a clip list, a time scrubber, blend sliders and an IK slope, so clips are judged in the browser as models are.

### 9. Work packages

Numbered `AN-n` here; the build order gives them `WP-` numbers in their phases. Each lists its _done when_.

**Phase 2: the player's locomotion**, slotted after P-019's ground controller and before its flying mount.

- **AN-1 The toy rig and the pose core.** Spec fields `rig` and `bone`; rigid binding in the builder; the humanoid rig and a rigged `figure-walker` with elbows, knees, hands and neck; the pose core's data types; instanced rigid skinning with the ink hull; the walker swinging its limbs by a simple procedural cycle as the first proof. _Done when:_ the walker renders rigged in the app and in headless renders; 300 test figures in one view draw in two calls; Node tests cover binding and pose evaluation; the style guide's "People" and budgets say what the code does.
- **AN-2 Clip format and import.** `tools/anims.import.ts` with bone maps for UAL2, KayKit and the RobotExpressive fixture; retargeting, footfall markers, the toy pass, key reduction; `src/data/anims/` with provenance and license texts read from the primary pages; contact sheets (`tools/anims.preview.ts`) of each clip at eight phases on the toy rig, both sources side by side. Clips: idle, walk, run, sidestep both ways, backpedal, turn, jump (takeoff, rise, fall, land), swim (idle, forward). _Done when:_ each license is confirmed from its page and stored; contact sheets show every clip clear of the torso and with feet planted; `tests/scrub.test.ts` passes on the clip names.
- **AN-3 Locomotion state machine.** The layers, the blend space, sync groups, stride matching, crossfades and inertialization, jump, swim; driven by P-019's controller through `ActorDrive`. A render test of animating on twos. _Done when:_ a Node test measures foot slide during stance under 3 cm per step across the speed range; filmstrips of walk to run to stop, a jump and a swim read cleanly; no input waits on an animation.
- **AN-4 Procedural layers for humanoids.** Foot IK and pelvis on the one height function, lean, torso twist, turn in place, head look-at, springs, the blob shadow. _Done when:_ on a 30° slope both feet touch the drawn ground within 2 cm in a test; renders of a slope, a turn and a sidestep circle show the torso facing and the legs following motion.

**Phase 5: combat, mobs and creatures**

- **AN-5 Actor tiers and the crowd budget.** Projected-height tiers, caps, hysteresis, the GPU clip pass for A2 and A3, the market-day benchmark path. _Done when:_ the reference scene holds the budget of section 7 on the G14; a tier change shows no pop in a frame-difference check.
- **AN-6 Combat animation for humanoids.** Upper-body masking, combat stance, auto-attack sets per weapon kind, precast and release, channel, fizzle, dodge, parry, block, flinches by direction, control effects, death and dissolve; the event interface from the rules. _Done when:_ a scripted headless fight renders as a filmstrip; every `impact` and `release` lands within one frame of its rule event in a test; no state shows a body after 3 s.
- **AN-7 The gait engine.** Gait tables, Froude-based selection, step planner, two- and three-segment IK, body fit, follow-the-leader spines, procedural attacks. Biped monster, quadruped, spider and centipede as test plans. `tools/gaits.preview.ts` draws footfall diagrams (Hildebrand plots: one bar per foot, filled while planted) and filmstrips on flat and sloped ground. _Done when:_ the diagrams match the table's patterns; planted feet slide under 1 cm; thirty creatures in view stay within the budget.
- **AN-8 Generated body plans.** The plan record, family templates for the first mob families (D-063), the seeded draw, the constraints, plan to spec, rig and gait; a gallery tool rendering fifty seeds per family with silhouettes. _Done when:_ the same seed gives the same creature; every plan meets the constraints and the budget; families stay apart in silhouette.

**Phase 6: townsfolk**

- **AN-9 Emotes, ambient work and conversation.** Wave, bow, cheer, laugh, point, shrug, sit, dance, talk gestures; idle variants; work loops (sweep, hammer, carry, stir a pot); sitting on benches and at tables; look-at for nearby townsfolk. _Done when:_ a quest hub renders with townsfolk at work and turning to watch the player.

**Phase 8: mounts**

- **AN-10 Mounts and riders.** Seated rider pose with the spine following the mount's pitch and roll; ground mounts on the gait engine (walk, trot, canter, gallop); flying mounts with wing beats, glides and banking. P-019's placeholder flying mount in phase 2 needs only a flapping cycle on the spec's `fold` channel, which AN-1's core can drive. _Done when:_ a rider stays seated through a gallop over hills and a banked glide, in filmstrips.

## Decisions needed

1. **External motion under D-014.** May the repository carry clips converted from CC0 sources, with provenance, while every mesh stays generated? Recommendation: yes, CC0 only, converted to the repository's JSON; Mixamo and every non-CC0 source excluded.
2. **Rigid binding.** Recommendation: yes, rigid parts on bones, with ring binding for lofted bodies.
3. **The `person` budget.** Recommendation: 60–200 triangles for rigged figures, so limbs can bend.
4. **Death.** Recommendation: a topple, about 1.5 s at rest, then the dither dissolve with puffs, and a loot sparkle that stays.
5. **Phase 2 scope.** Recommendation: AN-1 to AN-4 in phase 2, since the walkable world's character must walk; the rest waits for its phase.
6. **Animating on twos.** Recommendation: a render test in AN-3, off by default unless the renders persuade.
7. **Generated creature bodies.** Recommendation: yes, drawn by the encounter designer from family templates, deterministic from the seed, crossing to the renderer as a plain record.

## Risks

- **Retargeting onto short limbs.** Contacts in the source (hands on a two-handed hilt, a clap, a hand on the hip) miss on shorter arms. IK targets on the clip's markers (the left hand to the weapon's grip socket) fix the common cases; clips that cannot be fixed are re-keyed by hand as key poses.
- **License facts.** Verified here only from secondary sources; AN-2 stops on any surprise.
- **Faceted ground.** Feet on a facet edge can flicker between normals; averaging over the foot's length and the plant-and-hold rule should prevent it, and AN-4's slope test checks it.
- **No instanced skinning in three r187.** The custom TSL node is small and follows the forest layer's pattern; three's own skinning stays available for a one-off figure in the viewer.
- **Taste.** Procedural motion can look mechanical. The toy pass, springs with overshoot and cartoon cadence are the remedies; contact sheets and filmstrips are where Niklas judges them.

## Decision

2026-11-28, Niklas: the rig, the clip plan and the other recommendations as written, with KayKit as the first clip source; all seven decisions as recommended. Decision log D-091 to D-097:

1. CC0 motion converted into the repository, meshes generated; KayKit first, UAL2 for gaps; Mixamo and non-CC0 sources excluded (D-091).
2. Rigid parts on bones (D-092).
3. The `person` budget 60–200 for rigged figures (D-093).
4. Death as topple, rest and dither dissolve, no body (D-094).
5. AN-1 to AN-4 in phase 2; the rest in phases 5, 6 and 8 (D-095).
6. Animating on twos tested in AN-3, off by default (D-096).
7. Generated creature bodies (D-097).

The work packages are numbered in the build order at phase 1's exit (phase 2) and when their phases begin.
