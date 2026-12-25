/**
 * What a shape leaves in the air that no weapon draws (WP-2.170), in the bands of the traces'
 * (`ribbons.ts`), so it adds no draw and no shader:
 *
 * - **Tusks** (`TuskMarks`): the boar's mark on whoever it hit. Two strokes that begin low before
 *   the struck one, dig in as they part, and curve up to two points. From before they are a boar's
 *   two tusks, from the side one hook that comes up from below. They go with the struck one, and
 *   are never smaller than it is: a small boar's would be hidden behind it, where its player looks
 *   from.
 * - **A charge** (`ChargeStreaks`, D-1070): a few thin lines behind the body, as long as the way it
 *   made in the last moment. They say which way it came and that it was no run.
 *
 * Places are kept planet-centered and in float64, and laid against the traces' own anchor (Rule 4).
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { ChargeTrace, TraceColors, TuskTrace } from '../../game/combat';
import type { Ribbons } from './ribbons';
import type { TraceBody } from './styleTraces';

/** Marks and charges there may be at once; the oldest gives way. */
const MARKS = 8;
const CHARGES = 6;
/** Places along a tusk, close together or its core jogs as it narrows; and the most a charge remembers. */
const ALONG = 48;
const PLACES = 40;
/** The bodies the tables' lengths are for (m). */
const BODY = 1.8;

interface Tusks {
  look: TuskTrace | null;
  colors: TraceColors | null;
  at: number;
  /** Whom it is on, where its feet were last, and the mark's middle from there. */
  on: string;
  feet: Vec3d;
  off: Vec3d;
  /** Toward the striker, to the side, and up. */
  front: Vec3d;
  side: Vec3d;
  up: Vec3d;
  size: number;
}

export class TuskMarks {
  private readonly marks = Array.from({ length: MARKS }, (): Tusks => ({
    look: null,
    colors: null,
    at: 0,
    on: '',
    feet: new Vec3d(),
    off: new Vec3d(),
    front: new Vec3d(),
    side: new Vec3d(),
    up: new Vec3d(),
    size: 1,
  }));
  private readonly mid = new Vec3d();

  get busy(): boolean {
    return this.marks.some((m) => m.look !== null);
  }

  /** How many are seen. */
  get count(): number {
    return this.marks.filter((m) => m.look !== null).length;
  }

  clear(): void {
    for (const m of this.marks) m.look = null;
  }

  /** On `id`, whose body is `on`, struck by `from`, at `now` (s). */
  strike(
    look: TuskTrace,
    colors: TraceColors,
    id: string,
    on: TraceBody,
    from: TraceBody | null,
    now: number,
  ): void {
    const m = this.marks.find((x) => x.look === null) ?? this.marks[0];
    const { up, front, side, off } = m;
    up.copy(on.up);
    front.set(1, 0, 0);
    if (from) front.copy(from.feet).sub(on.feet);
    front.addScaled(up, -front.dot(up));
    if (front.length() < 1e-6) front.set(up.y, -up.x, 0).addScaled(up, 0);
    front.normalize();
    side.copy(up).cross(front);
    m.look = look;
    m.colors = colors;
    m.at = now;
    m.on = id;
    m.feet.copy(on.feet);
    m.size = Math.max(on.height, from?.height ?? 0) / BODY;
    // At the breast of the struck one, or as high as a small boar gets with its snout.
    const high = Math.min(look.height * on.height, 0.62 * (from ?? on).height);
    off
      .copy(up)
      .scale(high)
      .addScaled(front, on.radius + 0.1);
  }

  /** Lays each against the struck one where it is drawn by `now`; one that is gone leaves it there. */
  lay(
    ribbons: Ribbons,
    anchor: Readonly<Vec3d>,
    now: number,
    bodyOf: (id: string) => TraceBody | null,
  ): void {
    for (const m of this.marks) {
      const { look, colors } = m;
      if (!look || !colors) continue;
      const since = now - m.at;
      if (since >= look.life) {
        m.look = null;
        continue;
      }
      const body = bodyOf(m.on);
      if (body) m.feet.copy(body.feet);
      const mid = this.mid.copy(m.feet).add(m.off);
      const torn = Math.min(1, since / look.tear + 0.35);
      const old = since / look.life;
      for (const way of [-1, 1]) {
        ribbons.band(colors, way * 3.1);
        for (let i = 0; i <= ALONG; i++) {
          const v = (torn * i) / ALONG;
          const [f, s, u] = tusk(v);
          const [f1, s1, u1] = tusk(v + 0.01);
          const [k, wide, tall] = [m.size, m.size * look.apart * way, m.size * look.rise];
          const { front: a, side: b, up: c } = m;
          const at = (x: 'x' | 'y' | 'z', p: number, q: number, r: number) =>
            a[x] * p * k * look.deep + b[x] * q * wide + c[x] * r * tall;
          // Thick where it comes out of the lip, and a point.
          const thick = Math.min(1, 0.45 + 5 * v) * (1 - (v / torn) ** 3) ** 0.8;
          ribbons.line(
            mid.x - anchor.x + at('x', f, s, u),
            mid.y - anchor.y + at('y', f, s, u),
            mid.z - anchor.z + at('z', f, s, u),
            at('x', f1 - f, s1 - s, u1 - u),
            at('y', f1 - f, s1 - s, u1 - u),
            at('z', f1 - f, s1 - s, u1 - u),
            (look.line / 2) * m.size * thick,
            0.1 + 0.9 * old * old,
            v,
            1,
          );
        }
      }
    }
  }
}

