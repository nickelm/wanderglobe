# The waterfalls' mist

Mist, spray and a rainbow at every waterfall of the world: a layer of its own beside the water's surface (`water-surface.md`). In the app it comes with that surface, on by default on computers and off on phones and tablets; everywhere else it is off unless asked for. The code is in `packages/wanderglobe/src/render/world/water/mist/`, and no other part of the engine's source knows of it but the `render` entry that exports it.

## The switch

| Where            | How                                                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app          | with the water's surface (`drawsWaterSurface`, `?waterSurface=`); `?waterMist=1` or `0` turns the mist alone on or off                                         |
| Headless renders | `WATER_MIST=1` with `tools/render.preview.ts`; `MIST_TIME` its clock (40 s), `MIST_FRAMES=40.2,40.4` more pictures at those seconds                            |
| Another program  | `attachWaterfallMist(view)` from `@nickelm/wanderglobe/render`, `update(eye)` in `WorldScene.beforeDraw` before each frame, and `dispose()` before the scene's |

Without the switch no object is made and no draw is added.

## How much

`mistAmounts.ts` holds every number. The falling water spends the power P = 9.81 · Q · H (kW, from the flood Q in m³/s and the drop H in m) at its foot. The cloud's height is

> ∛P, at least 1.2 m, at most 90 m, and at most 1 m plus 1.1 · H at falls up to 5 m, rising to 1.8 · H from 20 m on,

it reaches 1.5 heights downstream, and it is drawn out to 280 heights, 12 km at the most, fading over the last 30%. The flood is the river's bankfull discharge, the one number the plan has: a fall does not dry up in summer.

| Fall                                      | Drop  | Flood    | Cloud | Drawn to |
| ----------------------------------------- | ----- | -------- | ----- | -------- |
| A small stream's                          | 3 m   | 2 m³/s   | 3.9 m | 1.1 km   |
| River B's gorge (`b2-waterfall`)          | 51 m  | 66 m³/s  | 32 m  | 9.0 km   |
| The wide fall of river A (`a2-waterfall`) | 45 m  | 98 m³/s  | 35 m  | 9.9 km   |
| The tallest (`c2-tallest-fall`)           | 144 m | 168 m³/s | 62 m  | 12 km    |

Over seed 1983's falls the cloud is 4.3 to 72 m high, 19 m at the median; at 277 of the 524 the drop is the bound. A low fall's mist stays about under its lip; a high one's stands over it, or it would be white on white from afar. Falls of 14 m and more also shed veils of spray from the face, in full from 45 m.

## Where

`mistPlaces.ts`. The world's list of water places (`WaterIndex.places`) names each fall's lip. The plan's segment flagged as a fall's face begins at that lip and ends at the foot, with the water's level and width there, and both the terrain and the water's surface draw that segment; so the mist stands at its lower end. Nothing is read from the ground.

`tools/waterfallMist.preview.ts` checks this against the ground of a seed and writes a report. Of seed 1983's 524 falls, every one has its face, and the list's lip is the face's to the centimeter. At 522 the middle of the foot lies in water, 2 to 10 m deep. At fall 131 the foot is 0.6 m under the ground and the water begins within 3 m; at fall 148, 3.3 m high and 295 m wide, a bar 0.6 m high lies at the middle. At 126 others the ground stands over the water somewhere 35% of the width to a side, mostly by less than 1 m: a bank narrower than the plan's width. There the mist rolls over the bank and fades where it meets the ground.

## How it is drawn

