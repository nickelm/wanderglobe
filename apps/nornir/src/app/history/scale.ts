/** The timeline's axis: years to pixels, round ticks, and bars laid in lanes. */
export class TimeScale {
  constructor(
    /** The years shown, first and last. */
    readonly from: number,
    readonly to: number,
    readonly left: number,
    readonly right: number,
  ) {}

  x(year: number): number {
    return this.left + ((year - this.from) / (this.to - this.from)) * (this.right - this.left);
  }

  /** The nearest whole year, within the years shown. */
  year(x: number): number {
    const t = (x - this.left) / (this.right - this.left);
    return Math.round(this.from + Math.max(0, Math.min(1, t)) * (this.to - this.from));
  }

  get perYear(): number {
    return (this.right - this.left) / (this.to - this.from);
  }

  /** Round years at least `gap` pixels apart. */
  ticks(gap: number): number[] {
    const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const step = steps.find((s) => s * this.perYear >= gap) ?? 10_000;
    const out: number[] = [];
    for (let y = Math.ceil(this.from / step) * step; y <= this.to; y += step) out.push(y);
    return out;
  }

  /** Zoomed by `factor` about a year, kept within the whole of history and to 20 years at least. */
  zoomed(factor: number, about: number, start: number, end: number): TimeScale {
    const whole = end - start;
    const span = Math.min(whole, Math.max(20, (this.to - this.from) / factor));
    const t = (about - this.from) / (this.to - this.from);
    const from = Math.max(start, Math.min(end - span, about - t * span));
    return new TimeScale(from, from + span, this.left, this.right);
  }

  /** The same span moved until `year` is in view. */
  showing(year: number, start: number, end: number): TimeScale {
    const span = this.to - this.from;
    if (year >= this.from && year <= this.to) return this;
    const from = Math.max(start, Math.min(end - span, year - span * 0.5));
    return new TimeScale(from, from + span, this.left, this.right);
  }
}

/**
 * Lays spans in as few lanes as they fit, each in the first lane that is free `gap` before it
 * starts. Spans are taken in the order given; what finds no lane below `most` gets −1.
 */
export function lanes(
  spans: readonly { start: number; end: number }[],
  gap: number,
  most: number,
): number[] {
  const free: number[] = [];
  return spans.map(({ start, end }) => {
    let k = free.findIndex((until) => until + gap <= start);
    if (k < 0) {
      if (free.length >= most) return -1;
      k = free.length;
    }
    free[k] = end;
    return k;
  });
}
