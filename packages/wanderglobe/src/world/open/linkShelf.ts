/**
 * The roads and paths of a world while they are laid (WP-2.174a, P-058): each batch of finished
 * links goes into a store of its own, so a visit that ends among them resumes where it stopped. A
 * set is what one world's links were laid on: the world's key (its seed, its parameters and
 * `GENERATOR_VERSION`), `ALIGNMENT_VERSION`, whether the roads wander and the rivers' version, as
 * the trails' keys have it. It is no world: the world's record gets its roads when all are laid, in
 * the write that also deletes their batches (`WorldStore.save`), and its paths when all of those are,
 * in the write that deletes the rest (`WorldStore.complete`, WP-2.174b).
 *
 * One set is kept at a time, the newest. A visit that lays another world, or the same world under
 * another version, deletes it first, so what is left behind never comes to more than one world's
 * links (some 40 MB). The browser copies one batch at a time, 1 MiB at most, and the links it is
 * made of are held for the record anyway. A store that has no room or does not answer is given up
 * for the visit, and the links are laid as without one.
 */
import type { AlignedLink } from '../networks/link';
import type { TrailGroundKey } from '../walk/trailRecord';
import type { WorldStore } from '../worldStore';

/** A batch of links as the store keeps it, under its set's key and its first link's id. */
export interface StoredLinks {
  key: string;
  links: AlignedLink[];
}

/** A batch is written when it holds this many links or bytes, or this long after the one before (ms). */
export const LINK_BATCH = { links: 64, bytes: 1 << 20, ms: 2000 };

/** The longest a build waits for the store to answer (ms), as `saveFirst`. */
const PATIENCE = 15_000;

/** The key of a set; its first part is the world's key. */
export const linkSet = (on: TrailGroundKey): string =>
  `${on.world}/${[on.alignment, on.wobble ? 1 : 0, on.water].join('.')}/`;

const bytesOf = (l: AlignedLink): number =>
  Object.values(l as unknown as Record<string, unknown>).reduce<number>(
    (s, v) => s + (ArrayBuffer.isView(v) ? v.byteLength : 8),
    0,
  );

/** `work`, or a refusal once the store has not answered for `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms / 1000} s`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export type LinkStore = Pick<WorldStore, 'linkKeys' | 'loadLinks' | 'dropLinks'> & {
  saveLinks(batch: StoredLinks, of?: string): Promise<boolean | void>;
};

export class LinkShelf {
  private pending: { link: AlignedLink; bytes: number }[] = [];
  private bytes = 0;
  private last = performance.now();
  /** The batch being written; one at a time. */
  private writing: Promise<void> | null = null;
  private given = false;
  /** Batches of this set in the store. */
  private held = 0;
  /**
   * The world the links belong to, once its record with the roads is stored and paths follow
   * (WP-2.174b): they are kept only while it is there, so a cleared cache stays clear.
   */
  of: string | undefined;

  constructor(
    private readonly store: LinkStore,
    private readonly set: string,
    private readonly patience = PATIENCE,
  ) {}

  /** The links an earlier visit laid of this set, a batch read at a time. Any other set is deleted. */
  async restore(): Promise<AlignedLink[]> {
    const out: AlignedLink[] = [];
    try {
      const keys = await within(this.store.linkKeys(), this.patience);
      const own = keys.filter((k) => k.startsWith(this.set));
      if (own.length < keys.length)
        await within(
          this.store.dropLinks((k) => !k.startsWith(this.set)),
          this.patience,
        );
      for (const k of own) {
        const batch = await within(this.store.loadLinks(k), this.patience);
        if (batch) out.push(...batch.links);
      }
      this.held = own.length;
    } catch (err) {
      this.giveUp('The links of an earlier visit could not be read', err);
    }
    this.last = performance.now();
    return out;
  }

  /** Takes a link as it is laid; it is written with its batch. */
  keep(link: AlignedLink): void {
    if (this.given) return;
    const bytes = bytesOf(link);
    this.pending.push({ link, bytes });
    this.bytes += bytes;
    this.write(false);
  }

  /** Writes what is left and waits for it. */
  async close(): Promise<void> {
    try {
      while (!this.given && (this.writing || this.pending.length > 0)) {
        this.write(true);
        await within(this.writing ?? Promise.resolve(), this.patience);
      }
    } catch (err) {
      this.giveUp('The links laid could not be stored', err);
    }
  }

  /** Deletes the set, to make room; true where there was one. */
  async drop(): Promise<boolean> {
    this.stop();
    if (this.held === 0) return false;
    this.held = 0;
    try {
      await within(
        this.store.dropLinks((k) => k.startsWith(this.set)),
        this.patience,
      );
      return true;
    } catch {
      return false;
    }
  }

  private stop(): void {
    this.given = true;
    this.pending = [];
    this.bytes = 0;
  }

  /** No more is stored in this visit; the set makes room for the world's own record. */
  private giveUp(what: string, err: unknown): void {
    if (this.given) return;
    console.warn(`${what}: a visit that ends among the roads begins them anew`, err);
    void this.drop();
  }

  /** Writes the next batch if none is under way and it is due, or `all` that is left is wanted. */
  private write(all: boolean): void {
    if (this.writing || this.given || this.pending.length === 0) return;
    const due =
      this.pending.length >= LINK_BATCH.links ||
      this.bytes >= LINK_BATCH.bytes ||
      performance.now() - this.last >= LINK_BATCH.ms;
    if (!due && !all) return;
    let n = 0;
    let bytes = 0;
    while (n < this.pending.length && n < LINK_BATCH.links) {
      bytes += this.pending[n]!.bytes;
      if (n > 0 && bytes > LINK_BATCH.bytes) {
        bytes -= this.pending[n]!.bytes;
        break;
      }
      n++;
    }
    const links = this.pending.splice(0, n).map((p) => p.link);
    this.bytes -= bytes;
    this.last = performance.now();
    this.held++;
    this.writing = this.store
      .saveLinks({ key: `${this.set}${links[0]!.id}`, links }, this.of)
      .then((kept) => {
        if (kept === false) this.stop();
      })
      .catch((err: unknown) => this.giveUp('The links laid could not be stored', err))
      .finally(() => {
        this.writing = null;
        this.write(false);
      });
  }
}
