/**
 * Carving by the ground (P-042's _Ground-dependent carving_, D-496, WP-2.95a): how a road's banks
 * are cut and filled in the rock or cover they pass through. The rock function (P-040,
 * `geology/rockAt.ts`) gives, at each point of a road, the cover over the bedrock and its
 * thickness (the rockhead's depth) and the bedrock the cut reaches; this module turns them into
 * the bank's figures, `CARVE_WORDS` per point, which the corridor carries to the stack (stack.ts
 * interpolates them along each segment; gpuEdits.ts reads the same values):
 *
 * 0. **rockRun**: the cut face's run in bedrock (m across per m of rise), from the table's face
 *    angle: steep split faces in granite, near vertical in limestone, crumbling in shale, gentle
 *    in serpentine;
 * 1. **coverRun**: the cut's run in the cover above the rockhead (earth 1 : 1.75, dune sand
 *    1 : 2.75, loess near vertical);
 * 2. **fillRun**: the fill's run, by what the fill is made of: the cover's soil where a cover
 *    lies, else the broken rock of the bedrock (granite 1 : 1.3);
 * 3. **rockhead**: the cover's thickness at the point (m; 0 where the bedrock is bare);
 * 4. **berm**: the ledge's width where a cut passes from the cover into the bedrock (m);
 * 5. **bench**: the width of the benches hard rock takes every `CARVE.benchEvery` m of the face's
 *    height (m; 0 for none);
 * 6. **crest**: the crest's rounding radius (m of height): weathered, 0.5 m in hard rock to 4 m
 *    in sand.
 *
 * **The cut bank** at offset b beyond the formation's edge (the runs' noise and the age already
 * in b): the rock face rises from the formation by `rockRise`, flat benches every `benchEvery` m
 * of height (each rising `benchRise` across, so the face's height is a strictly rising function
 * of b and its inverse is continuous), up to the rockhead (the ground so far less the cover's
 * thickness); there a berm; above it the cover's slope to the ground:
 *
 *   up(b) = min(rockRise(b), hr + max(0, b − rockRiseInverse(hr) − min(berm, hr)) / coverRun)
 *
 * with hr the rockhead's height over the design; where the cut does not reach the rockhead
 * (hr ≤ 0), the cover's slope alone, up(b) = b / coverRun. The fill falls at 1 : fillRun. Every
 * piece is continuous in b, the ground and the figures, so a change of rock along a road (the
 * figures interpolated between two points) never steps.
 *
 * The figures are P-042's table; every figure is a tuning value (D-586).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { newRockSample, RockFunction } from '../geology/rockAt';
import type { RockSample } from '../geology/rockAt';
import { RockKind, ROCK_KIND_COUNT } from '../geology/rocks';
import type { GeologyRecord } from '../geology/record';

/** Values per point of a corridor's carving (see the module's comment for their order). */
export const CARVE_WORDS = 7;

/** The carving's fixed figures (tuning values; P-042, D-586). */
export const CARVE = {
  /** Hard rock's benches stand every this many m of the face's height. */
  benchEvery: 9,
  /** A bench rises this many m per m across (so the face's height keeps rising). */
  benchRise: 0.1,
  /** The berm at the rockhead (P-042: 0.5 to 2 m). */
  berm: 1.5,
  /** A cover thinner than this is no cover for the carving (m). */
  thinCover: 0.25,
} as const;

/** One ground's carving: the face's angle (deg) or run, the fill's run, the crest, the benches. */
export interface CarveKind {
  /** The cut face's angle (deg from level). */
  faceDeg: number;
  /** The fill's run (m across per m of fall). */
  fillRun: number;
  /** The crest's rounding radius (m of height). */
  crest: number;
  /** The benches' width (m); 0 for none. */
  bench: number;
}

/**
 * P-042's carving table, by `RockKind` (D-586). The hard crystalline rocks (granite, gneiss,
 * quartzite, basalt) take steep split faces at 65 to 75° with benches, their fill broken rock at
 * 1 : 1.3; the clean bedded rocks (limestone, dolomite, marble, sandstone) near vertical, 80 to
 * 84°; the crumbling ones (shale, slate, schist) 45 to 58°; tuff and conglomerate steep and soft;
 * serpentine and evaporite gentle and slick; the covers their own slopes (earth and clay 1 : 1.75,
 * loess near vertical, dune sand at its repose).
 */
