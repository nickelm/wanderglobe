/**
 * One fall, from where a character last stood to where it stands again (D-1633): what its touches
 * on the way cost. Heights throughout, as the harm is linear in the height fallen (D-701).
 *
 * - **On ground that holds a character** the speed square into it counts (D-1485), so a run down a
 *   hill and a jump on the way stay free. But no slope takes more off a fall from a cliff than off a
 *   jump at the same run down the slope itself: the height over the ground counts beside the speed.
 * - **On ground too steep to stand on** a touch ends nothing. What was fallen is carried along to the
 *   next one, and to the end.
 * - **A slide** adds to the fall as well, less than the air does: the share of its height that the
 *   ground does not take up, nothing at `fallBrake` and the more the steeper. The world's cliffs are
 *   faces of 55 to 65°, which one slides down more than one falls.
 */
import type { CharacterTuning } from './movement';
import { speedInto } from './movement';

/**
 * The greatest height over the ground, as a share of a fall's mean height times 1.5, which is what it
 * is for a jump and for a drop alike. The mean passes over a gully on the way; the share leaves a
 * little room, so that a jump down the steepest climb stays free.
 */
const OVER = 1.5 * 0.93;

export class Fall {
  /** What was fallen since the character last stood, at its last touch or in its slide (m). */
  carried = 0;
  /** What of it was counted already (m). */
  paid = 0;
  /** The height over the ground since it left it, summed over the time (m s), and that time (s). */
  private over = 0;
  private time = 0;

  /** A step in the air, `over` meters over the ground. */
  air(over: number, dt: number): void {
    if (!(over < Infinity)) return;
    this.over += Math.max(0, over) * dt;
    this.time += dt;
  }

  /**
   * It touches ground of `slope` (rise over run) after a free fall of `height`, moving down the fall
   * line at `down` (m/s in plan). The height the touch counts for, all of the fall so far in it.
   */
  touch(height: number, slope: number, down: number, t: CharacterTuning): number {
    const g2 = 2 * t.gravity;
    const steep = slope > t.maxStand;
    const s = Math.min(slope, t.maxStand);
    const into = speedInto(Math.sqrt(g2 * height), s, down) ** 2 / g2;
    // A jump at this run down the slope itself: how high over it that goes, and what the slope takes off.
    const rise = Math.sqrt(g2 * t.jumpHeight) + Math.max(0, down) * s;
    const off = ((rise * rise) / g2) * (1 - 1 / (1 + s * s));
    const over = this.time > 0 ? (OVER * this.over) / this.time - off : 0;
    let counts = Math.min(height, Math.max(into, over));
    if (steep) counts = Math.max(counts, height * Math.max(0, kept(slope, t)));
    this.over = this.time = 0;
    this.carried += counts;
    return this.carried;
  }

  /** It slid `down` meters deeper on ground of `slope`. */
  slide(down: number, slope: number, t: CharacterTuning): void {
    this.over = this.time = 0;
    this.carried = Math.max(0, this.carried + Math.max(0, down) * kept(slope, t));
  }

  /** It stands. */
  end(): void {
    this.carried = this.paid = this.over = this.time = 0;
  }
}

/** The share of a height slid down that counts as fallen; negative where the slide brakes. */
const kept = (slope: number, t: CharacterTuning): number => 1 - t.fallBrake / slope;
