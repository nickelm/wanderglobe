/**
 * The GPU twin of the edits (WP-2.14b, D-079): `TerrainEdits.apply` and `cover` in WGSL, for the
 * kernel that writes the terrain's finest tiles on the GPU (render/common/terrain/detailKernel.ts).
 * The TypeScript in terrainEdits.ts, corridor.ts, channels.ts and pad.ts stays the reference, the
 * CPU twin every point query uses; a GPU test bounds the difference of the heights at a centimeter.
 *
 * **Precision.** A unit direction in float32 is off by up to 6 · 10⁻⁸, 3 cm on the 500 km
 * planet, which a cutting's bank turns into 3 cm of height. So the GPU works in meters relative
 * to an **anchor** near the point: the kernel gives each vertex the offset from its anchor
 * (`cutLocal`, from angle differences, precise to about 10⁻⁶ of the offset), and the edits of
 * each anchor are packed here with their positions relative to it, subtracted in float64. An
 * anchor is a fixed point of a lattice chosen from the vertex's own position, so every tile
 * that shares a vertex computes it from the same numbers and gets the same bits.
 *
 * **Layout.** One float32 chunk per job; per anchor, three lists of records (`AnchorEdits` gives
 * their offsets in the chunk and their counts):
 * - corridors by corridor, sorted by priority and then corridor as `applyTo` paints them: per
 *   corridor its priority and its segment count, then per segment SEG_WORDS: a and b relative
 *   to the anchor (m), zA, zB, halfWidth, fillRun, cutRun, reach, fade, and the grades past a
 *   and past b (`extend`, WP-2.91);
 * - protected channel segments, CHANNEL_WORDS each: a and b (m), the widths at a and b;
 * - the mouths' terraform (D-475), MOUTH_WORDS each: the apex relative to the anchor (m),
 *   the unit axis into the hill, the floor, the formation's half-width, the skirt, the fade,
 *   the road's climb out and the floor's climb in (WP-2.91);
 * - pads, PAD_WORDS each: the center relative to the anchor (m), the unit tangents along the
 *   heading and to its right, along0, along1, across0, across1, elevation, margin.
 * A list holds what can reach any point within `reach` m of the anchor, from the tile's own lists
 * (`TerrainEdits.tileLists`), so it holds everything `forTile` would apply at the tile's
 * vertices near that anchor.
 */
import type { Vec3d } from '../../core/vec3d';
import { BORE_HOLD, BORE_SEGMENT_FIELDS } from './boreHold';
import { CHANNEL_PROTECTION } from './channels';
import { CORRIDOR_SEGMENT_FIELDS } from './corridor';
import { TERRAFORM } from './mouth';
import type { TerrainEdits, TileEditLists } from './terrainEdits';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';

/** Floats per corridor segment record. */
export const SEG_WORDS = 15;
/** Floats per channel segment record. */
export const CHANNEL_WORDS = 8;
/** Floats per bore hold segment record (WP-2.89). */
export const BORE_WORDS = 14;
/** Floats per mouth terraform record. */
export const MOUTH_WORDS = 12;
/** Floats per pad record. */
export const PAD_WORDS = 15;

