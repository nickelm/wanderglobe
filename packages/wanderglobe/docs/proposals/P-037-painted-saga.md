# P-037: The painted saga

Status: in build order (WP-2.49 done, WP-2.51 to WP-2.59; D-286 to D-293, D-323 to D-328)
Date: 2026-12-05 (first version and revision the same day)
Origin: Niklas, after WP-2.36a (2026-12-05); revised by Niklas the same day
Phase: 2 (the look), 4 (color scripts in the zone briefs), 5 (characters, mobs and spells that read over the world)

## Question

**First version** (2026-12-05, morning). Niklas preferred a painterly style to cel shading: "You play in a world of realistic ground, soft clouds (realistic), and painterly objects. But I would ideally want to obscure ground with ground cover. Grass should be thick and move in the breeze, even if it is painterly." The proposal asked what "painterly" means for objects that were faceted, flat-shaded and inked, and how thick the grass carpet can be. Niklas chose a study first: WP-2.49.

**Revision** (Niklas, 2026-12-05, afternoon). The direction is now broader and decided (D-286):

> Wanderglobe looks like a painted saga: sturdy, simple forms, brush-textured materials, real light and deep atmosphere, with a color script for every zone. The faceted look is retired.

Painterliness lives in materials, light and fog, not in a screen-space filter. Full-screen painterly filters such as Kuwahara are out: they smear structure, cost too much in the browser and shimmer under camera motion. The ground is no longer "realistic" with painterly objects on it; the whole world is painted, the ground first.

The revised questions: what does each part of today's renderer keep, change or remove; what rules govern materials, brushwork, light, air, vegetation, skies, bloom and readability; what does a zone's color script hold; what does the look cost at 60 fps; how is it measured; and in which packages is it built?

## References

Four references, each for a different lesson.

- **"Remains" by Sophie Rose Stübinger** (gamesartist.co.uk/remains). The techniques Niklas's brief names come from this piece: brushstroke textures applied in world space, grass and flower cards that take the terrain's color and face their normals upward so they light as the ground does, and canopies built from clumps with spherical normals. _The page could not be read from this cloud session (its host is outside the network allowlist); the description rests on the brief._ Lesson: a painted look can be built from the material and the normal alone, with no screen filter.
- **The Long Dark.** Simple, solid forms under flat, painted textures; the time of day and the weather recolor the whole frame; fog and blowing snow swallow the middle distance. Lesson: the color of the light and the air sets the mood more than texture detail does.
- **Studio Ghibli backgrounds.** Grass and foliage in visible strokes that follow the form; clean daylight; cumulus as large, simple masses with soft painted shading; foreground detail, background simplification. Lesson: strokes follow the form, and detail lives where the eye is.
- **The Hudson River School** (Thomas Cole, Frederic Church, Albert Bierstadt). Luminous, backlit skies; land that recedes in planes, each lighter and bluer than the one before; a golden haze round the sun; small figures against a vast country. Lesson: aerial perspective as staged planes of value, and glow round the light source.

Six principles follow from them and organize this proposal:

1. **The brush has a size on the canvas; the stroke has a place in the world.** Strokes stay roughly the same size on screen at every distance, so the world reads as painted from 2 m and from 20 km, yet each stroke is fixed to the ground and never swims.
2. **Strokes follow the form.** Down the fall line on cliffs, along the contours on meadows, along the water in valleys.
3. **Depth is a staircase of values.** Each plane of distance steps toward the air's color.
4. **Light and air carry the color.** The palette stays the source of each surface's hue; the light, the shadow and the air shift it toward the zone's script.
5. **Simplify with distance.** Large masses far away, detail near the player.
6. **Characters read above the world.** Figures and spells stay crisper and more saturated than anything painted.

## What the code has today: the audit

An audit on 2026-12-05 of the terrain, vegetation, sky, fog and post-processing code against `docs/visual-style.md` Part I, at `715e53f`. Each row says what the painted saga keeps, changes or removes.

### Terrain shading

| Part         | Today                                                                                                                                                                                                                                                             | Keeps                                                                               | Changes                                                                                                                                                                         | Removes                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Normals      | One smooth normal per vertex, morphed with the level (D-226), everywhere (D-230); `bumpNormal` tilts it over drifts and the canopy's lumps (`terrain/facets.ts`)                                                                                                  | All of it                                                                           | The paint's relief adds a gentle impasto tilt                                                                                                                                   | —                                                                               |
| Light model  | `PlanetLighting.shadeDiffuse`: sun by max(N·L, 0) (pure Lambert), sky irradiance by how much sky the normal sees and its lean toward the sun (`skyLean`), moon and night floor; surfaces exposed up to 0.75 stop over the sky under a low sun (`surfaceExposure`) | Sun, sky, moon, `skyLean`, surface exposure                                         | Lambert becomes the painted ramp: a small wrap, an eased terminator, a shadow side tinted by the script                                                                         | —                                                                               |
| Color        | Biome shades from the vertex, per-pixel covers (rock, snow, ice, fields) blended over soft edges (D-232, D-245); a value noise of 256, 64 and 16 m, ±12% (`detailNoise`)                                                                                          | Palette as the source of hue; covers and their soft edges; the zone's palette shift | The value noise gives way to brush octaves, which carry the value variation                                                                                                     | `detailNoise`'s three octaves, once the brush replaces them                     |
| Painted kit  | Eleven materials painted in code at startup (WP-2.43), 512², albedo around a mean of 1, a gentle normal map, laid twice per material in the frame along the local up (D-244), triplanar on steep ground; fades out 150 to 400 m                                   | The kit's generator, frame, projection and mean-of-1 rule (D-237)                   | Its large daubs become oriented brush strokes; its accents (pebbles, joints, flower flecks, lichen) stay, sparser; it reaches the horizon by octaves instead of fading at 400 m | The second, turned layer per material, which the oriented strokes make unneeded |
| Roads        | Ruts with "walls tilted as flat facets", a crown in "six bands of one tilt each", potholes with "a rim of six tilted facets" (WP-2.30)                                                                                                                            | The road profile, its fades and its wetness                                         | Smooth profiles: ruts, crown and rims shaded by a smooth function of the offset                                                                                                 | The faceted tilts                                                               |
| Micro-facets | Stepped bump relief, off by default since D-230 (`microFacets.ts`)                                                                                                                                                                                                | —                                                                                   | —                                                                                                                                                                               | The module and its switch                                                       |
| Snow         | Soft edges, fine patches, depth, lip and blue shadow (WP-2.42b to WP-2.45), sparkle                                                                                                                                                                               | All of it                                                                           | Blue shade and shadow take the script's cool member                                                                                                                             | —                                                                               |
| Shadows      | A height-field shadow baked round the camera in three grids (`terrainShadow.ts`), soft edges that widen with distance, reaching hundreds of kilometers at low sun; trees, buildings and figures receive and cast none                                             | All of it: these are the long ridge-to-valley shadows the saga wants                | The shadow side's tint from the script                                                                                                                                          | —                                                                               |

