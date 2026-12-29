/**
 * How long the creator's preview takes to its first picture, and what it waited for: a line in the
 * console once the picture is there, and words for the player where it does not come. Over a world
 * the GPU may be busy with that world, and an empty canvas says nothing of it.
 */

/** What the first picture waits for, in turn. */
const STEPS = {
  setup: {
    what: 'the preview’s set-up',
    late: 'The preview has not started: the graphics card does not answer.',
  },
  files: {
    what: 'the character’s files',
    late: 'The character’s files have not come yet: the connection may be slow.',
  },
  gpu: {
    what: 'the GPU',
    late: 'The character is not drawn yet: the graphics card is still busy.',
  },
} as const;
export type Step = keyof typeof STEPS;
const ORDER = Object.keys(STEPS) as Step[];

/** After this long the player is told (ms). */
export const FIRST_PATIENCE = 20_000;

export class FirstFrame {
  private readonly from: number;
  private readonly took: number[] = [];
  private readonly timer: ReturnType<typeof setTimeout>;
  private over = false;
  /** What the player was told; empty before. */
  said = '';

  /** `late` gets the words for the player, once, if the picture is not there after 20 s. */
  constructor(
    late: (text: string) => void,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.from = now();
    this.timer = setTimeout(() => {
      const step = STEPS[ORDER[this.took.length]!];
      console.warn(`The character creator: no picture after 20 s; it waits for ${step.what}.`);
      this.said = `${step.late} Your choices count all the same, and the picture follows.`;
      late(this.said);
    }, FIRST_PATIENCE);
  }

  /** The step under way is done; with the last one the line is told. */
  next(): void {
    if (this.over) return;
    this.took.push(this.now() - this.from);
    if (this.took.length < ORDER.length) return;
    this.stop();
    console.info(this.line());
  }

  /** Nobody waits any more: it was closed, or failed and said so. */
  stop(): void {
    this.over = true;
    clearTimeout(this.timer);
  }

  private line(): string {
    const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
    const each = ORDER.map(
      (k, i) => `${STEPS[k].what} ${s(this.took[i]! - (this.took[i - 1] ?? 0))}`,
    );
    return `The character creator: first picture after ${s(this.took.at(-1)!)} (${each.join(', ')})`;
  }
}
