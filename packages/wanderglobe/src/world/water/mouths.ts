/**
 * River mouths. What a river builds at the sea depends on the sediment it brings against the waves
 * and the tide that carry it off (Galloway 1975):
 *
 * - **bird's-foot**: much sediment into quiet water; few long arms, each on its own strip of land;
 * - **lobed**: the river outweighs waves and tide less clearly; arms split and their strips merge;
 * - **cuspate**: waves sweep the sand along the shore; one arm runs out to a pointed cape;
 * - **tidal**: the tide widens the arms toward the sea;
 * - **estuary**: too little sediment to fill the drowned valley; the river widens into the sea.
 *
 * A delta starts at an apex above the old coast, from where its arms carry the river's water
 * between them. Its land is a strip along each arm (`forms.ts`), raised out of the sea.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { Coast } from './coast';
import type { WaterFeature } from './features';
import type { WaterForm } from './forms';
import { hash3, noise1 } from './hash';
import { bankfullDepth, channelWidth, smoothstep } from './hydraulics';
import { LP, LP_FIELDS } from './lines';
import { ChannelType, EX_FLAGS } from './types';

export const MOUTH_TUNING = {
  /** Least bankfull discharge (m³/s) and load (Mt/yr) of a delta. */
  flood: 60,
  load: 0.03,
  /** A delta's radius (m): base + perLoad · √load, shrunk by deep water before the coast. */
  radius: [900, 2500] as [number, number],
  radiusMax: 7500,
  deep: 25,
  /** Wave height (m) and tidal range (m) as strong as a load of one megaton a year. */
  wave: 1.5,
  tide: 3.2,
  /** The apex lies this share of the radius above the coast (nearer where hills bar the arms),
   * and at most this high (m). */
  apex: [0.45, 0.24, 0.08],
  apexHeight: 3,
  /** Points of an arm stand this far apart (m), and it is at least so long. */
  step: 90,
  leastArm: 500,
  /** An estuary: its length per meter of tide (m), its greatest length and growth in width. */
  estuary: [2500, 9000] as [number, number],
  estuaryWiden: [1.8, 3.4] as [number, number],
  estuaryHalf: 400,
  /** The way to the sea: looked for over the river's last `last` m, up to `far` m off, by rays of
   * `ray` m steps; ground over `over` m bars it. `past`: how far a river's line runs on in the sea. */
  toSea: { last: 9000, far: 4200, ray: 200, over: 9, past: 700, detour: 1.4 },
};

export type DeltaForm = "bird's-foot" | 'lobed' | 'cuspate' | 'tidal';

export interface MouthInput {
  radius: number;
  salt: number;
  coast: Coast;
  /** The river's load (Mt/yr). */
  load: number;
  river: number;
}

export interface Mouth {
  line: Float64Array;
  arms: Float64Array[];
  forms: WaterForm[];
  feature: WaterFeature | null;
}

const at = (L: Float64Array, i: number, out: Vec3d) =>
  out.set(L[i * LP_FIELDS]!, L[i * LP_FIELDS + 1]!, L[i * LP_FIELDS + 2]!);

/** The form a load takes against waves and tide, or null for an estuary. */
export function deltaForm(load: number, wave: number, tide: number): DeltaForm | null {
  const t = MOUTH_TUNING;
  const f = Math.sqrt(load);
  const w = wave / t.wave;
  const m = tide / t.tide;
  if (f < 0.16 + 0.4 * m) return null;
  if (w > 0.75 * f + 0.1 && w >= 0.8 * m) return 'cuspate';
  if (m > 0.6 * f + 0.15) return 'tidal';
  return f > 0.7 && w < 0.4 * f ? "bird's-foot" : 'lobed';
}

/**
 * A river's line ended in the sea as it is drawn. The global grid's coast lies up to a kilometer
 * from the drawn one, so a line to the grid's sea can end on land, or cross a bay to do so. The
 * river leaves its line where its way to open water is shortest.
 */
