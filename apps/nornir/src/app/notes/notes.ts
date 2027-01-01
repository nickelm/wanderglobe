/**
 * The notes a player leaves while playing (WP-3.37, P-097): a line of text with the place, the hour, the
 * hero and a picture of what was on the screen. They stay in the browser, and go to whoever builds the
 * game as one file: a page that any browser opens, with the same notes as data inside it.
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec } from '@nickelm/wanderglobe/world';
import type { LogPage } from '../../game/hero';

export const NOTE_STORE: GameStoreSpec = { name: 'notes', keyPath: 'id' };
export const NOTE_VERSION = 1;

export interface Note {
  v: 1;
  id: string;
  text: string;
  /** Seconds since the Unix epoch. */
  at: number;
  /** The view as Copy view has it: the heights, the seed, the place and the camera. */
  view: string;
  /** Where, when and who, in words. */
  where: string;
  hour: string;
  hero: string;
  /** A data URL, or empty where the browser gave no picture. */
  picture: string;
}

export class NoteStore {
  private readonly store: GameStore<Note>;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<Note>(NOTE_STORE, factory);
  }

  put(note: Note): Promise<void> {
    return this.store.put(note);
  }

  /** All of them, in the order they were written. */
  async all(): Promise<Note[]> {
    return (await this.store.getAll()).sort((a, b) => a.at - b.at);
  }

  async clear(): Promise<void> {
    for (const n of await this.store.getAll()) await this.store.delete(n.id);
  }
}

const SIGN: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};
const plain = (text: string): string => text.replace(/[&<>"]/g, (c) => SIGN[c]);
/** What holds the notes as data in the page. */
const DATA = 'nornir-notes';

/** The notes as one page, with what the hero's log book has to say of the time (WP-3.39). */
export function notesPage(
  notes: readonly Note[],
  app: string,
  log: readonly LogPage[] = [],
): string {
  const one = (n: Note, k: number) => {
    const link = n.view.slice(n.view.indexOf('?'));
    return `<article>
<h2>${k + 1}. ${plain(n.text) || 'A picture'}</h2>
<p>${[n.where, n.hour, n.hero, new Date(n.at * 1000).toISOString().slice(0, 16).replace('T', ' ')]
      .filter(Boolean)
      .map(plain)
      .join(' · ')}</p>
<p><a href="${plain(app + link)}">${plain(n.view)}</a></p>
${n.picture ? `<img src="${plain(n.picture)}" alt="">` : ''}
</article>`;
  };
  const told = ({ title, rows }: LogPage) => `<h2>${plain(title)}</h2>
<dl>${rows.map((r) => `<dt>${plain(r.what)}</dt><dd>${plain(r.said)}</dd>`).join('')}</dl>`;
  // Without the pictures, which stand in the page; `<` is written so that no text ends the script.
  const data = JSON.stringify(notes.map(({ picture: _, ...n }) => n)).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Notes from Nornir</title>
<style>body{font:16px/1.5 system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem}img{max-width:100%}h2{margin:2rem 0 0}p{margin:.25rem 0}</style>
<h1>Notes from Nornir</h1>
${log.map(told).join('\n')}
${notes.map(one).join('\n')}
<script type="application/json" id="${DATA}">${data}</script>
</html>
`;
}

/** The notes of such a page, without their pictures. */
export function notesIn(page: string): Omit<Note, 'picture'>[] {
  const m = new RegExp(`id="${DATA}">(.*?)</script>`, 's').exec(page);
  return m ? (JSON.parse(m[1]) as Omit<Note, 'picture'>[]) : [];
}
