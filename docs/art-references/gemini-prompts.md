# Gemini Prompts for Concept Paint-Overs

Prompts for painting concept art by hand over the biome reference shots of seed 1983, in an image model's web interface. Written by `node tools/geminiPrompts.mjs` from `biome-shots.json`; edit the tables in that script, not this file. 44 shots, 106 prompts: 44 strict, 26 dressed, 30 biome, 2 scar-glassed-sand, 2 scar-frozen-forest, 2 scar-poisoned-marsh (scar-glassed-sand over hot-desert, scar-frozen-forest over taiga, scar-poisoned-marsh over wetland).

## How to Use

1. **Render the shots** if `renders/` is empty (the renders are not committed): `node tools/biomeShots.capture.mjs`.
2. **Run strict first.** Strict keeps the render's sun, time and composition, so it shows whether the image model keeps a frame before it is asked to add anything; it also gives the color grades the renderer can be fitted to. Run dressed, biome and the scars after strict works for a shot.
3. **One prompt, one render.** Open a new chat, attach `renders/<shot-id>.png`, paste the prompt (each code block copies in one click) and generate. Keep the frame wide: if the result comes back square or cropped, say "Keep the 2560 × 1080 frame of the screenshot" and regenerate.
4. **Save the download into `concept/inbox/`** (ignored by git), named `<shot-id>--<variant>.png`, for example `temperate-grassland-vista--dressed.png`; any suffix after a further `--` is ignored.
5. **Import:** `node tools/concept.import.mjs`. It converts each file in the inbox to WebP of about 0.5 MB, saves it as `concept/<shot-id>--<variant>--<n>.webp` with the next free number, adds an entry with status `candidate` to `concept/index.json`, and moves the original to `concept/inbox/imported/`. For a file with Gemini's own name: `node tools/concept.import.mjs --shot temperate-grassland-vista --variant dressed <file>`.
6. **Judge:** in `concept/index.json`, set an entry's `status` to `accepted` or `rejected` and write why in `notes` (what to keep, what went wrong). Rejected files stay, so the record shows what the prompts produce.

## Variants

| Variant | Applies to |
| --- | --- |
| strict | Every shot. Restyles only surfaces, light, color and atmosphere; keeps the sun direction and time of day, so a result can serve to fit color grades. |
| dressed | Implemented biomes. As strict, plus small ground details typical of the biome; no new landforms, trees or structures. |
| biome | Biomes with content listed under "missing" in biome-shots.json: the partial biomes, and the implemented ones that still lack something. Adds that content; where it is a landform, the prompt allows exactly that landform. |
| scar-glassed-sand | Planned scar of fire, painted over the hot-desert shots. Surface only; no landform changes. |
| scar-frozen-forest | Planned scar of ice, painted over the taiga shots. Surface only; no landform changes. |
| scar-poisoned-marsh | Planned scar of the deep, painted over the wetland shots. Surface only; no landform changes. |

## The Style

Every prompt carries the painted saga of `docs/design.md` (Section 3) and proposal P-037 in full, so each one stands alone:

- **Forms:** sturdy and simple; bold, readable shapes rather than fine detail; detail near the camera, broad masses far away.
- **Materials:** textured by the brush, with visible strokes that follow the form (down slopes, along contours, along water).
- **Light:** one real sun, kept at the render's direction and time; soft painted shading with an eased edge; colored shadows, warm light against cool violet-blue shade.
- **Air:** strong aerial perspective in planes; distant ranges step down in value toward a blue-gray haze; a soft warm glow on sunlit edges and around the sun, never a wash.
- **Vegetation and sky:** canopies as rounded painted clumps with a warm rim toward the sun; clouds as large masses in three painted values with brushed edges.
- **Color script:** per biome, a mood and a warm/cool complementary pair (gold on grassland, ochre in deserts, rose over snow) and a haze color; the scars lower saturation and turn the warm member toward their school.
- **Never:** ink outlines, cel bands, photographic textures, an overall filter; any text or logo; any resemblance to an existing game.

Every prompt keeps the frame, camera, horizon and every landform, forest, water body, road and structure, and forbids unrequested paths, tracks, footprints, channels, streams, rocks and buildings. The sun's place is given relative to the camera (ahead, to the left or right, behind) and as a compass direction; the sun is out of frame in every shot.

## Shots

### ice-sheet-vista

- Render: `renders/ice-sheet-vista.png`
- Biome: Ice sheet (implemented), vista
- Light: 18:00, sun 21° up, to the left; clear
- Variants: strict, dressed, biome

#### ice-sheet-vista · strict

Save as `ice-sheet-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows an ice sheet, a high plain of snow and ice, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the undulating snow plain in the foreground and the snowy mountain range on the horizon.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.

Light: early evening (18:00 local time), the sun fairly low, about 21° above the horizon in the west, to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the left, and shadows fall to the right, across the frame. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: sublime, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### ice-sheet-vista · dressed

Save as `ice-sheet-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows an ice sheet, a high plain of snow and ice, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the undulating snow plain in the foreground and the snowy mountain range on the horizon.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.

Ground details: small wind-carved ridges (sastrugi) and drift tails in the snow, and a glint of wind-polished ice crust here and there; small, sparse and lying on the existing ground.

Light: early evening (18:00 local time), the sun fairly low, about 21° above the horizon in the west, to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the left, and shadows fall to the right, across the frame. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: sublime, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### ice-sheet-vista · biome

Save as `ice-sheet-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows an ice sheet, a high plain of snow and ice, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the undulating snow plain in the foreground and the snowy mountain range on the horizon.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (crevasses, ice cliffs and seracs), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are crevasses, an ice cliff and seracs; every other landform stays exactly as it is.

Restyle: Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.

Add: Where the ice slopes, open crevasses in loose parallel sets: long, narrow cracks with blue-shadowed walls and snow bridges, curving across the slope. At the far edge of the ice plain, before the mountain range, let the sheet end in a low ice cliff of glacier blue, broken into seracs (tall blocks and towers of ice).

Light: early evening (18:00 local time), the sun fairly low, about 21° above the horizon in the west, to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the left, and shadows fall to the right, across the frame. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: sublime, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### ice-sheet-walk

- Render: `renders/ice-sheet-walk.png`
- Biome: Ice sheet (implemented), walk
- Light: 06:45, sun 25° up, to the right; fair
- Variants: strict, dressed, biome

#### ice-sheet-walk · strict

Save as `ice-sheet-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows an ice sheet, a high plain of snow and ice, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the snow slope, the mountain range at the right and the smooth snow close to the camera.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.

Light: early morning (06:45 local time), the sun fairly low, about 25° above the horizon in the east, to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the right, and shadows fall to the left, across the frame. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: sublime, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### ice-sheet-walk · dressed

Save as `ice-sheet-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows an ice sheet, a high plain of snow and ice, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the snow slope, the mountain range at the right and the smooth snow close to the camera.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.

Ground details: small wind-carved ridges (sastrugi) and drift tails in the snow, and a glint of wind-polished ice crust here and there; small, sparse and lying on the existing ground.

Light: early morning (06:45 local time), the sun fairly low, about 25° above the horizon in the east, to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the right, and shadows fall to the left, across the frame. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: sublime, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### ice-sheet-walk · biome

Save as `ice-sheet-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows an ice sheet, a high plain of snow and ice, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the snow slope, the mountain range at the right and the smooth snow close to the camera.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (crevasses, ice cliffs and seracs), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are crevasses, an ice cliff and seracs; every other landform stays exactly as it is.

Restyle: Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.

Add: Cut a few crevasses across the snow slope in the middle distance: long, narrow cracks with blue-shadowed walls and snow bridges, in a loose parallel set. Below the range at the right, let the ice break into a short field of seracs. Keep the snow close to the camera unbroken.

Light: early morning (06:45 local time), the sun fairly low, about 25° above the horizon in the east, to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the right, and shadows fall to the left, across the frame. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: sublime, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### tundra-vista

- Render: `renders/tundra-vista.png`
- Biome: Tundra (implemented), vista
- Light: 11:00, sun 42° up, behind the camera and to the right; fair
- Variants: strict, dressed
- Watch for: The long, shadowed band across the plain is the shadow of a cloud: keep it as a soft, cool shadow on the ground, not water, a ridge or a road.

#### tundra-vista · strict

