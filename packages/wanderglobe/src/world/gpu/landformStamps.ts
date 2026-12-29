/**
 * The landform stamps in the tile kernel (WP-2.63, P-039 section 3, D-311): the WGSL of what
 * `src/world/graph/landforms.ts` computes on the CPU, its twin, which the GPU self-test
 * (`landform stamps`) holds to this code: the candidates' integer decisions bit for bit, the
 * shapes and the ground within a tolerance.
 *
 * The includer provides `fn stampGate(cell: i32) -> vec2u` (the gates' two words of a global
 * cell), `fn stampAnchor(c: vec3f) -> f32` (the global grid's height at a kettle's center), the
 * grid's WGSL (`FACE_WGSL`, `gridWgsl`) and `const R: f32`. It gets:
 *
 * - `stampRises(d, spacing, near) -> vec4f`: the drumlins', knolls' and kames' height (the
 *   highest of them at d) and its gradient (a tangent vector, m/m), faded where a tile of this
 *   spacing cannot draw them; `near` is the gates' kinds byte at d's global cell;
 * - `stampKettles(d, h, spacing, near, calm) -> vec2f`: the ground with the kettles' bowls and
 *   banks over ground h, and the pond's water level where d lies on one (else NO_STAMP_WATER).
 */
import type { StampLayout } from '../graph/landforms';
import {
  GATE_ICE,
  GATE_NO_KETTLE,
  GATE_RAMPS,
  GATE_RUGGED,
  GATE_SETTLED,
  GATE_SHORE,
  GATE_STEEP,
  GATE_WATER,
  GATE_WET,
  LANDFORM_STAMPS,
} from '../graph/landforms';

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const u = (x: number) => `${x >>> 0}u`;

/** The water level of no pond. */
export const NO_STAMP_WATER = -1e30;

/** The widest stamp of each kind (m): at most, and of the forty-nine in fifty that are not large. */
const WIDEST = { all: [520, 380, 260, 300], small: [320, 250, 200, 250] } as const;

/** Whether tiles of this sample spacing (m) draw any drumlin, knoll or kame: `lsResolved`. */
export function stampsRise(spacing: number): boolean {
  return [0, 1, 3].some((kind) => 1.001 * WIDEST.all[kind]! >= spacing);
}

/**
 * The search of each kind of stamp, in a loop for the exact kernels: a compiler lays the whole
 * search out for every call (WP-2.175). The drawing kernel keeps its three calls, for its last bits
 * hang on the text.
 */
const stampKindsWgsl = (kinds: readonly number[], loop: boolean): string =>
  loop
    ? `  for (var kind = 0u; kind < 4u; kind++) {
    if ((near & ${kinds.reduce((m, k) => m | (1 << k), 0)}u & (1u << kind)) == 0u) { continue; }
    lsRisesKind(kind, d, spacing, &best);
  }
`
    : kinds
        .map((k) => `  if ((near & ${1 << k}u) != 0u) { lsRisesKind(${k}u, d, spacing, &best); }\n`)
        .join('');

/**
 * `spacing`: the sample spacing (m) of the only tiles the kernel draws, whose text leaves out the
 * stamps they cannot draw, and the kettles; `slope` false leaves out the gradient. Neither moves the
 * height of a drumlin, knoll or kame. With `salts` 'given' the text names no world's salts: the
 * includer declares `LS_SALT`, `LS_SWARM`, `LS_CLUSTER` and `LS_DISTRICT` and fills them.
 */
