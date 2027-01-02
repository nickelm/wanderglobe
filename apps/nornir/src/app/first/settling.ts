/** When the ground round a hero is there, and how far it is (WP-2.292b). Times in ms. */
export interface GroundNow {
  /** Whether anything is still waited for. */
  waits: boolean;
  /** The tiles on their way. */
  pending: number;
}

/** So long nothing may be waited for before the cover goes: the engine's own begins a frame later. */
const STILL = 250;
/** A picture that has come is not taken away at once. */
const LOOK = 1200;
/** The share that is shown while anything is waited for, at the most. */
const ALMOST = 0.95;
/** How long the ground takes, roughly, for the bar to go on where no tile tells of it. */
const USUAL = 9000;

export class Settling {
  private still: number | null = null;
  private seen: number | null = null;
  private most = 0;
  private share = 0;

  constructor(private readonly from: number) {}

  /** The picture can be seen. */
  shown(now: number): void {
    this.seen ??= now;
  }

  step(now: number, { waits, pending }: GroundNow): { share: number; done: boolean } {
    if (waits) this.still = null;
    else this.still ??= now;
    this.most = Math.max(this.most, pending);
    const came = this.most > 0 ? 1 - pending / this.most : 0;
    const passed = 1 - Math.exp(-(now - this.from) / USUAL);
    // Tiles ask for finer ones, so that what is left goes up again: the bar never goes back.
    this.share = Math.max(this.share, ALMOST * passed * (0.6 + 0.4 * came));
    const done =
      this.still !== null &&
      now - this.still >= STILL &&
      (this.seen === null || now - this.seen >= LOOK);
    return { share: this.still === null ? this.share : 1, done };
  }
}
