# P-046: The art convergence loop

Status: in build order (WP-2.110)
Date: 2026-12-14
Origin: Niklas, 2026-12-14, after the first 66 Gemini paint-overs of the biome reference shots
Phase: 2 (a parallel track that runs alongside phase 3)

## Question

The biome reference shots (`docs/art-references/biome-shots.json`) now have concept paint-overs (`docs/art-references/concept/`). How can an autonomous agent move the rendered biomes toward the accepted concepts, change by change and for weeks, while a Claude Code session builds phase 3? The loop must keep the 60 fps budget and the terrain's invariants, stay out of phase 3's code, and take as little of Niklas's time as possible. It should run on an open model served on the university's GPU cluster through OpenCode, with a second Claude Code session as the fallback.

## What the code has today

- **The shots.** `tools/biomeShots.preview.ts` lays out 44 shots, a vista and a walk for each of 22 biomes of seed 1983, with pose, day, time and weather fixed in the JSON. `node tools/biomeShots.capture.mjs [ids]` renders them at 2560 × 1080 through `tools/render.preview.ts` (`VIEWS=biomeshots`). On lavapipe a shot takes 143 to 484 s, 266 s on average, so the whole set takes about 3.3 hours; on a GPU it takes a small fraction of that. The renders are not committed (`.gitignore`); the JSON and the capture script reproduce them.
- **The concepts.** `docs/art-references/concept/index.json` lists 66 paint-overs: 30 strict, 15 dressed, 16 biome and 5 scar. All are `candidate`; none is accepted yet. `tools/concept.import.mjs` files new ones and `docs/art-references/gemini-prompts.md` holds the prompts. Two traits matter for the loop:
  - **Frames drift.** Some concepts come back at another size (`ice-sheet-walk--strict--1.webp` is 2560 × 1097).
  - **Strict concepts add detail.** Even a strict concept paints in strokes and small details the prompt forbade.
  - **Consequence.** A concept is a target for color, value and air. It is never a target pixel by pixel.
- **The style.** `docs/design.md`, Section 3, and P-037 (the painted saga) set the look: one real sun, colored shadows, strong aerial perspective in planes, a soft glow, painted clumps and a color script per zone. The originality rules come from the tone rules and Rule 15 of `CLAUDE.md`: invented, never copied, no resemblance to an existing game. No terrain brush strokes (D-327). The color script itself (WP-2.57) is not built; `src/render/common/zoneLook.ts` carries the zones' looks today.
- **The checks.**
  - The full suite: `npm run check` runs the type check, lint and the unit tests. The tests include the vocabulary scrub, the layering rules, river invariants, the edit stack, and determinism tests for the graph, geology, the forest layer, the canopy and more. The GPU tests (`tests/gpu/`) run through Dawn.
  - The terrain benchmark: `tools/terrainBench.preview.ts` flies the paths of `tools/bench/paths/` (walk, glide, gorge, summit, ramble, saga, tunnel, ground, the G12 variants). `CHECKS=1` adds the image checks of `tools/bench/imageChecks.ts`: coplanarity, cracks (seam gaps) and pops.
  - The edits report: `tools/edits.report.preview.ts` measures spikes, continuity and material against the unedited ground (`src/world/edits/checks.ts`, WP-2.91).
  - Grades: the road profile's grade limits live in the road classes (WP-2.93) and their tests. The folding check arrives with WP-2.101.
  - The browser: `npm run bench` flies the same paths in Chromium. Niklas's G14 at 2880 × 1800 is the reference (D-134, D-289): GPU p50 at most 14 ms, p95 at most 16.7 ms on every path; 30 fps over forest on the integrated GPU is the floor.
