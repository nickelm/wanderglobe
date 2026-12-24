/**
 * Where an edge has been (WP-2.166): its two ends at the poses of the last moments, and the way
 * between them. The poses come at the frames, and closer where the arm is fast; between two of them
 * each end goes along a cubic through its neighbors, which follows the arc of an arm to a few
 * millimeters where a straight line would cut across it. The newest stretch, which has no neighbor
 * after it yet, bends as the one before it.
 *
 * Plain numbers in one ring of memory: nothing is made after the constructor.
 */

/** Poses kept: enough for the forward part of the longest blow at 360 a second. */
export const KEPT = 160;
/** Numbers a pose: the inner end and the outer one (m). */
const SIZE = 6;
export class EdgePath {
  private readonly times = new Float64Array(KEPT);
  private readonly at = new Float64Array(KEPT * SIZE);
  private first = 0;
  count = 0;

  clear(): void {
    this.count = 0;
  }

  /** The time of the oldest and of the newest pose (s). */
  get from(): number {
    return this.count > 0 ? this.times[this.first] : Infinity;
  }
  get to(): number {
    return this.count > 0 ? this.times[this.slot(this.count - 1)] : -Infinity;
  }

  /**
   * Takes the ends at time `t`: six numbers of `ends`. One at the same time as the last takes its
   * place, so that a page that stands still adds nothing; an earlier one is left out.
   */
  add(t: number, ends: ArrayLike<number>): void {
    let i: number;
    if (this.count > 0 && t - this.to < 1e-5) {
      if (t < this.to - 1e-9) return;
      i = this.slot(this.count - 1);
    } else if (this.count < KEPT) i = this.slot(this.count++);
    else {
      i = this.first;
      this.first = (this.first + 1) % KEPT;
    }
    this.times[i] = t;
    for (let k = 0; k < SIZE; k++) this.at[i * SIZE + k] = ends[k];
  }

  /** Moves all of it: another place the points are measured from. */
  shift(x: number, y: number, z: number): void {
    for (let i = 0; i < KEPT * SIZE; i += 3) {
      this.at[i] += x;
      this.at[i + 1] += y;
      this.at[i + 2] += z;
    }
  }

  /** The two ends at time `t`, held at the first and the last pose, written to `out` at `o`. */
  sample(t: number, out: Float64Array, o = 0): void {
    const { count, times, at } = this;
    if (count === 0) return;
    // The stretch that holds t; the newest are asked for most.
    let i = count - 2;
    while (i > 0 && times[this.slot(i)] > t) i--;
    const b = this.slot(Math.max(0, i));
    const c = this.slot(Math.min(count - 1, Math.max(0, i) + 1));
    const span = times[c] - times[b];
    const u = span > 0 ? Math.min(1, Math.max(0, (t - times[b]) / span)) : 0;
    const a = i > 0 ? this.slot(i - 1) : -1;
    const d = i + 2 < count ? this.slot(i + 2) : -1;
    const ta = a >= 0 ? times[b] - times[a] : 0;
    const td = d >= 0 ? times[d] - times[c] : 0;
    const u2 = u * u;
    const u3 = u2 * u;
    const hb = 2 * u3 - 3 * u2 + 1;
    const hc = 3 * u2 - 2 * u3;
    const mb = (u3 - 2 * u2 + u) * span;
    const mc = (u3 - u2) * span;
    for (let k = 0; k < SIZE; k++) {
      const p = at[b * SIZE + k];
      const q = at[c * SIZE + k];
      const v = span > 0 ? (q - p) / span : 0;
      // The slopes of the parabola through each three; at an end, of the one parabola there is.
      const before = ta > 0 ? (p - at[a * SIZE + k]) / ta : v;
      const after = td > 0 ? (at[d * SIZE + k] - q) / td : v;
      let vb = ta > 0 ? (before * span + v * ta) / (span + ta) : v;
      let vc = td > 0 ? (v * td + after * span) / (span + td) : v;
      if (ta <= 0 && td > 0) vb = 2 * v - vc;
      if (td <= 0 && ta > 0) vc = 2 * v - vb;
      out[o + k] = hb * p + hc * q + mb * vb + mc * vc;
    }
  }

  private slot(i: number): number {
    return (this.first + i) % KEPT;
  }
}
