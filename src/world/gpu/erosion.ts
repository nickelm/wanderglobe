/**
 * Stage: hydraulic (stream-power) and thermal erosion on the global grid
 * (design doc, pipeline step 4).
 *
 * First, closed depressions are filled to `prefill` of their depth (sediment-
 * filled basins). Then each iteration, all in Earth-like reference meters so
 * the tuning does not depend on reliefScale:
 *  1. Every `fillEvery` iterations, refresh the depression-filled routing
 *     surface W with Planchon–Darboux passes, W = max(h, min_nb W + ε). The
 *     first fill starts from W = ∞ on land and converges in about one pass
 *     per cell of drainage path; later fills warm-start from the previous W,
 *     which stays at or above the new fixed point as erosion lowers spills.
 *     (Starting below the fixed point would creep up by ε per pass on flats.)
 *     W is used only for routing: closed basins keep their low terrain
 *     (lakes) but still pass their flow on through the outlet.
 *  2. Receivers: steepest descent on W over the 8 seam-aware neighbors.
 *  3. Drainage: `flowPasses` Jacobi passes of A_i = a_i·P_i + Σ donors A_j,
 *     gathered (no atomics). Drainage converges along with the erosion, as in
 *     Schott et al. 2023.
 *  4. Incision: implicit stream power (Braun & Willett 2013, Jacobi form),
 *     h' = (h + U + F·h_r) / (1 + F) with F = K·dt·A^m / L. A cell is never
 *     cut below its receiver. The uplift U rebounds toward the pre-erosion
 *     height (depression-filled, so it does not restore noise pits), so valleys deepen in proportion to drainage while ridges hold,
 *     and closed hollows below W slowly fill with sediment.
 *     Plus linear hillslope diffusion on land.
 *  5. Thermal: symmetric pairwise exchange wherever the slope between two
 *     neighbors exceeds the talus angle. Conserves material and is race-free.
 *
 * Rock (P-040, WP-2.70). With a rock map (`geology/rockMap.ts`) each iteration
 * asks which rock crops out at the current surface: the reference height is
 * carried to the physical height the rock is laid out for by the landform gain
 * over the valley floor (below, refreshed with the routing surface), and the
 * rock's column is walked there. The rock sets the incision's erodibility K
 * (P-040's profiles over the unit's hardness), the talus of the slope it holds
 * (a pair of cells takes the higher one's rock, so the exchange stays
 * symmetric) and, for soluble rock, a karst flow loss: a share
 * min(0.8, σ · P / P₀) of the surface flow, at most the rain of `sinkCells`
 * cells, sinks into a groundwater store that follows the drainage underground
 * and returns at the first cell of insoluble rock downstream: a spring. Small
 * valleys on limestone hang dry; a river arriving from other ground keeps its
 * flow and cuts a gorge. Without a rock map (worlds stored before the
 * geology), a blurred erodibility map scales the incision and the talus.
 *
 * Ocean cells (h ≤ 0) are base level and do not erode by flow. Land never
 * erodes below a small height above sea level, so coastlines stay put.
 *
 * Landforms: back in physical meters, relief above the local
 * valley floor keeps Earth's proportions instead of shrinking with the planet.
 * The valley floor V is the eroded height's minimum within LANDFORM.radius,
 * smoothed; on land h_phys = (h + (gain − 1) · blur(h − V)) · reliefScale,
 * the relief above the floor blurred over a few cells (LANDFORM.smoothing).
 * The coast and the broad valley floors stay where erosion left them; slopes
 * and ridges rise. A breach pass then lowers any cell the gain left above a
 * cell that drained into it, so the gain makes no new lakes. Drainage is
 * recomputed afterwards on the CPU, as always.
 *
 * Climate reads the Earth-like elevation: the valley
 * floor at the planet's scale plus the landform above it at Earth's
 * (`earthElevation` in climate.ts). The floor goes to map "valleyFloor"
 * (physical m). Landmass-scale height keeps scale.
 *
 * Maps on the grid: in "height" (physical m), "uplift" and "precipitation";
 * out "height" plus "flow" (drainage area, km² · m/yr of rain) and "receiver".
 */
import { CUBE_FACE_COUNT } from '../../core/coords';
import { ROCK_MAP_WGSL } from '../geology/rockMap';
import type { RockMap } from '../geology/rockMap';
import type { GlobalGrid } from './globalGrid';
import { LINEAR_ID_WGSL } from './gpuContext';

export const EROSION_TUNING = {
  /** Erosion iterations at erosionStrength 1. */
  iterations: 1200,
  /** Drainage-area exponent m in K·A^m·S (n = 1). */
  m: 0.45,
  /** K·dt in the incision factor F = K·dt·A^m / L, with A in km²·(m/yr) and L in m. */
  kdt: 4,
  flowPasses: 4,
  /** Hillslope diffusion: fraction of the gap to the 4-neighbor mean closed per iteration. */
  diffusion: 0.002,
  /**
   * Rebound toward the pre-erosion height: U = rebound · (h0 − h) per
   * iteration. Ridges, which drain little, stay near their tectonic height,
   * while valleys with large drainage cut down. This keeps the large-scale
   * relief (ranges, plateaus) without a separate rescale.
   */
  rebound: 0.001,
  /**
   * Sediment infill of closed hollows: fraction of the gap to the routing
   * surface W filled per iteration (0.0008 fills about 60 % over 1,200
   * iterations). Noise leaves many small pits; real land has few such lakes.
   */
  infill: 0.0008,
  /**
   * Before erosion, fill every closed depression to this fraction of its
   * depth: intermontane basins full of sediment. Detail noise leaves about
   * 15 % of the land in closed hollows; only the deepest stay lakes.
   */
  prefill: 0.85,
  /** Talus slope (rise over run, reference meters) for thermal erosion; tan 31°. */
  talus: 0.6,
  /** Fraction of the excess slope moved per neighbor pair per iteration (≤ 1/16 for stability). */
  thermalRate: 0.05,
  /** Planchon–Darboux gradient across filled flats (reference m per cell). */
  fillEpsilon: 0.02,
  fillEvery: 25,
  /** Fill passes per refresh (the first fill runs until it converges). */
  fillPasses: 48,
  /** Lowest reference height land may erode to (m). */
  minLand: 2,
  /** Iterations per GPU submission (keeps the browser responsive). */
  chunk: 5,
};

