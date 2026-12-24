/**
 * What a garment of the troll's is made with (P-051): rings laid round a limb, straps and ropes,
 * rivets, and shells that stand off the skin. All of it follows the forms of the body itself, hangs
 * on the bones of the skin beneath it, and is painted with the stuffs of the `nornir` sheet
 * (`specTexture.ts`), so a garment brings no image of its own.
 */
import type { DyeChannel } from '../../../src/game/items';
import type { Look } from '../spec';
import { levelsOf } from '../simplify';
import { mergeMeshes, triangleCount } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { stripOf, stripUv } from '../specTexture';
import { add, cross, dot, sub } from '../vec';
import type { V3 } from '../vec';
import { trollForms } from './body';
import { skinOf, without } from './make';
import { carried, clamp01, figure, gradient, mix, near, settle } from './sdf';
import type { Field, Form } from './sdf';
import type { Stand } from './stand';
import { unit } from './strand';

/** A strip of the sheet; `scale` over 1 draws its grain larger. */
export interface Stuff {
  look: Look;
  dye: DyeChannel;
  scale?: number;
}

/** The part of the body a piece lies on. */
export interface Limb {
  /** Its skin, and the forms whose bones carry what lies on it. */
  skin: Field;
  forms: readonly Form[];
  /** 1 on the left, -1 on the right: what lies on one foot may not hang on the other. */
  side?: number;
}

/** The skin of the forms of some names. */
export function limbOf(s: Stand, names: readonly string[], side?: number): Limb {
  const forms = trollForms(s).filter((f) => names.includes(f.name));
  return { forms, skin: figure(forms), ...(side && { side }) };
}

/**
 * The line a piece is laid round. Seen along it, the angle grows from `front` to the right; places
 * on the skin are looked for from `reach` meters away inward.
 */
export interface Line {
  from: V3;
  to: V3;
  front: V3;
  reach: number;
}

/** Where a place lies along a line, the same all round or by the angle (m). */
type Along = number | ((angle: number) => number);

/** One ring of a course: its place along the line, how far off the skin, how lit (0..1). */
export interface Row {
  at: Along;
  off: number;
  tone: number;
  /** The last level that has it; without it all three do. */
  last?: number;
}

/** Rings joined smoothly; between two courses there is a hard edge. */
export interface Course {
  rows: readonly Row[];
  stuff: Stuff;
  /** How the grain runs: round the limb, or along it in soft folds. */
  grain?: 'round' | 'along';
}

export interface Round {
  limb: Limb;
  line: Line;
  courses: readonly Course[];
  sides: number;
  /** From and to which angle (degrees); all round without it. */
  span?: readonly [number, number];
  /** How far in its open sides go (m). */
  inner?: number;
  /** Folds that stand out by `deep` meters at the end of the line. */
  folds?: { count: number; deep: number };
}

/** A point on a strap's way, and the way out from it. */
export interface Step {
  p: V3;
  n: V3;
}

const RAD = Math.PI / 180;
/** The share of the sides and steps each level keeps. */
const KEEP = [1, 0.62, 0.42];
/** The width of a light and a dark stripe on what hangs along its grain (m). */
const WAVE = 0.3;

/** The skin at a place along a line and an angle round it, and the way out. */
export function on({ skin }: Limb, line: Line, at: number, angle: number): Step {
  const d = unit(sub(line.to, line.from));
  const o = add(line.from, d, at);
  const f = unit(add(line.front, d, -dot(line.front, d)));
  const side = cross(d, f);
  const r = unit([0, 1, 2].map((k) => Math.cos(angle) * f[k] + Math.sin(angle) * side[k]) as never);
  let reach = line.reach;
  for (let i = 0; i < 80 && reach > 0; i++) {
    const v = skin(...add(o, r, reach));
    if (v < 5e-4) break;
    reach -= Math.max(5e-4, 0.8 * v);
  }
  const p = add(o, r, Math.max(0, reach));
  const n = gradient(skin, ...p, 0.012);
  // A slope along the line may turn it, but not over.
  return { p, n: unit(add(n, r, 0.6)) };
}

/** The same place `off` meters further out. */
export const raised = ({ p, n }: Step, off: number): Step => ({ p: add(p, n, off), n });

/** A garment of one level under way. */
export class Tailor {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly run: number[] = [];
  private readonly joints: number[] = [];
  private readonly weights: number[] = [];
  private readonly index: number[] = [];
  private runs = 0;

