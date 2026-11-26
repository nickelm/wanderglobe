# Wanderglobe

A procedural globe: a world generator and a flat-shaded, stylized renderer for the browser, on WebGPU. From a seed it builds a planet with plates, mountains, rivers that run downhill, climate and biomes, forests, settlements with planned streets, roads, railways and bridges, named geography and a few natural wonders; renders it from standing height to orbit with a physical sky, live weather, clouds, rain and snow; and draws an illustrated map of the whole globe. A small demo lets you generate a world, pick a spot on the map, and walk there.

Everything is generated in code: no textures, no modeled assets. Models are built from small JSON specs. The look is low-poly and faceted under soft, painterly light.

## Requirements

- A browser with WebGPU (Chrome or Edge 113+, Firefox with WebGPU on, Safari 18+). A software adapter cannot generate a world.
- Node 22.12 or later for the build and the tests. The GPU tests run through Dawn's Node bindings (`webgpu`) where an adapter exists and skip otherwise.

## Commands

| Task                     | Command                                                                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Dev server               | `npm run dev` → `http://localhost:5173/`                                                                                                  |
| Unit tests               | `npm test` (watch: `npm run test:watch`)                                                                                                  |
| Type check               | `npm run typecheck`                                                                                                                       |
| Lint                     | `npm run lint`                                                                                                                            |
| Everything but build     | `npm run check`                                                                                                                           |
| Production build         | `npm run build` (type check first)                                                                                                        |
| Serve the build          | `npm run preview` → `http://localhost:4173/wanderglobe/`                                                                                  |
| Format                   | `npm run format`                                                                                                                          |
| World maps to PNG        | `npm run maps` (env: `SEED`, `RES`, `MODES=biome,plates,graph,features`) → `tools/out/`                                                   |
| Weather preview          | `npm run weather` (env: `SEED`, `HOURS`, `DAYS`, `PRESET`) → `tools/out/`                                                                 |
| Headless renders         | `npx vitest run --config vitest.tools.config.ts tools/render.preview.ts` (env: `SEED`, `VIEWS`, `SCENE=map`, `WEATHER`, …) → `tools/out/` |
| Model sheets             | `npx vitest run --config vitest.tools.config.ts tools/models.preview.ts` → `tools/out/model-*.png`                                        |
| Effects sandbox headless | `npx vitest run --config vitest.tools.config.ts tools/effects.preview.ts` → `tools/out/effects/`                                          |

On Windows set environment variables in PowerShell on their own line: `$env:SEED = "4"; npm run maps`.

## The demo

`npm run dev` opens the start screen over the world map.

1. **Generate.** Type a seed and press Generate. The planet, its graph, the eroded terrain and the aligned roads build in a few phases behind a progress screen (about a minute the first time; the world is then cached in IndexedDB and loads in seconds).
2. **Pick a spot.** Click the map. Zoom with the wheel, drag to pan, right-drag to tilt. The start screen shows the coordinates; choose the time of day and the weather.
3. **Walk here.** The world view opens behind a blocky walker standing on the ground.

Controls:

| Mode              | Keys                                                                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Walk              | `W A S D` move, mouse looks (click the view to capture the mouse, `Esc` frees it), `Shift` runs, wheel zooms the camera, `V` switches to the free camera, `M` returns to the map                                                            |
| Fly (free camera) | `W A S D` move, `R` `F` climb and descend, `Q` `E` turn, drag to look, `Shift` moves five times faster, wheel zooms the view; the camera ranges from 2 m to 5,000 km, `V` drops the walker onto the ground under it, `M` returns to the map |
| Map               | drag pans, wheel zooms, right-drag tilts, click picks a spot, `Esc` clears the pick                                                                                                                                                         |

URL parameters: `?seed=`, `?gres=512|1024|2048` (the global grid), `?mode=map|walk|fly`, `?lat=&lon=` (degrees; with a mode other than map the walk starts there once the terrain exists), `?tod=` (local hour), `?weather=clear|fair|overcast|drizzle|rain|storm|snow|blizzard|fog|duststorm|live`, `?align=0` (skip the road alignment), `?dev` (the debug panel: world parameters, the clock and its rate, the map's look, lighting, the atmosphere, GPU self-tests, and `window.wanderglobe` for scripts).

Two more pages: `viewer.html` turns any model spec on a turntable (with a silhouette mode), and `effects.html` is the effects sandbox: toon smoke, fire, blasts, chimneys, a campfire, a dust wash and trails, with a stress scene.

## Layout

```
src/core/      units, float64 vectors, coordinates, the cube-sphere grid, seeded RNG, names, the calendar and the moon
src/world/     the generation pipeline: plates, provinces, lithology, detail, erosion (GPU), climate, biomes,
               drainage, rivers and channels, canopy, ground cover, zones, props, wonders; graph/ (settlements,
               roads, railways, bridges, ports, shipping routes, named features); settlements/ (planned towns);
               networks/ (roads and railways aligned on the eroded ground); edits/ (the one height function);
               weather/ (the synoptic weather model and its presets); the world store (IndexedDB)
src/render/    common/ (camera-relative placement, terrain tiles, rivers, the model builder), world/ (the world
               view: terrain, sky, water, clouds, precipitation, forests, ground cover, props, settlements,
               roads and bridges, lighting and shadows, post-processing, the stylized effects, the cameras),
               map/ (the illustrated globe: relief, biome fill, patterns, glyphs, labels, zoom bands),
               weather/ (the weather feed)
src/app/       the demo: start screen, walker and figure, debug panel, audio
src/sandbox/   the effects sandbox page; src/viewer/ the model viewer page
src/data/models/  the model specs (trees, ground cover, props, houses, industry, the bridge kit, the walker)
src/workers/   world generation, road alignment and settlement planning off the main thread
tests/         Vitest (Node, and tests/gpu/ on a real GPU through Dawn); tools/ offline previews → tools/out/
docs/          world-design.md, visual-style.md, extraction-notes.md
```

`CLAUDE.md` holds the conventions: SI units, float64 planet-centered coordinates, camera-relative rendering, deterministic named random streams, the one height function, the separation of world code from rendering, WebGPU only, static hosting.

## Hosting

The app is a static site. The GitHub Pages workflow (`.github/workflows/deploy.yml`) builds and deploys it under `/wanderglobe/` on every push to `main`; set the repository's Pages source to GitHub Actions.
