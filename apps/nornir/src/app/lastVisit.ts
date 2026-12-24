/**
 * The last step a visit reached, kept across a reset (WP-2.153, D-958). A browser that runs out of
 * memory reloads the page without an error, and a phone shows no console: so the page keeps one
 * small record in `localStorage` (the build's step or what the player was doing, the seed, the
 * memory it had asked for), and clears it when it closes in the ordinary way. A record still there
 * at the next start says where the last visit ended.
 *
 * What it cannot tell: why the visit ended. A crash, a tab ended by the browser and a phone
 * whose battery died leave the same record.
 */
import type { BuildStep } from '@nickelm/wanderglobe/world';

/** Where a visit is: the app's start, a step of the build, or a mode of play. */
export type VisitStep = 'starting' | BuildStep | 'map' | 'walk' | 'fly';

export interface VisitRecord {
  step: VisitStep;
  seed: string;
  /** The world's key in the browser's cache, once the build has named it. */
  key: string | null;
  /** When the visit began, and when the record was last written (ms since 1970). */
  began: number;
  at: number;
  /** GPU memory asked for at the last write, and the most so far (MiB); null when not metered. */
  gpuMiB: number | null;
  gpuPeakMiB: number | null;
  /** The page was in the background: browsers end such pages in the ordinary way. */
  hidden: boolean;
  /** The graphics device was lost: nothing was drawn any more. */
  lost: boolean;
  /** The part of the step under way, where the step tells its parts. */
  part?: string | null;
  /** Frames drawn since the map, the walk or the free camera began. */
  frames?: number;
  /** Of those, the frames the graphics process finished, where it is asked. */
  finished?: number;
  /** Pipelines asked for in this step, and the last one's name. */
  pipelines?: number;
  pipeline?: string | null;
  /** When the step began (ms since 1970). */
  since?: number;
  /** The visit's first error that nothing caught. */
  error?: string | null;
}

/** `localStorage`, or a stand-in in tests. */
export type VisitStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The window and document's events read here, or stand-ins in tests. */
export interface VisitPage {
  addEventListener(type: string, listener: () => void): void;
}

export const VISIT_KEY = 'nornir.visit';
/** How often the memory is written down while nothing else changes (ms). */
export const VISIT_BEAT_MS = 2000;

const DOING: Record<VisitStep, string> = {
  starting: 'while it was starting',
  reading: 'while it was reading the saved world',
  planet: 'while it was shaping the planet',
  terrain: 'while it was eroding the terrain',
  roads: 'while it was laying the roads',
  terraces: 'while it was cutting the terraces',
  seams: 'while it was fitting the tunnels into the hills',
  saving: 'while it was saving the world',
  scenes: 'while it was building the scenes',
  checks: 'while it was checking the finished world',
  map: 'while the map was open',
  walk: 'while you were walking',
  fly: 'while the free camera was flying',
};

/** Frames are written down one by one up to this many, and with the beat after that. */
const FRAMES_WRITTEN = 60;
/** A mode of play that ends within this many frames says how many it drew. */
const FRAMES_TOLD = 60;
/** The most of an error's text kept. */
const ERROR_LENGTH = 300;
/** The most of the renderer's reasons kept. */
const REASONS_KEPT = 3;

/** The step's part or its frames, for a visit that ended early in it. */
function within(r: VisitRecord): string {
  if (r.part) return ` (${r.part})`;
  if (r.frames === undefined || !(r.step === 'map' || r.step === 'walk' || r.step === 'fly'))
    return '';
  if (r.frames === 0) return ', before its first frame';
  if (r.frames >= FRAMES_TOLD) return '';
  const drawn = `, after ${r.frames} frame${r.frames === 1 ? '' : 's'}`;
  const time = r.since ? ` in ${Math.round((r.at - r.since) / 1000)} s` : '';
  const done = r.finished === undefined ? '' : `, ${r.finished} of them finished`;
  const pipes = r.pipelines ? `, ${r.pipelines} pipelines, the last "${r.pipeline}"` : '';
  return `${drawn}${time}${done}${pipes}`;
}

/** One plain sentence: where the last visit ended, when, and the memory it had asked for. */
export function visitSentence(r: VisitRecord, now: number): string {
  const what = r.lost
    ? 'The last visit lost the graphics device'
    : 'The last visit ended without closing';
  const memory = !r.gpuMiB
    ? ''
    : `, with ${Math.round(r.gpuMiB)} MiB of graphics memory in use (at most ${Math.round(r.gpuPeakMiB ?? r.gpuMiB)})`;
  return `${what} ${ago(now - r.at)}, ${DOING[r.step]}${within(r)} (world ${r.seed})${memory}.`;
}

