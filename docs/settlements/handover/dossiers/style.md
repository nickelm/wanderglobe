# Dossier: style, look rules and the "medieval-north" art brief

Paths: `WG` = `packages/wanderglobe`, `N` = `apps/nornir`. VS = `WG/docs/visual-style.md`. Values marked **(rule)** come from the repo; **(proposed)** are this brief's tuning values.

## 1. Rules that bind the look

### 1.1 Direction (who decided what)
- **Painted saga** (D-286, `N/docs/design.md` §3): sturdy simple forms, painted materials, real light, deep air. Faceted look retired. "Settlements wear the stone they stand on."
- **Homely houses, no brush daubs** (D-328 holds; D-331, D-347): chunky cozy forms, soft normals, color per part, procedural *material* textures (joints, planks, reeds), never brush strokes. D-272's brushed treatment was replaced; do not revive it.
- **P-028 (Cozy houses) is still `open`**, WP-2.55c "not started before that decision" (build-order.md:1630, D-384). The user's request now asks for exactly this; record it as P-028's answer. P-028's five traits: roof at least half the height and overhang of a meter or more; short thick walls, large doors and windows; no line quite straight (sag, lean, curled edges, fat crooked chimney); 2-4 stacked masses (jetty, dormer, lean-to, porch, outside stair); warm materials, window light, chimney smoke, clutter.
- P-028's rider: "The budget of 200 triangles per building holds". Our LOD0 breaks it (see 4.3).
- Niklas 2026-12-03: houses must become "more fantasy-like"; today's read as plain boxes in a modern rural palette.

### 1.2 Shading and form (VS "Principles", "Rendering Model")
- Smooth normals **with creases**: 40° on flat parts, 75° on curved ones (`CREASE`, `WG/src/render/common/models/builder.ts:114`), never smoothed across parts. Blender: set sharp by angle, 40° (75° on lathed or rounded parts), export custom normals.
- VS "What to Avoid" still says "Smooth shading on models, buildings…"; that line is stale against D-379. Follow the Principles; fix the line in our commit.
- Gradient up each part: color factor 0.94 at its lowest point to 1.06 at its highest (`GRADIENT.span` 0.12, builder.ts:136, D-380). Walls run foot to eaves, roofs eave to ridge. For assembled houses compute it **per building** (as `GeometryWriter.gradeRise`, cityMesh.ts), or every kit module shows its own band.
- AO is baked per vertex; there is no SSAO.
- No outlines, no cel bands (D-287). No alpha-blended soft smoke, no photographic textures.
- **Nothing spindly**: thin members alias; thicken or omit. (Proposed minimum visible thickness: LOD0 5 cm, LOD1 9 cm, LOD2 18 cm, else drop. Rope and laundry line 4 cm.)
- **Silhouette first** (acceptance check 6): every model identifiable as solid black on pale sky. `WG/tools/models.preview.ts` draws such sheets for JSON specs; our contact sheet needs the same silhouette row.
- Roughness 0.8-1.0, non-metal. Pipeline is `MeshBasicNodeMaterial` + `lighting.shadeDiffuse(albedo, normal, positionWorld, undefined, ramp)`; **glTF PBR materials are ignored**. Buildings take `RAMP.ground` {wrap 0.10, soft 0.15, shadow 0.5} (`WG/src/render/world/lighting/planetLighting.ts:145`). Shadow side leans to `SHADOW_TINT #4E7A62`: do not paint shadows or blue into albedo.
- Object shadows: one 2,048² map over 240 m, reach ~120 m, 12 cm texel. Every near caster is drawn twice; count it.
- Saturated primaries are out except emissives. Keep albedo saturation moderate, value 0.05-0.75 linear.

