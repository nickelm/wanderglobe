# P-033: Terrain textures near the ground

Status: done
Date: 2026-12-03
Origin: Niklas, reviewing WP-2.42 (2026-12-03)
Phase: 2

## Question

Niklas, after deciding on smooth shading everywhere (D-230): "I am also considering whether I should be using PBR textures for the landscape to make it stand out better for close-to-ground situations, like in this RPG. We could also go for slightly more cartoony textures, like in [the reference theme-park game and an older flying game], to retain the cozy feel of the terrain. It does not have to be photorealistic."

What should the ground look like within a few hundred meters of the player, now that it is smooth?

## What the code has today

- **No textures.** The ground's color is computed in the shader from the cover (rock by lithology, snow, ice, grass, crops, forest floor, sand), slope, altitude, moisture and noise (`src/render/world/terrain/landShading.ts`). The style guide says "Color by face, not by texture" for models and bans photographic textures and "smooth or noisy high-frequency texture" (`docs/visual-style.md`, Principles and the list of what is out).
- **No assets.** Everything is generated in code; nothing is loaded but two fonts (`CLAUDE.md`, Stack). A static site with no server.
- **Ground detail is planned as relief, not texture.** P-022 plans micro-facets (0.5 to 4 m) and meso relief near the camera (WP-2.15, WP-2.32), stepped in the faceted style that D-230 has now retired for the ground.
- **The cost already matters.** In Niklas's browser runs of 2026-12-03 (full screen on an external display, 5121 × 2160), the G14's NVIDIA GPU took 10.6 ms at the median on the walk and 21.2 ms on the summit, against 7.6 and 6.9 ms at WP-2.14 on the same GPU and screen; the integrated GPU ran the walk at 14 fps and the summit at 9.3. The ground's per-pixel work grew in WP-2.42 and 2.42b, so the GPU time a texture can add is not free.

## Options

1. **Photographic PBR textures** (scanned albedo, normal, roughness). Cost: assets the project does not load, a lighting model the toy-like figures and buildings do not share, and a realistic ground under cartoon houses. Against the style and the no-assets rule.
2. **Painted textures generated in code.** At startup, a small generator paints a set of tileable textures, one per ground material: grass with clumps and flower flecks, dirt and paths, sand, rock by lithology (strata, cracks, lichen), snow, forest floor, the crop kinds. Each is 256 or 512 pixels, with albedo plus a gentle normal map, in a few saturated hues, with large soft blotches and a few crisp strokes, the way a hand-painted texture reads. The shader samples them in world space (triplanar on steep rock, so cliffs do not stretch), blends them by the same per-pixel cover weights as today's colors, and fades them into today's colors over a few hundred meters, so the view from afar does not change. Cost: about 16 to 32 MB of texture memory for eight to twelve materials, and four to twelve texture reads per pixel near the camera. It replaces the "no texture" rule with "painted, never photographic".
3. **Procedural detail in the shader only.** No textures: a few more octaves of stylized noise per material near the camera (blotches, strokes, cracks), computed per pixel. Cost: no memory, but more arithmetic per pixel than option 2's texture reads on a GPU that is already the bottleneck, and less control over the look.
4. **Option 2 with relief.** Option 2, plus the micro and meso relief of P-022 (WP-2.15, WP-2.32) recast as smooth bumps keyed to the same materials: tussocks on grass, stones on dirt, ledges on rock.

## Recommendation

Option 2 now, with option 4's relief to follow in WP-2.15 and WP-2.32. Painted textures made in code keep the rule that nothing is loaded and give the ground near the player the readable, cozy, slightly cartoony surface Niklas describes. Their cost is memory and a few texture reads, which suit a GPU better than more noise per pixel. Build it as WP-2.43 after WP-2.42c, and only once the laptop GPU's frame time is understood (WP-2.42c measures it).

Judge it on renders at walking height of a meadow, a path through a village, a forest floor, a granite slope, a sandstone cliff, a beach and a snowfield, before and after, and on the browser benchmark on both of the G14's GPUs. The style guide's Principles change in the same commit: painted textures on the ground, still no photographic ones, and models keep their vertex colors.

## Decision

Niklas, 2026-12-03: "Painted procedural textures sounds good to me. We want micro detail from this as well as geometry and small height variations and all this." Option 4: painted textures generated in code, with normal maps for the micro detail, as WP-2.43 after WP-2.42c; the geometry (micro and meso relief as smooth bumps keyed to the same materials) in WP-2.15, WP-2.32 and WP-2.34, recast from facets by D-230.

WP-2.43 handed over on 2026-12-03 (`docs/build-order.md`): eleven materials of 512 × 512 texels, 22 MiB with mipmaps, painted in a worker at startup in about 2 s; the ground wears them within 400 m, and D-237 to D-241 ask about the kit, the materials' choice, the reach, the projection and the repeat. The relief as geometry follows in WP-2.15, WP-2.32 and WP-2.34.

Built as WP-2.43 (2.43a and b), signed off 2026-12-03.