  constructor(
    private readonly s: Stand,
    readonly level: number,
  ) {}

  private bones(limb: Limb, p: V3) {
    return bonesAt(this.s, limb, p);
  }

  private vertex(p: V3, uv: readonly [number, number], bones: ReturnType<Tailor['bones']>): number {
    this.position.push(...p);
    this.uv.push(...uv);
    this.run.push(this.runs);
    this.joints.push(...bones.joints);
    this.weights.push(...bones.weights);
    return this.run.length - 1;
  }

  private grid(first: number, high: number, wide: number): void {
    for (let i = 0; i + 1 < high; i++)
      for (let k = 0; k + 1 < wide; k++) {
        const a = first + i * wide + k;
        this.index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
      }
  }

  /** Rings round a limb, or a plate where a span is given. */
  round(r: Round): void {
    const [from, to] = (r.span ?? [0, 360]).map((v) => v * RAD);
    const share = (to - from) / (2 * Math.PI);
    const per = r.folds && this.level < 2 ? (this.level === 0 ? 4 : 2) : 0;
    const n = per
      ? r.folds!.count * per
      : Math.max(r.span ? 2 : 6, Math.round(r.sides * KEEP[this.level]));
    // A flat side between two corners must still clear the round limb.
    const slack = 1 / Math.cos((Math.PI * share) / n) - 1;
    const long = Math.hypot(...sub(r.line.to, r.line.from));
    const cols = Array.from({ length: n + 1 }, (_, k) => ({ k, rim: false }));
    // The sides of a plate go in to the skin.
    if (r.span) {
      cols.unshift({ k: 0, rim: true });
      cols.push({ k: n, rim: true });
    }
    const mid = (from + to) / 2;
    const at = (a: Along, angle: number) => (typeof a === 'number' ? a : a(angle));
    for (const c of r.courses) {
      const rows = c.rows.filter((q) => this.level <= (q.last ?? 2));
      if (rows.length < 2) continue;
      const strip = stripOf(c.stuff.look, c.stuff.dye);
      const middle = rows[rows.length >> 1];
      const o = on(r.limb, r.line, at(middle.at, mid), mid).p;
      const axis = add(r.line.from, unit(sub(r.line.to, r.line.from)), at(middle.at, mid));
      const around = 2 * Math.PI * share * Math.hypot(...sub(o, axis));
      // Whole repeats, so that the ends of a ring meet.
      const grain = strip.length * (c.stuff.scale ?? 1);
      const turns = r.span ? around / grain : Math.max(1, Math.round(around / grain));
      const waves = Math.max(1, Math.round(around / WAVE));
      this.runs++;
      const first = this.run.length;
      for (const q of rows)
        for (const { k, rim } of cols) {
          const t = k / n;
          const angle = from + t * (to - from);
          const place = at(q.at, angle);
          const { p, n: out } = on(r.limb, r.line, place, angle);
          const bones = this.bones(r.limb, p);
          const radius = Math.hypot(...sub(p, axis));
          let off = rim ? Math.min(q.off, -(r.inner ?? 0.01)) : q.off;
          if (off > 0) off += (radius + off) * slack;
          // From afar plates keep clear of the few corners of what is under them.
          if (off > 0 && r.span && this.level === 2) off += 0.02;
          const fold = 0.5 - 0.5 * Math.cos(2 * Math.PI * t * (r.folds?.count ?? waves));
          if (r.folds && off > 0) off += r.folds.deep * fold * clamp01(place / long);
          const tone = c.grain === 'along' ? q.tone + 0.44 * (fold - 0.5) : q.tone;
          const u = c.grain === 'along' ? (place * strip.length) / grain : t * turns * strip.length;
          this.vertex(add(p, out, off), stripUv(strip, u, rim ? 0.95 : tone), bones);
        }
      this.grid(first, rows.length, cols.length);
    }
  }

  /** A strap along a way: `wide` and `thick` in meters, its sides going in to the skin. */
  strap(limb: Limb, way: readonly Step[], wide: number, thick: number, stuff: Stuff): void {
    const h = wide / 2;
    const top = [
      [-h, thick, 0.4],
      [h, thick, 0.85],
    ] as const;
    // From afar a thin one is not seen, and none has sides.
    if (this.level === 2 && wide < 0.05) return;
    const sides = [[-h, -0.012, 0.05] as const, ...top, [h, -0.012, 1] as const];
    this.sweep(limb, way, stuff, this.level === 0 ? sides : top);
  }