- **The renderer.** WebGPU only (Rule 7), so the loop's headless renders run on Dawn's Node bindings, not WebGL. On a machine without a GPU, lavapipe stands in, slowly; its timings spread by about 17% between identical runs (P-037), so they cannot gate performance.
- **The planning interface.** Phase 3 reads the world through `src/world/graph/` and the one height function in `src/world/edits/` (Rule 9, Rule 6, lint-enforced). `WorldGraphInput` carries height, biome, discharge, lake depth, receivers and uplift; `WorldGraph` carries nodes, settlements, habitability, roads, tracks, paths, mills, bridges, crossings, routes, urban extents, features, lanes, straits, salt flats and wonders. Geology is not in the graph yet.
- **The process.** One package is in flight at a time, phases run in order, and every change waits for Niklas's sign-off (`CLAUDE.md`, D-051). Nothing yet lets a second, autonomous line of work run beside the main one.

## Options

**Who runs the loop.**

- **(a) A second Claude Code session.** The best tool use and the house style it already knows; its cost scales with the hours it runs.
- **(b) OpenCode with GLM-5.3 on the university cluster.** Free at the margin on hardware the university already has, and runs for weeks. Weaker and less tested on this code base; needs a serving stack and a sandbox.
- **(c) Both, behind one agent-agnostic contract.** All state lives in the repository (queue, journal, taste record, gates), and a runner is a replaceable part.

**What the loop may change.**

- **(a) Tuning only:** grades, fog, sky, shadows, glow, tints. Safe, measurable from strict pairs, and cheap in review.
- **(b) Tuning and content:** new vegetation, ground cover, landforms and materials. Content is where the largest gaps to the concepts lie (the tropical kit, dunes, arches). It also costs the most and touches the world layer.
- **(c) Tuning on its own authority; content drafted by the loop and started only after Niklas approves it.**

**How a change is accepted.**

- **(a) By the metrics:** fast, but gameable, since an agent can move a number without moving the look.
- **(b) By Niklas's review alone:** the only judge of taste, but slow without help.
- **(c) By review, with metrics as advice and hard gates that reject failures automatically.** Niklas only ever sees changes that keep the frame rate and the ground intact.

## Recommendation

(c) in each case, as Niklas specified on 2026-12-14. The loop is a parallel track, WP-2.110, in four parts:

- **WP-2.110a, the loop's infrastructure.** Built by a supervised Claude Code session and signed off like any package. The loop never builds its own gates.
- **WP-2.110b, the pilot week.**
- **WP-2.110c, the continuing loop.** Runs if the pilot earns it.
- **WP-2.110d, the frozen data contract with phase 3.** Built before phase 3 opens.

The sections below specify it.

### 1. Inputs

- **The shots.** `docs/art-references/biome-shots.json` and `tools/biomeShots.capture.mjs`, at the shots' fixed day, time and weather. The renders are reproduced in each worktree and never committed. WP-2.110a extends the capture so each shot also writes:
  - its linear depth, for the depth bands;
  - a sky mask;
  - the frame's parameters.

  The still image and its metrics then come from the same run.

- **The concepts.** Only entries of `docs/art-references/concept/index.json` with `status: accepted`, by variant:
  - **strict** concepts feed tuning tasks;
  - **dressed** and **biome** concepts feed drafts of content tasks;
  - **scar** concepts feed nothing until the scars exist (P-031.3, phase 4).

  If a shot has several accepted concepts of one variant, the newest wins, unless Niklas pins another in the entry's notes.

- **Alignment.** Before a concept serves as a target, WP-2.110a's alignment step checks that its frame matches the render. It scales a concept of another size to 2560 × 1080 and compares the horizon and the edge maps. A concept that fails stays usable for review sheets but gives no metrics, and the journal says so.
- **The style.** `docs/design.md`, Section 3, P-037 and `docs/visual-style.md`, with the originality rules: no reference images from existing games in the loop's context, no names of games, studios or artists in its prompts or notes, and no copying of a concept's incidental details (brushwork on the terrain stays out, D-327). The loop's instructions (`docs/art-loop/LOOP.md`) quote these rules in full, since a weaker model will not infer them.