export function toSea(L: Float64Array, coast: Coast, R: number): Float64Array {
  const t = MOUTH_TUNING.toSea;
  const m = L.length / LP_FIELDS;
  if (m < 6) return L;
  const st = (i: number) => L[i * LP_FIELDS + LP.station]!;
  const p = new Vec3d();
  const q = new Vec3d();
  let best = Infinity;
  let from = -1;
  let way: Vec3d | null = null;
  let dist = 0;
  let last = -Infinity;
  for (let i = 1; i < m; i++) {
    if (st(m - 1) - st(i) > t.last || st(i) - last < 180) continue;
    if (st(i) >= best) break;
    last = st(i);
    if ((L[i * LP_FIELDS + LP.type]! & EX_FLAGS.drowned) !== 0) continue;
    at(L, i, p);
    const north = tangent(p);
    const east = north.clone().cross(p);
    const course = heading(at(L, i - 1, q), p);
    for (let a = 0; a < 16; a++) {
      const g = (2 * Math.PI * a) / 16;
      const u = north.clone().scale(exact.cos(g)).addScaled(east, exact.sin(g));
      if (u.dot(course) < -0.3) continue;
      let wet = 0;
      for (let s = 0; s <= t.far; s += t.ray) {
        const z = coast.heightAt(offset(p, u, s, R));
        if (z > t.over) break;
        wet = z < -0.25 ? wet + 1 : 0;
        if (wet < 4) continue;
        const d = s - 3 * t.ray;
        const cost = st(i) + t.detour * d + 250 * (1 - u.dot(course));
        if (cost < best) {
          best = cost;
          from = i;
          way = u;
          dist = d;
        }
        break;
      }
    }
  }
  if (from < 2 || !way) return L;
  // From the line's course into the way, then on into the water.
  at(L, from, p);
  const course = heading(at(L, from - 2, q), p);
  const total = dist + t.past;
  const n = Math.max(3, Math.ceil(total / 80));
  const end = offset(p, way, total, R);
  const reach = total / R;
  const line = new Float64Array((from + 1 + n) * LP_FIELDS);
  line.set(L.subarray(0, (from + 1) * LP_FIELDS));
  const row = L.subarray(from * LP_FIELDS, (from + 1) * LP_FIELDS);
  const level = row[LP.surf]!;
  const u1 = transport(way, end);
  let was = p.clone();
  let s = row[LP.station]!;
  let walked = 0;
  for (let i = 1; i <= n; i++) {
    const f = i / n;
    const f2 = f * f;
    const f3 = f2 * f;
    const x = p
      .clone()
      .scale(2 * f3 - 3 * f2 + 1)
      .addScaled(course, (f3 - 2 * f2 + f) * reach)
      .addScaled(end, 3 * f2 - 2 * f3)
      .addScaled(u1, (f3 - f2) * reach)
      .normalize();
    const step = exact.hypot(x.x - was.x, x.y - was.y, x.z - was.z) * R;
    s += step;
    walked += step;
    was = x;
    const o = (from + i) * LP_FIELDS;
    line.set(row, o);
    line[o] = x.x;
    line[o + 1] = x.y;
    line[o + 2] = x.z;
    line[o + LP.station] = s;
    line[o + LP.surf] = level * Math.max(0, 1 - walked / Math.max(1, dist));
  }
  return line;
}