### 1.3 Painted kit: reuse it, no image textures in the GLBs
`WG/src/workers/materialKit.ts:42` `MATERIAL`: plaster 0, stone 1, timber 2, thatch 3, tile 4, rock 5, endgrain 6, gravel 7, earth 8, sett 9, bore 254, none 255. 256² layers; tile side in meters: plaster, stone, timber 2.4; thatch, tile 1.6; rock 1.2; endgrain 1.0; gravel 0.8; earth 1.6; sett 1.2. Tones have mean 1 and **multiply the part's own vertex color**; mipmaps fade to that color by 50-200 m.
- Feature sizes (`MATERIAL_LOOK`): stone course 0.30 m; board 0.20 m; thatch course 0.32 m; tile row and width 0.20 m; sett course 0.12 x 0.20 m.
- Read: `materialTone(material: F, uv: V2): V3` (materialPaint.ts:179); `uv` in **meters**, u level across the face, v **up the slope**. One fetch per pixel (D-375); no triplanar.
- CPU helper: `faceUv(a, b, c, up, level0, level1, out, o)` (materials.ts). `materialOfColor(name, scheme?)` maps color names to materials.
- **Missing layers for us: wooden shingle, turf, log.** `tile` is a passable shingle stand-in (rounded across, dark lip). To add layers: append after `sett`, and widen three places in materialPaint.ts: `materialTone`'s `floors` range, `layerMeters`' loop bounds, `kitFloor`'s range; update `tests/materialKit.test.ts`. Memory +0.35 MB a layer with mipmaps.
- Vertical planking: swap u and v on that face so boards stand upright. Board grain runs along u.
- Night/day windows are **painted by the city shader** on any wall whose `cityWall.z` = 1: 3 m floors, 3.2 m bays (cityLayer.ts:1376). Kit walls must write `cityWall.z = 0` and carry real windows, or they get phantom panes.

### 1.4 Light and windows (rule)
- Emissives (`palettes.ts` `EMISSIVE_COLORS`): window `#FFC98A` (linear 1.000, 0.584, 0.254), lamp `#FFD27A` (1.000, 0.644, 0.195), ember `#FFB347`. City shader's window glow: linear (1, 0.72, 0.4) x 0.9. Day glass today: linear (0.09, 0.10, 0.12) at 0.7.
- Night factor: `clamp((-dot(up, sun) + 0.03) / 0.15, 0, 1)` (`infra/roadShading.ts:1364`). **About a third of panes are lit**, by hash and the settlement's lighting level (`setLighting`: 1 lit, 0.4 dimmed, 0 blacked out).
- Flames: `#FFE2A0` foot to `#FF8A2A` tip. Chimney smoke is gray `#B3B3B3` through the effects system (`chimney` emitter, cityLayer.ts:1333), not geometry.
- Bloom takes only emissives; windows at ~0.9-1.2, lantern cores 1.6-3.5.
- No streetlights (D-043): lanterns on posts, brackets and doors only.

### 1.5 Snow, ruin, wear
- **Buildings have no snow today** (no snow code in `render/world/city`). Trees and cover use temperature plus `land.snowLineShift({ up })` (`forest/forestLayer.ts:549`). Add the same share on up-facing faces (`n·up > 0.35`), snow `#E8ECEF`/`#D5DCE2`, or white fields will hold bare roofs.
- Ruin states exist: `Ruin {Intact, Damaged, Ruined}` (cityMesh.ts): damaged = wall x0.35, roof x0.25, height x0.85; ruined = mound `#6E655A`. Keep the enum; draw our burnt look from it (SCHEMES `burnt`: `#2E2A26`, `#3B342D`, `#211F1C`).
- Ink, grime and wear go in vertex color and AO only: darker splash band on the lowest 0.4 m, moss tint on turf-side and north eaves, paler door tread. No decals needed.

### 1.6 Existing palette (rule; sRGB → linear)
| Name | Hex | Linear |
|---|---|---|
| stone / light / dark | `#9D9486` `#B9B09E` `#7E766A` | .337 .296 .238 / .485 .434 .342 / .209 .181 .144 |
| timber / light / dark | `#6B4F32` `#8A6A45` `#4E3A26` | .147 .078 .032 / .254 .144 .060 / .076 .042 .019 |
| plaster | `#D8CDB8` | .687 .610 .479 |
| thatch | `#A8905A` | .392 .279 .102 |
| roof-red, roof-gray | `#8E5A48` `#5E5E62` | .270 .102 .065 / .112 .112 .122 |
| wood-gray (weathered) | `#8C8475` | .262 .231 .178 |
| canvas, canvas-red | `#C8B48A` `#A85A42` | .578 .456 .254 / .392 .102 .054 |
| rope, setts | `#A8905F` `#958B7C` | .392 .279 .114 / — |
| causeway masonry, mortar | `#A49B8B` `#B3AA98` `#958C7D`, `#5F584E` | courses 0.7 x 1.6 m |
| settlement walls, roofs (VS table) | `#C9BFAF` `#B5A898`, `#8E5A48` `#5E5E62` | map and far view |
Style.Nordic today (`WG/src/world/settlements/styles.ts` PALETTES[2]): walls 8e3b2e c49a55 e5e0d3 3e3a38 9a4a36, roofs 2f3033 6e2e28 3a3c40, pitch 0.85, gable only, chimneys 0.7, spacing 1.3, green 0.6. It is gated to cool biomes and is ~19% of settlements (D-171).