### 2. The task queue

`docs/art-loop/queue.json`, committed, holds small, well-specified tasks. Each task has:

- `id` (`T-nnn`, the loop's own sequence, not the repository's `D` or `WP` ids) and `kind` (`tuning` or `content`);
- `goal`, one paragraph;
- `shots`: the shots it targets;
- `concepts`: the concept files it uses;
- `paths`: the files it may change, a subset of Section 5's lists;
- `acceptance`: the criteria Niklas will judge, in words, with the metrics to watch;
- `budget`: iterations and GPU hours;
- `status`: `draft`, `approved`, `in-progress`, `in-review`, `merged`, `rejected`, `blocked` or `parked`;
- `history`: the journal entries and branches it produced.

**Tuning tasks** come from strict pairs. Examples:

- color grades fitted per biome and per depth band, for example a 3D LUT or a split-toning curve per band;
- the fog's density and its aerial-perspective curve;
- the sky's gradient near the horizon and toward the sun;
- the shadow side's lift and tint;
- the sun's glow;
- tints by slope and curvature;
- the bloom.

The loop may draft, approve and run these itself, within Section 5's tuning paths. Where WP-2.57's color script exists, a tuning result lands as the color script's defaults per biome; until then it lands as a table per biome that WP-2.57 takes over.

**Content tasks** come from dressed and biome pairs. Examples:

- the tropical tree kit (P-045, parked: a content task would revive it through Niklas);
- dune relief;
- reed beds;
- stilt roots;
- materials for faceted rock.

The loop may draft them with status `draft`, a sketch of the work, its paths and its budgets. They start only once Niklas sets `approved`. A content task that would change the world layer or `GENERATOR_VERSION` says so in its draft (Section 5).

The queue holds a `locks` list: the paths the main line's package in flight is changing (WP-2.95b's banks' tone, for example). No task may touch a locked path. The main line's session updates the list when it starts and ends a package.

### 3. The iteration

1. **Pick.** Take the next task by order with status `approved`, `tuning` before `content`, unless a task names a dependency.
2. **Branch.** Create a local branch `artloop/T-nnn-slug` from the current `main` in its own git worktree. The loop never pushes, to `main` or anywhere else (D-609).
3. **Change.** Edit only the task's paths. Update `docs/visual-style.md` in the same commit where a stated value changes (Rule 11).
4. **Render.** Capture the task's shots, then the fixed regression set (Section 4), before and after, on the same machine in one sitting.
5. **Measure.** Compute the metrics below for every rendered shot that has an aligned, accepted concept.
6. **Check.** Run `npm run check`, the GPU tests, the terrain benchmark with `CHECKS=1`, the edits report and the contract test (WP-2.110d). Then run the performance gate (Section 4).
7. **Record.** Write a journal entry and append the performance log.
8. **Hand over.** Mark the branch ready for review in the queue (`in-review`), with its sheets and journal entry committed on it. Niklas reviews the branch where it lies, merges it into `main` and pushes `main` himself (D-609).

**Metrics against the concept, per depth band.** Bands from the render's depth:

| Band    | Range        |
| ------- | ------------ |
| near    | 0 to 50 m    |
| middle  | 50 m to 1 km |
| far     | 1 to 10 km   |
| horizon | beyond 10 km |
| sky     | by the mask  |

All color work is in OKLab or OKLCh. For each band:

- **Palette distance:** the sliced Wasserstein distance between the band's color distributions, and the ΔE between their means.
- **Value range and contrast:** the 5th, 50th and 95th percentiles of lightness, and the RMS contrast.
- **Saturation and hue with distance:** the chroma and hue of each band's mean, and their slopes across the bands, which show how the air desaturates and shifts the distance.
- **Fog density:** the fitted extinction of each pixel's color toward the horizon color against depth.
- **Edge softness:** the energy of the lightness gradient and the variance of its Laplacian.