/** Shapes the end of a river that reaches the sea. */
export function shapeMouth(L: Float64Array, input: MouthInput): Mouth {
  const t = MOUTH_TUNING;
  const { radius: R, coast, salt, river } = input;
  const none: Mouth = { line: L, arms: [], forms: [], feature: null };
  const m = L.length / LP_FIELDS;
  if (m < 6) return none;
  const st = (i: number) => L[i * LP_FIELDS + LP.station]!;
  const p = new Vec3d();
  // The coast: where the global ground last stands over the sea.
  let c = m - 1;
  while (c > 0 && coast.heightAt(at(L, c, p)) <= 0.3) c--;
  if (c < 4 || (L[c * LP_FIELDS + LP.type]! & EX_FLAGS.drowned) !== 0) return none;
  const o = c * LP_FIELDS;
  const qbf = L[o + LP.qbf]!;
  if (qbf < t.flood) return none;
  const mouth = at(L, c, new Vec3d());
  const wave = coast.waveHeight(mouth);
  const tide = coast.tidalRange(mouth);
  const form = input.load >= t.load ? deltaForm(input.load, wave, tide) : null;
  if (!form) return estuary(L, c, tide, qbf, mouth, river);

  // Seaward: the river's course over its last kilometers and the fall of the sea floor.
  const back = Math.max(0, pointAt(L, st(c) - 2500));
  const sea = seaward(at(L, back, new Vec3d()), mouth, coast, R);
  const depth = Math.max(0, -coast.heightAt(offset(mouth, sea, 2500, R)));
  const r = Math.min(
    t.radiusMax,
    (t.radius[0] + t.radius[1] * Math.sqrt(input.load)) * Math.sqrt(t.deep / (t.deep + depth)),
  );
  /** The delta from an apex `share` of its radius above the coast; null where its arms have no room. */
  const build = (share: number): Mouth | null => {
    // The apex.
    let a = Math.max(2, pointAt(L, st(c) - share * r));
    while (a < c && L[a * LP_FIELDS + LP.surf]! > t.apexHeight) a++;
    while (a > 2 && a < c && (L[a * LP_FIELDS + LP.type]! & EX_FLAGS.drowned) !== 0) a++;
    if (a >= m - 1) return null;
    const apex = at(L, a, new Vec3d());
    const reach = st(c) - st(a) + r;

    const forms: WaterForm[] = [];
    const row0 = L.subarray(a * LP_FIELDS, (a + 1) * LP_FIELDS);
    const level = L[a * LP_FIELDS + LP.surf]!;
    const start = heading(at(L, Math.max(0, a - 3), new Vec3d()), apex);
    const seaAt = transport(sea, apex);
    const north = tangent(apex);
    const east = north.clone().cross(apex);
    const angle = (v: Vec3d) => exact.atan2(v.dot(east), v.dot(north));
    let base = angle(seaAt);
    // The river's own heading, within half a turn of the sea's.
    const off = angle(start) - base;
    const first = base + exact.atan2(exact.sin(off), exact.cos(off));
    const arms: Float64Array[] = [];
    let seq = 0;

    interface Plan {
      from: Vec3d;
      heading: number;
      goal: number;
      q: number;
      length: number;
      level: number;
      station: number;
      depth: number;
    }
    /** Draws an arm; returns the points where it may split. */
    const draw = (plan: Plan): { line: Float64Array; split: Plan | null } => {
      const id = hash3(river, seq++, salt) * 1e6;
      const n = Math.max(4, Math.ceil(plan.length / t.step));
      const step = plan.length / n;
      const rows = new Float64Array((n + 1) * LP_FIELDS);
      const q = plan.from.clone();
      let h = plan.heading;
      let split: Plan | null = null;
      const share = hash3(river, 40 + seq, salt);
      const at0 = Math.round(n * (0.35 + 0.3 * share));
      const q2 = plan.q * (0.3 + 0.2 * hash3(river, 60 + seq, salt));
      let flow = plan.q;
      for (let i = 0; i <= n; i++) {
        const s = i / n;
        const w =
          channelWidth(flow) *
          (form === 'tidal' ? 1 + 1.6 * s * s : 1.05 + 0.25 * s) *
          (i === n ? 0.8 : 1);
        const k = i * LP_FIELDS;
        rows.set(row0, k);
        rows[k] = q.x;
        rows[k + 1] = q.y;
        rows[k + 2] = q.z;
        rows[k + LP.width] = Math.min(2 * t.estuaryHalf, w);
        rows[k + LP.surf] = rows[k + LP.step] = plan.level * (1 - s);
        rows[k + LP.depth] = bankfullDepth(flow) * (1 - 0.35 * s);
        rows[k + LP.left] = rows[k + LP.right] = 0.35 + 0.5 * (1 - s);
        rows[k + LP.floor] = rows[k + LP.floorRight] = 60;
        rows[k + LP.cut] = 0;
        rows[k + LP.wall] = 0.02;
        rows[k + LP.trough] = rows[k + LP.canyon] = rows[k + LP.terrace] = 0;
        rows[k + LP.levee] = 0.35 * (1 - s) + 0.1;
        rows[k + LP.braid] = 0;
        rows[k + LP.bar] = 0.3;
        rows[k + LP.station] = plan.station + i * step;
        rows[k + LP.type] = ChannelType.Distributary;
        rows[k + LP.white] = 0;
        rows[k + LP.speed] = 0.9 * (1 - 0.6 * s);
        rows[k + LP.qbf] = flow;
        if (i === at0 && plan.depth > 0 && flow > 25) {
          const side = hash3(river, 80 + seq, salt) < 0.5 ? -1 : 1;
          const to = aim(
            q,
            plan.goal + side * (0.45 + 0.35 * hash3(river, 100 + seq, salt)),
            plan.length * (1 - s) * (0.75 + 0.35 * hash3(river, 120 + seq, salt)),
          );
          if (to && Math.abs(to.goal - plan.goal) > 0.25) {
            split = {
              from: q.clone(),
              heading: h + side * 0.55,
              ...to,
              q: q2,
              level: rows[k + LP.surf]!,
              station: rows[k + LP.station]!,
              depth: plan.depth - 1,
            };
            flow -= q2;
          }
        }
        // The course swings about its goal, a few widths either way.
        const swing =
          1.1 * noise1((i * step) / (7 * w + 300), id, salt) +
          0.5 * noise1((i * step) / (3 * w + 120), id, salt ^ 0x5b1);
        const want = plan.goal + swing;
        h += (want - h) * Math.min(1, step / (2.2 * w + 120));
        const g = tangent(q);
        const u = g.clone().scale(exact.cos(h)).addScaled(g.clone().cross(q), exact.sin(h));
        q.copy(offset(q, u, step, R));
      }
      return { line: rows, split };
    };

    /**
     * How far an arm from `from` may run on goal `g`: to the sea and most of the way across it, or 0
     * where it would meet high ground first or no sea at all.
     */
    const room = (from: Vec3d, g: number, most: number): number => {
      const u = tangent(from);
      const way = u.clone().scale(exact.cos(g)).addScaled(u.clone().cross(from), exact.sin(g));
      let wet = 0;
      for (let s = 200; s <= 1.6 * most; s += 200) {
        const z = coast.heightAt(offset(from, way, s, R));
        if (z < -0.2) wet ||= s;
        else if (wet > 0 && s - wet > 600) return Math.min(most, wet + 0.6 * (s - wet));
        else if (z > 7 || s > 0.8 * most) return 0;
        // A creek or a pond on the way is no sea.
        else wet = 0;
      }
      return wet > 0 ? most : 0;
    };
    /** The goal nearest `g` that has room, turned toward the sea's by steps; null where none has. */
    const aim = (from: Vec3d, g: number, most: number): { goal: number; length: number } | null => {
      for (const f of [1, 0.8, 0.6, 0.4, 0.2]) {
        const goal = base + (g - base) * f;
        const length = room(from, goal, most);
        if (length > 0.35 * most) return { goal, length };
      }
      return null;
    };
    /** An arm up to where it last runs in the sea; null where it never does. */
    const inSea = (line: Float64Array): Float64Array | null => {
      let i = line.length / LP_FIELDS - 1;
      while (i > 3 && coast.heightAt(at(line, i, p)) > -0.1) i--;
      return i > 3 ? line.slice(0, (i + 1) * LP_FIELDS) : null;
    };
    const wide = form === "bird's-foot" ? 0.75 : form === 'lobed' ? 0.95 : 0.5;
    const plans: Plan[] = [];
    const trunk: Plan = {
      from: apex,
      heading: first,
      goal: base,
      q: qbf,
      length: reach * (form === "bird's-foot" ? 1.15 : 1),
      level,
      station: st(a),
      depth: form === 'cuspate' ? 0 : 2,
    };
    if (room(apex, base, trunk.length) < 0.5 * trunk.length) {
      // The sea's middle lies behind land: the arms take the open way nearest the river's own.
      let best = -Infinity;
      let open = base;
      for (let i = 0; i < 24; i++) {
        const g = (2 * Math.PI * i) / 24;
        const free = room(apex, g, trunk.length) / trunk.length;
        const score = free + 0.35 * exact.cos(g - first) + 0.25 * exact.cos(g - base);
        if (free > 0.3 && score > best) {
          best = score;
          open = g;
        }
      }
      if (best === -Infinity) return null;
      // The headings are compared as they are: the open way is taken within half a turn of `first`.
      base = first + exact.atan2(exact.sin(open - first), exact.cos(open - first));
      trunk.goal = base;
    }
    const own = aim(apex, base, trunk.length);
    if (own) trunk.length = own.length;
    const count =
      form === 'cuspate'
        ? 1
        : form === "bird's-foot"
          ? 2
          : 2 + Math.round(1.4 * hash3(river, 7, salt));
    let left = qbf;
    for (let i = 1; i < count + (form === 'cuspate' ? 0 : 1); i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const to = aim(
        apex,
        base + side * wide * (0.75 + 0.4 * hash3(river, 20 + i, salt)) * (i > 2 ? 0.45 : 1),
        reach * (0.72 + 0.2 * hash3(river, 30 + i, salt)),
      );
      if (!to || plans.some((o) => Math.abs(o.goal - to.goal) < 0.2)) continue;
      const q = left * (0.22 + 0.12 * hash3(river, 10 + i, salt));
      left -= q;
      plans.push({ ...trunk, heading: first + side * 0.6, ...to, q, depth: 1 });
    }
    trunk.q = left;
    const queue: Plan[] = [trunk, ...plans];
    const course = new Courses(apex, R);
    course.add(L.subarray(Math.max(0, a - 80) * LP_FIELDS, (a + 1) * LP_FIELDS));
    let main: Float64Array | null = null;
    while (queue.length > 0 && arms.length < 14) {
      const { line: drawn, split }: { line: Float64Array; split: Plan | null } = draw(
        queue.shift()!,
      );
      // An arm that comes upon an older one ends in it; any other ends in the sea.
      const met: Float64Array | null = main ? course.until(drawn) : drawn;
      const line: Float64Array | null = met === drawn ? inSea(drawn) : met;
      if (!line) {
        if (!main) return null;
        continue;
      }
      const end = line[line.length - LP_FIELDS + LP.station]!;
      if (split && split.length > t.leastArm && split.station < end)
        queue.push({ ...split, level: line[pointAt(line, split.station) * LP_FIELDS + LP.surf]! });
      course.add(line);
      if (!main) main = line;
      else arms.push(line);
      strips(line, form, r, reach, forms, R);
    }
    if (form === 'cuspate') cape(main!, mouth, seaAt, r, forms, R);

    // The river ends at its apex; its main arm carries it on.
    const body = L.subarray(0, a * LP_FIELDS);
    const joined = new Float64Array(body.length + main!.length);
    joined.set(body);
    joined.set(main!, body.length);
    for (const line of [joined, ...arms]) falls(line);
    return {
      line: joined,
      arms,
      forms,
      feature: {
        kind: 'delta',
        x: mouth.x,
        y: mouth.y,
        z: mouth.z,
        height: 0,
        river,
        size: r,
        width: L[o + LP.width]!,
        flood: qbf,
        form,
      },
    };
  };
  for (const share of t.apex) {
    const made = build(share);
    if (made) return made;
  }
  return none;
}