### 1.7 Building stone
- `ROCK_SHADES` (`WG/src/render/world/terrain/rockPaint.ts:161`): three shades and an accent per rock, drawn at lightness x0.8 (`ROCK_PAINT.lightness`). Rows: granite b4ada3 9c958c c9c2b6; gneiss 8f8a84 6f6a66 a9a39a; schist 7c7f72 646859 8e8f80; slate 4f5660 3e444d 626a73; sandstone c9a77a b48c5e d9be93; limestone d8d2c2 c4bdaa e6e1d3; basalt 3a3634 2e2b2b 4a3f3a; and more. It lives in `render`; `world` may not import it, so export the **rock code** in the plan and look up color in the renderer.
- P-040's form table (P-040-geology.md:221): granite = massive gray, low stout houses; sandstone = buff/red walls; slate = dark rubble **and slate roofs**; schist/gneiss/quartzite = rubble with timber uppers; limestone = honey ashlar; basalt = black with light mortar; shale/alluvium/loess = no stone, timber and clay; till = fieldstone.
- So all kit stone must be **tintable**: author with neutral mean-1 vertex value, multiply by the settlement's stone color. Same for paint, roof and cloth.

### 1.8 Concepts and the art loop
- `WG/docs/art-references/concept/`: 75 paint-overs, landscapes only. **None shows a northern village.** I viewed all 36 dressed and biome ones; the only buildings are four tiny white, red-roofed farmhouses in `shrubland-vista--biome--1.webp` (plain gabled boxes with small dark openings, cypresses, a tan yard). Useful for value only: pale walls and warm roofs pop at 1-2 km against olive ground, with cool long shadows. No reference constrains the kit's shapes.
- Values common to the accepted set: warm low light, cool shadow, mid-value greens, tufted foreground. Timber `#4E3A26` on forest ground will vanish: keep some pale element (plaster, gable board, window trim, straw) in every facade.
- Gates (`WG/docs/art-loop/gates.json`, locked, do not edit): mean ΔE100 without a concept ≤ 2, ≤ 1 away from the concept, darkest-decile lightness drop ≤ 3. Settlements inside the 44 biome shots could trip them; those shots were chosen as biome views.

## 2. Originality rules
1. CLAUDE.md Tone: "Invented, never copied. No real places, emblems, brands or languages." Cultures may rhyme with Earth, never quote it. D-974: palettes give sound, theme and motif, never gods, heroes or stories.
2. The user: painterly, original, **do not imitate any existing game or film**. P-046 for agents: no reference images from existing games, no names of games, studios or artists in prompts, scripts, file names, notes or the report. (P-028 and design.md name reference games; do not carry those names over.)
3. Every kit asset is our own: made by committed scripts from primitives and seeded noise. No downloaded meshes, textures, brushes or fonts. License note as for `nornir` parts in PROVENANCE.md ("Our own").
4. No real runes, no readable lettering on signs, no crosses, hammers, valknuts, national or guild emblems. Signs carry **invented pictograms** of the trade (3.7).
5. Shapes to stay away from because they quote something: circular doors set in grassed mounds; dragon-head gables and tiered stave-church roofs; spiral or witch-hat roofs curling to a point; candy-colored, swollen toy houses; perfect black-and-white Tudor grids; Swiss heart-cut shutters.
6. No gore; no modern items (glass bulbs, metal gutters, printed signs).
Our own signature, so it is a style and not a quotation **(proposed)**: *the swaybacked long roof with a bell-cast eave and a woven ridge roll; basket-arched doors in thick timber surrounds; one oversized leaning chimney of the local stone; a carved "wave board" on the gable*.

## 3. Art direction: medieval-north (proposed)

One line: *low timber houses that have settled into the ground, under roofs too big for them.*

### 3.1 Proportions (m)
| | Cottage | Farmhouse | Shop / workshop | Smithy | Inn (showpiece) | Hall | Shrine | Mill |
|---|---|---|---|---|---|---|---|---|
| Footprint L x W | 7.2-9.6 x 4.8-6 | 12-16.8 x 6-7.2 | 6-9.6 x 6-7.2 | 8.4 x 6 | 19-24 x 9.6 + wing 9.6 x 7.2 | 21.6-28.8 x 9.6 | 6 x 4.8 | 8.4 x 7.2 |
| Plinth above floor-side ground | 0.45 | 0.5 | 0.5 | 0.4 | 0.6 | 0.9 | 0.8 | 1.2 (stone lower story) |
| Storeys: ground wall / upper | 2.5 / attic | 2.5 / attic | 2.6 / 2.2 | 2.8 | 3.7 / 2.5 + attic | 3.2 | 2.6 | 2.6 / 2.3 |
| Ridge above floor (widest span) | 6.1 | 6.8 | 8.2 | 5.9 | 11.9 | 8.9 | 5.5 | 8.6 |
| Roof share of that | .59 | .63 | .42 | .53 | .48 | .64 | .52 | .43 |

