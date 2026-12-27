/**
 * What a spell leaves in the air (WP-2.206), in the bands and motes of the traces' (`ribbons.ts`,
 * `motes.ts`), so it adds no draw and no shader:
 *
 * - **A cast.** A ring before the caster's hands, turned to its target, that closes as the cast goes
 *   on: whole, the spell is let go. Motes drift in to its middle. One broken off scatters.
 * - **A cast on oneself** (WP-2.213) has its ring level about the body in place of that.
 * - **A spell let go.** A streak from the ring to the target's breast, and a flash there. A
 *   draining one has a second streak, back to the caster.
 *
 * Places are kept planet-centered and in float64, and laid against the traces' own anchor (Rule 4).
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { TraceColors } from '../../game/combat';
import type { Motes } from './motes';
import type { Ribbons } from './ribbons';
import type { TraceBody } from './styleTraces';

const LOOK = {
  /** The ring: its middle, as a share of the height and before the body's side (m), its radius and line (m). */
  height: 0.72,
  before: 0.2,
  /** About the caster itself: its height, and how far outside the body (m). */
  own: { height: 0.5, off: 0.28 },
  radius: 0.34,
  line: 0.09,
  /** Motes a second while a cast goes on. */
  motes: 26,
  /** A streak: how fast it goes (m/s), the most it takes (s), how long it is seen after, its line (m). */
  speed: 110,
  most: 0.22,
  life: 0.22,
  width: 0.2,
} as const;
const CASTS = 6;
const STREAKS = 8;
const AROUND = 40;
const ALONG = 16;

interface Casting {
  id: string | null;
  target: string;
  colors: TraceColors;
  from: number;
  until: number;
  shed: number;
}

interface Streak {
  colors: TraceColors | null;
  from: Vec3d;
  to: Vec3d;
  at: number;
  lands: number;
}

type BodyOf = (id: string) => TraceBody | null;

export class SpellTraces {
  private readonly casts = Array.from({ length: CASTS }, (): Casting => ({
    id: null,
    target: '',
    colors: { core: '', body: '', rim: '' },
    from: 0,
    until: 0,
    shed: 0,
  }));
  private readonly streaks = Array.from({ length: STREAKS }, (): Streak => ({
    colors: null,
    from: new Vec3d(),
    to: new Vec3d(),
    at: 0,
    lands: 0,
  }));
  private readonly mid = new Vec3d();
  private readonly way = new Vec3d();
  private readonly side = new Vec3d();
  private readonly end = new Vec3d();
  private radius: number = LOOK.radius;

  constructor(
    private readonly motes: Motes,
    private readonly roll: () => number,
  ) {}

  get busy(): boolean {
    return this.casts.some((c) => c.id !== null) || this.streaks.some((s) => s.colors !== null);
  }

  /** How many casts are drawn. */
  get casting(): number {
    return this.casts.filter((c) => c.id !== null).length;
  }

  clear(): void {
    for (const c of this.casts) c.id = null;
    for (const s of this.streaks) s.colors = null;
  }

  begin(id: string, target: string, colors: TraceColors, from: number, until: number): void {
    const c = this.casts.find((x) => x.id === id || x.id === null) ?? this.casts[0];
    Object.assign(c, { id, target, colors, from, until, shed: 0 });
  }

  /** A cast is over; one broken off scatters. */
  finish(id: string, broken: boolean, anchor: Readonly<Vec3d>, now: number, bodyOf: BodyOf): void {
    const c = this.casts.find((x) => x.id === id);
    if (!c) return;
    c.id = null;
    if (!broken || !this.ring(id, c.target, bodyOf)) return;
    const m = this.mid.sub(anchor);
    for (let i = 0; i < 12; i++) {
      const v = () => (this.roll() - 0.5) * 3.2;
      this.motes.add('mote', c.colors, now, 0.45, m.x, m.y, m.z, v(), v(), v(), 0.05);
    }
  }

  /** A streak from one body to another, from `at` on; when it is there (s). */
  streak(by: string, on: string, colors: TraceColors, at: number, bodyOf: BodyOf): number {
    if (!this.ring(by, on, bodyOf)) return at;
    const s = this.streaks.find((x) => x.colors === null) ?? this.streaks[0];
    const struck = bodyOf(on)!;
    s.colors = colors;
    s.from.copy(this.mid);
    s.to.copy(struck.feet).addScaled(struck.up, 0.62 * struck.height);
    s.at = at;
    s.lands = at + Math.min(LOOK.most, s.from.distanceTo(s.to) / LOOK.speed);
    return s.lands;
  }

