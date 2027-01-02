/**
 * Plants that give way (WP-2.228b): who passes near the camera, and how far a plant bends from
 * them. Three-free: the state and the bend's CPU twin; the vertex stage's side is `passerBend.ts`.
 *
 * - **Who.** `WorldScene.passers` takes at most `PASSERS.most` figures, the nearest within
 *   `PASSERS.range` m of the eye: those a host hands to `set`, or by default the figures of the
 *   scene's `entities` and the chase camera's target. One that comes or goes fades in and out.
 * - **The reach.** A figure of radius r presses plants fully within r of its axis, over its height,
 *   and less out to its reach (`reachOf`), some 1.3 m for a walker. Each point of a plant asks for
 *   itself, so the fronds of one fern part to either side.
 * - **The return.** A passer has a wake: a lagging point follows it in `PASSERS.lag` s, and the reach
 *   narrows from the figure to nothing there, as a cone does. At a walk the cone lies inside the
 *   figure's own reach, and plants rise as it leaves them; at a run they rise over about the lag.
 *   Standing still the wake runs out and nothing moves any more: no clock is in the bend.
 * - **The bend** turns a plant's point about its foot, away from the passer and a little down, the
 *   more the farther from the foot, so that stalks and fronds keep their lengths. Right under a
 *   passer, where no way is "away", plants lie down the way it walked.
 * - **Trees' low boughs** (WP-2.228c, `swungPoint`) turn about their trunk, at their own height, by how
 *   far out on them a point is, and what hangs beyond the place where they are met goes along.
 */
import { Vec3d } from '../../../core/vec3d';

/** Tuning values, for the look. */
export const PASSERS = {
  /** Figures at once, and how far from the eye one may stand (m). */
  most: 8,
  range: 40,
  /** The reach: the radius times `reach[0]` and `reach[1]` m more. */
  reach: [1.3, 0.8],
  /** The wake's lag (s). */
  lag: 0.7,
  /** How long a figure takes to come and go (s). */
  fade: 0.35,
  /** How far ahead of the passer, of its radius, plants under it are pressed from. */
  ahead: 0.15,
  /**
   * "Away" is from the wake's line where it is longer than the reach over the first, from the figure
   * alone where it is shorter than the reach over the second.
   */
  line: [0.5, 1.5],
  /** Where "away" turns over, it does over this distance (m). */
  soft: 0.1,
  /** The tangent of a plant's most bend at its tip, and the most its tip is moved (m). */
  tan: 1.5,
  shift: 0.8,
  /** The share of the push that goes down. */
  down: 0.5,
  /** How much shorter a frond is that points at the passer: it is shoved home and arches. */
  fold: 0.35,
  /** How much of its height a frond that leans toward the ground keeps. */
  clear: 0.2,
  /** What a stalk shortens by with the tangent's square, so that its bow is as long as it was. */
  bow: 0.03,
  /** Over the figure's head (m) the push ends; under its feet it ends over this (m), as it jumps. */
  over: 0.4,
  under: [-1.1, -0.5],
} as const;

/** How the low boughs of a tree give way (WP-2.228c): tuning values, for the look. */
export const LIMBS = {
  /** How far from the trunk's middle (m) a bough begins to give, and where it does wholly. */
  give: [0.15, 0.8],
  /** The most a point of it is moved, and the tangent of its most turn. */
  shift: 0.75,
  tan: 1.5,
  /** How much of the push shoves home a bough that points at the figure. */
  fold: 0.7,
  /** The share of the push that goes down, wholly from this height over the tree's foot (m) on. */
  down: 0.3,
  low: 1,
  /**
   * A bough goes as a whole: what hangs beyond the place where it is met goes along with it, as far
   * as the first (m), and what is between there and the trunk by its share, as far as the second.
   */
  trail: 1.2,
  lead: 0.7,
  /**
   * A bough across the way is carried on until the figure is this far past the place where it hung
   * (radii), then let go: behind the figure only this share of the push is left.
   */
  past: 0.6,
  behind: 0.7,
  /** Wood gives less from the first radius on (m), and none at the second: trunks and limbs. */
  girth: [0.03, 0.08],
} as const;

/** One who passes. */
export interface Passer {
  /** Who it is, the same from frame to frame; by default its place in the list. */
  id?: unknown;
  /** The feet, planet-centered (m). */
  feet: Readonly<Vec3d>;
  /** The body's radius and height (m). */
  radius: number;
  height: number;
  /** 0..1, 1 by default. */
  strength?: number;
}

/** Grass, and the flowers in it, give way from the first height (m) on, and wholly at the second. */
export const TALL_GRASS = [0.14, 0.34] as const;