Ridges follow from the wall heights, half the span and the pitches below.
- **Floor grid**: bay 2.4 m, half bay 1.2 m. It equals the plaster, stone and timber tiles (2.4 m), so textures run through module seams.
- **Pitch**, fixed per roof material: thatch 50°, shingle/slate 46°, turf 36°. Spans vary by stretching the field strip along the slope (0.85-1.15).
- **Bell-cast eave**: the last 1.1 m of slope eases to 30°. Overhang 0.75 m at eaves, 0.6 m at gables (0.45 on turf, up to 1.0 on inn and hall). On a cottage (wall 2.5, plinth 0.45) a straight 50° eave drips 2.05 m over the ground, with the bell-cast 2.5 m (2.07 m over the floor and stoop). Lift the eave over doors or give them a porch, since alver reach 2.25 m.
- **Roof thickness** visible at edges: thatch 0.35 rolled round, turf 0.30 over a birch-log edge, shingle 0.12, slate 0.10.
- **Ridge sag**: 2.5-4% of length, max 0.45 m (cottage 0.25, inn 0.40), parabola with its low point shifted by up to ±15% of L.
- **Lean**: whole house 0.8-2.2° (top of a 2.5 m wall moves 3-10 cm); chimneys 3-6° with one kink; posts 1-2°. Row neighbors lean by the same sign ±1° so walls do not intersect; keep a 0.35 m gap or a shared wall.
- **Wall bulge**: ±3 cm between bays. Corner posts proud 4 cm and 0.28-0.32 m thick. Jetty 0.45 m on carved brackets.
- **Doors**: basket (three-centered) arch over straight jambs; leaf 1.1 x 2.1 m clear, surround 0.28 m wide. Windows 0.8 x 0.9, sill at 0.9 above the floor, segmental head, muntins 6 cm, 2 x 3 panes.
- **People** (`N/src/game/character/peoples.ts`): human up to 2.0 m, alv 2.25, dvärg 1.5, vätte 1.25, **troll 2.6-3.2 m with a 0.7 m capsule radius**, and all are playable. The enterable inn needs a main door 1.9 m wide x 3.35 m clear and ceilings of at least 3.5 m; the camera needs the height as well. Cottage doors stay human.
- **Walking** (`movement.ts`): step up 0.35 m, climb limit 40°, body 1.8 x r 0.35. Stair risers 0.17-0.20 m, treads 0.30 m; door thresholds ≤ 0.15 m.

### 3.2 Soft lines without seams: warp the house, not the part
Kit parts are authored **straight on the grid**, with only local hand-made wobble that is zero at module joints. The builder bends the assembled house with one continuous map, so sag and lean run through all parts and no gap can open. House frame: x along the ridge, y up from the floor, z across; L half length, H eaves height, R ridge height, s seed:
```
r  = smoothstep(H * 0.7, R, y)
y' = y - sag * r * (1 - ((x - x0)/L)^2) + 0.03 * r * noise(x/1.7, s)    // ridge sag, wavy eave
x' = x + leanX * max(y,0) ;  z' = z + leanZ * max(y,0) + bulge * sin(PI*clamp(y/H)) * noise(x/2.4, s+1) * sign(z)
```
All terms vanish at y ≤ 0, so plinths, doors' thresholds and colliders keep the plan's footprint. Apply it on the CPU while merging, to positions and (by the inverse-transpose or a recompute) normals. Snap the roof's own noise at joints to zero. Lap roof strips 4 cm like shingles, upper over lower ("Practical first": overlap, not exact stitching). Use the same function for LOD0-2 so levels line up. Anything attached (sign, lantern, laundry end) must be warped by the same map. Use `src/core/exact.ts` if any warped point feeds game data (door positions: they do).