The metrics guide the agent. They are advisory and never the acceptance criterion on their own:

- **Locked metrics.** The loop cannot edit the metrics' code, the gates, the regression set or their figures (`tools/artloop/metrics/`, `docs/art-loop/gates.json`). The supervisor rejects any diff that touches them.
- **Wider reporting.** Each task's sheet reports metrics for the regression set as well as for the task's own shots.
- **Review.** Niklas accepts a change from the sheet.

**The comparison sheet.** One WebP per affected shot: before, after and concept side by side. Under them:

- the shot's id and the band metrics before and after, the change highlighted;
- for the regression set, a grid of before and after thumbnails with each shot's mean ΔE.

The sheets live on the task's branch under `docs/art-loop/review/T-nnn/`, and the merge leaves them out (D-608). Where a task offers alternatives (two grades, say), the sheet shows them as A and B for a pairwise choice (Section 6).

**The journal.** `docs/art-loop/journal/<date>.md`, one entry per iteration, gives:

- the task, the hypothesis and what changed (parameters before and after);
- the metrics and the gates' results;
- the time spent and the GPU hours;
- what the agent will try next, or why it stops.

The journal is how a restarted agent, or another agent, resumes.

### 4. Performance and safety gates

Every gate is hard: a change that fails one is rejected automatically, the branch is kept for the journal, and the task's iteration count rises. The figures below are the proposal's; D-605 asks Niklas to confirm them before the pilot.

- **Frame time.** The loop runs on Niklas's own computer (D-608), which is in daily use, so the gate is relative:
  - **Runs:** the terrain benchmark on the walk, glide, gorge, summit, ramble and saga paths, five interleaved runs of `main` and of the branch on the same machine in one sitting. A sitting whose repeats spread by more than 3% is discarded and run again later, so a busy or hot machine cannot pass or fail a change.
  - **Pass rule:** the branch passes if the bootstrap 95% interval of the GPU median's change lies under +2% on every path and under +3% on the p95.
  - **Cumulative limit:** across merged changes, the loop's total may not exceed +5% on any path without Niklas's approval.
  - **Absolute check:** a weekly browser run on the G14 (`npm run bench`) checks against P-037's targets (p50 at most 14 ms, p95 at most 16.7 ms); a failure there pauses the loop. If the loop's computer is the G14, the supervisor runs it itself on an idle night.
- **Draw calls, triangles, GPU memory.**
  - Tuning tasks: no more draw calls and no more triangles; GPU memory at most +8 MB.
  - Content tasks: each approved task carries its own budget. The class budgets of `src/render/common/models/spec.ts` hold.
- **Generation time.** Tile synthesis and the detail kernel's time per tile, from the benchmark's counters, at most +2%. The world's coarse pass (`tools/timings.preview.ts`) at most +2%; it must not change at all for tuning tasks.
- **Terrain invariants.**
  - Zero cracks (seam gaps), coplanarity and pops within today's counts (`CHECKS=1`).
  - The edits report's spikes, continuity steps and material misses no higher than on `main`.
  - Road grades within their classes' limits.
  - The folding check, once WP-2.101 lands.
  - The river invariants.
  - The CPU twin's agreement with the tile kernels (WP-2.86).
- **Determinism.** Every determinism test passes, and the contract test's digests are unchanged (WP-2.110d).
- **The regression set.** On every shot of the set outside the task's targets:
  - **With an accepted concept:** a shot fails if the change moves its band metrics away from its own concept by more than the threshold.
  - **Without one:** a shot fails if its mean ΔE moves by more than 2 in any band.
  - **Global tasks:** a task declared global (a fog curve, the bloom) is judged by the first rule on every shot that has a concept and by the second on the rest.
- **The log.** Every iteration appends a row to `docs/art-loop/perf.csv`: the date, the task, the commit, each path's GPU p50 and p95 for `main` and the branch, draw calls, triangles, GPU memory, the tile and coarse-pass times, and each gate's verdict. A small script draws it as a chart, so trends over weeks show at a glance.