/** How far from its axis a figure moves plants (m). */
export const reachOf = (radius: number): number => radius * PASSERS.reach[0] + PASSERS.reach[1];

/** Floats a passer: feet (3, camera-relative), reach; wake (3), strength; the way it goes (3), height. */
export const PASSER_FLOATS = 12;

interface Slot {
  live: boolean;
  id: unknown;
  /** Chosen this frame. */
  here: boolean;
  feet: Vec3d;
  /** The wake's end, planet-centered. */
  wake: Vec3d;
  way: Vec3d;
  radius: number;
  height: number;
  strength: number;
  /** How far it has come in (0..1). */
  level: number;
}

const NOBODY: readonly Passer[] = [];

/** The passers of a view, kept from frame to frame. */
export class Passers {
  /** Off: no plant bends, and the shaders skip it. */
  enabled = true;
  /** How many bend plants now. */
  count = 0;
  /** `PASSER_FLOATS` for each of them. */
  readonly data = new Float32Array(PASSERS.most * PASSER_FLOATS);
  /** A sphere round all they reach, camera-relative: its middle and its radius (m; 0 nobody). */
  readonly near = { x: 0, y: 0, z: 0, radius: 0 };
  private given: readonly Passer[] | null = null;
  private readonly slots: Slot[] = Array.from({ length: PASSERS.most }, () => ({
    live: false,
    id: null,
    here: false,
    feet: new Vec3d(),
    wake: new Vec3d(),
    way: new Vec3d(),
    radius: 0,
    height: 0,
    strength: 0,
    level: 0,
  }));
  private readonly chosen: { p: Passer; id: unknown; away: number }[] = [];
  private readonly step = new Vec3d();

  /** @param byDefault The figures while the host has given none. */
  constructor(private readonly byDefault: () => readonly Passer[] = () => NOBODY) {}

  /**
   * Who passes, until the next call; null goes back to the default. The list is read each frame, so a
   * host may keep one and move its figures' feet.
   */
  set(figures: readonly Passer[] | null): void {
    this.given = figures;
  }

  /** Once a frame, when the figures stand where they are drawn; `dt` in real seconds (0 paused). */
  update(eye: Readonly<Vec3d>, dt: number): void {
    if (!this.enabled) {
      for (const s of this.slots) s.live = false;
      this.count = 0;
      this.near.radius = 0;
      return;
    }
    const anew = this.slots.every((s) => !s.live);
    this.choose(eye);
    for (const s of this.slots) s.here = false;
    for (const c of this.chosen) {
      let s = this.slots.find((x) => x.live && x.id === c.id);
      if (!s) {
        // One that finds no room waits for a slot to fade out.
        if (!(s = this.slots.find((x) => !x.live))) continue;
        s.live = true;
        s.id = c.id;
        s.level = anew ? 1 : 0;
        s.feet.copy(c.p.feet);
        s.wake.copy(c.p.feet);
        // It has not walked yet: as if it came from the eye.
        s.way.copy(c.p.feet).sub(eye);
        level(s.way, s.feet);
        if (s.way.length() > 1e-6) s.way.normalize();
      }
      s.here = true;
      this.move(s, c.p, dt);
    }
    let n = 0;
    for (const s of this.slots) {
      if (!s.live) continue;
      s.level = Math.min(1, Math.max(0, s.level + ((s.here ? 1 : -1) * dt) / PASSERS.fade));
      if (!s.here && s.level === 0) {
        s.live = false;
        s.id = null;
        continue;
      }
      this.write(n++, s, eye);
    }
    this.count = n;
    this.surround();
  }

  /** The nearest figures; one that has a slot holds it against another a little nearer. */
  private choose(eye: Readonly<Vec3d>): void {
    const list = this.given ?? this.byDefault();
    this.chosen.length = 0;
    list.forEach((p, k) => {
      const away = p.feet.distanceTo(eye);
      const id = p.id ?? k;
      if (away > PASSERS.range || (p.strength ?? 1) <= 0) return;
      const held = this.slots.some((s) => s.live && s.id === id);
      this.chosen.push({ p, id, away: held ? away - 2 : away });
    });
    if (this.chosen.length <= PASSERS.most) return;
    this.chosen.sort((a, b) => a.away - b.away);
    this.chosen.length = PASSERS.most;
  }

