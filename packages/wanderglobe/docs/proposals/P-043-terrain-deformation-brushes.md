# P-043: Terrain deformation brushes

Status: in build order (D-530 to D-549 hold, 2026-12-12; WP-2.101 to WP-2.106)
Date: 2026-12-12
Origin: Niklas, 2026-12-12; extends P-042 (terrain edits and stitching)
Phase: 2 (the deformation operators, detail-preserving strict edits, the snowplow push, organic roads), 4 (the director's composition brushes), later (rivers, after WP-2.65 and the discussion of water)

## Question

P-042's edit stack overwrites the ground. Every operator in it maps a height to a new height at the same place: a road's formation sets the ground to a design profile, a pad sets it to a plane, a mouth's grading lowers it to a cone. Where the stack is in charge, the generated landscape's character is gone; it returns only beyond the falloff. Niklas's brief (2026-12-12) asks for a second kind of operator that moves the existing ground instead of replacing it, so that an edit keeps the folds, gullies and rock bands the generator made. These **deformation brushes** are new operator types in the same stack. The existing operators, called **strict brushes** here, remain for the places that need exact behavior: seams, portals, abutments and foundations.

The brief also asks why roads come out so straight and level, and how deformation, detail transfer and per-class irregularity can make them organic without breaking the stitching that P-042 builds.

## What the code has today: the audit

### The edit API

WP-2.92 is in flight on `claude/vigilant-bohr-26kl2c` (commit 8663213; `src/world/edits/stack.ts`, `operators.ts`). Its stack is the API this proposal extends:

- **An operator** is a record `{ layer, priority, source, footprint, target, blend, k?, falloff, ramp?, shoulder?, cover? }`. The source names the system that made it: `road`, `mouth`, `gorge`, `pad`, `bench`, `hold`, `terraform`, `nudge` or `wonder`.
- **Five layers** run in a fixed order: landform (1), formation (2), grading (3), hold (4), protection (5). Formations paint by priority, `W = 1 − Π(1 − wₖ)`; the other layers keep the deepest cut, the highest raise and the sum of the offsets. Protection (river channels, lake shores) runs last.
- **Footprints** are signed distance functions: `spline` (points, half-width, stations), `polygon` (rounded ring with a heading), `disc` (with an optional axis and an along-radius) and `capsule`. The falloff `{ inner, outer, curve }` turns the signed distance into a weight.
- **Targets** are `profile` (a design height along a spline), `plane`, `offset`, `base` and `cone`. **Blends** are `set`, `add`, `max`, `min`, `smax` and `smin`.
- **Baking.** The operators are flattened per level-6 tile (D-500). The GPU twin (`gpuEdits.ts`) and the CPU twin (`evaluate`, the height service) read the same records and agree to within 1 cm (D-079).

Every operator is a **vertical** map: `hₖ(x) = blend(hₖ₋₁(x), Tₖ(x), wₖ(x))`. No operator moves ground sideways. Lateral motion exists in two places, and neither touches the terrain:

- **The wander** (`link.ts`) bends a road's plan.
- **The meander migration** (`src/world/channels/migration.ts`, Howard and Knutson's model as meanderpy implements it) moves the centerlines of large lowland rivers. The tile kernel carves the channel along the migrated line, and the valley around it stays where it was.

### Pipeline order

1. **The global pass.** Plates, uplift, erosion on the global grid, rivers, climate and the rock record.
2. **Placement.** The coarse pass places settlements and the graph. The alignment pool routes each link on the level-5 relief (96 m samples), fits the plan, wanders it and designs the profile. The settlement planner lays out streets and parcels on the height service.
3. **The edit stack.** The operators are built from the alignments, settlements, structures and wonders. WP-2.92 bakes them per level-6 tile.
4. **Tile synthesis.** For each sample direction the tile kernel adds the global grid, the detail octaves, the gullies, the micro-relief (WP-2.62) and the render detail, carves the rivers, and then applies the stack.
5. **Runtime readers.** Trees, the canopy shell, the cover and the props read the final height and the tile's material word at runtime.

P-042 adds stages 2 to 8 after route planning (P-042, _The pipeline_): the profile optimization, the structure classification, the baked stack with its settle pass, the cutters, the stitching, the material assignment and the validation.

### Why roads come out straight and level

A road is band-limited from above in all three directions. Below a few hundred meters it has no variation the ground did not force on it.

**The plan.** `router.ts` searches a 16-neighbor lattice at 60, 40, 25 and 25 m (main, local, mountain road, track), so between corners a route runs in one of 16 directions, 22.5° apart. `fitPlan` and `roundCorner` (`alignment.ts`) turn the lattice path into straights and arcs: each corner becomes an arc of the class's tightest radius, resampled every 10 m. The wander (`WANDER_TUNING`) then adds bends at long wavelengths only:

| Class         | Wander amplitude, wavelength | Long octave     |
| ------------- | ---------------------------- | --------------- |
| main          | 70 m at 1100 m               | 350 m at 5 km   |
| local         | 50 m at 600 m                | 250 m at 3.5 km |
| mountain road | 8 m at 500 m                 | none            |
| track         | 25 m at 450 m                | 40 m at 1.5 km  |

`WANDER_FADE` removes the wander:

- within 400 m of a link's ends and 450 m of a river crossing;
- where the routed line already curves;
- on side slopes steeper than 8%, which covers most hill roads.

Below 450 m wavelength a road is therefore a straight line or an arc of constant radius, and on a hillside it does not wander at all.

**The profile.** `designProfile` (`alignment.ts`) takes a 200 m moving average of the ground and projects it onto the class's grade bound. It then smooths with a 150 m moving average for the vertical curves and projects again. Nothing shorter than about 150 m survives: a road meets a 40 m knoll by cutting through it and a 30 m swale by filling it. WP-2.93's optimized profile (D-494) adds a terrain-following weight, but the profile is still a smooth curve between grade bounds.

**The cross-section.** The corridor's `set` blend makes the formation flat and level across. The geometry has no camber; the crown exists only in the ground shader as six bands. The width is constant per class (half-widths 7, 4.5, 3.5 and 2.5 m). The shoulders are planar runs to the catch line, so a road's banks are straight ramps of constant slope.

**The surface.** The formation's full weight replaces every band of the ground beneath it, from the 96 m relief to the 0.75 m render detail. WP-2.62 raised the 50 to 500 m relief, which sharpens the contrast: the land beside a road is livelier than before, and the road reads as an extruded ribbon laid over it.

The settle pass and the shoulder noise of WP-2.94 (D-492) soften the banks, but they add noise to a plane. They cannot restore the ground's own forms, and they do not touch the plan, the profile or the running surface.

## The principles

Niklas set these on 2026-12-12. D-530 to D-540 record them, and they hold.

1. **One stack** (D-530). Deformation brushes are operators of P-042's stack, with the same records, footprints, falloffs, baking and twins. They form a new layer 0, which runs before the strict layers.
2. **Displacement fields** (D-531). `h'(x) = h(x + d(x)) + v(x)`: the ground at `x` is the ground that stood at `x + d(x)`, optionally raised or lowered by `v`.
3. **Five brushes** (D-532). Push, pull, pinch, swell and twist, on the stack's signed distance footprints, with smooth falloff and noise.
4. **No folding** (D-533). The Jacobian of every displacement is bounded. Strong deformations are compositions of small steps of smooth velocity fields. Vertical terms are unrestricted. An automated check proves the property on every world.
5. **Two material modes** (D-534). Pure warp, which does not conserve volume, and a mass-conserving push like a snowplow, which leaves berms whose slopes follow the angle of repose and the local rock.
6. **Detail-preserving strict edits** (D-535). Strict edits act on the low-frequency band and keep the ground's high-frequency detail where exactness allows.
7. **Organic roads** (D-536). Lateral wobble, vertical undulation, surface detail, camber, width, ruts and pushed banks, by class, fading to zero near seams.
8. **Rivers** (D-537). Meander shaping by deformation is evaluated against erosion, possibly in a later phase.
9. **The director's brushes** (D-538). Composition brushes narrow passes, frame landmarks and tighten gorges.
10. **Order** (D-539). Deformation runs after erosion and before placement. Anything placed earlier moves with the same warp. Strict edits, cutters and stitching come after all deformation, and the zero-gap invariant is unchanged.
11. **Offline, deterministic, measured** (D-540). Every deformation is decided in the bake, on its own random streams, within a time and storage budget, and is judged against benchmarks before and after.

## Deformation as a displacement field

### The formula

Let `h₀` be the base surface: the eroded global grid, the tile synthesis and the render detail, as in P-042's formula. A deformation is a map of the plane, `φ(x) = x + d(x)`, and an optional vertical term `v(x)`:

```
h̃(x) = h₀(φ(x)) + v(x)          layer 0: every deformation operator, composed
h(x)  = strict layers 1–5 applied to h̃, as P-042 has them
```

The displacement `d` points from where the ground is drawn to where it came from. A push that moves ground away from a road's axis therefore has `d` pointing toward the axis: the bank at 12 m shows the ground that stood at 9 m. The brushes are easier to design as a forward motion `u` (where the ground goes). The bake turns that into `φ`, the inverse of the forward flow, because a pure function of direction needs to ask "what lies here?" and not "where did this go?".

### Where the warp applies

The tile kernel synthesizes every sample as a pure function of its direction (`tileSynth.ts`). A deformation **warps the kernel's input**: before synthesis, the sample's position moves by `d`, and every band is read at the moved position. That includes the global grid, the detail octaves, the gullies, the micro-relief and the render detail. The tile's materials move too: biome, forest density, aridity and the strata word. Moved ground therefore carries its own folds, rock bands and cover with it, at every scale. The organic character comes from the generator itself, not from added noise.

Some things do not move. Rivers, lakes, wonders and strict cores are **pinned**: the velocity of every brush is zero there.

- **River channels** keep Rule 12's order: protection runs last, and a warp that slid the bank across a carved channel would break it. The river package (WP-2.106) moves the vector rivers by the same map, so the channel and its valley move together.
- **Lake shores.** The lake level is defined on dry ground near the shore, and a moved shoreline would detach from its water.
- **Wonders' sited shapes** (`shapeWonders`).
- **Strict cores**: portals, abutments, pads and every seam's neighborhood (D-539).

Three details of the implementation matter:

- **Precision.** The kernel's sample positions come from integer face indices, so neighboring tiles agree exactly. The displacement is applied in meters in the tile's tangent frame and added to that position, never by renormalizing a moved float32 direction. At a planet radius of 500 km, float32 directions resolve about 3 cm, which is too coarse for D-079's 1 cm twin tolerance.
- **Aliasing.** A compressed region shortens every wavelength by its compression factor. The kernel already fades each octave by the tile's sample spacing; under a warp it fades by the spacing divided by the local smallest stretch `σ_min(∇φ)`, which the operators give in closed form. A coarse tile stays a low-pass version of a fine one, and CDLOD's morph stays crack-free.
- **The CPU twin.** The height service applies the same `φ` before sampling the global grid and the detail. The twins read the same records (D-500).

### The brushes

Each brush is a forward velocity field `u(x)` over a footprint from the stack. `s(x)` is the footprint's signed distance (negative inside), `n̂ = ∇s` its outward normal, and `w(s)` the falloff profile. The amplitude `a` varies along the footprint with a seeded low-frequency noise, so a brush's edge is never a clean offset of its footprint.

| Brush     | Forward velocity                                                                            | Area                                           | Use                                                      |
| --------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------- |
| **Push**  | `a · w(s) · n̂`: ground moves out of the footprint and slows to rest at the outer falloff    | stretched inside, compressed against the edge  | road banks, clearing a site, the snowplow                |
| **Pull**  | `−a · w(s) · n̂`: ground moves toward a line or point                                        | compressed at the attractor, stretched behind  | drawing a ridge toward a view axis                       |
| **Pinch** | toward an axis line, speed growing linearly with the distance from the axis; the axis stays | compressed across the axis, unchanged along it | narrowing a pass or a gorge                              |
| **Swell** | the inverse of pinch: away from an axis or a point, growing with distance                   | stretched                                      | widening a valley floor, a saddle or a summit's shoulder |
| **Twist** | rotation about a point by an angle `θ(r)` that falls with the radius `r`                    | preserved (divergence-free)                    | bending a ridge or a valley round a landmark             |

The vertical term `v(x)` is a profile over the same footprint (a raise or a lowering with the falloff). It is unrestricted: a heightfield stays single-valued whatever height it is given. P-042's grade, spike and material checks still apply to the result.

### Two representations

The warp must be cheap enough for every tile and exact enough for the twins. Two forms cover the brushes (D-544 holds the choice):

1. **Analytic operator records** for brushes bound to a footprint: road banks, pushes and pulls along a spline or a capsule, and pinches, swells and twists about a disc. For a footprint with a well-defined normal, the flow along `n̂` integrates to a **monotone map of the normal coordinate**, `r ↦ r′(r)`. Its Jacobian has a closed form. For a spline of signed curvature `κ`:

   ```
   det ∇φ = (dr′/dr) · (1 + κ r′) / (1 + κ r)
   ```

   This is positive while `dr′/dr > 0` and `|κ r|`, `|κ r′|` stay below 1, that is, while the brush's reach stays inside the corridor's radius of curvature. The bake checks both bounds from the operator's parameters. Near a hairpin's medial line (D-518's `MEDIAL`), where the normals of the two legs meet, the amplitude goes to zero. A twist keeps `r` and rotates by `θ(r)`, so its Jacobian is exactly 1 and it cannot fold for any `θ`. The kernel evaluates these records in the same pass that evaluates the footprint's distance for the strict layers, so the added cost is one profile and one move per sample.

2. **Baked displacement pages** for general fields that no footprint's normal describes: the director's composition brushes and the river valleys. The bake integrates the velocity in small steps (below) and stores `φ − x` as two 16-bit offsets per texel. A composition brush is smooth, so 8 to 16 m between texels suffices; a 5 by 5 km brush at 16 m is 0.4 MB. The kernel samples the page bilinearly.

Operators compose in a fixed order: analytic records by priority, then pages. Each operator is injective, so their composition is injective too.

## No folding

A heightfield holds one height per ground position. If `φ` mapped two neighboring positions across each other, the ground between them would be drawn twice, mirrored, and the surface would fold. `φ` is a local diffeomorphism exactly where the Jacobian `J = det ∇φ` is positive. Each brush keeps it inside bounds:

```
J_min ≤ det ∇φ ≤ J_max,      σ_min(∇φ) ≥ s_min,      σ_max(∇φ) ≤ s_max
```

The singular value bounds matter as much as the determinant:

- **Compression steepens slopes.** Compressing by a factor `c` multiplies slopes by up to `1/c`. A bank compressed to half its width doubles its slope, which the grade, spike and rock-exposure checks then see.
- **Stretching blurs.** Stretching by `s` lengthens every wavelength by `s`, so a strong stretch shows the global grid's 96 m cells as smooth swells.

D-545 holds the figures. The recommendation is `J ∈ [0.25, 4]` and the singular values in `[0.4, 2.5]`.

**Strong deformations as small steps.** Diffeomorphic image registration solves the same problem in medical imaging: large deformation fluid models (Christensen and colleagues, 1996), LDDMM (Beg and colleagues, 2005), log-Euclidean stationary velocity fields with scaling and squaring (Arsigny and colleagues, 2006) and diffeomorphic demons (Vercauteren and colleagues, 2009). In graphics, von Funck, Theisel and Seidel (2006) deform shapes along divergence-free vector fields so that they cannot fold. The principle is the same in all of them. A step `x ↦ x + τ u(x)` with `‖τ ∇u‖ ≤ δ < 1` in the operator norm has `det ≥ (1 − δ)² > 0` in the plane, and a composition of such steps is a diffeomorphism because each factor is one. A brush with a large amplitude is split into `N = ⌈τ_total · max‖∇u‖ / δ⌉` steps, with `δ = 0.1` (D-545). For the baked pages, the bake inverts each step by fixed-point iteration (`x ← y − τ u(x)`, three iterations at `δ = 0.1`) and composes the inverses in reverse order. The analytic records need no steps: a monotone `r′(r)` is the integrated flow in closed form.

**The folding check** joins WP-2.91's checks (`src/world/edits/checks.ts`). It is exact for what the kernel evaluates:

- **Pages.** On each page, the bilinear map of a cell has a Jacobian determinant that is affine in each of the cell's coordinates (the bilinear term cancels), so positive Jacobians at the four corners guarantee a positive Jacobian across the cell. The check computes the four corner determinants of every cell and the bounds above.
- **Analytic records.** For each record it tests the parameter bounds: `dr′/dr`, `|κ r|` and `|κ r′|` along the spline's stations.
- **The composed field.** On the check raster (D-512's), it samples the composed `φ` and tests the orientation of every triangle.

A failure reports the operator, the place and the determinant, and is fatal in the tests and reported in the app (D-510). Construction should make it impossible; the check guards the implementation, rounding in the pages and future brushes. A test asserts that a deliberately folding record (a push whose reach exceeds the radius of curvature) is reported.

## Material modes

**Pure warp.** `h̃ = h₀ ∘ φ`. The ground moves sideways and keeps its heights, so volume is not conserved: a compressed hill becomes narrower and steeper, not taller. This suits composition, where the eye judges shapes and nobody counts cubic meters.

**Mass-conserving push.** A snowplow does not compress snow sideways; it piles it up. Treat the ground above a base surface `b` (the blade's floor) as material of thickness `t = h₀ − b`, and move it with `φ`. Conservation of mass gives the pushed thickness as the pulled-back thickness times the Jacobian of the inverse map, the standard pushforward of a density:

```
h̃(x) = b(x) + ( h₀(φ(x)) − b(φ(x)) ) · det ∇φ(x)
```

Where the forward flow converges (material arriving faster than it leaves), `det ∇φ > 1` and the material thickens into a berm. Where it diverges, as in the stretched blade path, the material thins toward `b`. The vertical term is analytic, from the same `φ`, with no transport solved on a raster, and the berm's surface carries the moved ground's own detail, scaled.

Three refinements make it read as earth moved by hand and cart:

- **The residual cut.** With `J ≥ 0.25` the push leaves a quarter of the material in the corridor. The strict formation (layer 2) cuts the rest. That residual volume per station, measured in the bake, joins the berm as an extra vertical term so the balance closes. A road built on a hillside casts its spoil down the slope, as real cut-and-cast roads do. On side slopes the berm goes to the downhill bank; on level ground it splits by the push's two directions (D-547).
- **Bulking.** Broken rock takes more room than rock in place, about 1.3 to 1.6 times for hard rock and 1.1 to 1.25 for soil and loose cover (the earthworks' swell factor). The berm's volume takes the bulking of the rock the cut passes through, from the rock function at the cut's depth (P-040, D-493).
- **Repose.** The settle pass (WP-2.94) relaxes berms to the angle of repose of loose spoil. That angle is the rock's critical slope (`0.6 × talus` from `ROCK_PROFILES`), capped at about 35°, the repose of loose debris. A granite cut leaves steep, coarse berms; a cut in marl or loess leaves low, spread ones.

The volume balance is a check: per operator, the material removed and the material deposited agree within 2% after bulking.

## Detail-preserving strict edits

Today a formation with full weight replaces the ground: `h = (1 − w) h + w T`. Every band of detail inside the core is lost, which is right for a portal's floor and wrong for a cart road's shoulder.

Split the ground into a low band `L` and a high band `H = h − L` at a cutoff wavelength `λ_c` set per operator (about four times its half-width), and apply the strict edit to the low band only:

```
h′ = (1 − w) · h + w · (T + κ · H)
```

`κ` is the **detail retention**:

- `κ = 0` gives today's strict edit exactly. Portals, seams, abutments, foundation pads and the running surface of a great road keep `κ = 0` in their cores.
- `κ = 1` keeps the ground's full detail on top of the target. Banks and catch slopes use it.
- Values between apply to running surfaces: low on great roads, higher on tracks and footpaths (D-541).

**How the bands are split** (D-546). The tile kernel builds the relief from components whose wavelengths it knows: the bicubic global grid, the detail octaves, the gullies, the micro-relief's components and the render detail. WP-2.62 already takes its band-pass gain per component in the frequency domain (D-479). `L` and `H` come the same way: each component is assigned to the low band, the high band or both with a smooth weight `1 − exp(−2π²σ²/λ²)` at the cutoff, and no blur over neighbors is evaluated. The split is exact, costs no more than the components themselves, and the CPU twin computes it identically. Gradient-domain (Poisson) blending (Pérez, Gangnet and Blake, 2003) remains the method for raster terms that have no components: the settle residual and the berms' vertical term take the ground's Laplacian inside their footprint with the edited height on the boundary. That is a solve in the bake, stored in the pages, used only where the band split cannot reach.

Exactness is kept where it is needed. Where a seam or pin is near, `κ` fades to zero over the same distance as the organic variation (below). Planar pads stay planar, the planar-core check of WP-2.98 still holds, and the stitched vertices see the target height exactly.

## Organic roads

Each component of a road's irregularity uses the mechanism that fits it:

| Component           | Mechanism                                                                                                                                                                               | Where it is built         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Lateral wobble      | a seeded low-frequency displacement of the centerline (wavelengths 60 to 300 m), within the class's tightest radius; no fade on side slopes, since the formation follows the moved line | the plan, after `fitPlan` |
| Vertical undulation | small rises and dips added to the profile's target, at wavelengths of at least twice the class's vertical curve, solved inside the grade bound and the vertical curve                   | WP-2.93's profile         |
| Surface detail      | detail retention `κ` on the formation (above)                                                                                                                                           | the strict layer          |
| Camber              | a crossfall that varies along the station: a crown on great roads, one-sided crossfall on cart roads and tracks (out-sloped on hillsides, banked into curves)                           | the formation's target    |
| Width               | the half-width varies by a seeded low-frequency factor                                                                                                                                  | the footprint             |
| Ruts                | two grooves at a cart's track (about 1.5 m apart); a worn groove on footpaths                                                                                                           | the target and the shader |
| Banks               | a snowplow push in the shoulders, then detail transfer (`κ = 1`) to blend into the ground                                                                                               | layer 0 and the shoulder  |

**Why the wobble survives on hillsides.** The wander fades on side slopes because a 50 m shift on a 30% slope changes the road's height by 15 m. A 2 m wobble changes it by 0.6 m, and the formation absorbs that. Its curvature, `a · (2π/λ)²`, is 0.0055 m⁻¹ for 2 m at 120 m, a radius of 180 m, which every class admits.

**Ruts and the mesh.** Ruts a hand wide and a crown of a few centimeters lie below the mesh's spacing (3 m under the walker). They enter the height function as targets, so the walker's feet and the cameras feel them through the one ground function. The ground shader draws them from the same function, as it draws the crown's bands today. The mesh draws camber, width and the undulation.

**Amplitudes by class.** Footpaths and tracks are the most irregular, great roads the smoothest. D-541 holds the figures; the recommendation:

| Class      | Wobble (amplitude, wavelength) | Undulation (amplitude, wavelength) | `κ` on the surface | Camber                 | Width | Ruts          | Bank push |
| ---------- | ------------------------------ | ---------------------------------- | ------------------ | ---------------------- | ----- | ------------- | --------- |
| Great road | 0.5 m at 150–300 m             | 0.2 m at 200–400 m                 | 0.05               | crown 2%, banked to 4% | ± 5%  | none (setts)  | 1 m reach |
| Cart road  | 1.5 m at 80–200 m              | 0.5 m at 80–200 m                  | 0.15               | 1–4%, varying          | ± 10% | 5 cm          | 2 m       |
| Track      | 2.5 m at 60–150 m              | 0.8 m at 40–120 m                  | 0.3                | 0–6%, varying          | ± 15% | 10 cm         | 2.5 m     |
| Footpath   | 1.5 m at 15–60 m               | follows the ground (`κ` 0.6)       | 0.6                | follows the ground     | ± 20% | groove 10 cm  | 1 m       |
| Game trail | none: no earthworks (D-495)    | none                               | 1                  | none                   | none  | trodden marks | none      |

**The fade near seams.** Every organic term, the deformation velocity and `κ` multiply by a **pin field**: 0 within a pin's radius, rising smoothly to 1 over the fade distance. Pins come from the structure records that WP-2.93 classifies: tunnel portals and their ramps, bridge abutments and piers, building and settlement pads, junctions where two formations meet, footpath steps and wonders. Recommended: 0 within 10 m of a pin and full at 40 m for great and cart roads, 0 within 5 m and full at 20 m for tracks and footpaths. The pins come from records, not from the seam curves, because WP-2.96 computes the seam curves from the final surface. Inside a pin `φ` is the identity and `κ = 0`, so the surface the seam is cut from is exactly P-042's, and the zero-gap invariant needs no new argument. WP-2.99's checks prove it on every portal.

## Rivers

**What exists.** Large lowland rivers (at least 80 m wide, bed gradient below 0.001) migrate for 300 iterations in a floodplain band of 3 to 8 widths around their original line, and leave oxbows (`channels/migration.ts`). The kernel carves the channel along the migrated line and fades the detail on floodplains. The valley does not follow the river: where the channel swings to the valley's edge, the valley wall stays put, and the bank on the outside of a bend is as gentle as the one inside.

**The options**, for the study:

| Approach                            | What it gives                                                                                                                                                                                                | Cost                                                                                                                                | Fit with the code                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| (a) Erosion only                    | Physical bank erosion and deposition would form cut banks, point bars and terraces themselves; cellular landscape models such as CAESAR-Lisflood do this                                                     | needs channel-resolving resolution (meters, not the global grid's 96 m), long runs and lateral erosion terms the code does not have | does not run per tile on demand; the result must be baked as rasters, which D-500 ruled out for whole surfaces       |
| (b) Deformation driven by migration | Each migration step's node movement becomes a velocity: a snowplow push on the cut bank, deposition on the point bar; the history of steps leaves scroll bars and, with incision, terraces                   | cheap: the migration already runs; the deformation is a baked page per migrating river                                              | the channel and the valley move by the same map; the vector river is advected, so protection stays last              |
| (c) Hybrid (recommended)            | (b) for planform-driven shapes (valleys that bend with the river, steep cut banks, point bars, terraces); the hydraulic erosion and deposition for deltas; light warps only to fan out distributary channels | as (b), plus the delta's deposition in the global pass                                                                              | each process where it is strong: migration for the planform, deformation for the shape around it, erosion for volume |

Deltas are mainly deposition, which is volume, so the warp has little to add beyond shaping the distributaries. Meander belts are mainly lateral motion, which is what a warp does well. Pure erosion is the honest physical model and the expensive one, and it does not fit a planet that is synthesized on demand. The study (WP-2.106) measures whether (c)'s valleys read better than today's from the bench paths and at what cost, after WP-2.65 (streams) and the discussion of water. It also answers Niklas's idea of rivers cut like roads (TODO, 2026-12-12): a river's channel as a strict edit with detail retention, scaled by discharge and age, inside a valley shaped by deformation. D-542 holds the question.

## The director's composition brushes

The director (phase 4) arranges the world into a legible progression and may nudge the ground locally (D-045). Composition brushes are its tools:

- **Narrow a pass.** A pinch across the pass's axis, with a lowering of the saddle. It makes a choke point a zone's gate can stand in.
- **Frame a landmark.** Pull the ridges beside a view axis toward it, so that a wonder sits in a notch when seen from a road. The line-of-sight function (`lineOfSight.ts`) picks the ridges and the viewpoint.
- **Tighten a gorge at a monument.** A pinch with a lowering along the gorge's axis, so its walls steepen where the monument stands.

They are general fields, stored as baked pages. They run as a deterministic stage on their own stream (`rng(seed, 'director').fork('compose')`), and are bounded in extent (D-045, D-548). They read the graph and never move a settlement, a road or a river: those are pinned (D-539). WP-2.105 builds the brushes, a dev tool to place them, and three set pieces placed by hand on the benchmark seeds. The director's choice of where to use them comes with phase 4.

## Pipeline order

| #   | Stage (P-042's numbers where they exist) | Deformation's part                                                                                                                          |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | Erosion and the global pass              | as today                                                                                                                                    |
| 0b  | World-scale deformation (new)            | composition brushes (phase 4) and river valleys (WP-2.106): baked pages; the coarse relief and the global grid's readers sample through `φ` |
| 1   | Placement: settlements, routes           | on the deformed ground                                                                                                                      |
| 2–3 | Profile, structures                      | the wobble (plan) and the undulation (profile) by class; the pins from the structure records                                                |
| 4a  | Feature-bound deformation (layer 0)      | road banks and the snowplow push, as analytic records; anything placed in their reach moves with them or is pinned                          |
| 4b  | Strict layers 1–5                        | with detail retention; protection last                                                                                                      |
| 4c  | Settle                                   | berms to repose; the Poisson detail for raster terms                                                                                        |
| 5–6 | Cutters, stitching                       | on the final surface, identity warp inside every pin: unchanged                                                                             |
| 7   | Material assignment                      | the rock at the moved ground's position for warped ground; the disturbance channel marks berms as fill                                      |
| 8   | Validation                               | adds the folding check and the volume balance                                                                                               |

Two kinds of deformation fit the brief's order differently. World-scale brushes run after erosion and before any placement, as the brief asks. Road-bound brushes cannot run before placement, because the roads they shape are placed by it. They run in layer 0 of the stack at stage 4, and the brief's second rule covers them: **anything placed earlier is moved by the same warp**. In practice:

- **Moved:** parcels and buildings in reach of a push and outside a pin. Their anchor goes through the forward map, the inverse of `φ` found by Newton's method from `φ` itself. The trees, canopy and cover move by construction: they read the warped tile.
- **Pinned:** rivers, lakes, settlement pads, structure records and wonders, by zero velocity.
- **Recomputed:** named features of the terrain, such as peaks and passes (WP-2.87), are found on the final world anyway.

Strict edits, cutters and stitching come after all deformation, and every seam lies inside a pin, so P-042's zero-gap invariant is unchanged.

## Performance, determinism and benchmarks

**Budgets** (offline, on the reference laptop; P-042 counts its own):

| Item                                        | Budget                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Analytic records: assembly and bound checks | 1 s a world                                                                                           |
| Baked pages: integration and inversion      | 2 s a world on the GPU; at most 5 MB a world                                                          |
| Volume balance and berms                    | 1 s, inside the settle pass's 8 s                                                                     |
| Folding check                               | 1 s on the cheap check raster                                                                         |
| Added to a cold build                       | at most 5 s and 5 MB, on top of P-042's 22 s and 40 MB                                                |
| Runtime                                     | an edited tile's synthesis at most 3% dearer than with P-042's stack alone; nothing solved at runtime |

Road-bound deformations must be analytic. Baking them would cost too much: about 20,000 km of roads, with a 40 m band at 2 m between texels, is 2 × 10⁸ texels, 800 MB a world at two 16-bit offsets.

**Determinism.** Every seeded term draws from `rng(seed, 'edits').fork('deform').fork(ref)` for road-bound operators and the director's and river streams for the pages. Integration has a fixed step count and order, with no atomics. The twins agree to within 1 cm on warped samples, which a test checks on the benchmark sites.

**Benchmarks.** WP-2.91's sites (`tools/bench/edits.json`: portal, shortBore, cutting, rock, junction, switchback, abutment, town, path on seeds 4, 7, 27 and 1983) gain three kinds per seed:

- `straight`: the longest great-road run whose heading changes less than 2° over 2 km.
- `hillside`: a cart road on a side slope steeper than 20%.
- `bankPortal`: the banks within 100 m of a portal.

Seed 1983's raised road near its 2.1 km tunnel (TODO, _Known gaps_) joins them.

Each package renders its sites before and after: from the road, at walking height and from 300 m, under noon and a low sun. Each also measures:

- **The plan's spectrum:** the root mean square of the lateral deviation from a smooth reference in the 20–60, 60–300 and 300–1000 m bands.
- **The profile's spectrum** in the same bands.
- **The cross-section:** crossfall and width along the station.
- **Bank roughness:** the high-band energy on cuts and fills against the natural ground beside them.
- **The checks:** grades within class, zero gaps, no spikes, no folds and the volume balance.

## Options

- **(a) Deformation operators in the stack** (recommended). Analytic records for road-bound brushes, baked pages for general fields, detail retention on strict edits, the snowplow mode, all in P-042's stack and bake.
- **(b) Strict edits with more noise.** WP-2.94's shoulder and outline noise and the settle pass, extended to the running surface. It is cheaper, but noise added to a plane does not look like the land beside it: the eye sees a rough ramp, not a bank cut from that hill.
- **(c) Bake the deformed surface as height rasters.** This is D-500's option (b) again, over a gigabyte a world.
- **(d) Local erosion after the edits.** Run a hydraulic and thermal pass over every road corridor so the ground wears into it. Organic, but uncontrolled: it breaks the grades and the seams and costs minutes a world.

## Recommendation

Option (a), in six packages after P-042's (D-549):

| Package  | Subject                                            | Depends on                  | Decisions                           |
| -------- | -------------------------------------------------- | --------------------------- | ----------------------------------- |
| WP-2.101 | Deformation operators and the folding check        | WP-2.92, WP-2.91            | D-530 to D-533, D-539, D-544, D-545 |
| WP-2.102 | Detail-preserving strict edits                     | WP-2.92                     | D-535, D-546                        |
| WP-2.103 | The mass-conserving push and berms                 | WP-2.101, WP-2.94           | D-534, D-547                        |
| WP-2.104 | Organic roads                                      | WP-2.93, WP-2.102, WP-2.103 | D-536, D-541, D-543                 |
| WP-2.105 | Composition brushes for the director               | WP-2.101, WP-2.103          | D-538, D-548                        |
| WP-2.106 | River valleys and meanders by deformation: a study | WP-2.101, WP-2.103, WP-2.65 | D-537, D-542                        |

The run order: WP-2.101 to WP-2.104 after WP-2.98 and before WP-2.99, so that WP-2.99 validates both proposals on every world at once. WP-2.105 runs after phase 3 opens, before phase 4. WP-2.106 runs after WP-2.65 and the discussion of water.

## Open questions

- **D-541** The amplitudes per road class: wobble, undulation, `κ`, camber, width, ruts, the bank push and the fade distances (the table above).
- **D-542** Rivers: how far warps, and how far erosion.
- **D-543** Does a road's age soften its deformation? The recommendation: age settles the banks, deepens the ruts and raises `κ` (older roads have worn into the ground), and leaves the wobble and undulation alone, since they belong to the plan. The age is D-508's seeded draw until the history sets it.
- **D-544** Analytic records for road-bound brushes and baked pages for general fields.
- **D-545** The Jacobian and stretch bounds and the step size.
- **D-546** The band split by kernel components, with Poisson blending for raster terms.
- **D-547** Where berms go and how much they bulk.
- **D-548** The composition brushes' bounds, and when they run.
- **D-549** Where P-043's packages run.

## Decision

D-530 to D-540 hold (Niklas's brief, 2026-12-12). D-541 to D-549 were decided the same day as recommended (Niklas: "D-530 to 540 - good. D-541 - good. D-542 - sounds good. D-543 - yes [...] Let's implement this."). D-111, D-492 and D-494 are amended.
