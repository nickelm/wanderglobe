/**
 * The player's light (T; Niklas, 2026-12-29): a small wisp that floats over the character's right
 * shoulder and lights the ground, the woods and the rock round them. No item and nothing in the
 * hand: it is turned on and off, and stays as it was set until the page closes.
 *
 * It floats as a will-o'-the-wisp does (Niklas, 2026-12-30): it wanders round its place in slow
 * loops that never close, and lags behind the drawn character by `LIGHT_RULES.trail` seconds of its
 * way, to drift up again when they stand. The trail is worked out as if the character had walked evenly through the frame, so it
 * is as long after a short frame as after a long one and the wisp does not judder. Under a low
 * ceiling it sinks to stay beneath it; after a jump to another place it is simply there.
 *
 * Headless: it writes to whatever has a place and a level (the engine's `CarriedLight`).
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';

export const LIGHT_RULES = {
  /** Over the eyes, to the right and behind (m). */
  over: 0.42,
  right: 0.42,
  back: 0.1,
  /** Room kept under a ceiling (m), and the lowest it sinks for one, as a share of the eyes' height. */
  room: 0.22,
  least: 0.55,
  /** Its trail (s of the character's way), and the longest it falls behind (m). */
  trail: 0.26,
  farthest: 1.6,
  /** A move in one frame that is a jump to another place (m). */
  jump: 6,
  /**
   * How far it wanders from its place, at most: across, along and up (m). Each way swings with two
   * rounds (s) that share no beat, so it never flies the same loop.
   */
  wander: { across: 0.2, along: 0.18, up: 0.11 },
  rounds: { across: [6.1, 3.3], along: [7.3, 2.9], up: [4.3, 2.3] },
  /** Fading in or out (s). */
  fade: 0.3,
} as const;

/** The drawn character. */
export interface LightBearer {
  /** Unit vector to where it stands. */
  spot: Readonly<Vec3d>;
  /** Its feet's height, or the water's level where it swims (m). */
  height: number;
  heading: number;
  /** Its eyes over its feet (m). */
  eye: number;
  radius: number;
  /** The ceiling over it (m, as `height`); Infinity in the open. */
  ceiling: number;
}

/** What it lights (the engine's `CarriedLight`). */
export interface LitPlace {
  readonly at: Vec3d;
  level: number;
}

export class PlayerLight {
  on = false;
  /** How much of its wandering it does, 0 (it stands still over the shoulder) to 1. */
  drift = 1;
  /** How far it has faded in, 0..1 over `LIGHT_RULES.fade`. */
  private shown = 0;
  private time = 0;
  /** Where it would float with no trail, now and in the last frame. */
  private readonly goal = new Vec3d();
  private readonly last = new Vec3d();
  private readonly at = new Vec3d();
  /** The goal's way in `trail` seconds. */
  private readonly behind = new Vec3d();
  private placed = false;

  /** Turns it on or off; true when it is on now. */
  toggle(): boolean {
    this.on = !this.on;
    return this.on;
  }

  /** Moves it on by `dt` seconds and writes it to `out`. */
  update(dt: number, bearer: LightBearer, out: LitPlace): void {
    const step = dt / LIGHT_RULES.fade;
    this.shown = Math.min(1, Math.max(0, this.shown + (this.on ? step : -step)));
    out.level = this.shown * this.shown * (3 - 2 * this.shown);
    if (this.shown === 0) {
      this.placed = false;
      return;
    }
    this.time += dt;
    this.follow(dt, bearer);
    const { east, north } = localFrame(bearer.spot);
    const { wander, rounds } = LIGHT_RULES;
    out.at
      .copy(this.at)
      .addScaled(east, this.sway(wander.across, rounds.across))
      .addScaled(north, this.sway(wander.along, rounds.along))
      .addScaled(bearer.spot, this.sway(wander.up, rounds.up));
  }

  private sway(most: number, [long, short]: readonly [number, number]): number {
    const at = (round: number) => Math.sin((this.time * 2 * Math.PI) / round);
    return this.drift * most * (0.65 * at(long) + 0.35 * at(short));
  }

  private follow(dt: number, b: LightBearer): void {
    const R = LIGHT_RULES;
    const { east, north } = localFrame(b.spot);
    const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
    const under = b.ceiling - R.room - R.wander.up;
    const up = Math.min(b.height + b.eye + R.over, Math.max(under, b.height + b.eye * R.least));
    this.goal
      .copy(b.spot)
      .scale(b.radius + up)
      // Right of the heading, and a little behind it.
      .addScaled(east, c * R.right - s * R.back)
      .addScaled(north, -s * R.right - c * R.back);
    if (!this.placed || this.goal.distanceTo(this.last) > R.jump) {
      this.placed = true;
      this.at.copy(this.goal);
    } else if (dt > 0) {
      // The exact answer for a goal that moved evenly from `last` to `goal` in `dt`.
      const { behind, at, goal } = this;
      behind
        .copy(goal)
        .sub(this.last)
        .scale(R.trail / dt);
      at.sub(this.last)
        .add(behind)
        .scale(Math.exp(-dt / R.trail))
        .sub(behind);
      const far = at.length();
      if (far > R.farthest) at.scale(R.farthest / far);
      at.add(goal);
    }
    this.last.copy(this.goal);
  }
}