  private move(s: Slot, p: Passer, dt: number): void {
    const d = this.step.copy(p.feet).sub(s.feet);
    const gone = d.length();
    s.feet.copy(p.feet);
    s.radius = p.radius;
    s.height = p.height;
    s.strength = Math.min(1, p.strength ?? 1);
    // Set down elsewhere: no wake across the land between.
    if (gone > 2 + 40 * dt) {
      s.wake.copy(s.feet);
      return;
    }
    if (dt <= 0) return;
    const k = 1 - Math.exp(-dt / PASSERS.lag);
    s.wake.scale(1 - k).addScaled(s.feet, k);
    level(d, s.feet);
    const speed = d.length() / dt;
    if (speed < 0.1) return;
    const turn = 1 - Math.exp(-6 * dt * Math.min(1, speed / 1.5));
    s.way.scale(1 - turn).addScaled(d, turn / (speed * dt));
  }

  private write(n: number, s: Slot, eye: Readonly<Vec3d>): void {
    const { data } = this;
    const o = n * PASSER_FLOATS;
    const wake = level(this.step.copy(s.wake).sub(s.feet), s.feet);
    const ahead = s.radius * PASSERS.ahead;
    data[o] = s.feet.x - eye.x;
    data[o + 1] = s.feet.y - eye.y;
    data[o + 2] = s.feet.z - eye.z;
    data[o + 3] = reachOf(s.radius);
    data[o + 4] = wake.x;
    data[o + 5] = wake.y;
    data[o + 6] = wake.z;
    data[o + 7] = s.strength * smooth(s.level);
    data[o + 8] = s.way.x * ahead;
    data[o + 9] = s.way.y * ahead;
    data[o + 10] = s.way.z * ahead;
    data[o + 11] = s.height;
  }

  /** The sphere round the feet, with each one's reach, wake and height. */
  private surround(): void {
    const { near, data, count } = this;
    near.x = near.y = near.z = near.radius = 0;
    for (let i = 0; i < count; i++) {
      near.x += data[i * PASSER_FLOATS]! / count;
      near.y += data[i * PASSER_FLOATS + 1]! / count;
      near.z += data[i * PASSER_FLOATS + 2]! / count;
    }
    for (let i = 0; i < count; i++) {
      const o = i * PASSER_FLOATS;
      const off = Math.hypot(data[o]! - near.x, data[o + 1]! - near.y, data[o + 2]! - near.z);
      const own =
        data[o + 3]! + Math.hypot(data[o + 4]!, data[o + 5]!, data[o + 6]!) + data[o + 11]!;
      near.radius = Math.max(near.radius, off + own);
    }
  }
}

/** Takes from `v` its part along the up at `at`. */
function level(v: Vec3d, at: Readonly<Vec3d>): Vec3d {
  const r2 = at.dot(at);
  return r2 > 0 ? v.addScaled(at, -v.dot(at) / r2) : v;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const step = (a: number, b: number, x: number): number =>
  smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));

type P3 = readonly [number, number, number];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sum = (a: P3, b: P3, k: number): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** How a tree stands, for `swungPoint` and `swungNode`. */
export interface Rooted<P, F> {
  /** Its foot, camera-relative (m), and its up (unit). */
  foot: P;
  up: P;
  /** How readily it gives there, beside what `LIMBS.give` says: 1 leaves, 0 thick wood. */
  flex: F;
}

/** How a plant stands, for `bentPoint` and `bentNode`. */
export interface Standing<P, F> {
  /** Its foot, camera-relative (m), and its up (unit). */
  foot: P;
  up: P;
  /** Its height as it is drawn (m). */
  height: F;
  /** How readily it bends there: 1 a frond, 0 a trunk. */
  flex: F;
}

/**
 * The push of the passers at a camera-relative point: across the ground, away from them (at most 1
 * long), and how hard it is (0..1). For a point of a `bough`, `rho` m out on it along `dir`, the place
 * is asked where the bough is met (`LIMBS.trail`, `lead`). `pushNode` has the same steps.
 */
