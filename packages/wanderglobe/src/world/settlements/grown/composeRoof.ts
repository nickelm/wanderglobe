/**
 * Roofs of a composed house (P-065, stage 4), by the kit's recipe (tools/settlementKit/README.md).
 *
 * A roof's reference plane passes through the wall heads' outer edges; the covering lies on it.
 * An eave strip hangs over the wall line, field strips climb to the ridge, a ridge cap closes the
 * top, and verges roll over the gable edges. Columns are stretched to tile the roof exactly from
 * verge to verge. Where two roofs meet, the lower one runs into the higher and is cut by its
 * plane, so a valley closes by itself; a hip's planes cut each other the other way round.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { toward } from './composeColors';
import { gableBoards } from './composeHearth';
import { baysOf, UP, type Draft } from './composeDraft';
import type { RoofPlane, Tints, V3 } from './composeTypes';
import { HIP_PITCH, rectOf, type Mass, type Side } from './grammarMasses';
import { cross, quatOfAxes, type Quat } from './warp';

/** One slope: its wall line at height `y`, climbing inward at `pitch`. */
export interface Slope {
  mass: Mass;
  /** Level direction out of the house. */
  out: V3;
  /** A point on the wall line at along-ridge coordinate 0, and the direction along it. */
  o: V3;
  along: V3;
  pitch: number;
  /** The covering's normal and the rotation of a strip on it. */
  normal: V3;
  turn: Quat;
  /** From the wall line up the slope to the ridge (m). */
  length: number;
  /** The covering's extent along `along`: its verge lines. */
  from: number;
  to: number;
}

export interface Roofs {
  slopes: Slope[];
  /** Cutting planes of hipped gables: `<role>/<end>` to an index of `Draft.clips`. */
  hipClips: Map<string, number>;
  /** How far the covering stands out of its reference plane (m). */
  thick: number;
}