export type ErosionTuning = typeof EROSION_TUNING;

/**
 * Landform relief: the gain on relief above the local valley
 * floor, and the radius (m) over which the floor is the lowest ground, about
 * half the 40 km wavelength that splits landforms (hills, valleys, ridges)
 * from landmasses (ranges, plateaus, continents).
 */
export const LANDFORM = {
  gain: 12,
  radius: 20_000,
  /**
   * Blur passes on the relief above the floor before the gain: the stepwise
   * descent of a channel across the grid is not magnified into terraces, and
   * valleys narrower than a few cells keep their eroded depth.
   */
  smoothing: 2,
  /**
   * Breach passes after the gain, and the drop (reference m) a cell keeps below
   * its donors: the blur raises narrow channels toward their banks, which made
   * closed hollows (9.5 % of the land became lakes); breaching cuts them open
   * downstream, as an overflow would.
   */
  breachPasses: 128,
  breachDrop: 0.05,
  /**
   * Physical height (m) above which land rises at `peakCompression` of the
   * rate, so the tallest massifs end near Earth's highest peaks (about 8 km)
   * rather than 11 km. Monotone, so drainage is unchanged.
   */
  peakSoftLimit: 6500,
  peakCompression: 0.4,
  /**
   * The coast's floor (D-409, WP-2.81). The valley floor is the lowest ground within `radius`,
   * which at a coast is the sea floor, so the gain counted the near sea's depth into the coast's
   * relief and lifted every coast hundreds of meters. On land the floor now stands no lower than
   * sea level (`floorAtSea`), so a coast starts low with the land's own relief behind it; on hard
   * rock (erodibility under `hardK`, granite, gneiss, quartzite, basalt, dolomite, massive
   * limestone and marble) the sea's depth times `hardShare` is back in the floor, blended by the
   * erodibility, for tall coasts and cliffs (twice the depth, which lifted every coast before:
   * the hard coasts stand taller than generator 15's, D-406). Ground within about `mouthCells` cells of a river's
   * mouth (drainage of `mouthFlow` km²·m/yr, from a drawn river's 20 m³/s to a large one's
   * 300) keeps its floor at sea level, for estuaries, deltas and marsh. `floorAtSea` false is
   * generator 15's floor.
   */
  floorAtSea: true,
  hardShare: 2,
  hardK: [0.45, 0.7] as [number, number],
  mouthFlow: [600, 10_000] as [number, number],
  mouthCells: 3,
};

/**
 * Glacial landforms, carved into the amplified surface after the
 * breach: ground an ice age would have covered (Earth-like annual mean below
 * `iceTemperature` °C, full by `iceFull`), spread `iceSpread` cells downhill and
 * around as valley glaciers, turns valleys into troughs and deepens their floors.
 *
 * - **Troughs.** Within `troughRadius` cells, x = (h − floor) / (top − floor) is
 *   remapped to x^`troughPower`: floors widen and flatten, walls steepen toward
 *   the shoulders (a U-shaped cross section instead of a V).
 * - **Overdeepening.** Valley floors (x below `floorShare`) with drainage area
 *   above `deepenArea` km²·m/yr sink by up to `deepen` physical m, scaled by the ice
 *   and by the drainage. Where the ice thins toward its end the cut ends, so the
 *   floor rises again downstream: long lakes behind the old terminus (Lake Como,
 *   the Swedish mountain lakes). Drainage, lakes and rivers come from the CPU
 *   pass afterwards, as always.
 * - **Fjords**. Where a deep, iced trough's local floor reaches
 *   the sea, its floor may sink below sea level and the sea floods it.
 */
export const GLACIAL = {
  iceTemperature: 3,
  iceFull: -2,
  iceSpread: 12,
  troughRadius: 3,
  troughPower: 1.8,
  floorShare: 0.3,
  deepen: 350,
  deepenArea: 200,
};

/**
 * Rock in the erosion (P-040, WP-2.70): karst flow loss and its springs. Tuning values chosen
 * for look.
 */