/** The courses of a delta drawn so far, on the plane at its apex. */
class Courses {
  private readonly east: Vec3d;
  private readonly north: Vec3d;
  private readonly lines: { x: Float64Array; y: Float64Array; level: Float64Array }[] = [];

  constructor(
    apex: Readonly<Vec3d>,
    private readonly radius: number,
  ) {
    this.north = tangent(apex);
    this.east = this.north.clone().cross(apex);
  }

  private flat(L: Float64Array): { x: Float64Array; y: Float64Array; level: Float64Array } {
    const n = L.length / LP_FIELDS;
    const out = { x: new Float64Array(n), y: new Float64Array(n), level: new Float64Array(n) };
    const p = new Vec3d();
    for (let i = 0; i < n; i++) {
      at(L, i, p);
      out.x[i] = p.dot(this.east) * this.radius;
      out.y[i] = p.dot(this.north) * this.radius;
      out.level[i] = L[i * LP_FIELDS + LP.surf]!;
    }
    return out;
  }

  add(L: Float64Array): void {
    this.lines.push(this.flat(L));
  }

  /**
   * `L` as far as the first course it crosses, falling to that one's level; null where little of it
   * is left or that one's water stands higher than it starts.
   */
  until(L: Float64Array): Float64Array | null {
    const { x, y } = this.flat(L);
    for (let i = 1; i + 1 < x.length; i++) {
      const [ax, ay] = [x[i]!, y[i]!];
      const [bx, by] = [x[i + 1]! - ax, y[i + 1]! - ay];
      let t = Infinity;
      let level = 0;
      for (const o of this.lines)
        for (let j = 0; j + 1 < o.x.length; j++) {
          const [cx, cy] = [o.x[j]! - ax, o.y[j]! - ay];
          const [dx, dy] = [o.x[j + 1]! - o.x[j]!, o.y[j + 1]! - o.y[j]!];
          const den = bx * dy - by * dx;
          if (den === 0) continue;
          const here = (cx * dy - cy * dx) / den;
          const there = (cx * by - cy * bx) / den;
          if (here < 0 || here > 1 || there < 0 || there > 1 || here >= t) continue;
          t = here;
          level = o.level[j]! + (o.level[j + 1]! - o.level[j]!) * there;
        }
      if (t === Infinity) continue;
      const first = L[LP.surf]!;
      const from = L[LP.station]!;
      const out = L.slice(0, (i + 2) * LP_FIELDS);
      const o = (i + 1) * LP_FIELDS;
      const p = between(at(L, i, new Vec3d()), at(L, i + 1, new Vec3d()), t);
      out[o] = p.x;
      out[o + 1] = p.y;
      out[o + 2] = p.z;
      const s = (out[o + LP.station] = out[o - LP_FIELDS + LP.station]! + t * exact.hypot(bx, by));
      if (level > first || s - from < MOUTH_TUNING.leastArm) return null;
      for (let q = 0; q < out.length; q += LP_FIELDS)
        out[q + LP.surf] = out[q + LP.step] =
          first + ((level - first) * (out[q + LP.station]! - from)) / (s - from);
      return out;
    }
    return L;
  }
}