- **Cards** (`mistCards.ts`). A fall near by has 12 to 120 cards of mist, 8 to 40 of spray and up to 12 of veil. Where a card hangs, its size and how thick it is are pure functions of the fall, the card's number, the clock and the wind: no simulation, no compute pass, the same picture at the same moment. A card lives 5 to 17 s (spray 1 to 2 s) over and over, each life with new numbers, and is born and dies at nothing. Mist rolls out from the foot, rises and swells while it slows, takes up the wind as it leaves the fall's lee, and thins; what is thrown highest is thinnest, and every third card stays low, as a bank on the pool that hides the curtain's foot. Spray leaps and falls back. The middle of the cloud stands higher than its ends.
- **Shape** (`mistMaterial.ts`). A card is a soft disc broken up by the dabs of the water's own brush texture, more as it ages. One read of that texture and one of the scene's depth per fragment.
- **Soft edges.** A card fades where it nears the surface behind it; over the water also by its height above it, since from a low bank the line of sight meets the water far behind the place where the card dips into it; and as a whole within 1.7 of its radii from the lens.
- **Light** is worked out at the corners by `PlanetLighting` as for smoke: the sun through the air, the shadow of clouds and mountains, the sky, the moon, with a share sent on against the sun, and the air in front. Nothing glows at night.
- **Place in the frame.** The cards lie in the post pipeline's overlay, under rain and snow; without a pipeline, in the scene with its depth test. The overlay lies over the clouds too, so from above the clouds' base the mist of a fall below pales as far as they close the sky.
- **Winter.** A fall whose day's temperature is under −5 °C loses its mist and has none from −10 °C.

## The rainbow

`rainbow.ts`, a pure function of the angle between the line of sight and the point opposite the sun, in TSL with a twin in TypeScript. The primary bow has its red at 41.95°, green at 41.4° and blue at 40.85°, each a soft hump under 1° to either side, with a faint veil of light inside it; the secondary, at 0.3 of the strength, stands reversed at 50.9 to 52.1°.

The bow is the sun's light at the card times that function, 0.42 of it, blended with the card's own cover. Cards that overlap cover each other and the bow with them, so there is one bow, and it is as strong as the mist is thick. It goes out where less than 0.35 of the clear sun gets past cloud and mountain, and is whole from 0.8. With the sun higher than about 42° the bow lies under the horizon: it shows against the mist only from above, and at noon in summer not at all.

`tools/waterfallMist.preview.ts` lists falls, days and hours at which a bow stands in the mist, and lays out views of the first four.

## Costs

One draw for all falls, at most 384 cards, the nearest 8 falls. A cloud lower than 150 pixels in a picture of 1080 lines has fewer cards, down to 40%, each larger and thicker; the spray is left out where the cloud is smaller than 14 pixels. At the quality governor's low level, and where it halves the rain, 60% of the cards are drawn. With no fall in range nothing is drawn, and a frame costs a comparison; every 60 m the camera moves, one distance per fall.

Measured at 1920 × 1080 on a software GPU (lavapipe) whose machine other work shared, on a sample fall 45 m high and 124 m wide with little else in the picture. The fragments and the share of the picture are exact; the times only compare one view with another and say nothing of a real GPU, where nothing has been measured.

| View              | Fragments drawn, in whole pictures | Pixels touched | Frame with | Frame without |
| ----------------- | ---------------------------------- | -------------- | ---------- | ------------- |
| From 60 m, inside | 8.4                                | 100%           | 278 ms     | 90 ms         |
| From 100 m, a bow | 2.5                                | 57%            | 140 ms     | 70 ms         |
| From 170 m        | 1.4                                | 30%            | 121 ms     | 69 ms         |
| From 1 km         | 0.03                               | 1%             | 79 ms      | 60 ms         |

The main thread spends 0.1 to 0.9 ms a frame placing the cards. The dear case is standing in the cloud.

## Limits

- From about 3 km the mist of a fall 30 m high is a pale edge a few pixels high, easily missed.
- The mist casts no shadow and wets nothing.
- It knows the wind at the camera, not the gorge's own; of a wind that blows against the cliff it takes a tenth.
- A cloud between the camera and a fall does not hide the mist, but for the rule above the clouds' base.
- The bow needs the sun low behind the viewer, so a fall that faces the pole seldom has one.
- Small streams have no falls in the plan, so they have no mist.

## Checks

- `tests/waterfallMist.test.ts`: the amounts and their bounds; the foot of a sample fall; the cards the same at the same moment, never a jump, born and dying unseen; the bow's angles, order of colors, none over the horizon with a high sun; nothing drawn without a fall.
- `tests/gpu/waterfallMist.test.ts`: the mist draws with a pipeline and without, the same at the same moment; the bow with the sun behind the camera and none with it ahead, under cloud or at night; no value that is not a number; the shader's bow against the twin's; the shader's reads and Safari's limit on variables.