export function pushAt(
  passers: Pick<Passers, 'count' | 'data'>,
  at: P3,
  up: P3,
  bough?: { dir: P3; rho: number },
): { away: P3; press: number } {
  const P = PASSERS;
  const v = (k: number): P3 => [passers.data[k]!, passers.data[k + 1]!, passers.data[k + 2]!];
  let away: P3 = [0, 0, 0];
  let press = 0;
  for (let i = 0; i < passers.count; i++) {
    const o = i * PASSER_FLOATS;
    let rel = sum(at, v(o), -1);
    let lever = 1;
    if (bough) {
      const { dir, rho } = bough;
      const back = Math.min(rho, LIMBS.trail, Math.max(-LIMBS.lead, dot(rel, dir)));
      rel = sum(rel, dir, -back);
      lever = (rho / (rho + Math.max(0, -back))) ** 2;
    }
    const reach = passers.data[o + 3]!;
    const rise = dot(rel, up);
    const h = sum(rel, up, -rise);
    // The nearest point of the wake's cone.
    const wake = v(o + 4);
    const long = Math.max(Math.hypot(...wake), 1e-4);
    const along = dot(h, wake) / long;
    const beside = Math.sqrt(Math.max(dot(h, h) - along * along, 0));
    const slope = reach / long;
    const s =
      slope < 1
        ? Math.min(
            long,
            Math.max(0, along - (beside * slope) / Math.sqrt(Math.max(1 - slope * slope, 1e-6))),
          )
        : 0;
    const e = Math.hypot(...sum(h, wake, -s / long)) + slope * s;
    if (e >= reach) continue;
    const core = Math.max((reach - P.reach[1]) / P.reach[0], 0);
    const height = passers.data[o + 11]!;
    let m =
      lever *
      passers.data[o + 7]! *
      (1 - step(core, reach, e)) *
      (1 - step(height, height + P.over, rise)) *
      step(P.under[0], P.under[1], rise);
    let way = v(o + 8);
    let out: P3;
    if (bough) {
      way = sum(way, bough.dir, -dot(way, bough.dir));
      out = sum(h, way, LIMBS.past / P.ahead);
      const before = dot(out, way) / Math.max(P.ahead * core * core, 1e-6);
      m *= LIMBS.behind + (1 - LIMBS.behind) * step(-0.5, 0.5, before);
    } else {
      const line = Math.min(long, Math.max(0, along)) * (1 - step(...P.line, slope));
      out = sum(sum(h, wake, -line / long), way, 1);
    }
    away = sum(away, out, m / Math.sqrt(dot(out, out) + P.soft ** 2));
    press += m;
  }
  return {
    away: sum([0, 0, 0], away, 1 / Math.max(1, Math.hypot(...away))),
    press: Math.min(press, 1),
  };
}

/** Where a plant's camera-relative point `at` goes: the twin of `bentNode`. */
export function bentPoint(
  passers: Pick<Passers, 'count' | 'data'>,
  at: P3,
  plant: Standing<P3, number>,
): P3 {
  const P = PASSERS;
  const { foot, up, height, flex } = plant;
  const { away, press } = pushAt(passers, at, up);
  if (press <= 0) return at;
  const arm = sum(at, foot, -1);
  const rho = Math.max(Math.hypot(...arm), 1e-4);
  const dir = sum([0, 0, 0], arm, 1 / rho);
  const push = sum(away, up, -P.down * press);
  const turned = sum(push, dir, -dot(push, dir));
  const s = Math.min(rho / Math.max(height, 1e-3), 1);
  const k = flex * s * (2 - s) * Math.min(P.tan, P.shift / rho);
  const t2 = dot(turned, turned) * k * k;
  const fold = 1 - (P.fold * Math.max(-dot(away, dir), 0) * k) / P.tan;
  const to = sum(
    [0, 0, 0],
    sum(dir, turned, k),
    (rho * fold) / (Math.sqrt(1 + t2) * (1 + P.bow * t2)),
  );
  // No frond goes into the ground.
  const was = dot(arm, up);
  const least = Math.min(was, was * P.clear);
  return sum(foot, sum(to, up, Math.max(least - dot(to, up), 0)), 1);
}

/** Where a camera-relative point `at` of a tree's bough goes: the twin of `swungNode`. */
export function swungPoint(
  passers: Pick<Passers, 'count' | 'data'>,
  at: P3,
  tree: Rooted<P3, number>,
): P3 {
  const L = LIMBS;
  const { foot, up } = tree;
  const from = sum(at, foot, -1);
  const high = dot(from, up);
  const arm = sum(from, up, -high);
  const rho = Math.max(Math.hypot(...arm), 1e-4);
  const dir = sum([0, 0, 0], arm, 1 / rho);
  const flex = tree.flex * step(...L.give, rho);
  const { away, press } = pushAt(passers, at, up, { dir, rho });
  if (press <= 0) return at;
  const along = dot(away, dir);
  const down = L.down * press * Math.min(1, Math.max(0, high / L.low));
  const turned = sum(sum(away, dir, -along), up, -down);
  const k = flex * Math.min(L.tan, L.shift / rho);
  const long = rho + Math.min(along, 0) * flex * Math.min(L.fold * L.shift, 0.5 * rho);
  const to = sum(dir, turned, k);
  const t2 = dot(turned, turned) * k * k;
  return sum(sum(foot, up, high), to, long / Math.sqrt(1 + t2));
}