/** Strips of land along an arm: wide where arms merge into a lobe, narrow on a bird's foot. */
function strips(
  line: Float64Array,
  form: DeltaForm,
  r: number,
  reach: number,
  out: WaterForm[],
  R: number,
): void {
  const m = line.length / LP_FIELDS;
  const total = line[(m - 1) * LP_FIELDS + LP.station]! - line[LP.station]!;
  const share = Math.min(1, total / reach);
  const pieces = Math.max(2, Math.min(7, Math.round(total / 700)));
  const width = (s: number, w: number) => {
    const own = 0.5 * w;
    if (form === "bird's-foot")
      return own + (0.12 * r * exact.pow(1 - s, 1.5) + 90 + 0.4 * w) * (0.6 + 0.4 * share);
    const lobe = form === 'cuspate' ? 0.16 : 0.2;
    return own + lobe * r * share * (1 - 0.65 * exact.pow(s, 3)) + 60;
  };
  // The land ends short of the arm, by its own half-width and more: the arm's mouth is open.
  const tip = width(1, line[(m - 1) * LP_FIELDS + LP.width]!);
  let last = m - 1;
  while (
    last > 2 &&
    line[(m - 1) * LP_FIELDS + LP.station]! - line[last * LP_FIELDS + LP.station]! < 1.25 * tip + 40
  )
    last--;
  for (let i = 0; i < pieces; i++) {
    const a = Math.round((i / pieces) * last) * LP_FIELDS;
    const b = Math.round(((i + 1) / pieces) * last) * LP_FIELDS;
    if (a === b) continue;
    const sa = (line[a + LP.station]! - line[LP.station]!) / total;
    const sb = (line[b + LP.station]! - line[LP.station]!) / total;
    out.push({
      kind: 'strip',
      a: new Vec3d(line[a]!, line[a + 1]!, line[a + 2]!),
      b: new Vec3d(line[b]!, line[b + 1]!, line[b + 2]!),
      halfA: width(sa, line[a + LP.width]!),
      halfB: width(sb, line[b + LP.width]!),
      levelA: line[a + LP.surf]! + 0.55 + 0.35 * (1 - sa),
      levelB: line[b + LP.surf]! + 0.55 + 0.35 * (1 - sb),
      slope: 0.03,
      fertile: 1,
    });
  }
  void R;
}