export function landformStampsWgsl(
  L: StampLayout,
  {
    spacing = null,
    slope = true,
    salts: from = 'layout',
  }: { spacing?: number | null; slope?: boolean; salts?: 'layout' | 'given' } = {},
): string {
  const drawn = (widths: readonly number[], kind: number) =>
    spacing === null || 1.001 * widths[kind]! >= spacing;
  // Of a kind whose large stamps alone are drawn, the others end before their shape is made.
  const largeOnly = [0, 1, 3].filter((k) => drawn(WIDEST.all, k) && !drawn(WIDEST.small, k));
  const kinds = [0, 1, 3].filter((k) => drawn(WIDEST.all, k));
  const t = LANDFORM_STAMPS;
  const G = GATE_RAMPS;
  const share = (range: [number, number]) =>
    [Math.round(range[0] * 65535), Math.round((range[1] - range[0]) * 65535)] as const;
  const [cs0, cs1] = share(t.clusterShare);
  const [ss0, ss1] = share(t.swarmShare);
  const [ds0, ds1] = share(t.drumlinShare);
  const cellM = ((Math.PI / 2) * L.radius) / L.n;
  const arr = (xs: readonly number[]) => xs.map(u).join(', ');
  const salts = L.salt.map(([a, b, c]) => `vec3u(${u(a)}, ${u(b)}, ${u(c)})`).join(', ');
  const v3 = (s: [number, number, number]) => `vec3u(${u(s[0])}, ${u(s[1])}, ${u(s[2])})`;
  return /* wgsl */ `
const NO_STAMP_WATER: f32 = ${NO_STAMP_WATER};
var<private> LS_SUB: array<u32, 4> = array<u32, 4>(${arr(L.sub)});
var<private> LS_REACH: array<i32, 4> = array<i32, 4>(${L.reach.join(', ')});
var<private> LS_DENSITY: array<u32, 4> = array<u32, 4>(${arr(L.density)});
var<private> LS_FLANK: array<f32, 4> = array<f32, 4>(${t.flank.map(f).join(', ')});
${
  from === 'given'
    ? ''
    : `var<private> LS_SALT: array<vec3u, 4> = array<vec3u, 4>(${salts});
const LS_SWARM: vec3u = ${v3(L.swarmSalt)};
const LS_CLUSTER: vec3u = ${v3(L.clusterSalt)};
const LS_DISTRICT: vec3u = ${v3(L.districtSalt)};
`
}
fn lsHash(v0: vec3u) -> vec3u {
  var v = v0 * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

fn lsRamp(x: u32, lo: u32, hi: u32) -> u32 {
  if (x <= lo) { return 0u; }
  if (x >= hi) { return 32767u; }
  return (x - lo) * 32767u / (hi - lo);
}
fn lsMul(a: u32, b: u32) -> u32 { return a * b / 32768u; }

// The gate (0..32767) of a kind at a cell's words (landforms.ts, kindGate).
fn lsKindGate(kind: u32, w0: u32, w1: u32) -> u32 {
  let ice = w0 & 0xffu;
  let hard = (w0 >> 8u) & 0xffu;
  let arid = (w0 >> 16u) & 0xffu;
  let age = (w0 >> 24u) & 0xffu;
  let flags = (w1 >> 16u) & 0xffu;
  if ((flags & ${u(GATE_WATER | GATE_ICE)}) != 0u) { return 0u; }
  let unlayered = 32767u - lsRamp(w1 & 0xffu, ${u(G.layered[0])}, ${u(G.layered[1])});
  if (kind == 1u) {
    return lsMul(lsRamp(hard, ${u(G.knoll.hard[0])}, ${u(G.knoll.hard[1])}),
      max(lsMul(lsRamp(age, ${u(G.knoll.age[0])}, ${u(G.knoll.age[1])}), unlayered),
        lsRamp(ice, ${u(G.knoll.ice[0])}, ${u(G.knoll.ice[1])})));
  }
  if ((flags & ${u(GATE_RUGGED)}) != 0u) { return 0u; }
  if (kind == 0u) {
    return lsMul(lsRamp(ice, ${u(G.drumlin.ice[0])}, ${u(G.drumlin.ice[1])}),
      lsMul(32767u - lsRamp(hard, ${u(G.drumlin.soft[0])}, ${u(G.drumlin.soft[1])}), unlayered));
  }
  if ((flags & ${u(GATE_NO_KETTLE)}) != 0u) { return 0u; }
  var g = lsMul(lsRamp(ice, ${u(G.kettle.ice[0])}, ${u(G.kettle.ice[1])}),
    lsMul(32767u - lsRamp(hard, ${u(G.kettle.soft[0])}, ${u(G.kettle.soft[1])}), unlayered));
  g = lsMul(g, 32767u - lsRamp(arid, ${u(G.kettle.arid[0])}, ${u(G.kettle.arid[1])}));
  if (kind == 2u && (flags & ${u(GATE_WET | GATE_SETTLED | GATE_STEEP | GATE_SHORE)}) != 0u) { return 0u; }
  return g;
}

struct LsCand {
  h: vec3u,
  h2: vec3u,
  g: vec3u,
  g2: vec3u,
  dist: vec3u,
  center: vec2i,
  gate: u32,
  inten: u32,
  accept: bool,
}

// The decision for lattice cell (i, j) of a kind on a face (landforms.ts, stampCandidate).
fn lsCandidate(kind: u32, face: i32, i: i32, j: i32) -> LsCand {
  var c: LsCand;
  let sub = LS_SUB[kind];
  let s = LS_SALT[kind];
  c.h = lsHash(vec3u(u32(i) + s.x, u32(j) + s.y, u32(face) * 0x9e3779b9u + s.z));
  c.h2 = lsHash(vec3u(c.h.x, c.h.y, c.h.z ^ 0x68e31da4u));
  let gi = u32(i) / sub;
  let gj = u32(j) / sub;
  let cell = (u32(face) * ${L.n}u + gj) * ${L.n}u + gi;
  let w = stampGate(i32(cell));
  c.gate = lsKindGate(kind, w.x, w.y);
  let px = i32(gi * 64u + ((u32(i) % sub) * 65536u + (c.h.x & 0xffffu)) / (sub * 1024u));
  let py = i32(gj * 64u + ((u32(j) % sub) * 65536u + (c.h.y & 0xffffu)) / (sub * 1024u));
  let knoll = kind == 1u;
  let G = select(${L.swarm}u, ${L.cluster}u, knoll);
  let gs = select(LS_SWARM, LS_CLUSTER, knoll);
  let si = gi / G;
  let sj = gj / G;
  c.g = lsHash(vec3u(si + gs.x, sj + gs.y, u32(face) + gs.z));
  c.g2 = lsHash(vec3u(c.g.x, c.g.y, c.g.z ^ 0x5bd1e995u));
  let ds = LS_DISTRICT;
  c.dist = lsHash(vec3u(gi / ${L.district}u + ds.x, gj / ${L.district}u + ds.y, u32(face) + ds.z));
  let G64 = G * 64u;
  let cx = si * G64 + G64 * (16384u + ((c.g.x & 0xffffu) >> 1u)) / 65536u;
  let cy = sj * G64 + G64 * (16384u + ((c.g.y & 0xffffu) >> 1u)) / 65536u;
  c.center = vec2i(i32(cx), i32(cy));
  let rs = i32(G64 * (19661u + (c.g2.x & 0xffffu) * 11796u / 65536u) / 65536u);
  let dx = px - i32(cx);
  let dy = py - i32(cy);
  let d2 = dx * dx + dy * dy;
  let r2 = rs * rs;
  var inten = 0u;
  if (d2 < r2) { inten = min(32767u, u32((r2 - d2) * 65534 / r2)); }
  if (knoll) {
    if ((c.g.z & 0xffffu) >= ${u(cs0)} + (c.dist.z & 0xffffu) * ${u(cs1)} / 65536u) { inten = 0u; }
  } else {
    if ((c.g.z & 0xffffu) >= ${u(ss0)} + (c.dist.y & 0xffffu) * ${u(ss1)} / 65536u) { inten = 0u; }
    let drumlins = (c.g.z >> 16u) < ${u(ds0)} + (c.dist.x & 0xffffu) * ${u(ds1)} / 65536u;
    if (drumlins != (kind == 0u)) { inten = 0u; }
  }
  c.inten = inten;
  let dens = LS_DENSITY[kind] * (19661u + (c.g2.z & 0xffffu) * 13107u / 65536u) / 32768u;
  let p = lsMul(lsMul(c.gate, inten), dens);
  c.accept = (c.h.z & 0x7fffu) < p;
  return c;
}

struct LsShape {
  center: vec3f,
  axis: vec3f,
  lUp: f32,
  lDown: f32,
  halfWidth: f32,
  height: f32,
  power: f32,
  waterRadius: f32,
  waterDepth: f32,
}

fn lsUnit(x: u32) -> f32 { return f32(x) / 65536.0; }
fn lsNormal3(a: u32, b: u32, c: u32) -> f32 { return 2.0 * (lsUnit(a) + lsUnit(b) + lsUnit(c) - 1.5); }

// The shape of an accepted candidate (landforms.ts, stampShape).
fn lsShape(kind: u32, face: i32, i: i32, j: i32, c: LsCand) -> LsShape {
  var s: LsShape;
  let sub = LS_SUB[kind];
  let nm = f32(${L.n}u * sub);
  s.center = faceUvDir(face, (f32(i) + f32(c.h.x & 0xffffu) / 65536.0) / nm,
    (f32(j) + f32(c.h.y & 0xffffu) / 65536.0) / nm);
  let east = normalize(cross(vec3f(0.0, 1.0, 0.0), s.center) + vec3f(1e-7, 0.0, 0.0));
  let north = cross(s.center, east);
  let zs = lsNormal3(c.h.x >> 16u, c.h.y >> 16u, c.h.z >> 16u);
  let zh = lsNormal3(c.h2.x & 0xffffu, c.h2.x >> 16u, c.h2.y & 0xffffu);
  let large = (c.h2.y >> 16u) < ${t.large}u;
  let d0 = c.h2.x & 0xffffu;
  let d4 = c.h2.z & 0xffffu;
  let d5 = c.h2.z >> 16u;
  let grain = 0.75 + 0.55 * lsUnit(c.g2.x >> 16u);
  let stretch = -0.4 + 0.8 * lsUnit(c.g2.y >> 16u);
  let round = lsUnit(c.g2.z >> 16u);
  let room = 0.97 * f32(LS_REACH[kind]) * ${f(cellM)} / f32(sub);
  var heading = (6.283185307 * lsUnit(d4)) % 3.14159265359;
  s.waterRadius = 0.0;
  s.waterDepth = 0.0;
  if (kind == 0u) {
    let width = select(clamp(170.0 * exp(0.38 * zs) * grain, 90.0, 320.0), 520.0, large);
    let elong = clamp(2.0 + 3.0 * lsUnit(d4) + stretch, 2.0, 5.0);
    let length = clamp(width * elong, 200.0, select(1000.0, 1300.0, large));
    let stoss = 0.34 + 0.1 * lsUnit(d5);
    s.lUp = stoss * length;
    s.lDown = min((1.0 - stoss) * length, room);
    s.halfWidth = width / 2.0;
    let hh = select(clamp(24.0 * exp(0.45 * (0.6 * zs + 0.8 * zh)) * grain, 8.0, 50.0), 50.0, large);
    s.height = min(hh, LS_FLANK[0] * min(s.halfWidth, s.lUp) / 1.54);
    s.power = 1.7 + 0.6 * round;
    let gx = clamp(c.center.x / 64, 0, ${L.n - 1});
    let gy = clamp(c.center.y / 64, 0, ${L.n - 1});
    let w1 = stampGate((face * ${L.n} + gy) * ${L.n} + gx).y;
    let flow = f32((w1 >> 8u) & 0xffu) / 256.0 * 6.283185307;
    let turn = (lsUnit(c.g2.y & 0xffffu) - 0.5) * ${f((30 * Math.PI) / 180)};
    let fan = lsUnit(c.g.x >> 16u) * ${f((30 * Math.PI) / 180)};
    let rs = f32(${L.swarm * 64}u) * (19661.0 + f32(c.g2.x & 0xffffu) * 11796.0 / 65536.0) / 65536.0;
    let across = -sin(flow + turn);
    let along = cos(flow + turn);
    let px = f32(i) / f32(sub) * 64.0 - f32(c.center.x);
    let py = f32(j) / f32(sub) * 64.0 - f32(c.center.y);
    let lateral = clamp((px * across + py * along) / max(rs, 1.0), -1.0, 1.0);
    heading = flow + turn + fan * lateral + (lsUnit(d5) - 0.5) * ${f((8 * Math.PI) / 180)};
  } else if (kind == 2u) {
    s.waterRadius = min(select(clamp(50.0 * exp(0.35 * zs) * grain, 30.0, 100.0), 130.0, large),
      room - ${f(t.kettleReach)});
    s.height = clamp(4.0 * exp(0.4 * zh), 2.0, 9.0);
    s.waterDepth = 1.0 + 2.0 * lsUnit(d0);
    s.lUp = s.waterRadius + ${f(t.kettleReach)};
    s.lDown = s.lUp;
    s.halfWidth = s.lUp;
    s.power = 1.0;
  } else {
    let knoll = kind == 1u;
    let dia = select(
      clamp(select(120.0, 110.0, knoll) * exp(select(0.35, 0.42, knoll) * zs) * grain, select(80.0, 70.0, knoll), 250.0),
      select(300.0, 380.0, knoll), large);
    let aspect = 1.0 + 0.6 * lsUnit(d5);
    s.lUp = min(dia / 2.0 * sqrt(aspect), room);
    s.lDown = s.lUp;
    s.halfWidth = dia / 2.0 / sqrt(aspect);
    var hh: f32;
    if (large) { hh = select(18.0, 60.0, knoll); }
    else if (knoll) { hh = clamp(15.0 * exp(0.45 * zh) * grain, 8.0, 40.0); }
    else { hh = clamp(7.0 * exp(0.4 * zh) * grain, 4.0, 15.0); }
    s.height = min(hh, LS_FLANK[kind] * s.halfWidth / 1.6);
    s.power = select(1.5 + lsUnit(d0), 1.3 + 1.1 * round, knoll);
  }
  s.axis = cos(heading) * east + sin(heading) * north;
  return s;
}

fn lsResolved(kind: u32, s: LsShape, spacing: f32) -> f32 {
  let w = select(2.0 * s.halfWidth, 2.0 * s.waterRadius, kind == 2u);
  return smoothstep(0.0, 1.0, (w / spacing - 1.0) / 0.8);
}

// A dome's or drumlin's height and gradient at d (landforms.ts, domeAt).
fn lsDome(s: LsShape, d: vec3f) -> vec4f {
  let e3 = (d - s.center) * R;
  let side = cross(s.center, s.axis);
  let a = dot(e3, s.axis);
  let b = dot(e3, side);
  let L = select(s.lDown, s.lUp, a < 0.0);
  let W = s.halfWidth;
  let e = a * a / (L * L) + b * b / (W * W);
  if (e >= 1.0) { return vec4f(0.0); }
  let t = 1.0 - e;
  let h = s.height * pow(t, s.power);${
    slope
      ? ''
      : `
  return vec4f(h, 0.0, 0.0, 0.0);
}`
  }${
    slope
      ? `
  let dh = -s.height * s.power * pow(t, s.power - 1.0);
  return vec4f(h, dh * 2.0 * a / (L * L) * s.axis + dh * 2.0 * b / (W * W) * side);
}`
      : ''
  }

// The lattice cells of a kind round d, on every face whose lattice may reach it.
fn lsRisesKind(kind: u32, d: vec3f, spacing: f32, best: ptr<function, vec4f>) {
  let reach = LS_REACH[kind];
  let nm = i32(${L.n}u * LS_SUB[kind]);
  let margin = f32(reach + 1) / f32(nm);
  for (var face = 0; face < 6; face++) {
    if (dot(d, FACE_NORMAL[face]) <= 0.5) { continue; }
    let uv = projectToFace(d, face);
    if (any(uv < vec2f(-margin)) || any(uv > vec2f(1.0 + margin))) { continue; }
    let ci = i32(floor(uv.x * f32(nm)));
    let cj = i32(floor(uv.y * f32(nm)));
    for (var dj = -reach; dj <= reach; dj++) {
      for (var di = -reach; di <= reach; di++) {
        let i = ci + di;
        let j = cj + dj;
        if (i < 0 || j < 0 || i >= nm || j >= nm) { continue; }
        let c = lsCandidate(kind, face, i, j);
        if (!c.accept) { continue; }${largeOnly
          .map(
            (k) => `\n        if (kind == ${k}u && (c.h2.y >> 16u) >= ${t.large}u) { continue; }`,
          )
          .join('')}
        let s = lsShape(kind, face, i, j, c);
        let res = lsResolved(kind, s, spacing);
        if (res <= 0.0) { continue; }
        let v = lsDome(s, d) * res;
        if (v.x > (*best).x) { *best = v; }
      }
    }
  }
}

fn stampRises(d: vec3f, spacing: f32, near: u32) -> vec4f {
  var best = vec4f(0.0);
${stampKindsWgsl(kinds, spacing !== null)}  return best;
}
${spacing === null ? kettlesWgsl(L.n) : ''}`;
}

