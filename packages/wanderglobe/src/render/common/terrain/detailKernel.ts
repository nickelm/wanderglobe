/**
 * The GPU detail kernel (P-017 package 5, WP-2.14b, D-079): writes a leaf's slot of the shared
 * grid (cutGrid.ts, `CUT_LAYOUT`) for the tiles the page kernel (meshKernel.ts) cannot: the
 * levels below the finest bake (7 and up), whose surface is the level-6 data read by Catmull-Rom
 * plus the render detail, and the tiles a terrain edit reaches. It does on the GPU what
 * `buildTileMesh` (tileMesh.ts) does on the CPU in the biome view with lake shores: the
 * surface of the tile and of its parent, the lake depth, the coast distance, the slope, the
 * open ground's color with the zones' shift, the forest and its edge for the canopy shell,
 * and the landform masks. `surfaceSampler` and `TerrainEdits` stay the CPU twin of every
 * height it writes; tests/gpu/detailKernel.test.ts bounds their difference at a centimeter.
 *
 * **Inputs.** The full-resolution samples of the data tile (the level-6 ancestor, or the tile
 * itself at level 6 and above) in a `TileSamplePool`; for a tile of level 1 to 6 with edits,
 * its parent's page (`TilePagePool`), whose entries are the parent's samples at the even
 * vertices. One job buffer per tile: a header, the anchors and their edits, and the canopy's
 * clearings as a bit per vertex (roads, towns and plans live on the CPU, which tests them).
 *
 * **Anchors.** Directions in float32 are off by 3 cm on the 500 km planet, which the noise's
 * finest octave and a cutting's bank would turn into centimeters of height. Each vertex is
 * therefore taken relative to an anchor: the center of the cell of a fixed lattice
 * (ANCHOR_CELLS per face edge, about 3 km) that holds the vertex, on the face `cutCanon` puts it
 * on. Its offset from the anchor is `cutLocalNear`'s (meters, precise to about 10⁻⁶ of the
 * offset; D-432); the anchor's own share of each noise octave's argument (the anchor's direction
 * times R / λ, modulo the noise's period of 256), its two tangents for the offset's tangent
 * addition and the edits relative to it are computed on the CPU in float64. The anchor depends
 * only on the vertex, so every tile that shares a vertex, at any level and from either face of
 * a seam, computes it from the same numbers and gets the same bits.
 *
 * **Summary.** The kernel also writes the slot's displayed height range and densest forest
 * (atomics on the float bits, all of them non-negative); `build` resolves with them.
 *
 * **Submissions** (WP-2.92a, D-564). `detailJobWork` bounds each vertex's edit visits from its
 * anchors' packed lists (`anchorWork`: nine `editHeight` calls at a vertex, fourteen at an even
 * one, and `editCover`), and `build` submits the vertices in ranges of at most `DISPATCH_WORK`
 * of it, each a submission of its own, writing the next range into the job's header between
 * them; the edge pass follows over all of them. With `tally` the kernel counts the visits.
 */
import type { CubeFace } from '../../../core/coords';
import { cubeFaceUvToDirection } from '../../../core/coords';
import type { Noise3 } from '../../../core/noise';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { Biome, TileCover } from '../../../world/biomes';
import {
  EDITS_FLAT_WGSL,
  EDITS_WGSL,
  FOOTPRINT_CODE,
  LAYER,
  packAnchorEdits,
} from '../../../world/edits';
import type { PackFilter } from '../../../world/edits';
import { anchorWork, EDIT_LISTS_WGSL } from '../../../world/edits/gpuEdits';
import { DETAIL } from '../../../world/edits/stack';
import { DEFORM, deformWgsl, packDeform } from '../../../world/edits/deform';
import { RESIDUAL_AT, RESIDUAL_WGSL, residualWords } from '../../../world/edits/residual';
import type { ResidualPages } from '../../../world/edits/residual';
import type { TerrainEdits, TileEditLists } from '../../../world/edits';
import type { GpuContext } from '../../../world/gpu/gpuContext';
import { WORKGROUP_SIZE } from '../../../world/gpu/gpuContext';
import { NOISE_WGSL } from '../../../world/gpu/noiseWgsl';
import { PAGE_EDGE, SAMPLE_TILE_BYTES, SPILL_WGSL } from '../../../world/gpu/tilePages';
import type { TilePagePool, TileSamplePool } from '../../../world/gpu/tilePages';
import { NO_LAKE, STRATA_INTRUSION, STRATA_WGSL } from '../../../world/gpu/tileSynth';
import { GROUND_BITS_WGSL } from '../../../world/groundBits';
import { CHANNEL_SECTION } from '../../../world/water/channelSection';
import { GROUND_HOLLOW, GROUND_HOLLOW_WGSL } from '../../../world/groundHollow';
import type { BigForms } from '../../../world/forms/bigForms';
import { FORM_SHAPE, formsWgsl, formsWithin } from '../../../world/forms/formShape';
import { MAX_BAKED_LEVEL } from '../../../world/gpu/tileSynth';
import { FINE_ANCHOR_WORDS, FINE_RELIEF, fineReliefWgsl } from '../../../world/fineRelief';
import type { FineData, FineHeights, FineRelief } from '../../../world/fineRelief';
import {
  FINE_STAMPS,
  FAN_PAINT,
  fineStampsWgsl,
  packStamps,
  STAMP_ANCHOR_WORDS,
} from '../../../world/fineStamps';
import { bedSlopeTable, bedSlopeWgsl } from '../../../world/geology/layeredRock';
import type { GeologyRecord } from '../../../world/geology/record';
import { NO_ZONE, ZONE_TUNING } from '../../../world/zones';
import {
  canonicalPoint as canonical,
  CUT_CANON_WGSL,
  CUT_DIR_WGSL,
  faceArrays,
  CUT_GROUND_STORE_WGSL,
  CUT_NORMALS_STORE_WGSL,
  CUT_SLOPE_STORE_WGSL,
  seamDirection,
  CUT_EDGE,
  CUT_PLACES,
  CUT_STRATA,
  CUT_VALUES,
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  cutStoreWgsl,
  cutLocalNearWgsl,
} from './cutGrid';
import type { ZoneTable } from './meshKernel';
import { colorWgsl } from './meshKernel';
import { ZONE_BLEND_WGSL } from '../zoneLook';
import { ORGANIC_EDGE_WGSL, WARP_DATA_LEVEL } from './organicEdge';
import { TILE_SEGMENTS, vertexSpacing } from './quadtree';
import { LAKE_DRY, landColorTable, SHORE_CLAMP, WATER_BIOME_DRY_COLORS } from './tileMesh';

/** Anchor cells per face edge (about 3 km on the 500 km planet). */
export const ANCHOR_CELLS = 256;
/** The most render-detail octaves an anchor carries (λ = 100 m down to 6.25 m). */
export const MAX_DETAIL_OCTAVES = 5;
/** Words per anchor record: face, u, v, the anchor's two tangents (D-432), the octaves' bases, the edit lists. */
// The anchor's face and cell, its tangents, the octaves' arguments, its ten edit-list words,
// its ground g0 (D-675) and its deformation list's word (0: none; WP-2.101a).
const ANCHOR_WORDS = 5 + 3 * MAX_DETAIL_OCTAVES + 10 + 2 + 2;
/** Words of a job's header (see `detailJob`). */
const HEADER_WORDS = 32;
/** Words of the clearings' mask, a bit per grid vertex. */
export const LANE_WORDS = Math.ceil(CUT_VERTICES / 32);
/** No parent page: the parent's surface comes from the data (levels 7 and up) or is the tile's own (level 0). */
const PARENT_FROM_DATA = 0;
const PARENT_FROM_PAGE = 1;
const PARENT_OWN = 2;

/** Where a slot's vertex keeps its forest density and its canopy edge (CUT_PLACES; WP-2.40b). */
const FOREST_PLACE = CUT_PLACES[3]!;
const EDGE_PLACE = CUT_PLACES[4]!;

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v3 = (c: readonly number[]) => `vec3f(${f(c[0]!)}, ${f(c[1]!)}, ${f(c[2]!)})`;

/** A vertex coordinate's anchor cell (integer face coordinates at a level of 64 · 2^level per edge). */
export function anchorCell(g: number, level: number): number {
  const c = level >= 2 ? Math.floor(g / 2 ** (level - 2)) : g * 2 ** (2 - level);
  return Math.min(ANCHOR_CELLS - 1, c);
}

export const DETAIL_HEADER_WGSL = /* wgsl */ `
const H_FACE = 0u;
const H_LEVEL = 1u;
const H_X = 2u;
const H_Y = 3u;
const H_DATA = 4u;
const H_OX = 5u;
const H_OY = 6u;
const H_SCALE = 7u;
const H_PARENT_MODE = 8u;
const H_PARENT_PAGE = 9u;
const H_OUT = 10u;
const H_OCTAVES = 11u;
const H_PARENT_OCTAVES = 12u;
const H_GRID_X = 13u;
const H_GRID_Y = 14u;
const H_GRID_NX = 15u;
const H_EXTRAS = 16u;
const H_EXTRA_COUNT = 17u;
const H_ANCHORS = 18u;
const H_EDITS = 19u;
const H_LANES = 20u;
const H_BASE = 21u;
const H_END = 22u;
const ANCHOR_WORDS = ${ANCHOR_WORDS}u;
const MAX_OCT = ${MAX_DETAIL_OCTAVES}u;
// The cutoff of the high band the edits keep (m, stack.ts's DETAIL.cutoff, WP-2.102).
const HIGH_CUTOFF = ${DETAIL.cutoff.toFixed(1)};
`;

export const DETAIL_COMMON_WGSL = /* wgsl */ `
const TEXELS: i32 = ${TILE_TEXELS};
const SEGS: i32 = ${TILE_SEGMENTS};
const EDGE: i32 = ${CUT_EDGE};
const STEP: i32 = ${TILE_TEXELS / TILE_SEGMENTS};
const STRIDE: i32 = ${TILE_STRIDE};
const BORDER: i32 = ${TILE_BORDER};
const SAMPLES: u32 = ${TILE_STRIDE * TILE_STRIDE}u;
// The density byte as one multiply by the reciprocal, rounded once, as the CPU twin
// (tileMesh.ts, densityByte) takes it: a true divide differs by an ULP from the
// compiled "/ 255.0" (D-431).
const INV_255: f32 = 1.0 / 255.0;

fn jf(i: u32) -> f32 { return bitcast<f32>(job[i]); }
fn ji(i: u32) -> i32 { return bitcast<i32>(job[i]); }

// A data sample, clamped into the tile's border.
fn sampleAt(x: i32, y: i32) -> vec4u {
  let cx = clamp(x, -BORDER, TEXELS + BORDER);
  let cy = clamp(y, -BORDER, TEXELS + BORDER);
  return samples[job[H_DATA] * SAMPLES + u32((cy + BORDER) * STRIDE + cx + BORDER)];
}
fn densityOf(m: u32) -> f32 { return f32(m >> 24u) * INV_255; }
// The forest density at (fx, fy), bilinear between the four samples round it, clamped into the
// border (forestDensityAt): the trees' contour, not the samples' squares (D-300).
fn forestBil(fx: f32, fy: f32) -> f32 {
  let lo = f32(-BORDER);
  let hi = f32(TEXELS + BORDER);
  let x = min(hi, max(lo, fx));
  let y = min(hi, max(lo, fy));
  let x0 = min(hi - 1.0, floor(x));
  let y0 = min(hi - 1.0, floor(y));
  let tx = x - x0;
  let ty = y - y0;
  let ix = i32(x0);
  let iy = i32(y0);
  let a = densityOf(sampleAt(ix, iy).z);
  let b = densityOf(sampleAt(ix + 1, iy).z);
  let c = densityOf(sampleAt(ix, iy + 1).z);
  let d = densityOf(sampleAt(ix + 1, iy + 1).z);
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}
// The data sample nearest (fx, fy), clamped into the border (Math.round: half up).
fn nearestBordered(fx: f32, fy: f32) -> vec4u {
  return sampleAt(i32(floor(fx + 0.5)), i32(floor(fy + 0.5)));
}
// A tile sample's (sx, sy) position in the data tile's samples (mapSample).
fn dataXY(sx: f32, sy: f32) -> vec2f {
  return vec2f(jf(H_OX) + sx * jf(H_SCALE), jf(H_OY) + sy * jf(H_SCALE));
}
`;

/** Words of a job's summary: the height range, the densest forest, and the edits' walk (tally). */
const SUMMARY_WORDS = 8;

/**
 * The edits' walk, counted (WP-2.92a, `DetailOptions.tally`): every operator header, spline
 * segment, ring corner and channel segment a vertex visits, summed per job (exact, and in
 * thousands so it cannot wrap) and the most of any one vertex.
 */
const TALLY_WGSL = /* wgsl */ `
var<private> eTallyN: u32 = 0u;
fn eTally(n: u32) { eTallyN += n; }
fn tallyVertex() {
  atomicAdd(&summary[3], eTallyN);
  atomicAdd(&summary[4], (eTallyN + 512u) / 1024u);
  atomicMax(&summary[5], eTallyN);
}
`;

/** The edits at a vertex and the displayed surface round it, in the walk of EDITS_WGSL. */
const GRADED_WGSL = /* wgsl */ `
// The edited height with the settle pass's residual r at the point (residual.ts, WP-2.94b), of
// the unedited height hv.x whose high band is hv.y (detailed, WP-2.102).
fn graded(p: vec3f, hv: vec2f, a: u32, r: f32) -> f32 {
  let h = hv.x;
  eWater = NO_LAKE;
  if (job[H_EDITS] == 0u || h <= 0.0) { return h; }
  return editHeight(p, h, hv.y, editsOf(a)) + r;
}
// The displayed surface at data point q, offset pa (m) from anchor a: the data, the render
// detail at the amplitude given and the edits (the smooth normal's stencil; WP-2.42). The data
// and the render detail read where layer 0 moved the ground from (w: warpAt), the edits and
// the lake where it is drawn.
fn drawnAt(q: vec2f, pa: vec3f, w: Warp, relief: f32, octaves: u32, a: u32, r: f32) -> f32 {
  let h = wet(graded(pa, detailed(bil(w.q.x, w.q.y), relief, octaves, a, pa + w.m), a, r));
  return max(max(0.0, h), lakeAt(q.x, q.y));
}
`;

/**
 * The surface, the slope and the smooth normals of the main pass (`mainWgsl`), with an
 * `editHeight` call at each point the edits are asked: the vertex, its parent, the slope's
 * four neighbors, the normals' four or eight.
 */
