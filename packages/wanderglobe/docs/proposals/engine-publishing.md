# P-049: Publishing the engine to npm, and engine profiles

Status: in build order (WP-2.136 to WP-2.141)
Date: 2026-12-20
Origin: Niklas, 2026-12-20
Phase: before phase 3, directly after the engine–game split (P-047: WP-2.114, signed off 2026-12-20; its follow-ups WP-2.115 and WP-2.116)

Niklas named the path `docs/proposals/engine-publishing.md`; the proposal changes the engine, so it lives in the engine's `docs/proposals/` (D-681), and its file name breaks the folder's `P-nnn-slug.md` rule as P-047's does. The id is P-049 and the index lists it. Nothing in this proposal is built yet: it says what the packages will do. Decisions D-782 to D-797 record its parts, dated 2026-12-20.

## Question

Can a project in another repository use Wanderglobe? Today it cannot. The engine is a private workspace that ships TypeScript source written for Vite, and the game reaches into it by deep path. Niklas asked, on 2026-12-20, to prepare `packages/wanderglobe` for publishing to npm as `@<scope>/wanderglobe`, while apps inside this repository keep using it through the workspace; to stop when a dry run of the publish succeeds; and, before any of it is built, to write this proposal. The request has eight parts:

1. **Public API.** The package's `exports` define it; only documented entry points can be imported; nothing Nornir needs stays private.
2. **Build.** ESM with TypeScript declarations; shaders, textures and other runtime assets bundled, or exposed as package assets with documented loading.
3. **Command-line tool.** A `wanderglobe` CLI in the package: at least `wanderglobe bake --seed <seed> --profile <profile>` and a render or preview command, so any project can generate world data.
4. **Versioning.** Changesets, from 0.1.0; 0.x minor releases may break the API, and the README says so.
5. **Documentation.** `packages/wanderglobe/README.md` with installation, a minimal example (load a seed, place a camera, render), the world-query and edit APIs, profiles, and how to report a missing API as a GitHub issue.
6. **An example.** `examples/minimal-viewer` in the package, built only against the published entry points, to prove from outside that the API suffices.
7. **CI.** Build, type check, run the minimal example, and `npm publish --dry-run`.
8. **License.** An open-source license for the engine, proposed here, and every bundled third-party asset checked for redistribution in a published package, listed in `THIRD_PARTY.md`.

A ninth part is **engine profiles**: ground, air and sea. Consider three projects on the same seed. A walking game needs grass at the walker's feet, collision with tunnel walls and roads aligned to the centimeter. A sightseeing app on a griffin needs clouds to fly through and terrain that streams in ahead at fifty meters a second, and never draws a blade of grass. A sailing game needs waves, coasts seen from the water and the shipping lanes, and never enters a tunnel. All three must see the same mountains in the same places. The world stays identical across profiles; fine detail is generated lazily near the camera; the runtime budgets vary per profile; and domain modules (ground collision, air and clouds, sea and waves) are switched on per profile. Only the ground profile is built now, plus a minimal air profile that CI runs as a smoke test.

## What the code has today

**The manifest.** `packages/wanderglobe/package.json`: `"name": "wanderglobe"`, `private`, version 0.1.0, and an exports map onto TypeScript source with twelve entries: `contract`, `core`, `world`, `edits`, `render`, `dev`, `dev/viewer`, `dev/sandbox`, `reference`, `testing/*` (onto `tests/helpers/`), `internal/*.css` and `internal/*` (D-679). Dependencies: `three` `~0.187.0`, `lil-gui`, `opentype.js` 1.3.4, `@fontsource/eb-garamond` and `@fontsource/fira-sans`. The root package carries the same name (D-779). Nothing is built; Vite, Vitest and `tsc` read the source through the workspace link.

**What Nornir imports.** 161 import statements of the engine in 12 files, all but one through `internal/*`: 99 distinct modules and 133 (file, module) pairs, against the ceiling of 135 that `apps/nornir/tests/internalImports.test.ts` holds. `apps/nornir/src/app/main.ts` alone has 111. The one public import is `testing/weatherWorld`; Nornir imports none of `core`, `world` or `render` by its entry, though `core` re-exports everything Nornir takes from `core/*`.