### 5. Scope and ownership

The paths below are at the layout of WP-2.114, the engine–game split (P-047, D-686): the engine's files under `packages/wanderglobe/` (written `E/` here), the game's under `apps/nornir/`. A task file of a branch from before the split rewrites its `paths` through `scripts/split/movemap.mjs` (D-687).

**Tuning tasks may change:**

- `E/src/render/world/post/` (the grade, bloom, height fog);
- `E/src/render/world/atmosphere/`;
- `E/src/render/world/lighting/planetLighting.ts` and the tint and lift parameters of `terrainShadow.ts`;
- `E/src/render/world/terrain/landShading.ts`, `paintedGround.ts`, `rockPaint.ts` and `snowDepth.ts`;
- `E/src/render/world/forest/canopyPaint.ts`, `forestPaint.ts`, `foliage.ts` and `impostorMaterial.ts`;
- `E/src/render/world/ground/coverPaint.ts`, `grassLayer.ts` and `groundCoverLayer.ts`;
- the shading parts of `E/src/render/world/clouds/` and `E/src/render/world/water/`;
- `E/src/render/common/palette.ts`, `zoneLook.ts`, `cellColors.ts`, `seasons.ts` and `snowLineNode.ts`;
- `E/docs/visual-style.md`, for the values these change;
- `E/docs/art-loop/` except `gates.json`;
- new tests of the loop's own.

**Content tasks may also change, as each approved task names them:**

- `E/src/data/models/` and `E/src/render/common/models/`;
- the rest of `E/src/render/world/forest/` and `E/src/render/world/ground/`;
- `E/src/render/world/terrain/terrainRenderer.ts`;
- `E/src/world/forest.ts`, `canopy.ts`, `groundCover.ts` and `zones.ts`;
- for a landform, the tile kernel in `E/src/world/gpu/`.

A content task that changes the world layer bumps `GENERATOR_VERSION` and must pass the contract test or carry Niklas's approval of a contract change.

**The loop never changes:**

- all of `apps/nornir/`; `E/src/workers/`, `E/src/dev/`, `E/src/reference/` and `E/src/contract/`;
- `E/src/world/graph/`, `E/src/world/edits/`, `E/src/world/settlements/`, `E/src/world/geology/`, `lithology.ts`, `provinces.ts`, `biomes.ts`, `climate.ts`, `rivers.ts` and `drainage.ts`;
- existing tests (it may add tests), `eslint.config.js`, the root's and both workspaces' `package.json` and the lock file, `.github/`;
- `E/tools/bench/`, `E/tools/artloop/metrics/`, `E/docs/art-loop/gates.json`;
- `CLAUDE.md`, `README.md`, `apps/nornir/docs/design.md`, the decision log, the build order, `TODO.md` and the proposals.

The supervisor checks every diff against the task's `paths` and these lists and rejects any change outside them.

**The data contract with phase 3 (WP-2.110d).** Phase 3's historian and director read:

- the coarse fields of `WorldGraphInput` (height, biome, discharge, lake depth, receivers, uplift);
- the `WorldGraph` (rivers through discharge and receivers, roads, tracks, paths, bridges, crossings, settlement sites, mills, routes, features, wonders, salt flats, lanes and straits);
- the one height function, for execution (`HeightService`, `LayeredGround`).

Geology enters the graph when phase 3 needs it, as a contract change (Rule 9).

The contract is frozen in two ways:

- **The types.** The interfaces in `src/world/graph/graph.ts` and `input.ts` and the height function's exports change only with Niklas's approval.
- **The values.** A contract test (`tests/contract.test.ts`) holds digests of the coarse fields and of the graph for seeds 1983, 4 and 7 at the current `GENERATOR_VERSION`, and of the height function sampled on a fixed set of 10,000 points. The values may move only by a commit that names the approval.

