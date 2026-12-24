/**
 * The proving ground's game session (WP-2.130, D-712, D-866): the save rules (`SaveKeeper`) wired
 * to the page and to its slots in the saves' store. Headless (no DOM, no renderer), so the Node
 * tests run it on fake-indexeddb as the page runs it on the browser's IndexedDB.
 *
 * - **An attempt** runs from a start to the player's fall (its failure). The page opened without
 *   `?fresh`, a place, a pack, foes, the night or a wardrobe in its address (`asksFresh`)
 *   resumes the newest attempt still open; otherwise, or when that attempt ended in a fall, the
 *   next attempt begins where the page puts the character. Reset (R) and the rise after a fall
 *   begin the next attempt at the start.
 * - **Save** (the panel's button, Ctrl S) writes the attempt's slot, unless a fight refuses it;
 *   the refusal shows as the page's refusals do. The autosave writes it every 60 s of play, held
 *   back by a fight, and at a success (a fight survived) and at the failure, when the slot is
 *   overwritten marked failed.
 * - **Load** (the panel's button) goes back to the newest save: the place, heading, health,
 *   vigor and packs it holds, with 60 s in which no wolf takes aggro. A slot that ended in a fall
 *   is not loaded: the reload cannot undo the defeat.
 * - **The character** (P-051) is in the slot too (`game.character`), so Load and the resume
 *   bring back the people, the looks and the gear the attempt was saved with. The newer of the
 *   two wins: a character the creator kept after the slot was written stands, and the next save
 *   writes it. A walk loaded in the shell brings a character too, as old as the walk's save. A
 *   slot from before it held one leaves the character as it is.
 *
 * Every write and read goes through one queue, so a load after a save, or the failure's write
 * after an autosave, lands in order. A store that fails (IndexedDB missing, or refused in a
 * private window) leaves the page playable: the saves say they are unavailable and why.
 */
import type { CharacterRecord } from '../../game/character/record';
import {
  fullVitals,
  GAME_STATE_VERSION,
  newAttempt,
  SaveKeeper,
  SAVE_RULES,
} from '../../game/save';
import type { AttemptRecord, FightState, SaveWhy } from '../../game/save';
import { SAVE_FORMAT } from '../saves';
import { PROVING_PROFILE, PROVING_PLACE_VERSION, slotId, slotNumber } from './saves';
import type { ProvingPlace, ProvingSave, ProvingSaves } from './saves';

/** What the page reports of the game for a save. */
export interface ProvingSnapshot {
  x: number;
  y: number;
  heading: number;
  feet: number;
  health: number;
  vigor: number;
  /** The packs' sizes, and which of them a jättevarg leads. */
  packs: number[];
  led: boolean[];
  /** The player's character as drawn; absent, the slot holds none. */
  character?: CharacterRecord;
}

/** What the session asks of the page. */
export interface ProvingHost {
  /** The layout's name. */
  readonly layout: string;
  snapshot(): ProvingSnapshot;
  fight(): FightState;
  /**
   * Puts the game as `save` has it: its character (`game.character`, where it has one) at its
   * place and heading, health and vigor, the packs resting at the den, and the quiet
   * (`SAVE_RULES.quiet` seconds) begun. What the character's reading leaves out goes into
   * `notes`, in words.
   */
  restore(save: ProvingSave, notes: string[]): void;
  /** Seconds since the Unix epoch. */
  wall(): number;
  /**
   * When the character kept for every page is from, in seconds since the Unix epoch: when the
   * creator kept it (`rememberCharacter`), or when the walk that brought it was saved
   * (`rememberSaved`); null when none is kept. Without it the slot's character always wins.
   */
  characterKeptAt?(): number | null;
}

/**
 * The keys of the page's address that begin a new attempt instead of resuming the last: `fresh`
 * itself, a place (`at`), a pack (`wolves`) and a wardrobe (`people`, `frame`, `weapon`, `armor`),
 * each of which a resume would undo.
 */
export const FRESH_KEYS = [
  'fresh',
  'at',
  'wolves',
  'foes',
  'night',
  'people',
  'frame',
  'weapon',
  'armor',
] as const;

/** Whether the page's address asks for a new attempt. */
export const asksFresh = (query: URLSearchParams): boolean => FRESH_KEYS.some((k) => query.has(k));