export const CARVING: readonly CarveKind[] = (() => {
  const t: CarveKind[] = new Array<CarveKind>(ROCK_KIND_COUNT);
  const hard = { fillRun: 1.3, crest: 0.75, bench: 2.5 };
  const clean = { fillRun: 1.4, crest: 0.5, bench: 0 };
  const crumbling = { fillRun: 1.6, crest: 1.5, bench: 0 };
  const soft = { fillRun: 1.5, crest: 0.75, bench: 0 };
  const slick = { fillRun: 2, crest: 2, bench: 0 };
  const earth = { faceDeg: deg(1.75), fillRun: 2, crest: 3.5, bench: 0 };
  t[RockKind.None] = { faceDeg: 45, fillRun: 1.5, crest: 2, bench: 0 };
  t[RockKind.Granite] = { faceDeg: 65, ...hard };
  t[RockKind.Gneiss] = { faceDeg: 65, ...hard };
  t[RockKind.Quartzite] = { faceDeg: 70, ...hard };
  t[RockKind.Basalt] = { faceDeg: 75, ...hard };
  t[RockKind.Limestone] = { faceDeg: 82, ...clean };
  t[RockKind.Dolomite] = { faceDeg: 84, ...clean };
  t[RockKind.Marble] = { faceDeg: 80, ...clean };
  t[RockKind.Sandstone] = { faceDeg: 80, ...clean };
  t[RockKind.Shale] = { faceDeg: 45, ...crumbling };
  t[RockKind.Slate] = { faceDeg: 58, ...crumbling };
  t[RockKind.Schist] = { faceDeg: 52, ...crumbling };
  t[RockKind.Tuff] = { faceDeg: 78, ...soft };
  t[RockKind.Conglomerate] = { faceDeg: 75, ...soft };
  t[RockKind.Serpentine] = { faceDeg: 40, ...slick };
  t[RockKind.Evaporite] = { faceDeg: 35, ...slick };
  t[RockKind.Alluvium] = { ...earth };
  t[RockKind.Till] = { ...earth };
  t[RockKind.AshFall] = { ...earth };
  t[RockKind.Loess] = { faceDeg: 80, fillRun: 1.5, crest: 1, bench: 0 };
  t[RockKind.DuneSand] = { faceDeg: deg(2.75), fillRun: 3, crest: 4, bench: 0 };
  return t;
})();

/** The angle (deg) of a run of `run` m across per m of rise. */
function deg(run: number): number {
  return (exact.atan(1 / run) * 180) / Math.PI;
}

/** The run (m across per m of rise) of a face at `faceDeg`. */
export function runOf(faceDeg: number): number {
  return 1 / exact.tan((faceDeg * Math.PI) / 180);
}

/** The carving's words of the plain banks (`CORRIDOR_BANKS`: cut 1 : 1, fill 1 : 1.5), no cover. */
export function plainCarve(
  out: Float64Array = new Float64Array(CARVE_WORDS),
  at = 0,
): Float64Array {
  const k = CARVING[RockKind.None]!;
  out[at] = runOf(k.faceDeg);
  out[at + 1] = runOf(k.faceDeg);
  out[at + 2] = k.fillRun;
  out[at + 3] = 0;
  out[at + 4] = 0;
  out[at + 5] = 0;
  out[at + 6] = k.crest;
  return out;
}

/**
 * The rock's figures along a road, from the rock function: per point the carving's words
 * (`CARVE_WORDS`), from the point's direction, its ground (the unedited height, m) and its design.
 */
export class Carver {
  private readonly rocks: RockFunction;
  private readonly s: RockSample = newRockSample();

  constructor(record: GeologyRecord) {
    this.rocks = new RockFunction(record);
  }

  /** The ground at `dir` (`ground`, `design` in m), into `out` at `at`; its rocks in `kinds`. */
  carve(
    dir: Readonly<Vec3d>,
    ground: number,
    design: number,
    out: Float64Array,
    at: number,
    kinds?: { cover: number; bedrock: number },
  ): void {
    const s = this.s;
    // The cover at the surface: its kind and thickness.
    this.rocks.sample(dir, ground - 0.05, s, ground);
    const depth = s.cover && s.coverDepth > CARVE.thinCover ? s.coverDepth : 0;
    const coverKind = depth > 0 ? s.rock : RockKind.None;
    // The bedrock the cut reaches: at the middle of the cut below the rockhead, else under the
    // surface (a fill's broken rock where no cover lies).
    const head = ground - depth;
    const h = design < head ? (design + head) / 2 : head - 0.05;
    this.rocks.sample(dir, h, s);
    const bedrock = s.bedrock;
    const rock = CARVING[bedrock] ?? CARVING[RockKind.None]!;
    const cover = CARVING[coverKind] ?? CARVING[RockKind.None]!;
    out[at] = runOf(rock.faceDeg);
    out[at + 1] = depth > 0 ? runOf(cover.faceDeg) : out[at]!;
    out[at + 2] = depth > 0 ? cover.fillRun : rock.fillRun;
    out[at + 3] = depth;
    out[at + 4] = depth > 0 ? CARVE.berm : 0;
    out[at + 5] = rock.bench;
    // The crest is the cover's where the cut's top lies in it.
    out[at + 6] = depth > 0 ? cover.crest : rock.crest;
    if (kinds) {
      kinds.cover = coverKind;
      kinds.bedrock = bedrock;
    }
  }
}

