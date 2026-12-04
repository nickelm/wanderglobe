# P-035: Painted bark and leaves

Status: open
Date: 2026-12-04
Origin: Niklas, signing off WP-2.46 (2026-12-04): "Would it make sense to add textures to trees at some point as well? (Could be later.)"
Phase: 2

## Question

The ground is painted near the camera (WP-2.43, WP-2.44); the trees, since WP-2.46, are smooth lumps and skirts shaded by value but carry no texture. Should trees take painted textures too, and which parts?

## What the code has today

- **Crowns** of three to seven soft lumps, conifers of drooping skirts, colored per vertex from a dark core to a light rim (D-252, D-253), with a fill on the shaded side of conifers (D-255). Solid geometry, no alpha, no texture coordinates.
- **Trunks** flared and bent, one bark color per species; seen against the light they stay near black (a known gap in `TODO.md`).
- **The painted kit** (`src/workers/paintKit.ts`, D-237): eleven ground materials, 512² texels each, painted in a worker at startup from a seed of its own, sampled in world space and faded out between 150 and 400 m.
- **P-034's option 3**, decided as later: painted leaf cards along the crowns' rims within 150 m.

## Options

1. **Painted bark.** Add bark materials to the kit (rough furrowed, smooth birch with dark lenticels, plated pine), sampled on trunks and limbs within about 50 m by a cylinder's coordinates, modulating the trunk's color as the ground's albedo does; a fill like D-255's for trunks against the light. Cost: a few texels per trunk pixel, a small share of the frame.
2. **Painted leaf texture on the crowns' surface.** A triplanar sample of a painted leaf-clump texture on the lumps within about 100 m, modulating the value ramp and tilting the normal, so a lump reads as massed leaves and not as a smooth ball. Solid geometry, no alpha: no overdraw.
3. **Leaf cards on the rim** (P-034 option 3): breaks the polygonal silhouette into leafy tufts; alpha testing on near trees only, within about 150 m.
4. **All three**, in the order 1, 2, 3, each judged on renders before the next.

## Recommendation

Option 4 in that order, as one package after the current run of terrain and camera packages (after WP-2.48), since bark and the crowns' surface share the kit and the trunks' darkness is a known gap; the leaf cards as its second part, once the first part's look is judged. The painted kit grows by about 2 MiB per material.

## Decision

Open.
