/**
 * How a foe is drawn on the proving ground (WP-2.161): a small interface between the foes' rules
 * and a figure, as the wolves have one (`wolfView.ts`; D-054's rule: the rules lead, the animation
 * follows). Two figures implement it: a member of a people as the character system draws one
 * (`foeFigure.ts`: the bärsärk, the ulvhedin, the galtbärsärk, the hjortbärsärk, the draug, the
 * rövare of every people), and the bjära, built in code (`bjaraView.ts`).
 *
 * Each frame the host (`ProvingFoes`) hands a view the frame's combat events (`take`), the foes'
 * own events about its foe (`tell`), and the pose it is drawn at, between the foe's last two
 * steps (`update`); before the frame is drawn the view places itself relative to the eye
 * (`place`, Rule 4). Once a fallen foe's figure is gone, `done` is true and the host disposes it:
 * no body stays.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { CombatEvent } from '../../game/combat';
import type { Foe, FoeEvent } from '../../game/foes';

/** Where a foe is drawn this frame. */
export interface FoeDrawn {
  /** The unit direction under the feet (the up), and the way it faces (a unit vector). */
  readonly spot: Readonly<Vec3d>;
  readonly forward: Readonly<Vec3d>;
  /** The feet, planet-centered (m). */
  readonly feet: Readonly<Vec3d>;
  /** Compass heading (rad), the feet over the sea's level (m), and the world's radius (m). */
  heading: number;
  height: number;
  radius: number;
  /** From the eye of the last frame drawn (m). */
  distance: number;
}

export interface FoeView {
  /** One of the frame's combat events; a view leaves alone what is not about its foe. */
  take(e: Readonly<CombatEvent>, now: number): void;
  /** One of the foes' events about this view's foe. */
  tell(e: Readonly<FoeEvent>): void;
  /** One frame of `dt` seconds of the page, with the foe drawn at `drawn`. */
  update(foe: Foe, drawn: Readonly<FoeDrawn>, dt: number): void;
  /** Before the frame is drawn: its objects relative to the eye. */
  place(eye: Readonly<Vec3d>): void;
  /** True once a fallen foe's figure is gone. */
  readonly done: boolean;
  /** Triangles drawn, for the readout. */
  readonly triangles: number;
  dispose(): void;
}

/**
 * How far a fallen foe is gone, 0 to 1, `t` s after its fall: it falls and lies for the first
 * part of the time its rules leave it in the scene (`gone`, s), and fades over the rest, a
 * little short of the end, so that it is gone before the rules take it away.
 */
export function fallenFade(t: number, gone: number): number {
  const from = 0.55 * gone;
  const over = 0.4 * gone;
  return Math.max(0, Math.min(1, (t - from) / over));
}
