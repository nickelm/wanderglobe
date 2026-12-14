/**
 * The mountain-forest study (TODO.md, Known Gaps, 2026-12-12): why a tall range's
 * upper country carries no trees — the Grarn Range on seed 1983. The relief is
 * the final world's (WP-2.87: `finalReliefOf` swaps the eroded ranges and their
 * names into the coarse graph, as the app does). For every named range it then
 * reads the global maps against the valley rule of WP-2.60 (D-302,
 * src/world/forest.ts): the cells' representative heights and their mean valley
 * floors (the display map) against the treeline, the rule's firing (an unfired
 * alpine/tundra/moor cell keeps a base of at most 0.12, a fired one takes 0.75 or
 * more, so 150/255 separates them), the tile kernel's slope gate (`forestSlope`
 * in src/world/gpu/tileSynth.ts) and the biome mix. It also recounts D-302's
 * fired cells (3,165 on seed 1983) and measures WP-2.108 (D-559): the floors of
 * line-straddling cells that now carry forest, and the lee shelter the tree
 * line's flank shift takes from the prevailing wind.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/mountainForest.preview.ts --silent=false
 *   env: SEED (1983), TRES (128), GRES (512)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { DEG } from '../src/core/units';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { Biome, BIOME_NAMES } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { FeatureKind, FEATURE_KIND_NAMES } from '../src/world/graph/graph';
import { finalReliefOf } from '../src/world/geography/finalRelief';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { TREE_LINE, treeLineShape, treeLineShelter } from '../src/world/snowLine';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

/** The tile kernel's slope gate (`forestSlope`): thins past the first, bares past the second. */
const FOREST_SLOPE: readonly [number, number] = [0.7, 1.05];
/** A fired valley-rule cell carries at least Taiga's 0.75; unfired at most 0.12. */
const FIRED = 150;

const median = (v: readonly number[]): number => {
  if (v.length === 0) return NaN;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1] ?? NaN;
};
const pct = (n: number, d: number): string => (d === 0 ? '—' : `${((100 * n) / d).toFixed(1)}%`);
const m = (v: number): string => `${Math.round(v)} m`;

