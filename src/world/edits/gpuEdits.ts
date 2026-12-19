/**
 * The GPU twin of the edit stack (WP-2.14b, D-079, WP-2.92): `EditStack.evaluate` and `cover`
 * in WGSL, for the kernel that writes the terrain's finest tiles on the GPU
 * (render/common/terrain/detailKernel.ts). The TypeScript in stack.ts stays the reference, the
 * CPU twin every point query uses; a GPU test bounds the difference of the heights at a
 * centimeter.
 *
 * **Precision.** A unit direction in float32 is off by up to 6 · 10⁻⁸, 3 cm on the 500 km
 * planet, which a cutting's bank turns into 3 cm of height. So the GPU works in meters relative
 * to an **anchor** near the point: the kernel gives each vertex the offset from its anchor
 * (`cutLocal`, from angle differences, precise to about 10⁻⁶ of the offset), and the operators
 * of each anchor are packed here with their positions relative to it, subtracted in float64. An
 * anchor is a fixed point of a lattice chosen from the vertex's own position, so every tile
 * that shares a vertex computes it from the same numbers and gets the same bits: a piece that
 * one tile lists and another does not lies out of reach of the vertex and adds nothing.
 *
 * **Heights** (D-675) get the same anchoring one dimension over. In absolute meters at 9 km a
 * float32 rounds at a millimetre, and the walk's long chain of blends and banks gathers
 * centimetres off the CPU's float64 reference, where the unedited surface, a short chain,
 * stays within one. So every elevation a record carries — a spline segment's design heights,
 * a plane's or a cone's z — is packed relative to the anchor's **ground**, the global height
 * field at the anchor (`DetailOptions.anchorGround`, a function of the anchor alone, so the
 * shared bits hold), the anchor record carries it as `g0`, and `editHeight` runs the whole
 * stack in those meters, adding the ground back once at its return: the one rounding there.
 *
 * **Layout.** One float32 chunk per job; per anchor, five lists (`AnchorEdits` gives their
 * offsets in the chunk and their counts): the operators of layers 1 to 4 in stack order, each
 * an operator's record of stack.ts (OP_HEAD and OP_PARAMS values), its bounding sphere (the
 * center relative to the anchor and a radius, m: beyond it the kernel skips it), followed, for a spline, by
 * the segments that can reach the anchor's cell (SEG_WORDS each: a and b relative to the anchor
 * (m), zA, zB, the half-widths, the stations, the neighbors' unit directions, the grades past
 * the ends, the carving at a and at b (WP-2.95a); the header's count is the segments packed) and their runs (RUN_WORDS each per
 * RUN_SEGMENTS segments: a sphere round their chords and their widest half-width), and for the
 * other footprints by their geometry (OP_GEOMETRY values, the center relative to the anchor,
 * then the polygon's ring); and the protected channel segments, CHANNEL_WORDS each: a and b
 * (m), the widths at a and b.
 *
 * **Work** (WP-2.92a, D-564). A spline's walk skips a run whose sphere lies farther than the
 * nearest segment found so far, the operator's reach, or (in the blend's passes and the free
 * ends' hold) the band past the nearest within which a segment counts: each segment it skips is
 * one the walk would have passed over or multiplied by exactly 1, so the heights keep their
 * bits; the medial blend still weighs every segment within its band. The bounds stand a meter
 * short of the true distance (RUN_SLACK) for float32. `anchorWork` bounds a vertex's visits from
 * the packed lists, and the detail kernel splits a job's vertices into submissions by it.
 */
import type { Vec3d } from '../../core/vec3d';
import { CHANNEL_PROTECTION } from './channels';
import {
  BED,
  BERM_SHAPE,
  BLEND_CODE,
  CATCH,
  COVER_CODE,
  FOOTPRINT_CODE,
  LAYER,
  MEDIAL,
  OP_GEOMETRY,
  DETAIL,
  OP_DETAIL,
  OP_HEAD,
  OP_PARAMS,
  OP_SHAPE,
  SEG_CARVE,
  SEG_FIELDS,
  SEG_SECTION,
  TARGET_CODE,
} from './stack';
import { TERRACE, TERRACE_LOD } from './terrace';
import { CARVE_WGSL, CARVE_WORDS } from './carving';
import { ORGANIC, SECTION_WORDS, UNDULATION_WAVES } from './organic';
import type { TerrainEdits, TileEditLists } from './terrainEdits';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';

/** Where a packed segment's carving starts (at a, then at b; CARVE_WORDS each, WP-2.95a). */
export const SEG_WORD_CARVE = 20;
/**
 * Where a packed segment's organic surface starts (WP-2.104a): the chord's plane's normal, then
 * the section at a and at b (SECTION_WORDS each).
 */
export const SEG_WORD_SECTION = SEG_WORD_CARVE + 2 * CARVE_WORDS;
/** Floats per spline segment record. */
export const SEG_WORDS = SEG_WORD_SECTION + 3 + 2 * SECTION_WORDS;
/**
 * Segments per run (WP-2.92a): a spline's packed segments are grouped in runs of this many,
 * each with a bounding sphere, so the kernel skips at once the runs that cannot reach a vertex
 * instead of walking every segment the anchor's cell can reach.
 */
export const RUN_SEGMENTS = 8;
/** Floats per run record: the center relative to the anchor (m), the radius, the widest half-width. */
export const RUN_WORDS = 5;
/** How far short of a run's true distance its bound stays (m), for float32's rounding. */
export const RUN_SLACK = 1;
/** Floats per channel segment record. */
export const CHANNEL_WORDS = 8;

/** What `packAnchorEdits` packs (everything by default): the detail kernel's probes (D-565). */
export interface PackFilter {
  /** Whether an operator is packed, by its footprint (FOOTPRINT_CODE) and layer (LAYER). */
  keep?: (footprint: number, layer: number) => boolean;
  /** False: no protected channel is packed. */
  channels?: boolean;
}