const SURFACE_WGSL = /* wgsl */ `  let rv = resAt(c.x, c.y, c.z, n);
  let h = graded(p, detailed(h0, relief, job[H_OCTAVES], a, pm), a, rv);
  let still = lakeAt(xy.x, xy.y);
  let lake = max(still, eWater);
  let shown = max(max(0.0, h), lake);
  let even = (i & 1) == 0 && (j & 1) == 0;
  var parentShown = 0.0;
  if (even) {
    let mode = job[H_PARENT_MODE];
    if (mode == ${PARENT_OWN}u) {
      parentShown = shown;
    } else if (mode == ${PARENT_FROM_PAGE}u) {
      let qi = u32((ji(H_X) & 1) * (SEGS / 2) + i / 2);
      let qj = u32((ji(H_Y) & 1) * (SEGS / 2) + j / 2);
      let e = pages[job[H_PARENT_PAGE] * PAGE_EDGE * PAGE_EDGE * 2u + (qj * PAGE_EDGE + qi) * 2u];
      parentShown = max(max(0.0, graded(p, vec2f(bitcast<f32>(e.x), 0.0), a, rv)), bitcast<f32>(e.y));
    } else {
      eBare = level == ${CHANNEL_SECTION.minLevel};
      eLevel = f32(level) - 1.0;
      let hp = graded(p, detailed(h0, relief, job[H_PARENT_OCTAVES], a, pm), a, rv);
      parentShown = max(max(0.0, hp), max(still, eWater));
      eBare = false;
      eLevel = E_ALL;
    }
  }

  // Tangents and meters per tile sample from the vertex grid, one-sided on the edges, from
  // offsets to the anchor of the vertex's cell on this face (precise where directions are not).
  let ja = anchorOf(face, ji(H_X) * SEGS + i, ji(H_Y) * SEGS + j, level);
  let auv = anchorUv(ja);
  let atn = anchorTan(ja);
  let gx = ji(H_X) * SEGS + i;
  let gy = ji(H_Y) * SEGS + j;
  let iu0 = max(i - 1, 0);
  let iu1 = min(i + 1, SEGS);
  let jv0 = max(j - 1, 0);
  let jv1 = min(j + 1, SEGS);
  var tu = cutLocalNear(face, gx + iu1 - i, gy, n, auv, atn) - cutLocalNear(face, gx + iu0 - i, gy, n, auv, atn);
  var tv = cutLocalNear(face, gx, gy + jv1 - j, n, auv, atn) - cutLocalNear(face, gx, gy + jv0 - j, n, auv, atn);
  let du = length(tu) / f32((iu1 - iu0) * STEP);
  let dv = length(tv) / f32((jv1 - jv0) * STEP);
  tu = normalize(tu);
  tv = normalize(tv);
  // The displayed surface one tile sample away, the edits included, the render detail not.
  let ns = TEXELS << u32(level);
  let gxs = ji(H_X) * TEXELS + sx;
  let gys = ji(H_Y) * TEXELS + sy;
  var flats = array<f32, 4>();
  var raw = array<f32, 4>();
  for (var k = 0; k < 4; k++) {
    let ox = select(select(0, 1, k == 1), -1, k == 0);
    let oy = select(select(0, 1, k == 3), -1, k == 2);
    let q = vec2f(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
    let pk = cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn);
    let wk = warpAt(pk, ja, gxs + ox, gys + oy, q);
    let r = bil(wk.q.x, wk.q.y);
    raw[k] = r;
    var g = r;
    if (job[H_EDITS] != 0u) {
      g = wet(editHeight(pk, r, 0.0, editsOf(ja)));
      if (r > 0.0) { g += resAt(face, gxs + ox, gys + oy, ns); }
    }
    flats[k] = max(max(0.0, g), lakeAt(q.x, q.y));
  }
  let slope = tu * ((flats[1] - flats[0]) / (2.0 * du)) + tv * ((flats[3] - flats[2]) / (2.0 * dv));

  // The smooth normals (WP-2.42, D-226): the drawn surface's, by central differences d tile
  // samples apart (1 for the tile's own surface, 2 for its parent's at an even vertex) with the
  // render detail's amplitude taken at the vertex, against the slope's tangents
  // (buildTileMesh's smoothNormal).
  let up = cutDir(face, gx, gy, n);
  var nOwn = up;
  var nParent = up;
  for (var w = 0; w < 2; w++) {
    let d = w + 1;
    var octaves = job[H_OCTAVES];
    if (w == 1) {
      if (!even || job[H_PARENT_MODE] == ${PARENT_OWN}u) { nParent = nOwn; break; }
      if (job[H_PARENT_MODE] == ${PARENT_FROM_PAGE}u) {
        let qi = u32((ji(H_X) & 1) * (SEGS / 2) + i / 2);
        let qj = u32((ji(H_Y) & 1) * (SEGS / 2) + j / 2);
        let at = job[H_PARENT_PAGE] * PAGE_EDGE * PAGE_EDGE * 2u + (qj * PAGE_EDGE + qi) * 2u;
        let ps = bitcast<vec3f>(pages[at + 1u].xyz);
        if (job[H_EDITS] == 0u) { nParent = normalize(up - ps); break; }
        // With edits (WP-2.42b): the page's unedited surface extended along its slope two
        // samples each way, the edits applied there, by central differences, so a road's bank
        // shades at morph 0 as its parent draws it.
        let e = pages[at];
        var he = array<f32, 4>();
        for (var k = 0; k < 4; k++) {
          let ox = select(select(0, 2, k == 1), -2, k == 0);
          let oy = select(select(0, 2, k == 3), -2, k == 2);
          let off = tu * (f32(ox) * du) + tv * (f32(oy) * dv);
          let hk = graded(cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn), vec2f(bitcast<f32>(e.x) + dot(ps, off), 0.0), ja, resAt(face, gxs + ox, gys + oy, ns));
          he[k] = max(max(0.0, hk), bitcast<f32>(e.y));
        }
        nParent = normalize(up - (tu * ((he[1] - he[0]) / (4.0 * du)) + tv * ((he[3] - he[2]) / (4.0 * dv))));
        break;
      }
      octaves = job[H_PARENT_OCTAVES];
    }
    eBare = w == 1 && level == ${CHANNEL_SECTION.minLevel};
    if (w == 1) { eLevel = f32(level) - 1.0; }
    var hs = array<f32, 4>();
    for (var k = 0; k < 4; k++) {
      let ox = select(select(0, d, k == 1), -d, k == 0);
      let oy = select(select(0, d, k == 3), -d, k == 2);
      let q = vec2f(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
      let pk = cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn);
      hs[k] = drawnAt(q, pk, warpAt(pk, ja, gxs + ox, gys + oy, q), relief, octaves, ja, resAt(face, gxs + ox, gys + oy, ns));
    }
    let g = tu * ((hs[1] - hs[0]) / (2.0 * f32(d) * du)) + tv * ((hs[3] - hs[2]) / (2.0 * f32(d) * dv));
    let nn = normalize(up - g);
    if (w == 0) { nOwn = nn; } else { nParent = nn; }
  }
  eBare = false;
  eLevel = E_ALL;

`;

/**
 * The band in the vertex's surface and in its normals' stencils (WP-2.145): SURFACE_WGSL with the
 * fine relief, a text of its own so a world drawn without the band compiles the kernel as it was.
 * The own normal's stencil reuses the slope loop's four reads of the data (the same points),
 * which pays for the band.
 */
const FINE_SURFACE_WGSL = /* wgsl */ `  // Tangents and meters per tile sample from the vertex grid, one-sided on the edges, from
  // offsets to the anchor of the vertex's cell on this face (precise where directions are not).
  let ja = anchorOf(face, ji(H_X) * SEGS + i, ji(H_Y) * SEGS + j, level);
  let auv = anchorUv(ja);
  let atn = anchorTan(ja);
  let gx = ji(H_X) * SEGS + i;
  let gy = ji(H_Y) * SEGS + j;
  let iu0 = max(i - 1, 0);
  let iu1 = min(i + 1, SEGS);
  let jv0 = max(j - 1, 0);
  let jv1 = min(j + 1, SEGS);
  var tu = cutLocalNear(face, gx + iu1 - i, gy, n, auv, atn) - cutLocalNear(face, gx + iu0 - i, gy, n, auv, atn);
  var tv = cutLocalNear(face, gx, gy + jv1 - j, n, auv, atn) - cutLocalNear(face, gx, gy + jv0 - j, n, auv, atn);
  let du = length(tu) / f32((iu1 - iu0) * STEP);
  let dv = length(tv) / f32((jv1 - jv0) * STEP);
  tu = normalize(tu);
  tv = normalize(tv);

  // The fine relief (world/fineRelief.ts, WP-2.145): at the vertex, for its spacing and its
  // parent's, with its rise along the tangents, which the normals' stencils extend it by.
  let up = cutDir(face, gx, gy, n);
  var fine = Fine(vec3f(0.0), vec3f(0.0));
  if (job[H_FINE] != 0u) {
    let ds = vec2f(du, dv) / scale;
    let gd = vec2f(f32(gx * STEP), f32(gy * STEP)) * scale;
    let far = vec2f(f32(n * STEP) * scale) - gd;
    let cell = 1 << u32(level - 2);
    fine = fineRelief(xw, h0, hg.yz / ds, ds, tu, tv, up, pm,
      vec3f(jf(a + 8u), jf(a + 9u), jf(a + 10u)), vec3f(jf(a + 11u), jf(a + 12u), jf(a + 13u)),
      vec3f(jf(a + 14u), jf(a + 15u), jf(a + 16u)),
      job[H_FINE] + (ja - job[H_ANCHORS]) / ANCHOR_WORDS * FINE_ANCHOR,
      vec2f(f32(gx & (cell - 1)), f32(gy & (cell - 1))) / f32(cell),
      min(min(gd.x, gd.y), min(far.x, far.y)), jf(H_SPACING));
    // The first level with the band morphs from one without it.
    if (level == ${FINE_RELIEF.minLevel}) { fine.par = vec3f(0.0); }
  }
  var low = Fine(vec3f(0.0), vec3f(0.0));
  if (job[H_STAMPS] != 0u) {
    withStamps(&fine, &low, h0, hg.yz * scale / vec2f(du, dv), tu, tv, pm, a);
  }
  let rv = resAt(c.x, c.y, c.z, n);
  let h = graded(p, withFine(detailed(h0, relief, job[H_OCTAVES], a, pm), fine.own.x, low.own.x), a, rv);
  let still = lakeAt(xy.x, xy.y);
  let lake = max(still, eWater);
  let shown = max(max(0.0, h), lake);
  let even = (i & 1) == 0 && (j & 1) == 0;
  var parentShown = 0.0;
  if (even) {
    let mode = job[H_PARENT_MODE];
    if (mode == ${PARENT_OWN}u) {
      parentShown = shown;
    } else if (mode == ${PARENT_FROM_PAGE}u) {
      let qi = u32((ji(H_X) & 1) * (SEGS / 2) + i / 2);
      let qj = u32((ji(H_Y) & 1) * (SEGS / 2) + j / 2);
      let e = pages[job[H_PARENT_PAGE] * PAGE_EDGE * PAGE_EDGE * 2u + (qj * PAGE_EDGE + qi) * 2u];
      parentShown = max(max(0.0, graded(p, vec2f(bitcast<f32>(e.x), 0.0), a, rv)), bitcast<f32>(e.y));
    } else {
      eBare = level == ${CHANNEL_SECTION.minLevel};
      eLevel = f32(level) - 1.0;
      let hp = graded(p, withFine(detailed(h0, relief, job[H_PARENT_OCTAVES], a, pm), fine.par.x, low.par.x), a, rv);
      parentShown = max(max(0.0, hp), max(still, eWater));
      eBare = false;
      eLevel = E_ALL;
    }
  }

  // The displayed surface one tile sample away, the edits included, the render detail not.
  let ns = TEXELS << u32(level);
  let gxs = ji(H_X) * TEXELS + sx;
  let gys = ji(H_Y) * TEXELS + sy;
  var flats = array<f32, 4>();
  var raw = array<f32, 4>();
  for (var k = 0; k < 4; k++) {
    let ox = select(select(0, 1, k == 1), -1, k == 0);
    let oy = select(select(0, 1, k == 3), -1, k == 2);
    let q = vec2f(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
    let pk = cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn);
    let wk = warpAt(pk, ja, gxs + ox, gys + oy, q);
    let r = bil(wk.q.x, wk.q.y);
    raw[k] = r;
    // The stamps' ground, extended from the vertex along its rise (the rubble's slope, not the
    // face's under it, is what the shading reads).
    var g = r;
    if (r > 0.0) { g += low.own.x + ${FINE_STAMPS.painted} * (low.own.y * f32(ox) * du + low.own.z * f32(oy) * dv); }
    let gs = g;
    if (job[H_EDITS] != 0u) {
      g = wet(editHeight(pk, gs, 0.0, editsOf(ja)));
      if (r > 0.0) { g += resAt(face, gxs + ox, gys + oy, ns); }
    }
    flats[k] = max(max(0.0, g), lakeAt(q.x, q.y));
  }
  let slope = tu * ((flats[1] - flats[0]) / (2.0 * du)) + tv * ((flats[3] - flats[2]) / (2.0 * dv));

  // The smooth normals (WP-2.42, D-226): the drawn surface's, by central differences d tile
  // samples apart (1 for the tile's own surface, 2 for its parent's at an even vertex) with the
  // render detail's amplitude taken at the vertex, against the slope's tangents
  // (buildTileMesh's smoothNormal).
  var nOwn = up;
  var nParent = up;
  for (var w = 0; w < 2; w++) {
    let d = w + 1;
    var octaves = job[H_OCTAVES];
    var band = fine.own;
    var stamp = low.own;
    if (w == 1) {
      if (!even || job[H_PARENT_MODE] == ${PARENT_OWN}u) { nParent = nOwn; break; }
      if (job[H_PARENT_MODE] == ${PARENT_FROM_PAGE}u) {
        let qi = u32((ji(H_X) & 1) * (SEGS / 2) + i / 2);
        let qj = u32((ji(H_Y) & 1) * (SEGS / 2) + j / 2);
        let at = job[H_PARENT_PAGE] * PAGE_EDGE * PAGE_EDGE * 2u + (qj * PAGE_EDGE + qi) * 2u;
        let ps = bitcast<vec3f>(pages[at + 1u].xyz);
        if (job[H_EDITS] == 0u) { nParent = normalize(up - ps); break; }
        // With edits (WP-2.42b): the page's unedited surface extended along its slope two
        // samples each way, the edits applied there, by central differences, so a road's bank
        // shades at morph 0 as its parent draws it.
        let e = pages[at];
        var he = array<f32, 4>();
        for (var k = 0; k < 4; k++) {
          let ox = select(select(0, 2, k == 1), -2, k == 0);
          let oy = select(select(0, 2, k == 3), -2, k == 2);
          let off = tu * (f32(ox) * du) + tv * (f32(oy) * dv);
          let hk = graded(cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn), vec2f(bitcast<f32>(e.x) + dot(ps, off), 0.0), ja, resAt(face, gxs + ox, gys + oy, ns));
          he[k] = max(max(0.0, hk), bitcast<f32>(e.y));
        }
        nParent = normalize(up - (tu * ((he[1] - he[0]) / (4.0 * du)) + tv * ((he[3] - he[2]) / (4.0 * dv))));
        break;
      }
      octaves = job[H_PARENT_OCTAVES];
      band = fine.par;
      stamp = low.par;
    }
    eBare = w == 1 && level == ${CHANNEL_SECTION.minLevel};
    if (w == 1) { eLevel = f32(level) - 1.0; }
    var hs = array<f32, 4>();
    for (var k = 0; k < 4; k++) {
      let ox = select(select(0, d, k == 1), -d, k == 0);
      let oy = select(select(0, d, k == 3), -d, k == 2);
      let q = vec2f(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
      let pk = cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn);
      let wk = warpAt(pk, ja, gxs + ox, gys + oy, q);
      // One sample away the data is the slope loop's.
      var hd = raw[k];
      if (w == 1) { hd = bil(wk.q.x, wk.q.y); }
      let e = band.x + band.y * f32(ox) * du + band.z * f32(oy) * dv;
      let hk = graded(pk, withFine(detailed(hd, relief, octaves, ja, pk + wk.m), e, stamp.x + stamp.y * f32(ox) * du + stamp.z * f32(oy) * dv), ja, resAt(face, gxs + ox, gys + oy, ns));
      hs[k] = max(max(0.0, wet(hk)), lakeAt(q.x, q.y));
    }
    let g = tu * ((hs[1] - hs[0]) / (2.0 * f32(d) * du)) + tv * ((hs[3] - hs[2]) / (2.0 * f32(d) * dv));
    let nn = normalize(up - g);
    if (w == 0) { nOwn = nn; } else { nParent = nn; }
  }
  eBare = false;
  eLevel = E_ALL;

`;

/**
 * The same as SURFACE_WGSL in the flat walk (D-565 (b), `?detailWgsl=flat`): every point the
 * edits are asked at is a query of one loop over the stencil (constant bound) round one
 * `editWalk` call, the cover's included, instead of `editHeight` inlined at six sites; the
 * answers go into named values and vectors, not arrays indexed in the loop. The queries: 0 the
 * vertex, 1 its parent, 2 to 5 the slope's neighbors, 6 to 9 the own normal's, 10 to 13 the
 * parent normal's (two samples away), 14 the cover. The same arithmetic in the same order.
 */
