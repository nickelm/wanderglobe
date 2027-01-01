/**
 * What a closing page still gets down of its hero (D-1613). The database answers later than a page that is
 * closing can wait, so the hero goes as it is into the browser's small store, which writes at once. The next
 * page puts it into the database, unless what stands there is newer.
 */
import type { HeroRecord } from '../../game/hero';
import { writeHero } from '../../game/hero';

const KEY = 'nornir.lastWord';

export interface LastWord {
  hero: unknown;
  /** When the page had last read or written the hero; anything newer in the database stands. */
  known: number;
}

type Small = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const browsers = (): Small | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export class LastWords {
  constructor(private readonly store: Small | null = browsers()) {}

  /** One for each hero: two windows may close together. */
  set(hero: HeroRecord, known: number): void {
    try {
      const all = { ...this.read(), [hero.id]: { hero: writeHero(hero), known } };
      this.store?.setItem(KEY, JSON.stringify(all));
    } catch (e) {
      console.warn('The hero’s last word was not written', e);
    }
  }

  /** What was left, once. */
  take(): LastWord[] {
    const all = Object.values(this.read());
    try {
      this.store?.removeItem(KEY);
    } catch {
      // It stays, and is found to be old the next time.
    }
    return all.filter((w) => typeof w?.known === 'number');
  }

  private read(): Record<string, LastWord> {
    try {
      const all: unknown = JSON.parse(this.store?.getItem(KEY) ?? '{}');
      return all && typeof all === 'object' ? (all as Record<string, LastWord>) : {};
    } catch {
      return {};
    }
  }
}