### 3.3 Materials (hex → linear; tint jitter per house ±5% value, ±3° hue)
| Material | Base shades | Kit layer | Note |
|---|---|---|---|
| Timber, tarred/dark | `#4A3526` .068 .036 .019; `#5A3E28` .102 .048 .021 | timber | posts, beams, surrounds |
| Timber, honey | `#8A6A45`; `#9A7A54` .323 .195 .089 | timber | infill boards, new repairs, gable boards |
| Timber, silvered | `#8C8475`; `#8A7A62` .254 .195 .122 | timber | old barns, fences, shingles |
| Limewash | `#E3D3B2` .768 .651 .445; `#D8CDB8` | plaster | warm infill; at most 40% of a facade |
| Ochre wash | `#C49A55` .552 .323 .091 at 70% toward limewash | plaster | shops, inn |
| Painted boards | red-ochre `#7E4038` .209 .051 .040; moss `#58704E` .098 .162 .076; slate blue `#5F7480` .114 .175 .216; mustard `#B8863E` .479 .238 .048 | timber | doors, shutters, some walls; one per house |
| Thatch, fresh / old | `#B79A5E` .474 .323 .112 / `#7F6D48` .212 .153 .065 | thatch | by age; old thatch mossy on the shaded slope |
| Thatch ridge roll | `#8C7340` .262 .171 .051 | thatch | darker woven ridge |
| Shingle | `#7A6A58` .195 .144 .098; `#5F5548` .114 .091 .065 | tile, later shingle | silver-brown |
| Turf | `#6E7A3E` .156 .195 .048; `#5B6A34` .105 .144 .034 | turf (new) | tint 50% toward the ground's grass |
| Slate | `ROCK_SHADES.slate` x0.8 | tile | where geology gives slate |
| Local stone | rock code → three shades x0.8, mortar 0.75x | stone, rock for rubble | plinths, chimneys, walls |
| Panes by day | `#7C5A3A` .202 .102 .042 with a top-lit gradient to `#E2C48A` .761 .552 .254 | none | oiled-hide amber, warm even at noon; replaces near-black glass |
| Panes lit | window `#FFC98A` x 1.0 | emissive | a third of panes; inn 80% |
| Iron | `#2C2A28` | none | hinges, brackets, chunky |
| Cloth, laundry | `#C8B48A`, `#A85A42`, `#5F7480`, `#E3D3B2` | none | muted |
Value plan per facade: dark frame (0.05) / pale or honey infill (0.35-0.65) / roof mid (0.15-0.4) / amber window accent. Wealth: poor = silvered boards, turf, no paint; middling = one painted door, thatch; rich = limewash, shingle or slate, carved boards, more windows.

### 3.4 Silhouettes by type
- **Cottage**: swaybacked loaf; one fat chimney at a gable end; door off-center. **Farmhouse**: long loaf with a barn end (wide double door) and lean-to. **Workshop**: open-front lean-to on posts, stacked goods. **Shop**: gable to the street, jettied upper floor, fold-down counter, hanging sign. **Smithy**: low, broad stone hood chimney, open forge front. **Mill**: stone lower story in the water, wheel 4.2 m, sack hoist gable. **Shrine**: small, steep, pentagonal apse end, lantern on the ridge, ring of stones; no real faith's symbol. **Hall**: longest unbroken roof, bowed long walls (plan bulge 0.6 m), carved porch.
- **Inn**: two masses in an L under one flowing thatch, a round-ended bay (3.6 m radius, half drum, conical thatch merging into the main roof), eyebrow dormers over a row of lit windows, a wide porch with bench and lanterns, the great basket-arched door, two chimneys, yard with stable and well. It must read as the warmest, widest thing in the street at 100 m: most lit windows, palest walls.

### 3.5 Streets and ground
Cobbles `sett` layer over `#958B7C` tinted to local stone; dirt from the road shader's soil color; retaining walls and steps in local stone, coping `stone-light` ratio (x1.45 luminance), as the causeways do.

### 3.6 Life
Woodpiles always under eaves on a gable; laundry only on sunny yards; hedges 1.0-1.4 m; flowers muted (`flower-*` colors); lanterns at doors, corners, bridges, gates and the inn, spaced 18-30 m on main streets only.

### 3.7 Trade pictograms (invented, raised relief, no text)
Loaf with three cuts (baker), jar with a wave (alewife/inn), split wheel (wright), folded cloth (weaver), horn and flame (smith), leaf in a bowl (herbs), fish in a hoop (fishmonger), boot sole (shoes). One per building, on a chunky bracket.

## 4. Kit specification