const FLAT_SURFACE_WGSL = /* wgsl */ `
  let still = lakeAt(xy.x, xy.y);
  var lake = still;
  let even = (i & 1) == 0 && (j & 1) == 0;
  let mode = job[H_PARENT_MODE];
  let edits = job[H_EDITS] != 0u;
  // The parent's page entry: its unedited height and lake, then its slope.
  var pe = vec4u(0u);
  var ps = vec3f(0.0);
  if (even && mode == ${PARENT_FROM_PAGE}u) {
    let qi = u32((ji(H_X) & 1) * (SEGS / 2) + i / 2);
    let qj = u32((ji(H_Y) & 1) * (SEGS / 2) + j / 2);
    let at = job[H_PARENT_PAGE] * PAGE_EDGE * PAGE_EDGE * 2u + (qj * PAGE_EDGE + qi) * 2u;
    pe = pages[at];
    ps = bitcast<vec3f>(pages[at + 1u].xyz);
  }
  // Tangents and meters per tile sample (SURFACE_WGSL).
  let ja = anchorOf(face, ji(H_X) * SEGS + i, ji(H_Y) * SEGS + j, level);
  let auv = anchorUv(ja);
  let atn = anchorTan(ja);
  let gx = ji(H_X) * SEGS + i;
  let gy = ji(H_Y) * SEGS + j;
  let iu0 = max(i - 1, 0);
  let iu1 = min(i + 1, SEGS);
  let jv0 = max(j - 1, 0);
  let jv1 = min(j + 1, SEGS);
  var tu = cutLocalNear(face, gx + iu1 - i, gy, n, auv, atn) - cutLocalNear(face, gx + iu0 - i, gy, n, auv, atn);
  var tv = cutLocalNear(face, gx, gy + jv1 - j, n, auv, atn) - cutLocalNear(face, gx, gy + jv0 - j, n, auv, atn);
  let du = length(tu) / f32((iu1 - iu0) * STEP);
  let dv = length(tv) / f32((jv1 - jv0) * STEP);
  tu = normalize(tu);
  tv = normalize(tv);
  let ns = TEXELS << u32(level);
  let gxs = ji(H_X) * TEXELS + sx;
  let gys = ji(H_Y) * TEXELS + sy;

  var hOwn = 0.0;
  var hPar = 0.0;
  var cov = 0.0;
  var fl = vec4f(0.0);
  var rw = vec4f(0.0);
  var hs = vec4f(0.0);
  var hp = vec4f(0.0);
  for (var q = 0u; q < 15u; q++) {
    var pt = p;
    var an = a;
    var hin = 0.0;
    var hiq = 0.0;
    var asked = true;
    let cover = q == 14u;
    // The stencil's neighbor k of the queries 2 to 13, one or two samples away.
    let k = i32(q + 2u) % 4;
    let grp = select(0u, (q - 2u) / 4u, q >= 2u);
    let d = select(1, 2, q >= 10u && q < 14u);
    let ox = select(select(0, d, k == 1), -d, k == 0);
    let oy = select(select(0, d, k == 3), -d, k == 2);
    if (q == 0u) {
      let dv = detailed(h0, relief, job[H_OCTAVES], a, pm);
      hin = dv.x;
      hiq = dv.y;
    } else if (q == 1u) {
      asked = even && mode != ${PARENT_OWN}u;
      if (asked) {
        if (mode == ${PARENT_FROM_PAGE}u) { hin = bitcast<f32>(pe.x); }
        else {
          let dv = detailed(h0, relief, job[H_PARENT_OCTAVES], a, pm);
          hin = dv.x;
          hiq = dv.y;
        }
      }
    } else if (cover) {
      asked = edits && hOwn > 0.0 && forestBil(xy.x, xy.y) > 0.0;
    } else {
      an = ja;
      pt = cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn);
      let at = vec2f(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
      // Layer 0: the data and the render detail where the ground came from (warpAt).
      let wk = warpAt(pt, ja, gxs + ox, gys + oy, at);
      if (grp == 0u) {
        hin = bil(wk.q.x, wk.q.y);
      } else if (grp == 1u) {
        let dv = detailed(bil(wk.q.x, wk.q.y), relief, job[H_OCTAVES], ja, pt + wk.m);
        hin = dv.x;
        hiq = dv.y;
      } else {
        asked = even && mode != ${PARENT_OWN}u && (mode != ${PARENT_FROM_PAGE}u || edits);
        if (asked) {
          if (mode == ${PARENT_FROM_PAGE}u) {
            let off = tu * (f32(ox) * du) + tv * (f32(oy) * dv);
            hin = bitcast<f32>(pe.x) + dot(ps, off);
          } else {
            let dv = detailed(bil(wk.q.x, wk.q.y), relief, job[H_PARENT_OCTAVES], ja, pt + wk.m);
            hin = dv.x;
            hiq = dv.y;
          }
        }
      }
    }
    // The one call: the edited height (graded, editHeight) or the cover (editCover), and the
    // settle pass's residual at the query's point (the vertex's, or the stencil's sample).
    var res = hin;
    if (asked && edits && (cover || !(hin <= 0.0))) {
      // The parent of the first level with the channels' sections draws none.
      eBare = level == ${CHANNEL_SECTION.minLevel} && (q == 1u || q >= 10u);
      eLevel = select(E_ALL, f32(level) - 1.0, q == 1u || (q >= 10u && !cover));
      let e = editsOf(an);
      res = editWalk(pt, hin, hiq, e, cover);
      if (!cover) {
        if (q < 2u) { res += resAt(c.x, c.y, c.z, n); }
        else { res += resAt(face, gxs + ox, gys + oy, ns); }
      }
      if (q == 0u) { lake = max(still, eWater); }
      else if (!cover) { res = wet(res); }
    }
    let m = vec4<bool>(k == 0, k == 1, k == 2, k == 3);
    if (q == 0u) { hOwn = res; }
    else if (q == 1u) { hPar = res; }
    else if (cover) { cov = res; }
    else if (grp == 0u) { fl = select(fl, vec4f(res), m); rw = select(rw, vec4f(hin), m); }
    else if (grp == 1u) { hs = select(hs, vec4f(res), m); }
    else { hp = select(hp, vec4f(res), m); }
  }

  let h = hOwn;
  let shown = max(max(0.0, h), lake);
  var parentShown = 0.0;
  if (even) {
    if (mode == ${PARENT_OWN}u) {
      parentShown = shown;
    } else if (mode == ${PARENT_FROM_PAGE}u) {
      parentShown = max(max(0.0, hPar), bitcast<f32>(pe.y));
    } else {
      parentShown = max(max(0.0, hPar), still);
    }
  }
  // The displayed surface one tile sample away, the edits included, the render detail not.
  let raw = array<f32, 4>(rw.x, rw.y, rw.z, rw.w);
  let flats = vec4f(
    max(max(0.0, fl.x), stencilLake(xy, scale, 0, 1)),
    max(max(0.0, fl.y), stencilLake(xy, scale, 1, 1)),
    max(max(0.0, fl.z), stencilLake(xy, scale, 2, 1)),
    max(max(0.0, fl.w), stencilLake(xy, scale, 3, 1)),
  );
  let slope = tu * ((flats.y - flats.x) / (2.0 * du)) + tv * ((flats.w - flats.z) / (2.0 * dv));

  // The smooth normals (SURFACE_WGSL): the own surface one sample apart, the parent's two.
  let up = cutDir(face, gx, gy, n);
  let own = vec4f(
    max(max(0.0, hs.x), stencilLake(xy, scale, 0, 1)),
    max(max(0.0, hs.y), stencilLake(xy, scale, 1, 1)),
    max(max(0.0, hs.z), stencilLake(xy, scale, 2, 1)),
    max(max(0.0, hs.w), stencilLake(xy, scale, 3, 1)),
  );
  let nOwn = normalize(up - (tu * ((own.y - own.x) / (2.0 * f32(1) * du)) + tv * ((own.w - own.z) / (2.0 * f32(1) * dv))));
  var nParent = nOwn;
  if (even && mode != ${PARENT_OWN}u) {
    if (mode == ${PARENT_FROM_PAGE}u) {
      if (!edits) {
        nParent = normalize(up - ps);
      } else {
        let lk = bitcast<f32>(pe.y);
        let he = vec4f(max(max(0.0, hp.x), lk), max(max(0.0, hp.y), lk), max(max(0.0, hp.z), lk), max(max(0.0, hp.w), lk));
        nParent = normalize(up - (tu * ((he.y - he.x) / (4.0 * du)) + tv * ((he.w - he.z) / (4.0 * dv))));
      }
    } else {
      let par = vec4f(
        max(max(0.0, hp.x), stencilLake(xy, scale, 0, 2)),
        max(max(0.0, hp.y), stencilLake(xy, scale, 1, 2)),
        max(max(0.0, hp.z), stencilLake(xy, scale, 2, 2)),
        max(max(0.0, hp.w), stencilLake(xy, scale, 3, 2)),
      );
      nParent = normalize(up - (tu * ((par.y - par.x) / (2.0 * f32(2) * du)) + tv * ((par.w - par.z) / (2.0 * f32(2) * dv))));
    }
  }
`;

/** The flat walk with the fine relief (FINE_SURFACE_WGSL). */
const FINE_FLAT_SURFACE_WGSL = /* wgsl */ `
  let still = lakeAt(xy.x, xy.y);
  var lake = still;
  let even = (i & 1) == 0 && (j & 1) == 0;
  let mode = job[H_PARENT_MODE];
  let edits = job[H_EDITS] != 0u;
  // The parent's page entry: its unedited height and lake, then its slope.
  var pe = vec4u(0u);
  var ps = vec3f(0.0);
  if (even && mode == ${PARENT_FROM_PAGE}u) {
    let qi = u32((ji(H_X) & 1) * (SEGS / 2) + i / 2);
    let qj = u32((ji(H_Y) & 1) * (SEGS / 2) + j / 2);
    let at = job[H_PARENT_PAGE] * PAGE_EDGE * PAGE_EDGE * 2u + (qj * PAGE_EDGE + qi) * 2u;
    pe = pages[at];
    ps = bitcast<vec3f>(pages[at + 1u].xyz);
  }
  // Tangents and meters per tile sample (SURFACE_WGSL).
  let ja = anchorOf(face, ji(H_X) * SEGS + i, ji(H_Y) * SEGS + j, level);
  let auv = anchorUv(ja);
  let atn = anchorTan(ja);
  let gx = ji(H_X) * SEGS + i;
  let gy = ji(H_Y) * SEGS + j;
  let iu0 = max(i - 1, 0);
  let iu1 = min(i + 1, SEGS);
  let jv0 = max(j - 1, 0);
  let jv1 = min(j + 1, SEGS);
  var tu = cutLocalNear(face, gx + iu1 - i, gy, n, auv, atn) - cutLocalNear(face, gx + iu0 - i, gy, n, auv, atn);
  var tv = cutLocalNear(face, gx, gy + jv1 - j, n, auv, atn) - cutLocalNear(face, gx, gy + jv0 - j, n, auv, atn);
  let du = length(tu) / f32((iu1 - iu0) * STEP);
  let dv = length(tv) / f32((jv1 - jv0) * STEP);
  tu = normalize(tu);
  tv = normalize(tv);
  let ns = TEXELS << u32(level);
  let gxs = ji(H_X) * TEXELS + sx;
  let gys = ji(H_Y) * TEXELS + sy;

  // The fine relief (world/fineRelief.ts, WP-2.145): at the vertex, for its spacing and its
  // parent's, with its rise along the tangents, which the normals' stencils extend it by.
  let up = cutDir(face, gx, gy, n);
  var fine = Fine(vec3f(0.0), vec3f(0.0));
  if (job[H_FINE] != 0u) {
    let ds = vec2f(du, dv) / scale;
    let gd = vec2f(f32(gx * STEP), f32(gy * STEP)) * scale;
    let far = vec2f(f32(n * STEP) * scale) - gd;
    let cell = 1 << u32(level - 2);
    fine = fineRelief(xw, h0, hg.yz / ds, ds, tu, tv, up, pm,
      vec3f(jf(a + 8u), jf(a + 9u), jf(a + 10u)), vec3f(jf(a + 11u), jf(a + 12u), jf(a + 13u)),
      vec3f(jf(a + 14u), jf(a + 15u), jf(a + 16u)),
      job[H_FINE] + (ja - job[H_ANCHORS]) / ANCHOR_WORDS * FINE_ANCHOR,
      vec2f(f32(gx & (cell - 1)), f32(gy & (cell - 1))) / f32(cell),
      min(min(gd.x, gd.y), min(far.x, far.y)), jf(H_SPACING));
    // The first level with the band morphs from one without it.
    if (level == ${FINE_RELIEF.minLevel}) { fine.par = vec3f(0.0); }
  }
  var low = Fine(vec3f(0.0), vec3f(0.0));
  if (job[H_STAMPS] != 0u) {
    withStamps(&fine, &low, h0, hg.yz * scale / vec2f(du, dv), tu, tv, pm, a);
  }

  var hOwn = 0.0;
  var hPar = 0.0;
  var cov = 0.0;
  var fl = vec4f(0.0);
  var rw = vec4f(0.0);
  var hs = vec4f(0.0);
  var hp = vec4f(0.0);
  for (var q = 0u; q < 15u; q++) {
    var pt = p;
    var an = a;
    var hin = 0.0;
    var hiq = 0.0;
    var lift = 0.0;
    var asked = true;
    let cover = q == 14u;
    // The stencil's neighbor k of the queries 2 to 13, one or two samples away.
    let k = i32(q + 2u) % 4;
    let grp = select(0u, (q - 2u) / 4u, q >= 2u);
    let d = select(1, 2, q >= 10u && q < 14u);
    let ox = select(select(0, d, k == 1), -d, k == 0);
    let oy = select(select(0, d, k == 3), -d, k == 2);
    if (q == 0u) {
      let dv = withFine(detailed(h0, relief, job[H_OCTAVES], a, pm), fine.own.x, low.own.x);
      hin = dv.x;
      hiq = dv.y;
    } else if (q == 1u) {
      asked = even && mode != ${PARENT_OWN}u;
      if (asked) {
        if (mode == ${PARENT_FROM_PAGE}u) { hin = bitcast<f32>(pe.x); }
        else {
          let dv = withFine(detailed(h0, relief, job[H_PARENT_OCTAVES], a, pm), fine.par.x, low.par.x);
          hin = dv.x;
          hiq = dv.y;
        }
      }
    } else if (cover) {
      asked = edits && hOwn > 0.0 &&
        (forestBil(xy.x, xy.y) > 0.0 || (even && any(low.par.yz != low.own.yz)));
    } else {
      an = ja;
      pt = cutLocalNear(face, gxs + ox, gys + oy, ns, auv, atn);
      let at = vec2f(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
      // Layer 0: the data and the render detail where the ground came from (warpAt).
      let wk = warpAt(pt, ja, gxs + ox, gys + oy, at);
      if (grp == 0u) {
        hin = bil(wk.q.x, wk.q.y);
        // The stamps' ground (FINE_SURFACE_WGSL).
        if (hin > 0.0) { lift = low.own.x + ${FINE_STAMPS.painted} * (low.own.y * f32(ox) * du + low.own.z * f32(oy) * dv); }
      } else if (grp == 1u) {
        let e = fine.own.x + fine.own.y * f32(ox) * du + fine.own.z * f32(oy) * dv;
        let el = low.own.x + low.own.y * f32(ox) * du + low.own.z * f32(oy) * dv;
        let dv = withFine(detailed(rw[k], relief, job[H_OCTAVES], ja, pt + wk.m), e, el);
        hin = dv.x;
        hiq = dv.y;
      } else {
        asked = even && mode != ${PARENT_OWN}u && (mode != ${PARENT_FROM_PAGE}u || edits);
        if (asked) {
          if (mode == ${PARENT_FROM_PAGE}u) {
            let off = tu * (f32(ox) * du) + tv * (f32(oy) * dv);
            hin = bitcast<f32>(pe.x) + dot(ps, off);
          } else {
            let e = fine.par.x + fine.par.y * f32(ox) * du + fine.par.z * f32(oy) * dv;
            let el = low.par.x + low.par.y * f32(ox) * du + low.par.z * f32(oy) * dv;
            let dv = withFine(detailed(bil(wk.q.x, wk.q.y), relief, job[H_PARENT_OCTAVES], ja, pt + wk.m), e, el);
            hin = dv.x;
            hiq = dv.y;
          }
        }
      }
    }
    // The one call: the edited height (graded, editHeight) or the cover (editCover), and the
    // settle pass's residual at the query's point (the vertex's, or the stencil's sample).
    var res = hin + lift;
    if (asked && edits && (cover || !(hin <= 0.0))) {
      // The parent of the first level with the channels' sections draws none.
      eBare = level == ${CHANNEL_SECTION.minLevel} && (q == 1u || q >= 10u);
      eLevel = select(E_ALL, f32(level) - 1.0, q == 1u || (q >= 10u && !cover));
      let e = editsOf(an);
      res = editWalk(pt, hin + lift, hiq, e, cover);
      if (!cover) {
        if (q < 2u) { res += resAt(c.x, c.y, c.z, n); }
        else { res += resAt(face, gxs + ox, gys + oy, ns); }
      }
      if (q == 0u) { lake = max(still, eWater); }
      else if (!cover) { res = wet(res); }
    }
    let m = vec4<bool>(k == 0, k == 1, k == 2, k == 3);
    if (q == 0u) { hOwn = res; }
    else if (q == 1u) { hPar = res; }
    else if (cover) { cov = res; }
    else if (grp == 0u) { fl = select(fl, vec4f(res), m); rw = select(rw, vec4f(hin), m); }
    else if (grp == 1u) { hs = select(hs, vec4f(res), m); }
    else { hp = select(hp, vec4f(res), m); }
  }

  let h = hOwn;
  let shown = max(max(0.0, h), lake);
  var parentShown = 0.0;
  if (even) {
    if (mode == ${PARENT_OWN}u) {
      parentShown = shown;
    } else if (mode == ${PARENT_FROM_PAGE}u) {
      parentShown = max(max(0.0, hPar), bitcast<f32>(pe.y));
    } else {
      parentShown = max(max(0.0, hPar), still);
    }
  }
  // The displayed surface one tile sample away, the edits included, the render detail not.
  let raw = array<f32, 4>(rw.x, rw.y, rw.z, rw.w);
  let flats = vec4f(
    max(max(0.0, fl.x), stencilLake(xy, scale, 0, 1)),
    max(max(0.0, fl.y), stencilLake(xy, scale, 1, 1)),
    max(max(0.0, fl.z), stencilLake(xy, scale, 2, 1)),
    max(max(0.0, fl.w), stencilLake(xy, scale, 3, 1)),
  );
  let slope = tu * ((flats.y - flats.x) / (2.0 * du)) + tv * ((flats.w - flats.z) / (2.0 * dv));

  // The smooth normals (SURFACE_WGSL): the own surface one sample apart, the parent's two.
  let own = vec4f(
    max(max(0.0, hs.x), stencilLake(xy, scale, 0, 1)),
    max(max(0.0, hs.y), stencilLake(xy, scale, 1, 1)),
    max(max(0.0, hs.z), stencilLake(xy, scale, 2, 1)),
    max(max(0.0, hs.w), stencilLake(xy, scale, 3, 1)),
  );
  let nOwn = normalize(up - (tu * ((own.y - own.x) / (2.0 * f32(1) * du)) + tv * ((own.w - own.z) / (2.0 * f32(1) * dv))));
  var nParent = nOwn;
  if (even && mode != ${PARENT_OWN}u) {
    if (mode == ${PARENT_FROM_PAGE}u) {
      if (!edits) {
        nParent = normalize(up - ps);
      } else {
        let lk = bitcast<f32>(pe.y);
        let he = vec4f(max(max(0.0, hp.x), lk), max(max(0.0, hp.y), lk), max(max(0.0, hp.z), lk), max(max(0.0, hp.w), lk));
        nParent = normalize(up - (tu * ((he.y - he.x) / (4.0 * du)) + tv * ((he.w - he.z) / (4.0 * dv))));
      }
    } else {
      let par = vec4f(
        max(max(0.0, hp.x), stencilLake(xy, scale, 0, 2)),
        max(max(0.0, hp.y), stencilLake(xy, scale, 1, 2)),
        max(max(0.0, hp.z), stencilLake(xy, scale, 2, 2)),
        max(max(0.0, hp.w), stencilLake(xy, scale, 3, 2)),
      );
      nParent = normalize(up - (tu * ((par.y - par.x) / (2.0 * f32(2) * du)) + tv * ((par.w - par.z) / (2.0 * f32(2) * dv))));
    }
  }
`;