/** A cuspate delta's cape: land that narrows from the old coast to the arm's end, hollow-sided. */
function cape(
  main: Float64Array,
  mouth: Vec3d,
  sea: Vec3d,
  r: number,
  out: WaterForm[],
  R: number,
): void {
  const tip = main.length - LP_FIELDS;
  const end = new Vec3d(main[tip]!, main[tip + 1]!, main[tip + 2]!);
  const pieces = 6;
  const foot = offset(mouth, sea, -0.15 * r, R);
  const half = (s: number) => 1.15 * r * exact.pow(1 - s, 2.1) + 70;
  for (let i = 0; i < pieces; i++) {
    const a = i / pieces;
    const b = (i + 1) / pieces;
    out.push({
      kind: 'strip',
      a: between(foot, end, a * 0.93),
      b: between(foot, end, b * 0.93),
      halfA: half(a),
      halfB: half(b),
      levelA: 1.3,
      levelB: 1.2,
      slope: 0.035,
      fertile: 0.4,
    });
  }
}

/** A drowned valley: the river widens toward the sea over the reach the tide enters. */
function estuary(
  L: Float64Array,
  c: number,
  tide: number,
  qbf: number,
  mouth: Vec3d,
  river: number,
): Mouth {
  const t = MOUTH_TUNING;
  const m = L.length / LP_FIELDS;
  const line = Float64Array.from(L);
  const end = L[c * LP_FIELDS + LP.station]!;
  const length = Math.min(t.estuary[1], t.estuary[0] * (0.6 + tide));
  const high = 0.6 + 0.5 * tide;
  const most =
    t.estuaryWiden[0] + (t.estuaryWiden[1] - t.estuaryWiden[0]) * smoothstep(0.5, 4, tide);
  let from = c;
  while (
    from > 1 &&
    end - L[(from - 1) * LP_FIELDS + LP.station]! < length &&
    L[(from - 1) * LP_FIELDS + LP.surf]! < high &&
    (L[(from - 1) * LP_FIELDS + LP.type]! & EX_FLAGS.drowned) === 0
  )
    from--;
  const s0 = L[from * LP_FIELDS + LP.station]!;
  const run = Math.max(1, end - s0);
  if (run < 400) return { line: L, arms: [], forms: [], feature: null };
  let widest = 0;
  for (let i = from; i < m; i++) {
    const o = i * LP_FIELDS;
    const x = Math.min(1, (L[o + LP.station]! - s0) / run);
    const w = Math.min(2 * t.estuaryHalf, L[o + LP.width]! * (1 + (most - 1) * exact.pow(x, 1.6)));
    line[o + LP.width] = Math.max(w, L[o + LP.width]!);
    widest = Math.max(widest, line[o + LP.width]!);
    line[o + LP.depth] = L[o + LP.depth]! * (1 + 0.25 * x);
    // Sandbanks where the tide is strong.
    if (tide > 2.2) {
      line[o + LP.braid] = Math.max(L[o + LP.braid]!, 0.62 * smoothstep(0.15, 0.6, x));
      line[o + LP.bar] = -0.15;
    }
    line[o + LP.levee] = L[o + LP.levee]! * (1 - x);
  }
  return {
    line,
    arms: [],
    forms: [],
    feature: {
      kind: 'estuary',
      x: mouth.x,
      y: mouth.y,
      z: mouth.z,
      height: 0,
      river,
      size: run,
      width: widest,
      flood: qbf,
      form: tide > 2.2 ? 'tidal' : 'drowned valley',
    },
  };
}

