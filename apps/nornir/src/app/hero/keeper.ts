/**
 * The hero being played (WP-3.37, P-097): what the page tells it goes into the hero's record, and the
 * record into the store, every minute and whenever something is worth it.
 *
 * A hero is **on its journey** once the player goes on with it or begins with it in a realm. Any other walk
 * (a place of the list, a link, a saved walk, a challenge, a test with `?level=`) is a visit: it moves and
 * changes no hero, but for its looks, which the player changes for good wherever that is done.
 */
import { newSaveId } from '../saves';
import { putBy } from '../../game/finds';
import type { Pack } from '../../game/finds';
import type { CharacterRecord } from '../../game/character/record';
import type {
  HeroRead,
  HeroRecord,
  PlacePart,
  PointsPart,
  Realm,
  TrainingPart,
} from '../../game/hero';
import type { HeroStore } from './store';

/** What the page knows of the hero now; null while there is nothing worth keeping (a fight, a fall). */
export type Look = () => Pick<
  HeroRecord,
  'training' | 'learned' | 'pack' | 'log' | 'bars' | 'place'
> | null;

/** Seconds of play between two writings. */
export const KEEP_EVERY = 60;

const seconds = () => Date.now() / 1000;

export class HeroKeeper {
  /** The one on the start screen and in the world; null before there is any. */
  private now: HeroRecord | null = null;
  /** When this page last read or wrote each; what is newer another window wrote. */
  private readonly known = new Map<string, number>();
  private going = false;
  private since = 0;
  private copied = '';
  private writing: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: HeroStore,
    private readonly look: Look,
    private readonly say: (text: string) => void,
    private readonly clock = seconds,
    /** Told where and when the hero was, each time that is kept. */
    private readonly kept?: (place: Readonly<PlacePart>) => void,
  ) {}

  get hero(): Readonly<HeroRecord> | null {
    return this.now;
  }

  get onJourney(): boolean {
    return this.going;
  }

  /** Takes up a hero that was read. */
  take(hero: HeroRecord | null): void {
    this.going = false;
    this.now = hero;
    if (hero) this.known.set(hero.id, hero.savedAt);
    this.since = 0;
  }

  /** Makes one of a character, and keeps it. */
  async make(
    character: CharacterRecord,
    more: Partial<Pick<HeroRecord, 'training' | 'points' | 'bars'>> = {},
  ): Promise<HeroRecord> {
    const at = this.clock();
    const id = `hero-${newSaveId(at)}`;
    const hero: HeroRecord = { v: 1, id, madeAt: at, savedAt: at, played: 0, character, ...more };
    this.take(hero);
    await this.write();
    return this.now ?? hero;
  }

  /**
   * The hero sets out or goes on. What is stored of it is put by once a visit and before its world changes
   * under it.
   */
  set(realm?: Realm, why = 'before this visit'): void {
    if (!this.now) return;
    this.going = true;
    this.since = 0;
    if (realm) this.now = { ...this.now, realm };
    this.copy(why);
  }

  /** The walk is another's from here on. */
  async leave(): Promise<void> {
    if (!this.going) return;
    // What is kept is how things stand now, before the walk goes elsewhere.
    const kept = this.keep();
    this.going = false;
    await kept;
  }

  /** Each frame of the hero's journey; `dt` in real seconds. */
  play(dt: number): void {
    if (!this.going || !this.now) return;
    this.now = { ...this.now, played: this.now.played + dt };
    this.since += dt;
    if (this.since >= KEEP_EVERY && this.look()) void this.keep();
  }

  /** Something worth it has happened: the hero is kept at the next moment that is one. */
  soon(): void {
    this.since = KEEP_EVERY;
  }

  /** Keeps the hero as it is; false where this is no moment for it, or it could not be written. */
  async keep(): Promise<boolean> {
    if (!this.going || !this.now) return false;
    const seen = this.look();
    if (!seen) return false;
    const before = this.now.training?.level;
    this.now = { ...this.now, ...seen };
    this.since = 0;
    const kept = await this.write();
    if (kept && seen.place) this.kept?.(seen.place);
    const level = seen.training?.level;
    if (kept && level !== undefined && before !== undefined && level > before)
      this.copy(`at level ${level}`);
    return kept;
  }

  /** The hero as it is, for a page that goes and can wait for nothing; null where `keep` would not. */
  asItIs(): { hero: HeroRecord; known: number } | null {
    const seen = this.going && this.now ? this.look() : null;
    if (!seen || !this.now) return null;
    const known = this.known.get(this.now.id)!;
    return {
      hero: { ...this.now, ...seen, savedAt: Math.max(this.clock(), known + 0.001) },
      known,
    };
  }

  /** The hero is of another class, or has given its points otherwise, from here on. */
  async become(training: TrainingPart, points?: PointsPart): Promise<void> {
    if (!this.now) return;
    this.now = { ...this.now, training, ...(points ? { points } : {}) };
    await this.write();
  }

  /** The hero looks or is dressed otherwise, on a journey or not. */
  async dress(character: CharacterRecord, pack?: Pack): Promise<void> {
    if (!this.now) return;
    // What was taken off is in the bag now, so the two are kept together; the creator has no bag.
    const bag =
      pack && this.going
        ? pack
        : putBy(this.now.character.equipment, character.equipment, this.now.pack);
    this.now = { ...this.now, character, ...(bag ? { pack: bag } : {}) };
    await this.write();
  }

  private copy(why: string): void {
    const key = `${this.now?.id}/${why}`;
    if (!this.now || this.copied === key) return;
    this.copied = key;
    const { id } = this.now;
    this.inTurn(() => this.store.copy(id, why, this.clock())).catch((e: unknown) =>
      console.warn('No copy of the hero', e),
    );
  }

  /** One writing after the other, so that the newest stands last. */
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const next = this.writing.then(f);
    this.writing = next.catch(() => undefined);
    return next;
  }

  private async write(): Promise<boolean> {
    const hero = this.now!;
    return this.inTurn(async () => {
      // Two within a millisecond must not look alike.
      const known = this.known.get(hero.id)!;
      const at = Math.max(this.clock(), known + 0.001);
      const stored = { ...hero, savedAt: at };
      try {
        if (!(await this.store.put(stored, known))) {
          this.going = false;
          this.say('This hero is being played in another window; nothing more is kept here.');
          return false;
        }
      } catch (e) {
        console.warn('The hero could not be kept', e);
        this.say('Your hero could not be kept: the browser has no room for it.');
        return false;
      }
      this.known.set(hero.id, at);
      if (this.now?.id === hero.id) this.now = { ...this.now, savedAt: at };
      return true;
    });
  }
}

/** Whether a hero's world is made otherwise now. */
export const worldIsNew = (
  { world }: Pick<PlacePart, 'world'>,
  now: { generator: number; history: string },
): boolean =>
  world.generatorVersion !== now.generator || (!!world.history && world.history !== now.history);

/** The heroes that can be played, of those read. */
export const playable = (all: readonly HeroRead[]): HeroRecord[] =>
  all.flatMap((r) => (r.ok ? [r.hero] : []));