const add = (a: Readonly<V3>, b: Readonly<V3>, t: number): V3 => [
  a[0] + b[0] * t,
  a[1] + b[1] * t,
  a[2] + b[2] * t,
];
const dot = (a: Readonly<V3>, b: Readonly<V3>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The point `a` m along and `q` m up a slope from its wall line, `off` m out of its plane. */
export function onSlope(s: Slope, a: number, q: number, off = 0): V3 {
  const c = exact.cos(s.pitch);
  const v = exact.sin(s.pitch);
  const p = add(s.o, s.along, a);
  return add([p[0] - s.out[0] * q * c, p[1] + q * v, p[2] - s.out[2] * q * c], s.normal, off);
}

export function slopeOf(
  mass: Mass,
  out: V3,
  o: V3,
  along: V3,
  pitch: number,
  length: number,
  from: number,
  to: number,
): Slope {
  const c = exact.cos(pitch);
  const v = exact.sin(pitch);
  const z: V3 = [out[0] * c, -v, out[2] * c];
  const y: V3 = [out[0] * v, c, out[2] * v];
  return {
    mass,
    out,
    o,
    along,
    pitch,
    normal: y,
    turn: quatOfAxes(cross(y, z), y, z),
    length,
    from,
    to,
  };
}

/** What the along-ridge axis is for a mass, and the axis across it. */
const axes = (m: Mass): { a: V3; c: V3 } =>
  m.ridge === 'x' ? { a: [1, 0, 0], c: [0, 0, 1] } : { a: [0, 0, 1], c: [1, 0, 0] };
const endsOf = (m: Mass): [Side, Side] => (m.ridge === 'x' ? ['left', 'right'] : ['back', 'front']);
const flanksOf = (m: Mass): [Side, Side] =>
  m.ridge === 'x' ? ['back', 'front'] : ['left', 'right'];

interface Spans {
  a0: number;
  a1: number;
  mid: number;
  half: number;
}
export function spansOf(m: Mass): Spans {
  const r = rectOf(m);
  return m.ridge === 'x'
    ? { a0: r.x0, a1: r.x1, mid: (r.z0 + r.z1) / 2, half: (r.z1 - r.z0) / 2 }
    : { a0: r.z0, a1: r.z1, mid: (r.x0 + r.x1) / 2, half: (r.x1 - r.x0) / 2 };
}

/** The strips of one covering, as the kit has them. */
interface Cover {
  eave: string;
  field: string;
  ridge: string;
  verge: string;
  /** From the drip up to the wall line on the eave strip as authored, and its whole length (m). */
  drop: number;
  eaveLength: number;
  fieldLength: number;
  thick: number;
}

function coverOf(d: Draft): Cover {
  const { rule } = d.shape.roof;
  const p = rule.parts!;
  const eave = d.part(p.eave).info;
  return {
    ...p,
    drop: eave.anchors.wall ? -eave.anchors.wall[2] : rule.eaves / exact.cos(rule.pitch),
    eaveLength: eave.size[2],
    fieldLength: d.part(p.field).info.size[2],
    thick: d.part(p.field).info.size[1],
  };
}

/** Half planes the covering is cut by, and the tints of a house that was mended or burnt. */
interface Lay {
  clip: number[];
  lods?: number;
}

/** The slopes, their cuts and the hips' cutting planes, before anything is laid. */
export function planRoofs(d: Draft): Roofs {
  const { main, wing, roof } = d.shape;
  const thick = roof.rule.parts
    ? d.part(roof.rule.parts.field).info.size[1]
    : (roof.rule.thickness ?? 0.2);
  const out: Roofs = { slopes: [], hipClips: new Map(), thick };
  for (const m of wing ? [main, wing] : [main]) {
    if (m.pitch < 0.05) continue;
    const { a, c } = axes(m);
    const s = spansOf(m);
    const [e0, e1] = endsOf(m);
    const reach = (side: Side): number =>
      m.sides[side] === 'party'
        ? 0
        : m.sides[side] === 'joined'
          ? inward(m, main)
          : roof.rule.gable;
    const from = s.a0 - reach(e0);
    const to = s.a1 + reach(e1);
    for (const sign of [1, -1]) {
      const dir: V3 = [c[0] * sign, 0, c[2] * sign];
      const at = s.mid + sign * s.half;
      const o: V3 = [c[0] * at, m.eaves, c[2] * at];
      out.slopes.push(slopeOf(m, dir, o, a, m.pitch, s.half / exact.cos(m.pitch), from, to));
    }
    m.hips.forEach((y, i) => {
      if (y === null) return;
      const h = hipSlope(m, i as 0 | 1, y);
      out.hipClips.set(`${m.role}/${i}`, d.clip(h.normal, dot(h.normal, h.o) + 0.04));
    });
  }
  return out;
}

/** How far a wing's roof runs on past the main wall, into the main slope (m). */
function inward(wing: Mass, main: Mass): number {
  return (wing.top - main.eaves) / exact.tan(main.pitch) + 1.1;
}

/** The slope of a hipped gable's tip, whose wall line is the gable's face at height `y`. */
function hipSlope(m: Mass, end: 0 | 1, y: number): Slope {
  const { a, c } = axes(m);
  const s = spansOf(m);
  const sign = end === 0 ? -1 : 1;
  const at = end === 0 ? s.a0 : s.a1;
  const out: V3 = [a[0] * sign, 0, a[2] * sign];
  const o: V3 = [a[0] * at + c[0] * s.mid, y, a[2] * at + c[2] * s.mid];
  const half = (m.top - y) / exact.tan(m.pitch);
  const length = (m.top - y) / exact.sin(HIP_PITCH);
  return slopeOf(m, out, o, c, HIP_PITCH, length, -half, half);
}

/** Lays every roof of the house. */
export function composeRoofs(d: Draft, roofs: Roofs): void {
  const { main, wing, roof } = d.shape;
  if (roof.rule.terrace) return;
  if (main.pitch < 0.05) {
    for (const m of wing ? [main, wing] : [main]) flat(d, m);
    return;
  }
  if (!roof.rule.parts) {
    planes(d, roofs);
    return;
  }
  const cover = coverOf(d);
  const r = d.rng.fork('roof strips');
  const mends = d.rng.fork('roof mends');
  for (const m of wing ? [main, wing] : [main]) {
    const slopes = roofs.slopes.filter((s) => s.mass === m);
    const clip = cutsOf(d, m, roofs);
    for (const s of slopes) laySlope(d, s, cover, { clip }, r, mends);
    m.hips.forEach((y, i) => {
      if (y !== null) layHip(d, m, i as 0 | 1, y, slopes, cover, r, mends);
    });
    layRidge(d, m, slopes, cover, clip, r);
  }
  gableBoards(d, roofs);
}

/** The planes that cut a mass's covering: its own hips', and for a wing the main slope it meets. */
function cutsOf(d: Draft, m: Mass, roofs: Roofs): number[] {
  const { main } = d.shape;
  const out: number[] = [];
  m.hips.forEach((y, i) => {
    if (y === null) return;
    const h = hipSlope(m, i as 0 | 1, y);
    out.push(d.clip(h.normal, dot(h.normal, h.o) + roofs.thick + 0.05));
  });
  if (m.role === 'wing') {
    const [e0, e1] = endsOf(m);
    const joined = m.sides[e0] === 'joined' ? 1 : m.sides[e1] === 'joined' ? -1 : 0;
    const { a } = axes(m);
    const met = roofs.slopes.find((s) => s.mass === main && dot(s.out, a) * joined > 0.5);
    if (met) {
      const n = met.normal;
      out.push(d.clip([-n[0], -n[1], -n[2]], -(dot(n, met.o) + 0.05)));
    }
  }
  // Party walls end the covering at the wall's face.
  flanksOf(m).forEach((side, i) => {
    if (m.sides[side] !== 'party') return;
    const { c } = axes(m);
    const s = spansOf(m);
    const sign = i === 0 ? -1 : 1;
    out.push(d.clip([c[0] * sign, 0, c[2] * sign], sign * s.mid + s.half));
  });
  return out;
}

/** How far the straw and the turf of a strip swell over its nominal thickness (m). */
const PLUMP = 0.03;

/** What stays known of a slope once it is laid. */
export function planeOf(s: Slope, drop: number, top: number, clip: number[]): RoofPlane {
  const { o, along, out, pitch, from, to, length } = s;
  return { o, along, out, pitch, from, to, drop, length, top, clip };
}

/** Rows up a slope above the eave strip, stretched to end at the ridge. */
export function rowsOf(
  length: number,
  start: number,
  field: number,
): { at: number; size: number }[] {
  const rest = length - start;
  if (rest < 0.05) return [];
  const n = Math.max(1, Math.round(rest / field));
  return Array.from({ length: n }, (_, i) => ({ at: start + (i * rest) / n, size: rest / n }));
}

const eaveScale = (d: Draft, c: Cover, pitch: number): number =>
  Math.max(0.8, Math.min(1.25, d.shape.roof.rule.eaves / (c.drop * exact.cos(pitch))));

/** New straw or moss on one strip. */
function mendTint(d: Draft, r: Rng): Tints | undefined {
  const mended = r.chance(
    d.house.state === 'patched' ? 0.22 : d.house.state === 'abandoned' ? 0.35 : 0,
  );
  const t = r.range(0.15, 0.45);
  const slot = d.shape.roof.rule.slot ?? 'thatch';
  if (mended)
    return {
      [slot]:
        d.house.state === 'patched'
          ? toward(d.colors[slot], slot === 'thatch' ? '#C9AE72' : '#A08A68', t)
          : toward(d.colors[slot], '#5B6A34', t),
    };
  return undefined;
}

function laySlope(d: Draft, s: Slope, c: Cover, lay: Lay, r: Rng, mends: Rng): void {
  const ke = eaveScale(d, c, s.pitch);
  const drop = c.drop * ke;
  const top = c.eaveLength * ke - drop;
  const rows = rowsOf(s.length, top, c.fieldLength);
  d.roofs.push(planeOf(s, drop, c.thick + PLUMP, lay.clip));
  const cols = baysOf(s.to - s.from, d.bay, false);
  const unit = d.part(c.field).info.size[0];
  // On a wall that faces +z or −x the strip's x runs with `along`; stretch alone cannot tell.
  const strip = (id: string, a: number, q: number, scale: V3) => {
    const at = onSlope(s, a, q);
    if (buried(d, s, a, (scale[0] * unit) / 2, q + scale[2] * c.fieldLength)) return;
    const tint = mendTint(d, mends);
    d.put(id, at, s.turn, scale, r, {
      clip: lay.clip,
      ...(tint ? { tint } : {}),
    });
  };
  for (const b of cols) {
    const a = s.from + b.at;
    const k = b.width / unit;
    strip(c.eave, a, -drop, [k, 1, ke]);
    for (const row of rows) strip(c.field, a, row.at, [k, 1, row.size / c.fieldLength]);
  }
  verges(d, s, c, lay, rows, ke, drop, r);
}

/** Whether a strip lies wholly under the other mass's roof, where nobody sees it. */
function buried(d: Draft, s: Slope, a: number, half: number, upper: number): boolean {
  const { main, wing } = d.shape;
  if (s.mass !== main || !wing || main.ridge === wing.ridge) return false;
  const w = spansOf(wing);
  const [e0] = endsOf(wing);
  const front = wing.sides[e0] === 'joined';
  const { a: along } = axes(wing);
  if (dot(s.out, along) > 0 !== front) return false;
  const far = Math.max(Math.abs(a - half - w.mid), Math.abs(a + half - w.mid));
  const roofY = wing.eaves + (w.half - far) * exact.tan(wing.pitch);
  return roofY > main.eaves + Math.max(0, upper) * exact.sin(s.pitch) + 0.12;
}

/** The rolls over a roof's free gable edges. */
function verges(
  d: Draft,
  s: Slope,
  c: Cover,
  lay: Lay,
  rows: { at: number; size: number }[],
  ke: number,
  drop: number,
  r: Rng,
): void {
  const foot = d.part(`${c.verge}-foot`).real ? `${c.verge}-foot` : c.verge;
  const footLength = d.part(foot).info.size[2];
  const length = d.part(c.verge).info.size[2];
  const [e0, e1] = endsOf(s.mass);
  for (const [side, a] of [
    [e0, s.from],
    [e1, s.to],
  ] as const) {
    if (s.mass.sides[side] !== 'free') continue;
    const reach = (c.eaveLength * ke) / footLength;
    d.put(foot, onSlope(s, a, -drop), s.turn, [1, 1, reach], r, { clip: lay.clip });
    for (const row of rows)
      d.put(c.verge, onSlope(s, a, row.at), s.turn, [1, 1, row.size / length], r, {
        clip: lay.clip,
      });
  }
}

/** The covering of a hipped gable's tip, cut by the two slopes it meets. */
function layHip(
  d: Draft,
  m: Mass,
  end: 0 | 1,
  y: number,
  slopes: Slope[],
  c: Cover,
  r: Rng,
  mends: Rng,
): void {
  const h = hipSlope(m, end, y);
  const ke = eaveScale(d, c, h.pitch) * 0.85;
  const wide = 0.9;
  h.from -= wide;
  h.to += wide;
  // Cut a little inside the covering beside it, whose edge then laps over.
  const clip = slopes.map((s) => d.clip(s.normal, dot(s.normal, s.o) + c.thick + 0.05));
  const drop = c.drop * ke;
  const rows = rowsOf(h.length, c.eaveLength * ke - drop, c.fieldLength);
  d.roofs.push(planeOf(h, drop, c.thick + PLUMP, clip));
  const unit = d.part(c.field).info.size[0];
  for (const b of baysOf(h.to - h.from, d.bay, false)) {
    const a = h.from + b.at;
    const put = (id: string, q: number, kz: number) => {
      const at = onSlope(h, a, q);
      const tint = mendTint(d, mends);
      d.put(id, at, h.turn, [b.width / unit, 1, kz], r, { clip, ...(tint ? { tint } : {}) });
    };
    put(c.eave, -drop, ke);
    for (const row of rows) put(c.field, row.at, row.size / c.fieldLength);
  }
}

/** The cap along the ridge, with a nose over each free gable. */
function layRidge(d: Draft, m: Mass, slopes: Slope[], c: Cover, clip: number[], r: Rng): void {
  const s = slopes[0]!;
  const { a, c: across } = axes(m);
  const mid = spansOf(m).mid;
  const nose = d.part(`${c.ridge}-end`).real ? `${c.ridge}-end` : null;
  const inset = nose ? 0.4 : 0;
  const run = (y: number | null) => (y === null ? 0 : (m.top - y) / exact.tan(HIP_PITCH));
  const [e0, e1] = endsOf(m);
  const lo = m.hips[0] === null ? s.from : spansOf(m).a0 + run(m.hips[0]) - 0.3;
  const hi = m.hips[1] === null ? s.to : spansOf(m).a1 - run(m.hips[1]) + 0.3;
  const from = lo + (m.sides[e0] === 'free' ? inset : 0);
  const to = hi - (m.sides[e1] === 'free' ? inset : 0);
  const at = (v: number): V3 => [a[0] * v + across[0] * mid, m.top, a[2] * v + across[2] * mid];
  const turn = (out: V3): Quat => quatOfAxes(out, UP, cross(out, UP));
  // The hips' own cut would take the cap's end off.
  const cuts = m.role === 'wing' ? clip.filter((k) => d.clips[k]!.n[1] < 0) : [];
  const unit = d.part(c.ridge).info.size[0];
  for (const b of baysOf(to - from, d.bay, false))
    d.put(c.ridge, at(from + b.at), turn(a), [b.width / unit, 1, 1], r, { clip: cuts });
  if (!nose) return;
  if (m.sides[e0] === 'free')
    d.put(nose, at(lo), turn([-a[0], 0, -a[2]]), [1, 1, 1], r, { clip: cuts });
  if (m.sides[e1] === 'free') d.put(nose, at(hi), turn(a), [1, 1, 1], r, { clip: cuts });
}

/** A flat roof: a slab with its edge standing over the walls. */
function flat(d: Draft, m: Mass): void {
  const { rule } = d.shape.roof;
  const slot = rule.slot ?? 'shingle';
  const t = rule.thickness ?? 0.3;
  const o = (side: Side) => (m.sides[side] === 'free' ? rule.eaves : 0);
  const r = rectOf(m);
  const x0 = r.x0 - o('left');
  const x1 = r.x1 + o('right');
  const z0 = r.z0 - o('back');
  const z1 = r.z1 + o('front');
  d.box(
    'roof',
    slot,
    [(x0 + x1) / 2, m.eaves + t / 2, (z0 + z1) / 2],
    [(x1 - x0) / 2, t / 2, (z1 - z0) / 2],
  );
}

/** Pitched roofs of a pack without strips: plain slabs. */
function planes(d: Draft, roofs: Roofs): void {
  const { rule } = d.shape.roof;
  const slot = rule.slot ?? 'shingle';
  for (const s of roofs.slopes) {
    const clip = cutsOf(d, s.mass, roofs);
    const drop = rule.eaves / exact.cos(s.pitch);
    d.roofs.push(planeOf(s, drop, roofs.thick, clip));
    const quad = (a0: number, q0: number, a1: number, q1: number, o0: number, o1: number) => {
      const p = [
        onSlope(s, a0, q0, o0),
        onSlope(s, a1, q0, o0),
        onSlope(s, a1, q1, o1),
        onSlope(s, a0, q1, o1),
      ];
      d.face(p.flat(), slot, { clip, both: true });
    };
    quad(s.from, -drop, s.to, s.length, roofs.thick, roofs.thick);
    quad(s.from, -drop, s.to, s.length, 0, 0);
    const edge = [
      onSlope(s, s.from, -drop),
      onSlope(s, s.to, -drop),
      onSlope(s, s.to, -drop, roofs.thick),
      onSlope(s, s.from, -drop, roofs.thick),
    ];
    d.face(edge.flat(), slot, { clip, both: true });
    for (const a of [s.from, s.to]) {
      const e = [
        onSlope(s, a, -drop),
        onSlope(s, a, s.length),
        onSlope(s, a, s.length, roofs.thick),
        onSlope(s, a, -drop, roofs.thick),
      ];
      d.face(e.flat(), slot, { clip, both: true });
    }
  }
}
