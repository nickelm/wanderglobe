/**
 * The edits' check report of a world (WP-2.91, P-042's _Invariants and checks_, D-501): the
 * checks that apply to today's edits, on an alignment record.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/edits.report.preview.ts
 *
 * Env: ALIGNMENTS (required: a record of tools/alignment.preview.ts, SAVE), SEED (1983), GRES,
 *   SITES (tools/bench/edits.json: the benchmark sites' windows, besides every mouth; a site of kind
 *   `window` is scanned wherever it stands, WP-2.93a),
 *   OUT (tools/out/wp291/<TAG>), TAG (a label for the report), MOUTHS (the most mouths scanned,
 *   by the record's order; all by default), ONLY (the windows of those names: portal47,cutting0),
 *   HALF (a window's half-width, 70 m), SKIP
 *   (fidelity,channels: leave those world-wide passes out, for a quick run), SETTLE=1 (the windows
 *   with the settle pass's residual baked round them, WP-2.94b part 3; off by default as in the
 *   app since WP-2.95a), CARVE=0 (the plain banks: no carving by the ground, WP-2.95a),
 *   EXPOSURE=0 (the material check without the banks' exposure and the rock threshold by rock,
 *   and the spike check without the banks' crease floor: as before WP-2.95b).
 *
 * Over the whole world:
 * - grades: per class, the length at each grade on the ground and in tunnels (the design);
 * - the formation's fidelity: the final surface on every road's centerline against its design,
 *   over the ground the aligner read;
 * - channels: no edit raising the ground inside a carved channel, over the global grid.
 *
 * In a window round every mouth's face and every benchmark site, on the drawn ground's CPU twin
 * (tools/editsTwin.ts: the level-6 data, the render detail, the edits):
 * - spikes on a 1 m raster inside the edited area plus 20 m (`edits/checks.ts`; D-512);
 * - continuity on 0.25 m rows 1 m apart;
 * - the material check at levels 9 to 12 (the faces past the rock threshold that the level paints
 *   as soil: by its vertex slope alone, and since WP-2.95b as the shading decides, with the banks'
 *   exposure and the threshold by rock; a fill counts as drawn right where the exposure finds it
 *   made ground);
 * - since WP-2.95b, the spikes over each bank's designed crease floor (D-587 (a)) beside the raw
 *   count;
 * - the gap measure at each mouth with a cutting, levels 12, 11 and 9: the ground against the
 *   floor at the face (P-042's gap 1), the slits along the cutting box's edges (gap 2), and the
 *   ground at the passage's edges against its walls, each a vertical ray probe just outside
 *   the discard volume;
 * - the bores' cover: rock over the crown along each bore, clear of the faces' 60 m ramps.
 *
 * Output: OUT/edits-report-<seed>.md, OUT/edits-report-<seed>.json (the numbers and the hits,
 * which `DEBUG=edits` in tools/render.preview.ts marks).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import {
  baseBreaks,
  continuitySteps,
  EDIT_CHECKS,
  layerZeroCheck,
  quantile,
  RasterWindow,
  scanWindow,
  spikeHits,
  steepMissed,
} from '../src/world/edits/checks';
import type { SpikeHit, StepHit, WindowScan } from '../src/world/edits/checks';
import { globalMapSampler } from '../src/world/edits/samplers';
import { OPENING } from '../src/world/edits/openings';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  channelRaises,
  formationFidelity,
  GRADE_BINS,
  gradeHistograms,
  openingHoles,
  stepCause,
} from '../src/world/networks/editChecks';
import type { StepCause } from '../src/world/networks/editChecks';
import {
  boreHolds,
  crownHeight,
  CUTTING,
  TUNNEL,
  tunnelFloor,
  tunnelInteriors,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { BORE_HOLD } from '../src/world/edits/boreHold';
import { vertexSpacing } from '../src/render/common/terrain/quadtree';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { ExposureField, rockBare, roadExposure } from '../src/world/edits/exposure';
import { newRockSample, RockFunction } from '../src/world/geology/rockAt';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { settleAround } from './settleBake';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;
const latlon = (d: Readonly<Vec3d>) =>
  `${(Math.asin(d.y) / DEG).toFixed(5)}, ${(Math.atan2(d.x, d.z) / DEG).toFixed(5)}`;
const r2 = (x: number) => Math.round(x * 100) / 100;

interface Site {
  kind: string;
  name: string;
  lat: number;
  lon: number;
  link?: number;
}

it(
  'reports the edits’ checks on a world',
  async () => {
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
    const seed = env.SEED ?? '1983';
    const tag = env.TAG ?? `g${GENERATOR_VERSION}`;
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp291', tag);
    const half = Number(env.HALF ?? 70);
    mkdirSync(outDir, { recursive: true });
    const log: string[] = [];
    const say = (s: string) => {
      log.push(s);
      writeFileSync(join(outDir, `edits-report-${seed}.log`), log.join('\n') + '\n');
    };

    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    const { world, global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      built.graph,
    );
    const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
    const riverIndex = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const records = tunnelRecords(al);
    // The corridors alone, to tell a step the corridors make from one the later edits make.
    // The roads' banks carved by the ground (WP-2.95a); CARVE=0 keeps the plain runs.
    const geology = env.CARVE === '0' ? null : (global.geology ?? null);
    const corridorsOnly = terrainEditsFor({
      radius: R,
      corridors: alignmentCorridors(al, params.seed, geology),
    });
    const holes = tunnelMouthSegments(records, R);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors: alignmentCorridors(al, params.seed, geology),
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    // The banks' exposure as the shading reads it (WP-2.95b), and the rock threshold by rock.
    const exposed = env.EXPOSURE !== '0';
    const infra = new InfraScene(built.graph, R, al);
    infra.setExposure(roadExposure(al.design.length, edits.corridors, R));
    const field = new ExposureField(
      infra.segments.data,
      infra.exposure!.segments,
      infra.exposure!.records,
      R,
    );
    const rockFn = global.geology ? new RockFunction(global.geology) : null;
    const rockSample = newRockSample();
    const shading = {
      bare: (d: Readonly<Vec3d>, h: number) => {
        if (!rockFn) return EDIT_CHECKS.rockSlope;
        rockFn.sample(d, h - 0.05, rockSample);
        return rockBare(rockSample.bedrock);
      },
      exposure: (d: Readonly<Vec3d>, h: number) => field.at(d, h),
    };
    const t0 = performance.now();
    const lap = () => ((performance.now() - t0) / 1000).toFixed(0);
    say(`seed ${seed}, ${tag}: ${al.count} links, ${records.length} bores (${lap()} s)`);

    // 1. Grades, from the design.
    const grades = gradeHistograms(al);
    say(`grades done (${lap()} s)`);

    // 2. The formation's fidelity, over the ground the aligner read, and 3. the channels, over
    // the global grid.
    const coarse = globalMapSampler(global.height, global.n);
    const skip = (env.SKIP ?? '').split(',');
    const fidelity = skip.includes('fidelity')
      ? formationFidelity({ ...al, count: 0 }, edits)
      : formationFidelity(al, edits);
    say(`fidelity done (${lap()} s)`);
    const channels = skip.includes('channels')
      ? channelRaises(edits, { ...riverIndex.segments, count: 0 }, coarse)
      : channelRaises(edits, riverIndex.segments, coarse);
    say(`channels done: ${channels.checked} samples, ${channels.violations} raised (${lap()} s)`);

    // The windows: every mouth's face with a road on the ground before it, then the sites.
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: riverIndex,
    });
    const twin = new EditsTwin(synth, edits, params);
    interface Win {
      name: string;
      kind: string;
      center: Vec3d;
      link: number;
      tunnel?: number;
      end?: 0 | 1;
    }
    const wins: Win[] = [];
    const maxMouths = env.MOUTHS ? Number(env.MOUTHS) : Infinity;
    records.forEach((t, k) => {
      for (const end of [0, 1] as const) {
        if (!t.approaches[end]) continue;
        if (wins.length >= maxMouths) return;
        wins.push({
          name: `portal${2 * k + end}`,
          kind: 'portal',
          center: tunnelPoint(t, t.portals[end], R).normalize(),
          link: t.link,
          tunnel: k,
          end,
        });
      }
    });
    const sitesFile = env.SITES ?? join(import.meta.dirname!, 'bench', 'edits.json');
    if (existsSync(sitesFile)) {
      const all = JSON.parse(readFileSync(sitesFile, 'utf8')) as {
        seeds: Record<string, { sites: (Site & { bench?: boolean })[] }>;
      };
      for (const s of all.seeds[seed]?.sites ?? [])
        if (
          ['junction', 'switchback', 'shortBore', 'rock', 'window'].includes(s.kind) ||
          ((s.kind === 'cutting' || s.kind === 'gorge') && s.bench)
        )
          wins.push({
            name: s.name,
            kind: s.kind,
            center: latLonToDirection(s.lat * DEG, s.lon * DEG),
            link: s.link ?? -1,
          });
    }
    // ONLY=a,b keeps the windows of those names (portal47, a site's name), for a quick look.
    const only = (env.ONLY ?? '').split(',').filter(Boolean);
    if (only.length > 0) wins.splice(0, wins.length, ...wins.filter((w) => only.includes(w.name)));
    say(`${wins.length} windows of ${2 * half} m (${lap()} s)`);
    // The settle pass's residual round the windows (WP-2.94b part 3), with SETTLE=1 only: off by
    // default as in the app (D-580), and its repose is the plain banks', which would lay the
    // carved rock faces back (WP-2.95a, D-588).
    let settled: Record<string, number> | null = null;
    if (env.SETTLE === '1') {
      const { pages, stats } = await settleAround(
        synth,
        edits,
        al,
        holes,
        params,
        globalMapSampler(global.height, global.n),
        wins.map((w) => w.center),
        half + 40,
        say,
      );
      const sz = pages.sizes();
      settled = { ...stats, bytesDense: sz.dense, bytesCoded: sz.coded };
      say(`settled (${lap()} s)`);
    }

    // The scans, then the seed's threshold from the base's own slope breaks.
    const scans: WindowScan[] = [];
    for (const [i, w] of wins.entries()) {
      await twin.load(squareAround(w.center, half + 30, R));
      scans.push(
        scanWindow(
          new RasterWindow(w.center, half, EDIT_CHECKS.raster, R),
          twin,
          EDIT_CHECKS.margin,
          openingHoles(holes, w.center, half * 1.5, R),
        ),
      );
      if (i % 20 === 0)
        say(`  scanned ${i + 1} of ${wins.length}, ${twin.tiles} data tiles (${lap()} s)`);
    }
    const baseAll: number[] = [];
    for (const s of scans) for (const b of baseBreaks(s)) baseAll.push(b);
    const baseQ = quantile(baseAll, EDIT_CHECKS.baseQuantile);
    const threshold = Math.max(EDIT_CHECKS.creaseFloor, baseQ);
    say(
      `slope breaks: the base's ${EDIT_CHECKS.baseQuantile} quantile ${baseQ.toFixed(3)}; threshold ${threshold.toFixed(2)}`,
    );

    interface WinResult {
      name: string;
      kind: string;
      link: number;
      at: string;
      spikes: SpikeHit[];
      /** Each spike's cause: its nearest step's (`stepCause`), or `crease`. */
      spikeCauses: string[];
      steps: StepHit[];
      worstJump: number;
      /** The steps by cause (`stepCause`). */
      causes: Record<StepCause, number>;
      steep9: number;
      missed9: number;
      missed10: number;
      missed11: number;
      steep12: number;
      missed12: number;
      /** As the shading decides (WP-2.95b): per level 9 to 12, missed on cuts and fills, over. */
      shaded: Record<
        number,
        { steep: number; missed: number; cut: number; fill: number; over: number }
      >;
      /** Spikes before the banks' crease floor (D-587). */
      rawSpikes: number;
      gaps?: Gaps;
    }
    interface Gaps {
      /** Per level: the ground beside the box at the face over the floor (m; + a lip, − a hang),
       * the worst slit along the box's edges (m) and its length over 5 cm (m), the worst drop of the
       * ground under the passage's wall top (m). */
      levels: Record<
        number,
        {
          faceAxis: number;
          faceLip: number;
          faceHang: number;
          slit: number;
          slitLen: number;
          passage: number;
        }
      >;
    }
    const results: WinResult[] = [];
    const marks: { lat: number; lon: number; kind: string; value: number; window: string }[] = [];
    const mark = (d: Vec3d, kind: string, value: number, window: string) =>
      marks.push({
        lat: Math.asin(d.y) / DEG,
        lon: Math.atan2(d.x, d.z) / DEG,
        kind,
        value: r2(value),
        window,
      });
    for (const [i, w] of wins.entries()) {
      const scan = scans[i]!;
      field.focus(w.center, half * 1.5 + 200);
      const rawSpikes = spikeHits(scan, threshold).length;
      // Each bank's designed crease floor (D-587 (a)), per sample.
      let floors: Float64Array | undefined;
      if (exposed) {
        floors = new Float64Array(scan.window.n * scan.window.n);
        const q = new Vec3d();
        for (let jj = 0; jj < scan.window.n; jj++)
          for (let ii = 0; ii < scan.window.n; ii++) {
            const kk = jj * scan.window.n + ii;
            floors[kk] = scan.edited[kk]
              ? field.creaseFloor(scan.window.dir(ii, jj, q), threshold)
              : threshold;
          }
      }
      const spikes = spikeHits(scan, threshold, EDIT_CHECKS.cell, floors);
      const shaded: WinResult['shaded'] = {};
      if (exposed)
        for (const L of [9, 10, 11, 12]) {
          const m = steepMissed(scan, twin, vertexSpacing(L, R), EDIT_CHECKS.rockSlope, shading);
          shaded[L] = {
            steep: m.steep,
            missed: m.missed,
            cut: m.missedCut,
            fill: m.missedFill,
            over: m.over,
          };
          if (L === 9) for (const d of m.hits.slice(0, 40)) mark(d, 'material-shaded', 9, w.name);
        }
      const cont = continuitySteps(scan, twin);
      const m9 = steepMissed(scan, twin, vertexSpacing(9, R));
      const m12 = steepMissed(scan, twin, vertexSpacing(12, R));
      // Levels 10 and 11 too (WP-2.95a): the material check at every level drawn near a road.
      const m10 = steepMissed(scan, twin, vertexSpacing(10, R));
      const m11 = steepMissed(scan, twin, vertexSpacing(11, R));
      for (const s of spikes) mark(s.dir, 'spike', s.slopeBreak, w.name);
      for (const s of cont.steps.slice(0, 50)) mark(s.dir, 'step', s.jump, w.name);
      const causes: Record<StepCause, number> = { medial: 0, reach: 0, corridors: 0, holds: 0 };
      const stepCauses = cont.steps.map((st) =>
        stepCause(
          edits,
          corridorsOnly,
          st.a,
          st.b,
          twin.base(st.a),
          twin.base(st.b),
          EDIT_CHECKS.continuityJump,
        ),
      );
      for (const c of stepCauses) causes[c]++;
      // A spike takes the cause of a step within 3 m of its sharpest sample, else it is a crease:
      // a fold without a tear.
      const spikeCauses = spikes.map((sp) => {
        let best = -1;
        let bestD = 3 / R;
        cont.steps.forEach((st, q) => {
          const d = st.dir.distanceTo(sp.dir);
          if (d < bestD) {
            bestD = d;
            best = q;
          }
        });
        return best < 0 ? 'crease' : stepCauses[best]!;
      });
      for (const d of m9.hits.slice(0, 40)) mark(d, 'material', 9, w.name);
      const res: WinResult = {
        name: w.name,
        kind: w.kind,
        link: w.link,
        at: latlon(w.center),
        spikes,
        steps: cont.steps,
        worstJump: cont.worst,
        causes,
        spikeCauses,
        steep9: m9.steep,
        missed9: m9.missed,
        missed10: m10.missed,
        missed11: m11.missed,
        steep12: m12.steep,
        missed12: m12.missed,
        shaded,
        rawSpikes,
      };
      if (w.tunnel !== undefined) res.gaps = gapProbe(records[w.tunnel]!, w.end!, twin, R);
      results.push(res);
      scans[i] = null as unknown as WindowScan;
      if (i % 20 === 0) say(`  checked ${i + 1} of ${wins.length} (${lap()} s)`);
    }

    // The bores' cover, clear of each face's ramp.
    interface Cover {
      bore: number;
      link: number;
      stations: number;
      thin: number;
      breached: number;
      worst: number;
      at: number;
    }
    const covers: Cover[] = [];
    for (const [k, t] of records.entries()) {
      const crown = crownHeight(t.halfWidth);
      const c: Cover = {
        bore: k,
        link: t.link,
        stations: 0,
        thin: 0,
        breached: 0,
        worst: Infinity,
        at: 0,
      };
      const dirs: Vec3d[] = [];
      for (
        let s = t.portals[0] + BORE_HOLD.alongFade;
        s <= t.portals[1] - BORE_HOLD.alongFade;
        s += 10
      )
        dirs.push(tunnelPoint(t, s, R).normalize());
      if (dirs.length === 0) continue;
      await twin.load(dirs);
      for (
        let s = t.portals[0] + BORE_HOLD.alongFade;
        s <= t.portals[1] - BORE_HOLD.alongFade;
        s += 10
      ) {
        const p = tunnelPoint(t, s, R).normalize();
        const q = tunnelPoint(t, Math.min(t.portals[1], s + 2), R).normalize();
        const side = q.clone().sub(p).cross(p).normalize();
        let least = Infinity;
        for (let x = -t.halfWidth; x <= t.halfWidth + 1e-9; x += 1)
          least = Math.min(
            least,
            twin.final(
              p
                .clone()
                .addScaled(side, x / R)
                .normalize(),
            ),
          );
        const cover = least - (tunnelFloor(t, s) + crown);
        c.stations++;
        if (cover < BORE_HOLD.margin - 0.01) c.thin++;
        if (cover < 0) c.breached++;
        if (cover < c.worst) {
          c.worst = cover;
          c.at = s;
        }
      }
      covers.push(c);
    }
    say(`cover done (${lap()} s)`);

    // The report.
    const sum = (f: (r: WinResult) => number) => results.reduce((a, r) => a + f(r), 0);
    const portals = results.filter((r) => r.gaps);
    const worstOf = (f: (r: WinResult) => number) => portals.reduce((a, r) => Math.max(a, f(r)), 0);
    const summary = {
      seed,
      tag,
      generator: GENERATOR_VERSION,
      record: env.ALIGNMENTS,
      settled,
      links: al.count,
      bores: records.length,
      windows: results.length,
      threshold: r2(threshold),
      baseQuantile: Math.round(baseQ * 1000) / 1000,
      spikes: sum((r) => r.spikes.length),
      spikesAtPortals: portals.reduce((a, r) => a + r.spikes.length, 0),
      spikesByCause: results
        .flatMap((r) => r.spikeCauses)
        .reduce<Record<string, number>>((a, c) => ({ ...a, [c]: (a[c] ?? 0) + 1 }), {}),
      steps: sum((r) => r.steps.length),
      worstJump: r2(results.reduce((a, r) => Math.max(a, r.worstJump), 0)),
      stepsMedial: sum((r) => r.causes.medial),
      stepsReach: sum((r) => r.causes.reach),
      stepsCorridors: sum((r) => r.causes.corridors),
      stepsHolds: sum((r) => r.causes.holds),
      steepArea: Math.round(sum((r) => r.steep12)),
      missed9: Math.round(sum((r) => r.missed9)),
      missed10: Math.round(sum((r) => r.missed10)),
      missed11: Math.round(sum((r) => r.missed11)),
      missed12: Math.round(sum((r) => r.missed12)),
      rawSpikes: sum((r) => r.rawSpikes),
      shaded: Object.fromEntries(
        [9, 10, 11, 12].map((L) => [
          L,
          {
            steep: Math.round(sum((r) => r.shaded[L]?.steep ?? 0)),
            missed: Math.round(sum((r) => r.shaded[L]?.missed ?? 0)),
            cut: Math.round(sum((r) => r.shaded[L]?.cut ?? 0)),
            fill: Math.round(sum((r) => r.shaded[L]?.fill ?? 0)),
            over: Math.round(sum((r) => r.shaded[L]?.over ?? 0)),
          },
        ]),
      ) as Record<
        number,
        { steep: number; missed: number; cut: number; fill: number; over: number }
      >,
      channelsChecked: channels.checked,
      channelViolations: channels.violations,
      channelWorst: r2(channels.worst),
      fidelity: {
        mouthOver1: Math.round(fidelity.over1.mouth),
        junctionOver1: Math.round(fidelity.over1.junction),
        plainOver1: Math.round(fidelity.over1.plain),
        mouthOver01: Math.round(fidelity.over01.mouth),
        junctionOver01: Math.round(fidelity.over01.junction),
        plainOver01: Math.round(fidelity.over01.plain),
        worstMouth: r2(fidelity.worst.mouth),
        worstJunction: r2(fidelity.worst.junction),
        worstPlain: r2(fidelity.worst.plain),
        km: Math.round(
          (fidelity.sampled.mouth + fidelity.sampled.junction + fidelity.sampled.plain) / 1000,
        ),
      },
      gradeOverOpen: Object.fromEntries(grades.map((g) => [g.cls, Math.round(g.overOpen)])),
      coverStations: covers.reduce((a, c) => a + c.stations, 0),
      coverThin: covers.reduce((a, c) => a + c.thin, 0),
      coverBreached: covers.reduce((a, c) => a + c.breached, 0),
      gaps: Object.fromEntries(
        [12, 11, 9].map((L) => [
          L,
          {
            faceAxis: r2(worstOf((r) => Math.abs(r.gaps!.levels[L]!.faceAxis))),
            faceLip: r2(worstOf((r) => r.gaps!.levels[L]!.faceLip)),
            faceHang: r2(worstOf((r) => r.gaps!.levels[L]!.faceHang)),
            slit: r2(worstOf((r) => r.gaps!.levels[L]!.slit)),
            slitLen: Math.round(portals.reduce((a, r) => a + r.gaps!.levels[L]!.slitLen, 0)),
            passage: r2(worstOf((r) => r.gaps!.levels[L]!.passage)),
          },
        ]),
      ),
    };
    for (const h of fidelity.hits.slice(0, 200)) mark(h.dir, 'fidelity', h.off, `link${h.link}`);
    for (const h of channels.hits.slice(0, 200)) mark(h.dir, 'channel', h.raise, 'channels');

    const md: string[] = [];
    md.push(`# The edits' checks, seed ${seed} (${tag})`, '');
    md.push(
      `Generator ${GENERATOR_VERSION}; record \`${env.ALIGNMENTS}\`: ${al.count} links, ${records.length} bores. ` +
        `${results.length} windows of ${2 * half} m (${portals.length} portals with a cutting, the rest benchmark sites). ` +
        `Written by \`tools/edits.report.preview.ts\` (WP-2.91). ` +
        (settled
          ? `The settle pass's residual (WP-2.94b part 3) round the windows: ${settled.ownBlocks} bank blocks, ${settled.keptBlocks} kept, ${settled.bytesCoded} B coded.`
          : 'Without the settle pass (as the app; SETTLE=1 bakes it).'),
      '',
    );
    md.push('## Summary', '', '| check | measure | value |', '| --- | --- | --- |');
    md.push(
      `| spikes | clusters on the 1 m raster, break > ${threshold.toFixed(2)} (base q${EDIT_CHECKS.baseQuantile} ${baseQ.toFixed(3)}) | ${summary.spikes} (${summary.spikesAtPortals} at portals) |`,
      `| spikes | by cause (a step's within 3 m, else a crease) | ${
        Object.entries(summary.spikesByCause)
          .map(([c, n]) => `${c} ${n}`)
          .join(', ') || 'none'
      } |`,
    );
    md.push(
      `| continuity | jumps > ${EDIT_CHECKS.continuityJump} m between 0.25 m samples, still over it across 1 cm; worst | ${summary.steps}; ${summary.worstJump} m |`,
      `| continuity | the steps by cause: one corridor's medial line, a corridor's reach cut off, other corridors, the holds and caps after them | ${summary.stepsMedial}, ${summary.stepsReach}, ${summary.stepsCorridors}, ${summary.stepsHolds} |`,
    );
    md.push(
      `| formation | road on the ground > 1 m off its design: at mouths, junctions, elsewhere (m) | ${summary.fidelity.mouthOver1}, ${summary.fidelity.junctionOver1}, ${summary.fidelity.plainOver1} |`,
    );
    md.push(
      `| formation | > 0.1 m off: at mouths, junctions, elsewhere (m) | ${summary.fidelity.mouthOver01}, ${summary.fidelity.junctionOver01}, ${summary.fidelity.plainOver01} |`,
    );
    md.push(
      `| formation | worst at mouths, junctions, elsewhere (m), of ${summary.fidelity.km} km | ${summary.fidelity.worstMouth}, ${summary.fidelity.worstJunction}, ${summary.fidelity.worstPlain} |`,
    );
    md.push(
      `| channels | samples raised > 1 cm inside a protected channel, of ${channels.checked}; worst | ${channels.violations}; ${summary.channelWorst} m |`,
    );
    md.push(
      `| grades | m on the ground over the class's maximum | ${grades.map((g) => `${g.cls} ${Math.round(g.overOpen)}`).join(', ')} |`,
    );
    md.push(
      `| cover | stations under ${BORE_HOLD.margin} m of rock over the crown, breached, of ${summary.coverStations} | ${summary.coverThin}, ${summary.coverBreached} |`,
    );
    // Layer 0 (WP-2.101b, D-501): the world's deformation records and the folding check.
    const layer0 = layerZeroCheck(edits.deform);
    md.push(
      `| folding | deformation records; folding triangles of the composed map; records outside D-545 | ${layer0.records}; ${layer0.fold?.folds ?? 0}; ${layer0.failing.length} |`,
    );
    md.push(
      `| material | edited area past the rock threshold (m²); drawn as soil at levels 9, 10, 11 and 12 (m², a texel of the 1 m raster each) | ${summary.steepArea}; ${summary.missed9}, ${summary.missed10}, ${summary.missed11}, ${summary.missed12} |`,
    );
    if (exposed) {
      const S = summary.shaded;
      md.push(
        `| spikes | before the banks' crease floor (D-587 (a)) | ${summary.rawSpikes} |`,
        `| material, shaded | edited area past its rock's threshold (m², level 12); drawn wrong at levels 9, 10, 11, 12 as the shading decides (the exposure, the threshold by rock; m²) | ${S[12]!.steep}; ${S[9]!.missed}, ${S[10]!.missed}, ${S[11]!.missed}, ${S[12]!.missed} |`,
        `| material, shaded | of them on cuts / on fills at levels 9, 10, 11, 12 (m²) | ${[9, 10, 11, 12].map((L) => `${S[L]!.cut} / ${S[L]!.fill}`).join(', ')} |`,
        `| material, shaded | drawn as rock under its threshold (the exposure's overreach) at levels 9, 10, 11, 12 (m²) | ${[9, 10, 11, 12].map((L) => S[L]!.over).join(', ')} |`,
      );
    }
    for (const L of [12, 11, 9]) {
      const g = summary.gaps[L]!;
      md.push(
        `| gaps, level ${L} | worst at the face: axis off the floor, lip beside the box, hang under the paving (m); worst slit, length > 5 cm (m); passage wall uncovered (m) | ${g.faceAxis}, ${g.faceLip}, ${g.faceHang}; ${g.slit}, ${g.slitLen}; ${g.passage} |`,
      );
    }
    md.push('');
    md.push('## Grades (km by grade bin, design profile)', '');
    const binNames = GRADE_BINS.map((b) => `≤${Math.round(b * 100)}%`).concat(
      `>${Math.round(GRADE_BINS.at(-1)! * 100)}%`,
    );
    md.push(`| class | where | ${binNames.join(' | ')} | steepest | over max (m) |`);
    md.push(`| --- | --- | ${binNames.map(() => '---').join(' | ')} | --- | --- |`);
    for (const g of grades) {
      md.push(
        `| ${g.cls} | open | ${g.open.map((m) => (m / 1000).toFixed(1)).join(' | ')} | ${(g.steepestOpen * 100).toFixed(1)}% | ${Math.round(g.overOpen)} |`,
      );
      md.push(
        `| ${g.cls} | tunnel | ${g.tunnel.map((m) => (m / 1000).toFixed(1)).join(' | ')} | ${(g.steepestTunnel * 100).toFixed(1)}% | |`,
      );
    }
    md.push('');
    const worstLinks = grades.flatMap((g) =>
      g.worst.map(([k, m]) => `${g.cls} link ${k} ${Math.round(m)} m`),
    );
    if (worstLinks.length)
      md.push(`Most over the maximum: ${worstLinks.slice(0, 12).join('; ')}.`, '');
    md.push('## Windows', '');
    md.push(
      '| window | kind | link | at (lat, lon) | spikes (worst break, lift) | steps (worst jump; medial, reach, corridors, holds) | soil on rock L9 / L12 (m²) | face L12: axis, lip, hang | slit L12 / L9 (m) | passage L12 |',
    );
    md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of results) {
      const sp = r.spikes.length
        ? `${r.spikes.length} (${Math.max(...r.spikes.map((s) => s.slopeBreak)).toFixed(1)}, ${r.spikes.reduce((a, s) => (Math.abs(s.lift) > Math.abs(a) ? s.lift : a), 0).toFixed(1)} m)`
        : '0';
      const g12 = r.gaps?.levels[12];
      const g9 = r.gaps?.levels[9];
      md.push(
        `| ${r.name} | ${r.kind} | ${r.link} | ${r.at} | ${sp} | ${r.steps.length} (${r.worstJump.toFixed(2)}; ${r.causes.medial}, ${r.causes.reach}, ${r.causes.corridors}, ${r.causes.holds}) | ${Math.round(r.missed9)} / ${Math.round(r.missed12)} | ` +
          (g12
            ? `${g12.faceAxis.toFixed(2)}, ${g12.faceLip.toFixed(2)}, ${g12.faceHang.toFixed(2)} | ${g12.slit.toFixed(2)} / ${g9!.slit.toFixed(2)} | ${g12.passage.toFixed(2)} |`
            : ' | | |'),
      );
    }
    md.push('');
    md.push('## Spikes', '');
    const allSpikes = results
      .flatMap((r) => r.spikes.map((s, q) => ({ r, s, cause: r.spikeCauses[q]! })))
      .sort((a, b) => b.s.slopeBreak - a.s.slopeBreak);
    if (allSpikes.length === 0) md.push('None.', '');
    else {
      md.push(
        '| window | link | at (lat, lon) | break | base break | lift (m) | samples | cause |',
        '| --- | --- | --- | --- | --- | --- | --- | --- |',
      );
      for (const { r, s, cause } of allSpikes.slice(0, 60))
        md.push(
          `| ${r.name} | ${r.link} | ${latlon(s.dir)} | ${s.slopeBreak.toFixed(2)} | ${s.baseBreak.toFixed(2)} | ${s.lift.toFixed(2)} | ${s.samples} | ${cause} |`,
        );
      md.push('');
    }
    md.push('## The formation off its design (worst stretches)', '');
    md.push(
      "The base here is the ground the aligner read at the record's points (the level-5 relief).",
      '',
      "| link | where | at (lat, lon) | final − design (m) | base (m) | aligner's ground (m) |",
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const h of fidelity.hits.slice(0, 30))
      md.push(
        `| ${h.link} | ${h.where} | ${latlon(h.dir)} | ${h.off.toFixed(2)} | ${h.base.toFixed(1)} | ${h.aligned.toFixed(1)} |`,
      );
    md.push('');
    md.push('## Channels raised', '');
    md.push(
      channels.violations
        ? channels.hits
            .slice(0, 20)
            .map((h) => `- ${latlon(h.dir)}: ${h.raise.toFixed(2)} m`)
            .join('\n')
        : 'None.',
      '',
    );
    md.push('## Bores with thin cover', '');
    const thin = covers.filter((c) => c.thin > 0).sort((a, b) => a.worst - b.worst);
    if (thin.length === 0) md.push('None.', '');
    else {
      md.push(
        '| bore | link | stations | under the margin | breached | least (m) at s |',
        '| --- | --- | --- | --- | --- | --- |',
      );
      for (const c of thin.slice(0, 30))
        md.push(
          `| ${c.bore} | ${c.link} | ${c.stations} | ${c.thin} | ${c.breached} | ${c.worst.toFixed(1)} at ${c.at.toFixed(0)} |`,
        );
      md.push('');
    }
    writeFileSync(join(outDir, `edits-report-${seed}.md`), md.join('\n') + '\n');
    writeFileSync(
      join(outDir, `edits-report-${seed}.json`),
      JSON.stringify(
        {
          summary,
          windows: results.map((r) => ({
            ...r,
            spikes: r.spikes.length,
            steps: r.steps.length,
          })),
          marks,
        },
        null,
        1,
      ),
    );
    say(`done (${lap()} s): ${JSON.stringify(summary)}`);
    synth.dispose();
    global.grid.dispose();
  },
  6 * 3_600_000,
);

