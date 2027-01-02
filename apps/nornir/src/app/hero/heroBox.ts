/** The heroes on the start screen (WP-3.37, P-097): who there is, going on, making another, files and copies. */
import { callingOf, LEVELS } from '../../game/classes';
import { peopleById } from '../../game/character/peoples';
import { pagesOf, placeWords } from '../../game/hero';
import type { HeroRead, HeroRecord, LogPart } from '../../game/hero';
import type { HeroCopy } from './store';

export interface HeroBoxEvents {
  /** Plays this one: on from its place, or to choose a realm first. */
  goOn(id: string): void;
  make(): void;
  /** Opens the creator on the chosen one. */
  looks(): void;
  /** Writes one to a file. */
  save(id: string): void;
  read(file: File): void;
  /** Lets one go (the box has asked twice). */
  remove(id: string): Promise<void>;
  copies(id: string): Promise<HeroCopy[]>;
  /** Those who were let go. */
  gone(): Promise<HeroCopy[]>;
  restore(copy: HeroCopy): void;
}

/** How long a second click is waited for (ms). */
const CONFIRM = 3000;

/** What a hero is, in two words: `Level 7 Healer`. */
export function levelWords({ training: t }: Pick<HeroRecord, 'training'>): string {
  if (!t) return 'New';
  const word = callingOf(t.class, t.level);
  return `Level ${t.level} ${word[0].toUpperCase()}${word.slice(1)}`;
}

export function heroWords(h: HeroRecord): { who: string; where: string } {
  const { name, people } = h.character.appearance;
  return {
    who: `${name} · ${peopleById(people)?.name ?? people} · ${levelWords(h)}`,
    where: h.place ? `${placeWords(h.place)} · ${playedWords(h.played)}` : 'Choose a realm above.',
  };
}

export function playedWords(s: number): string {
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} min played` : `${Math.floor(min / 60)} h ${min % 60} min played`;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const button = (text: string, act: () => void, title = '') => {
  const b = el('button', '', text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', act);
  return b;
};

/** The first pages of one's log book. */
export const logPages = (log: LogPart): HTMLElement[] =>
  pagesOf(log).flatMap(({ title, rows }) => {
    const page = el('dl', 'wg-hero-log');
    for (const { what, said } of rows) page.append(el('dt', '', what), el('dd', '', said));
    return [el('div', 'wg-hero-log-title', title), page];
  });

/** A line for a copy; `gone` for one of a hero that was let go. */
export function copyWords(c: HeroCopy, gone: boolean): string {
  const level = (c.hero.training as { level?: unknown } | undefined)?.level;
  const looks = (c.hero.character as { appearance?: { name?: unknown } } | undefined)?.appearance;
  return [
    gone ? String(looks?.name ?? 'A hero') : '',
    new Date(c.at * 1000).toLocaleString(),
    typeof level === 'number' ? `level ${level}` : '',
    gone ? '' : c.why,
  ]
    .filter(Boolean)
    .join(' · ');
}

export class HeroBox {
  private readonly list = el('div', 'wg-heroes');
  private readonly more = el('div', 'wg-hero-more');
  private readonly file = el('input');
  /** The hero whose copies are shown, `log` and one whose book is, or 'gone' for those let go. */
  private open: string | null = null;

  constructor(
    parent: HTMLElement,
    private readonly on: HeroBoxEvents,
  ) {
    this.file.type = 'file';
    this.file.accept = '.json,application/json';
    this.file.hidden = true;
    this.file.addEventListener('change', () => {
      const [f] = this.file.files ?? [];
      this.file.value = '';
      if (f) on.read(f);
    });
    const row = el('div', 'wg-row');
    row.append(
      button('New hero', () => on.make()),
      button('Import', () => this.file.click(), 'Reads a hero that was saved to a file'),
      button(
        'Deleted heroes',
        () => void this.show('gone'),
        'Heroes you deleted, to restore one of them',
      ),
      this.file,
    );
    parent.append(this.list, row, this.more);
  }

  /** Lists them; `chosen` is the one that walks. */
  set(heroes: readonly (HeroRead & { id: string })[], chosen: string | null): void {
    if (this.open) void this.show(null);
    this.list.replaceChildren(
      ...(heroes.length
        ? heroes.map((h) => this.row(h, h.id === chosen))
        : [el('div', 'wg-note', 'None yet: choose a realm, and make one on the way.')]),
    );
  }

  private row(h: HeroRead & { id: string }, chosen: boolean): HTMLElement {
    const row = el('div', `wg-save-row${chosen ? ' wg-hero-chosen' : ''}`);
    const text = el('div', 'wg-save-text');
    row.append(text);
    const go = el('div', 'wg-row');
    if (h.ok) {
      const { who, where } = heroWords(h.hero);
      text.append(el('div', '', who), el('div', 'wg-note', where));
      const level = h.hero.training?.level ?? 1;
      const play = button(h.hero.place ? 'Play' : 'Select', () => this.on.goOn(h.id));
      if (chosen && h.hero.place) play.className = 'wg-primary';
      if (h.hero.place || !chosen) go.append(play);
      if (chosen)
        go.append(
          button(
            level < LEVELS.classAt ? 'Edit' : level === LEVELS.classAt ? 'Class' : 'Appearance',
            () => this.on.looks(),
            level > LEVELS.classAt ? 'Name and appearance' : 'Name, class and appearance',
          ),
        );
      go.append(
        button('Export', () => this.on.save(h.id), 'Saves the hero to a file'),
        ...(h.hero.log?.evenings.length
          ? [button('Log book', () => this.pages(h.hero), 'What this hero has done')]
          : []),
        button(
          'Backups',
          () => void this.show(h.id),
          'Earlier states of this hero, to go back to one',
        ),
      );
    } else text.append(el('div', '', h.name), el('div', 'wg-note', h.reason));
    go.append(this.twice('Delete', 'Delete?', () => void this.on.remove(h.id)));
    row.append(go);
    return row;
  }

  /** The first pages of one's log book under the list, closed by a second click. */
  private pages({ id, log }: HeroRecord): void {
    const key = `log ${id}`;
    this.open = this.open === key ? null : key;
    this.more.replaceChildren();
    if (!this.open || !log) return;
    this.more.append(...logPages(log));
  }

  /** The copies of one under the list, closed by a second click. */
  private async show(of: string | null): Promise<void> {
    this.open = of === this.open ? null : of;
    this.more.replaceChildren();
    const now = this.open;
    if (now === null) return;
    const copies = await (now === 'gone' ? this.on.gone() : this.on.copies(now));
    if (this.open !== now) return;
    if (copies.length === 0)
      this.more.append(
        el('div', 'wg-note', now === 'gone' ? 'No deleted heroes.' : 'No backups yet.'),
      );
    for (const c of copies) {
      const row = el('div', 'wg-save-row');
      const text = el('div', 'wg-save-text wg-note', copyWords(c, now === 'gone'));
      const back = () => this.on.restore(c);
      row.append(
        text,
        now === 'gone' ? button('Restore', back) : this.twice('Restore', 'Restore?', back),
      );
      this.more.append(row);
    }
  }

  private twice(text: string, ask: string, act: () => void): HTMLButtonElement {
    let armed = 0;
    const b = button(text, () => {
      if (armed) {
        clearTimeout(armed);
        armed = 0;
        b.textContent = text;
        return act();
      }
      b.textContent = ask;
      armed = window.setTimeout(() => {
        armed = 0;
        b.textContent = text;
      }, CONFIRM);
    });
    return b;
  }
}