### 4.1 Conventions (proposed; fits the engine's frames)
- Meters. glTF: **+Y up, +X along the wall (left to right seen from outside), +Z outward**. In Blender (Z up): X along, **-Y outward**, Z up; `export_yup=True` gives the above. The engine's model frame is +x forward, +y up, +z right (spec.ts), and `writeModel` in cityMesh.ts maps it to the plan without mirroring, so the same frame works.
- Origins: wall-like parts at bottom center on the **outer wall face plane**, y = 0 at the storey's floor. Roof strips at the lower edge on the wall plane at eaves height. Freestanding parts at ground center. Chimney at the roof-line center with 1.5 m of buried shaft. Doors and windows at opening bottom center. Hinges and lights as named empties: `at_lamp`, `at_smoke`, `at_door`, `at_sign`.
- Footings: parts that touch ground carry a skirt; vertices with y < 0.05 are the ones `writeModel` sinks. Under coarse LOD terrain current plinths go 20-24 m deep (`PLINTH`, D-640); do that in the builder, not in the kit.
- LODs as separate meshes `name_LOD0..2` in one GLB, same origin, bounds within 5 cm.
- Vertex data, no textures: `COLOR_0` (linear, neutral for tintable groups), normals, `TEXCOORD_0` in meters, AO in a custom `_AO` attribute (or COLOR_0 alpha), material slot names → tint group and `MATERIAL` index: `mn_post`, `mn_board`, `mn_plaster`, `mn_stone`, `mn_thatch`, `mn_ridge`, `mn_shingle`, `mn_turf`, `mn_paint`, `mn_iron`, `mn_pane`, `mn_cloth`, `mn_canvas`.
- **glTF flips V** (Blender's exporter writes 1 - v): undo it in the loader, or v runs down the slope and thatch laps upside down.
- Watertight not required; drop faces hidden against walls. All shapes from a seeded RNG in the script; no `random` without a seed, no timestamps in output; hash the GLB and test regenerate-equals-committed.

### 4.2 Parts (68; triangles LOD0 / LOD1 / LOD2; sizes W x H x D in m)
| # | Part | Size | Tris |
|---|---|---|---|
| 1 | plinth_bay | 2.4 x 0.6 x 0.45 | 60/12/4 |
| 2 | plinth_corner | 0.6 x 0.65 x 0.6 | 48/14/6 |
| 3 | plinth_tall_bay (exposed lower story) | 2.4 x 2.4 x 0.5 | 110/20/4 |
| 4 | undercroft_door_bay | 2.4 x 2.4 x 0.6 | 190/50/8 |
| 5 | wall_board_bay | 2.4 x 2.5 x 0.22 | 70/12/2 |
| 6 | wall_plaster_bay (braced frame) | 2.4 x 2.5 x 0.22 | 90/18/2 |
| 7 | wall_log_bay | 2.4 x 2.5 x 0.30 | 110/14/2 |
| 8 | wall_half_bay | 1.2 x 2.5 x 0.22 | 44/8/2 |
| 9 | wall_upper_bay | 2.4 x 2.2 x 0.22 | 90/16/2 |
| 10 | corner_post | 0.32 x 2.5 x 0.32 | 40/12/4 |
| 11 | jetty_beam_bay | 2.4 x 0.35 x 0.55 | 70/16/4 |
| 12 | bracket_carved | 0.2 x 0.7 x 0.5 | 44/12/0 |
| 13 | gable_field (stretch in both axes) | 6 x 3.6 x 0.22 | 130/30/4 |
| 14 | gable_wave_board | 1.2 slope x 0.3 | 48/12/0 |
| 15 | bay_drum (inn round end, half) | r 3.6 x 3.7 | 420/110/28 |
| 16-19 | thatch: eave, field, ridge, verge | 2.4 x 1.2 slope | 110/70/90/90 → 22/10/18/18 → 4/2/4/4 |
| 20-23 | shingle: eave, field, ridge, verge | 2.4 x 1.2 slope | 90/60/60/70 → 14/8/12/14 → 4/2/4/4 |
| 24-27 | turf: eave (log edge), field, ridge, verge | 2.4 x 1.2 slope | 110/60/60/80 → 20/8/12/16 → 4/2/4/4 |
| 28 | thatch_hip_cone (drum roof, half) | r 4.4 x 4.2 | 360/90/24 |
| 29 | dormer_gabled | 1.6 x 1.8 x 1.9 | 260/64/14 |
| 30 | dormer_eyebrow | 2.4 x 0.9 x 1.4 | 240/60/12 |
| 31 | porch_small | 2.0 x 2.6 x 1.4 | 280/70/16 |
| 32 | porch_wide (inn, hall) | 4.8 x 3.9 x 2.2 | 520/130/28 |
| 33 | lean_to_bay | 2.4 x 2.2 x 2.4 | 220/54/12 |
| 34 | stoop_steps (2 risers) | 1.6 x 0.4 x 0.7 | 48/20/6 |
| 35 | stair_outside (timber, 2.4 m rise) | 1.2 x 3.3 x 4.0 | 340/90/16 |
| 36 | step_flight_stone (1.0 m rise) | 2.4 x 1.0 x 1.8 | 96/36/8 |
| 37 | chimney_rubble (crooked) | 1.1 x 4.2 x 0.9 | 220/60/14 |
| 38 | chimney_twin_inn | 1.8 x 5.0 x 1.1 | 320/80/18 |
| 39 | forge_hood | 2.4 x 3.6 x 1.8 | 260/64/16 |
| 40 | door_basket | 1.66 x 2.4 x 0.35 | 220/50/6 |
| 41 | door_great (inn) | 2.5 x 3.65 x 0.5 | 420/100/10 |
| 42 | door_barn_double | 2.8 x 2.6 x 0.3 | 200/44/6 |
| 43 | door_plain_shed | 1.1 x 2.0 x 0.2 | 90/20/4 |
| 44 | window_small | 0.9 x 0.9 x 0.25 | 120/26/4 |
| 45 | window_shuttered | 1.7 x 1.1 x 0.3 | 190/40/6 |
| 46 | window_row (inn, 3 lights) | 2.3 x 1.2 x 0.3 | 260/54/6 |
| 47 | shop_counter_bay | 2.4 x 2.5 x 1.0 | 260/60/10 |
| 48 | sign_bracket + 8 pictogram plates | 1.0 x 0.9 x 0.12 | 180/44/6 |
| 49 | lantern_bracket | 0.4 x 0.6 x 0.5 | 130/30/4 |
| 50 | lantern_post | 0.5 x 2.7 | 170/40/8 |
| 51 | fence_wattle 2.4 | 2.4 x 1.1 | 130/24/2 |
| 52 | fence_rail 2.4 | 2.4 x 1.0 | 80/24/4 |
| 53 | fence_privacy_board 2.4 | 2.4 x 1.7 | 100/20/2 |
| 54 | garden_gate | 1.2 x 1.3 | 110/26/4 |
| 55 | yard_wall_stone 2.4 | 2.4 x 1.2 x 0.5 | 90/18/6 |
| 56 | retaining_wall_bay | 2.4 x 1.2 (stack) x 0.6 | 80/16/4 |
| 57 | wall_coping / railing 2.4 | 2.4 x 0.9 | 90/24/4 |
| 58 | town_wall_bay | 7.2 x 7 x 2.2 | 420/110/20 |
| 59 | town_wall_tower | 7 x 11 x 7 | 760/180/40 |
| 60 | town_gate | 9 x 10 x 6, passage 3.6 x 4.2 | 1,100/280/60 |
| 61 | palisade_bay | 2.4 x 3.2 | 160/36/6 |
| 62 | well_roofed | 2.6 x 3.0 | 380/90/20 |
| 63 | market_stall (2 awnings) | 3.0 x 2.8 x 2.2 | 320/80/14 |
| 64 | handcart | 2.6 x 1.3 x 1.3 | 360/90/16 |
| 65 | mill_wheel | r 2.1 x 1.0 | 460/110/24 |
| 66 | woodpile | 2.0 x 1.2 x 0.7 | 200/40/8 |
| 67 | laundry_line (3 cloths) | 4.0 x 1.9 | 150/40/6 |
| 68 | barrel_crate_sacks | 1.4 x 1.0 x 1.2 | 260/60/10 |
Trees, orchards and hedges: reuse `tree-*`, `field-hedge`, forest layer; no kit parts.

### 4.3 Budgets
Rules: under 500 draws and 2 M triangles a frame; **settlements ≤ 40 draw calls and 0.3 M triangles** in the standard city views, ≤ 1.5 ms (VS, Performance Budgets); building class 12-200 triangles (`MODEL_BUDGETS`, spec.ts; tests/models.test.ts holds JSON specs to it, GLB parts are outside that check).
Proposed: assembled cottage LOD0 ~4,000, LOD1 ~850, LOD2 ~150; inn 11,000 / 2,400 / 380 (plus ~6,000 interior, drawn only within 25 m). Switch at ~40 m and ~140 m, LOD2 to ~450 m, then merged blocks to ~1.5 km, then impostor or today's box/prism levels. Estimated town at street level: 12 x 4,000 + 60 x 850 + 230 x 150 + props 60 k ≈ 0.19 M, before the shadow pass (casters within 120 m add most of the first two terms again) → about 0.29 M, just inside. This is an estimate, not a measurement.
- **Do not instance house parts one draw per part**: 60 parts x 3 LODs passes 40 draws. Merge houses into cell meshes with the city material's attributes (`position, normal, color, cityGround, cityWall, cityPaint, citySoft`), one draw per cell: 64 m cells for LOD0-1 (about 15 within 140 m, half of them in view), 256 m cells for LOD2, since 64 m cells out to 450 m would be some 150 draws. Instance only repeated freestanding props (fences, lanterns, stalls: about 20 draws).
- LOD2 of a house should be a warped shell written by the grammar (as `writeBuilding`), not the sum of part LOD2s.
- Non-indexed city vertices cost 84 B (21 floats), 252 B a triangle: 0.2 M triangles ≈ 50 MB. Index them or pack colors, normals and material into bytes.

## 5. Tooling facts (checked in this container)
- No `blender` binary, but **`bpy` 5.3.1 installs from PyPI for Python 3.13** and runs headless: a cube exported to GLB and rendered in Cycles on 4 CPU cores in 2.3 s (160 x 90, 4 samples). Wheels in `/tmp/claude-0/s/277912194949/scratchpad/wheels`, venv in `/tmp/claude-0/s/277912194949/scratchpad/bpyenv` (`bin/python script.py`). Scripts should accept both `blender -b -P` and plain `python` with bpy, and pin the version.
- `pip download` writes to the cwd: run it outside the repository.
- GLB precedent: `.glbz` = gzipped GLB, `unpacked()` in `N/src/app/character/packed.ts`, content digest in the file name, `manifest.json` naming files, byte-identical rebuild test. **The engine has no GLB loader or asset folder but fonts.** It needs a small GLB reader that also runs in Node (headless renders) and gives typed arrays; `GLTFLoader` materials are useless here.

## 6. Conflicts with our plan, and advice
1. **D-014, D-698, CLAUDE.md Stack and Rule 11**: engine models are built in code from JSON specs; the engine loads no external assets but fonts; only Nornir loads assets, CC0. A Blender kit in the engine breaks the letter of all four. Advice: put it in `WG/assets/kits/medieval-north/` (the explorer and `tools/render.preview.ts` need it, and by the borderline test another game on this world would too), as our own script-made work; amend D-014/D-698 by a new decision marked for Niklas and edit the CLAUDE.md lines in the same commit. The alternative, `N/assets/kits/`, keeps the rules but leaves the engine's own renders with gray boxes.
2. If in the engine: `tests/pack.test.ts` `ALLOWED` admits only `assets/fonts/`; extend it. Load by `new URL('…', import.meta.url)` or `assetUrl()` (`src/core/assets.ts`), never `import.meta.env`, `?url` or glob (Rule 8, D-790). Node reads the same URL with `fs`.
3. **`src/world/settlements/` may import nothing of the renderer** (Rule 6, lint). Style-pack *data* (rules, grammar, part ids, sizes, sockets, tint slots) must be plain JSON/TS readable there; GLB meshes and colors belong to `render`. Part sizes the layout needs come from a generated `parts.json` beside the GLBs.
4. Determinism: grammar and warp in `world` use `src/core/exact.ts`, no `**` or `Math.sin` (Rule 5).
5. `Style.Nordic` covers only cool biomes and ~19% of settlements. "medieval-north" should attach to that style first; the ten test sites on seed 1983 must be Nordic or forced to the pack, and the report should say which.
6. Budget rule "12-200 per building" and P-028's rider must be replaced in VS (Polygon Budgets, Buildings, Performance) in the same commit as the code; also VS's stale "smooth shading" line and the texture rule if we add layers.
7. Proposal and ids: repo convention is `P-nnn` in `WG/docs/proposals/` plus the index in `docs/proposals/README.md` (files without a number in the name exist: `engine-game-split.md`, `naming.md`). Ids are reserved by a commit pushed to `main`, which the user forbids here: take ids above every branch's, list them in TODO's *Reserved ids* on our branch, and flag it. Highest seen over the local branches' `TODO.md` and `docs/`: D-1152, WP-2.175, P-058 (fetch before choosing).
8. VS "Kits" must not lose today's five styles: other cultures keep `writeBuilding` until they get packs.
9. Rule 14 and D-046: culture comes from history later; keep the pack's inputs (stone, wealth, age) as plain fields.
10. Quality checks to build into the contact sheet: silhouette row; lit at 25° sun from the front left and as a dusk row with windows on; each part next to a 1.8 m figure; a warped assembled cottage and inn, not parts alone; texture density by the engine's real `materialTone`, since Cycles previews will not show it.
