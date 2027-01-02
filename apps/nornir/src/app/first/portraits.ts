/**
 * The heroes' portraits on the first screen (D-1707): each drawn once as the hero looks now, without the
 * creator being open, and kept beside the heroes and not in them, for it can be drawn again at any time.
 * A hero that has changed its looks or its gear gets a new one the next time the screen shows.
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec } from '@nickelm/wanderglobe/world';
import type { CharacterRecord } from '../../game/character/record';
import type { ListedHero } from './worldList';

export const PORTRAITS: GameStoreSpec = { name: 'portraits', keyPath: 'id' };
/** Raise it where the pictures are drawn otherwise: all are then drawn anew. */
const MANNER = 1;

export interface Portrait {
  id: string;
  /** What it was drawn of (`markOf`). */
  of: string;
  /** The address of the picture's data. */
  picture: string;
}

/** A short mark of a character: another as soon as anything of it is. */
export function markOf(c: CharacterRecord): string {
  const text = JSON.stringify(c);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${MANNER}/${text.length}/${(h >>> 0).toString(36)}`;
}

/** Draws characters one after the other; `done` gives back what that took. */
export interface Painter {
  paint(c: CharacterRecord): Promise<string>;
  done(): void;
}

export class Portraits {
  private readonly store: GameStore<Portrait>;
  private readonly have = new Map<string, Portrait>();
  private wanted: readonly ListedHero[] = [];
  private read: Promise<void> | null = null;
  private running = false;
  /** Those that could not be drawn are left alone until they change. */
  private readonly failed = new Set<string>();

  constructor(
    private readonly painter: () => Promise<Painter>,
    /** Told after each that is new. */
    private readonly changed: () => void,
    /** Whether there is anybody to see them, and the page is not at something else. */
    private readonly may: () => boolean,
    factory: IDBFactory = indexedDB,
  ) {
    this.store = new GameStore<Portrait>(PORTRAITS, factory);
  }

  /** The picture of a hero, an old one while the new one is not there. */
  of(id: string): string | null {
    return this.have.get(id)?.picture ?? null;
  }

  /** The heroes there are, the one to be drawn first at the front. */
  async want(heroes: readonly ListedHero[]): Promise<void> {
    this.wanted = heroes;
    this.read ??= this.store.getAll().then((all) => {
      for (const p of all) this.have.set(p.id, p);
      if (all.length) this.changed();
    });
    await this.read;
    const ids = new Set(this.wanted.map((h) => h.id));
    for (const id of [...this.have.keys()])
      if (!ids.has(id)) {
        this.have.delete(id);
        await this.store.delete(id);
      }
    await this.go();
  }

  private next(): { id: string; of: string; c: CharacterRecord } | null {
    for (const h of this.wanted) {
      if (!h.ok) continue;
      const c = h.hero.character;
      const of = markOf(c);
      if (this.have.get(h.id)?.of !== of && !this.failed.has(of)) return { id: h.id, of, c };
    }
    return null;
  }

  /** Draws those that are missing, unless it is at it already or this is no moment for it. */
  async go(): Promise<void> {
    if (this.running || !this.may() || !this.next()) return;
    this.running = true;
    let painter: Painter | null = null;
    try {
      painter = await this.painter();
      for (let n = this.next(); n && this.may(); n = this.next()) {
        const { id, of, c } = n;
        try {
          const p = { id, of, picture: await painter.paint(c) };
          this.have.set(id, p);
          this.changed();
          await this.store.put(p);
        } catch (e) {
          this.failed.add(of);
          console.warn('No portrait', e);
        }
      }
    } finally {
      painter?.done();
      this.running = false;
    }
  }
}
