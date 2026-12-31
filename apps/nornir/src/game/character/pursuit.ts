/**
 * Going after somebody by oneself (P-084, D-1512, the original's own commands): _Stick_ keeps so near an
 * enemy that both can strike, and faces it; _Follow_ goes after anybody a few meters behind. Each lasts
 * until the player moves, or the other is gone. _Face_ needs none of this: it is a single turn
 * (`bearingTo`).
 *
 * It goes straight at the other and knows no way round a wall: the body stops there, as under a
 * player's hand. Headless; the host drives the controller by what `steer` says.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';

export type PursuitKind = 'stick' | 'follow';

export const PURSUIT = {
  /** How far off it stands, between the bodies (m): well within a blow's reach, or out of the way. */
  stand: { stick: 1.4, follow: 3 } as Readonly<Record<PursuitKind, number>>,
  /** How much farther off the other has to be before one that stands sets off again (m). */
  slack: 0.6,
  /** How fast a gap is closed beside the other's own speed: m/s for each m. */
  close: 3,
  /** The turn (rad/s). */
  turn: 12,
  /** It is given up at so many m. */
  lost: 80,
};

/** Who is gone after: where its feet are and how it moves, planet-centered. */
export interface Quarry {
  readonly feet: Readonly<Vec3d>;
  readonly velocity: Readonly<Vec3d>;
}

/** The heading from one place to another (rad from north), null where they are the same. */
export function bearingTo(from: Readonly<Vec3d>, to: Readonly<Vec3d>): number | null {
  const { east, north } = localFrame(from.clone().normalize());
  const way = to.clone().sub(from);
  const [e, n] = [way.dot(east), way.dot(north)];
  return Math.hypot(e, n) < 1e-3 ? null : Math.atan2(e, n);
}

export const turnBetween = (from: number, to: number): number => {
  const d = to - from;
  return d - 2 * Math.PI * Math.round(d / (2 * Math.PI));
};

export class Pursuit {
  kind: PursuitKind | null = null;
  id: string | null = null;
  private runs = false;

  begin(kind: PursuitKind, id: string): void {
    this.kind = kind;
    this.id = id;
    this.runs = true;
  }

  end(): void {
    this.kind = this.id = null;
  }

  /**
   * How one goes on for `dt` s: the turn to make (rad), and how fast to run, as a share of `top` (m/s).
   * `gap` is the distance between the bodies (m).
   */
  steer(
    feet: Readonly<Vec3d>,
    heading: number,
    to: Quarry,
    gap: number,
    top: number,
    dt: number,
  ): { turn: number; forward: number } {
    const at = bearingTo(feet, to.feet);
    if (!this.kind || at === null) return { turn: 0, forward: 0 };
    const off = turnBetween(heading, at);
    const most = PURSUIT.turn * dt;
    const turn = Math.max(-most, Math.min(most, off));
    const far = gap - PURSUIT.stand[this.kind];
    if (far <= 0) this.runs = false;
    else if (far > PURSUIT.slack) this.runs = true;
    if (!this.runs) return { turn, forward: 0 };
    const { east, north } = localFrame(feet.clone().normalize());
    const away = to.velocity.dot(east) * Math.sin(at) + to.velocity.dot(north) * Math.cos(at);
    const speed = Math.max(0, away) + PURSUIT.close * far;
    // It turns first where the way is behind it.
    const ahead = Math.max(0, Math.cos(off - turn));
    return { turn, forward: ahead * Math.min(1, speed / top) };
  }
}