### Vegetation

| Part         | Today                                                                                                                                                                                   | Keeps                                                                             | Changes                                                                                                                                                                            | Removes                                      |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Tree crowns  | Smooth lumps with normals half out from the lump and half from the crown's center (D-252); color by value from core to rim; wrap `CROWN_WRAP` 0.5; conifer fill (D-255)                 | All of it: these are the clumped crowns with spherical normals the brief asks for | Object-space brush dabs over the value ramp (P-035's leaves); a warm transmitted rim against the sun                                                                               | —                                            |
| Trunks       | Flared, bent, shaded round, flat bark colors                                                                                                                                            | Form                                                                              | Vertical bark strokes along the trunk (P-035)                                                                                                                                      | —                                            |
| Canopy shell | Terrain tiles lifted by H, smooth normal tilted by 45 m lumps, stand shades per pixel (WP-2.42b)                                                                                        | All of it                                                                         | Brush octaves at crown scale (6 to 45 m), matched to the near crowns' dabs                                                                                                         | —                                            |
| Ground cover | Tufts, tussocks, reeds, bushes, boulders as instanced models; color from the ground under them; normals bent 45% toward the vertical (`BEND` in `groundCoverLayer.ts`); sway with gusts | Placement, ground color, sway                                                     | Grass, flowers and reeds take the local up as their normal (bend 1.0) and the ground's own shaded albedo, paint included, at the root; bushes become clumps with spherical normals | The flat-shaded faces of bushes and boulders |
| Grass carpet | Not built (WP-2.33, D-118)                                                                                                                                                              | Its place in WP-2.33                                                              | Built to this proposal's rules: ground color, upward normals, brushed blades                                                                                                       | —                                            |

### Sky, clouds, fog and air

| Part               | Today                                                                                                                                                                                                                             | Keeps                                                            | Changes                                                                                                                                                                | Removes                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Sky                | Sky-view LUT with multiple scattering (Hillaire), vibrance at golden hour, a sun three times real size with a halo, moon, stars                                                                                                   | All of it                                                        | Graded toward the script's pair; the glow round the sun from the soft bloom                                                                                            | —                                                                     |
| Aerial perspective | Marched per vertex (10 steps) from the camera; clear air shows about a third of the consistent in-scatter while the path is thin, the full amount once it is nearly opaque (`aerialGain`), so ground keeps its hue for some 20 km | The physical march as the base                                   | Stronger beyond the play field (D-293): planes step toward a blue-gray `far` color from the script                                                                     | The rule "ground keeps its palette for 20 km", outside the play field |
| Height fog         | Only as weather: fog, haze, dust and rain shafts in the volumetric march at a third of the resolution; "clear air costs nothing" (`clouds/volumetrics.ts`); `post/heightFog.ts` is a test source                                  | The weather's fog banks, wisps and shafts                        | An always-on analytic height fog, per vertex beside the aerial perspective, pooling in valleys, its scattering tint from the script, warm toward the sun and cool away | —                                                                     |
| Clouds             | Volumetric march shaped by the live weather; warm tops, cool gray undersides; gold and pink at low sun; a cirrus sheet; drifting shadows                                                                                          | The march, the weather's control of shape and cover, the shadows | A three-stop light ramp, edges eroded by stroke-shaped noise along the wind, fewer small puffs, cirrus as brushed streaks, colors from the script                      | The finest detail octave at the edges                                 |

### Post-processing

| Part         | Today                                                                                                                                                                                            | Keeps                                             | Changes                                                                                       | Removes                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Tone map     | AgX, fixed exposure with the sun's twilight gain; tunnel adaptation (D-267)                                                                                                                      | All of it                                         | —                                                                                             | —                                               |
| Grade        | Five time-of-day bands of gain, saturation, gamma and lift (`grade.ts`)                                                                                                                          | The bands, as the script's time-of-day modulation | Split-toning toward the script's pair: lights toward the warm member, shadows toward the cool | The bands' fixed lift colors                    |
| Bloom        | Thresholded at an exposed luminance of 1.6 to 2.4 by the time of day, soft knee, three levels from a quarter of the resolution (`bloom.ts`): only the sun, emissives, fire, lightning and glints | The thresholded bloom, for emissives              | A second, soft glow: low threshold, wide, warm, capped, strength per zone                     | —                                               |
| Grain        | 1.6% peak-to-peak in the shadows, fading toward black, plus a dither of ±0.5 of an 8-bit step                                                                                                    | The dither                                        | —                                                                                             | The film grain, a photographic artifact (D-290) |
| Render scale | Adaptive, 35 to 100%, bilinear upscale                                                                                                                                                           | All of it                                         | —                                                                                             | —                                               |

### Models and effects

| Part                             | Today                                                                                                                                                                     | Keeps                                              | Changes                                                                                               | Removes                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Shading                          | `flatShading: true` on every model: per-face normals from screen derivatives; one color per face from vertex colors; material schemes laid per face center (`builder.ts`) | Specs, budgets, builder, baked occlusion, the kits | Smooth normals with creases kept above a crease angle; color per part with gradients; brush materials | Flat shading; per-face color schemes |
| Outline                          | An inflated back-face hull, `#1A1B1D`, 1.5 to 2 px, on buildings, bridges, props and figures (`outlineNormal` in `builder.ts`)                                            | —                                                  | A selection outline on a targeted figure only (D-287)                                                 | The ink hull on the world's objects  |
| Landform props, tunnels, throats | Flat-shaded karst, pillars, inselbergs; tunnel rock "rough-hewn and faceted"; throats flat-shaded                                                                         | Forms, light inside the bore (D-266 to D-270)      | Smooth normals, rock brushwork as on the terrain                                                      | Faceted rock                         |
| Water                            | Calm water with "faint, large facets from a low-frequency normal pattern", Fresnel sky, sun glint, foam                                                                   | Fresnel, glint, foam, shallows                     | The swell as long painted strokes in the normal, smooth                                               | The facet pattern                    |
| Effects                          | Solid puffs lit in three toon bands, dither fade; explosions with flat-shaded debris                                                                                      | Solid puffs, dither, life, budgets                 | Three bands become the soft ramp; debris smooth                                                       | The hard bands                       |
| Figures                          | Blocky, faceted walker (`figure-walker`, 60 to 150 triangles), outlined                                                                                                   | Blocky, toy-like proportions (the tone rules)      | Smooth, crisper ramp, rim light, more saturation, less fog (Readability)                              | Facets and the ink hull              |