  /** A rope along a way. */
  rope(limb: Limb, way: readonly Step[], radius: number, stuff: Stuff): void {
    if (this.level === 2) return;
    const sides = [5, 3][this.level];
    const ring = Array.from({ length: sides + 1 }, (_, i): [number, number, number] => {
      const a = (i / sides) * 2 * Math.PI;
      return [-radius * Math.cos(a), radius * Math.sin(a), i / sides];
    });
    this.sweep(limb, way, stuff, ring);
  }

  private sweep(
    limb: Limb,
    way: readonly Step[],
    { look, dye, scale = 1 }: Stuff,
    section: readonly (readonly [number, number, number])[],
  ): void {
    const steps = this.level === 0 ? way : thinned(way, KEEP[this.level]);
    const strip = stripOf(look, dye);
    const last = steps.length - 1;
    const closed = Math.hypot(...sub(steps[0].p, steps[last].p)) < 1e-6;
    let length = 0;
    const along = steps.map(({ p }, i) =>
      i === 0 ? 0 : (length += Math.hypot(...sub(p, steps[i - 1].p))),
    );
    const grain = strip.length * scale;
    const turns = closed ? Math.max(1, Math.round(length / grain)) : length / grain;
    this.runs++;
    const first = this.run.length;
    for (const [i, { p, n }] of steps.entries()) {
      const before = steps[i > 0 ? i - 1 : closed ? last - 1 : 0].p;
      const after = steps[i < last ? i + 1 : closed ? 1 : last].p;
      const t = unit(sub(after, before));
      const out = unit(add(n, t, -dot(n, t)));
      const across = cross(t, out);
      const bones = this.bones(limb, p);
      for (const [b, h, tone] of section)
        this.vertex(
          add(add(p, across, b), out, h),
          stripUv(strip, (along[i] / length) * turns * strip.length, tone),
          bones,
        );
    }
    this.grid(first, steps.length, section.length);
  }

  /** The round head of a nail, at the finest level. */
  rivet(limb: Limb, { p, n }: Step, radius: number, stuff: Stuff): void {
    if (this.level > 0) return;
    const strip = stripOf(stuff.look, stuff.dye);
    const side = unit(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(n, side);
    const bones = this.bones(limb, p);
    this.runs++;
    const SIDES = 6;
    const top = this.vertex(add(p, n, 0.55 * radius), stripUv(strip, 0, 0.95), bones);
    const ring = Array.from({ length: SIDES }, (_, i) => {
      const a = (i / SIDES) * 2 * Math.PI;
      const q = add(add(p, side, radius * Math.cos(a)), up, radius * Math.sin(a));
      return this.vertex(add(q, n, -0.004), stripUv(strip, 0.01 * i, 0.3), bones);
    });
    ring.forEach((v, i) => this.index.push(top, v, ring[(i + 1) % SIDES]));
  }

  mesh(): MeshData {
    const position = Float32Array.from(this.position);
    const m = {
      position,
      normal: smoothed(position, this.index, this.run),
      uv: Float32Array.from(this.uv),
      joints: Uint8Array.from(this.joints),
      weights: Float32Array.from(this.weights),
      index: Uint32Array.from(this.index),
    };
    return subset(m);
  }
}

/** The bones of the skin under a point, so that what lies there goes where the skin goes. */
function bonesAt(s: Stand, { forms, side }: Limb, at: V3) {
  const p: V3 = side ? [side * Math.max(0.01, side * at[0]), at[1], at[2]] : at;
  const own = near(forms, p, 0.08);
  const skin = settle(figure(own), p, 4);
  return carried(forms, skin, 0.022, (b) => s.rig.index(b));
}

/** Without the triangles that have no area, as at the corners of a plate. */
function subset(m: MeshData): MeshData {
  const at = (i: number): V3 => [m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]];
  const index = m.index.filter((_, i) => {
    const t = i - (i % 3);
    const [a, b, c] = [0, 1, 2].map((k) => at(m.index[t + k]));
    return Math.hypot(...cross(sub(b, a), sub(c, a))) > 1e-8;
  });
  return { ...m, index };
}