Save as `tundra-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows open tundra, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat, open plain, the long band of cloud shadow across it, the distant snowy range at the center and the clouds.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the ground as low, open tundra in olive (#9A9A70), khaki (#8A8A62) and tawny (#B0A27A), laid in short, dabbed strokes that read as tussocks and lichen mats. Paint lingering snow, wherever the screenshot shows white, as clean white with blue-gray shade; the few bushes as small, dark-green rounded clumps; the boulders as gray, simple blocks with lichen-pale tops.

The long, shadowed band across the plain is the shadow of a cloud: keep it as a soft, cool shadow on the ground, not water, a ridge or a road.

Light: late morning (11:00 local time), the sun at middle height, about 42° above the horizon in the north, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm tawny gold light against cool violet-blue shadows that lean toward slate blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a cool gray-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: melancholy, built on tawny gold and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### tundra-vista · dressed

Save as `tundra-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows open tundra, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat, open plain, the long band of cloud shadow across it, the distant snowy range at the center and the clouds.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the ground as low, open tundra in olive (#9A9A70), khaki (#8A8A62) and tawny (#B0A27A), laid in short, dabbed strokes that read as tussocks and lichen mats. Paint lingering snow, wherever the screenshot shows white, as clean white with blue-gray shade; the few bushes as small, dark-green rounded clumps; the boulders as gray, simple blocks with lichen-pale tops.

Ground details: tussock tufts in tawny and straw, gray-green and pale lichen crusts on the ground and the boulders, tiny white cotton-grass heads, and low red-brown dwarf-shrub patches; small, sparse and lying on the existing ground.

The long, shadowed band across the plain is the shadow of a cloud: keep it as a soft, cool shadow on the ground, not water, a ridge or a road.

Light: late morning (11:00 local time), the sun at middle height, about 42° above the horizon in the north, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm tawny gold light against cool violet-blue shadows that lean toward slate blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a cool gray-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: melancholy, built on tawny gold and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### tundra-walk

- Render: `renders/tundra-walk.png`
- Biome: Tundra (implemented), walk
- Light: 14:30, sun 38° up, behind the camera and to the right; fair
- Variants: strict, dressed

#### tundra-walk · strict

Save as `tundra-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows open tundra, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the tussock ground, the few green bushes and the gray boulders.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the ground as low, open tundra in olive (#9A9A70), khaki (#8A8A62) and tawny (#B0A27A), laid in short, dabbed strokes that read as tussocks and lichen mats. Paint lingering snow, wherever the screenshot shows white, as clean white with blue-gray shade; the few bushes as small, dark-green rounded clumps; the boulders as gray, simple blocks with lichen-pale tops.

Light: early afternoon (14:30 local time), the sun at middle height, about 38° above the horizon in the northwest, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm tawny gold light against cool violet-blue shadows that lean toward slate blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a cool gray-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: melancholy, built on tawny gold and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### tundra-walk · dressed

Save as `tundra-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows open tundra, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the tussock ground, the few green bushes and the gray boulders.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the ground as low, open tundra in olive (#9A9A70), khaki (#8A8A62) and tawny (#B0A27A), laid in short, dabbed strokes that read as tussocks and lichen mats. Paint lingering snow, wherever the screenshot shows white, as clean white with blue-gray shade; the few bushes as small, dark-green rounded clumps; the boulders as gray, simple blocks with lichen-pale tops.

Ground details: tussock tufts in tawny and straw, gray-green and pale lichen crusts on the ground and the boulders, tiny white cotton-grass heads, and low red-brown dwarf-shrub patches; small, sparse and lying on the existing ground.

Light: early afternoon (14:30 local time), the sun at middle height, about 38° above the horizon in the northwest, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm tawny gold light against cool violet-blue shadows that lean toward slate blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a cool gray-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: melancholy, built on tawny gold and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### taiga-vista

- Render: `renders/taiga-vista.png`
- Biome: Taiga (boreal forest) (implemented), vista
- Light: 16:30, sun 31° up, behind the camera and to the right; fair
- Variants: strict, dressed, scar-frozen-forest
- Watch for: The trees in the screenshot stand in regular, planted-looking rows: keep each crown roughly where it is, but vary the crowns’ heights, widths and tones so the stand reads as natural forest. Do not move, add or remove trees.

#### taiga-vista · strict

Save as `taiga-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows boreal forest (taiga), a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the spruce forest in the foreground, the bare olive hilltops and the sea at the right.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the conifers as dark firs and spruces (#2C5236, #355E3E): narrow spires of drooping tiers, each tier a simple, dark painted clump with a warm amber rim on its sun side and cool blue-green shade beneath. Paint bare hilltops in olive and dull ochre, the ground under the trees in dark moss green and needle brown, and any water in cool slate blue that mirrors the sky.

The trees in the screenshot stand in regular, planted-looking rows: keep each crown roughly where it is, but vary the crowns’ heights, widths and tones so the stand reads as natural forest. Do not move, add or remove trees.

Light: late afternoon (16:30 local time), the sun fairly low, about 31° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm amber light against cool violet-blue shadows that lean toward deep blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: quiet and a little ominous, built on amber and deep blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### taiga-vista · dressed

Save as `taiga-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows boreal forest (taiga), a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the spruce forest in the foreground, the bare olive hilltops and the sea at the right.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the conifers as dark firs and spruces (#2C5236, #355E3E): narrow spires of drooping tiers, each tier a simple, dark painted clump with a warm amber rim on its sun side and cool blue-green shade beneath. Paint bare hilltops in olive and dull ochre, the ground under the trees in dark moss green and needle brown, and any water in cool slate blue that mirrors the sky.

Ground details: low blueberry and lingonberry shrubs, pale gray-green reindeer lichen, moss hummocks and rust patches of fallen needles on the open ground and the forest floor; small, sparse and lying on the existing ground.

The trees in the screenshot stand in regular, planted-looking rows: keep each crown roughly where it is, but vary the crowns’ heights, widths and tones so the stand reads as natural forest. Do not move, add or remove trees.

Light: late afternoon (16:30 local time), the sun fairly low, about 31° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm amber light against cool violet-blue shadows that lean toward deep blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: quiet and a little ominous, built on amber and deep blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### taiga-vista · scar-frozen-forest

Save as `taiga-vista--scar-frozen-forest.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a boreal forest scarred by unnatural ice (frozen forest), a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the spruce forest in the foreground, the bare olive hilltops and the sea at the right.

Change only the surfaces, the plants, the water and the air into the scar described below (rime, ice crusts and hoarfrost); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs.

Repaint the forest as scarred land, locked in unnatural ice out of season: every tree coated in thick white rime and glassy blue ice, its tiers heavy and brittle; the bare hilltops frozen hard under white hoarfrost and blue ice crusts, with no soft fresh snow; the sea at the right dark and still, with a rim of ice along the shore.

The trees in the screenshot stand in regular, planted-looking rows: keep each crown roughly where it is, but vary the crowns’ heights, widths and tones so the stand reads as natural forest. Do not move, add or remove trees.

Light: late afternoon (16:30 local time), the sun fairly low, about 31° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale, sickly cyan-white light against cool violet-blue shadows that lean toward deep blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a cold pale cyan-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: ominous and still, built on pale, sickly cyan-white and deep blue-violet as its complementary pair. Lower the saturation of the whole land; only the warm member keeps some strength. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### taiga-walk

- Render: `renders/taiga-walk.png`
- Biome: Taiga (boreal forest) (implemented), walk
- Light: 15:30, sun 40° up, behind the camera and to the right; fair
- Variants: strict, dressed, scar-frozen-forest
- Watch for: The dark mass filling the left third of the frame is the lower tiers of a spruce close to the camera: keep it as near branches, painted in broad, dark, simple strokes.

#### taiga-walk · strict

Save as `taiga-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows boreal forest (taiga), an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the lane through the forest and the large spruce whose lower branches fill the left third of the frame.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the conifers as dark firs and spruces (#2C5236, #355E3E): narrow spires of drooping tiers, each tier a simple, dark painted clump with a warm amber rim on its sun side and cool blue-green shade beneath. Paint bare hilltops in olive and dull ochre, the ground under the trees in dark moss green and needle brown, and any water in cool slate blue that mirrors the sky.

The dark mass filling the left third of the frame is the lower tiers of a spruce close to the camera: keep it as near branches, painted in broad, dark, simple strokes.

Light: late afternoon (15:30 local time), the sun at middle height, about 40° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm amber light against cool violet-blue shadows that lean toward deep blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: quiet and a little ominous, built on amber and deep blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### taiga-walk · dressed

Save as `taiga-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows boreal forest (taiga), an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the lane through the forest and the large spruce whose lower branches fill the left third of the frame.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the conifers as dark firs and spruces (#2C5236, #355E3E): narrow spires of drooping tiers, each tier a simple, dark painted clump with a warm amber rim on its sun side and cool blue-green shade beneath. Paint bare hilltops in olive and dull ochre, the ground under the trees in dark moss green and needle brown, and any water in cool slate blue that mirrors the sky.

Ground details: low blueberry and lingonberry shrubs, pale gray-green reindeer lichen, moss hummocks and rust patches of fallen needles on the open ground and the forest floor; small, sparse and lying on the existing ground.

The dark mass filling the left third of the frame is the lower tiers of a spruce close to the camera: keep it as near branches, painted in broad, dark, simple strokes.

Light: late afternoon (15:30 local time), the sun at middle height, about 40° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm amber light against cool violet-blue shadows that lean toward deep blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: quiet and a little ominous, built on amber and deep blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### taiga-walk · scar-frozen-forest

Save as `taiga-walk--scar-frozen-forest.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a boreal forest scarred by unnatural ice (frozen forest), an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the lane through the forest and the large spruce whose lower branches fill the left third of the frame.

Change only the surfaces, the plants, the water and the air into the scar described below (rime, ice crusts and hoarfrost); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs.

Repaint the forest as scarred land, locked in unnatural ice out of season: every tree coated in thick white rime and glassy blue ice, its tiers heavy and brittle, the near spruce glittering with frost; the lane and the forest floor frozen hard under hoarfrost and blue ice crusts, with no soft fresh snow.

The dark mass filling the left third of the frame is the lower tiers of a spruce close to the camera: keep it as near branches, painted in broad, dark, simple strokes.

Light: late afternoon (15:30 local time), the sun at middle height, about 40° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale, sickly cyan-white light against cool violet-blue shadows that lean toward deep blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a cold pale cyan-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: ominous and still, built on pale, sickly cyan-white and deep blue-violet as its complementary pair. Lower the saturation of the whole land; only the warm member keeps some strength. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### temperate-grassland-vista

- Render: `renders/temperate-grassland-vista.png`
- Biome: Temperate grassland (implemented), vista
- Light: 06:45, sun 23° up, behind the camera and to the right; fair
- Variants: strict, dressed
- Watch for: The very dark, blue-black blotches on the hills are the lee of the hills themselves at the low sun - terrain shadow, not cloud shadow - drawn deeper than the concept wants: paint them as soft, cool green shadows only somewhat darker than the lit grass, with the same outlines, not as water, holes or woods. The brown patches are bare earth: keep them as earth, not roads or paths.

#### temperate-grassland-vista · strict

Save as `temperate-grassland-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate grassland, rolling green downs, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the rolling green hills, the conifer wood at the middle left, the brown patches of bare earth and the lake on the horizon at the left.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the grass as rolling downs in fresh green (#8DB255, #7FA34A), warming to gold-green (#A3C266) on the sunlit crests, in long strokes that follow the contours of the hills. Paint woods and copses as rounded, dark-green painted clumps, bare earth in warm brown (#8A7458), and stones and tufts as small, simple dabs.

The very dark, blue-black blotches on the hills are the lee of the hills themselves at the low sun - terrain shadow, not cloud shadow - drawn deeper than the concept wants: paint them as soft, cool green shadows only somewhat darker than the lit grass, with the same outlines, not as water, holes or woods. The brown patches are bare earth: keep them as earth, not roads or paths.

Light: early morning (06:45 local time), the sun fairly low, about 23° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward soft cornflower blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on gold and soft cornflower blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### temperate-grassland-vista · dressed

Save as `temperate-grassland-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate grassland, rolling green downs, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the rolling green hills, the conifer wood at the middle left, the brown patches of bare earth and the lake on the horizon at the left.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the grass as rolling downs in fresh green (#8DB255, #7FA34A), warming to gold-green (#A3C266) on the sunlit crests, in long strokes that follow the contours of the hills. Paint woods and copses as rounded, dark-green painted clumps, bare earth in warm brown (#8A7458), and stones and tufts as small, simple dabs.

Ground details: wildflowers in small scattered dabs (buttercup yellow, white clover, a few red poppies), seed-head tufts, and a few small gray stones half sunk in the grass; small, sparse and lying on the existing ground.

The very dark, blue-black blotches on the hills are the lee of the hills themselves at the low sun - terrain shadow, not cloud shadow - drawn deeper than the concept wants: paint them as soft, cool green shadows only somewhat darker than the lit grass, with the same outlines, not as water, holes or woods. The brown patches are bare earth: keep them as earth, not roads or paths.

Light: early morning (06:45 local time), the sun fairly low, about 23° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward soft cornflower blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on gold and soft cornflower blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### temperate-grassland-walk

- Render: `renders/temperate-grassland-walk.png`
- Biome: Temperate grassland (implemented), walk
- Light: 09:00, sun 48° up, behind the camera and to the right; fair
- Variants: strict, dressed

#### temperate-grassland-walk · strict

Save as `temperate-grassland-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate grassland, rolling green downs, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the open grass with its tufts and hummocks, the wood line and the broken cloud.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the grass as rolling downs in fresh green (#8DB255, #7FA34A), warming to gold-green (#A3C266) on the sunlit crests, in long strokes that follow the contours of the hills. Paint woods and copses as rounded, dark-green painted clumps, bare earth in warm brown (#8A7458), and stones and tufts as small, simple dabs.

Light: morning (09:00 local time), the sun at middle height, about 48° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward soft cornflower blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on gold and soft cornflower blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### temperate-grassland-walk · dressed

Save as `temperate-grassland-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate grassland, rolling green downs, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the open grass with its tufts and hummocks, the wood line and the broken cloud.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the grass as rolling downs in fresh green (#8DB255, #7FA34A), warming to gold-green (#A3C266) on the sunlit crests, in long strokes that follow the contours of the hills. Paint woods and copses as rounded, dark-green painted clumps, bare earth in warm brown (#8A7458), and stones and tufts as small, simple dabs.

Ground details: wildflowers in small scattered dabs (buttercup yellow, white clover, a few red poppies), seed-head tufts, and a few small gray stones half sunk in the grass; small, sparse and lying on the existing ground.

Light: morning (09:00 local time), the sun at middle height, about 48° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward soft cornflower blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on gold and soft cornflower blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### temperate-forest-vista

- Render: `renders/temperate-forest-vista.png`
- Biome: Temperate deciduous forest (implemented), vista
- Light: 07:30, sun 30° up, behind the camera and to the left; fair
- Variants: strict, dressed

#### temperate-forest-vista · strict

Save as `temperate-forest-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate broadleaf forest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the unbroken broadleaf canopy and the pale, flat distance on the horizon.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the canopy as a mosaic of rounded broadleaf crowns in many greens (#3F7A35, #4E8C3F, #5E9C48), each crown a soft painted clump, warm yellow-green where the sun strikes it and cool blue-green in shade, with lighter yellow-green birch crowns among them. Paint trunks gray-brown with vertical bark strokes, birch trunks chalk white with dark marks, and the ground in leaf-litter browns and moss green.

Light: morning (07:30 local time), the sun fairly low, about 30° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a soft blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on honey gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### temperate-forest-vista · dressed

Save as `temperate-forest-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate broadleaf forest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the unbroken broadleaf canopy and the pale, flat distance on the horizon.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the canopy as a mosaic of rounded broadleaf crowns in many greens (#3F7A35, #4E8C3F, #5E9C48), each crown a soft painted clump, warm yellow-green where the sun strikes it and cool blue-green in shade, with lighter yellow-green birch crowns among them. Paint trunks gray-brown with vertical bark strokes, birch trunks chalk white with dark marks, and the ground in leaf-litter browns and moss green.

Ground details: ferns, small white and yellow flowers at the edges of the lane, mushrooms at the feet of the trunks, moss on the roots and warm brown leaf litter; small, sparse and lying on the existing ground.

Light: morning (07:30 local time), the sun fairly low, about 30° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a soft blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on honey gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### temperate-forest-walk

- Render: `renders/temperate-forest-walk.png`
- Biome: Temperate deciduous forest (implemented), walk
- Light: 09:45, sun 59° up, behind the camera, a little to the left; fair
- Variants: strict, dressed
- Watch for: The screenshot is dim under the canopy: keep it a forest interior with patches of sunlight, but lift its darkest shadows into readable, cool greens rather than black.

#### temperate-forest-walk · strict

Save as `temperate-forest-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate broadleaf forest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the broadleaf and birch trunks and the lane between them.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the canopy as a mosaic of rounded broadleaf crowns in many greens (#3F7A35, #4E8C3F, #5E9C48), each crown a soft painted clump, warm yellow-green where the sun strikes it and cool blue-green in shade, with lighter yellow-green birch crowns among them. Paint trunks gray-brown with vertical bark strokes, birch trunks chalk white with dark marks, and the ground in leaf-litter browns and moss green.

The screenshot is dim under the canopy: keep it a forest interior with patches of sunlight, but lift its darkest shadows into readable, cool greens rather than black.

Light: late morning (09:45 local time), the sun high, about 59° above the horizon in the east, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Clear, warm-white light with short shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a soft blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on honey gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### temperate-forest-walk · dressed

Save as `temperate-forest-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate broadleaf forest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the broadleaf and birch trunks and the lane between them.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the canopy as a mosaic of rounded broadleaf crowns in many greens (#3F7A35, #4E8C3F, #5E9C48), each crown a soft painted clump, warm yellow-green where the sun strikes it and cool blue-green in shade, with lighter yellow-green birch crowns among them. Paint trunks gray-brown with vertical bark strokes, birch trunks chalk white with dark marks, and the ground in leaf-litter browns and moss green.

Ground details: ferns, small white and yellow flowers at the edges of the lane, mushrooms at the feet of the trunks, moss on the roots and warm brown leaf litter; small, sparse and lying on the existing ground.

The screenshot is dim under the canopy: keep it a forest interior with patches of sunlight, but lift its darkest shadows into readable, cool greens rather than black.

Light: late morning (09:45 local time), the sun high, about 59° above the horizon in the east, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Clear, warm-white light with short shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a soft blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy, built on honey gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### temperate-rainforest-vista

- Render: `renders/temperate-rainforest-vista.png`
- Biome: Temperate rainforest (partial), vista
- Light: 11:00, sun 71° up, behind the camera and to the left; overcast
- Variants: strict, biome

#### temperate-rainforest-vista · strict

Save as `temperate-rainforest-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate rainforest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the forested ridges and the meadow clearing at the right.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the forest in deep, wet greens (#22593A, #2E6B44): conifer crowns as tall, dark, ragged spires, trunks dark red-brown and damp, the ground in moss green. Everything looks wet: a soft, cool sheen on damp surfaces and thin mist pooling in the hollows.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (southeast, high, about 71° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green gray, on the sides away from the brightest sky, and a faint muted moss gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a damp blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: serene, ancient and hushed, built on muted moss gold and blue-green gray as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### temperate-rainforest-vista · biome

Save as `temperate-rainforest-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate rainforest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the forested ridges and the meadow clearing at the right.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (giant conifers, moss, hanging lichen and fern carpets), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the forest in deep, wet greens (#22593A, #2E6B44): conifer crowns as tall, dark, ragged spires, trunks dark red-brown and damp, the ground in moss green. Everything looks wet: a soft, cool sheen on damp surfaces and thin mist pooling in the hollows.

Add: Paint the existing conifers as giant old-growth conifers: taller, more ragged, layered crowns, the oldest rising well above the rest. Keep them where the screenshot has forest, and keep the clearing open. Let wisps of mist lie among the crowns.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (southeast, high, about 71° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green gray, on the sides away from the brightest sky, and a faint muted moss gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a damp blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: serene, ancient and hushed, built on muted moss gold and blue-green gray as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### temperate-rainforest-walk

- Render: `renders/temperate-rainforest-walk.png`
- Biome: Temperate rainforest (partial), walk
- Light: 11:00, sun 71° up, behind the camera and to the left; overcast
- Variants: strict, biome

#### temperate-rainforest-walk · strict

Save as `temperate-rainforest-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate rainforest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the dark trunks and the level lane between them.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the forest in deep, wet greens (#22593A, #2E6B44): conifer crowns as tall, dark, ragged spires, trunks dark red-brown and damp, the ground in moss green. Everything looks wet: a soft, cool sheen on damp surfaces and thin mist pooling in the hollows.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (southeast, high, about 71° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green gray, on the sides away from the brightest sky, and a faint muted moss gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a damp blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: serene, ancient and hushed, built on muted moss gold and blue-green gray as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### temperate-rainforest-walk · biome

Save as `temperate-rainforest-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows temperate rainforest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the dark trunks and the level lane between them.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (giant conifers, moss, hanging lichen and fern carpets), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the forest in deep, wet greens (#22593A, #2E6B44): conifer crowns as tall, dark, ragged spires, trunks dark red-brown and damp, the ground in moss green. Everything looks wet: a soft, cool sheen on damp surfaces and thin mist pooling in the hollows.

Add: Paint the trunks as massive, straight conifer trunks, several meters across, with deep furrowed bark, the nearest wrapped in thick green moss. Hang pale gray-green lichen in strands from the lower branches, and carpet the ground beside the lane with ferns and moss. Keep the lane open.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (southeast, high, about 71° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green gray, on the sides away from the brightest sky, and a faint muted moss gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a damp blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: serene, ancient and hushed, built on muted moss gold and blue-green gray as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### cold-desert-vista

- Render: `renders/cold-desert-vista.png`
- Biome: Cold desert and steppe (implemented), vista
- Light: 16:30, sun 30° up, behind the camera and to the right; clear
- Variants: strict, dressed
- Watch for: The large, darker patches are gravel pans and the faint square grid inside them is a rendering artifact: paint them as uneven darker gravel with the same outlines and no grid, not as water, mud or burnt ground.

#### cold-desert-vista · strict

Save as `cold-desert-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows cold desert steppe, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the pale plain, the darker gravel patches in the foreground and at the far right, the scattered stones and the water along the left horizon.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the plain as dry, dun-colored steppe (#B7A77C, #A39468) in short, dry strokes; gravel as darker brown-gray ground with simple pebbles; sparse sage scrub as small, gray-green rounded clumps; any distant water as a pale blue sheet.

The large, darker patches are gravel pans and the faint square grid inside them is a rendering artifact: paint them as uneven darker gravel with the same outlines and no grid, not as water, mud or burnt ground.

Light: late afternoon (16:30 local time), the sun fairly low, about 30° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm ochre-gold light against cool violet-blue shadows that lean toward pale steel blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: austere and melancholy, built on ochre-gold and pale steel blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### cold-desert-vista · dressed

Save as `cold-desert-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows cold desert steppe, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the pale plain, the darker gravel patches in the foreground and at the far right, the scattered stones and the water along the left horizon.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the plain as dry, dun-colored steppe (#B7A77C, #A39468) in short, dry strokes; gravel as darker brown-gray ground with simple pebbles; sparse sage scrub as small, gray-green rounded clumps; any distant water as a pale blue sheet.

Ground details: sagebrush tufts, dry yellow grass tufts, scattered small stones, and pale crust lichen on the stones; small, sparse and lying on the existing ground.

The large, darker patches are gravel pans and the faint square grid inside them is a rendering artifact: paint them as uneven darker gravel with the same outlines and no grid, not as water, mud or burnt ground.

Light: late afternoon (16:30 local time), the sun fairly low, about 30° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm ochre-gold light against cool violet-blue shadows that lean toward pale steel blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: austere and melancholy, built on ochre-gold and pale steel blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### cold-desert-walk

- Render: `renders/cold-desert-walk.png`
- Biome: Cold desert and steppe (implemented), walk
- Light: 07:15, sun 27° up, to the left; clear
- Variants: strict, dressed
- Watch for: The road in the screenshot is red-brown: paint it as dry ochre dust (#C4A26A) with pale ruts and the grassy median, keeping its exact course and width.

#### cold-desert-walk · strict

Save as `cold-desert-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows cold desert steppe, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the dirt road with its ruts and grassy median, and the plain on both sides.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the plain as dry, dun-colored steppe (#B7A77C, #A39468) in short, dry strokes; gravel as darker brown-gray ground with simple pebbles; sparse sage scrub as small, gray-green rounded clumps; any distant water as a pale blue sheet.

The road in the screenshot is red-brown: paint it as dry ochre dust (#C4A26A) with pale ruts and the grassy median, keeping its exact course and width.

Light: morning (07:15 local time), the sun fairly low, about 27° above the horizon in the east, to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the left, and shadows fall to the right, across the frame. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm ochre-gold light against cool violet-blue shadows that lean toward pale steel blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: austere and melancholy, built on ochre-gold and pale steel blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### cold-desert-walk · dressed

Save as `cold-desert-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows cold desert steppe, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the dirt road with its ruts and grassy median, and the plain on both sides.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the plain as dry, dun-colored steppe (#B7A77C, #A39468) in short, dry strokes; gravel as darker brown-gray ground with simple pebbles; sparse sage scrub as small, gray-green rounded clumps; any distant water as a pale blue sheet.

Ground details: sagebrush tufts, dry yellow grass tufts, scattered small stones, and pale crust lichen on the stones; small, sparse and lying on the existing ground.

The road in the screenshot is red-brown: paint it as dry ochre dust (#C4A26A) with pale ruts and the grassy median, keeping its exact course and width.

Light: morning (07:15 local time), the sun fairly low, about 27° above the horizon in the east, to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the left, and shadows fall to the right, across the frame. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm ochre-gold light against cool violet-blue shadows that lean toward pale steel blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: austere and melancholy, built on ochre-gold and pale steel blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### hot-desert-vista

- Render: `renders/hot-desert-vista.png`
- Biome: Hot desert (sand sea) (partial), vista
- Light: 16:30, sun 28° up, behind the camera and to the right; clear
- Variants: strict, biome, scar-glassed-sand
- Watch for: The few small, dark gray ovals on the sand are rendering artifacts: paint them as faint, soft shadows on the sand, not as holes, pools or rocks.

#### hot-desert-vista · strict

Save as `hot-desert-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows hot sand desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the rolling sand slopes, the scattered stones and scrub, the pale gray-blue lake on the horizon at the right and the reddish land beyond it.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the sand in orange and gold (#E3A35A, #D98C45, #EDB873), smooth and wind-polished, with fine ripple strokes that follow the slopes and violet-blue shade on the sides away from the sun. Paint the scrub as small, dusty olive tufts, the stones as warm brown and rust pebbles, and any distant water as a pale, hazy blue.

The few small, dark gray ovals on the sand are rendering artifacts: paint them as faint, soft shadows on the sand, not as holes, pools or rocks.

Light: late afternoon (16:30 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm orange-ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a dusty pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and harsh, built on orange-ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### hot-desert-vista · biome

Save as `hot-desert-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows hot sand desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the rolling sand slopes, the scattered stones and scrub, the pale gray-blue lake on the horizon at the right and the reddish land beyond it.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (dunes and one palm oasis), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are crescent dunes (and the small pool of the oasis); every other landform stays exactly as it is.

Restyle: Paint the sand in orange and gold (#E3A35A, #D98C45, #EDB873), smooth and wind-polished, with fine ripple strokes that follow the slopes and violet-blue shade on the sides away from the sun. Paint the scrub as small, dusty olive tufts, the stones as warm brown and rust pebbles, and any distant water as a pale, hazy blue.

Add: Raise the sand slopes into crescent dunes with sharp, curving crests, rippled windward sides and long, violet-blue shadows on their lee sides; the dunes stay on the ground the screenshot shows as sand. On the sand in the middle distance at the right, near the lake, place one small palm oasis: a cluster of date palms round a small spring pool.

The few small, dark gray ovals on the sand are rendering artifacts: paint them as faint, soft shadows on the sand, not as holes, pools or rocks.

Light: late afternoon (16:30 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm orange-ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a dusty pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and harsh, built on orange-ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### hot-desert-vista · scar-glassed-sand

Save as `hot-desert-vista--scar-glassed-sand.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a desert scarred by elemental fire (glassed sand), a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the rolling sand slopes, the scattered stones and scrub, the pale gray-blue lake on the horizon at the right and the reddish land beyond it.

Change only the surfaces, the plants, the water and the air into the scar described below (the glassed crust, ash and burnt scrub); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs.

Repaint the desert as scarred land, glassed by fire: the sand fused into wide fields of glassy, cracked crust, dark amber to smoky green, glinting where it catches the sun, with drifts of loose sand and streaks of gray ash over it; the scrub burnt to black stubs; the stones blackened and glazed. The lake keeps its outline but turns dull and leaden.

The few small, dark gray ovals on the sand are rendering artifacts: paint them as faint, soft shadows on the sand, not as holes, pools or rocks.

Light: late afternoon (16:30 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm ember orange light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a dusty ash-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: ominous, built on ember orange and blue-violet as its complementary pair. Lower the saturation of the whole land; only the warm member keeps some strength. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### hot-desert-walk

- Render: `renders/hot-desert-walk.png`
- Biome: Hot desert (sand sea) (partial), walk
- Light: 09:00, sun 48° up, behind the camera and to the left; clear
- Variants: strict, biome, scar-glassed-sand

#### hot-desert-walk · strict

Save as `hot-desert-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows hot sand desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the level sand plain, the scrub clumps, the stones and the dark-green strip on the horizon.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the sand in orange and gold (#E3A35A, #D98C45, #EDB873), smooth and wind-polished, with fine ripple strokes that follow the slopes and violet-blue shade on the sides away from the sun. Paint the scrub as small, dusty olive tufts, the stones as warm brown and rust pebbles, and any distant water as a pale, hazy blue.

Light: morning (09:00 local time), the sun at middle height, about 48° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm orange-ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a dusty pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and harsh, built on orange-ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### hot-desert-walk · biome

Save as `hot-desert-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows hot sand desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the level sand plain, the scrub clumps, the stones and the dark-green strip on the horizon.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (dunes and one palm oasis), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are crescent dunes (and the small pool of the oasis); every other landform stays exactly as it is.

Restyle: Paint the sand in orange and gold (#E3A35A, #D98C45, #EDB873), smooth and wind-polished, with fine ripple strokes that follow the slopes and violet-blue shade on the sides away from the sun. Paint the scrub as small, dusty olive tufts, the stones as warm brown and rust pebbles, and any distant water as a pale, hazy blue.

Add: Shape the far sand into crescent dunes with sharp crests rising toward the horizon; keep the near plain, its scrub and its stones level. Paint the dark-green strip on the horizon as a distant palm oasis, a line of date palms.

Light: morning (09:00 local time), the sun at middle height, about 48° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm orange-ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a dusty pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and harsh, built on orange-ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### hot-desert-walk · scar-glassed-sand

Save as `hot-desert-walk--scar-glassed-sand.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a desert scarred by elemental fire (glassed sand), an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the level sand plain, the scrub clumps, the stones and the dark-green strip on the horizon.

Change only the surfaces, the plants, the water and the air into the scar described below (the glassed crust, ash and burnt scrub); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs.

Repaint the desert as scarred land, glassed by fire: the sand fused into a glassy, cracked crust, dark amber to smoky green, glinting where it catches the sun, with drifts of loose sand and streaks of gray ash over it; the scrub clumps burnt to black stubs; the stones blackened and glazed.

Light: morning (09:00 local time), the sun at middle height, about 48° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm ember orange light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a dusty ash-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: ominous, built on ember orange and blue-violet as its complementary pair. Lower the saturation of the whole land; only the warm member keeps some strength. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### shrubland-vista

- Render: `renders/shrubland-vista.png`
- Biome: Mediterranean scrub (shrubland) (partial), vista
- Light: 18:00, sun 15° up, to the right; clear
- Variants: strict, biome

#### shrubland-vista · strict

Save as `shrubland-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows warm Mediterranean-type scrubland, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the scrub-covered slopes, the grove of round trees at the right, the three small red-roofed houses in the middle distance and the road at the left.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the slopes in sage green and olive (#8A9A5B, #9FA86A, #7C8B50): scrub as rounded, dabbed clumps over pale cream and ochre rock and dry earth; trees as dark olive-green rounded clumps; any houses whitewashed with terracotta roofs; any road in red earth (#A4583A).

Light: early evening (18:00 local time), the sun low, about 15° above the horizon in the west, to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the right, and shadows fall to the left, across the frame. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward deep sea blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm, soft blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy and relaxed, built on honey gold and deep sea blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### shrubland-vista · biome

Save as `shrubland-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows warm Mediterranean-type scrubland, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the scrub-covered slopes, the grove of round trees at the right, the three small red-roofed houses in the middle distance and the road at the left.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (cypress spires, olive trees and umbrella pines), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the slopes in sage green and olive (#8A9A5B, #9FA86A, #7C8B50): scrub as rounded, dabbed clumps over pale cream and ochre rock and dry earth; trees as dark olive-green rounded clumps; any houses whitewashed with terracotta roofs; any road in red earth (#A4583A).

Add: Paint the grove at the right as gnarled olive trees and umbrella pines with wide, flat crowns, with two or three tall, dark cypress spires rising among them. Add a few cypress spires, singly or in a short row, beside the small houses.

Light: early evening (18:00 local time), the sun low, about 15° above the horizon in the west, to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned to the right, and shadows fall to the left, across the frame. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward deep sea blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm, soft blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy and relaxed, built on honey gold and deep sea blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### shrubland-walk

- Render: `renders/shrubland-walk.png`
- Biome: Mediterranean scrub (shrubland) (partial), walk
- Light: 16:45, sun 28° up, behind the camera and to the right; clear
- Variants: strict, biome

#### shrubland-walk · strict

Save as `shrubland-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows warm Mediterranean-type scrubland, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the red dirt road, the dry ground, the shrub clumps and the wood line.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the slopes in sage green and olive (#8A9A5B, #9FA86A, #7C8B50): scrub as rounded, dabbed clumps over pale cream and ochre rock and dry earth; trees as dark olive-green rounded clumps; any houses whitewashed with terracotta roofs; any road in red earth (#A4583A).

Light: late afternoon (16:45 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward deep sea blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm, soft blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy and relaxed, built on honey gold and deep sea blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### shrubland-walk · biome

Save as `shrubland-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows warm Mediterranean-type scrubland, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the red dirt road, the dry ground, the shrub clumps and the wood line.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (cypress spires, olive trees and umbrella pines), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the slopes in sage green and olive (#8A9A5B, #9FA86A, #7C8B50): scrub as rounded, dabbed clumps over pale cream and ochre rock and dry earth; trees as dark olive-green rounded clumps; any houses whitewashed with terracotta roofs; any road in red earth (#A4583A).

Add: Paint the wood line as olive trees and umbrella pines with wide, flat crowns. Add two or three tall, dark cypress spires near the road, standing on the dry ground beside it, not on it.

Light: late afternoon (16:45 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm honey gold light against cool violet-blue shadows that lean toward deep sea blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm, soft blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: cozy and relaxed, built on honey gold and deep sea blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### savanna-vista

- Render: `renders/savanna-vista.png`
- Biome: Savanna (implemented), vista
- Light: 07:30, sun 24° up, behind the camera and to the left; fair
- Variants: strict, dressed, biome

#### savanna-vista · strict

Save as `savanna-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows savanna, golden grass plains, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the grassland, the long band of gallery woodland across the middle ground and the clouds.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and warm, built on gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### savanna-vista · dressed

Save as `savanna-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows savanna, golden grass plains, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the grassland, the long band of gallery woodland across the middle ground and the clouds.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.

Ground details: dry seed-head tufts, a few darker green tussocks, small red-brown stones, and a few tiny yellow and white flowers; small, sparse and lying on the existing ground.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and warm, built on gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### savanna-vista · biome

Save as `savanna-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows savanna, golden grass plains, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the grassland, the long band of gallery woodland across the middle ground and the clouds.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (flat-topped trees), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.

Add: Scatter flat-topped, acacia-like trees over the open grass between the camera and the gallery woodland: single trees and small groups, far apart, each a wide, flat, umbrella-shaped crown on a thin, forking trunk, casting a short shadow.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and warm, built on gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### savanna-walk

- Render: `renders/savanna-walk.png`
- Biome: Savanna (implemented), walk
- Light: 16:15, sun 28° up, behind the camera and to the right; fair
- Variants: strict, dressed, biome

#### savanna-walk · strict

Save as `savanna-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows savanna, golden grass plains, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the grass tufts, the wood at the right and the red range in the distance.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.

Light: late afternoon (16:15 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and warm, built on gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### savanna-walk · dressed

Save as `savanna-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows savanna, golden grass plains, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the grass tufts, the wood at the right and the red range in the distance.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.

Ground details: dry seed-head tufts, a few darker green tussocks, small red-brown stones, and a few tiny yellow and white flowers; small, sparse and lying on the existing ground.

Light: late afternoon (16:15 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and warm, built on gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### savanna-walk · biome

Save as `savanna-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows savanna, golden grass plains, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the grass tufts, the wood at the right and the red range in the distance.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (flat-topped trees), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.

Add: Place a few flat-topped, acacia-like trees on the grass in the middle distance, single and far apart, each a wide, flat, umbrella-shaped crown on a thin, forking trunk. Keep the near grass open.

Light: late afternoon (16:15 local time), the sun fairly low, about 28° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward blue-violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm dusty blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and warm, built on gold and blue-violet as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### tropical-seasonal-forest-vista

- Render: `renders/tropical-seasonal-forest-vista.png`
- Biome: Tropical seasonal (monsoon) forest (partial), vista
- Light: 17:00, sun 14° up, behind the camera and to the left; fair
- Variants: strict, biome

#### tropical-seasonal-forest-vista · strict

Save as `tropical-seasonal-forest-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical seasonal forest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the close, rounded canopy rising to the right.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the forest in lush, warm greens (#4E8F3A, #6FA04A), with touches of dry-season gold in a few crowns; crowns as broad, rounded painted clumps; trunks pale gray-brown with vertical bark strokes; the floor in ochre leaf litter and green.

Light: early evening (17:00 local time), the sun low, about 14° above the horizon in the west, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold-green light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: lively and humid, built on warm gold-green and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### tropical-seasonal-forest-vista · biome

Save as `tropical-seasonal-forest-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical seasonal forest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the close, rounded canopy rising to the right.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (tropical tree forms, bamboo and palms), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the forest in lush, warm greens (#4E8F3A, #6FA04A), with touches of dry-season gold in a few crowns; crowns as broad, rounded painted clumps; trunks pale gray-brown with vertical bark strokes; the floor in ochre leaf litter and green.

Add: Paint the existing crowns as tropical trees: broad, flat-layered crowns on tall, pale trunks, with feathery, yellow-green bamboo clumps and a few palms at the edges of the canopy. Keep the canopy where it is and its outline against the sky.

Light: early evening (17:00 local time), the sun low, about 14° above the horizon in the west, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold-green light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: lively and humid, built on warm gold-green and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### tropical-seasonal-forest-walk

- Render: `renders/tropical-seasonal-forest-walk.png`
- Biome: Tropical seasonal (monsoon) forest (partial), walk
- Light: 10:30, sun 60° up, behind the camera and to the left; fair
- Variants: strict, biome

#### tropical-seasonal-forest-walk · strict

Save as `tropical-seasonal-forest-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical seasonal forest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the massive trunks and the lane between them.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the forest in lush, warm greens (#4E8F3A, #6FA04A), with touches of dry-season gold in a few crowns; crowns as broad, rounded painted clumps; trunks pale gray-brown with vertical bark strokes; the floor in ochre leaf litter and green.

Light: late morning (10:30 local time), the sun high, about 60° above the horizon in the southeast, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Clear, warm-white light with short shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold-green light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: lively and humid, built on warm gold-green and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### tropical-seasonal-forest-walk · biome

Save as `tropical-seasonal-forest-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical seasonal forest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the massive trunks and the lane between them.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (tropical tree forms, bamboo and palms), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the forest in lush, warm greens (#4E8F3A, #6FA04A), with touches of dry-season gold in a few crowns; crowns as broad, rounded painted clumps; trunks pale gray-brown with vertical bark strokes; the floor in ochre leaf litter and green.

Add: Paint the trunks as tall, pale tropical trunks with broad, flat-layered crowns overhead. Add clumps of bamboo between them, arching in yellow-green plumes, and a few young palms and broad-leaved shrubs at the edges of the lane. Keep the lane open.

Light: late morning (10:30 local time), the sun high, about 60° above the horizon in the southeast, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Clear, warm-white light with short shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold-green light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: lively and humid, built on warm gold-green and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### tropical-rainforest-vista

- Render: `renders/tropical-rainforest-vista.png`
- Biome: Tropical rainforest (partial), vista
- Light: 17:15, sun 14° up, behind the camera; fair
- Variants: strict, biome
- Watch for: The small gaps in the canopy that show walls of bare red-brown trunks are holes the renderer leaves: paint them as soft, shadowed gaps between crowns.

#### tropical-rainforest-vista · strict

Save as `tropical-rainforest-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical rainforest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the canopy, the forest edge with its bare trunks and the clearing below it in the foreground, and the sea haze at the left.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the jungle in deep, saturated greens (#1F7A3A, #2A8C45, #3FA052): crowns as rounded, overlapping painted clumps that lean into one another, trunks red-brown and damp, the floor dark green and shadowed. Humid air softens everything beyond the middle distance.

The small gaps in the canopy that show walls of bare red-brown trunks are holes the renderer leaves: paint them as soft, shadowed gaps between crowns.

Light: early evening (17:15 local time), the sun low, about 14° above the horizon in the west, behind the camera, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a steamy blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and mysterious, built on gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### tropical-rainforest-vista · biome

Save as `tropical-rainforest-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical rainforest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the canopy, the forest edge with its bare trunks and the clearing below it in the foreground, and the sea haze at the left.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (emergent trees, buttress roots, palms, lianas and jungle understory), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the jungle in deep, saturated greens (#1F7A3A, #2A8C45, #3FA052): crowns as rounded, overlapping painted clumps that lean into one another, trunks red-brown and damp, the floor dark green and shadowed. Humid air softens everything beyond the middle distance.

Add: Let a few emergent giants rise above the canopy, each a tall, bare trunk carrying a broad, flat crown high over the rest. Hang lianas from the crowns at the forest edge in the foreground, wrap the bare trunks there in vines, and mix palm crowns into the canopy near the camera.

The small gaps in the canopy that show walls of bare red-brown trunks are holes the renderer leaves: paint them as soft, shadowed gaps between crowns.

Light: early evening (17:15 local time), the sun low, about 14° above the horizon in the west, behind the camera, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a steamy blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and mysterious, built on gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### tropical-rainforest-walk

- Render: `renders/tropical-rainforest-walk.png`
- Biome: Tropical rainforest (partial), walk
- Light: 10:00, sun 58° up, behind the camera and to the right; fair
- Variants: strict, biome
- Watch for: The open glade in the middle is a gap the renderer leaves in the trees: keep it as open, shaded ground.

#### tropical-rainforest-walk · strict

Save as `tropical-rainforest-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical rainforest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the woods at the camera, the open glade and the forest edge beyond it.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the jungle in deep, saturated greens (#1F7A3A, #2A8C45, #3FA052): crowns as rounded, overlapping painted clumps that lean into one another, trunks red-brown and damp, the floor dark green and shadowed. Humid air softens everything beyond the middle distance.

The open glade in the middle is a gap the renderer leaves in the trees: keep it as open, shaded ground.

Light: late morning (10:00 local time), the sun high, about 58° above the horizon in the southeast, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Clear, warm-white light with short shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a steamy blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and mysterious, built on gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### tropical-rainforest-walk · biome

Save as `tropical-rainforest-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical rainforest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the woods at the camera, the open glade and the forest edge beyond it.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (emergent trees, buttress roots, palms, lianas and jungle understory), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the jungle in deep, saturated greens (#1F7A3A, #2A8C45, #3FA052): crowns as rounded, overlapping painted clumps that lean into one another, trunks red-brown and damp, the floor dark green and shadowed. Humid air softens everything beyond the middle distance.

Add: Give the near trunks wide buttress roots and wrap them in lianas. Fill the glade and the forest floor with jungle understory up to head height (broad leaves, ferns, young palms), keeping a gap open through the middle so the forest edge beyond stays in view.

Light: late morning (10:00 local time), the sun high, about 58° above the horizon in the southeast, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Clear, warm-white light with short shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a steamy blue-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and mysterious, built on gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### alpine-meadow-vista

- Render: `renders/alpine-meadow-vista.png`
- Biome: Alpine meadow (implemented), vista
- Light: 17:30, sun 14° up, behind the camera, a little to the left; fair
- Variants: strict, dressed
- Watch for: The blue-gray strip in the gully is a mountain stream: keep its course and paint it as water.

#### alpine-meadow-vista · strict

Save as `alpine-meadow-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows alpine meadows below snowy peaks, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the meadows, the snowfields, the peaks and the gully with its stream.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the high pastures bright green (#7DAA5A, #96BC6E), fresher than the dull olive of the screenshot, in short strokes along the contours; crags and rock in gray (#6E665E) with sharp, simple planes; snowfields clean white with blue-gray shade; any streams as narrow ribbons of blue-white water.

The blue-gray strip in the gully is a mountain stream: keep its course and paint it as water.

Light: early evening (17:30 local time), the sun low, about 14° above the horizon in the west, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward clear cobalt blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a clear pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and refreshing, built on gold and clear cobalt blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### alpine-meadow-vista · dressed

Save as `alpine-meadow-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows alpine meadows below snowy peaks, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the meadows, the snowfields, the peaks and the gully with its stream.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the high pastures bright green (#7DAA5A, #96BC6E), fresher than the dull olive of the screenshot, in short strokes along the contours; crags and rock in gray (#6E665E) with sharp, simple planes; snowfields clean white with blue-gray shade; any streams as narrow ribbons of blue-white water.

Ground details: alpine flowers in small dabs (deep blue, yellow, white and pink), grass tufts, a few small scattered stones, and pale lichen on the rocks; small, sparse and lying on the existing ground.

The blue-gray strip in the gully is a mountain stream: keep its course and paint it as water.

Light: early evening (17:30 local time), the sun low, about 14° above the horizon in the west, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward clear cobalt blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a clear pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and refreshing, built on gold and clear cobalt blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### alpine-meadow-walk

- Render: `renders/alpine-meadow-walk.png`
- Biome: Alpine meadow (implemented), walk
- Light: 16:30, sun 27° up, behind the camera, a little to the left; fair
- Variants: strict, dressed

#### alpine-meadow-walk · strict

Save as `alpine-meadow-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows alpine meadows below snowy peaks, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the snow slope at the right, the dark rock on the snow and the meadow valley.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the high pastures bright green (#7DAA5A, #96BC6E), fresher than the dull olive of the screenshot, in short strokes along the contours; crags and rock in gray (#6E665E) with sharp, simple planes; snowfields clean white with blue-gray shade; any streams as narrow ribbons of blue-white water.

Light: late afternoon (16:30 local time), the sun fairly low, about 27° above the horizon in the west, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward clear cobalt blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a clear pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and refreshing, built on gold and clear cobalt blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### alpine-meadow-walk · dressed

Save as `alpine-meadow-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows alpine meadows below snowy peaks, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the snow slope at the right, the dark rock on the snow and the meadow valley.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the high pastures bright green (#7DAA5A, #96BC6E), fresher than the dull olive of the screenshot, in short strokes along the contours; crags and rock in gray (#6E665E) with sharp, simple planes; snowfields clean white with blue-gray shade; any streams as narrow ribbons of blue-white water.

Ground details: alpine flowers in small dabs (deep blue, yellow, white and pink), grass tufts, a few small scattered stones, and pale lichen on the rocks; small, sparse and lying on the existing ground.

Light: late afternoon (16:30 local time), the sun fairly low, about 27° above the horizon in the west, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm gold light against cool violet-blue shadows that lean toward clear cobalt blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a clear pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: majestic and refreshing, built on gold and clear cobalt blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### cloud-forest-vista

- Render: `renders/cloud-forest-vista.png`
- Biome: Cloud forest (partial), vista
- Light: 11:00, sun 73° up, to the left; overcast
- Variants: strict, biome

#### cloud-forest-vista · strict

Save as `cloud-forest-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical montane cloud forest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the forested slopes under the haze and the pale-green lakes.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the forest in soft, moist greens (#3E8C5A, #5BA37A), crowns as rounded clumps that blur into the haze; any lakes as pale jade water; the air thick with moisture, so every plane of distance fades quickly to pale gray-green.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky to the left, where the hidden sun stands (southeast, high, about 73° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green, on the sides away from the brightest sky, and a faint pale gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale gray-green haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: dreamlike and serene, built on pale gold and blue-green as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### cloud-forest-vista · biome

Save as `cloud-forest-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical montane cloud forest, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the forested slopes under the haze and the pale-green lakes.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (gnarled, moss-draped trees, epiphytes, tree ferns and cloud standing on the slopes), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the forest in soft, moist greens (#3E8C5A, #5BA37A), crowns as rounded clumps that blur into the haze; any lakes as pale jade water; the air thick with moisture, so every plane of distance fades quickly to pale gray-green.

Add: Paint the crowns gnarled and draped in moss, with epiphytes (small bromeliad rosettes and orchids) in the branches, and tree ferns at the forest edges and the lake shores. Let banks of white cloud stand on the slopes and drift through the canopy, hiding parts of the far forest.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky to the left, where the hidden sun stands (southeast, high, about 73° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green, on the sides away from the brightest sky, and a faint pale gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale gray-green haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: dreamlike and serene, built on pale gold and blue-green as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### cloud-forest-walk

- Render: `renders/cloud-forest-walk.png`
- Biome: Cloud forest (partial), walk
- Light: 11:00, sun 73° up, ahead and to the left; fog
- Variants: strict, biome

#### cloud-forest-walk · strict

Save as `cloud-forest-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical montane cloud forest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the trunks in the fog and the mossy floor.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the forest in soft, moist greens (#3E8C5A, #5BA37A), crowns as rounded clumps that blur into the haze; any lakes as pale jade water; the air thick with moisture, so every plane of distance fades quickly to pale gray-green.

Light: late morning (11:00 local time), in ground fog under a low cloud deck: the nearest ground stays clear, and everything beyond fades into pale gray-white fog within a few hundred meters, one layer at a time. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky ahead and to the left, where the hidden sun stands (southeast, high, about 73° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green, on the sides away from the brightest sky, and a faint pale gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale gray-green haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: dreamlike and serene, built on pale gold and blue-green as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### cloud-forest-walk · biome

Save as `cloud-forest-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows tropical montane cloud forest, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the trunks in the fog and the mossy floor.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (gnarled, moss-draped trees, epiphytes, tree ferns and cloud standing on the slopes), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the forest in soft, moist greens (#3E8C5A, #5BA37A), crowns as rounded clumps that blur into the haze; any lakes as pale jade water; the air thick with moisture, so every plane of distance fades quickly to pale gray-green.

Add: Paint the trunks gnarled and twisted, wrapped in thick moss, with epiphytes on the branches and strands of moss hanging down. Add a few tree ferns with umbrella-like fronds beside the trunks.

Light: late morning (11:00 local time), in ground fog under a low cloud deck: the nearest ground stays clear, and everything beyond fades into pale gray-white fog within a few hundred meters, one layer at a time. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky ahead and to the left, where the hidden sun stands (southeast, high, about 73° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward blue-green, on the sides away from the brightest sky, and a faint pale gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale gray-green haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: dreamlike and serene, built on pale gold and blue-green as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### mangrove-vista

- Render: `renders/mangrove-vista.png`
- Biome: Mangrove (partial), vista
- Light: 06:45, sun 12° up, behind the camera and to the left; fair
- Variants: strict, biome
- Watch for: The flat, matte dark-green area at the left, bounded by trunks, is an open clearing: keep it flat and open, painted in dark olive green, not as a lawn or a road.

#### mangrove-vista · strict

Save as `mangrove-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows mangrove forest on a tropical coast, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the low, continuous canopy and the flat clearing at the left bounded by trunks.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the thicket as glossy, dark-green crowns (#2F6E4A, #3E7F55), rounded and dense, with a cool sheen on the leaves; trunks dark red-brown.

The flat, matte dark-green area at the left, bounded by trunks, is an open clearing: keep it flat and open, painted in dark olive green, not as a lawn or a road.

Light: early morning (06:45 local time), the sun low, about 12° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm olive-gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: close and humid, built on warm olive-gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### mangrove-vista · biome

Save as `mangrove-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows mangrove forest on a tropical coast, a wide view from about 45 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the low, continuous canopy and the flat clearing at the left bounded by trunks.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (stilt-rooted mangroves, tidal water, mudflats and tidal channels), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the thicket as glossy, dark-green crowns (#2F6E4A, #3E7F55), rounded and dense, with a cool sheen on the leaves; trunks dark red-brown.

Add: Set the thicket on arching stilt roots standing in shallow, tea-colored water. Paint the flat clearing at the left as open tidal water and mudflat: shallow, tea-colored water over gray-brown mud, reflecting the sky and the trees, with a few mud banks. One narrow tidal channel may wind from it into the thicket.

Light: early morning (06:45 local time), the sun low, about 12° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden-orange light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm olive-gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: close and humid, built on warm olive-gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### mangrove-walk

- Render: `renders/mangrove-walk.png`
- Biome: Mangrove (partial), walk
- Light: 08:45, sun 40° up, ahead and to the right; fair
- Variants: strict, biome

#### mangrove-walk · strict

Save as `mangrove-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows mangrove forest on a tropical coast, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the trunks and the sunlit floor between them.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the thicket as glossy, dark-green crowns (#2F6E4A, #3E7F55), rounded and dense, with a cool sheen on the leaves; trunks dark red-brown.

Light: morning (08:45 local time), the sun at middle height, about 40° above the horizon in the northeast, ahead and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned away from the viewer and to the right, so most faces in view stand in shade with bright rims, and shadows fall toward the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm olive-gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: close and humid, built on warm olive-gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### mangrove-walk · biome

Save as `mangrove-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows mangrove forest on a tropical coast, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the trunks and the sunlit floor between them.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (stilt-rooted mangroves, tidal water, mudflats and tidal channels), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the thicket as glossy, dark-green crowns (#2F6E4A, #3E7F55), rounded and dense, with a cool sheen on the leaves; trunks dark red-brown.

Add: Raise the trunks on tangled, arching stilt roots and flood the sunlit floor with shallow, tea-colored tidal water over gray-brown mud, reflecting the trunks; leave a few mud banks above the water.

Light: morning (08:45 local time), the sun at middle height, about 40° above the horizon in the northeast, ahead and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned away from the viewer and to the right, so most faces in view stand in shade with bright rims, and shadows fall toward the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm olive-gold light against cool violet-blue shadows that lean toward teal blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a humid blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: close and humid, built on warm olive-gold and teal blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### rocky-desert-vista

- Render: `renders/rocky-desert-vista.png`
- Biome: Rocky desert (implemented), vista
- Light: 06:45, sun 15° up, behind the camera, a little to the right; clear
- Variants: strict, dressed, biome

#### rocky-desert-vista · strict

Save as `rocky-desert-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows rocky desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the smooth slopes, the stones and the pale knob at the top right.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.

Light: early morning (06:45 local time), the sun low, about 15° above the horizon in the east, behind the camera, a little to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a hot pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: stark and sunlit, built on burnt ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### rocky-desert-vista · dressed

Save as `rocky-desert-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows rocky desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the smooth slopes, the stones and the pale knob at the top right.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.

Ground details: scattered small pebbles, a few dry, gray-green tufts and thorny cushions, pale crust lichen on the stones, and dark varnish streaks on the boulders; small, sparse and lying on the existing ground.

Light: early morning (06:45 local time), the sun low, about 15° above the horizon in the east, behind the camera, a little to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a hot pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: stark and sunlit, built on burnt ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### rocky-desert-vista · biome

Save as `rocky-desert-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows rocky desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the smooth slopes, the stones and the pale knob at the top right.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (faceted rock faces and boulder fields), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are faceted, bare rock faces on the existing slopes (each slope keeps its silhouette and height) and boulder fields; every other landform stays exactly as it is.

Restyle: Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.

Add: Break the smooth ochre slopes into bare rock with faceted, angular faces and sharp edges, keeping each slope’s silhouette and height. Scatter boulder fields at the feet of the slopes.

Light: early morning (06:45 local time), the sun low, about 15° above the horizon in the east, behind the camera, a little to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a hot pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: stark and sunlit, built on burnt ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### rocky-desert-walk

- Render: `renders/rocky-desert-walk.png`
- Biome: Rocky desert (implemented), walk
- Light: 14:45, sun 50° up, behind the camera and to the right; clear
- Variants: strict, dressed, biome
- Watch for: The bright white band on the horizon is distant water under glare: paint it as a pale, hazy blue sheet of water, not snow or salt.

#### rocky-desert-walk · strict

Save as `rocky-desert-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows rocky desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the stony plain with its boulders and scrub, the bright water on the horizon and the hills at the left.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.

The bright white band on the horizon is distant water under glare: paint it as a pale, hazy blue sheet of water, not snow or salt.

Light: early afternoon (14:45 local time), the sun at middle height, about 50° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a hot pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: stark and sunlit, built on burnt ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### rocky-desert-walk · dressed

Save as `rocky-desert-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows rocky desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the stony plain with its boulders and scrub, the bright water on the horizon and the hills at the left.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.

Ground details: scattered small pebbles, a few dry, gray-green tufts and thorny cushions, pale crust lichen on the stones, and dark varnish streaks on the boulders; small, sparse and lying on the existing ground.

The bright white band on the horizon is distant water under glare: paint it as a pale, hazy blue sheet of water, not snow or salt.

Light: early afternoon (14:45 local time), the sun at middle height, about 50° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a hot pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: stark and sunlit, built on burnt ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### rocky-desert-walk · biome

Save as `rocky-desert-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows rocky desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the stony plain with its boulders and scrub, the bright water on the horizon and the hills at the left.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (faceted rock faces and boulder fields), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are faceted, bare rock faces on the existing slopes (each slope keeps its silhouette and height) and boulder fields; every other landform stays exactly as it is.

Restyle: Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.

Add: Paint the hills at the left as bare, faceted rock with angular faces, keeping their silhouette. Spread a boulder field over the stony plain in the middle distance.

The bright white band on the horizon is distant water under glare: paint it as a pale, hazy blue sheet of water, not snow or salt.

Light: early afternoon (14:45 local time), the sun at middle height, about 50° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt ochre light against cool violet-blue shadows that lean toward violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a hot pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: stark and sunlit, built on burnt ochre and violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### red-rock-desert-vista

- Render: `renders/red-rock-desert-vista.png`
- Biome: Red rock desert (implemented), vista
- Light: 06:15, sun 13° up, behind the camera and to the right; clear
- Variants: strict, dressed, biome

#### red-rock-desert-vista · strict

Save as `red-rock-desert-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows red-rock desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the sienna ridge in the foreground, the banded ledge at the left and the red-striped flats.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.

Light: early morning (06:15 local time), the sun low, about 13° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt orange light against cool violet-blue shadows that lean toward deep blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: epic and timeless, built on burnt orange and deep blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### red-rock-desert-vista · dressed

Save as `red-rock-desert-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows red-rock desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the sienna ridge in the foreground, the banded ledge at the left and the red-striped flats.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.

Ground details: pale sage-gray tufts, small red stones and chips, a few dry grass tufts, and orange and pale-green lichen on the boulders; small, sparse and lying on the existing ground.

Light: early morning (06:15 local time), the sun low, about 13° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt orange light against cool violet-blue shadows that lean toward deep blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: epic and timeless, built on burnt orange and deep blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### red-rock-desert-vista · biome

Save as `red-rock-desert-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows red-rock desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the sienna ridge in the foreground, the banded ledge at the left and the red-striped flats.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (arches, hoodoos and slot canyons), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are one natural arch, hoodoos and a slot canyon; every other landform stays exactly as it is.

Restyle: Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.

Add: Pierce the banded ledge at the left with one natural arch. Raise a cluster of hoodoos (thin spires of banded rock with dark capstones) on the red-striped flats. Cut the dark, winding mouth of a narrow slot canyon into the sienna ridge in the foreground.

Light: early morning (06:15 local time), the sun low, about 13° above the horizon in the east, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden-orange light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt orange light against cool violet-blue shadows that lean toward deep blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: epic and timeless, built on burnt orange and deep blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### red-rock-desert-walk

- Render: `renders/red-rock-desert-walk.png`
- Biome: Red rock desert (implemented), walk
- Light: 09:00, sun 49° up, behind the camera, a little to the left; clear
- Variants: strict, dressed, biome

#### red-rock-desert-walk · strict

Save as `red-rock-desert-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows red-rock desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the rust plain, the boulders, the banded red country and the snow-capped range.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.

Light: morning (09:00 local time), the sun at middle height, about 49° above the horizon in the east, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt orange light against cool violet-blue shadows that lean toward deep blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: epic and timeless, built on burnt orange and deep blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### red-rock-desert-walk · dressed

Save as `red-rock-desert-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows red-rock desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the rust plain, the boulders, the banded red country and the snow-capped range.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.

Ground details: pale sage-gray tufts, small red stones and chips, a few dry grass tufts, and orange and pale-green lichen on the boulders; small, sparse and lying on the existing ground.

Light: morning (09:00 local time), the sun at middle height, about 49° above the horizon in the east, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt orange light against cool violet-blue shadows that lean toward deep blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: epic and timeless, built on burnt orange and deep blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### red-rock-desert-walk · biome

Save as `red-rock-desert-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows red-rock desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the rust plain, the boulders, the banded red country and the snow-capped range.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (arches, hoodoos and slot canyons), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are one natural arch, hoodoos and a slot canyon; every other landform stays exactly as it is.

Restyle: Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.

Add: Raise a few hoodoos on the plain in the middle distance, pierce the banded red country beyond with one natural arch, and let the dark mouth of a narrow slot canyon open in it. Keep the near plain and its boulders as they are.

Light: morning (09:00 local time), the sun at middle height, about 49° above the horizon in the east, behind the camera, a little to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer, and shadows fall away from the camera, into the picture. Warm, clear light with shadows of middle length; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm burnt orange light against cool violet-blue shadows that lean toward deep blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a warm blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: epic and timeless, built on burnt orange and deep blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### fog-desert-vista

- Render: `renders/fog-desert-vista.png`
- Biome: Fog desert (partial), vista
- Light: 11:00, sun 76° up, ahead and to the left; overcast
- Variants: strict, biome

#### fog-desert-vista · strict

Save as `fog-desert-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows coastal fog desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the gray-beige slope and the red stones.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the ground as pale gray-beige sand and gravel (#C8B9A0, #B5A58C), stones in muted red-brown, everything softened by the damp, gray air.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky ahead and to the left, where the hidden sun stands (east, high, about 76° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward cold gray-blue, on the sides away from the brightest sky, and a faint pale sand gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a gray-white haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: eerie and muted, built on pale sand gold and cold gray-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### fog-desert-vista · biome

Save as `fog-desert-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows coastal fog desert, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the gray-beige slope and the red stones.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (a standing fog bank, succulents and lichen fields), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the ground as pale gray-beige sand and gravel (#C8B9A0, #B5A58C), stones in muted red-brown, everything softened by the damp, gray air.

Add: Lay a low, white bank of sea fog over the far ground, rolling in from the right and spilling over the low ridges; keep the near slope clear. Spread lichen fields over the gravel: patches of pale orange, gray-green and white. Add a few odd succulents among the stones: squat, fleshy rosettes.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky ahead and to the left, where the hidden sun stands (east, high, about 76° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward cold gray-blue, on the sides away from the brightest sky, and a faint pale sand gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a gray-white haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: eerie and muted, built on pale sand gold and cold gray-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### fog-desert-walk

- Render: `renders/fog-desert-walk.png`
- Biome: Fog desert (partial), walk
- Light: 11:00, sun 76° up, behind the camera and to the left; fog
- Variants: strict, biome

#### fog-desert-walk · strict

Save as `fog-desert-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows coastal fog desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the pale sand, the stones and the rock at the right in the fog.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the ground as pale gray-beige sand and gravel (#C8B9A0, #B5A58C), stones in muted red-brown, everything softened by the damp, gray air.

Light: late morning (11:00 local time), in ground fog under a low cloud deck: the nearest ground stays clear, and everything beyond fades into pale gray-white fog within a few hundred meters, one layer at a time. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (east, high, about 76° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward cold gray-blue, on the sides away from the brightest sky, and a faint pale sand gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a gray-white haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: eerie and muted, built on pale sand gold and cold gray-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### fog-desert-walk · biome

Save as `fog-desert-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows coastal fog desert, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the pale sand, the stones and the rock at the right in the fog.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (a standing fog bank, succulents and lichen fields), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the ground as pale gray-beige sand and gravel (#C8B9A0, #B5A58C), stones in muted red-brown, everything softened by the damp, gray air.

Add: Spread lichen fields over the sand and gravel near the camera: crusts of pale orange, gray-green and white. Add a few odd, squat succulents and fleshy rosettes among the stones.

Light: late morning (11:00 local time), in ground fog under a low cloud deck: the nearest ground stays clear, and everything beyond fades into pale gray-white fog within a few hundred meters, one layer at a time. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (east, high, about 76° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward cold gray-blue, on the sides away from the brightest sky, and a faint pale sand gold warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a gray-white haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: eerie and muted, built on pale sand gold and cold gray-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### moorland-vista

- Render: `renders/moorland-vista.png`
- Biome: Moorland and heath (implemented), vista
- Light: 11:00, sun 63° up, behind the camera, a little to the left; overcast
- Variants: strict, dressed

#### moorland-vista · strict

Save as `moorland-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows heather moorland, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the open heather moor, the haze and the one lone conifer.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the moor as rolling heather in muted purple (#8A6A7A, #9C7F8C) over brown peat (#7A6248, #4A3B2E), in short, dabbed strokes; the lone conifer as a dark, wind-bent silhouette; any track in dark peat brown; the air rain-washed and cool.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera, a little to the left, where the hidden sun stands (northeast, high, about 63° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward slate blue, on the sides away from the brightest sky, and a faint heather rose warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a wet blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: wild and brooding, built on heather rose and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### moorland-vista · dressed

Save as `moorland-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows heather moorland, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the open heather moor, the haze and the one lone conifer.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the moor as rolling heather in muted purple (#8A6A7A, #9C7F8C) over brown peat (#7A6248, #4A3B2E), in short, dabbed strokes; the lone conifer as a dark, wind-bent silhouette; any track in dark peat brown; the air rain-washed and cool.

Ground details: heather in flower as tiny pink-purple dabs, white cotton-grass heads, rust-red bracken tufts, and small gray, lichen-spotted stones; small, sparse and lying on the existing ground.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera, a little to the left, where the hidden sun stands (northeast, high, about 63° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward slate blue, on the sides away from the brightest sky, and a faint heather rose warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a wet blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: wild and brooding, built on heather rose and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### moorland-walk

- Render: `renders/moorland-walk.png`
- Biome: Moorland and heath (implemented), walk
- Light: 11:00, sun 63° up, behind the camera and to the left; overcast
- Variants: strict, dressed

#### moorland-walk · strict

Save as `moorland-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows heather moorland, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the dirt track across the heather and the one conifer.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the moor as rolling heather in muted purple (#8A6A7A, #9C7F8C) over brown peat (#7A6248, #4A3B2E), in short, dabbed strokes; the lone conifer as a dark, wind-bent silhouette; any track in dark peat brown; the air rain-washed and cool.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (northeast, high, about 63° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward slate blue, on the sides away from the brightest sky, and a faint heather rose warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a wet blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: wild and brooding, built on heather rose and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### moorland-walk · dressed

Save as `moorland-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows heather moorland, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the dirt track across the heather and the one conifer.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the moor as rolling heather in muted purple (#8A6A7A, #9C7F8C) over brown peat (#7A6248, #4A3B2E), in short, dabbed strokes; the lone conifer as a dark, wind-bent silhouette; any track in dark peat brown; the air rain-washed and cool.

Ground details: heather in flower as tiny pink-purple dabs, white cotton-grass heads, rust-red bracken tufts, and small gray, lichen-spotted stones; small, sparse and lying on the existing ground.

Light: late morning (11:00 local time), under a closed, even overcast deck about a kilometer up. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky behind the camera and to the left, where the hidden sun stands (northeast, high, about 63° above the horizon). Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward slate blue, on the sides away from the brightest sky, and a faint heather rose warmth on the faces turned toward it. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a wet blue-gray haze. A soft glow in the brightest part of the sky, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a faint, light rim toward the brightest sky. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: wild and brooding, built on heather rose and slate blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### wetland-vista

- Render: `renders/wetland-vista.png`
- Biome: Wetland (implemented), vista
- Light: 07:30, sun 24° up, behind the camera and to the left; fair
- Variants: strict, dressed, biome, scar-poisoned-marsh
- Watch for: The screenshot shows no open water: do not add any.

#### wetland-vista · strict

Save as `wetland-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows wetland fen, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat green ground, the shrubs and the wood edges.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.

The screenshot shows no open water: do not add any.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale gold light against cool violet-blue shadows that lean toward soft violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a moist pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: still and soft, built on pale gold and soft violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### wetland-vista · dressed

Save as `wetland-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows wetland fen, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat green ground, the shrubs and the wood edges.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.

Ground details: sedge and rush tufts, small yellow and white marsh flowers, and cushions of bright green moss in the wet patches; small, sparse and lying on the existing ground.

The screenshot shows no open water: do not add any.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale gold light against cool violet-blue shadows that lean toward soft violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a moist pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: still and soft, built on pale gold and soft violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### wetland-vista · biome

Save as `wetland-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows wetland fen, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the flat green ground, the shrubs and the wood edges.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (reed beds, pools and channels), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.

Add: Turn the flat green ground into fen: reed beds in straw and green, dark pools reflecting the sky (#4D7A80), and slow, winding channels between them. Keep the shrubs and the wood edges where they are, as willow-like trees on drier ground.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale gold light against cool violet-blue shadows that lean toward soft violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a moist pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: still and soft, built on pale gold and soft violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### wetland-vista · scar-poisoned-marsh

Save as `wetland-vista--scar-poisoned-marsh.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a wetland scarred by the deep (poisoned marsh), a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat green ground, the shrubs and the wood edges.

Change only the surfaces, the plants, the water and the air into the scar described below (dead reeds and discolored pools); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs.

Repaint the wetland as scarred land, poisoned by the deep: the grass turned sickly yellow-gray and dead in patches; the shrubs and trees dead, gray and leafless; beds of dead, gray reeds and pools of stagnant, discolored water, olive-green to rust, in the low places; a low, tinted haze of yellow-green lying over the ground.

Light: morning (07:30 local time), the sun fairly low, about 24° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sickly yellow-green light against cool violet-blue shadows that lean toward violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a low yellow-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: eerie and stagnant, built on sickly yellow-green and violet as its complementary pair. Lower the saturation of the whole land; only the warm member keeps some strength. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### wetland-walk

- Render: `renders/wetland-walk.png`
- Biome: Wetland (implemented), walk
- Light: 07:45, sun 28° up, behind the camera and to the left; fair
- Variants: strict, dressed, biome, scar-poisoned-marsh
- Watch for: The screenshot shows no open water: do not add any.

#### wetland-walk · strict

Save as `wetland-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows wetland fen, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat green ground, the shrubs and the wood edges.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.

The screenshot shows no open water: do not add any.

Light: morning (07:45 local time), the sun fairly low, about 28° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale gold light against cool violet-blue shadows that lean toward soft violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a moist pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: still and soft, built on pale gold and soft violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### wetland-walk · dressed

Save as `wetland-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows wetland fen, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat green ground, the shrubs and the wood edges.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.

Ground details: sedge and rush tufts, small yellow and white marsh flowers, and cushions of bright green moss in the wet patches; small, sparse and lying on the existing ground.

The screenshot shows no open water: do not add any.

Light: morning (07:45 local time), the sun fairly low, about 28° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale gold light against cool violet-blue shadows that lean toward soft violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a moist pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: still and soft, built on pale gold and soft violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### wetland-walk · biome

Save as `wetland-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows wetland fen, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the flat green ground, the shrubs and the wood edges.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (reed beds, pools and channels), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.

Add: Fill the ground ahead with reed beds of straw and green, taller than the grass of the screenshot, with dark pools between them reflecting the sky and one slow channel winding away. Keep the shrubs and the wood edges where they are.

Light: morning (07:45 local time), the sun fairly low, about 28° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale gold light against cool violet-blue shadows that lean toward soft violet-blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a moist pale blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: still and soft, built on pale gold and soft violet-blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### wetland-walk · scar-poisoned-marsh

Save as `wetland-walk--scar-poisoned-marsh.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a wetland scarred by the deep (poisoned marsh), an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the flat green ground, the shrubs and the wood edges.

Change only the surfaces, the plants, the water and the air into the scar described below (dead reeds and discolored pools); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs.

Repaint the wetland as scarred land, poisoned by the deep: the grass turned sickly yellow-gray and dead in patches; the shrubs and the wood edges dead, gray and leafless; a few beds of dead, gray reeds and small pools of stagnant, discolored water, olive-green to rust, on the ground ahead; a low, tinted haze of yellow-green lying over the ground.

Light: morning (07:45 local time), the sun fairly low, about 28° above the horizon in the east, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sickly yellow-green light against cool violet-blue shadows that lean toward violet. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a low yellow-green haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: eerie and stagnant, built on sickly yellow-green and violet as its complementary pair. Lower the saturation of the whole land; only the warm member keeps some strength. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### beach-vista

- Render: `renders/beach-vista.png`
- Biome: Beach (tile cover) (implemented), vista
- Light: 16:30, sun 27° up, behind the camera and to the right; fair
- Variants: strict, dressed, biome
- Watch for: The bright white glare along the horizon is the sea under a low sun: paint it as soft, warm light on the water, not as land, ice or surf.

#### beach-vista · strict

Save as `beach-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a tropical sand coast, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the coast, the sand spits, the turquoise lagoon and the sea.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.

The bright white glare along the horizon is the sea under a low sun: paint it as soft, warm light on the water, not as land, ice or surf.

Light: late afternoon (16:30 local time), the sun fairly low, about 27° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sand gold light against cool violet-blue shadows that lean toward turquoise blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a bright, pale sea-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: bright and welcoming, built on warm sand gold and turquoise blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### beach-vista · dressed

Save as `beach-vista--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a tropical sand coast, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the coast, the sand spits, the turquoise lagoon and the sea.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.

Ground details: a few shells and pebbles at the waterline, small tufts of dune grass at the top of the sand, and a thin line of washed-up weed; small, sparse and lying on the existing ground.

The bright white glare along the horizon is the sea under a low sun: paint it as soft, warm light on the water, not as land, ice or surf.

Light: late afternoon (16:30 local time), the sun fairly low, about 27° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sand gold light against cool violet-blue shadows that lean toward turquoise blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a bright, pale sea-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: bright and welcoming, built on warm sand gold and turquoise blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### beach-vista · biome

Save as `beach-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a tropical sand coast, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the coast, the sand spits, the turquoise lagoon and the sea.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (palms), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.

Add: Place a few palms along the top of the beaches and on the sand spits, leaning toward the sea, singly and in small groups.

The bright white glare along the horizon is the sea under a low sun: paint it as soft, warm light on the water, not as land, ice or surf.

Light: late afternoon (16:30 local time), the sun fairly low, about 27° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, golden light with long shadows; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sand gold light against cool violet-blue shadows that lean toward turquoise blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a bright, pale sea-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: bright and welcoming, built on warm sand gold and turquoise blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### beach-walk

- Render: `renders/beach-walk.png`
- Biome: Beach (tile cover) (implemented), walk
- Light: 15:00, sun 48° up, behind the camera and to the right; fair
- Variants: strict, dressed, biome
- Watch for: The flat, white-gray sheet at the lower left with a stepped edge is shallow sea water that the renderer draws wrongly, and the grass tufts standing on it are errors: paint it as clear, turquoise shallow water over pale sand with a soft, curving waterline in about the same place, and leave the tufts in it out. The white glare on the horizon is the sea in the sun.

#### beach-walk · strict

Save as `beach-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a tropical sand coast, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the sand, the shallow water at the lower left and the sea.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.

The flat, white-gray sheet at the lower left with a stepped edge is shallow sea water that the renderer draws wrongly, and the grass tufts standing on it are errors: paint it as clear, turquoise shallow water over pale sand with a soft, curving waterline in about the same place, and leave the tufts in it out. The white glare on the horizon is the sea in the sun.

Light: early afternoon (15:00 local time), the sun at middle height, about 48° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sand gold light against cool violet-blue shadows that lean toward turquoise blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a bright, pale sea-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: bright and welcoming, built on warm sand gold and turquoise blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### beach-walk · dressed

Save as `beach-walk--dressed.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a tropical sand coast, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the sand, the shallow water at the lower left and the sea.

Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, and no people, animals, boats, banners or signs.

Restyle: Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.

Ground details: a few shells and pebbles at the waterline, small tufts of dune grass at the top of the sand, and a thin line of washed-up weed; small, sparse and lying on the existing ground.

The flat, white-gray sheet at the lower left with a stepped edge is shallow sea water that the renderer draws wrongly, and the grass tufts standing on it are errors: paint it as clear, turquoise shallow water over pale sand with a soft, curving waterline in about the same place, and leave the tufts in it out. The white glare on the horizon is the sea in the sun.

Light: early afternoon (15:00 local time), the sun at middle height, about 48° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sand gold light against cool violet-blue shadows that lean toward turquoise blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a bright, pale sea-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: bright and welcoming, built on warm sand gold and turquoise blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### beach-walk · biome

Save as `beach-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a tropical sand coast, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the sand, the shallow water at the lower left and the sea.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (palms), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. Add no new landforms.

Restyle: Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.

Add: Place a few palms along the top of the beach at the right, leaning toward the sea; keep the beach itself open.

The flat, white-gray sheet at the lower left with a stepped edge is shallow sea water that the renderer draws wrongly, and the grass tufts standing on it are errors: paint it as clear, turquoise shallow water over pale sand with a soft, curving waterline in about the same place, and leave the tufts in it out. The white glare on the horizon is the sea in the sun.

Light: early afternoon (15:00 local time), the sun at middle height, about 48° above the horizon in the west, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm sand gold light against cool violet-blue shadows that lean toward turquoise blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a bright, pale sea-blue haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: bright and welcoming, built on warm sand gold and turquoise blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### sea-ice-vista

- Render: `renders/sea-ice-vista.png`
- Biome: Sea ice (partial), vista
- Light: 08:30, sun 32° up, behind the camera and to the left; clear
- Variants: strict, biome
- Watch for: The stair-stepped tan-and-white edge at the bottom of the frame is a rendering artifact of the snow line: paint it as a natural, irregular edge of snow over tan ground in about the same place.

#### sea-ice-vista · strict

Save as `sea-ice-vista--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a polar coast on a frozen sea, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the snowy mountain at the left, the white, snow-covered land, the open water with its tan islands at the right and the shore in the foreground.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint snow and snow-covered land clean white with blue-gray shade; bare ground in tan and dun; open water as cold, dark slate blue with a few white glints; far mountains in white and gray rock.

The stair-stepped tan-and-white edge at the bottom of the frame is a rendering artifact of the snow line: paint it as a natural, irregular edge of snow over tan ground in about the same place.

Light: morning (08:30 local time), the sun fairly low, about 32° above the horizon in the northeast, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: desolate and luminous, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### sea-ice-vista · biome

Save as `sea-ice-vista--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a polar coast on a frozen sea, a wide view from about 30 m above the ground, looking out toward the horizon.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the snowy mountain at the left, the white, snow-covered land, the open water with its tan islands at the right and the shore in the foreground.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (sea ice), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are sea-ice floes, pressure ridges and leads; every other landform stays exactly as it is.

Restyle: Paint snow and snow-covered land clean white with blue-gray shade; bare ground in tan and dun; open water as cold, dark slate blue with a few white glints; far mountains in white and gray rock.

Add: Cover the open water at the right with sea ice: white floes of many sizes, low pressure ridges of broken ice blocks, and dark leads of open water between them. Keep the tan islands.

The stair-stepped tan-and-white edge at the bottom of the frame is a rendering artifact of the snow line: paint it as a natural, irregular edge of snow over tan ground in about the same place.

Light: morning (08:30 local time), the sun fairly low, about 32° above the horizon in the northeast, behind the camera and to the left, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the left, and shadows fall away from the camera and to the right. Warm, golden light with long shadows; a clear, deep-blue sky with a few thin, high cirrus streaks.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: desolate and luminous, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

### sea-ice-walk

- Render: `renders/sea-ice-walk.png`
- Biome: Sea ice (partial), walk
- Light: 10:45, sun 38° up, behind the camera and to the right; fair
- Variants: strict, biome

#### sea-ice-walk · strict

Save as `sea-ice-walk--strict.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a polar coast on a frozen sea, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline: the snowy shore in the foreground, the dark band of open sea and the land beyond it.

Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, and no people, animals, boats, banners or signs. The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.

Restyle: Paint snow and snow-covered land clean white with blue-gray shade; bare ground in tan and dun; open water as cold, dark slate blue with a few white glints; far mountains in white and gray rock.

Light: late morning (10:45 local time), the sun at middle height, about 38° above the horizon in the north, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: desolate and luminous, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```

#### sea-ice-walk · biome

Save as `sea-ice-walk--biome.png`.

```text
Repaint this game screenshot as painterly fantasy concept art. It shows a polar coast on a frozen sea, an eye-level view from a traveler standing on the ground.

Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. Keep every landform, forest, tree, body of water, road and structure in its place, size and outline, except where the additions below say otherwise: the snowy shore in the foreground, the dark band of open sea and the land beyond it.

Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (sea ice), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, and no people, animals, boats, banners or signs. The only new landforms allowed are sea-ice floes, pressure ridges and leads; every other landform stays exactly as it is.

Restyle: Paint snow and snow-covered land clean white with blue-gray shade; bare ground in tan and dun; open water as cold, dark slate blue with a few white glints; far mountains in white and gray rock.

Add: Cover the dark band of open sea with sea ice: white floes, low pressure ridges and a few dark leads of open water between them, the floes meeting the snowy shore.

Light: late morning (10:45 local time), the sun at middle height, about 38° above the horizon in the north, behind the camera and to the right, out of frame. Keep this sun direction and time of day exactly: the lit faces are those turned toward the viewer and to the right, and shadows fall away from the camera and to the left. Warm, clear light with shadows of middle length; fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are.

Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: warm pale rose-gold light against cool violet-blue shadows that lean toward ice blue. Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a pale blue-gray haze. A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame. Forest canopies and crowns as rounded painted clumps with a warm rim of light toward the sun. Clouds as large, simple masses in three painted values with brushed edges. Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. Color script: desolate and luminous, built on pale rose-gold and ice blue as its complementary pair. No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.

Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.

No text, no logos.
```