| Engine area                              | Modules | Examples                                                                                                 |
| ---------------------------------------- | ------: | -------------------------------------------------------------------------------------------------------- |
| `core/`                                  |       8 | units, `Vec3d`, coordinates, calendar, tiles, rng, noise, cube grid: all already in `wanderglobe/core`   |
| `world/` assembly, the worker clients    |      25 | the pipeline, the global pass, the alignments and their berms, seams, settle blocks, the edits' exposure |
| weather and its sound                    |       6 | the presets, grid, frames, the standalone model, the climate, the weather's sound                        |
| `world/` facts and checks                |      14 | zones, names, rivers, settlement tiers, the GPU context and self-tests, world checks, the timings        |
| `render/common/`                         |      17 | the detail kernel's probes, the quadtree's defaults, the tile budget, the render scale, the governor     |
| `render/world/`, `render/map/`, the feed |      22 | the world scene, the cameras, the forest, grass, cover and city layers, the map scene and inset, fonts   |
| `dev/`, `reference/`                     |       7 | places, the bench's counters, the overlays, the atmosphere settings, the walker                          |

The table's lesson: `main.ts` assembles the world itself. It aligns the roads, derives the berms, traces and stores the seams, settles the blocks, lays the terraces and computes the cuttings' exposure, and it wires the debug panel to the kernels' internals. That is engine work in the game's shell, and it is why the shell needs 99 modules. A second game would have to copy it.

**Vite-only constructs in the shipped source.** `import.meta.glob` loads the model library (`src/render/common/models/library.ts`, over `src/data/models/**/*.json`) and the browser bench's paths; three `?url` imports load the label fonts from the `@fontsource` packages (`src/render/map/labels/fonts.ts`); six module workers start by `new Worker(new URL('…', import.meta.url), { type: 'module' })` (worldgen, alignment, city, paint, forest kit, material kit); the model viewer reads `import.meta.env.BASE_URL`. The WGSL kernels and the TSL shaders live in TypeScript as strings and node graphs, so there are no shader files to ship. Nothing under `src/` imports a `node:` module.

**Node.** The generator and the renderer run in Node through Dawn (`webgpu` 0.6.2, a dev dependency), but only inside Vitest: every tool is a `*.preview.ts` file whose work sits in an `it()`. `tools/browser.world.preview.ts` already writes a world the way the app stores it (a JSON record and a binary file of its arrays), the nearest thing to a bake; `tools/render.preview.ts` renders headless PNGs. Neither runs outside Vitest.

**Documentation, versioning, CI.** `packages/wanderglobe/README.md` describes the entries for a reader inside the repository; it has no installation, no example and no word on bundlers. No changelog, no release tooling. `.github/workflows/deploy.yml` type-checks, lints, tests and builds Nornir's site; it never builds or packs the engine.

**License and provenance.** The repository is public on GitHub (`nickelm/wanderglobe`, issues on) and has no license file, so by default nobody may reuse the code. No `THIRD_PARTY.md` exists: the request names one, and WP-2.141 creates it. `apps/nornir/assets/PROVENANCE.md`, which D-698 names, does not exist yet either, since Nornir loads no assets. Third-party material in the engine:

