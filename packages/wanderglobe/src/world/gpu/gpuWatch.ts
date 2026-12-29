/**
 * What keeps a page's GPU from answering (the follow-up on WP-2.175 after the G14 test). It listens
 * to a device: every pipeline that is asked of it, with its name and the time it took, and, once a
 * world is open, whether the GPU still answers.
 *
 * - **A synchronous creation** returns to the page at once; the browser's GPU process compiles it
 *   there and then, and shows and starts nothing of the page meanwhile. How long is what an empty
 *   error scope behind it waits: the process answers in order.
 * - **An asynchronous one** compiles beside everything else, and takes as long as its promise.
 * - **The probe.** Once a second one question goes to the process (an empty error scope) and one to
 *   the queue (`onSubmittedWorkDone`), never a second while the first is out. Which of them waits
 *   tells a process held by a compilation from a queue full of work.
 * - **The page's own thread** hears no answer while it is busy itself: such stretches are told apart
 *   by a timer that comes late, and count in no other time.
 *
 * `scoped` is for a browser: Dawn's Node bindings crash on error scopes and on `onSubmittedWorkDone`
 * (webgpu 0.6.2, Windows). There a synchronous creation holds the caller itself, and nothing is asked.
 */

/** Anything that takes this long is told of at once, after the opening (ms). */
export const WATCH_SLOW = 1000;
/** The timer's beat, and how much later than it the page's thread counts as busy (ms). */
const BEAT = 250;
const LATE = 500;
/** A question out for this long is told of before its answer comes (ms). */
const STILL_OUT = 10_000;
/** So long after the opening the summary goes to the console by itself (ms). */
const SUMMARY = 120_000;

/** A pipeline the device was asked for. */
export interface Creation {
  name: string;
  /** A compute kernel, or a pipeline that draws. */
  kind: 'kernel' | 'drawing';
  /** It held the GPU process. */
  sync: boolean;
  /** When it was asked for, and what it took (ms). */
  at: number;
  ms: number;
}

/** A question the GPU took over `WATCH_SLOW` to answer. */
export interface Silence {
  at: number;
  /** Until the queue had finished what was on it, and until the process answered at all (ms). */
  ms: number;
  held: number;
}

type Watched = Pick<
  GPUDevice,
  | 'createComputePipeline'
  | 'createComputePipelineAsync'
  | 'createRenderPipeline'
  | 'createRenderPipelineAsync'
  | 'pushErrorScope'
  | 'popErrorScope'
  | 'queue'
>;

export interface WatchOptions {
  scoped?: boolean;
  now?: () => number;
  say?: (line: string) => void;
  /** Whether the page is out of sight, where its timers rest. */
  hidden?: () => boolean;
}

const s = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
/** three labels its pipelines `renderPipeline_<material>_<id>` and `computePipeline_compute_<name>`. */
const nameOf = (label: string | undefined, kind: Creation['kind']): string =>
  label
    ?.replace(/^(renderPipeline_|computePipeline_(compute_)?)/, '')
    .replace(/_\d+$/, '')
    .trim() || `an unnamed ${kind === 'kernel' ? 'kernel' : 'pipeline'}`;

export class GpuWatch {
  readonly made: Creation[] = [];
  readonly silences: Silence[] = [];
  /** Pipelines on their way, by the calls that have not ended. */
  pending = 0;
  /** When the world was open (ms); null before. */
  private openedAt: number | null = null;
  /** Until when the process has been at the synchronous creations before (ms). */
  private free = 0;
  /** The stretches the page's own thread was busy (ms), the latest of them. */
  private readonly busy: { from: number; to: number }[] = [];
  private beat: number;
  private wasHidden = false;
  private asked = -Infinity;
  private out: { at: number; held: number | null; told: boolean } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private summed = false;
  private readonly scoped: boolean;
  private readonly now: () => number;
  private readonly say: (line: string) => void;
  private readonly hidden: () => boolean;

  /** Listens to `device` from now on. */
  constructor(
    private readonly device: Watched,
    o: WatchOptions = {},
  ) {
    this.scoped = o.scoped ?? typeof document !== 'undefined';
    this.now = o.now ?? (() => performance.now());
    this.say = o.say ?? ((line) => console.info(line));
    this.hidden = o.hidden ?? (() => typeof document !== 'undefined' && document.hidden);
    this.beat = this.now();
    const compute = device.createComputePipeline.bind(device);
    device.createComputePipeline = (d) => this.held('kernel', d.label, () => compute(d));
    const render = device.createRenderPipeline.bind(device);
    device.createRenderPipeline = (d) => this.held('drawing', d.label, () => render(d));
    const computeLater = device.createComputePipelineAsync.bind(device);
    device.createComputePipelineAsync = (d) =>
      this.beside('kernel', d.label, () => computeLater(d));
    const renderLater = device.createRenderPipelineAsync.bind(device);
    device.createRenderPipelineAsync = (d) => this.beside('drawing', d.label, () => renderLater(d));
  }

  /** The world is open: from now on what is slow is told, and the GPU is asked once a second. */
  opened(): void {
    this.openedAt = this.now();
    this.beat = this.now();
    this.silences.length = 0;
    this.summed = false;
    if (this.timer === null && this.scoped) this.timer = setInterval(() => this.tick(), BEAT);
  }