export const ROCK_EROSION = {
  /** The largest share of a cell's surface flow that sinks into soluble rock. */
  karstShare: 0.8,
  /** Rainfall (mm/yr) at which rock of solubility 1 sinks `karstShare` of its flow. */
  karstRain: 1000,
  /**
   * A cell sinks at most the rain of this many cells: a valley on limestone hangs dry, while
   * a river arriving from other ground loses little and cuts a gorge.
   */
  sinkCells: 6,
  /** Groundwater (km²·m/yr) a spring returns at least, to be listed (`FinishResult.springs`). */
  springMin: 10,
  /**
   * Hillslope diffusion times the rock's erodibility to this power: soft rock creeps into
   * graded slopes, hard rock keeps its edges (0: the same for every rock).
   */
  diffusionByRock: 1,
  /**
   * The landform gain's smoothing of the relief above the valley floor stops at rock contacts:
   * neighbors whose erodibility differs by more than this factor are left out, so a scarp where
   * hard rock meets soft keeps its step through the gain (0: smooth across, as without rock). The
   * coastline is no contact: the sea's zero relief is always in the smoothing (D-408).
   */
  contactRatio: 1.5,
};

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const RCV_MASK = 0x0fffffff;

export interface ErosionOptions {
  reliefScale: number;
  radius: number;
  erosionStrength: number;
  tuning?: Partial<ErosionTuning>;
  /** Landform relief settings; gain 1 leaves the eroded relief as it is. */
  landform?: Partial<typeof LANDFORM>;
  /** Glacial landform settings; deepen 0 and troughPower 1 turn them off. */
  glacial?: Partial<typeof GLACIAL>;
  /**
   * The rock map: the erosion reads the rock at its current surface each iteration and leaves
   * map "spring" (groundwater returned per cell, km²·m/yr). Without it, map "erodibility".
   */
  rock?: RockMap;
  rockTuning?: Partial<typeof ROCK_EROSION>;
  onProgress?: (fraction: number) => void;
}

/** Runs erosion in place on grid map "height". Resolves when the GPU has finished. */
export async function runErosion(grid: GlobalGrid, opts: ErosionOptions): Promise<void> {
  const t = { ...EROSION_TUNING, ...opts.tuning };
  const lf = { ...LANDFORM, ...opts.landform };
  const gl = { ...GLACIAL, ...opts.glacial };
  const rk = { ...ROCK_EROSION, ...opts.rockTuning };
  const gpu = grid.gpu;
  const n = grid.n;
  if (CUBE_FACE_COUNT * n * n > RCV_MASK) throw new RangeError(`Grid ${n} too large`);
  const cellLength = ((Math.PI / 2) * opts.radius) / n;
  const cellAreaKm2 = (4 * Math.PI * opts.radius * opts.radius) / grid.cellCount / 1e6;

  const head = /* wgsl */ `${grid.wgsl}${LINEAR_ID_WGSL}
const RELIEF: f32 = ${f(opts.reliefScale)};
const CELL_L: f32 = ${f(cellLength)};
const CELL_AREA: f32 = ${f(cellAreaKm2)};
const SQRT2: f32 = 1.41421356;
const RCV_MASK: u32 = ${RCV_MASK}u;
fn neighborDist(k: i32) -> f32 { return select(CELL_L, CELL_L * SQRT2, k >= 4); }
// Depth of a cell below the filled surface. W still at its "infinite" start
// (no path to the sea yet, e.g. a world with no ocean) counts as no hollow.
fn fillGap(w: f32, h: f32) -> f32 { return select(0.0, max(w - h, 0.0), w < 1.0e29); }
`;
  const main = (body: string) => /* wgsl */ `
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let id = linearId(gid, nwg);
  if (id >= CELL_COUNT) { return; }
  let c = i32(id);
${body}
}`;

  const toRef = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> hPhys: array<f32>;
@group(0) @binding(1) var<storage, read_write> h: array<f32>;
@group(0) @binding(2) var<storage, read_write> w: array<f32>;
@group(0) @binding(3) var<storage, read_write> h0: array<f32>;
${main(
  // Planchon–Darboux converges quickly only from above: land starts "infinitely" high.
  '  h[id] = hPhys[id] / RELIEF;\n  w[id] = select(h[id], 1.0e30, h[id] > 0.0);\n  h0[id] = h[id];',
)}`);

  // Landform relief: the valley floor V by a minimum filter, then a blur.
  const floorMin = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(`  var m = vIn[id];
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { m = min(m, vIn[nb]); }
  }
  vOut[id] = m;`)}`);
  const floorBlur = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(`  var sum = 2.0 * vIn[id];
  var wsum = 2.0;
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { sum += vIn[nb]; wsum += 1.0; }
  }
  vOut[id] = sum / wsum;`)}`);
  // The coast's floor (D-409): river mouths, a land cell by the sea with a river's drainage,
  // spread a few cells; then on land the floor no lower than sea level but on hard rock, where a
  // share of the sea's depth stays in it.
  const mouthSeed = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> area: array<f32>;
@group(0) @binding(2) var<storage, read_write> mouth: array<f32>;
${main(`  var m = 0.0;
  if (h[id] > 0.0) {
    var bySea = false;
    for (var k = 0; k < 8; k++) {
      let nb = neighbor(c, k);
      if (nb >= 0 && h[nb] <= 0.0) { bySea = true; }
    }
    if (bySea) { m = smoothstep(${f(lf.mouthFlow[0])}, ${f(lf.mouthFlow[1])}, area[id]); }
  }
  mouth[id] = m;`)}`);
  const mouthSpread = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(`  var m = vIn[id];
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { m = max(m, ${f(1 - 1 / (lf.mouthCells + 1))} * vIn[nb]); }
  }
  vOut[id] = m;`)}`);
  const coastFloor = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> rock: array<vec4f>;
@group(0) @binding(2) var<storage, read> mouth: array<f32>;
@group(0) @binding(3) var<storage, read_write> valleyFloor: array<f32>;
${main(`  let v = valleyFloor[id];
  if (h[id] <= 0.0 || v >= 0.0) { return; }
  // No erosion ran (rock unset, K 0): no hard rock.
  let k = rock[id].x;
  let hard = select(0.0, 1.0 - smoothstep(${f(lf.hardK[0])}, ${f(lf.hardK[1])}, k), k > 0.0);
  valleyFloor[id] = v * ${f(lf.hardShare)} * hard * (1.0 - mouth[id]);`)}`);
  // Relief above the floor (0 at sea), then blurred by floorBlur, then the gain.
  const aboveFloor = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> valleyFloor: array<f32>;
