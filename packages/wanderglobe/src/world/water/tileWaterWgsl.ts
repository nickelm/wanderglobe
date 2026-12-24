/**
 * The tile kernel's water (WGSL): what the rivers and streams in range make of a sample.
 *
 * Every reach asks for a valley: a floor a bank's height over its water, as wide as the plan says
 * on each side, and walls that rise from the floor's edge at the slope their rock holds, sharp at
 * the foot for a river's cut and rounded for a glacier's. The ground is held between two lines: at
 * most the valley's (`upper`), at least the floor (`lower`), which only fills hollows beside the
 * river. The walls keep the ground's own relief, more of it the farther from the floor, and both
 * the floor's edge and the wall's distance wander with a noise of position, so spurs and hollows
 * stay and no wall is a ruled surface. The lowest of all reaches' upper lines wins, after the
 * highest of the lower ones: a valley always opens into the one it joins.
 */
import { FORM_FAN, FORM_STRIP } from './forms';
import { TILE_WATER, WATER_RECORD, WR } from './tileWater';

export interface TileWaterTuning {
  /** Texels a river's painted cover spreads to at least, as in the kernel. */
  terraceStep: number;
  /** The canyon's beds: height of a bench and its share of cliff. */
  canyonStep: number;
}

export const TILE_WATER_TUNING: TileWaterTuning = {
  terraceStep: 3.2,
  canyonStep: 34,
};

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * `noise` is the kernel's noise function; `stride` and `border` its sample grid. The functions
 * read `segs` (array<f32>), `tile.water` (the block's first word) and `R`.
 */
export function tileWaterWgsl(o: {
  stride: number;
  border: number;
  tuning?: Partial<TileWaterTuning>;
}): string {
  const t = { ...TILE_WATER_TUNING, ...o.tuning };
  return /* wgsl */ `
struct WaterNear {
  // Factors that calm the ground's own relief toward the water, 1 far from it.
  fade: f32, hill: f32, stamp: f32,
  // The nearest river's distance, half-width and surface; streams do not count.
  dist: f32, half: f32, surf: f32,
  // Cover of the drawn rivers, and the hold of the land the water built (forms.ts).
  cover: f32, form: f32,
  // The bins' first entry and the one after the last.
  first: u32, last: u32, recs: u32,
};

fn waterBin(tile: Tile, sx: i32, sy: i32) -> vec3u {
  let base = tile.water;
  let bx = clamp((sx + ${o.border}) * ${TILE_WATER.bins} / ${o.stride}, 0, ${TILE_WATER.bins - 1});
  let by = clamp((sy + ${o.border}) * ${TILE_WATER.bins} / ${o.stride}, 0, ${TILE_WATER.bins - 1});
  let b = u32(by * ${TILE_WATER.bins} + bx);
  return vec3u(u32(segs[base + 1u + b]), u32(segs[base + 2u + b]), u32(segs[base]));
}

// past: meters along the flow past the reach's lower end, or before its upper one (negative).
struct ReachAt { dist: f32, t: f32, left: f32, past: f32 };

fn reachAt(o: u32, d: vec3f) -> ReachAt {
  let a = vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
  let b = vec3f(segs[o + 3u], segs[o + 4u], segs[o + 5u]);
  let ab = b - a;
  let along = dot(d - a, ab) / max(dot(ab, ab), 1e-20);
  let t = clamp(along, 0.0, 1.0);
  let v = d - (a + t * ab);
  // Left of the flow: the side cross(up, along) points to.
  return ReachAt(length(v) * R, t, dot(v, cross(d, ab)), (along - t) * length(ab) * R);
}

// How far the reach's water has risen before its upper end, or fallen past its lower one, if it
// runs on as it does: without it a steep reach undercuts the ground of the one above it, whose
// water then stands on a wall, and heaps up the ground beside the one below.
fn reachRunOn(o: u32, past: f32) -> f32 {
  let run = length(vec3f(segs[o + 3u] - segs[o], segs[o + 4u] - segs[o + 1u], segs[o + 5u] - segs[o + 2u])) * R;
  return min(8.0, max(0.0, segs[o + ${WR.surfA}u] - segs[o + ${WR.surfB}u]) / max(run, 1.0)) * past;
}

// The floor's half-width at a reach on the sample's side, blended across the line so the two
// sides meet, with its wandering edge.
fn reachFloor(o: u32, at: ReachAt, half: f32, edge: f32) -> f32 {
  let l = mix(segs[o + ${WR.leftA}u], segs[o + ${WR.leftB}u], at.t);
  let r = mix(segs[o + ${WR.rightA}u], segs[o + ${WR.rightB}u], at.t);
  let side = clamp(at.left * R / max(length(vec3f(segs[o + 3u] - segs[o], segs[o + 4u] - segs[o + 1u],
    segs[o + 5u] - segs[o + 2u])), 1e-12) / max(half, 1.0), -1.0, 1.0);
  return mix(r, l, 0.5 + 0.5 * side) * edge;
}

fn waterNear(d: vec3f, tile: Tile, sx: i32, sy: i32, spacing: f32) -> WaterNear {
  var w = WaterNear(1.0, 1.0, 1.0, 1.0e9, 0.0, NO_LAKE, 0.0, 0.0, 0u, 0u, 0u);
  let bin = waterBin(tile, sx, sy);
  w.first = bin.x;
  w.last = bin.y;
  w.recs = bin.z;
  for (var i = bin.x; i < bin.y; i++) {
    let o = bin.z + u32(segs[i]) * ${WATER_RECORD}u;
    let at = reachAt(o, d);
    let reach = segs[o + ${WR.reach}u];
    let kind = segs[o + ${WR.kind}u];
    if (at.dist >= reach) { continue; }
    if (kind >= ${f(FORM_STRIP)}) {
      w.form = max(w.form, 1.0 - smoothstep(0.8 * reach, reach, at.dist));
      continue;
    }
    let half = mix(segs[o + ${WR.halfA}u], segs[o + ${WR.halfB}u], at.t);
    let floor = reachFloor(o, at, half, 1.0);
    let inner = half + 0.5 * floor;
    // Everything a reach does ends at its reach.
    let outer = min(reach, half + floor + select(260.0, 170.0, kind == 1.0));
    w.fade = min(w.fade, smoothstep(min(inner, 0.9 * outer), outer, at.dist));
    w.hill = min(w.hill, smoothstep(min(inner, 0.9 * outer), min(reach, outer + select(420.0, 60.0, kind == 1.0)), at.dist));
    w.stamp = min(w.stamp, smoothstep(min(inner, 0.9 * outer), min(reach, half + floor + select(200.0, 90.0, kind == 1.0)), at.dist));
    if (kind != 1.0) {
      let vis = max(half, 1.25 * spacing);
      w.cover = max(w.cover, 1.0 - smoothstep(vis - 0.75 * spacing, vis + 0.75 * spacing, at.dist));
      if (at.dist < w.dist) {
        w.dist = at.dist;
        w.half = half;
        w.surf = mix(segs[o + ${WR.surfA}u], segs[o + ${WR.surfB}u], at.t);
      }
    }
  }
  return w;
}

// A wall risen r meters above its foot turned into steps of height s, with this share of tread.
fn benched(r: f32, s: f32, tread: f32) -> f32 {
  let x = r / s;
  return s * (floor(x) + smoothstep(tread, 1.0, fract(x)));
}

// The ground h with the land the water built (forms.ts) in x, and in y how wet and fertile it is.
fn raiseForms(d: vec3f, h: f32, w: WaterNear) -> vec2f {
  var out = vec2f(h, 0.0);
  var built = false;
  for (var i = w.first; i < w.last; i++) {
    if (segs[w.recs + u32(segs[i]) * ${WATER_RECORD}u + ${WR.kind}u] >= ${f(FORM_STRIP)}) { built = true; break; }
  }
  if (!built) { return out; }
  let n1 = noise3(d * (R / 1100.0) + vec3f(1.3, 6.1, 2.7), 512u);
  let n2 = noise3(d * (R / 340.0) + vec3f(5.2, 0.8, 9.4), 512u);
  for (var i = w.first; i < w.last; i++) {
    let o = w.recs + u32(segs[i]) * ${WATER_RECORD}u;
    let kind = segs[o + ${WR.kind}u];
    if (kind < ${f(FORM_STRIP)}) { continue; }
    let at = reachAt(o, d);
    let reach = segs[o + ${WR.reach}u];
    if (at.dist >= reach) { continue; }
    let za = segs[o + ${WR.surfA}u];
    let zb = segs[o + ${WR.surfB}u];
    if (kind == ${f(FORM_FAN)}) {
      let a = vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
      let axis = vec3f(segs[o + 3u], segs[o + 4u], segs[o + 5u]) - a;
      let v = d - a;
      let r = length(v) * R;
      let l = segs[o + ${WR.halfA}u];
      let x = r / l;
      let ahead = dot(v, axis) * R / max(length(axis) * r, 1e-6);
      let z = za - (za - zb) * x * (1.25 - 0.25 * min(x, 2.0)) - 0.12 * max(0.0, r - 1.15 * l)
        + min(1.6, 0.03 * r) * (n2 + 0.6 * n1);
      let sector = smoothstep(-0.35, 0.2, ahead + 0.12 * n1) * (1.0 - smoothstep(1.3 * l, 1.9 * l, r));
      out.x = max(out.x, h + sector * max(0.0, z - h));
    } else {
      let half = mix(segs[o + ${WR.halfA}u], segs[o + ${WR.halfB}u], at.t) * (1.0 + clamp(0.4 * n1 + 0.28 * n2, -0.33, 0.33));
      let e = max(0.0, at.dist - half);
      let level = mix(za, zb, at.t);
      let z = level + min(0.3, 0.3 * abs(level)) * n2 - segs[o + ${WR.wallA}u] * e * e / (e + 25.0);
      let hold = 1.0 - smoothstep(0.8 * reach, reach, at.dist);
      out.x = max(out.x, h + hold * max(0.0, z - h));
      out.y = max(out.y, segs[o + ${WR.levee}u] * hold * (1.0 - smoothstep(0.0, 120.0, e)));
    }
  }
  return out;
}

// The ground h with the valleys carved.
fn carveWater(d: vec3f, h: f32, w: WaterNear) -> f32 {
  if (w.first == w.last) { return h; }
  let n1 = noise3(d * (R / 760.0) + vec3f(3.7, 1.9, 8.3), 512u);
  let n2 = noise3(d * (R / 270.0) + vec3f(9.1, 4.4, 0.6), 512u);
  let edge = 1.0 + clamp(0.42 * n1 + 0.2 * n2, -0.33, 0.33);
  let bend = max(0.35, 1.0 + 0.5 * n1 + 0.4 * n2);
  let swale = 0.55 * noise3(d * (R / 210.0) + vec3f(2.2, 7.7, 5.1), 512u);
  var raise = 0.0;
  for (var i = w.first; i < w.last; i++) {
    let o = w.recs + u32(segs[i]) * ${WATER_RECORD}u;
    let at = reachAt(o, d);
    let reach = segs[o + ${WR.reach}u];
    if (at.dist >= reach || segs[o + ${WR.kind}u] >= ${f(FORM_STRIP)}) { continue; }
    let half = mix(segs[o + ${WR.halfA}u], segs[o + ${WR.halfB}u], at.t);
    let level = mix(segs[o + ${WR.surfA}u], segs[o + ${WR.surfB}u], at.t)
      + mix(segs[o + ${WR.bankA}u], segs[o + ${WR.bankB}u], at.t) - reachRunOn(o, max(at.past, 0.0));
    let floor = reachFloor(o, at, half, edge);
    // The fill: level over the inner floor, then down to the ground beside it.
    let e = max(0.0, at.dist - half - min(0.6 * floor, 60.0 + half));
    let lower = level - 0.35 + min(swale, 0.3) - 0.06 * e - 0.0006 * e * e;
    let hold = 1.0 - smoothstep(0.55 * reach, reach, at.dist);
    raise = max(raise, hold * max(0.0, lower - h));
  }
  let g = h + raise;
  var cut = 0.0;
  for (var i = w.first; i < w.last; i++) {
    let o = w.recs + u32(segs[i]) * ${WATER_RECORD}u;
    let at = reachAt(o, d);
    let reach = segs[o + ${WR.reach}u];
    if (at.dist >= reach || segs[o + ${WR.kind}u] >= ${f(FORM_STRIP)}) { continue; }
    let half = mix(segs[o + ${WR.halfA}u], segs[o + ${WR.halfB}u], at.t);
    let bank = mix(segs[o + ${WR.bankA}u], segs[o + ${WR.bankB}u], at.t);
    let level = mix(segs[o + ${WR.surfA}u], segs[o + ${WR.surfB}u], at.t) + bank
      + reachRunOn(o, max(-at.past, 0.0));
    let floor = reachFloor(o, at, half, edge);
    let wall = mix(segs[o + ${WR.wallA}u], segs[o + ${WR.wallB}u], at.t);
    let trough = segs[o + ${WR.trough}u];
    let stream = segs[o + ${WR.kind}u] == 1.0;
    var off = at.dist;
    if (stream && segs[o + ${WR.levee}u] > 0.5 && at.t <= 0.0) {
      // Above its spring a hollow runs out in a point.
      let a = vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
      let ab = vec3f(segs[o + 3u], segs[o + 4u], segs[o + 5u]) - a;
      let past = dot(a - d, ab) * R / max(length(ab), 1e-12);
      off = sqrt(max(0.0, off * off - past * past) + 0.2 * past * past);
    }
    let e = max(0.0, off - half - floor) * bend;
    // The foot's curve: tens of meters, so a sample holds it, a few in a canyon, hundreds in a
    // glacier's trough. A stream leaves a swale here; its own cut is the edit stack's.
    let foot = mix(mix(select(34.0, 60.0, stream), 9.0, segs[o + ${WR.canyon}u]), 320.0, trough);
    var rise = wall * e * e / (e + foot);
    let terrace = segs[o + ${WR.terrace}u];
    if (terrace > 0.0) {
      let s = ${f(t.terraceStep)} * (0.8 + 0.4 * fract(7.3 * segs[o + ${WR.phase}u])) + 0.5 * bank;
      rise = mix(rise, benched(rise, s, 0.72), terrace * (1.0 - smoothstep(2.0 * s, 3.2 * s, rise)));
    }
    let canyon = segs[o + ${WR.canyon}u];
    if (canyon > 0.0) {
      // The beds lie level across the canyon: benches at fixed heights, not along the river.
      let s = ${f(t.canyonStep)} * (1.0 + 0.35 * noise3(d * (R / 5200.0), 512u));
      let z = level + rise;
      rise = max(0.0, mix(rise, benched(z, s, 0.45) - level, canyon * smoothstep(4.0, 16.0, rise)));
    }
    // The ground as it is comes back over the slopes, later in a trough or a canyon.
    let keep = smoothstep(0.0, mix(430.0, 1700.0, max(trough, 0.6 * segs[o + ${WR.canyon}u])), e);
    let side = level + max(swale, -0.2) * min(1.0, 0.3 * bank + 0.2) + rise;
    let upper = side + keep * max(0.0, g - side);
    let hold = 1.0 - smoothstep(0.6 * reach, reach, at.dist);
    // The crest rounds off over half a sample's rise, which a sample can hold, and less than the
    // side has risen, so flat ground beside a stream keeps its level.
    let round = min(select(4.0 + wall * 26.0, 7.0 + wall * 60.0, stream), 0.45 * rise);
    let over = g - upper;
    let taken = select(max(0.0, over), (over + round) * (over + round) / max(4.0 * round, 1e-3), abs(over) < round);
    cut = max(cut, hold * taken);
  }
  return g - cut;
}
`;
}