it('measures the mountain forest against the treeline', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = Number(process.env.SEED ?? 1983);
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const { world: tectonic, global } = await previewWorld(
    gpu,
    params,
    Number(process.env.TRES ?? COARSE_RESOLUTION),
    Number(process.env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
  );
  // The final relief (WP-2.87): the eroded ranges and their names, as the app
  // shows them, swapped into the coarse graph in place.
  finalReliefOf(built.graph, global, params);
  const { height, uplift, finish } = global;
  const { biome, forest, treeline } = finish;
  const gGrid = new CubeGrid(global.n);
  const coarseGrid = new CubeGrid(built.graph.resolution);
  const features = built.graph.features;
  const relief = features.layers.relief;
  if (!relief) throw new Error('the graph has no relief layer');

  // D-302's recount: alpine, tundra and moorland cells the valley rule wooded.
  const ATM = new Set<number>([Biome.Alpine, Biome.Tundra, Biome.Moorland]);
  let firedTotal = 0;
  let atmCells = 0;
  for (let c = 0; c < biome.length; c++) {
    if (ATM.has(biome[c]!)) {
      atmCells++;
      if (forest[c]! >= FIRED) firedTotal++;
    }
  }
  console.log(
    `valley rule: ${firedTotal} of ${atmCells} alpine/tundra/moorland cells wooded ` +
      `(D-302 counted 3,165 fired on seed 1983)`,
  );

  // The display maps' mean valley floor (physical m), on its own grid.
  let floor: Float32Array | null = null;
  let floorGrid: CubeGrid | null = null;
  const vf = finish.display?.valleyFloor;
  if (vf) {
    const dn = Math.round(Math.sqrt(vf.length / 6));
    if (dn >= 2 && dn * dn * 6 === vf.length) {
      floor = vf;
      floorGrid = new CubeGrid(dn);
    } else console.log('valley floor map present but not a cube grid; floors skipped');
  } else console.log('no valley floor map in the stored world; floors not measured');

  const scratch = new Vec3d();
  /** The global cell under any grid cell, through its center direction. */
  const toGlobal = (grid: CubeGrid, cell: number): number => {
    scratch.x = grid.centers[cell * 3]!;
    scratch.y = grid.centers[cell * 3 + 1]!;
    scratch.z = grid.centers[cell * 3 + 2]!;
    return gGrid.cellOfDirection(scratch);
  };
  /** The steepest slope (m/m) at a global cell over its edge neighbors, global scale. */
  const slopeAt = (cell: number): number => {
    const h = height[cell]!;
    const cx = gGrid.centers[cell * 3]!;
    const cy = gGrid.centers[cell * 3 + 1]!;
    const cz = gGrid.centers[cell * 3 + 2]!;
    let s = 0;
    for (let k = 0; k < 4; k++) {
      const nb = gGrid.neighbors4[cell * 4 + k]!;
      const dot =
        cx * gGrid.centers[nb * 3]! +
        cy * gGrid.centers[nb * 3 + 1]! +
        cz * gGrid.centers[nb * 3 + 2]!;
      const d = Math.acos(Math.min(1, Math.max(-1, dot))) * params.radius;
      if (d > 0) s = Math.max(s, Math.abs(height[nb]! - h) / d);
    }
    return s;
  };

  // The prevailing wind of the climate stage (WP-2.108, D-559): the tectonic maps, each
  // global cell reading the tectonic cell its center falls in, as the tile kernel packs it.
  const windN = tectonic.info.resolution;
  const windEast = tectonic.maps.windEast;
  const windNorth = tectonic.maps.windNorth;
  const windAt = (cell: number): [number, number] => {
    const n = global.n;
    const face = Math.floor(cell / (n * n));
    const j = Math.floor((cell % (n * n)) / n);
    const i = cell % n;
    const t =
      (face * windN + Math.floor(((j + 0.5) * windN) / n)) * windN +
      Math.floor(((i + 0.5) * windN) / n);
    return [windEast[t] ?? 0, windNorth[t] ?? 0];
  };

  /** The gradient vector (m/m) at a global cell: central differences over the opposite
   * neighbors of each face axis, as the kernel's flank shift reads it. Null at a seam. */
  const gradientAt = (cell: number): [number, number, number] | null => {
    let gx = 0;
    let gy = 0;
    let gz = 0;
    for (let k = 0; k < 2; k++) {
      const a = gGrid.neighbors4[cell * 4 + 2 * k]!;
      const b = gGrid.neighbors4[cell * 4 + 2 * k + 1]!;
      if (a < 0 || b < 0) return null;
      const ax = gGrid.centers[a * 3]! - gGrid.centers[b * 3]!;
      const ay = gGrid.centers[a * 3 + 1]! - gGrid.centers[b * 3 + 1]!;
      const az = gGrid.centers[a * 3 + 2]! - gGrid.centers[b * 3 + 2]!;
      const chord = Math.hypot(ax, ay, az);
      if (chord < 1e-12) return null;
      const arc = 2 * Math.asin(Math.min(1, chord / 2)) * params.radius;
      const dh = (height[a]! - height[b]!) / arc;
      gx += (dh * ax) / chord;
      gy += (dh * ay) / chord;
      gz += (dh * az) / chord;
    }
    return [gx, gy, gz];
  };

  // Every relief-layer feature's global cells, coarse cells deduplicated onto the
  // global grid.
  const cellsOf = new Map<number, Set<number>>();
  for (let c = 0; c < relief.length; c++) {
    const f = relief[c]!;
    if (f < 0) continue;
    let set = cellsOf.get(f);
    if (!set) cellsOf.set(f, (set = new Set()));
    set.add(toGlobal(coarseGrid, c));
  }

  const ranges: number[] = [];
  for (let f = 0; f < features.count; f++)
    if (features.kind[f] === FeatureKind.Range) ranges.push(f);
  ranges.sort((a, b) => features.size[b]! - features.size[a]!);
  if (ranges.length === 0) {
    console.log('no named ranges on this world');
    return;
  }

  // Every feature's name by kind, to identify the range in question (Grarn).
  const grarn: string[] = [];
  const byKind = new Map<number, string[]>();
  for (let i = 0; i < features.count; i++) {
    const name = features.names[i] ?? '';
    if (name.toLowerCase().includes('grarn'))
      grarn.push(`${FEATURE_KIND_NAMES[features.kind[i]!]} ${name}`);
    const list = byKind.get(features.kind[i]!) ?? [];
    list.push(name);
    byKind.set(features.kind[i]!, list);
  }
  console.log(
    grarn.length > 0 ? `Grarn: ${grarn.join('; ')}` : `no feature named Grarn on seed ${seed}`,
  );
  for (const [k, names] of byKind) console.log(`  ${FEATURE_KIND_NAMES[k]}: ${names.join(', ')}`);

  // The range the question is about: the one the Grarn feature (a wonder, the Grarn
  // Glacier) stands in — by the relief layer at its anchor, else the nearest range.
  let grarnRange = -1;
  const gi = features.names.findIndex((n) => n?.toLowerCase().includes('grarn'));
  if (gi >= 0) {
    scratch.x = features.anchor[gi * 3]!;
    scratch.y = features.anchor[gi * 3 + 1]!;
    scratch.z = features.anchor[gi * 3 + 2]!;
    const gLat = Math.asin(scratch.y) / DEG;
    const gLon = Math.atan2(scratch.x, scratch.z) / DEG;
    const rid = features.layers.relief[coarseGrid.cellOfDirection(scratch)]!;
    if (rid >= 0 && features.kind[rid] === FeatureKind.Range) {
      grarnRange = rid;
      console.log(
        `${features.names[gi]} at ${gLat.toFixed(1)}°, ${gLon.toFixed(1)}° stands in ${features.names[rid]}`,
      );
    } else {
      let best = -1;
      let bestDot = -2;
      for (const f of ranges) {
        const dot =
          scratch.x * features.anchor[f * 3]! +
          scratch.y * features.anchor[f * 3 + 1]! +
          scratch.z * features.anchor[f * 3 + 2]!;
        if (dot > bestDot) {
          bestDot = dot;
          best = f;
        }
      }
      grarnRange = best;
      console.log(
        `${features.names[gi]} at ${gLat.toFixed(1)}°, ${gLon.toFixed(1)}° lies in no named range; ` +
          `nearest is ${features.names[best]} (${(Math.acos(Math.min(1, bestDot)) * params.radius / 1000).toFixed(0)} km)`,
      );
    }
  }

  const band = TREE_LINE.band;
  const analyze = (f: number) => {
    const cells = [...(cellsOf.get(f) ?? [])];
    const hs = cells.map((c) => height[c]!);
    const ts = cells.map((c) => treeline[c]!);
    let above = 0; // representative ground above the line's band
    let krummholz = 0; // within the ±band
    let below = 0;
    let fired = 0;
    let atm = 0;
    let thin = 0; // global slope over the kernel's first gate
    let bareSlope = 0; // over the second
    let floorUnder = 0; // mean floor at least a band under the line
    let floorOver = 0;
    let straddleWooded = 0; // floor under, representative above: wooded (WP-2.108, D-559)
    let straddleBare = 0; // ...and still bare
    const underBy: number[] = []; // how far the floor lies under the line
    const aboveBy: number[] = []; // how far the representative ground stands above
    const shelters: number[] = []; // the lee shelter's line move on the shaped flanks
    let windE = 0; // the mean prevailing wind over those flanks
    let windNn = 0;
    let windCells = 0;
    const bio = new Map<number, number>();
    for (const c of cells) {
      const h = height[c]!;
      const t = treeline[c]!;
      if (h > t + band) {
        above++;
        aboveBy.push(h - t);
      } else if (h >= t - band) krummholz++;
      else below++;
      const b = biome[c]!;
      bio.set(b, (bio.get(b) ?? 0) + 1);
      if (ATM.has(b)) {
        atm++;
        if (forest[c]! >= FIRED) fired++;
      }
      const s = slopeAt(c);
      if (s > FOREST_SLOPE[0]) thin++;
      if (s > FOREST_SLOPE[1]) bareSlope++;
      // The lee shelter (WP-2.108, D-559): the line's move on this flank by the
      // prevailing wind, with the kernel's ramps over the slope and the uplift.
      const grad = gradientAt(c);
      if (grad) {
        const shape = treeLineShape(
          Math.hypot(grad[0], grad[1], grad[2]),
          uplift[c]!,
        );
        if (shape > 0) {
          const wind = windAt(c);
          windE += wind[0];
          windNn += wind[1];
          windCells++;
          shelters.push(
            shape *
              treeLineShelter(
                [
                  gGrid.centers[c * 3]!,
                  gGrid.centers[c * 3 + 1]!,
                  gGrid.centers[c * 3 + 2]!,
                ],
                grad,
                wind[0],
                wind[1],
              ),
          );
        }
      }
      if (floor && floorGrid) {
        // The display cell under this global cell, through its direction.
        scratch.x = gGrid.centers[c * 3]!;
        scratch.y = gGrid.centers[c * 3 + 1]!;
        scratch.z = gGrid.centers[c * 3 + 2]!;
        const fl = floor[floorGrid.cellOfDirection(scratch)]!;
        if (fl < t - band) {
          floorUnder++;
          underBy.push(t - fl);
          if (h >= t && ATM.has(b)) {
            if (forest[c]! >= FIRED) straddleWooded++;
            else straddleBare++;
          }
        } else floorOver++;
      }
    }
    return {
      cells,
      hs,
      ts,
      above,
      krummholz,
      below,
      fired,
      atm,
      thin,
      bareSlope,
      floorUnder,
      floorOver,
      straddleWooded,
      straddleBare,
      underBy,
      aboveBy,
      shelters,
      windE: windCells ? windE / windCells : 0,
      windNn: windCells ? windNn / windCells : 0,
      windCells,
      bio,
    };
  };

  const analyzed = new Map(ranges.map((f) => [f, analyze(f)]));
  const shelterText = (s: readonly number[]): string =>
    s.length === 0
      ? '—'
      : `${m(Math.min(...s))} to ${m(Math.max(...s))}, median ${m(median(s))}; ` +
        // Lee and windward flanks pair up, so the median of both cancels: the
        // typical move is the median of the absolute one.
        `median |move| ${m(median(s.map(Math.abs)))}`;
  console.log(`\n${ranges.length} named ranges, by area:`);
  for (const f of ranges) {
    const a = analyzed.get(f)!;
    console.log(
      `  ${features.names[f] ?? `feature ${f}`}: ${(features.size[f]! / 1e6).toFixed(0)} km², ` +
        `top ${m(features.height[f]!)}, mean ${m(features.measure[f]!)}, ${a.cells.length} cells, ` +
        `line median ${m(median(a.ts))}, rep. above line ${pct(a.above, a.cells.length)}, ` +
        `fired ${a.fired}/${a.atm}, slope > ${FOREST_SLOPE[0]} ${pct(a.thin, a.cells.length)}` +
        (floor
          ? `, floors under line ${pct(a.floorUnder, a.cells.length)}, ` +
            `straddle ${a.straddleWooded} wooded / ${a.straddleBare} bare`
          : '') +
        `, lee shelter ${shelterText(a.shelters)}`,
    );
  }

  const target =
    (grarnRange >= 0 && ranges.includes(grarnRange)
      ? grarnRange
      : ranges.find((f) => (features.names[f] ?? '').toLowerCase().includes('grarn'))) ??
    ranges[0]!;
  const a = analyzed.get(target)!;
  const lat = Math.asin(features.anchor[target * 3 + 1]!) / DEG;
  const lon = Math.atan2(features.anchor[target * 3]!, features.anchor[target * 3 + 2]!) / DEG;
  const mix = [...a.bio.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 4)
    .map(([b, n]) => `${BIOME_NAMES[b] ?? b} ${pct(n, a.cells.length)}`)
    .join(', ');
  console.log(`\n${features.names[target] ?? `feature ${target}`} at ${lat.toFixed(1)}°, ${lon.toFixed(1)}°:`);
  console.log(
    `  cell heights ${m(Math.min(...a.hs))} to ${m(Math.max(...a.hs))}, median ${m(median(a.hs))}; ` +
      `treeline ${m(Math.min(...a.ts))} to ${m(Math.max(...a.ts))}, median ${m(median(a.ts))}`,
  );
  console.log(
    `  representative ground: ${pct(a.below, a.cells.length)} below the line, ` +
      `${pct(a.krummholz, a.cells.length)} in the ±${band} m band, ${pct(a.above, a.cells.length)} above ` +
      `(median ${m(median(a.aboveBy))} above)`,
  );
  console.log(`  biome mix: ${mix}`);
  console.log(`  valley rule fired on ${a.fired} of ${a.atm} alpine/tundra/moorland cells`);
  console.log(
    `  global-grid slope over ${FOREST_SLOPE[0]}: ${pct(a.thin, a.cells.length)}, ` +
      `over ${FOREST_SLOPE[1]}: ${pct(a.bareSlope, a.cells.length)} (a lower bound on the fine slope the kernel gates)`,
  );
  if (floor) {
    console.log(
      `  mean floors at least ${band} m under the line on ${pct(a.floorUnder, a.cells.length)} of cells ` +
        `(median ${m(median(a.underBy))} under), over it on ${pct(a.floorOver, a.cells.length)}; ` +
        `${a.straddleWooded + a.straddleBare} cells straddle (floor under the line, representative above): ` +
        `${a.straddleWooded} wooded, ${a.straddleBare} still bare (WP-2.108, D-559)`,
    );
  }
  if (a.windCells > 0) {
    console.log(
      `  prevailing wind toward ${(Math.atan2(a.windE, a.windNn) / DEG).toFixed(0)}° at ` +
        `${Math.hypot(a.windE, a.windNn).toFixed(2)} of the prevailing-wind field's relative ` +
        `scale over the shaped flanks; lee shelter ${shelterText(a.shelters)} of line`,
    );
  }

  const out = {
    seed,
    firedTotal,
    atmCells,
    ranges: ranges.map((f) => {
      const s = analyzed.get(f)!;
      return {
        name: features.names[f] ?? f,
        areaKm2: features.size[f]! / 1e6,
        top: features.height[f]!,
        mean: features.measure[f]!,
        cells: s.cells.length,
        medianTreeline: median(s.ts),
        medianHeight: median(s.hs),
        above: s.above,
        krummholz: s.krummholz,
        below: s.below,
        fired: s.fired,
        atm: s.atm,
        thinSlope: s.thin,
        bareSlope: s.bareSlope,
        floorUnder: s.floorUnder,
        straddleWooded: s.straddleWooded,
        straddleBare: s.straddleBare,
        medianFloorUnder: median(s.underBy),
        medianAboveBy: median(s.aboveBy),
        leeShelter: {
          cells: s.shelters.length,
          median: s.shelters.length ? median(s.shelters) : null,
          min: s.shelters.length ? Math.min(...s.shelters) : null,
          max: s.shelters.length ? Math.max(...s.shelters) : null,
        },
        wind: {
          towardDeg: s.windCells ? (Math.atan2(s.windE, s.windNn) / DEG) : null,
          /** The field's relative scale (0..1), not m/s. */
          relativeSpeed: s.windCells ? Math.hypot(s.windE, s.windNn) : null,
        },
      };
    }),
  };
  const dir = join(import.meta.dirname, 'out');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `mountain-forest-${seed}.json`), JSON.stringify(out, null, 2));
  console.log(`\nwrote tools/out/mountain-forest-${seed}.json`);
});