@group(0) @binding(2) var<storage, read_write> above: array<f32>;
${main(`  let hc = h[id];
  above[id] = select(0.0, max(hc - min(valleyFloor[id], hc), 0.0), hc > 0.0);`)}`);
  const amplify = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> above: array<f32>;
@group(0) @binding(2) var<storage, read_write> hA: array<f32>;
${main(`  let hc = h[id];
  hA[id] = select(hc, hc + ${f(lf.gain - 1)} * above[id], hc > 0.0);`)}`);
  // Breach: where the eroded surface ran downhill from a donor to this cell, the
  // amplified one must too, so the gain makes no new hollows. A lowered cell may
  // now stand above its own receiver's level; later passes carry the cut on.
  // Erosion lakes, whose routing runs uphill over the spill, are left alone.
  const breach = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> rcv: array<u32>;
@group(0) @binding(2) var<storage, read> hIn: array<f32>;
@group(0) @binding(3) var<storage, read_write> hOut: array<f32>;
${main(`  let hc = h[id];
  var m = hIn[id];
  if (hc > 0.0) {
    for (var k = 0; k < 8; k++) {
      let nb = neighbor(c, k);
      if (nb < 0 || nb == c) { continue; }
      if ((rcv[nb] & RCV_MASK) == u32(c) && h[nb] > hc) { m = min(m, hIn[nb] - ${f(lf.breachDrop)}); }
    }
    m = max(m, hc);
  }
  hOut[id] = m;`)}`);
  const toPhys = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> hA: array<f32>;
@group(0) @binding(1) var<storage, read_write> hPhys: array<f32>;
${main(`  var p = hA[id] * RELIEF;
  if (p > ${f(lf.peakSoftLimit)}) { p = ${f(lf.peakSoftLimit)} + (p - ${f(lf.peakSoftLimit)}) * ${f(lf.peakCompression)}; }
  hPhys[id] = p;`)}`);
  // Glacial landforms. Ice from the Earth-like temperature of the
  // amplified surface (reference m) over the valley floor (physical m).
  const iceSource = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> hA: array<f32>;
@group(0) @binding(1) var<storage, read> floorPhys: array<f32>;
@group(0) @binding(2) var<storage, read> seaT: array<f32>;
@group(0) @binding(3) var<storage, read_write> ice: array<f32>;
${main(`  let h = hA[id] * RELIEF;
  let fl = floorPhys[id];
  let earth = min(max(h, 0.0), fl) / RELIEF + max(h - fl, 0.0);
  let t = seaT[id] - 0.0065 * earth;
  ice[id] = select(0.0, smoothstep(${f(gl.iceTemperature)}, ${f(gl.iceFull)}, t), hA[id] > 0.0);`)}`);
  const iceSpread = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(`  var m = vIn[id];
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { m = max(m, 0.93 * vIn[nb]); }
  }
  vOut[id] = m;`)}`);
  const localMax = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(`  var m = vIn[id];
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { m = max(m, vIn[nb]); }
  }
  vOut[id] = m;`)}`);
  const glaciate = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> hA: array<f32>;
@group(0) @binding(1) var<storage, read> lo: array<f32>;
@group(0) @binding(2) var<storage, read> hi: array<f32>;
@group(0) @binding(3) var<storage, read> ice: array<f32>;
@group(0) @binding(4) var<storage, read> area: array<f32>;
@group(0) @binding(5) var<storage, read_write> hOut: array<f32>;
${main(`  let h = hA[id];
  let g = ice[id];
  if (h <= 0.0 || g <= 0.0) { hOut[id] = h; return; }
  let fl = min(lo[id], h);
  let span = max(hi[id] - fl, 1e-3);
  let x = clamp((h - fl) / span, 0.0, 1.0);
  var hn = mix(h, fl + span * pow(x, ${f(gl.troughPower)}), g);
  let valley = 1.0 - smoothstep(0.0, ${f(gl.floorShare)}, x);
  let drain = smoothstep(${f(gl.deepenArea)}, ${f(4 * gl.deepenArea)}, area[id]);
  hn -= ${f(gl.deepen)} / RELIEF * g * g * valley * drain;
  // Fjords: a deep, iced trough whose floor reaches the sea within
  // the trough radius may sink below sea level, so the sea floods it.
  let fjord = lo[id] <= 0.0 && g > 0.5 && valley * drain > 0.3;
  hOut[id] = select(max(hn, ${f(t.minLand)}), hn, fjord);`)}`);

  // The valley floor for climate: physical m on land, 0 at sea.
  const writeFloor = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> valleyFloor: array<f32>;