/** Where one anchor's lists start in the chunk (floats) and how long they are. */
export interface AnchorEdits {
  corridorAt: number;
  groups: number;
  channelAt: number;
  channels: number;
  boreAt: number;
  bores: number;
  mouthAt: number;
  mouths: number;
  padAt: number;
  pads: number;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * WGSL of the edits. The including kernel declares `job: array<u32>` (the chunk's floats as
 * bits) and `fn jf(i: u32) -> f32 { return bitcast<f32>(job[i]); }`. Positions are in meters
 * relative to the anchor; `at` and the counts come from the anchor's `AnchorEdits`, offset by
 * the chunk's start in `job`.
 */
export const EDITS_WGSL = /* wgsl */ `
fn eSmooth(a: f32, b: f32, x: f32) -> f32 {
  if (b <= a) { return select(1.0, 0.0, x < a); }
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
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
// One corridor's nearest segment from the record at \`o\` (\`count\` of them): its record, distance
// and design elevation; the record is 0xffffffff when the list is empty. Past the polyline's
// ends the design runs on at the end's grade (segmentNearest, WP-2.91).
struct ENear { rec: u32, d: f32, z: f32 };
fn eCorridorNearest(p: vec3f, o: u32, count: u32) -> ENear {
  var best = ENear(0xffffffffu, 3.0e38, 0.0);
  for (var s = 0u; s < count; s++) {
    let r = o + s * ${SEG_WORDS}u;
    let a = eVec(r);
    let b = eVec(r + 3u);
    let n = eNearest(p, a, b);
    if (n.x < best.d) {
      var z = jf(r + 6u) + (jf(r + 7u) - jf(r + 6u)) * n.y;
      let ab = b - a;
      let len2 = dot(ab, ab);
      if (len2 > 1e-12) {
        let len = sqrt(len2);
        let raw = dot(p - a, ab) / len2;
        if (raw < 0.0) { z += jf(r + 13u) * -raw * len; }
        else if (raw > 1.0) { z += jf(r + 14u) * (raw - 1.0) * len; }
      }
      best = ENear(r, n.x, z);
    }
  }
  return best;
}
// The corridors (corridorAt, applyTo's continuous blend, WP-2.91): by priority, lowest first,
// each priority's weighted mean target pulling the ground so far by W = 1 − Π(1 − w).
fn eCorridors(p: vec3f, h: f32, at: u32, groups: u32) -> f32 {
  var res = h;
  var num = 0.0;
  var den = 0.0;
  var keep = 1.0;
  var o = at;
  for (var g = 0u; g < groups; g++) {
    let priority = jf(o);
    let count = u32(jf(o + 1u));
    let n = eCorridorNearest(p, o + 2u, count);
    o += 2u + count * ${SEG_WORDS}u;
    if (n.rec != 0xffffffffu) {
      let w = jf(n.rec + 8u);
      let reach = jf(n.rec + 11u);
      if (n.d < reach) {
        var goal = n.z;
        if (n.d > w) {
          let e = n.d - w;
          goal = min(max(res, n.z - e / jf(n.rec + 9u)), n.z + e / jf(n.rec + 10u));
        }
        let weight = 1.0 - eSmooth(reach - jf(n.rec + 12u), reach, n.d);
        if (weight > 0.0) {
          num += weight * goal;
          den += weight;
          keep *= 1.0 - weight;
        }
      }
    }
    // The last corridor of its priority: paint the priority's mean over the ground so far.
    let last = g + 1u >= groups || jf(o) != priority;
    if (last) {
      if (den > 0.0) { res += (1.0 - keep) * (num / den - res); }
      num = 0.0;
      den = 0.0;
      keep = 1.0;
    }
  }
  return res;
}
// How strongly the ground is held to its carved height inside a channel (channelHold).
fn eHold(p: vec3f, at: u32, count: u32) -> f32 {
  var hold = 0.0;
  for (var s = 0u; s < count; s++) {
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
// The bores' rock hold (boreAt, WP-2.89): a pure raise to the cap round the bore's
// line. The record: a and b (m, relative), the cap's altitude at a and b, the arc
// lengths at a and b, the faces' arc lengths, the cap's radius and its reach. The
// along-ramp is a smoothstep the chord's ends cannot stand in for, so it is
// evaluated here, exactly as boreHoldRaise does.
fn eBores(p: vec3f, h: f32, at: u32, count: u32) -> f32 {
  var res = h;
  for (var k = 0u; k < count; k++) {
    let r = at + k * ${BORE_WORDS}u;
    let n = eNearest(p, eVec(r), eVec(r + 3u));
    let reach = jf(r + 13u);
    if (n.x >= reach) { continue; }
    let sa = jf(r + 8u) + (jf(r + 9u) - jf(r + 8u)) * n.y;
    var w = eSmooth(0.0, ${f(BORE_HOLD.alongFade)}, sa - jf(r + 10u));
    w *= eSmooth(0.0, ${f(BORE_HOLD.alongFade)}, jf(r + 11u) - sa);
    if (w <= 0.0) { continue; }
    w *= 1.0 - eSmooth(jf(r + 12u), reach, n.x);
    if (w <= 0.0) { continue; }
    let cap = jf(r + 6u) + (jf(r + 7u) - jf(r + 6u)) * n.y;
    res = res + w * max(0.0, cap - res);
  }
  return res;
}
// The mouths' terraform (mouthAt): the cap the ground is held under and the edit's weight.
// The record: the apex (m, relative), the unit axis into the hill, the floor, the formation's
// half-width, the skirt, the fade, the road's climb out behind the apex and the floor's climb
// in ahead of it (WP-2.91).
fn eMouth(p: vec3f, r: u32) -> vec2f {
  let d = p - eVec(r);
  let rr = length(d);
  let half = jf(r + 7u);
  let skirt = jf(r + 8u);
  let fade = min(jf(r + 9u), skirt);
  let al = dot(d, eVec(r + 3u));
  var bore = 0.0;
  if (rr > 1e-9) { bore = max(0.0, al / rr); }
  let keep = bore * bore;
  let slope = ${f(1 / TERRAFORM.run)} + ${f(1 - 1 / TERRAFORM.run)} * keep;
  let cap = jf(r + 6u) + max(0.0, rr - half) * slope + max(0.0, -al) * jf(r + 10u) + max(0.0, al) * jf(r + 11u);
  let reach = half + skirt * (1.0 - keep);
  if (rr >= half + skirt + fade) { return vec2f(cap, 0.0); }
  return vec2f(cap, 1.0 - eSmooth(reach - fade, reach, rr));
}
// The terrain's weight around the pad at \`r\` (padWeight): 0 on it, 1 beyond its margin.
fn ePadWeight(p: vec3f, r: u32) -> f32 {
  let d = p - eVec(r);
  let along = dot(d, eVec(r + 3u));
  let across = dot(d, eVec(r + 6u));
  let margin = jf(r + 14u);
  let ea = max(max(jf(r + 9u) - along, 0.0), along - jf(r + 10u));
  let ec = max(max(jf(r + 11u) - across, 0.0), across - jf(r + 12u));
  if (ea >= margin || ec >= margin) { return 1.0; }
  let dist = length(vec2f(ea, ec));
  if (dist <= 0.0) { return 0.0; }
  if (dist >= margin) { return 1.0; }
  let t = dist / margin;
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}
// The edited height (TerrainEdits.apply): corridors, then the bores' rock held over the
// tubes, then the channels held (WP-2.91), then the mouths' terraform cut, then the pads.
fn editHeight(p: vec3f, h: f32, e: EditLists) -> f32 {
  if (h <= 0.0) { return h; }
  var res = eCorridors(p, h, e.corridorAt, e.groups);
  if (e.bores > 0u) { res = eBores(p, res, e.boreAt, e.bores); }
  if (res > h && e.channels > 0u) {
    let hold = eHold(p, e.channelAt, e.channels);
    if (hold > 0.0) { res -= hold * (res - h); }
  }
  for (var k = 0u; k < e.mouths; k++) {
    let mw = eMouth(p, e.mouthAt + k * ${MOUTH_WORDS}u);
    if (mw.y > 0.0) { res -= mw.y * max(0.0, res - mw.x); }
  }
  for (var k = 0u; k < e.pads; k++) {
    let r = e.padAt + k * ${PAD_WORDS}u;
    let w = ePadWeight(p, r);
    if (w >= 1.0) { continue; }
    let elevation = jf(r + 13u);
    res = elevation + (res - elevation) * w;
    break;
  }
  return res;
}
// How much of the ground is bare formation (TerrainEdits.cover): 1 on a pad or a road's bed.
fn editCover(p: vec3f, e: EditLists) -> f32 {
  var c = 0.0;
  for (var k = 0u; k < e.pads; k++) { c = max(c, 1.0 - ePadWeight(p, e.padAt + k * ${PAD_WORDS}u)); }
  if (c >= 1.0) { return c; }
  var o = e.corridorAt;
  for (var g = 0u; g < e.groups; g++) {
    let count = u32(jf(o + 1u));
    let n = eCorridorNearest(p, o + 2u, count);
    o += 2u + count * ${SEG_WORDS}u;
    if (n.rec == 0xffffffffu) { continue; }
    let w = jf(n.rec + 8u);
    if (n.d >= jf(n.rec + 11u)) { continue; }
    c = max(c, 1.0 - eSmooth(w, w + max(2.0, 0.5 * w), n.d));
  }
  return c;
}
`;

/** WGSL of the struct `editHeight` and `editCover` take: one anchor's lists, offsets in `job`. */
export const EDIT_LISTS_WGSL = /* wgsl */ `
struct EditLists { corridorAt: u32, groups: u32, channelAt: u32, channels: u32, boreAt: u32, bores: u32, mouthAt: u32, mouths: u32, padAt: u32, pads: u32 };
`;

/** Distance (m) from unit direction `c` to the chord a–b of unit directions, as segmentNearest. */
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
 * chunk: each record that can reach a point within `reach` m of the anchor, positions relative
 * to the anchor in meters, subtracted in float64. Returns the chunk and each anchor's offsets.
 */
export function packAnchorEdits(
  edits: TerrainEdits,
  lists: TileEditLists,
  anchors: readonly Readonly<Vec3d>[],
  reach: number,
): { data: Float32Array; anchors: AnchorEdits[] } {
  const R = edits.radius;
  const seg = edits.corridorTable;
  const channels = edits.channelSegments;
  const CF = channels?.fields ?? RIVER_SEGMENT_FIELDS;
  const out: number[] = [];
  const rel = (x: number, y: number, z: number, a: Readonly<Vec3d>) =>
    out.push((x - a.x) * R, (y - a.y) * R, (z - a.z) * R);
  const result = anchors.map((a): AnchorEdits => {
    const corridorAt = out.length;
    let groups = 0;
    for (const g of lists.groups) {
      const near = g.ids.filter((s) => {
        const o = s * CORRIDOR_SEGMENT_FIELDS;
        const d = chordDistance(
          seg[o]!,
          seg[o + 1]!,
          seg[o + 2]!,
          seg[o + 3]!,
          seg[o + 4]!,
          seg[o + 5]!,
          a,
          R,
        );
        return d <= seg[o + 11]! + reach;
      });
      if (near.length === 0) continue;
      groups++;
      out.push(g.priority, near.length);
      for (const s of near) {
        const o = s * CORRIDOR_SEGMENT_FIELDS;
        rel(seg[o]!, seg[o + 1]!, seg[o + 2]!, a);
        rel(seg[o + 3]!, seg[o + 4]!, seg[o + 5]!, a);
        for (let k = 6; k <= 12; k++) out.push(seg[o + k]!);
        out.push(seg[o + 15]!, seg[o + 16]!);
      }
    }
    const channelAt = out.length;
    let channelCount = 0;
    if (channels) {
      const p = CHANNEL_PROTECTION;
      const d = channels.data;
      for (const s of lists.channels) {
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
    const boreAt = out.length;
    let boreCount = 0;
    {
      const seg = edits.boreTable;
      for (const s of lists.bores) {
        const o = s * BORE_SEGMENT_FIELDS;
        const dist = chordDistance(
          seg[o]!,
          seg[o + 1]!,
          seg[o + 2]!,
          seg[o + 3]!,
          seg[o + 4]!,
          seg[o + 5]!,
          a,
          R,
        );
        if (dist > seg[o + 13]! + reach) continue;
        rel(seg[o]!, seg[o + 1]!, seg[o + 2]!, a);
        rel(seg[o + 3]!, seg[o + 4]!, seg[o + 5]!, a);
        for (let k = 6; k <= 13; k++) out.push(seg[o + k]!);
        boreCount++;
      }
    }
    const mouthAt = out.length;
    let mouthCount = 0;
    for (const m of lists.mouths) {
      const q = m.edit;
      if (Math.hypot(m.ax - a.x, m.ay - a.y, m.az - a.z) * R > q.halfWidth + q.skirt + q.fade + reach)
        continue;
      rel(m.ax, m.ay, m.az, a);
      out.push(m.fx, m.fy, m.fz);
      out.push(q.floor, q.halfWidth, q.skirt, q.fade, q.gradeOut, q.gradeIn ?? 0);
      mouthCount++;
    }
    const padAt = out.length;
    for (const p of lists.pads) {
      const q = p.pad;
      rel(p.cx, p.cy, p.cz, a);
      out.push(p.fwd.x, p.fwd.y, p.fwd.z, p.right.x, p.right.y, p.right.z);
      out.push(q.along0, q.along1, q.across0, q.across1, q.elevation, q.margin);
    }
    return {
      corridorAt,
      groups,
      channelAt,
      channels: channelCount,
      boreAt,
      bores: boreCount,
      mouthAt,
      mouths: mouthCount,
      padAt,
      pads: lists.pads.length,
    };
  });
  return { data: Float32Array.from(out), anchors: result };
}