/** What an action came to, in words for the page: a notice when it went, a refusal when not. */
export interface SessionResult {
  ok: boolean;
  text: string;
}

/** Gives up on a store that does not answer (a blocked open) after this long (ms). */
export const STORE_TIMEOUT = 5000;

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('the store did not answer')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err: unknown) => {
        clearTimeout(t);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The notes of a read, in parentheses after the notice; nothing when there are none. */
const said = (notes: readonly string[]) => (notes.length ? ` (${notes.join('; ')})` : '');

export class ProvingSession {
  readonly keeper: SaveKeeper;
  /** Why the saves cannot be used, once a store call has failed; null while they work. */
  unavailable: string | null = null;
  /** When the attempt's slot was last written (wall s), null before its first save. */
  savedAt: number | null = null;
  /** The last write's cause, for the readout. */
  lastWhy: SaveWhy | null = null;
  /** The highest attempt number in the store or begun here. */
  private highest = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly saves: ProvingSaves | null,
    private readonly host: ProvingHost,
    /** Notices the session gives by itself (an autosave's failure, say). */
    private readonly notify: (text: string, refusal: boolean) => void = () => undefined,
  ) {
    this.keeper = new SaveKeeper(newAttempt(1, host.wall()));
    if (!saves) this.unavailable = 'saving is not available in this browser';
  }

  get attempt(): AttemptRecord {
    return this.keeper.attempt;
  }

  /** Runs `job` after the ones before it; a store that throws or hangs marks the saves unavailable. */
  private run<T>(job: (saves: ProvingSaves) => Promise<T>): Promise<T | null> {
    const saves = this.saves;
    if (!saves) return Promise.resolve(null);
    const next = this.queue.then(async () => {
      try {
        const v = await withTimeout(job(saves), STORE_TIMEOUT);
        this.unavailable = null;
        return v;
      } catch (err) {
        this.unavailable = `saving is unavailable (${reasonOf(err)})`;
        console.warn('Proving ground saves:', err);
        return null;
      }
    });
    this.queue = next;
    return next;
  }

  /**
   * At the page's opening: resumes the newest open attempt (`fresh` false), else begins the next.
   * Returns the notice for the page.
   */
  async open(fresh: boolean): Promise<string> {
    const entries = await this.run((s) => s.entries());
    if (!entries) {
      this.keeper.begin(1, this.host.wall());
      this.highest = 1;
      return `Attempt 1 · ${this.unavailable ?? 'saving is unavailable'}`;
    }
    for (const e of entries) this.highest = Math.max(this.highest, slotNumber(e.id) ?? 0);
    const newest = entries[0];
    if (!fresh && newest?.ok && newest.save.game.attempt?.outcome === 'open') {
      const notes = [...newest.notes];
      this.restore(newest.save, notes);
      return `Attempt ${newest.save.game.attempt.number} resumed · the vargar are quiet for ${SAVE_RULES.quiet} s${said(notes)}`;
    }
    const why = !newest
      ? ''
      : !newest.ok
        ? ` (the last save cannot be read: ${newest.reason})`
        : !fresh && newest.save.game.attempt?.outcome === 'failed'
          ? ` (attempt ${newest.save.game.attempt.number} ended in a fall)`
          : '';
    this.begin();
    return `Attempt ${this.attempt.number} begins${why}`;
  }

  /** Begins the next attempt (the page's reset, the rise after a fall): nothing written yet. */
  begin(): void {
    this.highest += 1;
    this.keeper.begin(this.highest, this.host.wall());
    this.savedAt = null;
    this.lastWhy = null;
  }

  /** The record of the game as it stands, for the attempt's slot. */
  private record(why: SaveWhy): ProvingSave {
    const s = this.host.snapshot();
    const a = this.keeper.attempt;
    const full = fullVitals();
    const place: ProvingPlace = {
      v: PROVING_PLACE_VERSION,
      layout: this.host.layout,
      x: s.x,
      y: s.y,
      heading: s.heading,
      feet: s.feet,
      packs: [...s.packs],
      led: [...s.led],
    };
    const wall = this.host.wall();
    return {
      id: slotId(a.number),
      format: SAVE_FORMAT,
      name: `Attempt ${a.number}${a.outcome === 'failed' ? ', fallen' : ''} (${why})`,
      profile: PROVING_PROFILE,
      savedAt: wall,
      game: {
        version: GAME_STATE_VERSION,
        vitals: {
          v: full.v,
          health: Math.max(0, Math.min(full.health, s.health)),
          vigor: Math.max(0, Math.min(full.vigor, s.vigor)),
        },
        attempt: { ...a },
        ...(s.character ? { character: s.character } : {}),
      },
      proving: place,
    };
  }

  /** Writes the attempt's slot now (the record taken at once, the write queued). */
  private write(why: SaveWhy): Promise<boolean> {
    const rec = this.record(why);
    return this.run((s) => s.write(rec)).then((done) => {
      if (done === null) return false;
      this.savedAt = rec.savedAt;
      this.lastWhy = why;
      return true;
    });
  }

  /** One frame of `dt` seconds of play: the autosave, the success and the failure. */
  frame(dt: number): Promise<boolean> | null {
    const why = this.keeper.frame(dt, this.host.fight(), this.host.wall());
    if (!why || !this.saves) return null;
    return this.write(why).then((ok) => {
      if (!ok) this.notify(`Could not save: ${this.unavailable ?? 'the store failed'}`, true);
      else if (why === 'failure')
        this.notify(`Attempt ${this.attempt.number} ended in a fall: saved as fallen`, false);
      return ok;
    });
  }

  /** The player's save: refused in a fight, or when saving is unavailable. */
  async save(): Promise<SessionResult> {
    if (!this.saves) return { ok: false, text: `Cannot save: ${this.unavailable}` };
    const no = this.keeper.ask(this.host.fight());
    if (no) return { ok: false, text: no };
    const ok = await this.write('manual');
    return ok
      ? { ok: true, text: `Saved attempt ${this.attempt.number}` }
      : { ok: false, text: `Could not save: ${this.unavailable ?? 'the store failed'}` };
  }

  /**
   * Back to the newest save: refused when there is none, when it cannot be read, or when its
   * attempt ended in a fall.
   */
  async load(): Promise<SessionResult> {
    if (!this.saves) return { ok: false, text: `Cannot load: ${this.unavailable}` };
    const entries = await this.run((s) => s.entries());
    if (!entries) return { ok: false, text: `Cannot load: ${this.unavailable}` };
    const newest = entries[0];
    if (!newest) return { ok: false, text: 'Nothing saved yet' };
    if (!newest.ok) return { ok: false, text: `Cannot load: ${newest.reason}` };
    const a = newest.save.game.attempt!;
    // The fall's own write may have failed: the attempt is over all the same.
    if (
      a.outcome === 'failed' ||
      (this.attempt.outcome === 'failed' && a.number === this.attempt.number)
    )
      return { ok: false, text: `Attempt ${a.number} ended in a fall; it cannot be loaded` };
    const notes = [...newest.notes];
    this.restore(newest.save, notes);
    return {
      ok: true,
      text: `Loaded attempt ${a.number} · the vargar are quiet for ${SAVE_RULES.quiet} s${said(notes)}`,
    };
  }

  /**
   * Puts the game as `save` has it. Its character comes along unless the creator kept one after
   * the slot was written: then that one stands, and the host is handed the save without its own.
   */
  private restore(save: ProvingSave, notes: string[]): void {
    const kept = this.host.characterKeptAt?.() ?? null;
    let s = save;
    if (save.game.character && kept !== null && kept > save.savedAt) {
      const { character: _older, ...game } = save.game;
      s = { ...save, game };
    }
    this.host.restore(s, notes);
    this.keeper.resume(save.game.attempt!);
    this.highest = Math.max(this.highest, save.game.attempt!.number);
    this.savedAt = save.savedAt;
    this.lastWhy = null;
  }

  /** The readout's line: the attempt, the last save and the next autosave. */
  status(): string {
    const a = this.attempt;
    if (this.unavailable) return `#${a.number} · ${this.unavailable}`;
    if (a.outcome === 'failed') return `#${a.number} fallen`;
    const ago =
      this.savedAt === null
        ? 'not saved'
        : `saved ${Math.max(0, Math.round(this.host.wall() - this.savedAt))} s ago`;
    return `#${a.number} · ${ago} · auto in ${Math.ceil(this.keeper.autosaveIn)} s`;
  }

  /** Lets the queued writes finish (the tests, and the page's close). */
  settle(): Promise<unknown> {
    return this.queue;
  }
}