/** The lake level at the stencil's neighbor k, d tile samples from the vertex (the flat walk). */
const STENCIL_LAKE_WGSL = /* wgsl */ `
fn stencilLake(xy: vec2f, scale: f32, k: i32, d: i32) -> f32 {
  let ox = select(select(0, d, k == 1), -d, k == 0);
  let oy = select(select(0, d, k == 3), -d, k == 2);
  return lakeAt(xy.x + f32(ox) * scale, xy.y + f32(oy) * scale);
}
`;
/**
 * The data's height (Catmull-Rom through the samples) in the detail kernel's WGSL and in the
 * settle pass's (settleKernel.ts): both bind \`samples\` and \`job\` alike.
 */
export const DETAIL_DATA_WGSL = /* wgsl */ `
// Catmull-Rom weights of the four samples round a fraction t (catmullRom).
fn catmullRom(t: f32) -> vec4f {
  let t2 = t * t;
  let t3 = t2 * t;
  return 0.5 * vec4f(-t3 + 2.0 * t2 - t, 3.0 * t3 - 5.0 * t2 + 2.0, -3.0 * t3 + 4.0 * t2 + t, t3 - t2);
}
// The data's height at sample coordinates, clamped into the border (dataHeight, WP-2.40c):
// Catmull-Rom through the 4 × 4 samples round the point, its outer samples on the data's face.
fn bil(fx: f32, fy: f32) -> f32 {
  let lo = f32(-BORDER);
  let hi = f32(TEXELS + BORDER);
  let x = min(hi, max(lo, fx));
  let y = min(hi, max(lo, fy));
  let x0 = min(hi - 1.0, floor(x));
  let y0 = min(hi - 1.0, floor(y));
  let wx = catmullRom(x - x0);
  let wy = catmullRom(y - y0);
  // The outer samples stay on the face (the data's coordinates by mapSample backward, within
  // the border); the two round the point are read wherever they lie.
  let scale = jf(H_SCALE);
  let faceN = f32(TEXELS << u32(ji(H_LEVEL))) * scale;
  let ox = f32(ji(H_X) * TEXELS) * scale - jf(H_OX);
  let oy = f32(ji(H_Y) * TEXELS) * scale - jf(H_OY);
  let ix = i32(x0);
  let iy = i32(y0);
  let xLo = min(ix, i32(max(lo, -ox)));
  let xHi = max(ix + 1, i32(min(hi, faceN - ox)));
  let yLo = min(iy, i32(max(lo, -oy)));
  let yHi = max(iy + 1, i32(min(hi, faceN - oy)));
  let base = bitcast<f32>(sampleAt(ix, iy).x);
  var sum = 0.0;
  for (var b = 0; b < 4; b++) {
    let j = clamp(iy + b - 1, yLo, yHi);
    var row = 0.0;
    for (var a = 0; a < 4; a++) {
      let i = clamp(ix + a - 1, xLo, xHi);
      row += wx[a] * (bitcast<f32>(sampleAt(i, j).x) - base);
    }
    sum += wy[b] * row;
  }
  return base + sum;
}
`;

/** The fine relief's part of the kernel (WP-2.145): its header words, its slope and its share. */
const FINE_COMMON_WGSL = /* wgsl */ `
const H_FINE = 23u;
const H_SPACING = 24u;
const H_STAMPS = 25u;
const H_STAMPS_PARENT = 26u;
const FINE_ANCHOR = ${FINE_ANCHOR_WORDS}u;
// The render detail with the band b over it, leveled off in the high band, and the stamps' low.
fn withFine(d: vec2f, b: f32, low: f32) -> vec2f {
  if (d.x <= 0.0) { return d; }
  return vec2f(d.x + b + low, d.y + fineHigh(b));
}
// The gullies' depth as the snow finds it at the vertex, and for its parent (none where the
// parent's level draws no stamps).
var<private> dugHere: vec2f = vec2f(0.0);
// The talus fans' share of the vertex and of its parent, and their rock (Fan.rock, 0 none).
var<private> fanHere: vec2f = vec2f(0.0);
var<private> fanRock: u32 = 0u;
// The stamps (world/fineStamps.ts, WP-2.15a) at a vertex, for its spacing and its parent's: their
// height and rise along tu and tv, rubble and a gully's bed hiding the band under them.
fn withStamps(fine: ptr<function, Fine>, low: ptr<function, Fine>, h0: f32, g: vec2f, tu: vec3f, tv: vec3f, p: vec3f, a: u32) {
  if (h0 <= 0.0) { return; }
  let sa = job[H_STAMPS] + (a - job[H_ANCHORS]) / ANCHOR_WORDS * ${STAMP_ANCHOR_WORDS}u;
  let cuv = dot(tu, tv);
  let inv = 1.0 / (1.0 - cuv * cuv);
  let G = tu * ((g.x - cuv * g.y) * inv) + tv * ((g.y - cuv * g.x) * inv);
  let s = fineStamps(p, h0, G, vec2f(1.0, 2.0) * jf(H_SPACING), jf(H_STAMPS_PARENT), sa);
  (*fine).own *= bandUnder(s.laid.w + s.dug.w);
  (*fine).par *= bandUnder(s.laidPar.w + s.dugPar.w);
  dugHere = vec2f(s.hollow, s.hollow * jf(H_STAMPS_PARENT));
  fanHere = s.fan * vec2f(1.0, jf(H_STAMPS_PARENT));
  fanRock = s.rock;
  let own = s.laid - s.dug;
  let par = s.laidPar - s.dugPar;
  (*low).own = vec3f(own.w, dot(own.xyz, tu), dot(own.xyz, tv));
  (*low).par = vec3f(par.w, dot(par.xyz, tu), dot(par.xyz, tv));
}
fn catmullRomSlope(t: f32) -> vec4f {
  let t2 = t * t;
  return 0.5 * vec4f(-3.0 * t2 + 4.0 * t - 1.0, 9.0 * t2 - 10.0 * t, -9.0 * t2 + 8.0 * t + 1.0, 3.0 * t2 - 2.0 * t);
}
// bil with its rise per data sample along x and y (dataGradient): (h, dx, dy).
fn bilGrad(fx: f32, fy: f32) -> vec3f {
  let lo = f32(-BORDER);
  let hi = f32(TEXELS + BORDER);
  let x = min(hi, max(lo, fx));
  let y = min(hi, max(lo, fy));
  let x0 = min(hi - 1.0, floor(x));
  let y0 = min(hi - 1.0, floor(y));
  let wx = catmullRom(x - x0);
  let wy = catmullRom(y - y0);
  let vx = catmullRomSlope(x - x0);
  let vy = catmullRomSlope(y - y0);
  let scale = jf(H_SCALE);
  let faceN = f32(TEXELS << u32(ji(H_LEVEL))) * scale;
  let ox = f32(ji(H_X) * TEXELS) * scale - jf(H_OX);
  let oy = f32(ji(H_Y) * TEXELS) * scale - jf(H_OY);
  let ix = i32(x0);
  let iy = i32(y0);
  let xLo = min(ix, i32(max(lo, -ox)));
  let xHi = max(ix + 1, i32(min(hi, faceN - ox)));
  let yLo = min(iy, i32(max(lo, -oy)));
  let yHi = max(iy + 1, i32(min(hi, faceN - oy)));
  let base = bitcast<f32>(sampleAt(ix, iy).x);
  var sum = vec3f(0.0);
  for (var b = 0; b < 4; b++) {
    let j = clamp(iy + b - 1, yLo, yHi);
    var row = 0.0;
    var slope = 0.0;
    for (var a = 0; a < 4; a++) {
      let i = clamp(ix + a - 1, xLo, xHi);
      let d = bitcast<f32>(sampleAt(i, j).x) - base;
      row += wx[a] * d;
      slope += vx[a] * d;
    }
    sum += vec3f(wy[b] * row, wy[b] * slope, vy[b] * row);
  }
  return vec3f(base + sum.x, sum.y, sum.z);
}
`;

/**
 * The settle raster's coordinate (settle.ts, 3 · 2^18 nodes per face edge) of lattice coordinate
 * g of n per edge (a power of two up to 2^20): g · 3 · 2^18 / n, exact in float32.
 */
export const RASTER_OF_WGSL = /* wgsl */ `
fn rasterOf(g: i32, n: i32) -> f32 {
  let e = 18 - i32(firstTrailingBit(u32(n)));
  return f32(g) * (3.0 * bitcast<f32>(u32(127 + e) << 23u));
}
`;

/**
 * The anchors of a job, their edit lists and the render detail, in the detail kernel's WGSL and
 * in the settle pass's (settleKernel.ts).
 */
export const DETAIL_ANCHOR_WGSL = /* wgsl */ `
// The anchor record (its word in \`job\`) of a canonical vertex: the lattice cell holding it.
fn anchorCellOf(g: i32, level: i32) -> i32 {
  var c = 0;
  if (level >= 2) { c = g >> u32(level - 2); } else { c = g << u32(2 - level); }
  return min(ANCHOR_CELLS - 1, c);
}
fn anchorOf(face: i32, gx: i32, gy: i32, level: i32) -> u32 {
  let cx = anchorCellOf(gx, level);
  let cy = anchorCellOf(gy, level);
  var k = 0u;
  if (face == ji(H_FACE)) {
    k = u32((cy - ji(H_GRID_Y)) * ji(H_GRID_NX) + cx - ji(H_GRID_X));
  } else {
    for (var e = 0u; e < job[H_EXTRA_COUNT]; e++) {
      let r = job[H_EXTRAS] + e * 4u;
      if (ji(r) == face && ji(r + 1u) == cx && ji(r + 2u) == cy) { k = job[r + 3u]; }
    }
  }
  return job[H_ANCHORS] + k * ANCHOR_WORDS;
}
fn anchorUv(a: u32) -> vec2f { return vec2f(jf(a + 1u), jf(a + 2u)); }
// The anchor's tangents, packed in float32 of the float64 value (D-432).
fn anchorTan(a: u32) -> vec2f { return vec2f(jf(a + 3u), jf(a + 4u)); }
fn editsOf(a: u32) -> EditLists {
  let o = a + 5u + 3u * MAX_OCT;
  return EditLists(
    job[o], job[o + 1u], job[o + 2u], job[o + 3u], job[o + 4u], job[o + 5u], job[o + 6u],
    job[o + 7u], job[o + 8u], job[o + 9u], jf(o + 10u), job[o + 12u], job[o + 13u],
  );
}

// The render detail (surfaceSampler): octaves of λ = 100 m halving, amplitude following the
// relief of the data, from the anchor's share of the argument plus the vertex's offset; with the
// high band the edits keep κ of, each octave by its share at the cutoff (stack.ts's
// highBandWeight, WP-2.102): (h + detail, high band).
fn detailed(h: f32, relief: f32, octaves: u32, a: u32, p: vec3f) -> vec2f {
  if (octaves == 0u || h <= 0.0) { return vec2f(h, 0.0); }
  var d = 0.0;
  var hi = 0.0;
  var lambda = 100.0;
  for (var k = 0u; k < octaves; k++) {
    let base = vec3f(jf(a + 5u + 3u * k), jf(a + 6u + 3u * k), jf(a + 7u + 3u * k));
    let term = 0.12 * (0.5 + relief) * (lambda / 100.0) * noise3(base + p / lambda, 0u);
    d += term;
    let c = HIGH_CUTOFF / lambda;
    hi += (1.0 - exp2(-c * c)) * term;
    lambda *= 0.5;
  }
  return vec2f(h + d, hi);
}
`;