Tuning never moves the contract. A content task that changes the fine height (dunes, say) must keep the graph's digests and stay within a bound on the sampled heights (D-605); otherwise it is a contract change.

### 6. Human review

Niklas reviews a few times a day. He does three things:

- **Branches.** He merges a branch marked for review, or rejects it, from its comparison sheets.
- **Content tasks.** He approves drafted tasks in the queue, or parks them.
- **Pairwise choices.** He picks between alternatives the loop offers.

**Recording decisions.** He records each decision through `node tools/artloop/review.mjs` (built in WP-2.110a), which:

- shows the sheet;
- takes the verdict, a reason and the minutes spent;
- appends them to `docs/art-loop/taste.jsonl`;
- merges the branch into `main`, or marks it rejected and leaves it for the journal.

The equivalent edits by hand are allowed. Each record holds the task, the shots, the parameters before and after, the verdict or the pairwise choice, and the reason.

**Using the record.**

- **Briefing.** The loop regenerates `docs/art-loop/taste.md` from the record: a digest of what Niklas accepted and rejected, by theme (shadows, air, greens, snow). Every new task reads it before it plans.
- **Later model.** Once enough pairwise choices exist, a Bradley–Terry fit over the parameters can rank alternatives before they reach him.

**Backpressure.** At most three branches wait for review at a time. When the limit is reached the loop drafts tasks and studies the journal but opens no more.

### 7. Running it

Niklas runs the loop in a spare terminal on his own computer (D-608). Only the model runs on the cluster: GLM-5.3 behind the cluster's OpenAI-compatible API, which his API key reaches. Everything else runs locally:

- the agent;
- the renders, the metrics and the gates;
- the branches.

- **The supervisor.** `node tools/artloop/supervise.mjs`, a small script in the terminal:
  - Starts the agent, and starts it again when it exits or crashes.
  - Each start reads `queue.json` and the newest journal entry and resumes the task in progress in its worktree.
  - State lives only in the repository and the worktrees, so a crash or a reboot loses at most one step.
  - It honors `docs/art-loop/PAUSED` and the stop conditions below, and it pauses itself on request (`supervise.mjs pause`) when Niklas needs the GPU.
- **The model.** GLM-5.3 at the cluster's endpoint, with tool calling. WP-2.110a checks four things before the loop depends on them:
  - that the endpoint passes tools through to the model;
  - the context length it serves;
  - its throughput;
  - any limit on concurrent requests.
- **The agent.** OpenCode, configured in `docs/art-loop/opencode.json`:
  - the provider as an OpenAI-compatible endpoint with the cluster's base URL and the model's name, the key read from an environment variable and never committed;
  - permissions that allow file edits only inside the worktree;
  - shell commands from an allowlist (node, npm, npx vitest, git without `push`, the capture and metric scripts);
  - `docs/art-loop/LOOP.md` as its instructions.

  The fallback is a second Claude Code session given the same `LOOP.md` and the same tools. The exact OpenCode keys, and whether it runs natively on Windows or in WSL, are checked against its documentation at setup.

- **Rendering.** The headless renders and the terrain benchmark run on the computer's GPU through Dawn (Node's `webgpu`), as the tools already do on Windows:
  - **Outputs:** renders, depth and metrics go to the worktree's `tools/out/artloop/` (ignored by git).
  - **Commits:** only the sheets, the journal, the performance log and the queue are committed.
