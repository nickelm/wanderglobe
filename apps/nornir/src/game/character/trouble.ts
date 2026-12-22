/**
 * The trouble log (WP-2.122, D-715): where the ground troubles a character, found while it is
 * played, so gameplay's finds reach the terrain packages as places to look at. After each step of
 * a `CharacterController` it looks for five things:
 *
 * - `stuck`: forward held for 3 s and under 0.5 m of ground covered, not in a fight;
 * - `slide`: a slide that starts on a road or a path;
 * - `block`: a move refused, though the ground ahead is drawn no steeper than it climbs;
 * - `fall`: the feet under the ground in no opening, on the way down through it;
 * - `lift`: a body found in the rock and lifted by over 0.5 m.
 *
 * One kind at one place is one entry with a count. Headless: what it asks of the world comes in
 * through `TroubleGround` (`troubleGround` over a `WorldQuery`), and the host turns entries into
 * the places of its review list (`bodyGoto` is the link that puts the body there).
 */
import { latLonToDirection, PLANET_RADIUS, Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldQuery } from '@nickelm/wanderglobe/query';
import { localFrame } from '@nickelm/wanderglobe/edits';
import type { CharacterController } from './controller';

export const TROUBLE_KINDS = ['stuck', 'slide', 'block', 'fall', 'lift'] as const;
export type TroubleKind = (typeof TROUBLE_KINDS)[number];

export const TROUBLE = {
  /** Forward held this long (s) for less than this (m) is stuck. */
  stuckTime: 3,
  stuckMove: 0.5,
  /** A lift over this is one to look at (m). */
  lift: 0.5,
  /** Refused for this long (s) before it counts as a block: a brush past a corner is none. */
  blockTime: 0.3,
  /** How far ahead the ground is read for a block (m): the controller's own probe. */
  ahead: 0.6,
  /** One kind within this of its last entry is the same place (m). */
  near: 10,
  /** The most entries kept. */
  most: 200,
} as const;

/** One thing found, where the body was and which way it faced. */
export interface Trouble {
  kind: TroubleKind;
  spot: Vec3d;
  /** Compass heading (rad) and the feet's height over the sea (m), as before the trouble. */
  heading: number;
  feet: number;
  /** World time (s) of the first, and how often it was met there. */
  time: number;
  count: number;
  /** What was measured, in a few words. */
  note: string;
}

/** What the log asks of the world. */
export interface TroubleGround {
  /** The road or path at `d`, null off every one. */
  road(d: Readonly<Vec3d>): string | null;
  /** The floor a body could stand on at `d` for feet at `feet` (m), null where it could not. */
  stand(d: Readonly<Vec3d>, feet: number): number | null;
  /** Whether `feet` over `d` are in the rock: no floor under them, no opening round them. */
  inRock(d: Readonly<Vec3d>, feet: number): boolean;
}

/** The log's questions answered by a `WorldQuery`, for the controller's body. */
export function troubleGround(query: WorldQuery, c: CharacterController): TroubleGround {
  return {
    road: (d) => query.surface(d)?.road ?? null,
    stand: (d, feet) => {
      const t = c.tuning;
      const shape = { height: t.bodyHeight, radius: t.radius, stand: t.maxSlope };
      const reach = feet + TROUBLE.ahead * t.maxSlope;
      const f = query.floorAt(d, feet, TROUBLE.ahead * t.maxSlope);
      if (!f || f.floor === -Infinity || f.floor > reach) return null;
      const w = query.walkable(d, shape, f.floor);
      return w?.ok ? w.floor : null;
    },
    inRock: (d, feet) => query.floorAt(d, feet, 0.01)?.floor === -Infinity,
  };
}

const ahead = new Vec3d();

export class TroubleLog {
  readonly entries: Trouble[] = [];
  /** Told of each new entry (not of a repeat at its place). */
  onNew: ((t: Trouble) => void) | null = null;
  private readonly from = new Vec3d();
  private held = 0;
  private refused = 0;
  private slid = false;
  private inside = false;
  /** The feet and the place after the step before, where a lift or a fall began. */
  private readonly before = new Vec3d();
  private feet = NaN;

  constructor(readonly ground: TroubleGround) {}

  /** Forgets what is under way (a body put elsewhere); the entries stay. */
  reset(): void {
    this.held = this.refused = 0;
    this.slid = this.inside = false;
    this.feet = NaN;
  }