/** Where one anchor's lists start in the chunk (floats) and how long they are. */
export interface AnchorEdits {
  nudgeAt: number;
  nudges: number;
  formAt: number;
  forms: number;
  gradeAt: number;
  grades: number;
  holdAt: number;
  holds: number;
  channelAt: number;
  channels: number;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** The near operators a walk visits per layer at most (`eSelect`; more: the whole lists). */
const E_SEL = 12;

/** The edits' functions without loops: both walks share them. */
const EDIT_HELPERS_WGSL = /* wgsl */ `
const E_BOUND = ${OP_HEAD + OP_PARAMS}u;
const E_HEAD = ${OP_HEAD + OP_PARAMS + 4}u;
const E_GEO = ${OP_GEOMETRY}u;
const E_SEG = ${SEG_WORDS}u;
const E_RUN = ${RUN_SEGMENTS}u;
const E_RUN_WORDS = ${RUN_WORDS}u;
fn eRuns(n: u32) -> u32 { return (n + E_RUN - 1u) / E_RUN; }
// Run q of the spline at o (n segments, WP-2.92a): the least distance from p to its chords
// (m), and the least signed distance, each a slack short of float32's rounding.
fn eRunFar(p: vec3f, o: u32, n: u32, q: u32) -> f32 {
  let r = o + E_HEAD + n * E_SEG + q * E_RUN_WORDS;
  return length(p - vec3f(jf(r), jf(r + 1u), jf(r + 2u))) - jf(r + 3u) - ${f(RUN_SLACK)};
}
fn eRunLow(p: vec3f, o: u32, n: u32, q: u32) -> f32 {
  return eRunFar(p, o, n, q) - jf(o + E_HEAD + n * E_SEG + q * E_RUN_WORDS + 4u);
}
fn eSmooth(a: f32, b: f32, x: f32) -> f32 {
  if (b <= a) { return select(1.0, 0.0, x < a); }
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
// The high band of the ground at the point the edits are asked at (editHeight's hi, WP-2.102).
var<private> eHi: f32 = 0.0;
// The render detail in the height the walk was given (h less its data, the terraces' steps
// follow the data alone, WP-2.64b): set by the caller round one call, 0 otherwise.
var<private> eDet: f32 = 0.0;
// The vertex spacing (m) of the mesh the walk draws, for the terraces' level of detail
// (terrace.ts's terraceLod): set by the caller, its parent's round a parent's query; 0 a point.
var<private> eSpace: f32 = 0.0;
// The operator's detail retention at signed distance sd and station s (stack.ts's retentionAt).
fn eKappa(o: u32, sd: f32, s: f32) -> f32 {
  let a = o + ${OP_DETAIL}u;
  let surface = jf(a);
  let bank = jf(a + 1u);
  if (surface == 0.0 && bank == 0.0) { return 0.0; }
  let k = surface + (bank - surface) * eSmooth(0.0, ${f(DETAIL.edge)}, sd);
  return k * eSmooth(jf(a + 4u), jf(a + 5u), s - jf(a + 2u)) * eSmooth(jf(a + 4u), jf(a + 5u), jf(a + 3u) - s);
}
// How much of a candidate lies beside its spline (the beds' hold, EditStack's beside).
fn eBeside(r: u32, overB: f32, overA: f32) -> f32 {
  var b = 1.0;
  if (all(eVec(r + 15u) == vec3f(0.0))) { b *= 1.0 - eSmooth(0.0, ${f(BED.fade)}, overB); }
  if (all(eVec(r + 12u) == vec3f(0.0))) { b *= 1.0 - eSmooth(0.0, ${f(BED.fade)}, overA); }
  return b;
}
// A spline's output with its bed (EditStack.spline's end).
fn eBedOut(goal: f32, weight: f32, cover: f32, bed: bool, sdMin: f32, sb: f32, sw: f32, shw: f32) -> EOut {
  if (!bed) { return EOut(goal, weight, cover, 0.0, 0.0); }
  let b = weight * (1.0 - eSmooth(0.0, ${f(BED.fade)}, sdMin)) * (sb / sw);
  if (!(b > 0.0)) { return EOut(goal, weight, cover, 0.0, 0.0); }
  let q = ${f(BED.near)} / (${f(BED.near)} + max(0.0, sdMin + shw / sw));
  return EOut(goal, weight, cover, b, b * q * q);
}
fn eSmoother(a: f32, b: f32, x: f32) -> f32 {
  if (b <= a) { return select(1.0, 0.0, x < a); }
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}
fn eVec(i: u32) -> vec3f { return vec3f(jf(i), jf(i + 1u), jf(i + 2u)); }
// The nearest point of segment (a, b) to p: its distance (m) and its parameter.
fn eNearest(p: vec3f, a: vec3f, b: vec3f) -> vec2f {
  let ab = b - a;
  let ap = p - a;
  let len2 = dot(ab, ab);
  var t = 0.0;
  if (len2 > 1e-12) { t = clamp(dot(ap, ab) / len2, 0.0, 1.0); }
  return vec2f(length(ap - t * ab), t);
}
fn eSmax(a: f32, b: f32, k: f32) -> f32 {
  if (k <= 0.0) { return max(a, b); }
  let q = max(k - abs(a - b), 0.0);
  return max(a, b) + q * q / (4.0 * k);
}
// The ground after one operator (blendHeight).
fn eBlend(code: f32, e: f32, t: f32, w: f32, k: f32) -> f32 {
  if (code == ${f(BLEND_CODE.set)} || code == ${f(BLEND_CODE.add)}) { return e + w * (t - e); }
  if (code == ${f(BLEND_CODE.max)}) { return e + w * max(0.0, t - e); }
  if (code == ${f(BLEND_CODE.min)}) { return e - w * max(0.0, e - t); }
  if (code == ${f(BLEND_CODE.smax)}) { return e + w * (eSmax(e, t, k) - e); }
  return e + w * (-eSmax(-e, -t, k) - e);
}
// An operator record's length (floats).
fn eOpLen(o: u32) -> u32 {
  let n = u32(jf(o + 3u));
  if (jf(o) == ${f(FOOTPRINT_CODE.spline)}) { return E_HEAD + n * E_SEG + eRuns(n) * E_RUN_WORDS; }
  // A terrace's ring is packed as its edges' lines (packAnchorEdits), three words an edge.
  if (jf(o + 8u) == ${f(TARGET_CODE.terrace)}) { return E_HEAD + E_GEO + 3u * n; }
  return E_HEAD + E_GEO + 2u * n;
}
// Whether any operator of one list's bounding spheres comes within reach of p.
fn eNearList(p: vec3f, at: u32, count: u32, reach: f32) -> bool {
  var o = at;
  for (var i = 0u; i < count; i++) {
    if (length(p - eVec(o + E_BOUND)) <= jf(o + E_BOUND + 3u) + reach) { return true; }
    o += eOpLen(o);
  }
  return false;
}
// Whether any operator of the lists comes within reach of p (the kernels' per-vertex test,
// WP-2.64b): where none does, every edit call within reach returns its ground, so the caller
// may skip them. The channels only hold what an operator raised.
fn eNear(p: vec3f, e: EditLists, reach: f32) -> bool {
  return eNearList(p, e.nudgeAt, e.nudges, reach) || eNearList(p, e.formAt, e.forms, reach) ||
    eNearList(p, e.gradeAt, e.grades, reach) || eNearList(p, e.holdAt, e.holds, reach);
}
// The operators near a vertex (eSelect, WP-2.64b): per layer up to E_SEL record offsets of those
// whose bounding spheres come within reach of it, which the walks then visit instead of their
// lists, when eSelOn. The others add nothing at any point within reach, and the walks skip
// what adds nothing alike (the paint's priorities included), so the heights are the same.
const E_SEL: u32 = ${E_SEL}u;
var<private> eSelOn: bool = false;
var<private> eSel: array<u32, ${4 * E_SEL}>;
var<private> eSelN: array<u32, 4>;
// A terrace whose fade band misses every point within reach of p (its edge-line distance there
// at least the outer edge and reach; the distance is 1-Lipschitz) adds nothing there.
fn eSelShape(p: vec3f, o: u32, reach: f32) -> bool {
  if (jf(o + 8u) != ${f(TARGET_CODE.terrace)}) { return true; }
  let g = o + E_HEAD;
  let d = p - eVec(g);
  let far = jf(o + 5u) + reach;
  return eConvex(g + E_GEO, u32(jf(o + 3u)), dot(d, eVec(g + 3u)), dot(d, eVec(g + 6u)), far) < far;
}
fn eSelList(p: vec3f, layer: u32, at: u32, count: u32, reach: f32) -> bool {
  var o = at;
  var k = 0u;
  for (var i = 0u; i < count; i++) {
    if (length(p - eVec(o + E_BOUND)) <= jf(o + E_BOUND + 3u) + reach && eSelShape(p, o, reach)) {
      if (k >= E_SEL) { return false; }
      eSel[layer * E_SEL + k] = o;
      k++;
    }
    o += eOpLen(o);
  }
  eSelN[layer] = k;
  return true;
}
// Selects the operators of the lists e near p (eSelOn: whether all fit); none near: false.
fn eSelect(p: vec3f, e: EditLists, reach: f32) -> bool {
  eSelOn = eSelList(p, 0u, e.nudgeAt, e.nudges, reach) && eSelList(p, 1u, e.formAt, e.forms, reach) &&
    eSelList(p, 2u, e.gradeAt, e.grades, reach) && eSelList(p, 3u, e.holdAt, e.holds, reach);
  return !eSelOn || eSelN[0] + eSelN[1] + eSelN[2] + eSelN[3] > 0u;
}
fn eFalloff(o: u32, sd: f32) -> f32 {
  let inner = jf(o + 4u);
  let outer = jf(o + 5u);
  if (sd <= inner) { return 1.0; }
  if (sd >= outer) { return 0.0; }
  if (jf(o + 6u) > 0.0) { return 1.0 - eSmoother(inner, outer, sd); }
  return 1.0 - eSmooth(inner, outer, sd);
}
// An operator's target, weight and cover; a bed's weight and its weight in the beds' mean (D-569).
struct EOut { t: f32, w: f32, c: f32, b: f32, n: f32 };
struct ESeg { sd: f32, z: f32, s: f32, hw: f32, overB: f32, overA: f32, t: f32 };
fn eSegSd(p: vec3f, r: u32) -> f32 {
  let n = eNearest(p, eVec(r), eVec(r + 3u));
  return n.x - (jf(r + 8u) + (jf(r + 9u) - jf(r + 8u)) * n.y);
}
// One spline segment at p (splineNear): signed distance, design height and station (run on
// past the spline's ends), half-width, and how far past b and before a along the chord.
fn eSeg(p: vec3f, r: u32) -> ESeg {
  let a = eVec(r);
  let ab = eVec(r + 3u) - a;
  let ap = p - a;
  let len2 = dot(ab, ab);
  var raw = 0.0;
  if (len2 > 1e-12) { raw = dot(ap, ab) / len2; }
  let t = clamp(raw, 0.0, 1.0);
  let d = length(ap - t * ab);
  let len = sqrt(len2);
  var z = jf(r + 6u) + (jf(r + 7u) - jf(r + 6u)) * t;
  var s = jf(r + 10u) + (jf(r + 11u) - jf(r + 10u)) * t;
  if (raw < 0.0 && all(eVec(r + 12u) == vec3f(0.0))) {
    z += jf(r + 18u) * -raw * len;
    s += raw * len;
  } else if (raw > 1.0 && all(eVec(r + 15u) == vec3f(0.0))) {
    z += jf(r + 19u) * (raw - 1.0) * len;
    s += (raw - 1.0) * len;
  }
  let hw = jf(r + 8u) + (jf(r + 9u) - jf(r + 8u)) * t;
  return ESeg(d - hw, z, s, hw, (raw - 1.0) * len, -raw * len, t);
}
// The gate (D-518): a vertex two segments share is counted once.
fn eGate(p: vec3f, r: u32, g: ESeg, widen: f32) -> f32 {
  var w = 1.0;
  if (any(eVec(r + 15u) != vec3f(0.0))) {
    var eb = ${f(MEDIAL.gate)} + widen;
    if (widen < 0.0) { eb = ${f(MEDIAL.gate)} + ${f(MEDIAL.gateShare)} * length(p - eVec(r + 3u)); }
    w *= 1.0 - eSmooth(-eb, 0.0, g.overB);
  }
  let pv = eVec(r + 12u);
  if (any(pv != vec3f(0.0))) {
    var ea = ${f(MEDIAL.gate)} + widen;
    if (widen < 0.0) { ea = ${f(MEDIAL.gate)} + ${f(MEDIAL.gateShare)} * length(p - eVec(r)); }
    let rho = dot(eVec(r) - p, pv);
    w *= 1.0 - eSmooth(0.0, ea, rho) * eSmooth(-ea, 0.0, g.overA);
  }
  return w;
}
// The organic shoulder (organic.ts, WP-2.94a): its wave, two octaves of it, the rounded corner.
fn eWave(x: f32) -> f32 {
  let t = 1.0 - 4.0 * abs(x - floor(x) - 0.5);
  return t * (1.5 - 0.5 * t * t);
}
fn eNoise(s: f32, len: f32, phase: f32) -> f32 {
  return ${f(1 - ORGANIC.octaveWeight)} * eWave(s / len + phase) +
    ${f(ORGANIC.octaveWeight)} * eWave(s / (len * ${f(ORGANIC.octave)}) + 3.0 * phase + 0.5);
}
fn eEase(k: f32, h: f32) -> f32 {
  if (!(k > 0.0)) { return 0.0; }
  return 2.0 * h * k / (2.0 * h + k);
}
fn eSoft(x: f32, r: f32) -> f32 {
  if (!(r > 0.0)) { return x; }
  if (x < r) { return x * x / (2.0 * r); }
  return x - r / 2.0;
}
// How much of the shape acts at station s (organic.ts's shapeAmount: plain before a mouth).
fn eShapeAmount(a: u32, s: f32) -> f32 {
  let fade = jf(a + 15u);
  return eSmooth(jf(a + 13u), jf(a + 13u) + fade, s) * (1.0 - eSmooth(jf(a + 14u) - fade, jf(a + 14u), s));
}
${CARVE_WGSL}
// The carving at the nearest point of the segment at r (WP-2.95a), word w.
fn eCarve(r: u32, t: f32, w: u32) -> f32 {
  let c = r + ${SEG_WORD_CARVE}u + w;
  return jf(c) + (jf(c + ${CARVE_WORDS}u) - jf(c)) * t;
}
// organic.ts's organicShoulder over the shape at a = o + OP_SHAPE; the carving from the
// segment at r where it carries one.
fn eOrganic(a: u32, fill: f32, cut: f32, sd: f32, s: f32, z: f32, e: f32, r: u32, t: f32) -> f32 {
  let k = eShapeAmount(a, s);
  let x = sd - k * jf(a + 7u) * (0.5 + 0.5 * eNoise(s, jf(a + 8u), jf(a + 11u)));
  if (!(x > 0.0)) { return z; }
  let warp = k * jf(a + 5u);
  let w = warp * (0.5 + 0.5 * eNoise(s, jf(a + 6u), jf(a + 10u))) * eSmooth(0.0, ${f(ORGANIC.warpRamp)} * warp, x);
  let b = eSoft(x - w, k * jf(a + 2u));
  let older = jf(a + 12u);
  let n = ((1.0 + (older - 1.0) * k) / older) *
    (1.0 + k * jf(a + 3u) * (0.5 + 0.5 * eNoise(s, jf(a + 4u), jf(a + 9u))));
  if (jf(r + ${SEG_WORD_CARVE}u) > 0.0) {
    let N = n * older;
    let pf = fill / older;
    let pc = cut / older;
    let fr = pf + (eCarve(r, t, 2u) - pf) * k;
    let rr = pc + (eCarve(r, t, 0u) - pc) * k;
    let cr = pc + (eCarve(r, t, 1u) - pc) * k;
    let cdown = b / (fr * N);
    let cup = eCutRise(b / N, e - k * eCarve(r, t, 3u) - z, rr, cr, k * eCarve(r, t, 4u), k * eCarve(r, t, 5u));
    let crest = k * jf(a) * (eCarve(r, t, 6u) / ${f(ORGANIC.crest)});
    let clo = eSmax(e, z - cdown, eEase(k * jf(a + 1u), cdown));
    return -eSmax(-clo, -(z + cup), eEase(crest, cup));
  }
  let down = b / (fill * n);
  let up = b / (cut * n);
  let lo = eSmax(e, z - down, eEase(k * jf(a + 1u), down));
  return -eSmax(-lo, -(z + up), eEase(k * jf(a), up));
}
// The organic road's lift at p (stack.ts's sectionLiftAt, organic.ts's sectionLift and
// undulationAt, WP-2.104a): the section at the offset across, the undulation times its scale.
fn eLift(p: vec3f, g: ESeg, o: u32, r: u32) -> f32 {
  let q = r + ${SEG_WORD_SECTION}u;
  let nrm = eVec(q);
  if (all(nrm == vec3f(0.0))) { return 0.0; }
  let a = q + 3u;
  let b = a + ${SECTION_WORDS}u;
  let c = jf(a) + (jf(b) - jf(a)) * g.t;
  let kc = jf(a + 1u) + (jf(b + 1u) - jf(a + 1u)) * g.t;
  let m = jf(a + 2u) + (jf(b + 2u) - jf(a + 2u)) * g.t;
  let x = clamp(dot(p - eVec(r), nrm), -g.hw, g.hw);
  var xq = 0.0;
  if (g.hw > 0.0) { xq = x / g.hw; }
  var lift = c * x - kc * xq * xq;
  if (m != 0.0) {
    var u = 0.0;
    for (var j = 0u; j < ${UNDULATION_WAVES}u; j++) {
      let w = o + ${OP_HEAD}u + 3u * j;
      let amp = jf(w + 2u);
      if (amp != 0.0) { u += amp * eWave(g.s * jf(w) + jf(w + 1u)); }
    }
    lift += m * u;
  }
  return lift;
}
// A candidate's target (EditStack.spline's targetOf).
// Detail retention (WP-2.102): the target over the ground so far less the detail it keeps,
// k = κ H, and k on top.
fn eTarget(p: vec3f, gIn: ESeg, tk: f32, fill: f32, cut: f32, e: f32, base: f32, o: u32, r: u32, lift: bool) -> f32 {
  var g = gIn;
  if (tk == ${f(TARGET_CODE.profile)}) {
    // The organic road's surface (stack.ts's sectionLiftAt, WP-2.104a); the blend's mean
    // (pass 2) reads the candidates without it.
    if (lift) { g.z += eLift(p, g, o, r); }
    var k = 0.0;
    if (eHi != 0.0) { k = eKappa(o, g.sd, g.s) * eHi; }
    let eg = e - k;
    if (g.sd > 0.0 && fill > 0.0) {
      if (jf(o + ${OP_SHAPE + 4}u) > 0.0) { return eOrganic(o + ${OP_SHAPE}u, fill, cut, g.sd, g.s, g.z, eg, r, g.t) + k; }
      return min(max(eg, g.z - g.sd / fill), g.z + g.sd / cut) + k;
    }
    return g.z + k;
  }
  if (tk == ${f(TARGET_CODE.offset)}) { return e + jf(o + ${OP_HEAD}u); }
  if (tk == ${f(TARGET_CODE.mound)}) { return e + eMound(g.z, g.sd, eCarve(r, g.t, 0u)); }
  return base;
}
// A berm's raise (stack.ts's moundAt, WP-2.103): height h, signed distance sd, flanks' tangent.
fn eMound(h: f32, sd: f32, tan: f32) -> f32 {
  if (!(h > 0.0) || !(tan > 0.0)) { return 0.0; }
  let k = ${f(BERM_SHAPE.round)} * h;
  return eSmax(0.0, -eSmax(-h, -(h - sd * tan), k), k);
}
`;

/** A polygon, disc or capsule operator, and any operator (`eOp`): both walks share them. */
const EDIT_SHAPE_WGSL = /* wgsl */ `
// Terraces (terrace.ts's terraceHeight, WP-2.64b): the ground less its render detail, e − det,
// cut into steps of step from z0 (anchor-relative, D-675), the riser over the last share riser
// of each, the treads keeping keep of the high band hi.
fn eTerrace(e: f32, det: f32, hi: f32, z0: f32, step: f32, riser: f32, keep: f32) -> f32 {
  let u = (e - det - z0) / step;
  let k = floor(u);
  let fr = u - k;
  let a = 1.0 - riser;
  var t = 0.0;
  if (fr > a) { t = min(1.0, (fr - a) / riser); }
  return z0 + step * (k + eRamp(t) + a * 0.5) + keep * hi;
}
// The riser's profile (terrace.ts's riserRamp): an even gradient eased over ease at each end.
fn eRamp(t: f32) -> f32 {
  let b = ${f(TERRACE.ease)};
  let w = 2.0 * b * (1.0 - b);
  if (t <= b) { return t * t / w; }
  if (t >= 1.0 - b) { return 1.0 - (1.0 - t) * (1.0 - t) / w; }
  return (t - b * 0.5) / (1.0 - b);
}
// A convex ring's signed distance by its edges' lines (unit normal, offset; packAnchorEdits),
// stopping at the first at or past outer (stack.ts's convexDistance; the terraces, WP-2.64b).
fn eConvex(at: u32, n: u32, x: f32, y: f32, outer: f32) -> f32 {
  var best = -3.0e38;
  for (var i = 0u; i < n && best < outer; i++) {
    eTally(1u);
    let k = at + 3u * i;
    best = max(best, x * jf(k) + y * jf(k + 1u) - jf(k + 2u));
  }
  return best;
}
// A polygon, disc or capsule operator (EditStack.shape).
fn eShape(p: vec3f, e: f32, base: f32, o: u32) -> EOut {
  let g = o + E_HEAD;
  let d = p - eVec(g);
  let x = dot(d, eVec(g + 3u));
  let y = dot(d, eVec(g + 6u));
  let fp = jf(o);
  var sd = 0.0;
  var r = 0.0;
  var keep = 0.0;
  var shaped = false;
  if (fp == ${f(FOOTPRINT_CODE.polygon)}) {
    if (jf(o + 8u) == ${f(TARGET_CODE.terrace)}) { sd = eConvex(g + E_GEO, u32(jf(o + 3u)), x, y, jf(o + 5u)); }
    else { sd = ePolygon(g + E_GEO, u32(jf(o + 3u)), x, y) - jf(g + 9u); }
  } else if (fp == ${f(FOOTPRINT_CODE.disc)}) {
    r = length(vec2f(x, y));
    var bore = 0.0;
    if (r > 1e-9) { bore = max(0.0, x / r); }
    keep = bore * bore;
    shaped = true;
    sd = r - (jf(g + 9u) + (jf(g + 10u) - jf(g + 9u)) * keep);
  } else {
    let t = clamp(x, 0.0, jf(g + 9u));
    sd = length(vec2f(x - t, y)) - jf(g + 10u);
  }
  let w = eFalloff(o, sd);
  if (w <= 0.0) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  let q = o + ${OP_HEAD}u;
  let tk = jf(o + 8u);
  var goal = base;
  if (tk == ${f(TARGET_CODE.plane)}) {
    goal = jf(q) + jf(q + 1u) * x + jf(q + 2u) * y;
  } else if (tk == ${f(TARGET_CODE.offset)}) {
    goal = e + jf(q);
  } else if (tk == ${f(TARGET_CODE.cone)}) {
    if (!shaped) {
      r = length(vec2f(x, y));
      var bore = 0.0;
      if (r > 1e-9) { bore = max(0.0, x / r); }
      keep = bore * bore;
    }
    let slope = jf(q + 2u) + (jf(q + 3u) - jf(q + 2u)) * keep;
    goal = jf(q) + max(0.0, r - jf(q + 1u)) * slope + max(0.0, -x) * jf(q + 4u) + max(0.0, x) * jf(q + 5u);
  } else if (tk == ${f(TARGET_CODE.terrace)}) {
    // As the mesh can draw them (terraceLod): the riser across two spacings at least, the steps
    // faded out under three spacings of run.
    let run = jf(q + 5u);
    var riser = jf(q + 2u);
    var fade = 1.0;
    if (eSpace > 0.0) {
      riser = min(1.0, max(riser, ${f(TERRACE_LOD.riserSpacings)} * eSpace / run));
      fade = clamp(run / eSpace - ${f(TERRACE_LOD.fadeSpacings)}, 0.0, 1.0);
    }
    goal = e + fade * (eTerrace(e, eDet, eHi, jf(q), jf(q + 1u), riser, jf(q + 4u)) - e);
  }
  return EOut(goal, w, select(0.0, w, jf(o + 16u) == ${f(COVER_CODE.weight)}), 0.0, 0.0);
}
fn eOp(p: vec3f, e: f32, base: f32, o: u32) -> EOut {
  eTally(1u);
  // The packed operator's bounding sphere (packAnchorEdits): beyond it, it adds nothing.
  if (length(p - eVec(o + E_BOUND)) > jf(o + E_BOUND + 3u)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  if (jf(o) == ${f(FOOTPRINT_CODE.spline)}) { return eSpline(p, e, base, o); }
  return eShape(p, e, base, o);
}
`;

/** The walk over the lists: loops over the runs and segments, an `eOp` per layer. */
const EDIT_WALK_WGSL = /* wgsl */ `
// How much of a catch's hold the spline's free ends leave (EditStack.endHold).
fn eEndHold(p: vec3f, o: u32, fade: f32, run: f32, far: f32, sdMin: f32) -> f32 {
  let near = far + ${f(CATCH.endMax)};
  var hold = 1.0;
  let n = u32(jf(o + 3u));
  for (var u0 = 0u; u0 < eRuns(n); u0++) {
  // Past near + 1 m of a run's every end, each of its factors is exactly 1.
  eTally(1u);
  if (eRunFar(p, o, n, u0) >= near + 1.0) { continue; }
  for (var k = u0 * E_RUN; k < min(n, (u0 + 1u) * E_RUN); k++) {
    eTally(1u);
    let r = o + E_HEAD + k * E_SEG;
    let free0 = all(eVec(r + 12u) == vec3f(0.0));
    let free1 = all(eVec(r + 15u) == vec3f(0.0));
    if (!free0 && !free1) { continue; }
    let u = eVec(r + 3u) - eVec(r);
    let len = length(u);
    if (!(len > 0.0)) { continue; }
    if (free0) {
      let q = p - eVec(r);
      hold *= 1.0 - eSmooth(fade - run, fade, -dot(q, u) / len) * (1.0 - eSmooth(near, near + 1.0, length(q))) *
        (1.0 - eSmooth(0.0, ${f(CATCH.endBeside)}, length(q) - jf(r + 8u) - sdMin));
    }
    if (free1) {
      let q = p - eVec(r + 3u);
      hold *= 1.0 - eSmooth(fade - run, fade, dot(q, u) / len) * (1.0 - eSmooth(near, near + 1.0, length(q))) *
        (1.0 - eSmooth(0.0, ${f(CATCH.endBeside)}, length(q) - jf(r + 9u) - sdMin));
    }
  }
  }
  return hold;
}
// A spline operator (EditStack.spline): the medial blend of its branches, its shoulder and catch.
fn eSpline(p: vec3f, e: f32, base: f32, o: u32) -> EOut {
  let s0 = o + E_HEAD;
  let n = u32(jf(o + 3u));
  let runs = eRuns(n);
  let outer = jf(o + 5u);
  let catchOuter = jf(o + 11u);
  let reach = max(outer, catchOuter);
  // Pass 1: the nearest segment. A run that cannot come nearer than the nearest so far, or
  // within the operator's reach, changes nothing: where nothing is within reach the operator
  // adds nothing, and otherwise the nearest lies in a run that is walked.
  var sdMin = 3.0e38;
  for (var u0 = 0u; u0 < runs; u0++) {
    eTally(1u);
    if (eRunLow(p, o, n, u0) >= min(sdMin, reach)) { continue; }
    for (var k = u0 * E_RUN; k < min(n, (u0 + 1u) * E_RUN); k++) { eTally(1u); sdMin = min(sdMin, eSegSd(p, s0 + k * E_SEG)); }
  }
  if (!(sdMin < reach)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  let band = ${f(MEDIAL.base)} + ${f(MEDIAL.share)} * max(0.0, sdMin);
  let tk = jf(o + 8u);
  let fill = jf(o + 9u);
  let cut = jf(o + 10u);
  // Pass 2: the mean target within the widest band (D-518).
  let wide = band + ${f(MEDIAL.spreadMax)};
  var w0 = 0.0;
  var t0 = 0.0;
  // Passes 2 and 3 skip every segment past sdMin + wide: so a run that cannot come nearer.
  for (var u0 = 0u; u0 < runs; u0++) {
  eTally(1u);
  if (eRunLow(p, o, n, u0) >= sdMin + wide) { continue; }
  for (var k = u0 * E_RUN; k < min(n, (u0 + 1u) * E_RUN); k++) {
    eTally(1u);
    let r = s0 + k * E_SEG;
    if (eSegSd(p, r) >= sdMin + wide) { continue; }
    let g = eSeg(p, r);
    if (g.sd >= sdMin + wide) { continue; }
    let w = (1.0 - eSmooth(0.0, 1.0, (g.sd - sdMin) / wide)) * max(${f(MEDIAL.floor)}, eGate(p, r, g, -1.0));
    if (w <= 0.0) { continue; }
    w0 += w;
    t0 += w * eTarget(p, g, tk, fill, cut, e, base, o, r, false);
  }
  }
  if (!(w0 > 0.0)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  t0 /= w0;
  // Pass 3: each candidate's band widened by its target's distance from the mean.
  var sw = 0.0;
  var st = 0.0;
  var ss = 0.0;
  var shw = 0.0;
  var sb = 0.0;
  let bedCode = jf(o + 17u);
  let bed = bedCode > 0.0;
  for (var u0 = 0u; u0 < runs; u0++) {
  eTally(1u);
  if (eRunLow(p, o, n, u0) >= sdMin + wide) { continue; }
  for (var k = u0 * E_RUN; k < min(n, (u0 + 1u) * E_RUN); k++) {
    eTally(1u);
    let r = s0 + k * E_SEG;
    if (eSegSd(p, r) >= sdMin + band + ${f(MEDIAL.spreadMax)}) { continue; }
    let g = eSeg(p, r);
    let t = eTarget(p, g, tk, fill, cut, e, base, o, r, true);
    let own = band + min(${f(MEDIAL.spread)} * abs(t - t0), ${f(MEDIAL.spreadMax)});
    if (g.sd >= sdMin + own) { continue; }
    let w = (1.0 - eSmooth(0.0, 1.0, (g.sd - sdMin) / own)) * max(${f(MEDIAL.floor)}, eGate(p, r, g, own - band));
    if (w <= 0.0) { continue; }
    sw += w;
    st += w * t;
    ss += w * g.s;
    shw += w * g.hw;
    if (bed) { sb += w * select(eBeside(r, g.overB, g.overA), 1.0, bedCode > 1.0); }
  }
  }
  if (!(sw > 0.0)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  let goal = st / sw;
  var weight = eFalloff(o, sdMin);
  if (catchOuter > outer && tk == ${f(TARGET_CODE.profile)} && fill > 0.0 && sdMin > 0.0) {
    let catchFade = jf(o + 12u);
    let gap = abs(goal - e);
    let run = max(catchFade, min(${f(CATCH.endMax)}, gap));
    let held = eSmooth(${f(CATCH.lo)}, ${f(CATCH.hi)}, gap) *
      (1.0 - eSmooth(catchOuter - run, catchOuter, sdMin)) *
      eEndHold(p, o, catchFade, run, max(outer, catchOuter), sdMin);
    weight = max(weight, held);
  }
  let rampLen = jf(o + 15u);
  if (rampLen > 0.0) {
    let s = ss / sw;
    weight *= eSmooth(0.0, rampLen, s - jf(o + 13u)) * eSmooth(0.0, rampLen, jf(o + 14u) - s);
  }
  var cover = 0.0;
  let cc = jf(o + 16u);
  if (cc == ${f(COVER_CODE.edge)}) { cover = 1.0 - eSmooth(0.0, max(2.0, 0.5 * shw / sw), sdMin); }
  else if (cc == ${f(COVER_CODE.weight)}) { cover = weight; }
  else if (cc == ${f(COVER_CODE.mound)}) { cover = weight * ${f(BERM_SHAPE.bare[2])} * eSmooth(${f(BERM_SHAPE.bare[0])}, ${f(BERM_SHAPE.bare[1])}, goal - e); }
  return eBedOut(goal, weight, cover, bed, sdMin, sb, sw, shw);
}
// The signed distance from (x, y) to the polygon of n corners at \`at\`.
fn ePolygon(at: u32, n: u32, x: f32, y: f32) -> f32 {
  var best = 3.0e38;
  var inside = false;
  var j = n - 1u;
  for (var i = 0u; i < n; i++) {
    eTally(1u);
    let xi = jf(at + 2u * i);
    let yi = jf(at + 2u * i + 1u);
    let xj = jf(at + 2u * j);
    let yj = jf(at + 2u * j + 1u);
    let ex = xi - xj;
    let ey = yi - yj;
    let wx = x - xj;
    let wy = y - yj;
    let l2 = ex * ex + ey * ey;
    var t = 0.0;
    if (l2 > 0.0) { t = clamp((wx * ex + wy * ey) / l2, 0.0, 1.0); }
    best = min(best, length(vec2f(wx - t * ex, wy - t * ey)));
    if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) { inside = !inside; }
    j = i;
  }
  return select(best, -best, inside);
}
${EDIT_SHAPE_WGSL}
// The formations: painted by priority, lowest first, each priority's mean over the ground so
// far in proportion to W = 1 − Π(1 − w) (EditStack.paint).
// Then, before the first priority from BED.top on (or at the end), the beds painted the same way
// over that ground, kept as the map res ↦ bedA · res + bedC meanwhile (D-569, D-570).
fn ePaint(p: vec3f, h: f32, base: f32, at: u32, count: u32, layer: u32) -> f32 {
  var res = h;
  var num = 0.0;
  var den = 0.0;
  var keep = 1.0;
  var prio = -3.0e38;
  var start = h;
  var bedNum = 0.0;
  var bedDen = 0.0;
  var bedKeep = 1.0;
  var bedA = 1.0;
  var bedC = 0.0;
  var held = false;
  var o = at;
  let sel = eSelOn;
  var n = count;
  if (sel) { n = eSelN[layer]; }
  for (var i = 0u; i < n; i++) {
    if (sel) { o = eSel[layer * E_SEL + i]; }
    let pr = jf(o + 2u);
    if (pr != prio) {
      if (den > 0.0) { res += (1.0 - keep) * (num / den - res); }
      num = 0.0;
      den = 0.0;
      keep = 1.0;
      if (bedDen > 0.0) {
        bedC = bedKeep * bedC + (1.0 - bedKeep) * (bedNum / bedDen);
        bedA *= bedKeep;
      }
      bedNum = 0.0;
      bedDen = 0.0;
      bedKeep = 1.0;
      prio = pr;
      if (!held && pr >= ${f(BED.top)}) {
        if (bedA < 1.0) { res = bedA * res + bedC; }
        held = true;
      }
      start = res;
    }
    let out = eOp(p, start, base, o);
    if (out.w > 0.0) {
      let goal = eBlend(jf(o + 1u), start, out.t, 1.0, jf(o + 7u));
      num += out.w * goal;
      den += out.w;
      keep *= 1.0 - out.w;
    }
    if (out.b > 0.0) {
      bedNum += out.n * out.t;
      bedDen += out.n;
      bedKeep *= 1.0 - out.b;
    }
    if (!sel) { o += eOpLen(o); }
  }
  if (den > 0.0) { res += (1.0 - keep) * (num / den - res); }
  if (bedDen > 0.0) {
    bedC = bedKeep * bedC + (1.0 - bedKeep) * (bedNum / bedDen);
    bedA *= bedKeep;
  }
  if (!held && bedA < 1.0) { res = bedA * res + bedC; }
  return res;
}
// Layers 1, 3 and 4: every operator on the layer's input; the deepest cut, the highest raise
// and the sum of the offsets (EditStack.minMax).
fn eMinMax(p: vec3f, e: f32, base: f32, at: u32, count: u32, layer: u32) -> f32 {
  var lo = 0.0;
  var hi = 0.0;
  var add = 0.0;
  var o = at;
  let sel = eSelOn;
  var n = count;
  if (sel) { n = eSelN[layer]; }
  for (var i = 0u; i < n; i++) {
    if (sel) { o = eSel[layer * E_SEL + i]; }
    let out = eOp(p, e, base, o);
    if (out.w > 0.0) {
      let code = jf(o + 1u);
      let r = eBlend(code, e, out.t, out.w, jf(o + 7u)) - e;
      if (code == ${f(BLEND_CODE.add)}) { add += r; }
      else if (r < 0.0) { lo = min(lo, r); }
      else { hi = max(hi, r); }
    }
    if (!sel) { o += eOpLen(o); }
  }
  return e + lo + hi + add;
}
// How strongly the ground is held to its carved height inside a channel (channelHold).
fn eHold(p: vec3f, at: u32, count: u32) -> f32 {
  var hold = 0.0;
  for (var s = 0u; s < count; s++) {
    eTally(1u);
    let r = at + s * ${CHANNEL_WORDS}u;
    let n = eNearest(p, eVec(r), eVec(r + 3u));
    let w = jf(r + 6u) + (jf(r + 7u) - jf(r + 6u)) * n.y;
    let zone = 0.5 * w + max(${f(CHANNEL_PROTECTION.minBank)}, ${f(CHANNEL_PROTECTION.bankShare)} * w);
    if (n.x >= zone + ${f(CHANNEL_PROTECTION.fade)}) { continue; }
    hold = max(hold, 1.0 - eSmooth(zone, zone + ${f(CHANNEL_PROTECTION.fade)}, n.x));
    if (hold >= 1.0) { break; }
  }
  return hold;
}
// The edited height (EditStack.evaluate): the five layers, protection last. The ground and
// the records' heights are relative to the anchor's ground e.g0 (D-675): the walk's numbers
// stay small at any altitude, and the one add at the end is its only rounding there.
fn editHeight(p: vec3f, h: f32, hi: f32, e: EditLists) -> f32 {
  if (h <= 0.0) { return h; }
  eHi = hi;
  let g0 = e.g0;
  let base = h - g0;
  var res = base;
  if (e.nudges > 0u) { res = eMinMax(p, res, base, e.nudgeAt, e.nudges, 0u); }
  if (e.forms > 0u) { res = ePaint(p, res, base, e.formAt, e.forms, 1u); }
  if (e.grades > 0u) { res = eMinMax(p, res, base, e.gradeAt, e.grades, 2u); }
  if (e.holds > 0u) { res = eMinMax(p, res, base, e.holdAt, e.holds, 3u); }
  if (res > base && e.channels > 0u) {
    let hold = eHold(p, e.channelAt, e.channels);
    if (hold > 0.0) { res -= hold * (res - base); }
  }
  return res + g0;
}
fn eCoverOf(p: vec3f, at: u32, count: u32, layer: u32) -> f32 {
  var c = 0.0;
  var o = at;
  let sel = eSelOn;
  var n = count;
  if (sel) { n = eSelN[layer]; }
  for (var i = 0u; i < n; i++) {
    if (sel) { o = eSel[layer * E_SEL + i]; }
    if (jf(o + 16u) != ${f(COVER_CODE.none)}) { c = max(c, eOp(p, 0.0, 0.0, o).c); }
    if (!sel) { o += eOpLen(o); }
  }
  return c;
}
// How much of the ground is bare formation (EditStack.cover): 1 on a pad or a road's bed.
fn editCover(p: vec3f, e: EditLists) -> f32 {
  eHi = 0.0;
  var c = eCoverOf(p, e.nudgeAt, e.nudges, 0u);
  c = max(c, eCoverOf(p, e.formAt, e.forms, 1u));
  c = max(c, eCoverOf(p, e.gradeAt, e.grades, 2u));
  return max(c, eCoverOf(p, e.holdAt, e.holds, 3u));
}
`;

/**
 * The flat walk (D-565 (b), `?detailWgsl=flat`): the same arithmetic in the same order as
 * EDIT_WALK_WGSL, written for compilers that may stumble over the loops of the other. One
 * `eOp` call site (a loop over the four layers instead of an `eMinMax` or `ePaint` per layer
 * and four `eCoverOf`), one `editWalk` the kernel calls from one site for both the height and
 * the cover; each spline pass a single loop over its segments with the run's test at the
 * run's first segment (instead of a loop over the runs round a loop over their segments); no
 * `continue`, no `break` (a test turned round into an `if` round the rest of the body, the
 * channels' early stop into the loop's condition); no function-scope array. The loop bounds
 * are the packed counts, fixed before each loop.
 */
const EDIT_FLAT_WGSL = /* wgsl */ `
// How much of a catch's hold the spline's free ends leave (EditStack.endHold).
fn eEndHold(p: vec3f, o: u32, fade: f32, run: f32, far: f32, sdMin: f32) -> f32 {
  let near = far + ${f(CATCH.endMax)};
  var hold = 1.0;
  let n = u32(jf(o + 3u));
  var skip = false;
  for (var k = 0u; k < n; k++) {
    // Past near + 1 m of a run's every end, each of its factors is exactly 1.
    if (k % E_RUN == 0u) { eTally(1u); skip = eRunFar(p, o, n, k / E_RUN) >= near + 1.0; }
    if (!skip) {
      eTally(1u);
      let r = o + E_HEAD + k * E_SEG;
      let free0 = all(eVec(r + 12u) == vec3f(0.0));
      let free1 = all(eVec(r + 15u) == vec3f(0.0));
      let u = eVec(r + 3u) - eVec(r);
      let len = length(u);
      if ((free0 || free1) && len > 0.0) {
        if (free0) {
          let q = p - eVec(r);
          hold *= 1.0 - eSmooth(fade - run, fade, -dot(q, u) / len) * (1.0 - eSmooth(near, near + 1.0, length(q))) *
            (1.0 - eSmooth(0.0, ${f(CATCH.endBeside)}, length(q) - jf(r + 8u) - sdMin));
        }
        if (free1) {
          let q = p - eVec(r + 3u);
          hold *= 1.0 - eSmooth(fade - run, fade, dot(q, u) / len) * (1.0 - eSmooth(near, near + 1.0, length(q))) *
            (1.0 - eSmooth(0.0, ${f(CATCH.endBeside)}, length(q) - jf(r + 9u) - sdMin));
        }
      }
    }
  }
  return hold;
}
// A spline operator (EditStack.spline): the medial blend of its branches, its shoulder and catch.
fn eSpline(p: vec3f, e: f32, base: f32, o: u32) -> EOut {
  let s0 = o + E_HEAD;
  let n = u32(jf(o + 3u));
  let outer = jf(o + 5u);
  let catchOuter = jf(o + 11u);
  let reach = max(outer, catchOuter);
  // Pass 1: the nearest segment, a run skipped where it cannot come nearer (EDIT_WALK_WGSL).
  var sdMin = 3.0e38;
  var skip = false;
  for (var k = 0u; k < n; k++) {
    if (k % E_RUN == 0u) { eTally(1u); skip = eRunLow(p, o, n, k / E_RUN) >= min(sdMin, reach); }
    if (!skip) { eTally(1u); sdMin = min(sdMin, eSegSd(p, s0 + k * E_SEG)); }
  }
  if (!(sdMin < reach)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  let band = ${f(MEDIAL.base)} + ${f(MEDIAL.share)} * max(0.0, sdMin);
  let tk = jf(o + 8u);
  let fill = jf(o + 9u);
  let cut = jf(o + 10u);
  // Pass 2: the mean target within the widest band (D-518).
  let wide = band + ${f(MEDIAL.spreadMax)};
  var w0 = 0.0;
  var t0 = 0.0;
  for (var k = 0u; k < n; k++) {
    if (k % E_RUN == 0u) { eTally(1u); skip = eRunLow(p, o, n, k / E_RUN) >= sdMin + wide; }
    if (!skip) {
      eTally(1u);
      let r = s0 + k * E_SEG;
      if (!(eSegSd(p, r) >= sdMin + wide)) {
        let g = eSeg(p, r);
        if (!(g.sd >= sdMin + wide)) {
          let w = (1.0 - eSmooth(0.0, 1.0, (g.sd - sdMin) / wide)) * max(${f(MEDIAL.floor)}, eGate(p, r, g, -1.0));
          if (!(w <= 0.0)) {
            w0 += w;
            t0 += w * eTarget(p, g, tk, fill, cut, e, base, o, r, false);
          }
        }
      }
    }
  }
  if (!(w0 > 0.0)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  t0 /= w0;
  // Pass 3: each candidate's band widened by its target's distance from the mean.
  var sw = 0.0;
  var st = 0.0;
  var ss = 0.0;
  var shw = 0.0;
  var sb = 0.0;
  let bedCode = jf(o + 17u);
  let bed = bedCode > 0.0;
  for (var k = 0u; k < n; k++) {
    if (k % E_RUN == 0u) { eTally(1u); skip = eRunLow(p, o, n, k / E_RUN) >= sdMin + wide; }
    if (!skip) {
      eTally(1u);
      let r = s0 + k * E_SEG;
      if (!(eSegSd(p, r) >= sdMin + band + ${f(MEDIAL.spreadMax)})) {
        let g = eSeg(p, r);
        let t = eTarget(p, g, tk, fill, cut, e, base, o, r, true);
        let own = band + min(${f(MEDIAL.spread)} * abs(t - t0), ${f(MEDIAL.spreadMax)});
        if (!(g.sd >= sdMin + own)) {
          let w = (1.0 - eSmooth(0.0, 1.0, (g.sd - sdMin) / own)) * max(${f(MEDIAL.floor)}, eGate(p, r, g, own - band));
          if (!(w <= 0.0)) {
            sw += w;
            st += w * t;
            ss += w * g.s;
            shw += w * g.hw;
            if (bed) { sb += w * select(eBeside(r, g.overB, g.overA), 1.0, bedCode > 1.0); }
          }
        }
      }
    }
  }
  if (!(sw > 0.0)) { return EOut(0.0, 0.0, 0.0, 0.0, 0.0); }
  let goal = st / sw;
  var weight = eFalloff(o, sdMin);
  if (catchOuter > outer && tk == ${f(TARGET_CODE.profile)} && fill > 0.0 && sdMin > 0.0) {
    let catchFade = jf(o + 12u);
    let gap = abs(goal - e);
    let run = max(catchFade, min(${f(CATCH.endMax)}, gap));
    let held = eSmooth(${f(CATCH.lo)}, ${f(CATCH.hi)}, gap) *
      (1.0 - eSmooth(catchOuter - run, catchOuter, sdMin)) *
      eEndHold(p, o, catchFade, run, max(outer, catchOuter), sdMin);
    weight = max(weight, held);
  }
  let rampLen = jf(o + 15u);
  if (rampLen > 0.0) {
    let s = ss / sw;
    weight *= eSmooth(0.0, rampLen, s - jf(o + 13u)) * eSmooth(0.0, rampLen, jf(o + 14u) - s);
  }
  var cover = 0.0;
  let cc = jf(o + 16u);
  if (cc == ${f(COVER_CODE.edge)}) { cover = 1.0 - eSmooth(0.0, max(2.0, 0.5 * shw / sw), sdMin); }
  else if (cc == ${f(COVER_CODE.weight)}) { cover = weight; }
  else if (cc == ${f(COVER_CODE.mound)}) { cover = weight * ${f(BERM_SHAPE.bare[2])} * eSmooth(${f(BERM_SHAPE.bare[0])}, ${f(BERM_SHAPE.bare[1])}, goal - e); }
  return eBedOut(goal, weight, cover, bed, sdMin, sb, sw, shw);
}
// The signed distance from (x, y) to the polygon of n corners at \`at\`.
fn ePolygon(at: u32, n: u32, x: f32, y: f32) -> f32 {
  var best = 3.0e38;
  var inside = false;
  var j = n - 1u;
  for (var i = 0u; i < n; i++) {
    eTally(1u);
    let xi = jf(at + 2u * i);
    let yi = jf(at + 2u * i + 1u);
    let xj = jf(at + 2u * j);
    let yj = jf(at + 2u * j + 1u);
    let ex = xi - xj;
    let ey = yi - yj;
    let wx = x - xj;
    let wy = y - yj;
    let l2 = ex * ex + ey * ey;
    var t = 0.0;
    if (l2 > 0.0) { t = clamp((wx * ex + wy * ey) / l2, 0.0, 1.0); }
    best = min(best, length(vec2f(wx - t * ex, wy - t * ey)));
    if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) { inside = !inside; }
    j = i;
  }
  return select(best, -best, inside);
}
${EDIT_SHAPE_WGSL}
// How strongly the ground is held to its carved height inside a channel (channelHold): the
// loop stops once the hold is whole, as the other walk's break.
fn eHold(p: vec3f, at: u32, count: u32) -> f32 {
  var hold = 0.0;
  for (var s = 0u; s < count && !(hold >= 1.0); s++) {
    eTally(1u);
    let r = at + s * ${CHANNEL_WORDS}u;
    let n = eNearest(p, eVec(r), eVec(r + 3u));
    let w = jf(r + 6u) + (jf(r + 7u) - jf(r + 6u)) * n.y;
    let zone = 0.5 * w + max(${f(CHANNEL_PROTECTION.minBank)}, ${f(CHANNEL_PROTECTION.bankShare)} * w);
    if (!(n.x >= zone + ${f(CHANNEL_PROTECTION.fade)})) {
      hold = max(hold, 1.0 - eSmooth(zone, zone + ${f(CHANNEL_PROTECTION.fade)}, n.x));
    }
  }
  return hold;
}
// The edited height (EditStack.evaluate) of ground h > 0, or with \`cover\` how much of the
// ground is bare formation (EditStack.cover): the four layers in one loop round one \`eOp\`,
// layer 2 painted by priority with the beds' hold (ePaint), the others min-max (eMinMax), then
// protection.
fn editWalk(p: vec3f, h: f32, hi: f32, e: EditLists, cover: bool) -> f32 {
  eHi = select(hi, 0.0, cover);
  // The ground and the records' heights relative to the anchor's ground e.g0 (D-675), as
  // editHeight: the walk's numbers stay small at any altitude, and the one add at the end is
  // its only rounding there.
  let g0 = e.g0;
  let ground = h - g0;
  var res = ground;
  var c = 0.0;
  for (var layer = 0u; layer < 4u; layer++) {
    var at = e.nudgeAt;
    var count = e.nudges;
    if (layer == 1u) { at = e.formAt; count = e.forms; }
    else if (layer == 2u) { at = e.gradeAt; count = e.grades; }
    else if (layer == 3u) { at = e.holdAt; count = e.holds; }
    let paint = layer == 1u && !cover;
    let input = res;
    var lo = 0.0;
    var hi = 0.0;
    var add = 0.0;
    var num = 0.0;
    var den = 0.0;
    var keep = 1.0;
    var prio = -3.0e38;
    var start = res;
    var bedNum = 0.0;
    var bedDen = 0.0;
    var bedKeep = 1.0;
    var bedA = 1.0;
    var bedC = 0.0;
    var held = false;
    var o = at;
    let sel = eSelOn;
    var n = count;
    if (sel) { n = eSelN[layer]; }
    for (var i = 0u; i < n; i++) {
      if (sel) { o = eSel[layer * E_SEL + i]; }
      if (paint) {
        let pr = jf(o + 2u);
        if (pr != prio) {
          if (den > 0.0) { res += (1.0 - keep) * (num / den - res); }
          num = 0.0;
          den = 0.0;
          keep = 1.0;
          if (bedDen > 0.0) {
            bedC = bedKeep * bedC + (1.0 - bedKeep) * (bedNum / bedDen);
            bedA *= bedKeep;
          }
          bedNum = 0.0;
          bedDen = 0.0;
          bedKeep = 1.0;
          prio = pr;
          if (!held && pr >= ${f(BED.top)}) {
            if (bedA < 1.0) { res = bedA * res + bedC; }
            held = true;
          }
          start = res;
        }
      }
      if (!cover || jf(o + 16u) != ${f(COVER_CODE.none)}) {
        var eIn = input;
        var base = ground;
        if (paint) { eIn = start; }
        if (cover) { eIn = 0.0; base = 0.0; }
        let out = eOp(p, eIn, base, o);
        if (cover) {
          c = max(c, out.c);
        } else if (out.w > 0.0) {
          if (paint) {
            let goal = eBlend(jf(o + 1u), start, out.t, 1.0, jf(o + 7u));
            num += out.w * goal;
            den += out.w;
            keep *= 1.0 - out.w;
            if (out.b > 0.0) {
              bedNum += out.n * out.t;
              bedDen += out.n;
              bedKeep *= 1.0 - out.b;
            }
          } else {
            let code = jf(o + 1u);
            let r = eBlend(code, input, out.t, out.w, jf(o + 7u)) - input;
            if (code == ${f(BLEND_CODE.add)}) { add += r; }
            else if (r < 0.0) { lo = min(lo, r); }
            else { hi = max(hi, r); }
          }
        }
      }
      if (!sel) { o += eOpLen(o); }
    }
    if (!cover && count > 0u) {
      if (paint) {
        if (den > 0.0) { res += (1.0 - keep) * (num / den - res); }
        if (bedDen > 0.0) {
          bedC = bedKeep * bedC + (1.0 - bedKeep) * (bedNum / bedDen);
          bedA *= bedKeep;
        }
        if (!held && bedA < 1.0) { res = bedA * res + bedC; }
      } else {
        res = input + lo + hi + add;
      }
    }
  }
  if (cover) { return c; }
  if (res > ground && e.channels > 0u) {
    let hold = eHold(p, e.channelAt, e.channels);
    if (hold > 0.0) { res -= hold * (res - ground); }
  }
  return res + g0;
}
`;

/**
 * WGSL of the edits. The including kernel declares `job: array<u32>` (the chunk's floats as
 * bits), `fn jf(i: u32) -> f32 { return bitcast<f32>(job[i]); }` and `fn eTally(n: u32)`,
 * which the walk calls once per operator header, spline segment, ring corner and channel
 * segment it visits (empty but for the counts of WP-2.92a: detailKernel.ts, `DetailOptions.tally`).
 * Positions are in meters relative to the anchor; `at` and the counts come from the anchor's
 * `AnchorEdits`, offset by the chunk's start in `job`. It defines `editHeight(p, h, hi, lists)`
 * (`hi` the high band of h, which the profile splines keep `κ` of, WP-2.102) and
 * `editCover(p, lists)`.
 */
export const EDITS_WGSL = EDIT_HELPERS_WGSL + EDIT_WALK_WGSL;

/**
 * The same edits as EDITS_WGSL in the flat walk (D-565 (b), `?detailWgsl=flat`): it defines
 * `editWalk(p, h, hi, lists, cover)` instead, the edited height of ground h > 0 or, with `cover`,
 * the cover, so the kernel can call it from one site. The same bits on lavapipe
 * (tests/gpu/detailKernel.test.ts).
 */
export const EDITS_FLAT_WGSL = EDIT_HELPERS_WGSL + EDIT_FLAT_WGSL;

/** WGSL of the struct `editHeight` and `editCover` take: one anchor's lists, offsets in `job`, and its ground `g0` (D-675). */
export const EDIT_LISTS_WGSL = /* wgsl */ `
struct EditLists { nudgeAt: u32, nudges: u32, formAt: u32, forms: u32, gradeAt: u32, grades: u32, holdAt: u32, holds: u32, channelAt: u32, channels: u32, g0: f32 };
`;

/** Distance (m) from unit direction `c` to the chord a–b of unit directions. */
function chordDistance(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  c: Readonly<Vec3d>,
  radius: number,
): number {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const px = c.x - ax;
  const py = c.y - ay;
  const pz = c.z - az;
  const len2 = ux * ux + uy * uy + uz * uz;
  const t = len2 > 1e-30 ? Math.min(1, Math.max(0, (px * ux + py * uy + pz * uz) / len2)) : 0;
  return Math.hypot(px - t * ux, py - t * uy, pz - t * uz) * radius;
}

/**
 * Packs the edits of `lists` (one tile's) for each anchor (unit directions) into one float
 * chunk: each piece that can reach a point within `reach` m of the anchor, positions relative
 * to the anchor in meters, subtracted in float64, and its elevations relative to the anchor's
 * ground `h0` (D-675), the same float32 the anchor record's `g0` carries, so the walk's
 * numbers stay small at any altitude. Returns the chunk and each anchor's offsets.
 * `cull` false gives every run an endless radius, so the kernel walks every segment (the
 * reference the culling is tested against; WP-2.92a). `only` leaves pieces out, for the
 * detail kernel's probes (`?detailProbe`, D-565): the operators it does not `keep` (by
 * footprint code and layer) and, with `channels` false, the protected channels.
 */
export function packAnchorEdits(
  edits: TerrainEdits,
  lists: TileEditLists,
  anchors: readonly Readonly<Vec3d>[],
  h0: readonly number[],
  reach: number,
  cull = true,
  only: PackFilter = {},
): { data: Float32Array; anchors: AnchorEdits[] } {
  const stack = edits.stack;
  const R = stack.radius;
  const ops = stack.ops;
  const seg = stack.seg;
  const channels = stack.channels?.segments ?? null;
  const CF = channels?.fields ?? RIVER_SEGMENT_FIELDS;
  const channelIds = channels && only.channels !== false ? lists.channels() : [];
  const pieces = lists.pieces;
  const out: number[] = [];
  const rel = (x: number, y: number, z: number, a: Readonly<Vec3d>) =>
    out.push((x - a.x) * R, (y - a.y) * R, (z - a.z) * R);
  // The tile's pieces grouped by operator, in stack order.
  const groups: { op: number; from: number; to: number }[] = [];
  for (let i = 0; i < pieces.length;) {
    const op = stack.pieceOp[pieces[i]!]!;
    let j = i;
    while (j < pieces.length && stack.pieceOp[pieces[j]!] === op) j++;
    groups.push({ op, from: i, to: j });
    i = j;
  }
  const result = anchors.map((a, k): AnchorEdits => {
    // The anchor's ground, the zero its records' elevations are packed at (D-675).
    const z = h0[k]!;
    const at: number[] = [0, 0, 0, 0];
    const count: number[] = [0, 0, 0, 0];
    for (let layer = LAYER.landform; layer <= LAYER.hold; layer++) {
      at[layer - 1] = out.length;
      for (const g of groups) {
        if (stack.opLayer[g.op] !== layer) continue;
        const o = stack.opAt[g.op]!;
        if (only.keep && !only.keep(ops[o]!, layer)) continue;
        const far = stack.opReach[g.op]! + reach;
        const head = Array.from(ops.subarray(o, o + OP_HEAD + OP_PARAMS));
        // A plane's or a cone's z is an elevation; an offset's delta and a profile's design
        // heights (its segments') are relative already (D-675).
        // A terrace's datum likewise (WP-2.64b): its steps are periodic in it, so only the
        // difference from the ground so far counts, and both are packed at the anchor's ground.
        if (
          ops[o + 8]! === TARGET_CODE.plane ||
          ops[o + 8]! === TARGET_CODE.cone ||
          ops[o + 8]! === TARGET_CODE.terrace
        )
          head[OP_HEAD] = head[OP_HEAD]! - z;
        if (ops[o] === FOOTPRINT_CODE.spline) {
          const near: number[] = [];
          for (let k = g.from; k < g.to; k++) {
            const s = stack.pieceSeg[pieces[k]!]!;
            const q = s * SEG_FIELDS;
            const d = chordDistance(
              seg[q]!,
              seg[q + 1]!,
              seg[q + 2]!,
              seg[q + 3]!,
              seg[q + 4]!,
              seg[q + 5]!,
              a,
              R,
            );
            if (d <= far) near.push(s);
          }
          if (near.length === 0) continue;
          head[3] = near.length;
          out.push(...head);
          // The bounding sphere of the packed chords, grown by the operator's reach and a meter
          // for float32: the kernel skips the operator beyond it, where it adds nothing.
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (const s of near) {
            const q = s * SEG_FIELDS;
            cx += seg[q]! + seg[q + 3]!;
            cy += seg[q + 1]! + seg[q + 4]!;
            cz += seg[q + 2]! + seg[q + 5]!;
          }
          cx /= 2 * near.length;
          cy /= 2 * near.length;
          cz /= 2 * near.length;
          let rad = 0;
          for (const s of near) {
            const q = s * SEG_FIELDS;
            for (const e of [0, 3])
              rad = Math.max(
                rad,
                Math.hypot(seg[q + e]! - cx, seg[q + e + 1]! - cy, seg[q + e + 2]! - cz) * R,
              );
          }
          rel(cx, cy, cz, a);
          out.push(rad + stack.opReach[g.op]! + 1);
          for (const s of near) {
            const q = s * SEG_FIELDS;
            rel(seg[q]!, seg[q + 1]!, seg[q + 2]!, a);
            rel(seg[q + 3]!, seg[q + 4]!, seg[q + 5]!, a);
            // The design heights zA and zB relative to the anchor's ground (D-675); a berm's
            // heights are its raise, relative already (WP-2.103).
            const z0 = ops[o + 8]! === TARGET_CODE.mound ? 0 : z;
            out.push(seg[q + 6]! - z0, seg[q + 7]! - z0);
            for (let k = 8; k <= 19; k++) out.push(seg[q + k]!);
            for (let k = 0; k < 2 * CARVE_WORDS; k++) out.push(seg[q + SEG_CARVE + k]!);
            for (let k = 0; k < 3 + 2 * SECTION_WORDS; k++) out.push(seg[q + SEG_SECTION + k]!);
          }
          // The runs (WP-2.92a): every RUN_SEGMENTS packed segments, the sphere round their
          // ends (each chord lies within it) and their widest half-width.
          for (let r0 = 0; r0 < near.length; r0 += RUN_SEGMENTS) {
            const run = near.slice(r0, r0 + RUN_SEGMENTS);
            let rx = 0;
            let ry = 0;
            let rz = 0;
            for (const s of run) {
              const q = s * SEG_FIELDS;
              rx += seg[q]! + seg[q + 3]!;
              ry += seg[q + 1]! + seg[q + 4]!;
              rz += seg[q + 2]! + seg[q + 5]!;
            }
            rx /= 2 * run.length;
            ry /= 2 * run.length;
            rz /= 2 * run.length;
            let rr = 0;
            let hw = 0;
            for (const s of run) {
              const q = s * SEG_FIELDS;
              for (const e of [0, 3])
                rr = Math.max(
                  rr,
                  Math.hypot(seg[q + e]! - rx, seg[q + e + 1]! - ry, seg[q + e + 2]! - rz) * R,
                );
              hw = Math.max(hw, seg[q + 8]!, seg[q + 9]!);
            }
            rel(rx, ry, rz, a);
            // Without `cull` (tests, ?detailCull=0) no run is ever skipped.
            out.push(cull ? rr : 1e30, hw);
          }
        } else {
          const g0 = o + OP_HEAD + OP_PARAMS;
          const d = Math.hypot(ops[g0]! - a.x, ops[g0 + 1]! - a.y, ops[g0 + 2]! - a.z) * R;
          if (d > far) continue;
          out.push(...head);
          rel(ops[g0]!, ops[g0 + 1]!, ops[g0 + 2]!, a);
          out.push(stack.opReach[g.op]! + 1);
          rel(ops[g0]!, ops[g0 + 1]!, ops[g0 + 2]!, a);
          if (ops[o + 8]! === TARGET_CODE.terrace) {
            // A terrace's ring as its edges' lines (eConvex): the unit normal out and the offset,
            // from the float64 ring; a zero-length edge never counts.
            for (let k = 3; k < OP_GEOMETRY; k++) out.push(ops[g0 + k]!);
            const r = g0 + OP_GEOMETRY;
            const m = ops[o + 3]!;
            for (let i = 0, j = m - 1; i < m; j = i++) {
              const xj = ops[r + 2 * j]!;
              const yj = ops[r + 2 * j + 1]!;
              const ex = ops[r + 2 * i]! - xj;
              const ey = ops[r + 2 * i + 1]! - yj;
              const l = Math.sqrt(ex * ex + ey * ey);
              if (l > 0) out.push(ey / l, -ex / l, (xj * ey - yj * ex) / l);
              else out.push(0, 0, 3e38);
            }
          } else for (let k = 3; k < OP_GEOMETRY + 2 * ops[o + 3]!; k++) out.push(ops[g0 + k]!);
        }
        count[layer - 1]!++;
      }
    }
    const channelAt = out.length;
    let channelCount = 0;
    if (channels) {
      const p = CHANNEL_PROTECTION;
      const d = channels.data;
      for (const s of channelIds) {
        const o = s * CF;
        // Rivers without a water surface are not carved: nothing to protect (channelHold).
        if (CF > 8 && d[o + 8]! > NO_SURFACE * 0.5) continue;
        const w = Math.max(d[o + 6]!, d[o + 7]!);
        const zone = 0.5 * w + Math.max(p.minBank, p.bankShare * w) + p.fade;
        const dist = chordDistance(
          d[o]!,
          d[o + 1]!,
          d[o + 2]!,
          d[o + 3]!,
          d[o + 4]!,
          d[o + 5]!,
          a,
          R,
        );
        if (dist > zone + reach) continue;
        rel(d[o]!, d[o + 1]!, d[o + 2]!, a);
        rel(d[o + 3]!, d[o + 4]!, d[o + 5]!, a);
        out.push(d[o + 6]!, d[o + 7]!);
        channelCount++;
      }
    }
    return {
      nudgeAt: at[0]!,
      nudges: count[0]!,
      formAt: at[1]!,
      forms: count[1]!,
      gradeAt: at[2]!,
      grades: count[2]!,
      holdAt: at[3]!,
      holds: count[3]!,
      channelAt,
      channels: channelCount,
    };
  });
  return { data: Float32Array.from(out), anchors: result };
}

/**
 * The most an anchor's lists can cost one vertex (WP-2.92a), in the visits `eTally` counts:
 * `height` per `editHeight` call, `cover` per `editCover` call. Every operator header counts
 * one; a spline's packed segments four times (the nearest pass, the mean, the blend, the free
 * ends), a polygon's corners once, the channel segments once. The kernel's bounds (an
 * operator's sphere, a run's) only ever visit less.
 */
export function anchorWork(data: Float32Array, e: AnchorEdits): { height: number; cover: number } {
  let height = e.channels;
  let cover = 0;
  const walk = (at: number, count: number) => {
    let o = at;
    for (let i = 0; i < count; i++) {
      const n = data[o + 3]!;
      const spline = data[o] === FOOTPRINT_CODE.spline;
      const w =
        1 +
        (spline
          ? 4 * (n + Math.ceil(n / RUN_SEGMENTS))
          : data[o] === FOOTPRINT_CODE.polygon
            ? n
            : 0);
      height += w;
      if (data[o + 16] !== COVER_CODE.none) cover += w;
      o += opLength(data, o);
    }
  };
  walk(e.nudgeAt, e.nudges);
  walk(e.formAt, e.forms);
  walk(e.gradeAt, e.grades);
  walk(e.holdAt, e.holds);
  return { height, cover };
}

/** A packed operator record's length (floats), as the kernel's `eOpLen`. */
export function opLength(data: Float32Array, o: number): number {
  const n = data[o + 3]!;
  const head = OP_HEAD + OP_PARAMS + 4;
  if (data[o] === FOOTPRINT_CODE.spline)
    return head + n * SEG_WORDS + Math.ceil(n / RUN_SEGMENTS) * RUN_WORDS;
  if (data[o + 8] === TARGET_CODE.terrace) return head + OP_GEOMETRY + 3 * n;
  return head + OP_GEOMETRY + 2 * n;
}