/** A tusk's own shape at `v` of its way: toward the striker, out to its side, and up. */
function tusk(v: number): [number, number, number] {
  const w = Math.PI * 0.72 * v;
  return [1 - 1.35 * Math.sin((Math.PI / 2) * v), 0.25 + Math.sin(w), v ** 1.7 * 1.5 - 0.5];
}

interface Charge {
  id: string | null;
  look: ChargeTrace | null;
  /** When it ended by the rules; open while it goes on. */
  until: number;
  /** Where its feet were and when, the newest last. */
  readonly at: { feet: Vec3d; time: number }[];
  up: Vec3d;
  side: Vec3d;
  radius: number;
  height: number;
}

export class ChargeStreaks {
  private readonly charges = Array.from({ length: CHARGES }, (): Charge => ({
    id: null,
    look: null,
    until: Infinity,
    at: [],
    up: new Vec3d(),
    side: new Vec3d(),
    radius: 0,
    height: 0,
  }));
  private readonly ahead = new Vec3d();

  get busy(): boolean {
    return this.charges.some((c) => c.id !== null);
  }

  clear(): void {
    for (const c of this.charges) c.id = null;
  }

  begin(id: string, look: ChargeTrace): void {
    const c = this.charges.find((x) => x.id === id || x.id === null) ?? this.charges[0];
    c.id = id;
    c.look = look;
    c.until = Infinity;
    c.at.length = 0;
  }

  end(id: string, now: number): void {
    for (const c of this.charges) if (c.id === id) c.until = Math.min(c.until, now);
  }

  /** Follows every charger to where it is drawn by `now`, and lays what is behind it. */
  lay(
    ribbons: Ribbons,
    anchor: Readonly<Vec3d>,
    now: number,
    bodyOf: (id: string) => TraceBody | null,
  ): void {
    for (const c of this.charges) {
      const { look } = c;
      if (c.id === null || !look) continue;
      const body = bodyOf(c.id);
      if (!body || now > c.until + look.life) {
        c.id = null;
        continue;
      }
      const last = c.at.at(-1);
      // The body is drawn up to a step behind its rules, so it is still under way a moment later.
      const moves = !last || last.feet.distanceTo(body.feet) > 0.02;
      if (moves && now <= c.until + 0.05) {
        if (last) this.ahead.copy(body.feet).sub(last.feet).normalize();
        const place = c.at.length >= PLACES ? c.at.shift()! : { feet: new Vec3d(), time: 0 };
        place.feet.copy(body.feet);
        place.time = now;
        c.at.push(place);
        c.up.copy(body.up);
        if (last) c.side.copy(body.up).cross(this.ahead);
        ({ radius: c.radius, height: c.height } = body);
      }
      if (c.at.length < 3) continue;
      this.lines(ribbons, anchor, now, c, look);
    }
  }

  private lines(
    ribbons: Ribbons,
    anchor: Readonly<Vec3d>,
    now: number,
    c: Charge,
    look: ChargeTrace,
  ): void {
    const { at, up, side } = c;
    const size = c.height / BODY;
    look.lines.forEach(([out, high, life], n) => {
      const first = at.findIndex((p) => now - p.time < life);
      if (first < 0 || at.length - first < 3) return;
      ribbons.band(look.colors, n * 4.7);
      const s = out * c.radius;
      const h = high * c.height;
      const long = at.length - 1 - first;
      let along = 0;
      for (let i = first; i < at.length; i++) {
        const p = at[i].feet;
        const q = at[Math.max(first, i - 1)].feet;
        const r = at[Math.min(at.length - 1, i + 1)].feet;
        along += p.distanceTo(q);
        const u = (i - first) / long;
        ribbons.line(
          p.x - anchor.x + side.x * s + up.x * h,
          p.y - anchor.y + side.y * s + up.y * h,
          p.z - anchor.z + side.z * s + up.z * h,
          r.x - q.x,
          r.y - q.y,
          r.z - q.z,
          // From nothing at its end to its thickest shortly behind the body, and closed there.
          (look.line / 2) * size * u ** 0.7 * Math.min(1, 6 * (1 - u) + 0.15),
          0.25 + 0.7 * ((now - at[i].time) / life),
          along,
          look.dense,
        );
      }
    });
  }
}
