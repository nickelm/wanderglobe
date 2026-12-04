# P-034: Painterly trees

Status: done
Date: 2026-12-03
Origin: Niklas, signing off WP-2.43 (2026-12-03)
Phase: 2

## Question

Niklas: "I think we need to go away from the strict low-poly and stereotypical trees to something that looks like a little more painterly and stylized." The ground is now smooth (D-230) and painted (WP-2.43); the trees still follow the earlier style. What should a tree look like from 2 m to 600 m, and what does it cost?

## What the code has today

- **The kit.** Model specs of class `tree` (`src/data/models/tree-*.json`): fir, pine, oak, broadleaf, birch, poplar, acacia, shrub and dead tree, 20 to 70 triangles each, far models of five of them and two bare winter models. Crowns are jittered icospheres, lumpy and faceted, colored per face with two or three canopy shades (`docs/visual-style.md`, Trees). Conifers are stacked cones.
- **Instancing.** Near trees within about 600 m, edge trees to 1.2 km, far models beyond 350 m; the canopy shell beyond and under them (WP-2.11a, WP-2.42b and c). Thousands of instances per frame (the walk path's maximum is about 4,200).
- **Lighting.** Flat faces under the sun and the sky light, with ink outlines on models but not on trees.
- **The ground beside them** is smooth, painted within 400 m and faded into the palette beyond.

So a forest edge at walking height shows a smooth painted meadow next to faceted cones and icospheres: two styles in one frame.

## What makes a tree read as painterly

1. **Soft volume light.** A crown is lit as one round mass, light on top and on the sun side, dark underneath, rather than per facet. The usual trick: normals that point outward from the crown's center (or from each lump's center), not the faces' own.
2. **Clumps, not a hull.** Three to seven rounded lumps per crown, overlapping, each with a bright top edge; the silhouette is scalloped.
3. **Painted leaves at the silhouette.** Leaf clusters on cards (a painted alpha texture, made in code like WP-2.43's kit) at the lumps' edges break the outline into leafy tufts; inside, the lumps are solid.
4. **Exaggerated, friendly shapes.** Trunks that flare at the base and bend a little; conifers as tiers of drooping, rounded skirts rather than straight cones.
5. **Color by value.** A gradient from a dark core to a light rim, with a few saturated hues, not shades per face.

## Options

1. **Smooth the kit's crowns.** Keep the meshes; give crowns spherical normals and a value gradient by height. Cost: a shader change and a few hours. The silhouettes stay faceted icospheres.
2. **Lumpy crowns with soft normals.** A new crown generator: three to seven smooth lumps per crown, each with normals from its own center blended into the crown's, a value gradient from core to rim; tiered skirts for conifers; trunks with flare and bend. Solid geometry, no alpha. Cost: about 150 to 400 triangles per near tree instead of 20 to 70; the far models and the canopy shell keep their counts.
3. **Option 2 plus painted leaf cards.** Leaf-cluster cards at the lumps' silhouettes with an alpha texture painted in code, normals from the crown's center so they light as part of the mass. Cost: alpha testing (or alpha to coverage) on near trees only, which turns off the GPU's early depth test for them and adds overdraw; within about 150 m only.
4. **Impostors** for mid-distance trees, rendered from the near model. That is WP-2.18's work and comes later either way.

## Recommendation

Option 2 now, option 3's cards within 150 m once option 2's look and cost are judged. A package after WP-2.44, before WP-2.16 (GPU placement, trees for the near shell), since WP-2.16 places whatever the kit becomes. The style guide's Trees section changes in the same commit: soft volume light and lumpy crowns, no faceted icospheres; buildings, props and figures keep their flat faces until P-028's package decides otherwise. The canopy shell's look (D-233) is checked against the new trees at the near band's edge, so that near trees and the shell read as one forest.

Judge it on renders of a broadleaf wood's edge, a conifer forest, a lone oak in a meadow, birches by a river and a winter forest, at walking height and from 300 m, before and after, and on the browser benchmark's walk (the forest path).

## Decision

Niklas, 2026-12-04: "Accept your recommendations and proceed." Option 2 as WP-2.46, after WP-2.45 and before WP-2.16; option 3's painted leaf cards within 150 m later, once option 2's look and cost are judged.

Built as WP-2.46 and signed off on 2026-12-04 ("The new trees look good."; D-252 to D-257). Textures on trees, the leaf cards among them, continue in P-035.
