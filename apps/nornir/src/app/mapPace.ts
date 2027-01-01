/**
 * How fast the world map runs, as a line in the console for a report: what a frame takes, the
 * script's part of it and the graphics card's, and what goes on behind it. Told once the map has
 * been up for a while, and again, some times a visit, while it is slow or when it has recovered.
 */
export const MAP_PACE = {
  /** Time of the map before the first line (ms); twice as long before each line after it. */
  window: 15_000,
  lines: 6,
  /** A longer frame than this, in the middle of them, is slow (ms). */
  slow: 1000 / 24,
  /** How often the graphics card is asked when it is done with a frame (ms). */
  ask: 500,
} as const;

export interface MapPaceHost {
  /** Resolves when the graphics card is done with all it was given. */
  done(): Promise<unknown>;
  /** What the frames are drawn at and what goes on beside them, in words, `ms` after the last time. */
  beside(ms: number): string;
  say(line: string): void;
  now?(): number;
}

const middle = (a: readonly number[]): number =>
  a.length === 0 ? NaN : [...a].sort((x, y) => x - y)[a.length >> 1]!;
const ms = (x: number): string => (Number.isFinite(x) ? `${x.toFixed(0)} ms` : 'unknown');

export class MapPace {
  private frames: number[] = [];
  private script: number[] = [];
  private card: number[] = [];
  private time = 0;
  private said = 0;
  private window: number = MAP_PACE.window;
  private wasSlow = true;
  private asking = false;
  private askedAt = -Infinity;
  private readonly now: () => number;

  constructor(private readonly host: MapPaceHost) {
    this.now = host.now ?? (() => performance.now());
  }

  /** A frame of the map has been sent: how long the one before it stood, and its script's time (ms). */
  frame(frameMs: number, scriptMs: number): void {
    if (this.said >= MAP_PACE.lines) return;
    // A hidden page, or the first frame after another view.
    if (frameMs > 2000) return;
    this.frames.push(frameMs);
    this.script.push(scriptMs);
    this.time += frameMs;
    const t0 = this.now();
    if (!this.asking && t0 - this.askedAt >= MAP_PACE.ask) {
      this.asking = true;
      this.askedAt = t0;
      void this.host
        .done()
        .then(() => this.card.push(this.now() - t0))
        .catch(() => undefined)
        .finally(() => (this.asking = false));
    }
    if (this.time >= this.window) this.tell();
  }

  private tell(): void {
    const mid = middle(this.frames);
    const slow = mid > MAP_PACE.slow;
    if (slow || this.wasSlow) {
      this.said++;
      this.window *= 2;
      this.host.say(
        `[map] ${((1000 * this.frames.length) / this.time).toFixed(0)} frames a second: a frame ` +
          `${ms(mid)}, the longest ${ms(Math.max(...this.frames))}; script ${ms(middle(this.script))}, ` +
          `the graphics card done after ${ms(middle(this.card))}; ${this.host.beside(this.time)}`,
      );
    }
    this.wasSlow = slow;
    this.frames = [];
    this.script = [];
    this.card = [];
    this.time = 0;
  }
}