@group(0) @binding(2) var<storage, read_write> floorPhys: array<f32>;
${main(`  let hc = h[id];
  var p = max(min(valleyFloor[id], hc), 0.0) * RELIEF;
  if (p > ${f(lf.peakSoftLimit)}) { p = ${f(lf.peakSoftLimit)} + (p - ${f(lf.peakSoftLimit)}) * ${f(lf.peakCompression)}; }
  floorPhys[id] = select(0.0, p, hc > 0.0);`)}`);

  const prefill = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read_write> h: array<f32>;
@group(0) @binding(1) var<storage, read> w: array<f32>;
${main(`  let hc = h[id];
  if (hc > 0.0) { h[id] = hc + ${f(t.prefill)} * fillGap(w[id], hc); }`)}`);

  const fill = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> wIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> wOut: array<f32>;
${main(`  let hc = h[id];
  if (hc <= 0.0) { wOut[id] = hc; return; }
  var m = 3.4e38;
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { m = min(m, wIn[nb]); }
  }
  wOut[id] = max(hc, m + ${f(t.fillEpsilon)});`)}`);

  const receivers = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> w: array<f32>;
@group(0) @binding(2) var<storage, read_write> rcv: array<u32>;
${main(`  let wc = w[id];
  var best = u32(c);
  var bestK = 8u;
  var bestS = 0.0;
  if (h[id] > 0.0) {
    for (var k = 0; k < 8; k++) {
      let nb = neighbor(c, k);
      if (nb < 0) { continue; }
      let s = (wc - w[nb]) / neighborDist(k);
      if (s > bestS) { bestS = s; best = u32(nb); bestK = u32(k); }
    }
  }
  rcv[id] = best | (bestK << 28u);`)}`);

  // Drainage with the karst's groundwater: soluble rock sinks a share of the surface flow (rock.z)
  // into the store, which follows the receivers underground and comes back up at the first cell
  // whose rock holds no karst.
  const flow = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> rcv: array<u32>;
@group(0) @binding(1) var<storage, read> rain: array<f32>;
@group(0) @binding(2) var<storage, read> aIn: array<f32>;
@group(0) @binding(3) var<storage, read_write> aOut: array<f32>;
@group(0) @binding(4) var<storage, read> gIn: array<f32>;
@group(0) @binding(5) var<storage, read_write> gOut: array<f32>;
@group(0) @binding(6) var<storage, read> rock: array<vec4f>;
${main(`  let own = CELL_AREA * max(rain[id], 0.0) / 1000.0;
  var a = own;
  var g = 0.0;
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb < 0) { continue; }
    if ((rcv[nb] & RCV_MASK) == u32(c) && nb != c) { a += aIn[nb]; g += gIn[nb]; }
  }
  let share = rock[id].z;
  if (share > 0.0) {
    let lost = min(share * a, ${f(rk.sinkCells)} * own);
    a -= lost;
    g += lost;
  } else {
    a += g;
    g = 0.0;
  }
  aOut[id] = a;
  gOut[id] = g;`)}`);
  // Springs: the groundwater that comes back up at a cell (land whose rock holds no karst).
  const springs = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> rcv: array<u32>;
@group(0) @binding(1) var<storage, read> gIn: array<f32>;
@group(0) @binding(2) var<storage, read> rock: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> spring: array<f32>;
${main(`  var g = 0.0;
  let r = rock[id];
  if (r.w >= 0.0 && r.z <= 0.0) {
    for (var k = 0; k < 8; k++) {
      let nb = neighbor(c, k);
      if (nb < 0) { continue; }
      if ((rcv[nb] & RCV_MASK) == u32(c) && nb != c) { g += gIn[nb]; }
    }
  }
  spring[id] = g;`)}`);

  const incise = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> hIn: array<f32>;
@group(0) @binding(1) var<storage, read> rcv: array<u32>;
@group(0) @binding(2) var<storage, read> area: array<f32>;
@group(0) @binding(3) var<storage, read_write> hOut: array<f32>;
@group(0) @binding(4) var<storage, read> h0: array<f32>;
@group(0) @binding(5) var<storage, read> w: array<f32>;
@group(0) @binding(6) var<storage, read> rock: array<vec4f>;
${main(`  let hc = hIn[id];
  if (hc <= 0.0) { hOut[id] = hc; return; }
  // Closed hollows below the routing surface fill with sediment.
  let u = ${f(t.rebound)} * max(h0[id] - hc, 0.0) + ${f(t.infill)} * fillGap(w[id], hc);
  var hn = hc + u;
  let r = rcv[id];
  let rc = r & RCV_MASK;
  if (rc != id) {
    let hr = hIn[rc];
    if (hc > hr) {
      let F = ${f(t.kdt)} * rock[id].x * pow(max(area[id], 1e-6), ${f(t.m)}) / neighborDist(i32(r >> 28u));
      hn = (hc + u + F * hr) / (1.0 + F);
    }
  }
  var sum = 0.0;
  for (var k = 0; k < 4; k++) { sum += max(hIn[neighbor(c, k)], 0.0); }
  hn += ${f(t.diffusion)} * ${rk.diffusionByRock && opts.rock ? `pow(rock[id].x, ${f(rk.diffusionByRock)})` : '1.0'} * (0.25 * sum - hc);
  hOut[id] = max(hn, ${f(t.minLand)});`)}`);

  const thermal = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> hIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> hOut: array<f32>;
@group(0) @binding(2) var<storage, read> rock: array<vec4f>;
${main(`  let hc = hIn[id];
  // Hard rock stands steeper than weak rock. A pair takes the talus of its higher cell's rock,
  // which holds the slope, so both cells agree and the exchange conserves material.
  let talus = rock[id].y;
  var dh = 0.0;
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb < 0) { continue; }
    let diff = hIn[nb] - hc;
    let excess = abs(diff) - select(talus, rock[nb].y, diff > 0.0) * neighborDist(k);
    if (excess > 0.0) { dh += sign(diff) * ${f(t.thermalRate)} * excess; }
  }
  var hn = hc + dh;
  // Thermal creep must not turn land into sea or sea into land.
  if (hc > 0.0) { hn = max(hn, ${f(t.minLand)}); } else { hn = min(hn, 0.0); }
  hOut[id] = hn;`)}`);

  // The rock at the current surface: erodibility, talus, karst share and rock kind (−1 at sea).
  const peak = (v: string) =>
    `if (${v} > ${f(lf.peakSoftLimit)}) { ${v} = ${f(lf.peakSoftLimit)} + (${v} - ${f(lf.peakSoftLimit)}) * ${f(lf.peakCompression)}; }`;
  const rockAtSurface = opts.rock
    ? gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> valleyFloor: array<f32>;