- **The worktrees.** In a folder outside Dropbox (`C:\artloop\`, say), so sync neither slows the renders nor races the agent's writes. Each has its own `node_modules`, or a link to one installed once.
- **The sandbox.** On Niklas's computer the agent runs with the rights of the account that starts it, his git credentials and files included, unless the setup prevents it:
  - **Account:** run the loop under a separate Windows account, or in a WSL distribution, that has no GitHub credentials and sees only the worktrees. This is stronger than any permission list of the agent's own.
  - **Credentials:** none but the cluster's API key. The loop never pushes, so it needs no GitHub token (D-609).
  - **Network:** the cluster's endpoint and the npm registry only, where the account or a firewall rule can enforce it.
  - **Rules:** the university's rules on the API's use by an unattended agent are checked before the first run.
- **Stop conditions.**
  - **Per task:** at most 8 iterations and 6 GPU hours, then `blocked` and a note to Niklas.
  - **Escalation:** three rejected branches on one task block it.
  - **Pause:** three gate failures in a row across tasks, or one failed weekly G14 run, pause the loop until Niklas resumes it. The supervisor writes `docs/art-loop/PAUSED` with the reason.
  - **Idle:** with no approved task, the loop drafts at most three new ones and stops.

**Moving the loop onto the cluster later.** The API key reaches the model only; running the agent and the renders on the cluster needs compute access as well. Ask the cluster's administrators for:

- a login (SSH or a web shell) and a project account on the scheduler;
- GPU nodes whose NVIDIA driver exposes Vulkan to headless processes (Dawn needs it), or containers (Apptainer) allowed with the GPU passed through;
- jobs long enough for a task (6 hours or more), and permission to chain them so a supervisor can resubmit itself;
- Node.js 22 on the nodes or in a container;
- storage of a few tens of gigabytes for the worktrees, the world caches and the renders;
- outbound network from the compute nodes to the model's endpoint and the npm registry;
- the rules for running an unattended agent there.

With those, the supervisor becomes a job script that resubmits itself before its time limit. The rest of this section stays as it is.

### 8. Pilot (WP-2.110b)

One week with three tuning tasks on strict pairs, once their concepts are accepted:

| Task  | Pair                                    | Goal                                                                                                                                                                                                    |
| ----- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T-001 | `temperate-grassland-vista` and `-walk` | Lift the shadow side from blue-black to cool green: cloud shadows and the lee of hills, with D-605's floor on the darkest decile. Lighten and warm the sky's last 10° above the horizon toward the sun. |
| T-002 | `alpine-meadow-vista`                   | Move the high pasture from olive-brown to the concept's green in the near and middle bands without lifting the snow; warm the lit faces of cloud tops.                                                  |
| T-003 | `ice-sheet-walk` and `-vista`           | Give snow its blue-violet shadow side and pale rose-gold lit side; add a sun-side glow to the sky.                                                                                                      |

Niklas accepted all 66 concepts on 2026-12-15, those of the pilot's shots among them.

Measured over the week:

- **Merged changes per day:** useful changes, as Niklas judges them.
- **Review minutes per day:** from the taste record.
- **Gate failures and blocked tasks:** counts.
- **GPU hours and model tokens:** spent.
- **The cumulative frame-time change:** from the performance log.

At the week's end Niklas decides whether to continue with the open model, switch the loop to Claude Code, or stop. A useful bar: at least one merged change a day for at most 20 minutes of review a day.

### Open questions

Decided on 2026-12-15 (D-605 to D-609): the gates' figures, the regression set, repainting concepts, the loop on Niklas's computer with the model on the cluster, and local branches that the loop never pushes. Still open:

1. **Concept drift and alignment:** what counts as an aligned concept (the horizon within how many pixels), and whether a misaligned strict concept should be painted again or warped.
2. **Content tasks and the world layer:** whether a content task may bump `GENERATOR_VERSION` during phase 3, when the historian's cached worlds would regenerate.
3. **WP-2.57's color script:** whether the loop's per-biome tables should wait for it, or whether the color script should be built first as a content task, so the tuning has its final home.

## Decision

Niklas, 2026-12-14: the loop as specified, a parallel track beside phase 3 (D-595 to D-604). Niklas, 2026-12-15: D-605 to D-607 as recommended; D-608, the loop runs in a terminal on his own computer with the model on the cluster's API; D-609, the loop works on its own local branches and never pushes.