/**
 * The gap measure at a mouth with a cutting (P-042's gaps 1 and 2), at levels 12, 11 and 9:
 * vertical ray probes just outside the discard volumes, against the drawn facets.
 */
function gapProbe(t: TunnelRecord, end: 0 | 1, twin: EditsTwin, R: number) {
  const ap = t.approaches[end]!;
  const box = t.halfWidth + TUNNEL.holeMargin;
  const eps = 0.05;
  const out: Record<
    number,
    {
      faceAxis: number;
      faceLip: number;
      faceHang: number;
      slit: number;
      slitLen: number;
      passage: number;
    }
  > = {};
  const face = ap.points[0]!;
  const floor0 = ap.floor[0]!;
  const sideAt = (p: Vec3d, q: Vec3d) => q.clone().sub(p).cross(p).normalize();
  const off = (p: Vec3d, side: Vec3d, x: number) =>
    p
      .clone()
      .addScaled(side, x / R)
      .normalize();
  for (const L of [12, 11, 9]) {
    const s0 = sideAt(face, ap.points[1] ?? face);
    const faceAxis = twin.drawn(face, L) - floor0;
    let faceLip = 0;
    let faceHang = 0;
    for (const sg of [-1, 1]) {
      faceLip = Math.max(faceLip, twin.drawn(off(face, s0, sg * (box + eps)), L) - floor0);
      faceHang = Math.max(
        faceHang,
        floor0 + TUNNEL.pave - twin.drawn(off(face, s0, sg * (ap.halfWidth + eps)), L),
      );
    }
    // Along the box's edges, while the cutting is deep enough to hold a box.
    let slit = 0;
    let slitLen = 0;
    for (let q = 0; q + 1 < ap.points.length; q++) {
      const top = Math.min(ap.depth[q]!, ap.depth[q + 1]!);
      if (top <= 0) break;
      const a = ap.points[q]!;
      const b = ap.points[q + 1]!;
      const len = a.distanceTo(b) * R;
      const n = Math.max(1, Math.ceil(len / 0.5));
      const side = sideAt(a, b);
      for (let m = 0; m < n; m++) {
        const f = (m + 0.5) / n;
        const p = a
          .clone()
          .scale(1 - f)
          .addScaled(b, f)
          .normalize();
        const fl = ap.floor[q]! + (ap.floor[q + 1]! - ap.floor[q]!) * f;
        for (const sg of [-1, 1]) {
          const h = twin.drawn(off(p, side, sg * (box + eps)), L) - (fl + TUNNEL.pave);
          if (h > 0 && h < top + CUTTING.above) {
            slit = Math.max(slit, h);
            if (h > 0.05) slitLen += len / n / 2;
          }
        }
      }
    }
    // At the passage's edges, 0.5 to 15 m in from the face: the ground under the wall's top.
    let passage = 0;
    const dirIn = end === 0 ? 1 : -1;
    for (let d = 0.5; d <= TUNNEL.open; d += 1) {
      const s = t.portals[end] + dirIn * d;
      if (s < t.portals[0] || s > t.portals[1]) break;
      const p = tunnelPoint(t, s, R).normalize();
      const q = tunnelPoint(t, s + dirIn * 0.5, R).normalize();
      const side = sideAt(p, q);
      for (const sg of [-1, 1]) {
        const wallTop = tunnelFloor(t, s) + TUNNEL.spring + OPENING.margin;
        passage = Math.max(
          passage,
          wallTop - twin.drawn(off(p, side, sg * (t.halfWidth + eps)), L),
        );
      }
    }
    out[L] = { faceAxis, faceLip, faceHang, slit, slitLen, passage };
  }
  return { levels: out };
}