@group(0) @binding(2) var<storage, read> rmCells: array<vec4u>;
@group(0) @binding(3) var<storage, read> rmIntrusions: array<vec2f>;
@group(0) @binding(4) var<storage, read> rmUnits: array<vec4f>;
@group(0) @binding(5) var<storage, read> rmColumns: array<vec2u>;
@group(0) @binding(6) var<storage, read> rain: array<f32>;
@group(0) @binding(7) var<storage, read_write> rock: array<vec4f>;
${ROCK_MAP_WGSL}
// The physical height the rock is laid out for: the landform gain over the valley floor.
fn physAt(i: u32) -> f32 {
  let hc = h[i];
  let fl = ${lf.floorAtSea ? 'max(valleyFloor[i], 0.0)' : 'valleyFloor[i]'};
  var p = (hc + ${f(lf.gain - 1)} * max(hc - min(fl, hc), 0.0)) * RELIEF;
  ${peak('p')}
  return p;
}
${main(`  let hc = h[id];
  if (hc <= 0.0) { rock[id] = vec4f(1.0, ${f(t.talus)}, 0.0, -1.0); return; }
  let p = physAt(id);
  // The band limit: the bed plane's step (folds, dip) to the land neighbors of the same column.
  let col = rockColumn(id);
  let b = rockPlane(id);
  var g = 0.0;
  for (var k = 0; k < 4; k++) {
    let nb = neighbor(c, k);
    if (nb < 0 || h[nb] <= 0.0 || rockColumn(u32(nb)) != col) { continue; }
    g = max(g, abs(rockPlane(u32(nb)) - b));
  }
  let s = surfaceRock(id, p, g);
  let k = min(u32(s.x), ROCK_KINDS - 1u);
  let share = min(${f(rk.karstShare)}, ROCK_SOLUBILITY[k] * max(rain[id], 0.0) / ${f(rk.karstRain)});
  rock[id] = vec4f(ROCK_K[k] / s.y, ${f(t.talus)} * ROCK_TALUS[k] * s.y, share, f32(k));`)}`)
    : null;
  // The last of the striping: a cell whose rock differs from both its neighbors along a row or a
  // column, which agree, takes theirs (a band one cell wide the plane's limit lets through where
  // the surface's slope narrows it).
  const rockDespeckle = opts.rock
    ? gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> rIn: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> rOut: array<vec4f>;
${main(`  let r = rIn[id];
  var o = r;
  if (r.w >= 0.0) {
    for (var k = 0; k < 4; k += 2) {
      let a = neighbor(c, k);
      let b = neighbor(c, k + 1);
      if (a < 0 || b < 0) { continue; }
      let ra = rIn[a];
      // Same rock: K, talus and kind (the karst share follows each cell's rain).
      let rb = rIn[b];
      if (ra.w >= 0.0 && all(ra.xyw == rb.xyw) && any(ra.xyw != r.xyw)) { o = ra; break; }
    }
  }
  rOut[id] = o;`)}`)
    : null;
  // The smoothing of the relief above the floor, within one rock: contacts keep their steps.
  // The sea is no rock (its K of 1 is a placeholder): a coast's cells smooth with the sea's
  // zero relief as before the rock (generator 13), or hard-rock coasts would keep the gain's
  // full relief at the shore and stand half as tall again (the WP-2.70 follow-up, D-408).
  const contactBlur =
    opts.rock && rk.contactRatio > 1
      ? gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
@group(0) @binding(2) var<storage, read> rock: array<vec4f>;
${main(`  var sum = 2.0 * vIn[id];
  var wsum = 2.0;
  let kc = log(rock[id].x);
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0 && (rock[nb].w < 0.0 || abs(log(rock[nb].x) - kc) <= ${f(Math.log(rk.contactRatio))})) { sum += vIn[nb]; wsum += 1.0; }
  }
  vOut[id] = sum / wsum;`)}`)
      : null;
  // Worlds without a rock map: the blurred erodibility, its talus, no karst.
  const rockLegacy = gpu.kernel(`${head}