function ago(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Reads a record; null for none, for a hidden page's (an ordinary end) and for one that is no record. */
function read(storage: VisitStorage): VisitRecord | null {
  try {
    const r = JSON.parse(storage.getItem(VISIT_KEY) ?? 'null') as VisitRecord | null;
    if (!r || typeof r.seed !== 'string' || !(r.step in DOING) || r.hidden) return null;
    return r;
  } catch {
    return null;
  }
}

export class VisitLog {
  /** Where the last visit ended, if it did not close in the ordinary way. */
  readonly last: VisitRecord | null;
  /** The memory's meter (bytes now and at most), once there is one. */
  memory: (() => { bytes: number; peak: number }) | null = null;
  private record: VisitRecord | null = null;
  private readonly reasons: string[] = [];

  /**
   * `storage` null where the browser gives none: the log then keeps nothing and says nothing.
   */
  constructor(
    private readonly storage: VisitStorage | null,
    private readonly now: () => number = Date.now,
  ) {
    this.last = storage && read(storage);
  }

  /** A visit reaches a step: written at once, so a page that ends in it leaves its name. */
  reach(step: VisitStep, seed?: string, key?: string | null): void {
    const was = this.record;
    this.record = {
      step,
      seed: seed ?? was?.seed ?? '',
      key: key === undefined ? (was?.key ?? null) : key,
      began: was?.began ?? this.now(),
      at: 0,
      gpuMiB: null,
      gpuPeakMiB: null,
      hidden: was?.hidden ?? false,
      lost: was?.lost ?? false,
      part: null,
      frames: 0,
      since: this.now(),
      error: was?.error ?? null,
    };
    this.write();
  }

  /** The step reaches one of its parts: written at once. */
  part(name: string): void {
    if (this.record) this.record.part = name;
    this.write();
  }

  /** The step is `f` (0 to 1) done: written down at every twentieth. */
  progress(f: number): void {
    const name = `${Math.floor(f * 20 + 1e-9) * 5}% done`;
    if (this.record && this.record.part !== name) this.part(name);
  }

  /** A frame was handed to the GPU. */
  frame(): void {
    if (!this.record) return;
    this.record.frames = (this.record.frames ?? 0) + 1;
    if (this.record.frames <= FRAMES_WRITTEN) this.write();
  }

  /** Whether the step is among its first frames, which are written down one by one. */
  get early(): boolean {
    return this.record !== null && (this.record.frames ?? 0) <= FRAMES_TOLD;
  }

  /** When the step under way began, to tell its frames from another's. */
  get stepBegan(): number {
    return this.record?.since ?? 0;
  }

  /** The graphics process finished a frame. */
  finish(): void {
    if (!this.record) return;
    this.record.finished = (this.record.finished ?? 0) + 1;
    if (this.record.finished <= FRAMES_TOLD) this.write();
  }

  /** A pipeline is about to be built: written first, so a page that ends in it leaves its name. */
  pipeline(name: string): void {
    if (!this.record) return;
    this.record.pipelines = (this.record.pipelines ?? 0) + 1;
    this.record.pipeline = name;
    this.write();
  }

  /**
   * An error nothing caught: the first is kept, since later ones often follow from it. A
   * `reason` comes from the renderer, which finds out why a shader or a pipeline failed only after
   * the errors that follow from it: the first few take the place of what is kept.
   */
  fail(error: string, reason = false): void {
    if (!this.record) return;
    const said = error.slice(0, ERROR_LENGTH);
    if (reason) {
      if (this.reasons.length >= REASONS_KEPT || this.reasons.includes(said)) return;
      this.reasons.push(said);
      this.record.error = this.reasons.join(' | ');
    } else {
      if (this.record.error) return;
      this.record.error = said;
    }
    this.write();
  }

  /** The graphics device is lost. */
  lose(): void {
    if (this.record) this.record.lost = true;
    this.write();
  }

  /** Writes the time and the memory down again. */
  beat(): void {
    this.write();
  }

  /** The visit ends in the ordinary way, or its build was stopped: nothing to say next time. */
  end(): void {
    this.record = null;
    try {
      this.storage?.removeItem(VISIT_KEY);
    } catch {
      // Storage taken away meanwhile: the next visit then reads nothing.
    }
  }

  /**
   * Follows the page: the ordinary end on `pagehide` (a page kept in the back-forward cache
   * writes its record again when it returns), the background on `visibilitychange`, and a beat.
   */
  follow(win: VisitPage, doc: VisitPage & { readonly hidden: boolean }): void {
    let kept: VisitRecord | null = null;
    win.addEventListener('pagehide', () => {
      kept = this.record;
      this.end();
    });
    win.addEventListener('pageshow', () => {
      if (!kept || this.record) return;
      this.record = kept;
      this.write();
    });
    doc.addEventListener('visibilitychange', () => {
      if (!this.record) return;
      this.record.hidden = doc.hidden;
      this.write();
    });
    setInterval(() => this.beat(), VISIT_BEAT_MS);
  }

  private write(): void {
    const r = this.record;
    if (!r || !this.storage) return;
    r.at = this.now();
    const m = this.memory?.();
    if (m) {
      r.gpuMiB = Math.round(m.bytes / 2 ** 20);
      r.gpuPeakMiB = Math.round(m.peak / 2 ** 20);
    }
    try {
      this.storage.setItem(VISIT_KEY, JSON.stringify(r));
    } catch {
      // No room or no permission: the visit goes on without its record.
    }
  }
}

/** three labels a pipeline `renderPipeline_<material>_<id>`. */
const pipelineName = (label = ''): string =>
  label.replace(/^renderPipeline_/, '').replace(/_\d+$/, '') || 'unnamed';

/**
 * Writes down each render pipeline the device is asked for and each frame it finishes, among the
 * first ones of a step. Returns what to call after a frame.
 */
export function followGraphics(
  device: Pick<GPUDevice, 'createRenderPipeline' | 'createRenderPipelineAsync' | 'queue'>,
  visit: VisitLog,
): () => void {
  const build = device.createRenderPipeline.bind(device);
  device.createRenderPipeline = (d) => {
    visit.pipeline(pipelineName(d.label));
    return build(d);
  };
  const later = device.createRenderPipelineAsync.bind(device);
  device.createRenderPipelineAsync = (d) => {
    visit.pipeline(pipelineName(d.label));
    return later(d);
  };
  return () => {
    const step = visit.stepBegan;
    if (!visit.early) return;
    void device.queue.onSubmittedWorkDone().then(() => {
      if (visit.stepBegan === step) visit.finish();
    });
  };
}

/**
 * The browser's storage for the log, or null: where it gives none (reading `localStorage` throws
 * with cookies blocked), and where another tab of the app is open, whose record this visit would
 * read as an ended one and overwrite. A lock says so: the browser lets it go with its page.
 */
export async function visitStorage(): Promise<VisitStorage | null> {
  let storage: Storage;
  try {
    storage = window.localStorage;
    storage.getItem(VISIT_KEY);
  } catch {
    return null;
  }
  const locks = (navigator as { locks?: LockManager }).locks;
  if (!locks) return storage;
  const alone = await new Promise<boolean>((resolve) => {
    locks
      .request(VISIT_KEY, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        // Held until the page is gone.
        return lock ? new Promise<void>(() => {}) : undefined;
      })
      .catch(() => resolve(true));
  });
  return alone ? storage : null;
}

/**
 * The start screen's word on the last visit, under its Generate row: the sentence, and a button
 * that loads the world from the browser's cache (`cached`) or builds it again. `cached` null: the
 * world on its way is another one, and the sentence stands alone.
 */
export function showLastVisit(
  screen: HTMLElement,
  last: VisitRecord,
  cached: boolean | null,
  load: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'wg-last-visit';
  const text = el.appendChild(document.createElement('div'));
  text.textContent = visitSentence(last, Date.now());
  if (last.error) {
    const error = el.appendChild(document.createElement('div'));
    error.className = 'wg-last-visit-error';
    error.textContent = `Its first error: ${last.error}`;
  }
  if (cached !== null) {
    const button = el.appendChild(document.createElement('button'));
    button.className = 'wg-primary';
    button.textContent = cached ? 'Load the saved world' : 'Build the world again';
    button.addEventListener('click', load);
  }
  const row = screen.querySelector('.wg-row');
  screen.insertBefore(el, row);
  return el;
}
