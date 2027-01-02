/**
 * How many animals a machine carries (`?crowd=test`, WP-3.42): none, 20, 40, 80, 160 and none again, each
 * stood before the hero and measured by itself while nobody moves. The table goes into the clipboard.
 */
export const STAGES = [0, 20, 40, 80, 160, 0] as const;

export const PACE = {
  /** The land has nothing left to fetch for so long (s), but for no longer than `most` from the start. */
  still: 4,
  least: 20,
  most: 300,
  /** After the last has come the frames are let settle, and then counted (s). */
  settle: 4,
  measure: 8,
  /** And what never comes is not waited for longer than this (s). */
  come: 40,
} as const;

export interface CrowdRow {
  asked: number;
  standing: number;
  frames: number;
  /** ms from frame to frame: the mean, and what one in twenty is longer than. */
  mean: number;
  slow: number;
  /** ms of the page's own thread a frame, and of it the animals' rules. */
  page: number;
  rules: number;
  /** ms of the graphics card a frame, where it tells. */
  card: number | null;
}

export interface CrowdFrame {
  /** s. */
  now: number;
  frameMs: number;
  pageMs: number;
  rulesMs: number;
  cardMs: number | null;
  /** The land has all its data. */
  still: boolean;
}

interface Host {
  gather(n: number): void;
  readonly standing: number;
  readonly complete: boolean;
}

const mean = (x: readonly number[]): number => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);

export class CrowdTest {
  readonly rows: CrowdRow[] = [];
  /** A line for the player. */
  says = '';
  private stage = -1;
  private began: number | null = null;
  private since = 0;
  private stillFrom: number | null = null;
  private asked = false;
  private counting = false;
  private frames: CrowdFrame[] = [];

  constructor(private readonly host: Host) {}

  get done(): boolean {
    return this.stage >= STAGES.length;
  }

  /** Whether it has begun to count, from when on the picture's size must not change. */
  get running(): boolean {
    return this.stage >= 0 && !this.done;
  }

  frame(f: CrowdFrame): void {
    if (this.done) return;
    const { now } = f;
    this.began ??= now;
    if (this.stage < 0) {
      if (!f.still) this.stillFrom = null;
      else this.stillFrom ??= now;
      const rested = this.stillFrom !== null && now - this.stillFrom >= PACE.still;
      const gone = now - this.began;
      this.says =
        'The land is coming in. Leave the mouse and the keys alone until the table shows.';
      if ((gone >= PACE.least && rested) || gone >= PACE.most) this.next(now);
      return;
    }
    const n = STAGES[this.stage]!;
    this.says = `${n || 'No'} animals: part ${this.stage + 1} of ${STAGES.length}. Leave the mouse and the keys alone.`;
    if (!this.asked) {
      this.host.gather(n);
      this.asked = true;
      return;
    }
    if (!this.counting) {
      if (!this.host.complete && now - this.since < PACE.come) return;
      this.counting = true;
      this.since = now;
      return;
    }
    const t = now - this.since;
    if (t < PACE.settle) return;
    this.frames.push(f);
    if (t < PACE.settle + PACE.measure) return;
    this.rows.push(this.sum(n));
    this.next(now);
  }

  private next(now: number): void {
    this.stage++;
    this.since = now;
    this.asked = this.counting = false;
    this.frames = [];
    if (this.done) this.host.gather(0);
  }

  private sum(asked: number): CrowdRow {
    const { frames } = this;
    const times = frames.map((f) => f.frameMs).sort((a, b) => a - b);
    const card = frames.flatMap((f) => (f.cardMs === null ? [] : [f.cardMs]));
    return {
      asked,
      standing: this.host.standing,
      frames: frames.length,
      mean: mean(times),
      slow: times[Math.floor(times.length * 0.95)] ?? 0,
      page: mean(frames.map((f) => f.pageMs)),
      rules: mean(frames.map((f) => f.rulesMs)),
      card: card.length ? mean(card) : null,
    };
  }

  /** The table as Markdown, under what it was measured on. */
  table(on: readonly string[]): string {
    const ms = (x: number | null): string => (x === null ? '–' : x.toFixed(1));
    return [
      `Crowd test, ${on.join(', ')}`,
      '',
      '| Animals | Frames a second | Frame (ms) | 1 in 20 over (ms) | Page (ms) | Rules (ms) | Card (ms) |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...this.rows.map((r) =>
        [
          '',
          r.standing === r.asked ? r.asked : `${r.standing} of ${r.asked}`,
          (1000 / Math.max(r.mean, 1e-3)).toFixed(0),
          ms(r.mean),
          ms(r.slow),
          ms(r.page),
          r.rules.toFixed(2),
          ms(r.card),
          '',
        ]
          .join(' | ')
          .trim(),
      ),
    ].join('\n');
  }
}

/** The line over the walk, and the table in its place at the end. */
export class CrowdCard {
  private readonly el = document.createElement('div');
  private said = '';

  constructor() {
    this.el.className = 'wg-panel';
    Object.assign(this.el.style, {
      position: 'fixed',
      left: '50%',
      top: '12%',
      transform: 'translateX(-50%)',
      padding: '12px 16px',
      zIndex: '60',
      maxWidth: '92vw',
    });
    document.body.append(this.el);
  }

  say(text: string): void {
    if (text !== this.said) this.el.textContent = this.said = text;
  }

  show(table: string): void {
    const text = document.createElement('pre');
    text.textContent = table;
    Object.assign(text.style, { margin: '0 0 10px', overflow: 'auto', userSelect: 'text' });
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy the table';
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(table).then(
        () => (copy.textContent = 'Copied'),
        () => (copy.textContent = 'The browser refused: mark the text and copy it'),
      );
    });
    this.el.replaceChildren(text, copy);
  }
}
