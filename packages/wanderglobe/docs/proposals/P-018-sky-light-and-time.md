# P-018: Sky, light and time

Status: in build order
Date: 2026-11-28
Origin: Niklas, feedback on WP-1.6a (2026-11-28)
Phase: 1 (the time controls), 2 (the sky and light)

## Question

Four points from looking at the world on the 500 km planet: clouds always seem to move the same way; the sun looks small for a cartoony world; how to get, and to find, spectacular golden hours, fiery skies and flaming clouds; and the debug panel's time of day and day of year are hard to set.

## What the code has today

- **Weather.** A synoptic model (`src/world/weather/model.ts`) ticks hourly: mid-latitude lows, subtropical highs and tropical lows spawn, drift with the steering wind, deepen, fill and die, and the cloud cover, base, rain, storms, fog and dust follow them. Where clouds are therefore changes with the weather. How they move does not: the clouds' shape noise drifts with a fixed wind per latitude band (`EASTERLY`, −7 m/s, and `WESTERLY`, 12 m/s, blended by latitude in `src/render/world/clouds/cloudLayer.ts`), not with the model's wind at cloud level. At one place the heaps always travel the same way, even while a low passes.
- **The sun's disk** has an angular radius of 0.4° (`SUN_ANGULAR_RADIUS`, `src/render/world/atmosphere/skyView.ts`), 1.5 times the real sun's, with a halo.
- **Sunsets.** The sky is a physical model with multiple scattering (`src/render/world/atmosphere/`), and sunlight is computed per point with the transmittance and the horizon at that point's height (`PlanetLighting.sunlightAt`), so high clouds stay lit, red and orange, after the ground has fallen into shadow: the conditions for flaming clouds exist. They need cloud at height (altocumulus, cirrus) with clear air toward the sun; low overcast or fog, as in the renders of WP-1.6a, hides them. The post pipeline's grade warms in-scattered light around sunrise and sunset (`docs/visual-style.md`, "Sky gradient"). Nothing searches for or stages such moments, and no tool renders a sweep of them.
- **Time controls.** The debug panel's Time folder has a clock rate, a day of year and a local hour (`src/app/debugGui.ts`, `addTimeControls`). Both sliders are broken to use: the frame loop rewrites their values every frame (`src/app/main.ts`, `timeParams.day` and `timeParams.hours`, shown with `.listen()`), so a drag is overwritten while it happens, and the change applies only on release (`onFinishChange`). There are no keys for time.

## Options

1. **Time controls** (small, the shell). Stop the sliders from being overwritten while held and apply them as they move; keys: `[` and `]` an hour back and forth, with Shift a day, with Ctrl a month; `,` and `.` slow and speed the clock; a time line in the help bar while walking.
2. **The sun's size.** An angular radius of 0.8° (three times the real one) with the halo and the disk's limb darkening scaled with it; the moon likewise. One constant and a look at the renders.
3. **A sky study tool.** A preview that renders a sweep of sun elevations (−6° to +10°) under several presets (clear, fair, high cloud, broken cumulus), looking toward the sun and away from it, on a few seeds and latitudes: the way to find the good situations, and the baseline for tuning them. With it, tune for a real golden hour (low, warm, long light on the land), afterglow (clouds lit from below between 0° and −6°) and the Earth's-shadow band opposite the sun; the levers are the aerosol (Mie) density and asymmetry, the grade's warmth and saturation at low sun, and the clouds' color at low sun. Visual-style Part I gains the targets.
4. **Staged skies.** The game may later steer the weather locally toward a memorable sky at a moment that matters (arriving at a landmark at dusk), as the set dresser of D-060 steers mood. A game-layer question for phase 4, noted here.
5. **Clouds that move with the weather.** Advect the shape noise with the model's wind at cloud level instead of the band's fixed wind, so heaps swing round as a low passes and race in a storm. Moderate work in the cloud layer; it touches the weather texture and the march's drift.

## Recommendation

Option 1 now, as a small package in phase 1 (WP-1.12, after WP-1.6b): it makes every later look at the sky easier. Options 2 and 3 together as one visual package early in phase 2 ("Sky and light"), with renders to judge, since the sun's size is a matter of taste best settled beside the sunsets. Option 5 in phase 2 after it; option 4 with the set dresser in phase 4.

## Decision

2026-11-28, Niklas: as recommended. WP-1.12 (time controls) after WP-1.6b; the sun and the sky study early in phase 2, the clouds that move with the weather after them; staged skies in phase 4. Decision log D-089.
