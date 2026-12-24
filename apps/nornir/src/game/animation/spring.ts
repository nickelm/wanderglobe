/**
 * Critically damped springs, solved exactly for any step (P-051, section 3): a value eases to its
 * goal without overshoot from rest, and a long frame cannot make it swing or grow.
 */

/** The damping (1/s) that halves the distance to the goal in about `halflife` seconds. */
export function springRate(halflife: number): number {
  // (1 + yt)·e^(−yt) = 1/2 at yt = 1.678.
  return 1.678 / Math.max(halflife, 1e-5);
}

/** One value on a critically damped spring. */
export class Spring {
  value: number;
  velocity = 0;

  constructor(value = 0) {
    this.value = value;
  }

  /** Moves toward `goal` over `dt` s; returns the new value. */
  to(goal: number, halflife: number, dt: number): number {
    const y = springRate(halflife);
    const x = this.value - goal;
    const j = this.velocity + x * y;
    const e = Math.exp(-y * dt);
    this.value = goal + e * (x + j * dt);
    this.velocity = e * (this.velocity - j * y * dt);
    return this.value;
  }

  /** Goes on where another one is, at its speed. */
  copy(from: Readonly<Pick<Spring, 'value' | 'velocity'>>): void {
    this.value = from.value;
    this.velocity = from.velocity;
  }

  /** Puts the value at rest. */
  reset(value = 0): void {
    this.value = value;
    this.velocity = 0;
  }
}