  lay(ribbons: Ribbons, anchor: Readonly<Vec3d>, now: number, bodyOf: BodyOf): void {
    for (const c of this.casts) {
      if (c.id === null) continue;
      if (now > c.until + 0.5 || !this.ring(c.id, c.target, bodyOf)) {
        c.id = null;
        continue;
      }
      this.layRing(ribbons, anchor, now, c);
    }
    for (const s of this.streaks) {
      if (!s.colors || now < s.at) continue;
      if (now > s.lands + LOOK.life) s.colors = null;
      else this.layStreak(ribbons, anchor, now, s, s.colors);
    }
  }

  /** Where the ring of one that casts at another is: `mid`, and the way it is turned. */
  private ring(id: string, target: string, bodyOf: BodyOf): boolean {
    const body = bodyOf(id);
    if (!body) return false;
    const { mid, way, side } = this;
    this.radius = LOOK.radius;
    if (id === target) {
      const { up } = body;
      this.radius = body.radius + LOOK.own.off;
      mid.copy(body.feet).addScaled(up, LOOK.own.height * body.height);
      way.copy(up);
      side.set(up.y, up.z, up.x).cross(up).normalize();
      return true;
    }
    mid.copy(body.feet).addScaled(body.up, LOOK.height * body.height);
    const other = bodyOf(target);
    if (!other) return false;
    way
      .copy(other.feet)
      .addScaled(other.up, 0.62 * other.height)
      .sub(mid);
    if (way.length() < 1e-3) return false;
    way.normalize();
    mid.addScaled(way, body.radius + LOOK.before);
    side.copy(body.up).cross(way).normalize();
    return true;
  }

  private layRing(ribbons: Ribbons, anchor: Readonly<Vec3d>, now: number, c: Casting): void {
    const { mid, way, side } = this;
    const up = this.end.copy(way).cross(side);
    const done = Math.min(1, Math.max(0, (now - c.from) / Math.max(1e-3, c.until - c.from)));
    const m = { x: mid.x - anchor.x, y: mid.y - anchor.y, z: mid.z - anchor.z };
    const r = this.radius * (0.8 + 0.2 * done);
    const n = Math.max(2, Math.ceil(AROUND * done));
    ribbons.band(c.colors, 2.3);
    for (let i = 0; i <= n; i++) {
      const a = 2 * Math.PI * done * (i / n);
      const [s, k] = [Math.sin(a), Math.cos(a)];
      const at = (x: 'x' | 'y' | 'z') => (side[x] * s + up[x] * k) * r;
      const to = (x: 'x' | 'y' | 'z') => side[x] * k - up[x] * s;
      ribbons.line(
        m.x + at('x'),
        m.y + at('y'),
        m.z + at('z'),
        to('x'),
        to('y'),
        to('z'),
        LOOK.line / 2,
        0.1,
        a * r,
        0.5 + 0.5 * done,
      );
    }
    for (const due = (now - c.from) * LOOK.motes; c.shed < due; c.shed++) {
      const a = 2 * Math.PI * this.roll();
      const [s, k] = [Math.sin(a) * 0.5, Math.cos(a) * 0.5];
      const [x, y, z] = [side.x * s + up.x * k, side.y * s + up.y * k, side.z * s + up.z * k];
      const v = -2.2;
      this.motes.add(
        'mote',
        c.colors,
        now,
        0.4,
        m.x + x,
        m.y + y,
        m.z + z,
        x * v,
        y * v,
        z * v,
        0.035,
      );
    }
  }

  private layStreak(
    ribbons: Ribbons,
    anchor: Readonly<Vec3d>,
    now: number,
    s: Streak,
    colors: TraceColors,
  ): void {
    const { way } = this;
    way.copy(s.to).sub(s.from);
    const head = Math.min(1, (now - s.at) / Math.max(1e-3, s.lands - s.at));
    const old = Math.max(0, (now - s.lands) / LOOK.life);
    ribbons.band(colors, 5.7);
    for (let i = 0; i <= ALONG; i++) {
      const u = (head * i) / ALONG;
      const thick = (0.25 + (0.75 * i) / ALONG) * (1 - 0.6 * old);
      ribbons.line(
        s.from.x + way.x * u - anchor.x,
        s.from.y + way.y * u - anchor.y,
        s.from.z + way.z * u - anchor.z,
        way.x,
        way.y,
        way.z,
        (LOOK.width / 2) * thick,
        Math.min(1, 0.05 + old + 0.3 * (1 - i / ALONG)),
        u * 3,
        1,
      );
    }
  }
}