/** The height of one bench period: the face's `benchEvery` m and the bench's own rise. */
function period(rockRun: number, bench: number): { across: number; rise: number } {
  return {
    across: CARVE.benchEvery * rockRun + bench,
    rise: CARVE.benchEvery + CARVE.benchRise * bench,
  };
}

/** The rock face's rise (m) at `b` m from its foot: `rockRun` across per m, benches `bench` m wide. */
export function rockRise(b: number, rockRun: number, bench: number): number {
  if (!(bench > 0)) return b / rockRun;
  const p = period(rockRun, bench);
  const k = Math.floor(b / p.across);
  const r = b - k * p.across;
  const face = CARVE.benchEvery * rockRun;
  return k * p.rise + (r < face ? r / rockRun : CARVE.benchEvery + CARVE.benchRise * (r - face));
}

/** Where (m from the foot) the rock face reaches the height `h` (`rockRise`'s inverse). */
export function rockRiseInverse(h: number, rockRun: number, bench: number): number {
  if (!(bench > 0)) return h * rockRun;
  const p = period(rockRun, bench);
  const k = Math.floor(h / p.rise);
  const r = h - k * p.rise;
  return (
    k * p.across +
    (r < CARVE.benchEvery
      ? r * rockRun
      : CARVE.benchEvery * rockRun + (r - CARVE.benchEvery) / CARVE.benchRise)
  );
}

/**
 * The cut bank's rise over the design (m) at `b` m beyond the formation's edge: the rock face to
 * the rockhead `hr` m over the design, the berm, the cover's slope above (see the module's
 * comment).
 */
export function cutRise(
  b: number,
  hr: number,
  rockRun: number,
  coverRun: number,
  berm: number,
  bench: number,
): number {
  if (!(hr > 0)) return b / coverRun;
  const rock = rockRise(b, rockRun, bench);
  const top = rockRiseInverse(hr, rockRun, bench);
  // The rock face to the rockhead, then the berm and the cover above, piecewise: a cover steeper
  // than its rock (loess over shale) must not let the rock's line take over above the rockhead.
  // The berm no wider than the rock face is high, so a cut that just reaches the rockhead has none.
  if (b <= top) return rock;
  return hr + Math.max(0, b - top - Math.min(berm, hr)) / coverRun;
}

/** The WGSL twin of `rockRise`, `rockRiseInverse` and `cutRise` (gpuEdits.ts includes it). */
export const CARVE_WGSL = /* wgsl */ `
fn eRockRise(b: f32, run: f32, bench: f32) -> f32 {
  if (!(bench > 0.0)) { return b / run; }
  let pa = ${f(CARVE.benchEvery)} * run + bench;
  let pr = ${f(CARVE.benchEvery)} + ${f(CARVE.benchRise)} * bench;
  let k = floor(b / pa);
  let r = b - k * pa;
  let face = ${f(CARVE.benchEvery)} * run;
  return k * pr + select(${f(CARVE.benchEvery)} + ${f(CARVE.benchRise)} * (r - face), r / run, r < face);
}
fn eRockRiseInverse(h: f32, run: f32, bench: f32) -> f32 {
  if (!(bench > 0.0)) { return h * run; }
  let pa = ${f(CARVE.benchEvery)} * run + bench;
  let pr = ${f(CARVE.benchEvery)} + ${f(CARVE.benchRise)} * bench;
  let k = floor(h / pr);
  let r = h - k * pr;
  return k * pa + select(${f(CARVE.benchEvery)} * run + (r - ${f(CARVE.benchEvery)}) / ${f(CARVE.benchRise)}, r * run, r < ${f(CARVE.benchEvery)});
}
fn eCutRise(b: f32, hr: f32, rockRun: f32, coverRun: f32, berm: f32, bench: f32) -> f32 {
  if (!(hr > 0.0)) { return b / coverRun; }
  let top = eRockRiseInverse(hr, rockRun, bench);
  if (b <= top) { return eRockRise(b, rockRun, bench); }
  return hr + max(0.0, b - top - min(berm, hr)) / coverRun;
}
`;

function f(x: number): string {
  return Number.isInteger(x) ? `${x}.0` : String(x);
}
