/**
 * A fixed timestep for the character controller (P-019, WP-2.20): the frame's time is cut
 * into steps of `dt`, at most `maxSteps` a frame (a long frame drops the rest rather than
 * spiraling), and `alpha` says how far the last step's pose lies toward the next, so the view
 * draws an interpolated pose at any frame rate.
 */
export class FixedStep {
  private acc = 0;

  constructor(
    readonly dt = 1 / 120,
    readonly maxSteps = 8,
  ) {}

  /** Adds a frame of `frameDt` seconds; returns the number of steps to take now. */
  advance(frameDt: number): number {
    this.acc += Math.max(0, Math.min(frameDt, this.dt * this.maxSteps));
    const n = Math.floor(this.acc / this.dt + 1e-9);
    this.acc = Math.max(0, this.acc - n * this.dt);
    return n;
  }

  /** 0..1: how far the time since the last step reaches toward the next. */
  get alpha(): number {
    return Math.min(1, this.acc / this.dt);
  }

  reset(): void {
    this.acc = 0;
  }
}