/** The kettles, which only the drawing kernel digs. */
function kettlesWgsl(n: number): string {
  const t = LANDFORM_STAMPS;
  return /* wgsl */ `
// A kettle's ground over h (landforms.ts, kettleGround): (ground, weight, on the pond).
fn lsKettle(s: LsShape, d: vec3f, h: f32, anchor: f32) -> vec3f {
  let r = length((d - s.center) * R);
  let reach = s.waterRadius + ${f(t.kettleReach)};
  if (r >= reach) { return vec3f(h, 0.0, 0.0); }
  let water = anchor - s.height;
  let rim = water + ${f(t.kettleFreeboard)};
  let rw = s.waterRadius;
  var ground: f32;
  if (r < rw) {
    let q = r / rw;
    ground = rim - (s.waterDepth + ${f(t.kettleFreeboard)}) * (1.0 - q * q);
  } else {
    let lo = rim - max(0.0, r - rw - ${f(t.kettleRim)}) / ${f(t.kettleFill)};
    let hi = rim + ${f(t.kettleCut)} * (r - rw);
    ground = min(hi, max(lo, h));
  }
  let w = 1.0 - smoothstep(reach - 40.0, reach, r);
  return vec3f(ground, w, select(0.0, 1.0, r < rw));
}

// The kettles round d over ground h: (ground, water level or NO_STAMP_WATER). The edit is taken
// at the kernel's calm (calm), and the pond's water only where the calm is whole.
fn stampKettles(d: vec3f, h0: f32, spacing: f32, near: u32, calm: f32) -> vec2f {
  var h = h0;
  var level = NO_STAMP_WATER;
  if ((near & 4u) == 0u || calm <= 0.0) { return vec2f(h, level); }
  let nm = i32(${n}u * LS_SUB[2]);
  let margin = 2.0 / f32(nm);
  for (var face = 0; face < 6; face++) {
    if (dot(d, FACE_NORMAL[face]) <= 0.5) { continue; }
    let uv = projectToFace(d, face);
    if (any(uv < vec2f(-margin)) || any(uv > vec2f(1.0 + margin))) { continue; }
    let ci = i32(floor(uv.x * f32(nm)));
    let cj = i32(floor(uv.y * f32(nm)));
    for (var dj = -1; dj <= 1; dj++) {
      for (var di = -1; di <= 1; di++) {
        let i = ci + di;
        let j = cj + dj;
        if (i < 0 || j < 0 || i >= nm || j >= nm) { continue; }
        let c = lsCandidate(2u, face, i, j);
        if (!c.accept) { continue; }
        let s = lsShape(2u, face, i, j, c);
        let res = lsResolved(2u, s, spacing);
        if (res <= 0.0) { continue; }
        let anchor = stampAnchor(s.center);
        let k = lsKettle(s, d, h, anchor);
        // Where the kettle is whole enough to hold its pond, its banks are whole too, so the
        // water stays in; the pond's floor is kept under the water.
        let pond = calm >= ${f(t.kettleCalm)} && res >= 0.5;
        h = mix(h, k.x, k.y * select(res * calm, 1.0, pond));
        if (pond && k.z > 0.5) {
          level = max(level, anchor - s.height);
          h = min(h, k.x);
        }
      }
    }
  }
  return vec2f(h, level);
}
`;
}