/**
 * Layer 0 at a vertex or a stencil's sample (WP-2.101a, D-645): `warpAt(pp, a, gxs, gys, q)` is
 * the move `m` (m) at offset `pp` from anchor `a` (its deformation list, `dWarp`) and the data
 * point `q` of tile sample (gxs, gys) stepped by the face projection's linear term (tileMesh.ts,
 * `tileWarp`, the same arithmetic).
 */
export function warpWgsl(radius: number): string {
  return /* wgsl */ `
struct Warp { m: vec3f, q: vec2f }
fn warpAt(pp: vec3f, a: u32, gxs: i32, gys: i32, q: vec2f) -> Warp {
  return warpAtF(pp, a, f32(gxs), f32(gys), q);
}
// The same at a fractional tile sample (the settle pass's raster nodes; WP-2.101b).
fn warpAtF(pp: vec3f, a: u32, gxs: f32, gys: f32, q: vec2f) -> Warp {
  let m = dWarp(pp, job[a + 5u + 3u * MAX_OCT + 11u]);
  if (all(m == vec3f(0.0))) { return Warp(m, q); }
  ${faceArrays()}
  let face = ji(H_FACE);
  let ns = f32(TEXELS << u32(ji(H_LEVEL)));
  let QP = 0.78539816339744830962;
  let wu = tan(QP * (2.0 * gxs - ns) / ns);
  let wv = tan(QP * (2.0 * gys - ns) / ns);
  let len = sqrt(1.0 + wu * wu + wv * wv);
  let mn = dot(m, N[face]);
  let k = 0.5 * ns * jf(H_SCALE);
  let dx = len * (dot(m, U[face]) - wu * mn) / ${radius.toFixed(1)} / (QP * (1.0 + wu * wu)) * k;
  let dy = len * (dot(m, V[face]) - wv * mn) / ${radius.toFixed(1)} / (QP * (1.0 + wv * wv)) * k;
  return Warp(m, q + vec2f(dx, dy));
}
`;
}

/** Where the kernel's tables begin after the palette: a vec4 of the starts, then the zones' shifts. */
const STARTS_AT = 256;
const ZONES_AT = STARTS_AT + 1;
/** The starts as the kernel reads them. */
const STARTS = {
  zonesEnd: `u32(tables[${STARTS_AT}].x)`,
  bed: `u32(tables[${STARTS_AT}].y)`,
  fine: `u32(tables[${STARTS_AT}].z)`,
  domains: `u32(tables[${STARTS_AT}].w)`,
} as const;

/** The main pass's surface: the edits' walk (D-565) and whether the fine relief is in it. */
const surfaceWgsl = (flat: boolean, fine: boolean): string =>
  fine
    ? flat
      ? FINE_FLAT_SURFACE_WGSL
      : FINE_SURFACE_WGSL
    : flat
      ? FLAT_SURFACE_WGSL
      : SURFACE_WGSL;

function mainWgsl(
  radius: number,
  reliefScale: number,
  n: number,
  zoned: boolean,
  bed: boolean,
  tally: boolean,
  flat = false,
  cover = true,
  fine: FineHeights | null = null,
): string {
  return /* wgsl */ `${DETAIL_HEADER_WGSL}
// The tables: the palette to 256, then where the others are (STARTS), the zones' shifts, the bed
// slopes and the fine relief's. The text holds nothing of the one world, so that it can be compiled
// before there is one.
${bedSlopeWgsl('tables', STARTS.bed, radius)}
@group(0) @binding(0) var<storage, read> samples: array<vec4u>;
@group(0) @binding(1) var<storage, read> pages: array<vec4u>;
@group(0) @binding(2) var<storage, read> job: array<u32>;
// Per biome: the open ground's sRGB color and whether it is farmable; then per zone its shift.
@group(0) @binding(3) var<storage, read> tables: array<vec4f>;
// Per global cell: zone id | edge distance << 16.
@group(0) @binding(4) var<storage, read> zoneCells: array<u32>;
@group(0) @binding(5) var<storage, read> perm: array<u32>;
@group(0) @binding(6) var<storage, read_write> out: array<u32>;
@group(0) @binding(7) var<storage, read_write> summary: array<atomic<u32>, ${SUMMARY_WORDS}>;
${DETAIL_COMMON_WGSL}
${tally ? TALLY_WGSL : 'fn eTally(n: u32) {}'}
${cutStoreWgsl()}
${CUT_NORMALS_STORE_WGSL}${CUT_SLOPE_STORE_WGSL}${GROUND_BITS_WGSL}${CUT_GROUND_STORE_WGSL}
${NOISE_WGSL}
${CUT_CANON_WGSL}
${CUT_DIR_WGSL}
${ORGANIC_EDGE_WGSL}
${cutLocalNearWgsl(radius)}
${deformWgsl(radius)}
${warpWgsl(radius)}
${EDIT_LISTS_WGSL}
${flat ? EDITS_FLAT_WGSL : EDITS_WGSL}
${RESIDUAL_WGSL}
${RASTER_OF_WGSL}
// The settle pass's residual at lattice point (gx, gy) of n on \`face\`, where the job has edits.
fn resAt(face: i32, gx: i32, gy: i32, n: i32) -> f32 {
  if (job[H_EDITS] == 0u) { return 0.0; }
  return residualAt(face, rasterOf(gx, n), rasterOf(gy, n));
}
${colorWgsl(reliefScale)}
const NO_LAKE: f32 = ${NO_LAKE};
const LAKE_DRY: f32 = ${f(LAKE_DRY)};
const SHORE_CLAMP: f32 = ${f(SHORE_CLAMP)};
const MARSH: u32 = ${TileCover.Marsh}u;
const SEA_ICE: u32 = ${Biome.SeaIce}u;
const SAND: vec3f = ${v3(WATER_BIOME_DRY_COLORS.sand)};
const ROCK: vec3f = ${v3(WATER_BIOME_DRY_COLORS.rock)};
const ZONED: bool = ${zoned};
const ZONE_N: u32 = ${n}u;
const NO_ZONE: u32 = ${NO_ZONE}u;
const EDGE_CELLS: f32 = ${f(ZONE_TUNING.edgeCells)};
const PAGE_EDGE: u32 = ${PAGE_EDGE}u;
const ANCHOR_CELLS: i32 = ${ANCHOR_CELLS};

${DETAIL_DATA_WGSL}${SPILL_WGSL}// The lake level: the highest of the 2 × 2 samples from the floor, no higher than the lowest
// of their shown surfaces by LAKE_SPILL (lakeLevel, WP-2.135).
fn lakeAt(fx: f32, fy: f32) -> f32 {
  let x0 = i32(min(f32(TEXELS + BORDER - 1), max(f32(-BORDER), floor(fx))));
  let y0 = i32(min(f32(TEXELS + BORDER - 1), max(f32(-BORDER), floor(fy))));
  return spillCap(sampleAt(x0, y0).xy, sampleAt(x0 + 1, y0).xy, sampleAt(x0, y0 + 1).xy,
    sampleAt(x0 + 1, y0 + 1).xy);
}
// The material of the nearest sample inside the tile (materialAt).
fn materialAt(fx: f32, fy: f32) -> u32 {
  let x = i32(min(f32(TEXELS), max(0.0, floor(fx + 0.5))));
  let y = i32(min(f32(TEXELS), max(0.0, floor(fy + 0.5))));
  return sampleAt(x, y).z;
}
${STRATA_WGSL}
// The strata word at data point (fx, fy) for ground drawn at h (tileMesh.ts, strataAt): s − height
// bilinear over the four samples of the vertex's rock code (strataNear), plus h; that code.
// s at tau = 0 over the 3 x 3 round (ca, cb) of the 4 x 4 (tileMesh.ts, bracketS).
fn bracketS(tau: ptr<function, array<f32, 16>>, sv: ptr<function, array<f32, 16>>, ok: u32, ca: i32, cb: i32) -> f32 {
  var below = -1e30;
  var sBelow = 0.0;
  var above = 1e30;
  var sAbove = 0.0;
  for (var b = cb - 1; b <= cb + 1; b++) {
    for (var a = ca - 1; a <= ca + 1; a++) {
      let q = b * 4 + a;
      if ((ok & (1u << u32(q))) == 0u) { continue; }
      let t = (*tau)[q];
      if (t <= 0.0 && t > below) { below = t; sBelow = (*sv)[q]; }
      if (t >= 0.0 && t < above) { above = t; sAbove = (*sv)[q]; }
    }
  }
  if (below < -1e29) { return sAbove - above; }
  if (above > 1e29) { return sBelow - below; }
  if (above - below < 1e-6) { return sBelow; }
  return sBelow + (sAbove - sBelow) * -below / (above - below);
}
// The strata word at (fx, fy) for ground drawn at h (tileMesh.ts, strataAt, its twin). g: the
// bed plane's rise per data sample along x and y, from the domain's dip and folds (bedGrad).
fn strataAt(fx: f32, fy: f32, h: f32, near: u32, g: vec2f) -> u32 {
  if (near == 0u) { return 0u; }
  let lo = f32(-BORDER);
  let hi = f32(TEXELS + BORDER);
  let x = min(hi, max(lo, fx));
  let y = min(hi, max(lo, fy));
  let x0 = min(hi - 1.0, floor(x));
  let y0 = min(hi - 1.0, floor(y));
  let tx = x - x0;
  let ty = y - y0;
  var tau: array<f32, 16>;
  var sv: array<f32, 16>;
  var ok = 0u;
  for (var q = 0; q < 16; q++) {
    let ix = min(hi, max(lo, x0 - 1.0 + f32(q % 4)));
    let iy = min(hi, max(lo, y0 - 1.0 + f32(q / 4)));
    let e = sampleAt(i32(ix), i32(iy));
    if (strataCode(e.w) != near) { continue; }
    ok |= 1u << u32(q);
    tau[q] = bitcast<f32>(e.x) - h - (g.x * (ix - x) + g.y * (iy - y));
    sv[q] = strataS(e.w);
  }
  var sum = 0.0;
  var wsum = 0.0;
  for (var c = 0; c < 4; c++) {
    let ca = 1 + c % 2;
    let cb = 1 + c / 2;
    let w = select(1.0 - tx, tx, c % 2 == 1) * select(1.0 - ty, ty, c / 2 == 1);
    if (w <= 0.0 || (ok & (1u << u32(cb * 4 + ca))) == 0u) { continue; }
    sum += w * bracketS(&tau, &sv, ok, ca, cb);
    wsum += w;
  }
  return encodeStrata(sum / wsum, near);
}
// The rock code at (fx, fy) (tileMesh.ts, strataCodeAt): of the four samples round it, the code
// whose bilinear weights sum highest, so where two meet the line between them runs through the
// squares of the samples rather than along their edges (WP-2.88, D-450).
fn strataNear(fx: f32, fy: f32) -> u32 {
  let lo = f32(-BORDER);
  let hi = f32(TEXELS + BORDER);
  let x = min(hi, max(lo, fx));
  let y = min(hi, max(lo, fy));
  let x0 = min(hi - 1.0, floor(x));
  let y0 = min(hi - 1.0, floor(y));
  let tx = x - x0;
  let ty = y - y0;
  var code = array<u32, 4>(0u, 0u, 0u, 0u);
  var w = array<f32, 4>((1.0 - tx) * (1.0 - ty), tx * (1.0 - ty), (1.0 - tx) * ty, tx * ty);
  for (var c = 0; c < 4; c++) {
    code[c] = strataCode(sampleAt(i32(x0) + c % 2, i32(y0) + c / 2).w);
  }
  for (var c = 1; c < 4; c++) {
    for (var b = 0; b < c; b++) {
      if (code[b] == code[c]) { w[b] += w[c]; w[c] = -1.0; break; }
    }
  }
  var best = 0;
  for (var c = 1; c < 4; c++) {
    if (w[c] > w[best]) { best = c; }
  }
  return code[best];
}
fn depthAt(fx: f32, fy: f32) -> f32 {
  let l = lakeAt(fx, fy);
  return select(-LAKE_DRY, l - bil(fx, fy), l > NO_LAKE * 0.5);
}
// The same under the level \`own\` where no level is known: a step to -LAKE_DRY there would read
// as a steep shore a few meters off.
fn depthBy(own: f32, fx: f32, fy: f32) -> f32 {
  let l = lakeAt(fx, fy);
  return select(own, l, l > NO_LAKE * 0.5) - bil(fx, fy);
}

${DETAIL_ANCHOR_WGSL}${flat ? STENCIL_LAKE_WGSL : GRADED_WGSL}${GROUND_HOLLOW_WGSL}${fine ? fineReliefWgsl(STARTS.fine, STARTS.domains, fine) + fineStampsWgsl(fine.stamps) + FINE_COMMON_WGSL : ''}

// The zone's palette shift in global cell c (makeZoneShift).
fn zoneShiftCell(rgb: vec3f, c: u32) -> vec3f {
  let cell = zoneCells[c];
  let z = cell & 0xffffu;
  if (z == NO_ZONE || ${ZONES_AT}u + z >= ${STARTS.zonesEnd}) { return rgb; }
  let r = tables[${ZONES_AT}u + z];
  if (r.w < 0.5) { return rgb; }
  let w = min(1.0, (f32(cell >> 16u) + 0.5) / EDGE_CELLS);
  let hsv = rgbToHsv(rgb);
  let hue = select(r.x, abs(r.x), hsv.x < 50.0 || hsv.x > 330.0);
  return hsvToRgb(
    (hsv.x + w * hue + 360.0) % 360.0,
    min(1.0, hsv.y * (1.0 + w * (r.y - 1.0))),
    min(1.0, hsv.z * (1.0 + w * (r.z - 1.0))),
  );
}
${ZONE_BLEND_WGSL}
// The zone's palette shift at sample (sx, sy) of the tile, blended between the four cells
// round it (zoneBlendOfSample, WP-2.44).
fn zoneShift(rgb: vec3f, sx: i32, sy: i32) -> vec3f {
  if (!ZONED) { return rgb; }
  let samplesPer = u32(TEXELS) << u32(ji(H_LEVEL));
  let gx = u32(ji(H_X) * TEXELS + sx);
  let gy = u32(ji(H_Y) * TEXELS + sy);
  return zoneBlend(rgb, u32(ji(H_FACE)), gx, gy, samplesPer, ZONE_N);
}
fn bitsMin(i: u32, x: f32) { atomicMin(&summary[i], bitcast<u32>(max(x, 0.0))); }
fn bitsMax(i: u32, x: f32) { atomicMax(&summary[i], bitcast<u32>(max(x, 0.0))); }

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  // This dispatch's share of the vertices (WP-2.92a): [H_BASE, H_END).
  let v = i32(gid.x + job[H_BASE]);
  if (v >= i32(job[H_END])) { return; }
  let i = v % EDGE;
  let j = v / EDGE;
  let face = ji(H_FACE);
  let level = ji(H_LEVEL);
  let sx = i * STEP;
  let sy = j * STEP;
  let xy = dataXY(f32(sx), f32(sy));
  let scale = jf(H_SCALE);

  // The vertex on the face a seam puts it on, its anchor and its offset from it (m).
  let n = SEGS << u32(level);
  let c = cutCanon(face, ji(H_X) * SEGS + i, ji(H_Y) * SEGS + j, n);
  let a = anchorOf(c.x, c.y, c.z, level);
  let p = cutLocalNear(c.x, c.y, c.z, n, anchorUv(a), anchorTan(a));
  // Layer 0 (WP-2.101a): the data and the render detail read where the ground came from.
  let wv = warpAt(p, a, ji(H_X) * TEXELS + sx, ji(H_Y) * TEXELS + sy, xy);
  let xw = wv.q;
  let pm = p + wv.m;

  // The surface: the data, the render detail and the edits, of the tile and of its parent.
${fine ? '  let hg = bilGrad(xw.x, xw.y);\n  let h0 = hg.x;' : '  let h0 = bil(xw.x, xw.y);'}
  var relief = 0.0;
  if (h0 > 0.0 && max(job[H_OCTAVES], job[H_PARENT_OCTAVES]) > 0u) {
    let across = abs(bil(xw.x + 1.0, xw.y) - bil(xw.x - 1.0, xw.y));
    let along = abs(bil(xw.x, xw.y + 1.0) - bil(xw.x, xw.y - 1.0));
    // On a cube face's edge the relief comes from the samples along it alone.
    let ns = TEXELS << u32(level);
    let gxs = ji(H_X) * TEXELS + sx;
    let gys = ji(H_Y) * TEXELS + sy;
    let onU = gxs == 0 || gxs == ns;
    let onV = gys == 0 || gys == ns;
    relief = across + along;
    if (onU && onV) { relief = 0.0; } else if (onU) { relief = 2.0 * along; } else if (onV) { relief = 2.0 * across; }
  }
${surfaceWgsl(flat, fine !== null)}
  // The coast distance from the raw height and its gradient, or a lake's shore where nearer.
  let rU = (raw[1] - raw[0]) / (2.0 * du);
  let rV = (raw[3] - raw[2]) / (2.0 * dv);
  var shore = clamp(-h0 / max(length(vec2f(rU, rV)), 1e-6), -SHORE_CLAMP, SHORE_CLAMP);
  let mat = materialAt(xy.x, xy.y);
  if (still > NO_LAKE * 0.5) {
    let d = depthAt(xy.x, xy.y);
    let lU = (depthBy(still, xy.x + scale, xy.y) - depthBy(still, xy.x - scale, xy.y)) / (2.0 * du);
    let lV = (depthBy(still, xy.x, xy.y + scale) - depthBy(still, xy.x, xy.y - scale)) / (2.0 * dv);
    let toLake = d / max(length(vec2f(lU, lV)), 1e-6);
    var shoreNear = false;
    for (var k = 0; k < 25; k++) {
      let q = vec2f(xy.x + f32(k % 5 - 2) * scale, xy.y + f32(k / 5 - 2) * scale);
      if (depthAt(q.x, q.y) <= 0.0) { shoreNear = true; }
    }
    let pool = (mat & 0xffu) == MARSH && ((mat >> 16u) & 1u) == 0u;
    if (!pool && shoreNear && abs(toLake) < abs(shore)) {
      shore = clamp(toLake, -SHORE_CLAMP, SHORE_CLAMP);
    }
  }

  // The open ground's color in the biome view, the forest and the landform masks. Below the
  // finest bake the color, the masks and the farmland take a warped sample's material, so their
  // edges wander through the samples' squares (organicEdge.ts, D-245); the forest's density is
  // bilinear between the unwarped samples, as the trees read it (D-300). Layer 0 moves them all
  // with the ground (WP-2.101b, D-646): they are read where the ground came from (xw), the zones
  // a whole sample away at most; the lake stays (a pin holds every lake).
  var look = materialAt(xw.x, xw.y);
  if (level > ${WARP_DATA_LEVEL}) {
    let q = organicSample(face, level, ji(H_X) * TEXELS + sx, ji(H_Y) * TEXELS + sy, xw);
    look = sampleAt(q.x, q.y).z;
  }
  let biome = look & 0xffu;
  var rgb = seabed(h);
  var forest = 0.0;
  var farm = 0.0;
  if (h > 0.0) {
    rgb = tables[biome].xyz;
    if (biome <= SEA_ICE) { rgb = select(ROCK, SAND, h < 4.0); }
    let zs = floor((xw - xy) / scale + vec2f(0.5));
    rgb = zoneShift(rgb, sx + i32(zs.x), sy + i32(zs.y));
    forest = forestBil(xw.x, xw.y);
    farm = tables[biome].w;
  }
  // No canopy on a road's bed or a pad; it thins over their margins.
  // What the parent's level draws of the stamps less what this one does, which edits hide too.
  var gap = vec3f(0.0);
  var fans = ${fine ? 'fanHere' : 'vec2f(0.0)'};
${fine ? `  if (even) { gap = ${FINE_STAMPS.painted} * (tu * (low.par.y - low.own.y) + tv * (low.par.z - low.own.z)); }` : ''}
${!cover ? '' : flat ? '' : '  var cov = 0.0;\n  if (job[H_EDITS] != 0u && (forest > 0.0 || fans.x > 0.0 || any(gap != vec3f(0.0)))) { cov = editCover(p, editsOf(a)); }'}
${!cover ? '' : '  forest *= 1.0 - cov;\n  gap *= 1.0 - cov;\n  fans *= 1.0 - cov;'}
  let color = toLinear(rgb);
  // What the snow keeps to (world/groundHollow.ts), the vertex's and its parent's.
  var hollows = vec2f(0.0);
  if (level >= ${GROUND_HOLLOW.minLevel} && h0 > 0.0) {
    let gd = vec2f(f32(gx * STEP), f32(gy * STEP)) * scale;
    let far = vec2f(f32(n * STEP) * scale) - gd;
    let base = hollowBase(xw, min(min(gd.x, gd.y), min(far.x, far.y)));
    let dug = ${fine ? 'dugHere' : 'vec2f(0.0)'};
    hollows.x = hollowIn(base, dug.x);
    if (level > ${GROUND_HOLLOW.minLevel}) { hollows.y = hollowIn(base, dug.y); }
  }

  let pair = slopePair(face, slope);
  storeCut(job[H_OUT] + u32(v) * ${CUT_VERTEX_WORDS}u, array<f32, ${CUT_VALUES}>(
    h,
    select(-LAKE_DRY, max(-LAKE_DRY, lake - h), lake > NO_LAKE * 0.5),
    shore,
    forest,
    0.0,
    shown,
    parentShown,
    pair.x, pair.y, 0.0,
    color.x, color.y, color.z,
  ));
  storeGround(job[H_OUT] + u32(v) * ${CUT_VERTEX_WORDS}u, packGround(look, farm, hollows, fans, ${fine ? 'fanRock >> 16u' : '0u'}));
  storeSlopeGap(job[H_OUT] + u32(v) * ${CUT_VERTEX_WORDS}u, slopePair(face, gap));
  storeNormals(job[H_OUT] + u32(v) * ${CUT_VERTEX_WORDS}u, nOwn, nParent);
  // The strata: the bed plane's rise per data sample from the domain's dip and folds.
  let near = strataNear(xw.x, xw.y);
  var bedG = vec2f(0.0);
  if (${bed} && near > 0u && near < ${STRATA_INTRUSION}u) {
    // Where the ground came from (layer 0), as the CPU twin's strataAt reads its direction.
    let dv0 = normalize(cutDir(c.x, c.y, c.z, n) + wv.m / ${radius.toFixed(1)});
    let k = near - 1u;
    bedG = vec2f(bedSlope(k, dv0, tu) * du, bedSlope(k, dv0, tv) * dv) / scale;
  }
  var strataWord = strataAt(xw.x, xw.y, h, near, bedG);
${
  fine
    ? `  // Under a talus fan the rock is the wall's the rubble fell from.
  if (fans.x > ${FAN_PAINT.rock} && fanRock > 0u) { strataWord = encodeStrata(strataS(strataWord), fanRock & 0xffffu); }`
    : ''
}
  out[job[H_OUT] + u32(v) * ${CUT_VERTEX_WORDS}u + ${CUT_STRATA}u] = strataWord;

  bitsMin(0u, shown);
  bitsMax(1u, shown);
  if (even) {
    bitsMin(0u, parentShown);
    bitsMax(1u, parentShown);
  }
  bitsMax(2u, forest);
  ${tally ? 'tallyVertex();' : ''}
}
`;
}

