/**
 * The proving ground's saves (WP-2.130, D-712, D-866): one slot per attempt, in the store the
 * shell's saves use.
 *
 * **Where.** The page has no generated world, so its records name no world; they keep the
 * place on the proving ground instead (`proving`: local x and y in meters from the patch's
 * center, the heading, the feet's height, the packs at the den). They live in the same IndexedDB
 * database and object store as the shell's saves (`SAVE_STORE`, through `SaveStore` and the
 * engine's `GameStore`), under their own profile (`PROVING_PROFILE`) and ids
 * (`proving-ground/attempt-<n>`). The `game` field holds health and vigor, the attempt and the
 * player's character (`game.character`, P-051: optional, so a slot from before it was written
 * reads as one without, and the format stays as it was). The store exists in every database a build since WP-2.116 has
 * opened, so the page adds no object store and raises no database version (which another tab
 * holding the database open could block); the shell lists saves per profile, so it never shows
 * these; and the records share one format and one migration with the shell's.
 *
 * **Slots.** The record of attempt n has the id `proving-ground/attempt-n`, so every save of the
 * attempt (by hand, the autosave, a success, its failure) overwrites the one before. The
 * `KEEP_SLOTS` attempts of the highest numbers are kept; older slots are deleted as one is written.
 */
import { migrateSave } from '../saves';
import type { SaveEntry, SaveHeader, SaveRead, SaveStore } from '../saves';

/** The proving ground's profile in the saves' store (D-047's profile, a key space of its own). */
export const PROVING_PROFILE = 'proving-ground';
/** The version of the `proving` sub-record. */
export const PROVING_PLACE_VERSION = 1;
/** How many attempts' slots are kept. */
export const KEEP_SLOTS = 10;

/** Where the character is on the proving ground, and what stands there. */
export interface ProvingPlace {
  v: 1;
  /** The layout's name, as `layout.json` gives it. */
  layout: string;
  /** Local meters east and north of the patch's center. */
  x: number;
  y: number;
  /** Radians clockwise from north. */
  heading: number;
  /** The feet over the patch's ground (m): for the readout; the place puts it on the floor there. */
  feet: number;
  /** The packs at the den, by size (D-712: the wolves themselves are not saved). */
  packs: number[];
  /**
   * Which of `packs` a jättevarg leads (WP-2.161), by place in it; a slot from before this was
   * written holds none and reads as false, so the version stays as it was.
   */
  led: boolean[];
}

/** A save on the proving ground. */
export interface ProvingSave extends SaveHeader {
  proving: ProvingPlace;
}

/** The slot of attempt `n`. */
export const slotId = (n: number): string => `${PROVING_PROFILE}/attempt-${n}`;

/** The attempt a slot's id names, or null. */
export function slotNumber(id: string): number | null {
  const m = /^proving-ground\/attempt-(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Reads a stored record as a proving-ground save, migrated; refuses another kind, a place it
 * cannot read, or one without an attempt. Never throws.
 */
export function readProvingSave(raw: unknown): SaveRead<ProvingSave> {
  const m = migrateSave(raw);
  if (!m.ok) return m;
  const r = m.save;
  if (r.profile !== PROVING_PROFILE)
    return { ok: false, reason: 'The save is not the proving ground’s.' };
  const p = r.proving as Partial<ProvingPlace> | undefined;
  if (!p || typeof p !== 'object' || !finite(p.v))
    return { ok: false, reason: 'The save has no place on the proving ground.' };
  if (p.v !== PROVING_PLACE_VERSION)
    return {
      ok: false,
      reason: `The save’s place is of another version (${p.v}); this build reads version ${PROVING_PLACE_VERSION}.`,
    };
  if (!finite(p.x) || !finite(p.y) || !finite(p.heading))
    return { ok: false, reason: 'The save has no place this build can read.' };
  if (!r.game.attempt) return { ok: false, reason: 'The save names no attempt.' };
  const [packs, led]: [number[], boolean[]] = [[], []];
  if (Array.isArray(p.packs))
    (p.packs as unknown[]).forEach((n, i) => {
      if (!finite(n) || n < 2 || n > 4) return;
      packs.push(n);
      led.push(Array.isArray(p.led) && p.led[i] === true);
    });
  const place: ProvingPlace = {
    v: PROVING_PLACE_VERSION,
    layout: typeof p.layout === 'string' ? p.layout : '',
    x: p.x,
    y: p.y,
    heading: p.heading,
    feet: finite(p.feet) ? p.feet : 0,
    packs,
    led,
  };
  return { ok: true, save: { ...r, proving: place } as ProvingSave, notes: m.notes };
}

/** The proving ground's slots in the saves' store. */
export class ProvingSaves {
  constructor(readonly store: SaveStore) {}

  /** Writes a slot (over the attempt's last), then deletes the slots past the newest KEEP_SLOTS. */
  async write(save: ProvingSave): Promise<void> {
    await this.store.put(save);
    for (const old of (await this.entries()).slice(KEEP_SLOTS)) await this.store.delete(old.id);
  }

  /**
   * Every slot, newest attempt first (by its number, which only grows, so a clock set back does
   * not reorder them), read or refused with its reason.
   */
  async entries(): Promise<SaveEntry<ProvingSave>[]> {
    const all = await this.store.entries(PROVING_PROFILE, readProvingSave);
    return all
      .map((e, i) => ({ e, n: slotNumber(e.id) ?? -1, i }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map(({ e }) => e);
  }

  /** The slot of attempt `n`, read or refused; null if it has none. */
  slot(n: number): Promise<SaveRead<ProvingSave> | null> {
    return this.store.read(slotId(n), readProvingSave);
  }
}
