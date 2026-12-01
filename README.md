# Wanderglobe

Wanderglobe is a fantasy role-playing game in the tradition of theme-park MMOs, in which every world is generated from a seed: its continents and climates, its rivers and roads, its peoples and their history, its place names, zones and quests. The player starts in a cozy village and travels outward through a world that grows more dangerous with distance, toward a sundered god at its far end. Hundreds of simulated adventurers share that world and its timeline; the player can take over any adventurer of their faction and jump between them. The look is cartoony and charming, retro low-polygon and flat-shaded, with long sightlines, weather, clouds and a full day-night cycle carrying the mood. The design is in [docs/design.md](docs/design.md).

What exists today is the world: a deterministic planet generator (tectonic plates, erosion, climate and biomes, rivers that run downhill, forests, settlements with planned streets, roads and bridges, named geography, natural wonders, live weather) and a WebGPU renderer of it from standing height to orbit, plus an illustrated map of the whole globe. A small shell lets you generate a world, pick a spot on the map and walk there as a blocky figure. Everything is generated in code: no textures, no modeled assets, no server.

## Requirements

- A browser with WebGPU (Chrome or Edge 113+, Firefox with WebGPU on, Safari 18+). A software adapter cannot generate a world.
- Node 22.12 or later for the build and the tests. GPU tests run through Dawn's Node bindings where an adapter exists and skip otherwise.

## Running It

```
npm install
npm run dev        # http://localhost:5173/
npm test           # unit tests
npm run check      # type check, lint and tests
npm run build      # production build into dist/
npm run preview    # serve the build at http://localhost:4173/wanderglobe/
```

The offline previews (world maps, headless renders, model sheets) are listed in [CLAUDE.md](CLAUDE.md), Commands.

## The World Shell

`npm run dev` opens the start screen over the world map.

1. **Generate.** Type a seed and press Generate. The planet, its graph, the eroded terrain and the aligned roads build behind a progress screen (about a minute the first time; the world is then cached in the browser and loads in seconds). Cancel returns to the start screen and its saves.
2. **Pick a spot.** Click the map. Zoom with the wheel, drag to pan, right-drag to tilt. Choose the time of day and the weather.
3. **Walk here.** The world view opens behind a figure standing on the ground.
4. **Save.** `Ctrl S` while walking saves where you stand, the time and the weather; `M` returns to the map, where the start screen lists the saves to load or delete and names a new one. A save keeps the world's seed and parameters, not the world: clearing the world cache loses no save, and loading one regenerates its world when the cache is cold.

| Mode | Keys                                                                                                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Walk | `W A S D` move, mouse looks (click the view to capture the mouse, `Esc` frees it), `Shift` runs, wheel zooms, `V` free camera, `M` map, `Ctrl S` save                                |
| Fly  | `W A S D` move, `R` `F` climb and descend, `Q` `E` turn, drag to look, `Shift` five times faster, wheel zooms; from 2 m to 5,000 km; `V` drops the figure, `M` map                   |
| Map  | drag pans, wheel zooms, right-drag tilts, click picks a spot, `Esc` clears the pick                                                                                                  |
| Time | `[` `]` an hour back or forward, with `Shift` a day, with `Ctrl` a month; `,` `.` slow or speed the clock (paused to 256×); in any mode; the help line shows the local date and time |

URL parameters: `?seed=`, `?mode=map|walk|fly`, `?lat=&lon=` (degrees), `?tod=` (local hour), `?weather=clear|fair|overcast|drizzle|rain|storm|snow|blizzard|fog|duststorm|live`, `?dev` (the debug panel), `?alignWorkers=n` (the size of the road alignment pool, for measuring; at most 8 by default). Two more pages: `viewer.html` turns any model spec on a turntable, and `effects.html` is the effects sandbox.

## Layout

```
src/core/     units, float64 vectors, coordinates, the cube-sphere grid, seeded RNG, names, the calendar
src/world/    the generation pipeline, the world graph, settlements, road alignment, terrain edits, weather, the world store
src/history/  the history simulation (phase 3; empty for now)
src/game/     the director, characters, combat and quests (phases 4–9; empty for now)
src/render/   the world view, the map, the model builder, the weather feed
src/app/      the shell: start screen, walker, debug panel, audio
src/data/     model specs (JSON)
src/workers/  world generation, road alignment and settlement planning off the main thread
tests/        Vitest; tests/gpu/ on a real GPU through Dawn
tools/        offline previews → tools/out/
docs/         design.md, world-design.md, visual-style.md, build-order.md, decision-log.md, proposals/, archive/
```

[CLAUDE.md](CLAUDE.md) is the working guide: the rules of the code base, the development process and how work is reviewed. [docs/build-order.md](docs/build-order.md) says what comes next.

## Hosting

The app is a static site. The GitHub Pages workflow (`.github/workflows/deploy.yml`) builds and deploys it under `/wanderglobe/` on every push to `main`; set the repository's Pages source to GitHub Actions.