@group(0) @binding(0) var<storage, read> h: array<f32>;
@group(0) @binding(1) var<storage, read> erod: array<f32>;
@group(0) @binding(2) var<storage, read_write> rock: array<vec4f>;
${main(`  let e = erod[id];
  rock[id] = vec4f(e, ${f(t.talus)} * clamp(inverseSqrt(e), 0.6, 1.6), 0.0, select(-1.0, 0.0, h[id] > 0.0));`)}`);

  // Buffers.
  const hPhys = grid.get('height');
  const rain = grid.get('precipitation');
  for (const name of [
    'erosion.h',
    'erosion.h2',
    'erosion.h0',
    'erosion.w',
    'erosion.w2',
    'flow',
    'erosion.a2',
    'erosion.g',
    'erosion.g2',
    'erosion.v',
    'erosion.v2',
  ]) {
    grid.map(name);
  }
  const rcv = grid.map('receiver', 'u32');
  const count = grid.cellCount;
  const rock = gpu.storage(16 * count, 'erosion.rock');
  const rockRaw = opts.rock ? gpu.storage(16 * count, 'erosion.rockRaw') : null;
  const rockMap = opts.rock
    ? [
        gpu.storageFrom(opts.rock.cells, 'rock map cells'),
        gpu.storageFrom(opts.rock.intrusions, 'rock map intrusions'),
        gpu.storageFrom(opts.rock.units, 'rock map units'),
        gpu.storageFrom(opts.rock.columns, 'rock map columns'),
      ]
    : [];
  if (opts.rock && opts.rock.n !== n) throw new RangeError('The rock map is for another grid');
  // Erodibility from the rock; uniform where the caller gave neither rock map nor erodibility.
  if (!opts.rock && !grid.has('erodibility'))
    grid.upload('erodibility', new Float32Array(count).fill(1));
  // The valley floor (reference m) of the surface in erosion.h, into erosion.v.
  const floorCells = Math.max(1, Math.round(lf.radius / cellLength));
  const valleyFloorOf = (src: string, dst: string, tmp: string) => {
    gpu.copy(grid.get(src), grid.get(dst));
    for (let p = 0; p < floorCells; p++) {
      gpu.dispatchLinear(floorMin, [grid.get(dst), grid.get(tmp)], count);
      grid.swap(dst, tmp);
    }
    for (let p = 0; p < 2 * floorCells; p++) {
      gpu.dispatchLinear(floorBlur, [grid.get(dst), grid.get(tmp)], count);
      grid.swap(dst, tmp);
    }
  };
  const rockStep = () => {
    if (rockAtSurface && rockDespeckle && rockRaw) {
      gpu.dispatchLinear(
        rockAtSurface,
        [grid.get('erosion.h'), grid.get('erosion.v'), ...rockMap, rain, rockRaw],
        count,
      );
      gpu.dispatchLinear(rockDespeckle, [rockRaw, rock], count);
    } else
      gpu.dispatchLinear(rockLegacy, [grid.get('erosion.h'), grid.get('erodibility'), rock], count);
  };

  gpu.dispatchLinear(
    toRef,
    [hPhys, grid.get('erosion.h'), grid.get('erosion.w'), grid.get('erosion.h0')],
    count,
  );
  // Ping-pong helpers keep the latest result in the first-named map.
  const fillPasses = (passes: number) => {
    for (let p = 0; p < passes; p++) {
      gpu.dispatchLinear(
        fill,
        [grid.get('erosion.h'), grid.get('erosion.w'), grid.get('erosion.w2')],
        count,
      );
      grid.swap('erosion.w', 'erosion.w2');
    }
  };
  // Initial fill: enough passes to cross the widest basin.
  const initialPasses = 2 * n;
  for (let p = 0; p < initialPasses; p += 64) {
    fillPasses(Math.min(64, initialPasses - p));
    await gpu.finish();
  }
  // Rebound toward the filled surface, so it never recreates the noise's closed pits.
  gpu.copy(grid.get('erosion.w'), grid.get('erosion.h0'));
  gpu.dispatchLinear(prefill, [grid.get('erosion.h'), grid.get('erosion.w')], count);

  const iterations = Math.max(0, Math.round(t.iterations * opts.erosionStrength));
  for (let it = 0; it < iterations; it++) {
    if (it > 0 && it % t.fillEvery === 0) fillPasses(t.fillPasses);
    // The valley floor the rock's height is reckoned from, refreshed with the routing surface.
    if (rockAtSurface && it % t.fillEvery === 0)
      valleyFloorOf('erosion.h', 'erosion.v', 'erosion.v2');
    rockStep();
    gpu.dispatchLinear(receivers, [grid.get('erosion.h'), grid.get('erosion.w'), rcv], count);
    for (let p = 0; p < t.flowPasses; p++) {
      gpu.dispatchLinear(
        flow,
        [
          rcv,
          rain,
          grid.get('flow'),
          grid.get('erosion.a2'),
          grid.get('erosion.g'),
          grid.get('erosion.g2'),
          rock,
        ],
        count,
      );
      grid.swap('flow', 'erosion.a2');
      grid.swap('erosion.g', 'erosion.g2');
    }
    gpu.dispatchLinear(
      incise,
      [
        grid.get('erosion.h'),
        rcv,
        grid.get('flow'),
        grid.get('erosion.h2'),
        grid.get('erosion.h0'),
        grid.get('erosion.w'),
        rock,
      ],
      count,
    );
    gpu.dispatchLinear(thermal, [grid.get('erosion.h2'), grid.get('erosion.h'), rock], count);
    if ((it + 1) % t.chunk === 0 || it === iterations - 1) {
      await gpu.finish();
      opts.onProgress?.((it + 1) / iterations);
    }
  }
  // Springs: where the karst's groundwater comes back up, from the last drainage.
  if (rockAtSurface) {
    if (iterations > 0) {
      gpu.dispatchLinear(springs, [rcv, grid.get('erosion.g'), rock, grid.map('spring')], count);
    } else grid.map('spring');
  }
  // The valley floor: the lowest ground within the landform radius, then smoothed.
  valleyFloorOf('erosion.h', 'erosion.w', 'erosion.w2');
  if (lf.floorAtSea) {
    // The coast's floor (D-409): erosion.h0 and erosion.h2 are free until the relief below.
    gpu.dispatchLinear(
      mouthSeed,
      [grid.get('erosion.h'), grid.get('flow'), grid.get('erosion.h0')],
      count,
    );
    for (let p = 0; p < 2 * lf.mouthCells; p++) {
      gpu.dispatchLinear(mouthSpread, [grid.get('erosion.h0'), grid.get('erosion.h2')], count);
      grid.swap('erosion.h0', 'erosion.h2');
    }
    gpu.dispatchLinear(
      coastFloor,
      [grid.get('erosion.h'), rock, grid.get('erosion.h0'), grid.get('erosion.w')],
      count,
    );
  }
  gpu.dispatchLinear(
    aboveFloor,
    [grid.get('erosion.h'), grid.get('erosion.w'), grid.get('erosion.h0')],
    count,
  );
  for (let p = 0; p < lf.smoothing; p++) {
    if (contactBlur)
      gpu.dispatchLinear(
        contactBlur,
        [grid.get('erosion.h0'), grid.get('erosion.w2'), rock],
        count,
      );
    else gpu.dispatchLinear(floorBlur, [grid.get('erosion.h0'), grid.get('erosion.w2')], count);
    grid.swap('erosion.h0', 'erosion.w2');
  }
  gpu.dispatchLinear(
    writeFloor,
    [grid.get('erosion.h'), grid.get('erosion.w'), grid.map('valleyFloor')],
    count,
  );
  // The amplified surface, in reference meters, into erosion.w (the floor is no longer needed).
  gpu.dispatchLinear(
    amplify,
    [grid.get('erosion.h'), grid.get('erosion.h0'), grid.get('erosion.w')],
    count,
  );
  for (let p = 0; p < lf.breachPasses; p++) {
    gpu.dispatchLinear(
      breach,
      [grid.get('erosion.h'), rcv, grid.get('erosion.w'), grid.get('erosion.w2')],
      count,
    );
    grid.swap('erosion.w', 'erosion.w2');
    if (p % 32 === 31) await gpu.finish();
  }
  // Glacial landforms on the amplified surface in erosion.w.
  if ((gl.troughPower !== 1 || gl.deepen > 0) && grid.has('seaLevelTemperature')) {
    const ice = grid.map('glacier');
    gpu.dispatchLinear(
      iceSource,
      [grid.get('erosion.w'), grid.get('valleyFloor'), grid.get('seaLevelTemperature'), ice],
      count,
    );
    for (let p = 0; p < gl.iceSpread; p++) {
      gpu.dispatchLinear(iceSpread, [grid.get('glacier'), grid.get('erosion.w2')], count);
      grid.swap('glacier', 'erosion.w2');
    }
    for (let p = 0; p < 2; p++) {
      gpu.dispatchLinear(floorBlur, [grid.get('glacier'), grid.get('erosion.w2')], count);
      grid.swap('glacier', 'erosion.w2');
    }
    // Local floor (erosion.h0) and top (erosion.h2) within the trough radius, smoothed.
    gpu.copy(grid.get('erosion.w'), grid.get('erosion.h0'));
    gpu.copy(grid.get('erosion.w'), grid.get('erosion.h2'));
    for (let p = 0; p < gl.troughRadius; p++) {
      gpu.dispatchLinear(floorMin, [grid.get('erosion.h0'), grid.get('erosion.w2')], count);
      grid.swap('erosion.h0', 'erosion.w2');
      gpu.dispatchLinear(localMax, [grid.get('erosion.h2'), grid.get('erosion.w2')], count);
      grid.swap('erosion.h2', 'erosion.w2');
    }
    for (let p = 0; p < gl.troughRadius; p++) {
      gpu.dispatchLinear(floorBlur, [grid.get('erosion.h0'), grid.get('erosion.w2')], count);
      grid.swap('erosion.h0', 'erosion.w2');
      gpu.dispatchLinear(floorBlur, [grid.get('erosion.h2'), grid.get('erosion.w2')], count);
      grid.swap('erosion.h2', 'erosion.w2');
    }
    gpu.dispatchLinear(
      glaciate,
      [
        grid.get('erosion.w'),
        grid.get('erosion.h0'),
        grid.get('erosion.h2'),
        grid.get('glacier'),
        grid.get('flow'),
        grid.get('erosion.w2'),
      ],
      count,
    );
    grid.swap('erosion.w', 'erosion.w2');
  }
  gpu.dispatchLinear(toPhys, [grid.get('erosion.w'), hPhys], count);
  await gpu.finish();
  for (const name of [
    'erosion.h',
    'erosion.h2',
    'erosion.h0',
    'erosion.w',
    'erosion.w2',
    'erosion.a2',
    'erosion.g',
    'erosion.g2',
    'erosion.v',
    'erosion.v2',
  ]) {
    grid.release(name);
  }
  rock.destroy();
  rockRaw?.destroy();
  for (const b of rockMap) b.destroy();
}