function falls(L: Float64Array): void {
  let prev = Infinity;
  for (let o = 0; o < L.length; o += LP_FIELDS) {
    prev = Math.min(prev, L[o + LP.surf]!);
    L[o + LP.surf] = L[o + LP.step] = prev;
  }
}

function pointAt(L: Float64Array, s: number): number {
  let i = L.length / LP_FIELDS - 1;
  while (i > 0 && L[i * LP_FIELDS + LP.station]! > s) i--;
  return i;
}

/** The unit tangent to the north at `d`. */
function tangent(d: Readonly<Vec3d>): Vec3d {
  const e = new Vec3d(0, 1, 0).cross(d);
  if (e.length() < 1e-9) e.set(1, 0, 0);
  e.normalize();
  return new Vec3d(d.x, d.y, d.z).cross(e).normalize();
}

/** The unit tangent at `b` that leads on from `a`. */
function heading(a: Readonly<Vec3d>, b: Readonly<Vec3d>): Vec3d {
  return transport(new Vec3d(b.x - a.x, b.y - a.y, b.z - a.z), b);
}

function transport(v: Readonly<Vec3d>, d: Readonly<Vec3d>): Vec3d {
  const u = new Vec3d(v.x, v.y, v.z);
  u.addScaled(d, -u.dot(d));
  const l = u.length();
  return l > 1e-15 ? u.scale(1 / l) : tangent(d);
}