/** Normals from the triangles, smooth within a run and hard between two. */
function smoothed(p: Float32Array, index: readonly number[], run: readonly number[]) {
  const key = run.map((r, i) =>
    [r, ...[0, 1, 2].map((k) => Math.round(p[i * 3 + k] * 1e4))].join(),
  );
  const sum = new Map<string, number[]>();
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k]);
    const at = (i: number): V3 => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
    const n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
    for (const i of [a, b, c]) {
      const s = sum.get(key[i]) ?? [0, 0, 0];
      sum.set(key[i], [s[0] + n[0], s[1] + n[1], s[2] + n[2]]);
    }
  }
  return Float32Array.from(key.flatMap((k) => unit((sum.get(k) ?? [0, 1, 0]) as unknown as V3)));
}

/** A share of the steps of a way, its ends kept. */
function thinned(way: readonly Step[], share: number): Step[] {
  const n = Math.max(3, Math.round((way.length - 1) * share));
  return Array.from({ length: n + 1 }, (_, i) => way[Math.round((i / n) * (way.length - 1))]);
}

/** A way once round a line, `off` the skin; its ends meet. */
export function loop(limb: Limb, line: Line, at: Along, off: number, steps: number): Step[] {
  const way = Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * 2 * Math.PI;
    const lift = off + 0.15 * (1 / Math.cos(Math.PI / steps) - 1);
    return raised(on(limb, line, typeof at === 'number' ? at : at(a), a), lift);
  });
  return [...way, way[0]];
}

/** The skin lifted, within what `inside` holds (m to its edge, about). */
export interface Shell {
  limb: Limb;
  thick: Field | number;
  inside: Field;
  box: readonly [V3, V3];
  cell: number;
  triangles: readonly [number, number, number];
  stuff: Stuff;
  /** How lit a place is, 0..1; by its slope without it. */
  tone?: (p: V3, n: V3) => number;
  /** Meters along the grain; down without it. */
  along?: (p: V3) => number;
}

/** How deep under the skin a shell's inner side may be left out (m). */
const HIDDEN = 0.012;

export async function shell(s: Stand, w: Shell): Promise<MeshData[]> {
  const { skin } = w.limb;
  const thick = typeof w.thick === 'number' ? () => w.thick as number : w.thick;
  const form: Form = {
    name: 'shell',
    at: (x, y, z) => Math.max(skin(x, y, z) - thick(x, y, z), -0.9 * w.inside(x, y, z)),
    join: 0.01,
    carry: () => [['pelvis', 1]],
  };
  const flesh = figure(trollForms(s));
  const m = without(
    await skinOf([form], s, w.box, w.cell, w.triangles[0] * 1.5),
    (x, y, z) => flesh(x, y, z) < -HIDDEN,
  );
  const strip = stripOf(w.stuff.look, w.stuff.dye);
  for (let i = 0; i < m.position.length / 3; i++) {
    const p = [...m.position.subarray(i * 3, i * 3 + 3)] as unknown as V3;
    const n = [...m.normal.subarray(i * 3, i * 3 + 3)] as unknown as V3;
    const b = bonesAt(s, w.limb, p);
    m.joints.set(b.joints, i * 4);
    m.weights.set(b.weights, i * 4);
    const tone = w.tone ? w.tone(p, n) : mix(0.3, 0.75, 0.5 + 0.35 * n[2] + 0.15 * n[1]);
    // The fold of an edge is worn light.
    const lit = Math.max(tone, w.inside(...p) < 0.012 ? 0.93 : 0);
    const along = (w.along?.(p) ?? 3 - p[1]) / (w.stuff.scale ?? 1);
    m.uv.set(stripUv(strip, along, lit), i * 2);
  }
  const levels = await levelsOf(
    m,
    w.triangles.map((triangles, i) => ({ triangles, rough: i === 2 })),
  );
  return levels.map((l) => l.mesh);
}

/** A garment's levels, from what is laid ring by ring and from shells. */
export async function stitched(
  s: Stand,
  lay: (t: Tailor) => void,
  shells: readonly Shell[] = [],
): Promise<MeshData[]> {
  const cut = await Promise.all(shells.map((w) => shell(s, w)));
  return [0, 1, 2].map((level) => {
    const t = new Tailor(s, level);
    lay(t);
    const own = t.mesh();
    return mergeMeshes([...(triangleCount(own) > 0 ? [own] : []), ...cut.map((c) => c[level])]);
  });
}
