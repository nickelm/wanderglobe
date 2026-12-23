/**
 * What of the characters' files is there (P-051): each is asked for once, whoever wants it. One
 * that fails is left alone for a while, longer each time; as long as somebody waits for it, it is
 * asked for again by itself, and at once when the network is back.
 */

/** The pause before a file that failed is asked for again (s): doubled each time, up to `most`. */
export const RETRY = { first: 20, most: 300 } as const;

interface Entry {
  state: 'coming' | 'here' | 'failed';
  done: Promise<boolean>;
  /** How often it failed in a row, and when it may be asked for again (s). */
  times: number;
  again: number;
}

/** The clock and the timers, for a test to turn itself. */
export interface Clock {
  /** Seconds. */
  now(): number;
  after(seconds: number, f: () => void): () => void;
}

const CLOCK: Clock = {
  now: () => performance.now() / 1000,
  after: (s, f) => {
    const t = setTimeout(f, s * 1000);
    return () => clearTimeout(t);
  },
};

export class Fetches {
  /** What did not come when it was last asked for. */
  readonly lacks: ReadonlySet<string>;
  private readonly failed = new Set<string>();
  private readonly entries = new Map<string, Entry>();
  private readonly waiting = new Map<string, Set<() => void>>();
  private stop: (() => void) | null = null;

  constructor(
    private readonly get: (key: string, ahead: boolean) => Promise<void>,
    private readonly clock: Clock = CLOCK,
  ) {
    this.lacks = this.failed;
  }

  has(key: string): boolean {
    return this.entries.get(key)?.state === 'here';
  }

  /**
   * Whether it is there, as soon as that is known: at once for one that failed a moment ago.
   * `ahead` where nothing waits for it yet.
   */
  want(key: string, ahead = false): Promise<boolean> {
    const old = this.entries.get(key);
    if (old && (old.state !== 'failed' || this.clock.now() < old.again)) return old.done;
    const e: Entry = { state: 'coming', done: NO, times: old?.times ?? 0, again: 0 };
    this.entries.set(key, e);
    e.done = this.get(key, ahead).then(
      () => {
        e.state = 'here';
        this.failed.delete(key);
        const told = this.waiting.get(key);
        this.waiting.delete(key);
        told?.forEach((f) => f());
        return true;
      },
      (error: unknown) => {
        e.state = 'failed';
        e.again = this.clock.now() + Math.min(RETRY.most, RETRY.first * 2 ** e.times);
        if (e.times++ === 0) console.warn(`The characters go without ${key} for now.`, error);
        this.failed.add(key);
        this.plan();
        return false;
      },
    );
    return e.done;
  }

  /** Calls `f` once when a file that failed has come after all; returns what ends the wait. */
  whenHere(key: string, f: () => void): () => void {
    if (this.has(key)) {
      f();
      return () => {};
    }
    const of = this.waiting.get(key) ?? new Set();
    this.waiting.set(key, of.add(f));
    this.plan();
    return () => {
      of.delete(f);
      if (of.size === 0 && this.waiting.get(key) === of) this.waiting.delete(key);
    };
  }

  /** The network is back: what is waited for is asked for now, and the rest when it is wanted. */
  retry(): void {
    for (const e of this.entries.values()) if (e.state === 'failed') e.again = e.times = 0;
    for (const key of [...this.waiting.keys()]) {
      void this.want(key);
    }
  }

  /** Sets the timer for the next file somebody waits for. */
  private plan(): void {
    this.stop?.();
    this.stop = null;
    let next = Infinity;
    for (const key of this.waiting.keys()) {
      const e = this.entries.get(key);
      if (e?.state === 'failed') next = Math.min(next, e.again);
    }
    if (next === Infinity) return;
    this.stop = this.clock.after(Math.max(0, next - this.clock.now()) + 0.05, () => {
      this.stop = null;
      const now = this.clock.now();
      for (const key of [...this.waiting.keys()]) {
        const e = this.entries.get(key);
        if (e?.state === 'failed' && e.again <= now) void this.want(key);
      }
      this.plan();
    });
  }
}

const NO = Promise.resolve(false);
