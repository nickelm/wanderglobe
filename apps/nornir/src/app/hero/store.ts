/**
 * Where the heroes are kept (WP-3.37, P-097): one record each in the world database, and beside them the
 * last states of each as copies, so that a mistake of a build or of a player can be taken back. A hero
 * also goes into a file and comes back from one.
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec } from '@nickelm/wanderglobe/world';
import { CHARACTER_READERS } from '../../game/character/player';
import { readHero, writeHero } from '../../game/hero';
import type { HeroRead, HeroRecord } from '../../game/hero';
import type { LastWord } from './lastWord';

/** Their object stores; the names and key paths never change. */
export const HERO_STORE: GameStoreSpec = { name: 'heroes', keyPath: 'id' };
export const COPY_STORE: GameStoreSpec = { name: 'heroCopies', keyPath: 'id' };

/** How many copies of a hero are kept. */
export const COPIES = 10;
/** The mark of a file with a hero in it. */
export const FILE_KIND = 'nornir-hero';

type Raw = Record<string, unknown>;

/** An earlier state of a hero. */
export interface HeroCopy {
  id: string;
  /** The hero's. */
  of: string;
  /** When it was put by (s since the Unix epoch), and why, in words. */
  at: number;
  why: string;
  /** The record as it was stored, read only when it is taken up again. */
  hero: Raw;
}

export class HeroStore {
  private readonly heroes: GameStore<Raw>;
  private readonly copies: GameStore<HeroCopy>;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(factory: IDBFactory = indexedDB) {
    this.heroes = new GameStore<Raw>(HERO_STORE, factory);
    this.copies = new GameStore<HeroCopy>(COPY_STORE, factory);
  }

  /** All of them, the one played last first; one that cannot be read comes with the reason. */
  async all(): Promise<(HeroRead & { id: string })[]> {
    const at = (r: Raw) => (typeof r.savedAt === 'number' ? r.savedAt : 0);
    return (await this.heroes.getAll())
      .sort((a, b) => at(b) - at(a))
      .map((raw) => ({ id: String(raw.id), ...readHero(raw, CHARACTER_READERS) }));
  }

  async get(id: string): Promise<HeroRead | null> {
    const raw = await this.heroes.get(id);
    return raw && readHero(raw, CHARACTER_READERS);
  }

  /**
   * Writes a hero; false, and nothing written, where another window has written it since `known`, the
   * time this one last read or wrote it.
   */
  async put(hero: HeroRecord, known: number): Promise<boolean> {
    const there = await this.heroes.get(hero.id);
    if (typeof there?.savedAt === 'number' && there.savedAt > known) return false;
    await this.heroes.put(writeHero(hero));
    return true;
  }

  /**
   * Takes in what a page left of a hero as it closed. Null, and nothing written, where the hero has been let
   * go, cannot be read, or stands newer.
   */
  async hear({ hero, known }: LastWord): Promise<HeroRecord | null> {
    const read = readHero(hero, CHARACTER_READERS);
    if (!read.ok || !(await this.heroes.get(read.hero.id))) return null;
    return (await this.put(read.hero, known)) ? read.hero : null;
  }

  /** Puts a copy of what is stored of a hero by, and lets the oldest ones go. */
  async copy(id: string, why: string, at = Date.now() / 1000): Promise<void> {
    const hero = await this.heroes.get(id);
    if (!hero) return;
    const had = await this.copiesOf(id);
    // The same state twice would push a different one out.
    if (had[0]?.hero.savedAt === hero.savedAt) return;
    await this.copies.put({ id: `${id}/${String(hero.savedAt)}`, of: id, at, why, hero });
    for (const old of had.slice(COPIES - 1)) await this.copies.delete(old.id);
  }

  /** A hero's copies, the newest first. */
  async copiesOf(id: string): Promise<HeroCopy[]> {
    return (await this.copies.getAll()).filter((c) => c.of === id).sort((a, b) => b.at - a.at);
  }

  /** Takes a hero back to a copy; how it is now becomes a copy itself. */
  async restore(copy: HeroCopy, now = Date.now() / 1000): Promise<HeroRead> {
    const read = readHero(copy.hero, CHARACTER_READERS);
    if (!read.ok) return read;
    await this.copy(copy.of, 'before going back', now);
    await this.heroes.put({ ...copy.hero, savedAt: now });
    return (await this.get(copy.of))!;
  }

  /** Lets a hero go. Its copies stay, so that it can be had back (`gone`). */
  async remove(id: string): Promise<void> {
    await this.copy(id, 'let go');
    await this.heroes.delete(id);
  }

  /** The newest copy of each hero who was let go. */
  async gone(): Promise<HeroCopy[]> {
    const here = new Set((await this.heroes.getAll()).map((r) => r.id));
    const last = new Map<string, HeroCopy>();
    for (const c of await this.copies.getAll())
      if (!here.has(c.of) && (last.get(c.of)?.at ?? -Infinity) <= c.at) last.set(c.of, c);
    return [...last.values()].sort((a, b) => b.at - a.at);
  }

  /** A hero as the text of a file. */
  async file(id: string): Promise<string | null> {
    const hero = await this.heroes.get(id);
    return hero && JSON.stringify({ kind: FILE_KIND, hero }, null, 1);
  }

  /** Takes a hero from a file's text. One of the same id that is here already is put by first. */
  async take(text: string, now = Date.now() / 1000): Promise<HeroRead> {
    const no = (reason: string): HeroRead => ({ ok: false, reason, name: 'A hero' });
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return no('That file holds no hero.');
    }
    const { kind, hero } = (raw ?? {}) as { kind?: unknown; hero?: unknown };
    if (kind !== FILE_KIND) return no('That file holds no hero.');
    const read = readHero(hero, CHARACTER_READERS);
    if (!read.ok) return read;
    await this.copy(read.hero.id, 'before its file was read', now);
    await this.heroes.put({ ...(hero as Raw), savedAt: now });
    return (await this.get(read.hero.id))!;
  }

  close(): void {
    this.heroes.close();
    this.copies.close();
  }
}