### Cost today

Niklas's runs on the G14's NVIDIA GPU at full screen, 2880 × 1800 at a pixel ratio of 1.5, seed 1983 (P-017's appendix, 2026-12-04 and 2026-12-05): GPU p50 of 9.75 ms on the walk, 5.91 ms on the summit, 15.53 ms on the glide and 16.07 ms on the gorge. The ground's surface is 12 to 14 ms of the glide and the gorge, the land shading alone 4 to 5 ms. At 60 fps (16.7 ms) the walk has about 5 ms of headroom and the glide and the gorge none. The painted saga must therefore replace work on the ground, not only add to it.

## The principles

### 1. Materials

- **Hand-painted look from strokes in world space.** Every surface but the figures and the effects takes brushwork from one brush kit, painted in code at startup from its own seed (no loaded assets, as WP-2.43): stroke sets in a texture array, each holding overlapping elongated strokes along +U with a value jitter per stroke, a soft bristle streak along each, a slightly harder end, and a gentle height for impasto. Static surfaces (terrain, buildings, walls, bridges) project in world space; instanced, swaying ones (trees, cover) in object space, so strokes move with the sway. Steep ground and vertical walls take the frame's triplanar projections (D-244).
- **Color variation and gradients.** The albedo stays the palette's color times a modulation around a mean of 1 (D-237). Each stroke picks one of three tones of that color (shadow, mid, light), so a meadow is several greens, not a texture of noise. Larger gradients carry form: valley floors warmer and darker, heights cooler and lighter; a building darker at its foot and lighter toward its eaves; a crown dark at the core and light at the rim (kept).
- **Soft shading ramps.** One ramp function for every lit surface (below), with a wrap, a terminator softness and a tinted shadow side per material class.
- **Smooth normals throughout.** Terrain as today; models smooth across a part with creases kept where the shape turns by more than about 40°, so a wall reads as a plane and a roof's ridge stays sharp; crowns, bushes and clouds with spherical or clump normals.

### 2. Terrain-aware brushwork

The terrain shader orients its strokes along the land's own fields, so the style grows out of the landform.

- **The orientation field.** Per pixel, three directions in the paint's frame:
  - the **fall line** g, the smooth normal's downhill tangent;
  - the **contour** c = up × g, across it;
  - the **flow** f, from the drainage simulation: the global grid's D8 direction and flow accumulation (`finish.drainage`, 1.5 km cells), uploaded once as a cube-face atlas (D-292), bent toward the nearest river segment's direction within a few river widths (the tile's segment lists, already in the shader), and toward the prevailing wind for sand and snow.
- **The blend.** On cliffs (slopes above about 35°) strokes run down the fall line: vertical streaks. On meadows and hills (about 3° to 30°) they run along the contours. On flats, valley floors and near water they follow the flow. The weights blend in double-angle space ((cos 2θ, sin 2θ)), since a stroke has an axis and no head. On a slope the fall line is the flow at the scale of the tile's gullies, so the fine octaves need no drainage data; the coarse octaves (64 m and up) read the flow atlas, where valleys are wider than its cells.
- **Character from the land.** Flow accumulation lengthens and smooths strokes along valley floors and channels; convex ground (crests, knolls) breaks them into short dabs; layered sandstone lays them along its beds with streaks below each ledge; jointed granite in blocky dabs; snow in long soft strokes along its drifts; farmland along each field's rows.
- **Brush size on the canvas.** Strokes come in octaves of about 1, 4, 16, 64, 256 and 1,024 m; each pixel takes the two octaves whose strokes span roughly 20 to 80 pixels at its footprint, crossfaded by the logarithm of the footprint, as `detailNoise` fades its octaves today. Strokes keep their screen size from 2 m to the horizon and stay nailed to the ground, mipmapped, with no temporal jitter.
- **Sampling.** The angle is quantized into eight axial bins, 22.5° apart; a pixel samples the two nearest bins' rotated coordinates (each bin with its own fixed offset, so neighbors never repeat) and blends them by angular distance. Two octaves by two bins is four samples per material, the two strongest covers eight, about what today's kit spends on two layers of albedo and normal.
- **Continuity.** The orientation comes from the morphed smooth normal and from world-fixed data, so a change of level turns strokes only as far as the surface itself turns.

### 3. Light

- **One real sun**, physically placed and colored by the atmosphere, as today. No second key light, no fill from the camera.
- **The painted ramp.** The sun term becomes R(N·L) = ease((N·L + w) / (1 + w), s), a wrapped Lambert whose terminator is eased over a band s, times the shadow field and the clouds' shadow. The sky term keeps `skyLean`; on the shadow side its color moves toward the script's shadow tint by `shadowDepth · (1 − R)`. Terrain takes a small wrap (about 0.1) and a narrow terminator, so relief stays legible under a low sun; crowns, bushes and clouds a wide one.
- **Long cast shadows.** The terrain's height-field shadow stays the main shadow: ridges throw shadows across valleys for kilometers at low sun, with edges that widen with distance. Its shadow side takes the script's tint, so shade under a warm evening is blue-violet, not gray.
- **Contact.** Figures get a soft contact shadow under them (Readability). Object shadows (trees on the ground, a house on its yard) are a measured option in WP-2.51: one shadow map of about 2,048² within 120 m, on the quality tiers that can pay for it.

### 4. Atmosphere

- **Strong aerial perspective in planes.** Three zones of distance, blended smoothly:
  - the **play field** (to about 1.5 km): today's third of the in-scatter, so the ground the player walks and fights on keeps its colors (theme-park clarity);
  - the **middle ground** (1.5 to about 10 km): the haze rises steeply toward the consistent amount, value compresses toward the air's color;
  - the **far planes** (beyond 10 km): the consistent in-scatter plus a shift toward the script's blue-gray `far` color.
    The steps come from the land: each ridge at its own distance takes its own haze, so a steep middle-ground curve turns successive ranges into flat planes, each lighter and bluer, without banding a continuous slope.
  - **The zone decides how much** (D-293). The curve above is the default shape; each zone's script scales it (`air.aerial`, `air.fogDensity`, `air.fogHeight`). Mountain air may stay crisp to 30 km, while a lowland, a coast or a marsh may be hazy enough to soften the play field's edge.
- **Height fog with a colored tint.** An analytic exponential height fog, integrated in closed form along the view ray per vertex with the aerial perspective (cheap, no march), pooling below a level that follows the mean ground of a large neighborhood (as cloud bases do), so valleys fill and summits stand clear. Its scattering color is the script's `fog` color, pushed toward the warm member toward the sun and the cool member away from it by a forward-scattering phase, so the distance warms in a backlit evening and cools under a high sun or overcast. By night it is dark. The weather's volumetric fog banks, wisps and shafts stay on top.

### 5. Vegetation

- **Grass and ground cover blend into the ground.** A tuft, a carpet blade or a flower takes the ground's shaded albedo at its root, painted kit and brush included, computed by the same function as the terrain pixel there, lighter toward its tip. Grass, flower and reed cards take the local up as their normal, so they light as the terrain does and a meadow of cards reads as one surface with depth.
- **Bushes and crowns as clumps.** Shrubs, bushes and hedges take the crowns' construction (D-252): smooth lumps with normals blended from the lump's and the mass's centers, a value ramp from core to rim, object-space dabs. A warm transmitted rim lights the edge of a crown seen against the sun.
- **Distance.** Near crowns, far models and the shell share one value ramp and one dab scale per screen size (D-255 extended), so the swap at 350 m and the shell's edge stay invisible.

### 6. Skies

The painted clouds keep the existing cloud and weather system: the weather field decides where clouds are, how deep they grow and how they move (WP-2.10); the painting changes how they are lit and edged.

- **Light in three stops.** Lit top, mid and shadow, eased into each other (a soft ramp, never bands), colored from the script's `cloudLit` and `cloudShade` and the sun's color; the silver lining toward the sun stays.
- **Brushed edges.** Near a cloud's edge, the march's finest detail octave is replaced by a stroke-shaped noise elongated along the wind's shear, so edges look laid with a brush rather than eroded by noise. Large masses, few small puffs.
- **Cirrus** as long brushed streaks along the upper wind, catching color after sunset as today.
- **The sky gradient** graded toward the script's pair; the horizon glow round a low sun from the soft bloom.

### 7. Bloom

- **The glow.** A soft, warm full-screen glow in the spirit of World of Warcraft's: the frame's light above a low knee (an exposed luminance of about 0.6), tinted toward the script's warm member, spread wide (the existing chain plus one level, down to a sixteenth of the resolution), added to the image.
- **Never a wash.** The glow adds at most about 12% of white to any pixel, and less in the shadows (it scales with the pixel's own luminance), so dark values keep their depth and the frame keeps its contrast. Figures receive a fraction of it (Readability).
- **Per zone.** The script's `bloom.strength` (0 to 1) scales it; time of day and weather modulate it: strongest in a golden backlit evening, weakest under rain.
- **Emissives** keep the thresholded bloom as today.

### 8. Color scripts

Every zone has a color script: a dominant complementary pair (orange and blue, gold and violet, yellow-green and magenta), the fog's color, the bloom's strength and a mood, modulated by the time of day, the weather and nearby shards. The format is below. Until the director exists (phase 4), the world derives a default script per zone from its climate, biome and today's zone recipe; the director's brief then overrides it (D-288).

### 9. Readability

Tab-target combat must read at a glance: who is where, which one is targeted, what is being cast. The painted world must never swallow the actors.

- **Crisper.** Figures, mobs and spell effects take no brushwork (flat color fields with a soft vertical gradient), a narrower terminator (wrap 0, ease 0.08) and a rim light: the sky's color on the side away from the sun and a faint rim toward the camera.
- **More saturated.** Figures' colors at 1.15 times the saturation of the world around them, within the palette; spell effects may use saturated hues outside the world's range, as emissives do today.
- **Less air.** Within the combat radius (60 m) a figure takes at most a quarter of the aerial perspective and height fog of the ground behind it, and at most a third of the glow (a mask in the scene target's alpha).
- **Grounded.** A soft contact shadow under every figure.
- **Targeted.** A thin selection outline (1.5 px) round the target, colored by its reaction to the player (hostile, neutral, friendly), and a soft ring on the ground; the world's objects carry no outline (D-287).
- **Checked.** In the benchmark's readability view, a figure's luminance contrast with the background directly behind it is at least 3:1 at 10, 30 and 60 m against forest, snow and a sunset sky.

### 10. What the saga does not do

- **No full-screen painterly filters** (Kuwahara, oil-paint, watercolor, edge-detected ink): they smear the structure that strokes are meant to reveal, cost several full-resolution passes in the browser and flicker as the camera moves, because they paint the pixels, not the world.
- **No screen-space canvas or paper texture.** It would slide over the world as the camera turns.
- **No cel bands, no ink lines on the world.** Light is soft and continuous.
- **No photographic textures.** Every stroke is painted in code.

## Material and shading table

w is the ramp's wrap, s its terminator softness (in N·L), "shadow" the share of the script's shadow tint on the shadow side. Octaves are the brush's (Principle 2).

| Surface                                         | Normals                                            | Brushwork                                                                                                                                              | Color variation                                                                                | Ramp (w, s, shadow)              | Extras                               | With distance                                 |
| ----------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------ | --------------------------------------------- |
| Meadow, grassland, pasture                      | Smooth (D-226) + impasto tilt                      | World, planar along up; broad flat strokes along contours, along flow on flats                                                                         | Three tones of the biome shade; warmer in hollows, cooler on heights                           | 0.10, 0.15, 0.5                  | Flower flecks as sparse accents      | Octaves to 1 km; haze takes the rest          |
| Farmland                                        | Smooth                                             | Strokes along each field's rows (its own heading)                                                                                                      | Crop color per field, three tones                                                              | 0.10, 0.15, 0.5                  | Row fade at grazing angles (WP-2.43) | Fields' mean color far away                   |
| Forest floor                                    | Smooth                                             | Short dabs, orientation from flow, broken                                                                                                              | Dark, dappled; leaf-litter warm in fall                                                        | 0.10, 0.20, 0.6                  | Needles, twigs as accents            | Under the canopy shell                        |
| Sand, dunes                                     | Smooth + drifts                                    | Long strokes along the prevailing wind's ripples                                                                                                       | Warm three tones; dark grains as accents                                                       | 0.15, 0.20, 0.4                  | —                                    | Octaves to 1 km                               |
| Dirt, roads, verges                             | Smooth profile (no facets)                         | Along the road's direction                                                                                                                             | Soil color by climate (D-100); packed track paler                                              | 0.10, 0.15, 0.5                  | Wet sheen, pools (WP-2.30)           | Plain road beyond 2 km                        |
| Rock: granite, schist, basalt                   | Smooth                                             | Triplanar in the frame; vertical streaks down the fall line on faces over 35°, blocky dabs on jointed granite                                          | Lithology's shade ±25% (D-234); lichen accents                                                 | 0.05, 0.10, 0.6                  | —                                    | Streaks stay to the far planes                |
| Layered sandstone                               | Smooth                                             | Horizontal strokes along each bed; streaks below ledges                                                                                                | The palette's strata shades                                                                    | 0.05, 0.10, 0.5                  | —                                    | Beds read as bands far away                   |
| Snow, firn, ice                                 | Smooth + drifts                                    | Long soft strokes along the drifts                                                                                                                     | White, blue in shade (script's cool)                                                           | 0.20, 0.25, 0.7                  | Sparkle, lip, blue shadow (D-250)    | Snowlines as today                            |
| Water                                           | Smooth swell                                       | No strokes on the surface; the swell as long strokes in the normal                                                                                     | Depth color, shallows                                                                          | —                                | Fresnel sky, glint, foam             | Patches and streaks along the wind            |
| Tree crowns                                     | Lump normals blended to the crown's center (D-252) | Object-space dabs wrapped round each lump                                                                                                              | Core-to-rim value ramp (kept), fall colors by value                                            | 0.50, 0.40, 0.6                  | Transmitted warm rim against the sun | Far models and shell on the same ramp (D-255) |
| Trunks, limbs, stumps, logs                     | Smooth                                             | Vertical bark strokes along the axis                                                                                                                   | Bark browns in large patches                                                                   | 0.20, 0.25, 0.5                  | Pale cut faces                       | Far models plain                              |
| Canopy shell                                    | Smooth + 45 m lumps                                | World, planar; dabs at crown scale (6 to 45 m)                                                                                                         | Stand shades per pixel                                                                         | 0.40, 0.40, 0.6                  | Snow share (D-233)                   | To 12 km, then terrain                        |
| Grass clumps, carpet, flowers, reeds            | Local up                                           | Blades take the ground's brushed albedo at the root                                                                                                    | Lighter at the tip; flowers as small accents                                                   | Ground's ramp (same normal)      | Sway with the wind field             | Fade into the ground's strokes                |
| Bushes, shrubs, hedges                          | Clump normals                                      | Object-space dabs                                                                                                                                      | Core-to-rim ramp                                                                               | 0.50, 0.40, 0.6                  | —                                    | As trees                                      |
| Boulders, stones, landform props                | Smooth, creases over 50°                           | Rock brushwork, as terrain                                                                                                                             | Lithology; ground color blended at the base                                                    | 0.05, 0.12, 0.6                  | —                                    | Far models smooth                             |
| Buildings: plaster, stone, timber, thatch, tile | Smooth, creases over 40°                           | World triplanar along the part's axes: plaster broad horizontal, stone a dab per course, timber along the grain, thatch and tile down the roof's slope | Darker at the foot (baked occlusion), lighter toward the eaves; roofs lighter toward the ridge | 0.10, 0.15, 0.5                  | Window light at night                | Boxes and prisms take the mean of the brush   |
| Walls, bridges, portals                         | Smooth, creases over 40°                           | As stone buildings; joints as shading                                                                                                                  | Stone shades (`#9D9486` family)                                                                | 0.10, 0.15, 0.5                  | —                                    | As buildings                                  |
| Tunnel bores, throats                           | Smooth hewn swell                                  | Vertical streaks                                                                                                                                       | Dark warm grays, soot                                                                          | Indoor light (D-266)             | Torches                              | Built within 2.5 km                           |
| Figures (walker, adventurers, mobs)             | Smooth, creases over 40°                           | None                                                                                                                                                   | Flat color fields, soft vertical gradient, saturation 1.15                                     | 0.00, 0.08, 0.4 + rim            | Contact shadow, selection outline    | Fog capped within 60 m                        |
| Spell effects, fire, lamps                      | —                                                  | None                                                                                                                                                   | Saturated emissive hues                                                                        | Unlit                            | Thresholded bloom                    | Unfogged within 60 m                          |
| Smoke puffs                                     | Sphere impostor                                    | None                                                                                                                                                   | Smoke grays                                                                                    | Soft ramp (was three toon bands) | Dither fade (kept)                   | Larger puffs far                              |
| Clouds                                          | Density gradient                                   | Stroke-shaped edge noise along the shear                                                                                                               | `cloudLit`, `cloudShade` from the script                                                       | Three-stop soft ramp             | Silver lining                        | Weather-driven, as today                      |
| Sky                                             | —                                                  | —                                                                                                                                                      | Graded toward the script's pair                                                                | —                                | Glow from the soft bloom             | —                                             |

## The color script

### Format

Plain data, cloneable, stored with the world (P-007's brief format). The world layer computes a default per zone; the director's brief may replace any field; the app resolves the script at the camera and hands it to the renderer as uniforms (Rule 6: the renderer never imports the game).

```ts
type Hex = string; // '#RRGGBB', sRGB

/** A zone's color script (P-037). */
interface ColorScript {
  /** The brief's mood, for the specialists and for the defaults of the fields below. */
  mood: 'cozy' | 'serene' | 'majestic' | 'melancholy' | 'eerie' | 'ominous' | 'sublime';
  /** The dominant complementary pair. */
  pair: {
    warm: Hex; // the light's member: sunlit faces, the glow, the near air toward the sun
    cool: Hex; // the shadow's and the distance's member
    dominance: number; // −1 (cool dominates) … 1 (warm dominates)
    strength: number; // 0 … 1: how far light and shadow lean toward the pair
  };
  /** Small areas only: banners, flowers, a shard's glow. */
  accent?: Hex;
  /** Today's ZoneRecipe shift, within RECIPE_LIMITS. */
  palette: { hue: number; saturation: number; value: number };
  light: {
    sunWarmth: number; // −1 … 1, as ZoneRecipe.sunWarmth
    shadowTint: Hex;
    shadowDepth: number; // 0 … 1
  };
  air: {
    fog: Hex; // the height fog's scattering tint
    fogDensity: number; // factor on the default, 0 … 3
    fogHeight: number; // m: the fog's scale height over the valley floors
    aerial: number; // 0 … 1: aerial perspective beyond the play field
    far: Hex; // the color the far planes step toward
  };
  bloom: { strength: number; warmth: number }; // 0 … 1 each
  sky: { zenith?: Hex; horizon?: Hex; cloudLit: Hex; cloudShade: Hex };
  brush: { contrast: number; scale: number }; // contrast 0 … 1; scale a factor on the octaves
  modulation: {
    time: Partial<Record<'dawn' | 'day' | 'golden' | 'dusk' | 'night', ScriptDelta>>;
    weather: Partial<
      Record<'clear' | 'overcast' | 'rain' | 'fog' | 'storm' | 'snow' | 'dust', ScriptDelta>
    >;
  };
}

/** Any subset of the fields above, each replacing or scaling its base. */
type ScriptDelta = DeepPartial<Omit<ColorScript, 'mood' | 'modulation'>>;
```

Shards are not in the brief: they are world state (P-030). Each shard's field gives the renderer its school's color, its radius and its intensity at the camera.

### Resolution, in order

1. **Default** from the world: the zone's recipe (palette shift, haze, sun warmth, which `zones.ts` already stores and does not yet apply), its climate and biome: the cool member blue-gray from the sky by default, the warm member from the sun's warmth and the biome's dominant hue (gold on grassland, ochre in deserts, rose over snow), the mood from the zone's relief and climate (deterministic, Rule 5).
2. **The director's brief** (phase 4) replaces any field.
3. **Time of day**: the grade's band weights (`gradeWeights`) blend the `time` deltas.
4. **Weather**: the weather at the camera blends the `weather` deltas.
5. **Shards**: within a shard's field the accent becomes the school's color, and the pair leans toward it by the field's intensity, up to half its strength; corrupted, scarred land (P-031) lowers saturation and turns the warm member toward the school's color.
6. **Guards**: the palette within `RECIPE_LIMITS`; the play field's air capped; the glow capped; the figures' readability rules untouched.

**In space**, the camera's script blends across zone borders over the same 1 to 2.5 km as the palette shift does, or changes at a barrier (ridge, river, coast). **In time**, changes ease over about 4 s (weather, shards) so nothing pops. The air and the light take the camera's script for the whole view: a painter paints the air of where they stand; the far zone's own palette shift still applies per vertex.

### Example

A starting zone, cozy, orange and blue:

```json
{
  "mood": "cozy",
  "pair": { "warm": "#F2A65A", "cool": "#5B7FA6", "dominance": 0.4, "strength": 0.35 },
  "accent": "#C9533F",
  "palette": { "hue": 4, "saturation": 0.06, "value": 0.04 },
  "light": { "sunWarmth": 0.5, "shadowTint": "#4E6A92", "shadowDepth": 0.55 },
  "air": { "fog": "#E8C9A0", "fogDensity": 0.8, "fogHeight": 120, "aerial": 0.6, "far": "#8FA3B8" },
  "bloom": { "strength": 0.55, "warmth": 0.7 },
  "sky": { "cloudLit": "#FFE2B8", "cloudShade": "#7D8FB0" },
  "brush": { "contrast": 0.5, "scale": 1 },
  "modulation": {
    "time": { "night": { "pair": { "strength": 0.15 }, "bloom": { "strength": 0.3 } } },
    "weather": {
      "rain": { "air": { "fogDensity": 2.2, "fog": "#9AA6AE" }, "bloom": { "strength": 0.2 } }
    }
  }
}
```

Three more, in short:

| Zone                           | Mood    | Pair (warm, cool)                        | Fog                   | Bloom | Notes                                               |
| ------------------------------ | ------- | ---------------------------------------- | --------------------- | ----- | --------------------------------------------------- |
| A high snowfield under a range | sublime | pale gold `#F4D58D`, ice blue `#6E9CC4`  | thin, `#DCE6F0`, high | 0.4   | Strong `far` steps; alpenglow at golden hour        |
| A mire at a river's mouth      | eerie   | yellow-green `#B8C35A`, violet `#6B5B8A` | dense, `#A7B09A`, low | 0.15  | Low `aerial`, the far bank lost in fog              |
| Scarred land near a shard      | ominous | ember `#D9663B`, blue-violet `#4B4F8C`   | `#7A6C80`, low        | 0.25  | Accent the shard school's color; saturation lowered |

## Performance budgets

**Reference** (D-134, D-289): the G14's NVIDIA GPU, full screen at 2880 × 1800 and a pixel ratio of 1.5, Chrome, seed 1983, the four benchmark paths and the new `saga` path. **Target**: 60 fps, a GPU p50 of at most 14 ms and a p95 of at most 16.7 ms on every path. As D-134 says, 60 fps is a goal; no package gives up the look to reach it, and the floors stand: 30 fps over forest on the integrated GPU at 1280 × 704.

What each part of the saga may add to the GPU's frame on the walk and the `saga` path, and what it must save:

| Part                                                 | Package |    Adds at most (ms) | Pays with                                                                 |
| ---------------------------------------------------- | ------- | -------------------: | ------------------------------------------------------------------------- |
| The painted ramp on every surface                    | WP-2.51 |                  0.2 | — (arithmetic only)                                                       |
| Analytic height fog, stronger aerial perspective     | WP-2.52 |                  0.2 | Per vertex, beside the existing march                                     |
| Terrain brushwork                                    | WP-2.53 |                  1.5 | `detailNoise`'s three octaves and the kit's second layer: net at most 0.8 |
| Color script and split-toning                        | WP-2.57 |                 0.05 | —                                                                         |
| Soft glow                                            | WP-2.58 |                  0.4 | Shares the bloom chain's downsamples                                      |
| Vegetation: ground color at the root, brushed crowns | WP-2.54 |                  0.6 | —                                                                         |
| Painted objects                                      | WP-2.55 | 0.5 in the town view | The ink hull's draws: net at most 0.3                                     |
| Painted skies                                        | WP-2.56 |                  0.3 | Stroke noise in place of the finest detail octave at the edges            |
| Readability: mask, rim, contact shadows, selection   | WP-2.59 |                  0.3 | —                                                                         |
| **Total**                                            |         |          **3.5 net** |                                                                           |

- **Walk**: 9.75 + 3.5 = 13.25 ms, inside the target. Since WP-2.50's distant forest (signed off 2026-12-06) the walk runs at 82.2 fps on the G14 (about 12.2 ms a frame, against 93.4 fps before), so the saga's 3.5 ms would bring it to about 15.7 ms: under the 60 fps frame, over the 14 ms median target. WP-2.49 measures the walk again on the reference before WP-2.51 starts; the brushwork's savings on the ground (WP-2.53) are the first place to win the difference back.
- **Gaming PCs** (D-289): the budgets hold at the G14 reference; a faster GPU spends its headroom on a higher quality tier (the object shadow map within 120 m, a denser grass carpet, longer tree ranges, the volumetrics at half resolution), chosen by the quality governor. The look stays the same on every machine.
- **Glide and gorge**: already at 15.5 and 16.1 ms. The brushwork must be net zero there (the far octaves replace the detail noise one for one), and WP-2.53 measures them; whatever remains over goes to the quality governor's tiers, not to the look (D-289).
- **Memory**: the brush kit about 12 MB (eight stroke sets of 512², four channels, mipmaps); the flow atlas about 6 MB (six faces of 512², two half floats). **Draw calls**: at most 10 more (the readability layer and the glow); the ink hull's draws go. **Triangles**: none more but the grass carpet's, which WP-2.33's budget holds. **Startup**: the brush kit painted in at most 150 ms, in a worker or a compute pass.
- **Switches**: every part has an `OFF=` name for the headless and browser benchmarks (`ramp`, `air`, `brush`, `script`, `glow`, `paintedObjects`, `paintedSky`, `readability`), so each package's cost is measured by difference.

## The benchmark scene

One scene, rendered as stills and flown as a path, judges the look and its cost in every package.

**Stills** (`VIEWS=saga` in `tools/render.preview.ts`; seed 1983 and one other seed; each at noon, golden hour and dusk unless stated; one contact sheet per view with before and after):

1. **The village green** at 1.7 m, golden hour, looking down the valley: cozy; grass, cover, houses, the walker close.
2. **A meadow at a forest's edge**, noon, the walker in the chase view: grass taking the ground's color, crowns against the meadow.
3. **A gorge from its floor**: fall-line streaks on the walls, the ridge's shadow across the floor.
4. **Rolling hills from a rise** at low sun: contour strokes, long shadows, planes of value to 40 km.
5. **A range from 30 km over a lake**: aerial perspective in steps, blue-gray far planes, fog in the valleys.
6. **A walled town from its road** at 300 m, dusk: painted objects, window light, the glow.
7. **Moorland under rain and overcast**: the script's weather modulation.
8. **Readability**: the walker and three stand-in figures (the walker's spec recolored) at 10, 30 and 60 m against forest, snow and a sunset sky, with a fire effect and a selection outline.
9. **A shard's field**: a stand-in field placed by the preview until phase 3 places shards.

**Path** (`tools/bench/paths/saga.json`, about 90 s): across the village green on foot, out along a road into a meadow and a forest's edge, up onto a rise facing a low sun, then a glide 300 m up toward the range. Flown headless on lavapipe for the differences between switches and on the G14 with `npm run bench` (`PATHS=saga`), together with the walk, summit, glide and gorge.

**Checks**, automated where they can be:

- **Value planes** (view 5): the mean luminance of terrain pixels in bands of 0–1.5, 1.5–8, 8–30 and beyond 30 km steps toward the `far` color, each band's contrast (standard deviation of luminance) at most 75% of the nearer one's.
- **Play field clarity** (views 1, 2): the mean saturation of terrain within 1.5 km at least 90% of today's.
- **Stability**: a slow pan of 10°/s over the hills of view 4, 60 frames; the mean absolute frame-to-frame difference after motion compensation by the depth buffer under a threshold set from today's frames (strokes must not shimmer).
- **Glow**: no pixel's luminance raised by more than 12% of white; the darkest decile raised by less than 2%.
- **Readability** (view 8): the luminance contrast of figure against the background behind it at least 3:1 at every distance.
- **Cost**: the budgets above, per switch.

## Options

1. **Revised study first, then packages** (recommended). WP-2.49 builds the benchmark scene and style frames of the three largest unknowns (terrain brushwork, the deep air, the glow) behind switches, measures them, and the packages follow in order.
2. **Packages directly.** Skip the study; WP-2.51 starts at once. Faster, but the brushwork's cost on the glide and the gorge is unknown until WP-2.53, and the benchmark scene would be built piecemeal.
3. **Objects first.** Painted objects and the outline before the ground. The objects are a small share of the frame; the ground, the air and the light decide whether the world reads as painted.

## Recommendation

Option 1, with these packages (phase 2, renderer; each ends with the benchmark scene's sheets and its cost table in this proposal's appendix):

- **WP-2.49 The painted saga: benchmark scene and style frames** (revised). The `saga` stills and path; today's look measured; prototypes behind switches of oriented terrain strokes on one cover (meadow), the analytic height fog with stronger aerial perspective, and the soft glow; each against the references at the same views. Changes no default. If the first version's object treatments (B) and (C) were rendered, they inform D-287. **Done when** the sheets, the costs, and a note on what to tune first exist; the default renders as before by a pixel diff.
- **WP-2.51 The painted light.** The ramp in `PlanetLighting` for every lit material, its parameters per class (the table), the shadow side's tint, the soft ramp on smoke puffs; the object shadow map measured as an option. **Done when** stills 1 to 6 hold the relief's legibility under a low sun (side by side with today), and the cost is within 0.2 ms.
- **WP-2.52 The deep air.** The analytic height fog per vertex, the play field, middle ground and far planes, the `far` color; one default script in code. **Done when** the value-plane and play-field checks pass on views 4 and 5.
- **WP-2.53 The brush kit and terrain brushwork.** The kit's stroke sets; the orientation field (fall line, contour, flow); the flow atlas from `finish.drainage` (no `GENERATOR_VERSION` change: the pipeline is untouched); octaves by footprint; eight-bin sampling; the painted kit's daubs replaced, accents kept, `detailNoise` and the second layer retired; smooth road profiles; micro-facets removed. **Done when** cliffs streak, meadows run along contours and valley floors along their flow in stills 3 and 4, the stability check passes, and the glide and gorge are net zero.
- **WP-2.57 The color script.** The format in `src/world/zones.ts`'s records (defaults per zone, deterministic), the resolution at the camera in the app, uniforms for the ramp, the air, the grade's split-toning and the clouds; time-of-day and weather modulation; a shard stand-in; the debug panel's script editor. Film grain removed (D-290). **Done when** two neighboring zones read differently at a glance in views 1 and 7, and changes ease without pops.
- **WP-2.58 The soft glow.** The glow beside the thresholded bloom, its cap, its strength from the script, the figures' mask. **Done when** the glow check passes and golden hour in view 4 glows round the sun without lifting the shadows.
- **WP-2.54 Vegetation in the paint.** Cover and carpet blades taking the ground's brushed albedo, upward normals for grass, flowers and reeds; bushes as clumps; brushed crowns and bark (P-035); the transmitted rim. **Done when** grass at the forest's edge (view 2) shows no seam against the ground and crowns read as painted masses at 2, 50 and 350 m.
- **WP-2.55 Painted objects.** Smooth normals with creases in the builder, brushed materials per material class, color per part with gradients; the ink hull removed; the walker, props, bridges, walls, portals and bores repainted; P-028's cozy proportions where it is accepted. **Done when** view 6 reads as one painting with the ground, the silhouette check (acceptance check 6) still identifies every model, and the town view's budget holds.
- **WP-2.56 Painted skies.** The three-stop cloud ramp, brushed edges, brushed cirrus, the sky's grading; after WP-2.10, which moves the clouds with the weather. **Done when** clouds read as painted masses at noon and golden hour in views 4 and 5 and the march costs no more.
- **WP-2.59 Readability.** The figure material (no brush, crisp ramp, rim, saturation), the fog and glow caps within 60 m, contact shadows, the selection outline and ground ring, ready for phase 5's mobs. **Done when** the readability check passes in view 8.

**Run order** (D-291, decided): WP-2.49 where it stands, then WP-2.51, WP-2.52, WP-2.53, WP-2.57, WP-2.58, WP-2.54, WP-2.55 and WP-2.59, before WP-2.24; WP-2.56 right after WP-2.10. WP-2.33 (the grass carpet) and WP-2.50 (the distant forest, in flight on another branch) follow this proposal's rules for vegetation.

## Decision

- **D-286 holds** (Niklas, 2026-12-05): the painted saga; the faceted look is retired (D-028 superseded; D-230's clause on models superseded).
- **D-287 to D-293 hold** (Niklas, 2026-12-05), as recommended except where noted:
  - D-287: the ink outline goes from every world object; a targeted figure takes a selection outline.
  - D-288: color and atmosphere per zone, in each zone's color script; world defaults until phase 4, then the director's brief.
  - D-289: the budgets at the G14 reference; gaming PCs spend their headroom on a higher quality tier.
  - D-290: film grain removed, the dither kept.
  - D-291: WP-2.49 revised; the run order above. The first version's grass carpet work on WP-2.49's branch (`e3c94ed`) carries over into the revised package and into WP-2.33.
  - D-292: the global grid's drainage gives the brushwork its flow.
  - D-293: the haze depends on the zone; the recommended curve is the default shape each zone's script scales.
- The first version's decision stands as history: Niklas, 2026-12-05, ran the study as WP-2.49, after WP-2.36b and before WP-2.24; its scope is revised above.

**After WP-2.49's review** (Niklas, 2026-12-06): "The strokes are not good; for one thing, they nix the textures we had on the ground. Drop them. The saga fog is kind of nice as long as it can be deactivated later when I look closely. Glow is nice; as long as it can be disabled. […] I believe overall this is the right direction, but not the strokes. And it is making me reconsider the strokes on the houses. More homely houses may instead be the answer." WP-2.49 is done. The terrain takes no brush strokes (D-327): principles 1 and 2's strokes on the ground, the orientation field and the flow atlas (D-292, superseded) no longer apply, the ground keeps its painted kit and textures, and WP-2.53 narrows to smooth road profiles and the micro-facets removed (its 1.5 ms in the budget table freed). The deep air and the glow hold (D-323, D-325), each to be switched off by the player and the fog lessened up close; the air is tuned first, then the glow (D-326). Whether objects take brushed color (D-272's B) or become homely houses without daubs (P-028) is open (D-328), recommended homely houses in WP-2.55; the rules above that brush the objects stand until it is decided.

## Appendix: the benchmark scene's results

Each package of the saga adds its sheets and its cost table here.

### WP-2.49, today and the three prototypes (2026-12-06)

Sheets in `tools/out/wp249c/` (`index.md`, `sheet-<view>.png`: seeds 1983 and 7, a column per shot). The `saga` path headless on lavapipe at 640 × 352, a frame every 0.5 s, 219 frames, the median and the 95th percentile in ms:

| Run                     | GPU wait p50 | GPU wait p95 | CPU p50 | CPU p95 | Draw calls p50 |
| ----------------------- | -----------: | -----------: | ------: | ------: | -------------: |
| Today (full warmup)     |        1,145 |        1,563 |    25.5 |    36.8 |             38 |
| Today                   |        1,076 |        1,537 |    25.1 |    34.8 |             28 |
| Today, again            |          976 |        1,512 |    27.1 |    37.7 |             27 |
| Strokes (`sagaStrokes`) |        1,103 |        1,521 |    24.6 |    36.3 |             27 |
| Air (`sagaAir`)         |        1,085 |        1,527 |    26.7 |    38.8 |             27 |
| Glow (`sagaGlow`)       |          990 |        1,444 |    25.5 |    38.5 |             34 |
| All three               |        1,214 |        1,690 |    27.4 |    40.9 |             34 |

Lavapipe's spread between identical runs (17% at the median) hides each prototype's own cost; the G14 run (`PATHS=saga`, `TRY=`) decides it against the budgets above. Checks: the glow raises no pixel by more than 5% of white, and the darkest decile by under 2% but in three of 26 views (2.4 to 2.6%: the range at noon, seed 1983's snow); the play field's saturation with the air at 86 to 101% of today's; readability 1.1 to 2.2:1 against the sunset (D-326).
