/**
 * The crowd bench's numbers (P-051): what a run of frames says, and whether that is 60 frames a
 * second. Headless.
 */

/** The budget of a frame at 60 a second (ms). */
export const FRAME = 1000 / 60;

export interface Spread {
  mean: number;
  median: number;
  p95: number;
  worst: number;
}

/** Keeps one number a frame without making anything new while it runs. */
export class Series {
  private readonly values: Float64Array;
  count = 0;

  constructor(most = 20_000) {
    this.values = new Float64Array(most);
  }

  add(v: number): void {
    if (this.count < this.values.length) this.values[this.count++] = v;
  }

  clear(): void {
    this.count = 0;
  }

  spread(): Spread | null {
    if (this.count === 0) return null;
    const v = this.values.slice(0, this.count).sort();
    const at = (q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
    return {
      mean: v.reduce((a, b) => a + b, 0) / v.length,
      median: at(0.5),
      p95: at(0.95),
      worst: v[v.length - 1],
    };
  }
}

export type Outcome = 'pass' | 'fail' | 'unclear';

export interface Verdict {
  outcome: Outcome;
  /** In a sentence or two. */
  words: string;
}

export interface Run {
  /** From frame to frame (ms). */
  frame: Spread;
  frames: number;
  /** The page's work in a frame (ms). */
  cpu: Spread;
  /** The GPU's (ms), where it tells. */
  gpu: Spread | null;
  /** A driver that draws on the processor. */
  software: boolean;
  /** The page was out of sight meanwhile. */
  hidden: boolean;
}

/** The screen's clock wobbles by this much (ms) with nothing late. */
const WOBBLE = 1.2;

/**
 * Sixty a second: the middle frame within the budget, and of a hundred frames 95 on time or not a
 * whole frame late. A browser that holds itself to 30 is told from one that cannot do more by the
 * work it had.
 */
export function judge(r: Run): Verdict {
  const ms = (v: number) => `${v.toFixed(1)} ms`;
  if (r.hidden)
    return {
      outcome: 'unclear',
      words: 'The page was out of sight during the run. Keep it in front and run it again.',
    };
  if (r.frames < 60)
    return {
      outcome: r.software ? 'unclear' : 'fail',
      words: r.software
        ? 'This device draws in software, so its frame time says nothing about a graphics card.'
        : `Only ${r.frames} frames in the whole run.`,
    };
  const { median, p95 } = r.frame;
  const held = median <= FRAME + WOBBLE;
  if (held && p95 <= 1.5 * FRAME)
    return {
      outcome: 'pass',
      words: `Holds 60 frames a second: the middle frame takes ${ms(median)}, 95 of 100 at most ${ms(p95)}.`,
    };
  if (r.software)
    return {
      outcome: 'unclear',
      words: 'This device draws in software, so its frame time says nothing about a graphics card.',
    };
  const work = Math.max(r.cpu.p95, r.gpu?.p95 ?? 0);
  if (Math.abs(median - 2 * FRAME) < WOBBLE && r.gpu !== null && work < 0.75 * FRAME)
    return {
      outcome: 'unclear',
      words: `The browser drew 30 frames a second though the work was done in ${ms(work)}. On an iPhone, switch Low Power Mode off and run it again.`,
    };
  const late = held
    ? `The middle frame takes ${ms(median)}, but 5 of 100 take more than ${ms(p95)}.`
    : `The middle frame takes ${ms(median)}, over the ${ms(FRAME)} of 60 frames a second.`;
  const who =
    r.gpu === null
      ? r.cpu.median > 0.7 * FRAME
        ? ' The page itself is too slow.'
        : ' The page is quick enough, so the graphics card is what takes the time.'
      : r.gpu.median > r.cpu.median
        ? ' The graphics card takes the time.'
        : ' The page takes the time.';
  return { outcome: 'fail', words: late + who };
}