function offset(d: Readonly<Vec3d>, u: Readonly<Vec3d>, m: number, R: number): Vec3d {
  const a = m / R;
  return new Vec3d(d.x, d.y, d.z).scale(exact.cos(a)).addScaled(u, exact.sin(a)).normalize();
}

function between(a: Readonly<Vec3d>, b: Readonly<Vec3d>, t: number): Vec3d {
  return new Vec3d(a.x, a.y, a.z)
    .scale(1 - t)
    .addScaled(b, t)
    .normalize();
}

/** The way to open water: the river's course, turned to where the sea floor falls. */
function seaward(before: Vec3d, mouth: Vec3d, coast: Coast, R: number): Vec3d {
  const course = heading(before, mouth);
  const n = tangent(mouth);
  const e = n.clone().cross(mouth);
  const sum = course.clone().scale(1.2);
  for (let i = 0; i < 16; i++) {
    const a = (2 * Math.PI * i) / 16;
    const u = n.clone().scale(exact.cos(a)).addScaled(e, exact.sin(a));
    let open = 0;
    for (const x of [1500, 3000, 5000, 8000])
      if (coast.heightAt(offset(mouth, u, x, R)) < 0) open += 0.25;
    sum.addScaled(u, 0.35 * open);
  }
  return transport(sum, mouth);
}
