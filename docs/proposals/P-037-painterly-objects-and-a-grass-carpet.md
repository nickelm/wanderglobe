# P-037: Painterly objects and a grass carpet

Status: in build order (WP-2.49 handed over 2026-12-05; D-272 to D-276 open)
Date: 2026-12-05
Origin: Niklas, after WP-2.36a (2026-12-05)
Phase: 2 (the study and the look), 5 (the figures of the adventurers)

## Question

Niklas, comparing Wanderglobe with terrain renderers that fly from orbit to dense, leafy ground: "Terrain needs to look good and realistic and reflect the real world and all its diversity. And no boring landscapes." Asked whether to render in a comic style, he preferred a painterly one to cel shading: "You play in a world of realistic ground, soft clouds (realistic), and painterly objects. But I would ideally want to obscure ground with ground cover. Grass should be thick and move in the breeze, even if it is painterly."

Two questions follow. What does "painterly" mean for the objects (buildings, props, bridges, figures), which today are faceted, flat-shaded and outlined in ink? And how thick can the grass near the camera be, and at what cost, so that it hides the ground and moves with the wind?

## What the code has today

The style already splits along Niklas's line (`docs/visual-style.md`, Part I, principle 1):

- **Ground.** Smooth shading with covers blended per pixel (WP-2.42c, D-230) and, within a few hundred meters, the painted kit of eleven materials (WP-2.43, WP-2.44, P-033).
- **Sky and clouds.** Soft and continuous: volumetric clouds, the sky's gradient, aerial perspective, bloom.
- **Trees.** Painterly since WP-2.46: crowns of smooth, overlapping lumps lit as one rounded mass.
- **Objects.** Faceted and flat-shaded with baked ambient occlusion, one color per face, and an ink outline 1.5 to 2 px wide (`#1A1B1D`) round silhouettes and where parts meet. No cel bands. P-028 (open) asks for chunkier, cozier houses up close.
- **Figures.** The walker is a blocky, faceted figure in the same style (`figure-walker`, 60 to 150 triangles).
- **Ground cover.** Sparse, chunky tufts, tussocks, reeds, bushes and boulders that sway with the gusts; the near cover kit (WP-2.31) holds ferns, stumps, logs, mushrooms and stones, not yet placed. The dense grass carpet near the camera belongs to WP-2.33 (D-118), which Niklas asked to lean to the upper end of P-022's densities.

So the gap is the objects, which still read as faceted toys among painterly trees, and the grass, which does not yet hide the ground.

## What makes an object read as painterly

The references are games whose geography reads as true and whose objects read as painted: soft gradients rather than facets, shapes simplified into a few large masses, color that varies within a surface as a brush would leave it, edges that soften rather than outline, and light that wraps round a form.

1. **Soft forms.** Smooth normals across a part, with hard edges kept only where a shape turns sharply (a roof's ridge, a wall's corner), so a wall reads as one plane and a tower as one cylinder.
2. **Brushed color.** A procedural brush texture in object space, large daubs of two or three tones of the face's color, in the painted ground's manner (generated in code, no assets), fading to the flat color with distance.
3. **Wrapped light.** A wrapped diffuse term and a warm rim toward the sun, so shadows are colored and soft-edged, never hard bands.
4. **Edges.** The ink outline thinned, colored from the object's own dark tone instead of near-black, or dropped in favor of a darkened edge in the shading; silhouettes against the sky keep enough contrast to read.
5. **Shapes.** Chunkier proportions (P-028's cozy houses): sagging roofs, oversized eaves, thick chimneys. The budget classes may need to grow for the rounded parts.

The figures follow the objects: the walker keeps its toy-like proportions and blocky construction, softened in the same way.

## What a grass carpet needs

- **Density that hides the ground** within about 30 to 60 m of the camera on meadows, thinning to the painted grass beyond, with no visible line where it ends.
- **Thick, painterly blades:** clumps of wide, blunt blades in a few tones, dark at the base and light at the tip, taking the ground's color, as the tufts do now.
- **Motion:** the weather's wind field drives a sway per clump, with gusts rolling across a meadow as waves.
- **Interaction later:** bending under the walker's feet, trampled along roads, cut short in towns.
- **Cost:** under a budget on the walk path that the study sets (as a target, about 2 ms on the G14 in a meadow).

Three ways to draw it, each in use elsewhere:

- **(G1) GPU-instanced clumps.** A compute pass scatters clumps round the camera each frame from stable lattices (WP-2.33's design), with culling and level of detail by distance. Truest silhouettes and motion; the cost grows with density.
- **(G2) Shells.** Layers of the ground's surface offset upward, cut by a blade texture. Cheap and dense, weak at grazing angles and on silhouettes.
- **(G3) Cards.** Crossed quads with a painted clump texture. Cheap at a distance, flat up close.

A blend is common: G1 near the camera, G2 or G3 out to the painted grass.

## The study

A study package renders the same views in several treatments, so the choice is made from pictures, not words.

- **Views** (seed 1983 and one other, noon and a low sun): a village from its green at 1.7 m; a road through hills with a farm; a meadow at a forest edge; a walled town from its road at 300 m; a mountain from afar with a settlement in the foreground; the walker close up.
- **Treatments of objects:**
  - **(A)** As today: facets, ink outline.
  - **(B)** Soft forms, brushed color, wrapped light, a thin tinted outline.
  - **(C)** As (B) with no outline: edges darkened in the shading.
  - Each on two or three representative models (a house, a keep, a bridge, the walker), built in the study tool, not in the scene's kits.
- **Treatments of grass:** the meadow and the village green with G1 at two densities, G2, and G1 near with G2 beyond, each still and as a short sequence of frames showing the wind.
- **Measures:** the GPU time of each treatment on the walk path (lavapipe, and a block for the G14).
- **Output:** contact sheets per view, a short note on what each treatment costs, and a recommendation.

The study changes no scene by default: its treatments sit behind render-preview switches and the debug panel.

## Options

1. **Study first, then decide.** A study package as above, then a style decision (D-entry) and its packages: painterly objects (with P-028's houses), the grass carpet (folded into WP-2.33), the figures (with phase 5).
2. **Decide now, build directly.** Adopt (B) and G1 without a study. Faster, at the risk of a style that does not hold at every distance.
3. **Grass only.** Leave the objects as they are and bring the grass carpet forward from WP-2.33.

## Recommendation

Option 1. Place the study package after WP-2.36b and before WP-2.24 in the run order, short (renders and measurements, no scene changes), so its decision can shape P-028's houses, WP-2.33's grass carpet and WP-2.31's cover kit before they are built. Keep the ground's and the sky's realism as they are; the study touches only objects, figures and grass.

## Decision

Niklas, 2026-12-05: run the study, option 1; WP-2.49, after WP-2.36b and before WP-2.24.