/** Meshes with vertices closer than this (m) draw the whole of a form's shape. */
const ALIKE_BELOW = (
  (Math.min(...FORM_SHAPE.fluteCell) * (FORM_SHAPE.soft.keep[0] - 1)) /
  FORM_SHAPE.soft.keep[1]
).toFixed(3);

/**
 * A kernel's WGSL with the big forms (WP-2.155): the data's height (`bil`,
 * `bilGrad`) with the forms over it where the job has any (`H_FORMS`), and the ground's own
 * small relief left off them, as `tileSurface.ts` has it on the CPU. A world without forms
 * compiles the text as it was.
 */
export function withFormsWgsl(text: string): string {
  const put = (from: string, to: string) => {
    if (!text.includes(from)) throw new Error(`The kernel has no ${from.trim()}`);
    text = text.replace(from, () => to);
  };
  // The small relief's rise, and a lake's depth, are the data's own: off the forms it is all of it.
  text = text.replace(/abs\(bil\(([^;]*?)\) - bil\(/g, 'abs(bilData($1) - bilData(');
  text = text.replace(/- bil\(fx, fy\)/g, '- bilData(fx, fy)');
  put('fn bil(', 'fn bilData(');
  const relief = `else if (onV) { relief = 2.0 * across; }\n  }\n`;
  put(relief, `${relief}  relief *= formKeep;\n`);
  put(
    '  var relief = 0.0;\n',
    '  if (job[H_FORMS] != 0u) { formKeep = formsKeep(h0); formLook = fmLook; }\n  fmMode = 2u;\n  var relief = 0.0;\n',
  );
  // A form's look rides below zero in the forest density, which is none there (`formLook`).
  const look = '  let color = toLinear(rgb);\n';
  if (text.includes(look)) put(look, `  if (formLook > 0.0) { forest = -formLook; }\n${look}`);
  // The tile's surface as its own mesh draws the forms, its parent's as the parent's does.
  text = text.replace(
    / {2}let (hg|h0) = bil(Grad)?\(xw/,
    (from) => `  fmSpacing = jf(24u);\n  fmMode = 1u;\n${from}`,
  );
  text = text.replaceAll(
    'detailed(h0, relief, job[H_PARENT_OCTAVES]',
    'detailed(atParent(h0, xw.x, xw.y), relief, job[H_PARENT_OCTAVES]',
  );
  text = text.replaceAll(
    'detailed(bil(wk.q.x, wk.q.y), relief, job[H_PARENT_OCTAVES]',
    'detailed(bilParent(wk.q.x, wk.q.y), relief, job[H_PARENT_OCTAVES]',
  );
  const parent = '      octaves = job[H_PARENT_OCTAVES];\n';
  if (text.includes(parent)) put(parent, `${parent}      fmSpacing = 2.0 * jf(24u);\n`);
  if (text.includes('fn bilGrad(')) {
    put('fn bilGrad(', 'fn bilGradData(');
    const stamps = 'hg.yz * scale / vec2f(du, dv), tu, tv, pm, a);\n  }\n';
    put(
      stamps,
      `${stamps}  fine.own *= formKeep;
  fine.par *= formKeep;
  low.own *= formKeep;
  low.par *= formKeep;
  fanHere *= formKeep;
  dugHere *= formKeep;
`,
    );
    text += `
fn bilGrad(fx: f32, fy: f32) -> vec3f {
  let g = bilGradData(fx, fy);
  if (job[H_FORMS] == 0u) { return g; }
  return vec3f(withForms(job[H_FORMS], g.x, fx, fy), g.y, g.z);
}
`;
  }
  return `${text}
const H_FORMS = 27u;
var<private> formKeep: f32 = 1.0;
var<private> formLook: f32 = 0.0;
${formsWgsl('jf', 'drawn')}
fn bil(fx: f32, fy: f32) -> f32 {
  let h = bilData(fx, fy);
  let at = job[H_FORMS];
  if (at == 0u) { return h; }
  return withForms(at, h, fx, fy);
}
// The data's height as the parent's mesh draws the forms.
fn bilParent(fx: f32, fy: f32) -> f32 {
  let own = fmSpacing;
  fmSpacing = 2.0 * own;
  let h = bil(fx, fy);
  fmSpacing = own;
  return h;
}
// At the vertex, where the tile's own height is h: that, where the two draw them alike.
fn atParent(h: f32, fx: f32, fy: f32) -> f32 {
  if (job[H_FORMS] == 0u || 2.0 * fmSpacing <= ${ALIKE_BELOW}) { return h; }
  return bilParent(fx, fy);
}
`;
}

/** The forms that reach tile `t` and its stencils' samples, on its data tile's samples; or null. */
function formsOfTile(t: TileKey, data: TileKey, forms: BigForms | null): Float32Array | null {
  const all = forms && data.level === MAX_BAKED_LEVEL ? forms.forTile(data) : null;
  if (!all) return null;
  const size = TILE_TEXELS * 2 ** (data.level - t.level);
  const x = t.x * size - data.x * TILE_TEXELS;
  const y = t.y * size - data.y * TILE_TEXELS;
  return formsWithin(all, x - 3, y - 3, x + size + 3, y + size + 3);
}

/** The second pass: the canopy shell's edge density, the least forest round each vertex. */
const EDGE_WGSL = /* wgsl */ `${DETAIL_HEADER_WGSL}
@group(0) @binding(0) var<storage, read> samples: array<vec4u>;
@group(0) @binding(1) var<storage, read> job: array<u32>;
@group(0) @binding(2) var<storage, read_write> out: array<u32>;
${DETAIL_COMMON_WGSL}

// The shell's density at grid vertex (i, j): the forest, 0 in a clearing.
fn shellForest(i: i32, j: i32) -> f32 {
  let v = u32(j * EDGE + i);
  let lanes = job[H_LANES];
  if (lanes != 0u && ((job[lanes + v / 32u] >> (v % 32u)) & 1u) != 0u) { return 0.0; }
  return unpack2x16float(out[job[H_OUT] + v * ${CUT_VERTEX_WORDS}u + ${FOREST_PLACE[0]}u])[${FOREST_PLACE[1]}];
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let v = i32(gid.x);
  if (v >= EDGE * EDGE) { return; }
  let i = v % EDGE;
  let j = v / EDGE;
  var m = shellForest(i, j);
  for (var k = 0; k < 9 && m > 0.0; k++) {
    let ni = i + k % 3 - 1;
    let nj = j + k / 3 - 1;
    if (ni >= 0 && nj >= 0 && ni <= SEGS && nj <= SEGS) {
      m = min(m, shellForest(ni, nj));
    } else {
      // Beyond the tile's edge: the data's own density, nearest sample (densityAt).
      let q = dataXY(f32(ni * STEP), f32(nj * STEP));
      m = min(m, densityOf(nearestBordered(q.x, q.y).z));
    }
  }
  // The edge has a word of its own (CUT_PLACES): writing it leaves every forest density as read.
  // Its other half holds the smooth normals' high bits (CUT_NORMALS), which it keeps.
  let w = job[H_OUT] + u32(v) * ${CUT_VERTEX_WORDS}u + ${EDGE_PLACE[0]}u;
  out[w] = (out[w] & ${EDGE_PLACE[1] === 0 ? '0xffff0000u' : '0xffffu'}) | (pack2x16float(vec2f(m, 0.0)) << ${EDGE_PLACE[1] === 0 ? '0u' : '16u'});
}
`;

/** What a tile's slot is built from. */
export interface DetailSources {
  /** The tile whose full-resolution samples the surface reads, and its entry in the sample pool. */
  dataKey: TileKey;
  dataSlot: number;
  /** The parent's page, for tiles of levels 1 to 6 (their parent is baked); null for the rest. */
  parentPage: number | null;
  /**
   * The data tile's samples on the CPU, from which the fine relief's stamps are drawn (levels from
   * `FINE_STAMPS.minLevel` on, in a world that has them; WP-2.15a).
   */
  data?: FineData | null;
}

/** The slot's displayed height range (m, before exaggeration) and densest forest. */
export interface DetailSummary {
  minHeight: number;
  maxHeight: number;
  forestMax: number;
  /** With `DetailOptions.tally`: the edits' walk, counted (`eTally`). */
  tally?: {
    /** Visits over the job, in thousands rounded per vertex (×1024). */
    visits: number;
    /** The same, exact modulo 2³². */
    exact: number;
    /** The most visits of any vertex. */
    vertexMax: number;
    /** The submissions the job was split into. */
    dispatches: number;
  };
}

/**
 * The most edit visits (`anchorWork`'s estimate) one submission of the detail kernel may carry
 * (WP-2.92a, D-564). Lavapipe on four CPU threads makes about 3 · 10⁸ visits a second; a GPU
 * as slow as 10⁸ takes 0.2 s for a share of 2 · 10⁷, a tenth of Windows' 2 s limit (TDR), and
 * the estimate overstates the visits the runs leave many times over.
 */
export const DISPATCH_WORK = 2e7;

/**
 * The detail kernel's vertex ranges [base, end), in order, each of them carrying at most
 * `budget` of `work` (a vertex over the budget alone goes in a range of its own).
 */
export function dispatchRanges(work: Float64Array, budget: number): [number, number][] {
  const ranges: [number, number][] = [];
  let base = 0;
  let sum = 0;
  for (let v = 0; v < work.length; v++) {
    const w = work[v]!;
    if (v > base && sum + w > budget) {
      ranges.push([base, v]);
      base = v;
      sum = 0;
    }
    sum += w;
  }
  ranges.push([base, work.length]);
  return ranges;
}

/** The kernel's per-world options. */
export interface DetailOptions {
  radius: number;
  reliefScale: number;
  /** The render detail's noise (seeded per world: `rng(seed, 'render-detail')`). */
  detail: Noise3;
  zones?: ZoneTable | null;
  edits?: TerrainEdits | null;
  /** The fine relief by kind of ground (WP-2.145); without it the kernel is as it was. */
  fineRelief?: FineRelief | null;
  /** The big forms (WP-2.155); without them the kernel is as it was. */
  forms?: BigForms | null;
  /**
   * The ground at an anchor (m), the global height field's bilinear at the anchor's direction
   * (`globalMapSampler(height, n)`): the zero the packed records' elevations are relative to,
   * so the walk's arithmetic stays small at any altitude (D-675). A function of the anchor
   * alone, so every tile that shares one packs the same bits. A job with edits throws without it.
   */
  anchorGround?: ((dir: Readonly<Vec3d>) => number) | null;
  /** Render-detail octaves at a level (tileMesh.ts, `renderDetailOctaves`). */
  octaves: (level: number) => number;
  /** The geological record whose bed slopes the strata read (`strataAt`); level beds without. */
  geology?: GeologyRecord | null;
  /** Counts the edits' walk into the summary (tools and tests; WP-2.92a). */
  tally?: boolean;
  /** The most edit work per submission (`DISPATCH_WORK` by default). */
  dispatchWork?: number;
  /** False: no run of a spline is skipped (`packAnchorEdits`); the same heights, more work. */
  cull?: boolean;
  /**
   * The edits' WGSL (D-565): the flat walk (the default: one call into the edits, which Direct3D
   * compiles in a twentieth of the time) or EDITS_WGSL's walk (`current`). The same heights.
   */
  wgsl?: DetailWgsl;
  /** The probes (`?detailProbe`, D-565), to find what crashes D3D12; none by default. */
  probes?: readonly DetailProbe[];
  /** Where the kernel says what it is doing (`[detail]` lines in the console); silent without. */
  log?: ((line: string) => void) | null;
}

/** The edits' WGSL of the detail kernel (D-565). */
export type DetailWgsl = 'current' | 'flat';

/**
 * The detail kernel's probes (D-565, `?detailProbe=a,b`), each isolating a part of it on a
 * machine whose GPU process crashes. `compile`: the pipelines are created (asynchronously,
 * logged) and never dispatched; the CPU builds every tile. `noedits`: the tiles with edits go
 * to the kernel as usual, but every anchor's lists are packed empty (`editHeight` is entered
 * and walks nothing). `deep`: only the levels below the finest bake go to the kernel, as with
 * `?align=0`, and the tiles with edits at level 6 and coarser stay on the CPU (no parent page).
 * A footprint (`spline`, `polygon`, `disc`, `capsule`) or a layer (`landform`, `formation`,
 * `grading`, `hold`): only its operators are packed (several: any of them). `nochannels`: no
 * protected channel is packed. `nocover`: `editCover` is never called (the canopy is not
 * thinned on a road's bed); the WGSL changes.
 */
export const DETAIL_PROBES = [
  'compile',
  'noedits',
  'deep',
  'spline',
  'polygon',
  'disc',
  'capsule',
  'landform',
  'formation',
  'grading',
  'hold',
  'nochannels',
  'nocover',
] as const;
export type DetailProbe = (typeof DETAIL_PROBES)[number];

/** The probes of a `?detailProbe=` value (comma-separated); unknown names are reported. */
export function parseDetailProbes(value: string | null): {
  probes: DetailProbe[];
  unknown: string[];
} {
  const probes: DetailProbe[] = [];
  const unknown: string[] = [];
  for (const raw of (value ?? '').split(',')) {
    const name = raw.trim();
    if (!name) continue;
    if ((DETAIL_PROBES as readonly string[]).includes(name)) probes.push(name as DetailProbe);
    else unknown.push(name);
  }
  return { probes, unknown };
}

/** What the probes leave of the edits (`packAnchorEdits`'s filter); null: nothing at all. */
export function probeFilter(probes: readonly DetailProbe[]): PackFilter | null {
  if (probes.includes('noedits')) return null;
  const kinds = (['spline', 'polygon', 'disc', 'capsule'] as const).filter((k) =>
    probes.includes(k),
  );
  const layers = (['landform', 'formation', 'grading', 'hold'] as const).filter((k) =>
    probes.includes(k),
  );
  const filter: PackFilter = {};
  if (kinds.length > 0 || layers.length > 0)
    filter.keep = (footprint, layer) =>
      (kinds.length === 0 || kinds.some((k) => FOOTPRINT_CODE[k] === footprint)) &&
      (layers.length === 0 || layers.some((k) => LAYER[k] === layer));
  if (probes.includes('nochannels')) filter.channels = false;
  return filter;
}

/** One anchor of a job: its cell and face, and its unit direction (float64). */
interface Anchor {
  face: number;
  cx: number;
  cy: number;
  dir: Vec3d;
}

/**
 * The job buffer for tile `t` (exported for tests): the header, the anchors with the noise
 * octaves' bases and the edits, the seam anchors and the clearings' mask.
 */
export function detailJob(
  t: TileKey,
  src: DetailSources,
  outBase: number,
  opts: DetailOptions,
  lists: TileEditLists | null,
  lanes: Uint32Array | null,
): Uint32Array {
  return detailJobWork(t, src, outBase, opts, lists, lanes).words;
}

/**
 * The job buffer for tile `t` and the most its edits can cost each grid vertex (WP-2.92a), in
 * the visits `eTally` counts (`anchorWork`): `editHeight` nine times at every vertex (the
 * vertex, the slope's four neighbors, the normal's four), fourteen at an even one (its
 * parent's height and normal besides), and `editCover` once. All zero without edits.
 */
export function detailJobWork(
  t: TileKey,
  src: DetailSources,
  outBase: number,
  opts: DetailOptions,
  lists: TileEditLists | null,
  lanes: Uint32Array | null,
): { words: Uint32Array; work: Float64Array } {
  const R = opts.radius;
  const L = t.level;
  const n = TILE_SEGMENTS * 2 ** L;
  // The anchors of the tile's own face: a grid of cells.
  const x0 = anchorCell(t.x * TILE_SEGMENTS, L);
  const x1 = anchorCell(t.x * TILE_SEGMENTS + TILE_SEGMENTS, L);
  const y0 = anchorCell(t.y * TILE_SEGMENTS, L);
  const y1 = anchorCell(t.y * TILE_SEGMENTS + TILE_SEGMENTS, L);
  const nx = x1 - x0 + 1;
  const anchors: Anchor[] = [];
  const at = (face: number, cx: number, cy: number): Anchor => ({
    face,
    cx,
    cy,
    dir: cubeFaceUvToDirection(
      face as CubeFace,
      (cx + 0.5) / ANCHOR_CELLS,
      (cy + 0.5) / ANCHOR_CELLS,
    ),
  });
  for (let cy = y0; cy <= y1; cy++)
    for (let cx = x0; cx <= x1; cx++) anchors.push(at(t.face, cx, cy));
  // Seam anchors: the cells of the edge vertices a seam puts on another face.
  const extras: number[] = [];
  const seen = new Set<string>();
  for (let k = 0; k <= TILE_SEGMENTS; k++) {
    for (const [i, j] of [
      [k, 0],
      [k, TILE_SEGMENTS],
      [0, k],
      [TILE_SEGMENTS, k],
    ] as const) {
      const [cf, gx, gy] = canonical(t.face, t.x * TILE_SEGMENTS + i, t.y * TILE_SEGMENTS + j, n);
      if (cf === t.face) continue;
      const cx = anchorCell(gx, L);
      const cy = anchorCell(gy, L);
      const key = `${cf}/${cx}/${cy}`;
      if (seen.has(key)) continue;
      seen.add(key);
      extras.push(cf, cx, cy, anchors.length);
      anchors.push(at(cf, cx, cy));
    }
  }
  // The edits per anchor: whatever can reach its cell (half a diagonal, about 2.2 km) and a sample.
  const cellReach =
    ((Math.PI / 2) * R) / ANCHOR_CELLS + (4 * ((Math.PI / 2) * R)) / (TILE_TEXELS << L);
  // The probes (D-565) pack the lists with fewer pieces, or empty. The records' elevations are
  // packed relative to the anchor's ground (D-675), the global height field at the anchor: a
  // function of the anchor alone, so every tile that shares one packs the same bits.
  const filter = probeFilter(opts.probes ?? []);
  if (lists && opts.edits && !opts.anchorGround)
    throw new Error('DetailOptions.anchorGround is required to pack edits (D-675)');
  const grounds = anchors.map((a) =>
    opts.anchorGround ? Math.fround(opts.anchorGround(a.dir)) : 0,
  );
  const edits =
    lists && opts.edits
      ? packAnchorEdits(
          opts.edits,
          lists,
          anchors.map((a) => a.dir),
          grounds,
          cellReach,
          opts.cull ?? true,
          filter ?? { keep: () => false, channels: false },
        )
      : null;

  // Layer 0 per anchor (WP-2.101a): the records and pins that can reach its cell's samples, and
  // the points the records before them moved there.
  const field = opts.edits?.deform ?? null;
  const warps: (number[] | null)[] = anchors.map((a) =>
    field && lists?.warps?.length
      ? packDeform(field, lists.warps, lists.pins ?? [], a.dir, cellReach + 4 * DEFORM.maxMove)
      : null,
  );

  const extrasAt = HEADER_WORDS;
  const anchorsAt = extrasAt + extras.length;
  const editsAt = anchorsAt + anchors.length * ANCHOR_WORDS;
  const deformAt = editsAt + (edits?.data.length ?? 0);
  const deformAts: number[] = [];
  let deformEnd = deformAt;
  for (const w of warps) {
    deformAts.push(w && w[3]! > 0 ? deformEnd : 0);
    if (w && w[3]! > 0) deformEnd += w.length;
  }
  const lanesAt = deformEnd;
  const fineAt = lanesAt + (lanes ? LANE_WORDS : 0);
  const fine = L >= FINE_RELIEF.minLevel ? (opts.fineRelief ?? null) : null;
  const fineBlock = fine?.jobBlock(anchors, fine.sitesOf(t), fineAt) ?? null;
  // The stamps that reach the tile, from the CPU's data (WP-2.15a).
  const spacing = vertexSpacing(L, R);
  const stamps = L >= FINE_STAMPS.minLevel ? (opts.fineRelief?.stamps ?? null) : null;
  if (stamps && !src.data) throw new Error('DetailSources.data is required to draw the stamps');
  const stampsAt = fineAt + (fineBlock?.length ?? 0);
  const stampBlock = stamps
    ? packStamps(stamps.near(src.data!, t, spacing), anchors, R, stampsAt)
    : null;
  // The big forms that reach the tile or its stencils, relative to its data tile (WP-2.155).
  const formsAt = stampsAt + (stampBlock?.length ?? 0);
  const formBlock = formsOfTile(t, src.dataKey, opts.forms ?? null);
  const words = new Uint32Array(formsAt + (formBlock?.length ?? 0));
  const fl = new Float32Array(words.buffer);
  const it = new Int32Array(words.buffer);
  const scale = 2 ** (src.dataKey.level - L);
  it.set([t.face, L, t.x, t.y], 0);
  words[4] = src.dataSlot;
  fl[5] = t.x * TILE_TEXELS * scale - src.dataKey.x * TILE_TEXELS;
  fl[6] = t.y * TILE_TEXELS * scale - src.dataKey.y * TILE_TEXELS;
  fl[7] = scale;
  words[8] = L === 0 ? PARENT_OWN : src.parentPage !== null ? PARENT_FROM_PAGE : PARENT_FROM_DATA;
  words[9] = src.parentPage ?? 0;
  words[10] = outBase;
  words[11] = opts.octaves(L);
  words[12] = L > 0 ? opts.octaves(L - 1) : 0;
  it[13] = x0;
  it[14] = y0;
  it[15] = nx;
  words[16] = extrasAt;
  words[17] = extras.length / 4;
  words[18] = anchorsAt;
  words[19] = edits ? 1 : 0;
  words[20] = lanes ? lanesAt : 0;
  it.set(extras, extrasAt);
  anchors.forEach((a, k) => {
    const o = anchorsAt + k * ANCHOR_WORDS;
    words[o] = a.face;
    const u = (a.cx + 0.5) / ANCHOR_CELLS;
    const v = (a.cy + 0.5) / ANCHOR_CELLS;
    fl[o + 1] = u;
    fl[o + 2] = v;
    // The anchor's tangents for the offset's tangent addition, the float32 of the float64
    // value (cutLocalNear, D-432).
    const q = Math.PI / 4;
    fl[o + 3] = Math.fround(Math.tan(q * (2 * u - 1)));
    fl[o + 4] = Math.fround(Math.tan(q * (2 * v - 1)));
    // Each octave's argument at the anchor, modulo the noise's period (float64).
    let lambda = 100;
    for (let w = 0; w < MAX_DETAIL_OCTAVES; w++) {
      const k3 = R / lambda;
      const wrap = (x: number) => ((x % 256) + 256) % 256;
      fl[o + 5 + 3 * w] = wrap(a.dir.x * k3);
      fl[o + 6 + 3 * w] = wrap(a.dir.y * k3);
      fl[o + 7 + 3 * w] = wrap(a.dir.z * k3);
      lambda /= 2;
    }
    const e = edits?.anchors[k];
    const lo = o + 5 + 3 * MAX_DETAIL_OCTAVES;
    if (e)
      words.set(
        [
          editsAt + e.nudgeAt,
          e.nudges,
          editsAt + e.formAt,
          e.forms,
          editsAt + e.gradeAt,
          e.grades,
          editsAt + e.holdAt,
          e.holds,
          editsAt + e.channelAt,
          e.channels,
        ],
        lo,
      );
    if (e) words.set([editsAt + e.sectionAt, e.sections], lo + 12);
    // The anchor's ground (D-675): the zero its records' elevations are packed at, and the
    // float32 the walk adds back at its return.
    fl[lo + 10] = grounds[k]!;
  });
  if (edits) fl.set(edits.data, editsAt);
  warps.forEach((w, k) => {
    words[anchorsAt + k * ANCHOR_WORDS + 5 + 3 * MAX_DETAIL_OCTAVES + 11] = deformAts[k]!;
    if (deformAts[k]) fl.set(w!, deformAts[k]!);
  });
  if (lanes) words.set(lanes, lanesAt);
  if (fineBlock) {
    words.set(fineBlock, fineAt);
    words[23] = fineAt;
  }
  if (stampBlock) {
    words.set(stampBlock, stampsAt);
    words[25] = stampsAt;
    // The parent draws them too, unless it is the first level that does not.
    fl[26] = L > FINE_STAMPS.minLevel ? 1 : 0;
  }
  if (fineBlock || stampBlock || formBlock) fl[24] = spacing;
  if (formBlock) {
    fl.set(formBlock, formsAt);
    words[27] = formsAt;
  }
  words[21] = 0;
  words[22] = CUT_VERTICES;

  const work = new Float64Array(CUT_VERTICES);
  if (edits) {
    const costs = edits.anchors.map((e) => anchorWork(edits.data, e));
    const extraOf = new Map<string, number>();
    for (let k = 0; k < extras.length; k += 4)
      extraOf.set(`${extras[k]}/${extras[k + 1]}/${extras[k + 2]}`, extras[k + 3]!);
    const own = (cx: number, cy: number) => (cy - y0) * nx + cx - x0;
    for (let j = 0; j < CUT_EDGE; j++)
      for (let i = 0; i < CUT_EDGE; i++) {
        const gx = t.x * TILE_SEGMENTS + i;
        const gy = t.y * TILE_SEGMENTS + j;
        const [cf, cgx, cgy] = canonical(t.face, gx, gy, n);
        const a =
          cf === t.face
            ? own(anchorCell(cgx, L), anchorCell(cgy, L))
            : extraOf.get(`${cf}/${anchorCell(cgx, L)}/${anchorCell(cgy, L)}`)!;
        const ja = own(anchorCell(gx, L), anchorCell(gy, L));
        const calls = (i & 1) === 0 && (j & 1) === 0 && L > 0 ? 14 : 9;
        work[j * CUT_EDGE + i] =
          calls * Math.max(costs[a]!.height, costs[ja]!.height) + costs[a]!.cover;
      }
  }
  return { words, work };
}

/**
 * The clearings' mask of tile `t` for the kernel (a bit per grid vertex, LANE_WORDS words), as
 * `buildTileMesh` lowers the canopy shell: vertices within `clear`'s clearings widened by half a
 * vertex spacing, on tiles of 50 m spacing or finer; null where none applies. `forested` limits
 * the tests to vertices that can carry forest (the data's density), as the CPU's mesh does.
 */
export function canopyLanes(
  t: TileKey,
  radius: number,
  clear: ((d: Readonly<Vec3d>, extra: number) => boolean) | null,
  forested: ((i: number, j: number) => boolean) | null = null,
): Uint32Array | null {
  const spacing = vertexSpacing(t.level, radius);
  if (!clear || spacing > 50) return null;
  const mask = new Uint32Array(LANE_WORDS);
  const n = TILE_SEGMENTS * 2 ** t.level;
  const d = new Vec3d();
  let any = false;
  for (let j = 0; j < CUT_EDGE; j++) {
    for (let i = 0; i < CUT_EDGE; i++) {
      if (forested && !forested(i, j)) continue;
      seamDirection(t.face, t.x * TILE_SEGMENTS + i, t.y * TILE_SEGMENTS + j, n, d);
      if (!clear(d, spacing / 2)) continue;
      const v = j * CUT_EDGE + i;
      mask[v >>> 5]! |= 1 << (v & 31);
      any = true;
    }
  }
  return any ? mask : null;
}

/** Writes slots of the shared grid on the GPU for the finest tiles and those with edits. One per world. */
/** The kernel's WGSL and tables for `opts` (one per world). */
function kernelSources(opts: DetailOptions): {
  main: string;
  tables: Float32Array;
  cells: Uint32Array | null;
} {
  const z = opts.zones ?? null;
  if (z && TILE_TEXELS * 2 ** 12 * z.n >= 2 ** 32)
    throw new RangeError(`Zone cells of ${z.n} per face edge overflow the kernel's integers`);
  if (opts.octaves(12) > MAX_DETAIL_OCTAVES)
    throw new RangeError(`More than ${MAX_DETAIL_OCTAVES} render-detail octaves`);
  // The palette, then the zones' shifts, then the bed slopes (WP-2.74).
  const palette = landColorTable();
  let count = 0;
  if (z)
    for (let c = 0; c < z.zones.zone.length; c++)
      if (z.zones.zone[c]! !== NO_ZONE) count = Math.max(count, z.zones.zone[c]! + 1);
  const zonesEnd = ZONES_AT + Math.max(1, count);
  const bed = opts.geology ? bedSlopeTable(opts.geology) : null;
  // The fine relief's table last (WP-2.145).
  const fine = opts.fineRelief ?? null;
  const fineAt = zonesEnd + Math.ceil((bed?.length ?? 0) / 4);
  const tables = new Float32Array(
    fine ? fineAt * 4 + fine.table.length : zonesEnd * 4 + (bed?.length ?? 0),
  );
  if (fine) tables.set(fine.table, fineAt * 4);
  tables.set(palette, 0);
  tables.set([zonesEnd, zonesEnd, fineAt, fine?.domainCount ?? 0], STARTS_AT * 4);
  if (bed) tables.set(bed, zonesEnd * 4);
  for (let k = 0; k < count; k++) {
    const r = z!.zones.records[k]?.recipe;
    if (r) tables.set([r.hue, r.saturation, r.value, 1], (ZONES_AT + k) * 4);
  }
  let cells: Uint32Array | null = null;
  if (z) {
    cells = new Uint32Array(z.zones.zone.length);
    for (let c = 0; c < cells.length; c++) cells[c] = z.zones.zone[c]! | (z.zones.edge[c]! << 16);
  }
  const main = mainTextOf(opts, {
    zones: z?.n ?? null,
    bed: bed !== null,
    fine: fine?.heights ?? null,
    forms: !!opts.forms,
  });
  return { main, tables, cells };
}

/** What a kernel's text asks of its world: which of its parts there are, and none of their sizes. */
interface WorldParts {
  /** The zone map's cells a face, null without one. */
  zones: number | null;
  bed: boolean;
  fine: FineHeights | null;
  forms: boolean;
}

type TextOptions = Pick<DetailOptions, 'radius' | 'reliefScale' | 'tally' | 'wgsl' | 'probes'>;

function mainTextOf(opts: TextOptions, w: WorldParts): string {
  const main = mainWgsl(
    opts.radius,
    opts.reliefScale,
    w.zones ?? 1,
    w.zones !== null,
    w.bed,
    opts.tally ?? false,
    opts.wgsl !== 'current',
    !(opts.probes ?? []).includes('nocover'),
    w.fine,
  );
  return w.forms ? withFormsWgsl(main) : main;
}

/** The kernel compiled before its world is there (`GpuContext.ahead`), as `create` will ask for it. */
export function detailKernelsAhead(
  gpu: GpuContext,
  opts: TextOptions,
  world: WorldParts,
): (() => Promise<unknown>)[] {
  return [
    () => gpu.kernelSoon(mainTextOf(opts, world), 'main', NAMES.main),
    () => gpu.kernelSoon(EDGE_WGSL, 'main', NAMES.edge),
  ];
}

const NAMES = { main: 'the fine terrain tiles', edge: 'the fine tiles edges' } as const;

/** The detail kernel's `perm` buffer: the noise's permutation, then the residual (RESIDUAL_AT). */
export function permWords(
  permutation: Readonly<Uint8Array>,
  pages: ResidualPages | null,
): Uint32Array {
  if (permutation.length !== RESIDUAL_AT)
    throw new Error('The residual follows a 512-entry permutation');
  const res = residualWords(pages);
  const out = new Uint32Array(permutation.length + res.length);
  out.set(permutation, 0);
  out.set(res, permutation.length);
  return out;
}

/** The main pass's WGSL for `opts` (tools and tests: what the browser compiles). */
export function detailKernelWgsl(opts: DetailOptions): { main: string; edge: string } {
  return { main: kernelSources(opts).main, edge: EDGE_WGSL };
}

/** What a probe run has logged once (D-565): the first job, the first with edits, and so on. */
interface ProbeLog {
  firstJob: boolean;
  firstEdits: boolean;
  firstPage: boolean;
  firstSplit: boolean;
  biggestJob: number;
}

/** Writes slots of the shared grid on the GPU for the finest tiles and those with edits. One per world. */
export class TileDetailKernel {
  private readonly main: GPUComputePipeline;
  private readonly edge: GPUComputePipeline;
  private readonly tables: GPUBuffer;
  private readonly zoneCells: GPUBuffer;
  /** The noise's permutation, then the settle pass's residual (`permWords`). */
  private perm: GPUBuffer;
  /** The edits' residual version the perm buffer holds (`TerrainEdits.residualVersion`). */
  private residualVersion = -1;
  private readonly logged: ProbeLog = {
    firstJob: false,
    firstEdits: false,
    firstPage: false,
    firstSplit: false,
    biggestJob: 0,
  };

  /**
   * The kernel with its pipelines created asynchronously (D-565's probes): the console says
   * when each is asked for and when it is ready or failed, so a crash in compiling shows as
   * the last line. Rejects if a pipeline fails.
   */
  static async create(
    gpu: GpuContext,
    samples: TileSamplePool,
    pages: TilePagePool,
    opts: DetailOptions,
  ): Promise<TileDetailKernel> {
    const log = opts.log ?? (() => {});
    const src = kernelSources(opts);
    const one = async (name: keyof typeof NAMES, code: string): Promise<GPUComputePipeline> => {
      const t0 = performance.now();
      log(`creating the ${name} pipeline (${code.length} characters of WGSL)`);
      try {
        // Ready at once where the build had it compiled ahead (`detailKernelsAhead`).
        const p = await gpu.kernelSoon(code, 'main', NAMES[name]);
        log(`the ${name} pipeline is ready (${(performance.now() - t0).toFixed(0)} ms)`);
        return p;
      } catch (e) {
        const module = gpu.device.createShaderModule({ code, label: NAMES[name] });
        const info = await module.getCompilationInfo().catch(() => null);
        const messages = info?.messages.map(
          (m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`,
        );
        log(
          `the ${name} pipeline failed: ${String(e)}${messages?.length ? `; ${messages.join('; ')}` : ''}`,
        );
        throw e;
      }
    };
    // One after the other, so the last line names the one that was being created.
    const main = await one('main', src.main);
    const edge = await one('edge', EDGE_WGSL);
    return new TileDetailKernel(gpu, samples, pages, opts, { main, edge });
  }

  constructor(
    private readonly gpu: GpuContext,
    private readonly samples: TileSamplePool,
    private readonly pages: TilePagePool,
    readonly opts: DetailOptions,
    pipelines?: { main: GPUComputePipeline; edge: GPUComputePipeline },
  ) {
    const src = kernelSources(opts);
    this.main = pipelines?.main ?? gpu.kernel(src.main, 'main', NAMES.main);
    this.edge = pipelines?.edge ?? gpu.kernel(EDGE_WGSL, 'main', NAMES.edge);
    this.tables = gpu.storageFrom(src.tables, 'tiles.detailTables');
    this.zoneCells = src.cells
      ? gpu.storageFrom(src.cells, 'tiles.detailZoneCells')
      : gpu.storage(4, 'tiles.detailZoneCells');
    this.perm = gpu.storage(4, 'tiles.detailPerm');
    this.syncResidual();
  }

  /** Uploads the edits' residual pages with the permutation when they changed (WP-2.94b). */
  private syncResidual(): void {
    const edits = this.opts.edits ?? null;
    const version = edits?.residualVersion ?? 0;
    if (version === this.residualVersion) return;
    this.residualVersion = version;
    this.perm.destroy();
    this.perm = this.gpu.storageFrom(
      permWords(this.opts.detail.permutation, edits?.residual ?? null),
      'tiles.detailPerm',
    );
  }

  /**
   * Writes tile `t`'s slot at float `outBase` of `out` and submits it, so it is done before the
   * next frame draws; resolves with the slot's height range and densest forest. `lanes` marks
   * the grid vertices in a clearing (no canopy shell), a bit each (LANE_WORDS words).
   */
  build(
    t: TileKey,
    src: DetailSources,
    out: GPUBuffer,
    outBase: number,
    lanes: Uint32Array | null = null,
  ): Promise<DetailSummary> {
    if (src.dataSlot < 0 || src.dataSlot >= this.samples.capacity)
      throw new RangeError(`Sample pool entry ${src.dataSlot}`);
    const lists = this.opts.edits?.tileLists(t) ?? null;
    this.syncResidual();
    const { words, work } = detailJobWork(t, src, outBase, this.opts, lists, lanes);
    const ranges = dispatchRanges(work, this.opts.dispatchWork ?? DISPATCH_WORK);
    words[21] = ranges[0]![0];
    words[22] = ranges[0]![1];
    const gpu = this.gpu;
    gpu.flush();
    const job = gpu.storageFrom(words, 'tiles.detailJob');
    const summary = gpu.storageFrom(
      new Uint32Array([0x7f7fffff, 0, 0, 0, 0, 0, 0, 0]),
      'tiles.detailSummary',
    );
    const bindings = [
      { buffer: this.samples.buffer, size: this.samples.capacity * SAMPLE_TILE_BYTES },
      this.pages.buffer,
      job,
      this.tables,
      this.zoneCells,
      this.perm,
      out,
      summary,
    ];
    // The probes' console (D-565): the first job of each kind, and each job twice the size of
    // any before it over a megabyte, before its dispatch and when it is done, so the last line
    // before a crash says what was running.
    const note = this.noteJob(t, words, ranges.length);
    ranges.forEach(([base, end], k) => {
      if (k > 0) gpu.write(job, new Uint32Array([base, end]), 21 * 4);
      gpu.dispatch(this.main, bindings, [Math.ceil((end - base) / WORKGROUP_SIZE)]);
      gpu.flush();
    });
    gpu.dispatch(
      this.edge,
      [this.samples.buffer, job, out],
      [Math.ceil(CUT_VERTICES / WORKGROUP_SIZE)],
    );
    gpu.flush();
    job.destroy();
    if (note) this.opts.log?.(`${note}: submitted`);
    return gpu.read(summary, 4 * SUMMARY_WORDS).then((raw) => {
      summary.destroy();
      const fl = new Float32Array(raw);
      const u = new Uint32Array(raw);
      const sum: DetailSummary = { minHeight: fl[0]!, maxHeight: fl[1]!, forestMax: fl[2]! };
      if (note)
        this.opts.log?.(
          `${note}: done, heights ${sum.minHeight.toFixed(1)} to ${sum.maxHeight.toFixed(1)} m`,
        );
      if (this.opts.tally)
        sum.tally = {
          visits: u[4]! * 1024,
          exact: u[3]!,
          vertexMax: u[5]!,
          dispatches: ranges.length,
        };
      return sum;
    });
  }

  /** Logs a job the probes' console names (`build`); its name, or null when it is not one. */
  private noteJob(t: TileKey, words: Uint32Array, submissions: number): string | null {
    const log = this.opts.log;
    if (!log) return null;
    const g = this.logged;
    const edits = words[19] !== 0;
    const page = words[8] === PARENT_FROM_PAGE;
    const why: string[] = [];
    if (!g.firstJob) why.push('the first job');
    if (edits && !g.firstEdits) why.push('the first with edits');
    if (page && !g.firstPage) why.push("the first from its parent's page");
    if (submissions > 1 && !g.firstSplit) why.push('the first split');
    if (words.byteLength > Math.max(2 ** 20, 2 * g.biggestJob)) why.push('the largest yet');
    g.firstJob = true;
    g.firstEdits ||= edits;
    g.firstPage ||= page;
    g.firstSplit ||= submissions > 1;
    g.biggestJob = Math.max(g.biggestJob, words.byteLength);
    if (why.length === 0) return null;
    const name = `job ${t.level}/${t.face}/${t.x}/${t.y}`;
    log(
      `${name} (${why.join(', ')}): ${(words.byteLength / 1024).toFixed(0)} KiB, edits ${edits ? 'packed' : 'none'}, ` +
        `${submissions} submission${submissions === 1 ? '' : 's'}; dispatching`,
    );
    return name;
  }

  dispose(): void {
    for (const b of [this.tables, this.zoneCells, this.perm]) b.destroy();
  }
}
