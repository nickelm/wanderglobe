/**
 * The worlds a player has (P-094, WP-2.292a): a small record for each, by its seed, with a picture of its
 * globe; and which heroes are in which. The worlds themselves are made from their seeds and lie in the
 * engine's store, which the browser may empty at any time; nothing here depends on them.
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec } from '@nickelm/wanderglobe/world';
import type { HeroRead } from '../../game/hero';

export const WORLD_LIST: GameStoreSpec = { name: 'worldList', keyPath: 'seed' };

export interface WorldRecord {
  seed: string;
  v: 1;
  /** When it came into the list (s since the Unix epoch). */
  madeAt: number;
  /** Its globe, as the address of a picture's data; none before it has been open once. */
  picture?: string;
}

export type ListedHero = HeroRead & { id: string };

export interface WorldEntry {
  seed: string;
  picture?: string;
  heroes: readonly ListedHero[];
}

/** Where a hero is; null for one that has not begun, or cannot be read. */
export const worldOf = (h: ListedHero): string | null =>
  h.ok && h.hero.place ? String(h.hero.place.world.params.seed) : null;

/**
 * The worlds, the one played last first, each with its heroes in the order they come in (the one played
 * last first); and the heroes of no world.
 */
export function worldsOf(
  kept: readonly WorldRecord[],
  heroes: readonly ListedHero[],
): { worlds: WorldEntry[]; homeless: ListedHero[] } {
  const last = (seed: string, madeAt: number) =>
    Math.max(
      madeAt,
      ...heroes.map((h) => (h.ok && worldOf(h) === seed ? h.hero.savedAt : -Infinity)),
    );
  const all = new Map(
    kept.map((w) => [w.seed, { seed: w.seed, picture: w.picture, at: w.madeAt }]),
  );
  for (const h of heroes) {
    const seed = worldOf(h);
    if (seed !== null && !all.has(seed)) all.set(seed, { seed, picture: undefined, at: -Infinity });
  }
  const worlds = [...all.values()]
    .map((w) => ({ ...w, at: last(w.seed, w.at) }))
    .sort((a, b) => b.at - a.at)
    .map(({ seed, picture }) => ({
      seed,
      ...(picture ? { picture } : {}),
      heroes: heroes.filter((h) => worldOf(h) === seed),
    }));
  return { worlds, homeless: heroes.filter((h) => worldOf(h) === null) };
}

/** A seed as the player writes it: without the spaces round it, and no longer than a name; null for none. */
export const seedOf = (text: string): string | null => text.trim().slice(0, 40) || null;

/** A seed nobody chose: a whole number that is easily read out. */
export const anySeed = (): string => String(1 + Math.floor(Math.random() * 999_999));

export class WorldList {
  private readonly store: GameStore<WorldRecord>;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<WorldRecord>(WORLD_LIST, factory);
  }

  async all(): Promise<WorldRecord[]> {
    return (await this.store.getAll()).filter((w) => w.v === 1 && typeof w.seed === 'string');
  }

  /** Takes a world into the list, if it is not there. */
  async add(seed: string, now = Date.now() / 1000): Promise<void> {
    if (!(await this.store.get(seed))) await this.store.put({ seed, v: 1, madeAt: now });
  }

  async paint(seed: string, picture: string, now = Date.now() / 1000): Promise<void> {
    const had = await this.store.get(seed);
    await this.store.put({ ...(had ?? { seed, v: 1, madeAt: now }), picture });
  }

  remove(seed: string): Promise<void> {
    return this.store.delete(seed);
  }
}