  /** After a step of `dt` s: `time` is the world's clock, `inFight` leaves out the stuck rule. */
  watch(c: CharacterController, dt: number, time: number, inFight = false): void {
    const r = c.last;
    if (c.body.waiting) return this.reset();
    const put = (kind: TroubleKind, note: string, spot: Vec3d = c.spot, feet = c.height) =>
      this.add({ kind, spot: spot.clone(), heading: c.heading, feet, time, count: 1, note });

    // Stuck: forward held, nowhere gone.
    if (Math.abs(c.input.forward) > 0.5 && !inFight) {
      if (this.held === 0) this.from.copy(c.spot);
      this.held += dt;
      if (this.from.distanceTo(c.spot) * c.radius >= TROUBLE.stuckMove) this.held = 0;
      else if (this.held >= TROUBLE.stuckTime) {
        put(
          'stuck',
          `${c.state}, ${r.contact ? `against a ${r.contact.what}` : (r.blocked ?? 'free')}`,
        );
        this.held = 0;
      }
    } else this.held = 0;

    // A slide's first step.
    if (c.sliding && !this.slid) {
      const road = this.ground.road(c.spot);
      if (road) put('slide', `on a ${road}, ${deg(Math.atan(r.slope))}`);
    }
    this.slid = c.sliding;

    // Refused by the ground, where the ground ahead could be stood on and climbed to.
    const wants = Math.hypot(c.input.forward, c.input.sidestep) > 0.5;
    const refused = r.blocked !== null && r.blocked !== 'unknown' && r.blocked !== 'obstacle';
    this.refused = wants && refused && c.onGround ? this.refused + dt : 0;
    if (this.refused >= TROUBLE.blockTime) {
      this.refused = 0;
      const f = localFrame(c.spot);
      const way = c.heading + Math.atan2(c.input.sidestep, c.input.forward);
      ahead
        .copy(c.spot)
        .addScaled(f.north, (Math.cos(way) * TROUBLE.ahead) / c.radius)
        .addScaled(f.east, (Math.sin(way) * TROUBLE.ahead) / c.radius)
        .normalize();
      const floor = this.ground.stand(ahead, c.height);
      if (floor !== null) {
        const rise = floor - c.height;
        put(
          'block',
          `${r.blocked}${c.stepRefused ? ' (step)' : ''}, ${rise.toFixed(2)} m up in ${TROUBLE.ahead} m`,
        );
      }
    }

    // Through the ground, and back up out of it.
    const inside = !c.onGround && this.ground.inRock(c.spot, c.height);
    const was = Number.isNaN(this.feet) ? c.height : this.feet;
    if (inside && !this.inside)
      put('fall', `falling at ${(-c.climb).toFixed(1)} m/s`, this.before, was);
    this.inside = inside;
    if (r.lifted && c.height - was > TROUBLE.lift)
      put('lift', `${(c.height - was).toFixed(2)} m`, this.before, was);
    this.before.copy(c.spot);
    this.feet = c.height;
  }

  private add(t: Trouble): void {
    const same = this.entries.find(
      (e) => e.kind === t.kind && e.spot.distanceTo(t.spot) * PLANET_RADIUS < TROUBLE.near,
    );
    if (same) {
      same.count++;
      return;
    }
    if (this.entries.length >= TROUBLE.most) return;
    this.entries.push(t);
    this.onNew?.(t);
  }
}

const RAD = 180 / Math.PI;
const deg = (a: number) => `${(a * RAD).toFixed(0)}°`;

/** `?goto=` for a body: `body:lat,lon,heading,feet` (degrees; m over the sea). */
export function bodyGoto(t: Pick<Trouble, 'spot' | 'heading' | 'feet'>): string {
  const lat = Math.asin(Math.max(-1, Math.min(1, t.spot.y))) * RAD;
  const lon = Math.atan2(t.spot.x, t.spot.z) * RAD;
  const heading = (((t.heading * RAD) % 360) + 360) % 360;
  return `body:${lat.toFixed(6)},${lon.toFixed(6)},${heading.toFixed(1)},${t.feet.toFixed(2)}`;
}

/** Reads `bodyGoto`'s text (the heading and the feet may be left out); null for anything else. */
export function parseBodyGoto(
  text: string | null,
): { spot: Vec3d; heading: number; feet: number } | null {
  const m = /^\s*body:(.+)$/i.exec(text ?? '');
  if (!m) return null;
  const v = m[1]!.split(',').map(Number);
  if (v.length < 2 || v.length > 4 || !v.every(Number.isFinite) || Math.abs(v[0]!) > 90)
    return null;
  return {
    spot: latLonToDirection(v[0]! / RAD, v[1]! / RAD),
    heading: (v[2] ?? 0) / RAD,
    feet: v[3] ?? Infinity,
  };
}