  /** A new world is on its way: what is made for it is not after an opening. */
  closed(): void {
    this.openedAt = null;
    this.made.length = 0;
    this.out = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private held<T>(kind: Creation['kind'], label: string | undefined, make: () => T): T {
    const at = this.now();
    const made = make();
    if (!this.scoped) {
      this.record({ name: nameOf(label, kind), kind, sync: true, at, ms: this.now() - at });
      return made;
    }
    this.pending++;
    const done = (): void => {
      this.pending--;
      const to = this.now();
      // What came before it had the process first.
      const from = Math.max(at, this.free);
      this.free = to;
      this.record({ name: nameOf(label, kind), kind, sync: true, at, ms: this.own(from, to) });
    };
    this.answer().then(done, () => this.pending--);
    return made;
  }

  private async beside<T>(
    kind: Creation['kind'],
    label: string | undefined,
    make: () => Promise<T>,
  ): Promise<T> {
    const at = this.now();
    this.pending++;
    try {
      const made = await make();
      this.record({
        name: nameOf(label, kind),
        kind,
        sync: false,
        at,
        ms: this.own(at, this.now()),
      });
      return made;
    } finally {
      this.pending--;
    }
  }

  /** Resolves once the process has come to this call: an error scope with nothing in it. */
  private answer(): Promise<unknown> {
    this.device.pushErrorScope('validation');
    return this.device.popErrorScope();
  }

  private record(c: Creation): void {
    this.made.push(c);
    if (this.openedAt === null || c.ms < WATCH_SLOW) return;
    const what = c.kind === 'kernel' ? 'the kernel' : 'the drawing pipeline';
    this.say(
      `[gpu] ${what} ${c.name} took ${s(c.ms)} to compile, ` +
        (c.sync ? 'and nothing was drawn meanwhile (sync)' : 'beside the page (async)'),
    );
  }

  /** The time from `from` to `to` in which the page could have heard an answer. */
  private own(from: number, to: number): number {
    let ms = to - from;
    const over = (a: number, b: number): number => Math.max(0, Math.min(to, b) - Math.max(from, a));
    for (const b of this.busy) ms -= over(b.from, b.to);
    // A stretch that ends with this very call.
    if (this.timer !== null && to - this.beat > LATE) ms -= over(this.beat + BEAT, to);
    return Math.max(0, ms);
  }

  /** The timer's beat (the tests call it). */
  tick(): void {
    const now = this.now();
    const late = now - this.beat;
    const hidden = this.hidden();
    if (late > LATE) {
      this.busy.push({ from: this.beat + BEAT, to: now });
      if (this.busy.length > 200) this.busy.shift();
      if (late - BEAT >= WATCH_SLOW && !hidden && !this.wasHidden)
        this.say(`[gpu] the page's own thread was busy for ${s(late - BEAT)} (not the GPU)`);
    }
    this.beat = now;
    this.wasHidden = hidden;
    if (!this.summed && this.openedAt !== null && now - this.openedAt >= SUMMARY) {
      this.summed = true;
      this.say(this.report());
    }
    const { out } = this;
    if (out) {
      const ms = this.own(out.at, now);
      if (!out.told && ms >= STILL_OUT) {
        out.told = true;
        this.say(
          `[gpu] no answer for ${s(ms)} and still waiting: ` +
            (out.held === null ? 'the GPU process is held' : 'the GPU is at work'),
        );
      }
      return;
    }
    if (hidden || now - this.asked < WATCH_SLOW) return;
    this.ask(now);
  }

  private ask(at: number): void {
    this.asked = at;
    const out: NonNullable<GpuWatch['out']> = { at, held: null, told: false };
    this.out = out;
    const process = this.answer().then(() => {
      out.held = this.own(at, this.now());
    });
    Promise.all([process, this.device.queue.onSubmittedWorkDone()]).then(
      () => {
        if (this.out !== out) return;
        this.out = null;
        const ms = this.own(at, this.now());
        if (ms < WATCH_SLOW || this.hidden()) return;
        const held = out.held ?? 0;
        this.silences.push({ at, ms, held });
        this.say(
          `[gpu] no answer for ${s(ms)}: ` +
            (held > ms / 2
              ? `the GPU process was held for ${s(held)}, by a compilation most likely`
              : 'the GPU was at work that long on what it was given'),
        );
      },
      // A lost device.
      () => (this.out = null),
    );
  }

  /** What was asked of the device, for the build's report: before the opening and after it. */
  report(): string {
    const cut = this.openedAt ?? Infinity;
    const lines = [
      `GPU pipelines before the opening: ${tally(this.made.filter((c) => c.at < cut))}`,
    ];
    if (this.openedAt === null) return lines[0]!;
    const { silences } = this;
    const total = (of: (q: Silence) => number): number => silences.reduce((n, q) => n + of(q), 0);
    lines.push(
      `GPU pipelines after the opening (${s(this.now() - cut)} ago): ` +
        tally(this.made.filter((c) => c.at >= cut)),
      !this.scoped
        ? 'GPU not asked whether it answers'
        : silences.length === 0
          ? 'GPU answered within 1 s every time after the opening'
          : `GPU without an answer for over 1 s: ${silences.length} times, ${s(total((q) => q.ms))} in all, ` +
            `${s(Math.max(...silences.map((q) => q.ms)))} at most; of it ${s(total((q) => q.held))} its process was held`,
    );
    return lines.join('\n');
  }
}

/** A few creations as one line: how many, what they took, the slowest by name. */
function tally(made: readonly Creation[]): string {
  const part = (sync: boolean): string => {
    const those = made.filter((c) => c.sync === sync);
    const how = sync ? 'sync (they hold the GPU process)' : 'async (beside the page)';
    if (those.length === 0) return `none ${how}`;
    const all = those.reduce((n, c) => n + c.ms, 0);
    const slowest = [...those].sort((a, b) => b.ms - a.ms).slice(0, 3);
    return `${those.length} ${how}, ${s(all)} in all, the slowest ${slowest
      .map((c) => `${c.name} ${s(c.ms)}`)
      .join(', ')}`;
  };
  return `${part(true)}; ${part(false)}`;
}