| Item                                                                         | License            | How it reaches a user today                             |
| ---------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------- |
| EB Garamond 500 italic, Fira Sans 500 and 600 (`.woff`, `@fontsource` 5.3.0) | OFL-1.1            | loaded from the npm packages at run time (`?url`)       |
| three.js 0.187                                                               | MIT                | npm dependency                                          |
| opentype.js 1.3.4, lil-gui 0.21                                              | MIT                | npm dependencies                                        |
| webgpu (Dawn's Node bindings) 0.6.2                                          | MIT                | dev dependency                                          |
| Ashima's permutation polynomial (`render/common/water/riverShading.ts`, 77)  | credited, unstated | three lines of WGSL credited to the webgl-noise lineage |
| Inigo Quilez's `sdStar5` (`render/map/overlays/mapOverlayLayer.ts`, 153)     | credited, unstated | a star's signed distance, credited in a comment         |
| Model specs, WGSL, palettes, names                                           | the project's own  | WP-1.2 rewrote the provenance notes                     |
| Concept paint-overs (`docs/art-references/concept/`)                         | image-model output | in the repository only; never served by the app         |

**Profiles.** None. The engine serves one viewer, a body on the ground, though its camera reaches orbit. Its budgets are scattered constants: `DEFAULT_LOD` (the quadtree), `DEFAULT_TILE_MEMORY_MIB` (the tile budget), the layers' ranges (tree meshes within 200 m, impostors to 2.6 km, buildings within 12 km, props within 8 km), the quality governor's steps. Layers switch off only through the benchmark's switches (`OFF=cover,trees`, `?benchOff=`). For the air there are the volumetric clouds, the weather's wind and the free camera; the flying mount is a later package (WP-2.23). For the sea there are the water's shading and the graph's ports and shipping routes; there are no waves, and the sea has no floor a body can stand on (`TODO.md`, _Known Gaps_).

**P-047's signs.** P-047, Section 6, and D-688 named four signs that the engine may leave as its own package: the internal surface at zero, the contract unchanged for some weeks, a README that covers every entry, and a second consumer. Today the surface stands at 133, the contract changed this week, the README covers part, and the second consumer is the reason for this request.

## Options

**A. Publish the workspace as it is.** Ship the TypeScript source with `internal/*`. Every consumer would need Vite, this repository's compiler options and its aliases, and all 99 deep modules would become API that a 0.x release still has to answer for. Rejected.

**B. Publish from this repository, built, after a surface pass** (recommended). The package is built from `packages/wanderglobe` into ESM with declarations; the workspace keeps reading source; the shell's deep imports go to zero first, through an engine-side façade, so the published surface is small and documented. The repository stays whole, as D-688 decided.

**C. Split the repository first.** `git filter-repo` the engine into its own repository, then publish. Two release cycles for one developer, and Niklas wants the history to stay together (D-688). Nothing the outside projects need requires a second repository; D-688's route stays open for later.

## Recommendation

Option B, in six packages (Section 10). Sections 1 to 8 answer the request's parts in order; Section 9 defines the profiles.

### 1. The public API

The exports map is the API (D-679); the published map lists only entries the README documents. The recommended published entries:

| Entry                                                   | Holds                                                                                                                                                                                                                                                               | Tier      | Status                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------- |
| `@<scope>/wanderglobe`                                  | The engine façade, `Engine`: the renderer with the post-`init()` backend check (Rule 7), a world opened from a seed or a file, the view and the map, the camera, the profile, the render loop                                                                       | stable    | new (WP-2.136)        |
| `/contract`                                             | The frozen data contract (D-680), unchanged                                                                                                                                                                                                                         | frozen    | exists                |
| `/core`                                                 | Units, `Vec3d`, coordinates, rng, the cube grid and tiles, noise, the calendar and the moon                                                                                                                                                                         | stable    | exists                |
| `/world`                                                | Building, opening and loading a world: `openWorld` (the assembly `main.ts` does today: the cache or the worker, the global pass, the alignments, berms, seams, settle blocks and terraces), `WorldgenClient`, `WorldStore`, the world file (Section 3), world facts | stable    | grows                 |
| `/edits`                                                | The edit stack, its six layers, the operators and the deformation brushes, unchanged                                                                                                                                                                                | stable    | exists                |
| `/render`                                               | `WorldScene` and its settings, `WorldMapScene`, the map inset, the cameras (observer, chase, orbit), placement (Rule 4), models, materials, shadows, lighting, the render scale and the governor                                                                    | stable    | grows                 |
| `/weather`                                              | The presets, the grid and frames, the standalone feed, the climate and the weather's sound                                                                                                                                                                          | stable    | new                   |
| `/profiles`                                             | `EngineProfile`, the built-in profiles, the module and budget types (Section 9); no renderer, so a headless tool can import it                                                                                                                                      | stable    | new (WP-2.138)        |
| `/reference`                                            | The reference body and the walker (D-683)                                                                                                                                                                                                                           | reference | exists                |
| `/dev`, `/dev/viewer`, `/dev/sandbox`, `/dev/style.css` | The explorer's tools: bench, places, overlays, atmosphere settings, the edits view, self-tests, the timing report, world checks; the model viewer and the effects sandbox                                                                                           | unstable  | grows                 |
| `/testing`                                              | The synthetic fixtures of `tests/helpers/` (they import nothing of Vitest)                                                                                                                                                                                          | unstable  | exists as `testing/*` |

`internal/*` is not published; it goes before the first publish (D-788). The tiers say what breaks first: the contract changes only with Niklas's approval (D-680); stable entries break only in a minor release; unstable entries may change in any release. A surface test, the contract test's surface snapshot extended to every entry, lists each entry's export names, so an addition or a removal shows in review.

**Nornir's 99 modules, by destination.** The rule: a game should not need to know a module exists.

- **`core/*`** (8): already in `/core`; the imports change, nothing else.
- **The world's assembly** (25: the pipeline, the global pass, the coarse pass, the world build, the alignments and their pool, berms, seams, settle blocks, fine ground, the tile heights, the tunnels, the organic roads, the river crossings, the tile synthesis, the edits' types, frame and exposure, the farmland, the worker clients): moves into the engine behind `/world`'s `openWorld`. Nornir stops calling them.
- **Weather** (6: presets, grid, frame, standalone, climate, the sound): `/weather`; the weather feed, a render module, stays with `/render`.
- **The scene's parts** (the observer, chase and orbit cameras, the stations, the world and map scenes, the inset, the render scale, the governor, WebGPU support, the build scheduler, the globe mesh, object shadows): `/render`.
- **What the debug panel tweaks** (the grass, cover, forest, impostor, city and infra layers' settings; the detail kernel's probes, the quadtree's defaults, the tile budget, the settle kernel, tile view modes, the furlong table, the river tables, the zone look, soft forms, material paint, fonts and atlases, the map's path and infra models, the saga study): become a typed `settings` object on `WorldScene`, and the budgets of the profile (Section 9); the few the explorer needs whole go to `/dev`.
- **Checks and diagnostics** (world checks, the deformation stress samples, the edits' checks, the timing report, the GPU self-tests): `/dev`. World facts a game plans with (zones, names, rivers, settlement tiers, landform sites, the final relief) go to `/world` or, where the graph already carries them, stay with `/contract`.
- **`dev/*`, `reference/walker`**: their entries exist; the imports change.

The exact allocation is WP-2.136's work. When it is done, `internalImports.test.ts` asserts zero and then goes with the entry.

**The name.** The workspace package takes the published name, `@<scope>/wanderglobe`, so Nornir, the example and an outside project write the same specifiers. Nornir's imports, the lint rules, `tests/layering.test.ts` and `CLAUDE.md` follow by a codemod, as WP-2.114's `scripts/split/codemod.mjs` did; D-779's two packages of one name become two names. The scope itself is open (D-789).

### 2. The build

- **ESM only**, ES2022, `"type": "module"`. Every browser with WebGPU runs it.
- **JavaScript** from a bundler in library mode with one output module per source module, so a consumer's bundler shakes what it does not use and the profiles' modules load as separate chunks (Section 9). Dependencies stay external: nothing third-party is copied into `dist/` but the three fonts.
- **Declarations** from `tsc --emitDeclarationOnly` with declaration maps, under each entry's `types` condition.
- **Shaders**: the WGSL and TSL are code and ship as code. Nothing to load.
- **Model specs** (94 JSON files): `import.meta.glob` gives way to a generated index module (`src/data/models/index.generated.ts`, written by a script; a test fails if it drifts from the folder), which Vite, Node and every bundler read alike.
- **Fonts**: the three `.woff` files are copied into the package's `assets/fonts/` with their license and loaded by `new URL('../assets/fonts/…', import.meta.url)`; Node reads the same files by `fileURLToPath`. Vite, webpack 5, Rollup with its URL plugin, Parcel 2 and plain browser modules all resolve that pattern.
- **Workers**: each of the six is emitted as its own module and started by `new Worker(new URL('./….worker.js', import.meta.url), { type: 'module' })`, the pattern Rule 8 already prescribes.
- **An asset base for the rest**: `setAssetBase(url)` covers hosts whose bundler does not follow `new URL(…, import.meta.url)` (a CDN, a sandboxed frame): the fonts and workers then load from `<base>/assets/` and `<base>/workers/`, which the host copies from the package. The README documents both ways.
- **`import.meta.env`** leaves the shipped code; the viewer takes its base path as a parameter.
- **Conditions**: each entry maps `"wanderglobe:source"` to the TypeScript source, `"types"` to the declaration and `"default"` to the JavaScript. Nornir's Vite and Vitest configs add the condition to `resolve.conditions` and its `tsconfig` to `customConditions`, so the workspace keeps reading source with no build step between the workspaces, as today; a consumer from npm never sets the condition and gets JavaScript.
- **`files`**: `dist/`, `assets/`, `README.md`, `LICENSE`, `THIRD_PARTY.md`, `CHANGELOG.md`. Never `src/`, `tests/`, `tools/`, `docs/` or `examples/`. A test runs `npm pack --dry-run --json` and fails on any path outside this list, which also keeps the concept paint-overs and the tools' outputs out of the tarball.
- **`sideEffects`**: false, but the CSS and the workers.
- **Node**: `engines` from 22.12, as the root. `contract`, `core`, `profiles` and the world file's reader import in Node without a GPU; generating or rendering needs a WebGPU device: a browser, or Dawn through the optional `webgpu` dependency (D-791).

One point to verify in WP-2.137: whether Vite 8's library mode keeps the workers and the fonts as separate files or inlines them. If it inlines them, a small Rolldown configuration does the same job (D-790).

### 3. The command-line tool

The package's `bin` maps `wanderglobe` to `dist/cli/wanderglobe.js`. It parses its arguments with `node:util`'s `parseArgs` (no new dependency) and runs on Dawn.

| Command                                                                                                                                                                                          | Does                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wanderglobe bake --seed <seed> --profile <ground\|air> [--out <dir>] [--gres 512] [--no-align] [--start <lat,lon>]`                                                                             | Generates the world and writes `world-<seed>-<profile>.wgworld`: the world record and the profile's caches (Section 9)                                  |
| `wanderglobe preview (--seed <seed> \| --world <file>) [--profile] [--view globe\|map\|vista] [--at <lat,lon,height>] [--look <heading,pitch>] [--hour <h>] [--size <w>x<h>] [--out <file.png>]` | Renders a PNG headlessly: `globe` from orbit, `map` through the world map, `vista` from a point; from `--world` it loads the file instead of generating |
| `wanderglobe info <file>`                                                                                                                                                                        | Prints a world file's header: format, generator version, seed, parameters, profile, digests                                                             |

**The world file** (D-795): one file, a magic number and a JSON header, then binary chunks. The header names the format version, `GENERATOR_VERSION`, the planet parameters, the seed, the profile and the digests of the shared record. The record is what the browser's cache already stores (`StoredWorld`: the tectonic world, the graph, the global pass, the alignments, the seams), so `loadWorldFile` in `/world` can fill the cache and the app or any game opens the world without generating it. A file from another generator version is refused with a message saying so; the seed regenerates.

**Where the code comes from.** The CLI does not run Vitest. WP-2.139 factors the tools' reusable parts (`previewWorld`'s disk cache, the PNG writer, the headless render harness of `tools/render.preview.ts`, the world writer of `tools/browser.world.preview.ts`) into `src/node/`, which lint keeps out of every browser entry; the tools then call the same code, so tools and CLI cannot drift.

**Without a GPU** the CLI stops with a message naming the remedies: a GPU driver, or on Linux Mesa's software driver (`mesa-vulkan-drivers`, lavapipe), slow but sufficient.

**Determinism.** The same seed and package version write the same bytes on every machine (Rule 5); a test bakes seed 7 twice and compares, and the shared record's digests match the contract's (D-680).

### 4. Versioning

Changesets at the root (`@changesets/cli` as a dev dependency, `.changeset/config.json` with `baseBranch: "main"` and `access: "public"`); the private root and Nornir are never versioned. The first release is the manifest's present version, **0.1.0**. The README states the policy:

- In 0.x a **minor** release may break the API; a **patch** release never does, except in the unstable entries (`/dev`, `/testing`).
- A change to `GENERATOR_VERSION` is a minor release at least, since the same seed then gives a different world; its changeset says so.
- A change to the contract's types, surface or digests needs Niklas's approval (D-680) and is a minor release.
- 1.0 is a later decision, taken against P-047's signs.

Each package that changes the published surface adds a changeset on its branch; `changeset version` runs at sign-off, when the branch merges into `main` (D-051). The Changesets bot's "Version Packages" pull request is not used, since the project takes no pull requests unless Niklas asks.

### 5. Documentation

`packages/wanderglobe/README.md` is rewritten for a reader outside the repository:

1. **What it is**: a seeded planet and its renderer; what it is not (no game rules).
2. **Install**: `npm install @<scope>/wanderglobe three`; a browser with WebGPU; Node 22.12 or later for the CLI, with a GPU or lavapipe.
3. **Quick start**: the minimal example, the same code as `examples/minimal-viewer` (a test keeps the two equal).
4. **Concepts**: seed and generator version (the same seed gives the same world only at the same `GENERATOR_VERSION`), SI units and planet-centered coordinates (Rules 1 to 3), camera-relative placement (Rule 4).
5. **World queries**: the graph, `HeightService`, `LayeredGround`, `lineOfSight`; `WorldQuery` and `KinematicBody` when WP-2.118 and WP-2.115 land.
6. **Edits**: the edit stack's six layers, the operators, the brushes, protection last (Rule 12).
7. **Profiles**: Section 9 for a user.
8. **The CLI**.
9. **Assets and bundlers**: the `new URL` pattern, `setAssetBase`.
10. **Entry points and tiers**: the table of Section 1.
11. **Versioning**: Section 4.
12. **Missing an API?**: below.
13. **License and third parties.**
14. **Inside this repository**: the source condition and the workspace, for contributors.

The quick start, as a target (names settle in WP-2.136):

```ts
import { Engine, profiles } from '@<scope>/wanderglobe';
import { DEG } from '@<scope>/wanderglobe/core';

const engine = await Engine.create({
  canvas: document.querySelector('canvas')!,
  profile: profiles.ground,
});
await engine.openWorld({ seed: 1983 }); // from the browser's cache, or generated in a worker
engine.camera.place(
  { lat: 47.2 * DEG, lon: 11.4 * DEG, height: 1.7 },
  { heading: 90 * DEG, pitch: -4 * DEG },
);
engine.start();
```

**Missing APIs.** A GitHub issue form, `.github/ISSUE_TEMPLATE/missing-api.yml`, asks for what the reporter is building, the entry they looked in, the deep module they would have imported if they read the source, a minimal snippet and their workaround, and labels the issue `api`. The README links it. The repository is public with issues on, so the form works the day it lands. An issue becomes a proposal or a package by the usual process; Niklas decides.

### 6. `examples/minimal-viewer`

`packages/wanderglobe/examples/minimal-viewer/`: `package.json` (private, depending on `@<scope>/wanderglobe` at `^0.1.0`), `index.html`, `main.ts` (the quick start, about 30 lines), `scene.ts` (opening the world, placing the camera and drawing a frame, shared with the headless run), `headless.mjs` (one frame through Dawn to a PNG), `vite.config.ts` and a strict `tsconfig.json` with no paths and no custom conditions. The folder lies outside the workspaces' globs (`packages/*`, `apps/*` match one level), so npm never links it to the source, and `files` keeps it out of the tarball. CI installs the packed tarball into it with `npm install --no-save <tarball>`; a deep import, or a name the package does not export, then fails to resolve. That is the proof the request asks for: the example compiles and runs against exactly what an outside project receives.

### 7. CI

A `package` job in `deploy.yml`, on every branch; it never publishes and the deploy does not wait for it, but a red job makes the branch red, and a package is handed over only green.

1. `npm ci`; build the engine; `npm pack` into a temporary folder.
2. Check the tarball's file list against the allowlist (Section 2).
3. Install lavapipe (`sudo apt-get install -y mesa-vulkan-drivers`), so Dawn finds an adapter.
4. The example: install the tarball, type-check, build, and run `headless.mjs`; the frame must not be blank.
5. The CLI from the tarball, in a temporary project: `wanderglobe bake --seed 7 --profile air --gres 64 --no-align` and the same with `--profile ground`; the shared record's digests must be equal (Section 9); `wanderglobe preview --world … --profile air --view vista --size 320x180`, not blank. This is the air profile's smoke test.
6. `npm publish --dry-run` in `packages/wanderglobe`.
7. Upload the frames and the tarball's listing as the run's artifacts.

Lavapipe on GitHub's runners is unproven here; if step 4 or 5 proves unreliable, the build and type check of the example stay blocking and the frames become a local check until fixed (D-796). A Chromium run of the example over lavapipe (`tools/browser/launch.mjs`) can join later as a non-blocking step; on this machine Chromium chose its own software adapter and the smoke test failed before the split as after it.

**Publishing, later.** Not built by these packages: a manual `workflow_dispatch` job on `main` with npm's trusted publishing (OIDC, no stored token) and provenance, or the first release by hand. Either waits for Niklas's word after WP-2.141's sign-off.

### 8. License and third-party content

**MIT for the engine** (recommended, D-792). three.js, on which the engine stands, is MIT, as are most WebGPU and npm libraries a consumer already uses, so one short license covers the whole stack in a consumer's review. It lets any game use the engine, commercial games included, which is the request's aim. The alternatives:

- **Apache-2.0**: an explicit patent grant and a `NOTICE` mechanism; longer, and a patent grant matters little for a project of one author.
- **MPL-2.0**: changes to the engine's own files must stay open, while games built on it stay free; less common among npm packages, and it asks a consumer's lawyer for more attention.
- **GPL or AGPL**: would keep closed games from using the engine at all; against the request's aim.

The license goes in `packages/wanderglobe/LICENSE` and in the package. Nornir's license is a separate question, unaffected: the copyright holder licenses the game separately. The root README says which license covers which folder. Before the first publish, the copyright holder confirms the right to license the code (an employer's or a funder's rules on software can matter); this proposal cannot check that.

**Third-party content** (D-793). `packages/wanderglobe/THIRD_PARTY.md`, shipped in the package:

- **The three fonts**, bundled in `assets/fonts/`: OFL-1.1 lets fonts be bundled and redistributed with software on two conditions, that their copyright notices and the license travel with them and that they are not sold on their own. `THIRD_PARTY.md` gives each font's copyright line, taken from its package's license file, and the OFL's full text sits beside the files.
- **The two credited snippets**: WP-2.141 confirms the license of each source (webgl-noise's permutation polynomial; the star's distance function) and either carries its notice or replaces the snippet with the project's own.
- **The npm dependencies** (three, opentype.js, lil-gui, the optional webgpu): installed by npm under their own licenses, not bundled; listed for information.
- **What never ships**: the concept paint-overs and art references, the renders, `tools/out/`; the pack allowlist enforces it. Nornir's CC0 assets are Nornir's, listed in its `PROVENANCE.md`, and never enter the engine's package.

### 9. Engine profiles

**The idea.** A profile names the kind of viewer the engine serves and sets three things: which domain modules run, the runtime budgets, and a few defaults (the camera's rig, where to prefetch). It never sets what the world is. The principle in one line: a profile changes when and how much is computed, never what.

**Three tiers of data.**

1. **The world record**, `W(seed, version)`: the coarse fields, the global pass, the graph, the alignments and the seams. Global, computed eagerly, stored in the cache or a world file. The same for every profile by construction: no stage of the generator takes a profile as input.
2. **Local detail**, `D(W, place, level)`: the tiles, the edit stack's bakes per level-6 tile, the settlement plans, the forest and cover instances, the ground paint. Pure functions of the world record and a place, generated lazily near the camera, cached and evicted. A profile chooses which kinds of detail are computed (its modules) and how far and how fine (its budgets); it never changes a value. The same tile at the same level is bit-equal under every profile.
3. **Runtime state**: the camera, the world time, the weather's state, the governor's step. Shared.

**Three invariants**, each with its check:

| Invariant                                                                                                      | Check                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1. The world record does not depend on the profile                                                            | the contract's digests, and a world file's shared record baked under each profile, are equal; lint forbids `core` and `world` to import `profiles` |
| I2. Local detail differs between profiles only in reach, resolution caps and timing, never in value            | a test synthesizes the same tiles and instances under ground and air and compares them bit for bit                                                 |
| I3. A module's queries answer the same in every profile that includes it; a module that is off answers nothing | the module's tests run under each profile that includes it; a query on a module that is off is a typed absence, not a fallback                     |

**Domain modules.** A shared core always runs: the world record, the one height function with its edit stack and the layered ground's queries (Rule 12; the contract holds them, so no profile may switch them off), the terrain's quadtree and tiles, the sky, sun and atmosphere, the weather model, the map, the settlements and forests at range. The modules add to it:

| Module | Holds                                                                                                                                                                                                                     | Ground | Air         | Sea |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------- | --- |
| ground | the tunnels' interiors drawn and lit, `KinematicBody` (WP-2.115) and collision as it arrives, the near cover and grass, the ground paint's finest bands, props, the reference walker                                      | on     | off         | off |
| air    | clouds as a medium to fly through (density along a path), the wind at altitude from the weather's wind, prefetch along the velocity, later a body that flies and reports its clearance and the clouds it enters (WP-2.23) | off    | on, minimal | off |
| sea    | the sea state (waves as a deterministic function of the weather's wind and the world time), the water surface for floating bodies, the sea floor, surf on the coasts, the shipping routes and ports read from the graph   | off    | off         | on  |

A module that is off costs nothing: its code is a separate chunk that is never imported, its workers never start, its GPU buffers are never allocated. The flying and sailing rules stay the game's, as Nornir's character rules do beside `KinematicBody` (D-683): the engine reports where a body is and what it touches; the game decides what it means.

**Budgets per profile.** The figures to tune in WP-2.138; the ground column is today's engine, unchanged.

| Budget                 | Ground (today)                  | Air (minimal)                               | Sea (later)                       |
| ---------------------- | ------------------------------- | ------------------------------------------- | --------------------------------- |
| Eye height             | from 1.7 m                      | from 150 m                                  | from 2 m over the water           |
| Deepest tile level     | `DEFAULT_LOD`, render detail 12 | a cap a few levels coarser                  | full on the coasts, coarse inland |
| Tile memory            | `DEFAULT_TILE_MEMORY_MIB`       | more, spent toward the horizon              | as ground                         |
| Prefetch               | around the body                 | along the velocity, seconds of travel ahead | along the course                  |
| Tree meshes, impostors | 200 m, 2.6 km                   | none, impostors and the canopy shell only   | none, impostors on the coasts     |
| Cover, grass, props    | on, props within 8 km           | off                                         | off                               |
| Clouds                 | the governor's steps            | the governor's steps, volumetrics first     | the governor's steps              |

**Switching at run time.** A game switches profiles when the player mounts a griffin or boards a ship (Pillar 5's travel by foot, mount, griffin and ship). The engine changes the budgets, loads or unloads modules, and keeps the world record and every cached piece of detail the new budgets still want, since by I2 its values are the same. Nothing regenerates. A game may also define its own profile from the built-in modules, such as a mounted ground profile that prefetches farther.

**What a profile changes in a bake.** The world record is the same in every bake of a seed (I1). The profile adds its name, its budgets as the loader's defaults, and optional caches of local detail suited to it: for ground, the edit bakes and finest tiles around `--start`; for air, the coarse tile levels of the whole globe. A cache is only a cache: the loader checks its digest and may drop it, and its values are what the runtime would compute.

**Laziness and its limit.** Some of the world record is costly (seed 1983's alignment took 96 s on the G14 at generator 34) and an air or sea profile could in principle compute it region by region. That is allowed only where the regional result is proven equal to the eager one; until then, every profile computes the whole record. This proposal makes nothing lazy that is eager today.

**What is built now** (WP-2.138, D-794):

- The `EngineProfile` type, the module registry and the budget object, gathering today's scattered constants.
- **Ground**: today's engine as a profile. Its headless renders are byte-identical to before the package.
- **Air, minimal**: the shared core with the ground module off and budgets for altitude; no air module code beyond what exists (the clouds and the wind as today). Its purpose is to keep the module boundary honest: a second profile from the first day forces every ground-only piece behind the switch, as a second consumer keeps an API honest. CI bakes and previews under it (Section 7).
- **Sea**: named and specified here, with no code. Its first package comes with the water discussion (WP-2.65 and the rivers' rework), P-008 (sea crossings) and the known gap of water that is walked on.

The bench's layer switches (`OFF=`, `?benchOff=`) become profile overrides, so the benchmark measures a profile and its variations through one mechanism.

### 10. The packages

| Package  | Subject                                                 | Done when, in brief                                                                                                      |
| -------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| WP-2.136 | The published surface: the façade and no internal entry | Nornir imports nothing under `internal/*`; the app and its renders unchanged; the surface test covers every entry        |
| WP-2.137 | The build: ESM, declarations and the assets             | `npm pack` matches the allowlist; a scratch project imports every entry from the tarball; the workspace unchanged        |
| WP-2.138 | Engine profiles: ground and a minimal air               | ground renders byte-identical; air renders from 2 km; the world's digests equal under both; no ground chunk loads in air |
| WP-2.139 | The CLI: `bake`, `preview`, `info`, and the world file  | bakes under both profiles share the record; the app opens a baked file; the CLI runs from the tarball on lavapipe        |
| WP-2.140 | The README and `examples/minimal-viewer`                | the example, from the tarball, type-checks, builds and draws a frame; the README's quick start is the example's code     |
| WP-2.141 | License, third parties, Changesets and the CI dry run   | CI's `package` job is green with `npm publish --dry-run`; nothing is published                                           |

WP-2.142 is reserved as a spare. `docs/build-order.md` holds each package's scope, files and _done when_. They follow WP-2.116 in the build order, as Niklas asked: directly after the split, which they depend on. Whether they run before the gameplay slice's packages (WP-2.118 on) is D-797; the recommendation is yes, so the slice's engine pieces (`WorldQuery`, `WorldEvents`, collision, the `EntityLayer`) land in a built package under the surface test, and the first real publish (0.1.0) waits for Niklas's word, possibly until those pieces are in.

## Open questions

Each had an open entry in `docs/decision-log.md` with a recommendation; all were accepted on 2026-12-20 (Decision, below).

1. **How the internal surface ends** (D-788). Recommended: to zero before the first publish, through `Engine` and `openWorld`, rather than a workspace-only entry that lingers.
2. **The scope** (D-789). Recommended: `@nickelm`, the repository's owner on GitHub, so the name says where the source and the issues are; an npm organization can follow, and at 0.x a rename is cheap. Niklas confirms the npm account.
3. **The build's mechanics** (D-790): the source condition for the workspace, the assets as files beside the code, the generated model index, `setAssetBase`.
4. **Dependencies** (D-791): three.js as a peer dependency at `~0.187.0`, since a consumer's scene and the engine's must share one three.js; `webgpu` optional, for the CLI; lil-gui a dependency while `/dev` ships; opentype.js a dependency; the fonts copied in.
5. **The license** (D-792): MIT.
6. **Third-party content** (D-793): as Section 8.
7. **The profiles' interface** (D-794): profiles as data, modules as lazily imported chunks, budgets as one object, switching at run time, the minimal air profile's content.
8. **The world file** (D-795) and what a profile changes in a bake.
9. **CI** (D-796): the `package` job on lavapipe, with its fallback; publishing later by trusted publishing.
10. **The run order** (D-797): before the slice.

D-798 and D-799 are spares.

## Decision

Niklas decided on 2026-12-20, in the request: the engine is prepared for publishing to npm as `@<scope>/wanderglobe`, apps in this repository keep the workspace, and nothing is published until a dry run succeeds (D-782); the published API is the exports map's documented entries, Nornir's needs included, built as ESM with declarations and documented asset loading (D-783); engine profiles as Section 9 states them, with only the ground profile and a minimal air profile built now (D-784); the CLI with `bake` and a preview command (D-785); Changesets from 0.1.0, with 0.x minor releases free to break the API (D-786); the README, the minimal viewer, the CI with its dry run, and an open-source license with the third-party content checked (D-787). The packages join the build order directly after the split. The choices left open, D-788 to D-797, were accepted as recommended the same day (Niklas: "Accept and merge"): the internal surface goes to zero through `Engine` and `openWorld`; the scope is `@nickelm`, the workspace taking the name `@nickelm/wanderglobe`, with the npm account to be confirmed before the first publish; MIT for the engine, with the copyright holder's confirmation of the right to license it before the first publish; and the packages run before the gameplay slice.
