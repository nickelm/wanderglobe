/**
 * The first screen (P-094, WP-2.292a): the player's worlds at the left, the chosen one's heroes beside
 * them, and the realms a new hero may begin in. It is the interface's own (P-084): the skin's colors and
 * fonts. It shows what it is given and asks the host for the rest; nothing here knows the engine.
 */
import '../interface/interface.css';
import './first.css';
import { callingOf, CLASSES, LEVELS } from '../../game/classes';
import type { BaseId, ClassId } from '../../game/classes';
import { peopleById } from '../../game/character/peoples';
import { pointsLeft } from '../../game/rules';
import { worldName } from '../../naming/worldName';
import { placeWords } from '../../game/hero';
import type { HeroRecord } from '../../game/hero';
import { copyWords, logPages, playedWords } from '../hero/heroBox';
import type { HeroBoxEvents } from '../hero/heroBox';
import { el } from '../interface/dom';
import { iconPicture } from '../interface/icons';
import type { IconId } from '../interface/icons';
import type { Beginning } from '../levels/beginHere';
import { anySeed, seedOf, worldOf, worldsOf } from './worldList';
import type { ListedHero, WorldEntry, WorldRecord } from './worldList';

export interface FirstHost {
  /** What may be asked of a hero (`Heroes.does`). */
  heroes: HeroBoxEvents;
  /** Makes one the hero that walks, without going anywhere; false if it cannot be. */
  take(id: string): Promise<boolean>;
  /** Opens a world, and makes it first where there is none of it; false if it was not to be. */
  open(seed: string): Promise<boolean>;
  /** Forgets a world, which has no heroes any more. */
  forget(seed: string): Promise<void>;
  /** Makes a hero and begins with it in a realm of the open world. */
  beginNew(way: number): Promise<void>;
  /** Begins with the hero that was taken. */
  begin(way: number): void;
  /** A hero's portrait, as the address of a picture's data; null while there is none. */
  portrait(id: string): string | null;
}

const SIGNS: Readonly<Record<ClassId, IconId>> = {
  tank: 'shield',
  lightTank: 'axe',
  mage: 'flame',
  summoner: 'spiral',
  priest: 'heart',
  shaman: 'leaf',
  archer: 'bow',
  assassin: 'dagger',
};
const BASE_SIGNS: Readonly<Record<BaseId, IconId>> = {
  fighter: 'sword',
  caster: 'staff',
  healer: 'heart',
  rogue: 'dagger',
};
/** The tiles' tints of the skin. */
const TINTS: Readonly<Record<BaseId, string>> = {
  fighter: 'red',
  caster: 'blue',
  healer: 'green',
  rogue: 'violet',
};
const REALMS = { norse: 'Norse', celtic: 'Celtic', english: 'English' } as const;

const clock = (d: Date) =>
  d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** When it was played last, in the player's own days: `today, 14:05`, `Aug 16`. Both in s. */
export function lastWords(at: number, now: number): string {
  const then = new Date(at * 1000);
  const today = new Date(now * 1000);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (then >= midnight) return `today, ${clock(then)}`;
  if (then >= new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1))
    return `yesterday, ${clock(then)}`;
  return then.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}

const nameOf = (h: ListedHero): string => (h.ok ? h.hero.character.appearance.name : h.name);

/** What a hero is, after its name. */
export function whatWords(h: HeroRecord): string {
  const people = h.character.appearance.people;
  const t = h.training;
  return [
    peopleById(people)?.name ?? people,
    t ? `${callingOf(t.class, t.level)} of level ${t.level}` : 'new to the world',
    h.realm && REALMS[h.realm],
  ]
    .filter(Boolean)
    .join(' · ');
}

const big = (word: string): string => word[0].toUpperCase() + word.slice(1);

/** What a hero is, in two words: `Level 7 Healer`. */
export const levelWords = ({ training: t }: HeroRecord): string =>
  t ? `Level ${t.level} ${big(callingOf(t.class, t.level))}` : 'New';

/** A button that waits for the whole click, so that it also hears the keyboard. */
function press(cls: string, act: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const b = el(cls, 'button', ...children);
  b.type = 'button';
  b.addEventListener('click', act);
  return b;
}

/** The sign of a hero's class, in its kind's tint. */
function face(h: ListedHero, size: number): HTMLElement {
  const t = h.ok ? h.hero.training : undefined;
  const base = t ? CLASSES[t.class].base : 'fighter';
  const sign = !t ? 'person' : t.level < LEVELS.classAt ? BASE_SIGNS[base] : SIGNS[t.class];
  const tile = el('first-face', 'span', iconPicture(sign, { size: Math.round(0.62 * size) }));
  tile.style.width = tile.style.height = `${size}px`;
  tile.style.background = `var(--tile-${t ? TINTS[base] : 'plain'})`;
  return tile;
}

/** What the right side shows under the chosen hero. */
type Open = { kind: 'log' | 'copies'; of: string } | { kind: 'gone' } | null;

export class FirstScreen {
  readonly el = el('ni first');
  private readonly worldsEl = el('first-worlds', 'nav');
  private readonly mainEl = el('first-main', 'main');
  private readonly newsEl = el('first-news');
  private readonly file = el('', 'input');
  private readonly portrait = el('first-portrait', 'img');
  private kept: readonly WorldRecord[] = [];
  private all: readonly ListedHero[] = [];
  private worlds: WorldEntry[] = [];
  private homeless: ListedHero[] = [];
  /** The chosen world and hero. */
  private seed: string | null = null;
  private hero: string | null = null;
  /** Asked for the seed of a new world. */
  private making = false;
  /** Asked whether the chosen world is to go. */
  private going = false;
  /** Who is to begin in a realm: a hero, or `new`; null while nobody is. */
  private beginner: string | null = null;
  private realms: readonly Beginning[] = [];
  private realmLine = '';
  private more: Open = null;
  /** Counts the answers waited for, so that a late one is dropped. */
  private asked = 0;
  private busy = false;

  constructor(
    private readonly host: FirstHost,
    private readonly now: () => number = () => Date.now() / 1000,
  ) {
    this.portrait.alt = '';
    this.file.type = 'file';
    this.file.accept = '.json,application/json';
    this.file.hidden = true;
    this.file.addEventListener('change', () => {
      const [f] = this.file.files ?? [];
      this.file.value = '';
      if (f) host.heroes.read(f);
    });
    this.newsEl.setAttribute('role', 'status');
    this.worldsEl.setAttribute('aria-label', 'Worlds');
    this.el.append(
      el('first-title', 'h1', 'Nornir'),
      this.worldsEl,
      this.mainEl,
      this.newsEl,
      this.file,
    );
    // On the page, for what had the focus may be gone with what was drawn before.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.el.hidden) return;
      if (this.making || this.going || this.beginner || this.more) this.back();
    });
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  set visible(on: boolean) {
    if (on && this.el.hidden) this.back();
    this.el.hidden = !on;
  }

  /** The worlds and heroes there are; either may come first. */
  set({
    worlds,
    heroes,
  }: {
    worlds?: readonly WorldRecord[];
    heroes?: readonly ListedHero[];
  }): void {
    this.kept = worlds ?? this.kept;
    const before = new Set(this.all.map((h) => h.id));
    const fresh = this.all.length ? heroes?.find((h) => !before.has(h.id)) : undefined;
    this.all = heroes ?? this.all;
    ({ worlds: this.worlds, homeless: this.homeless } = worldsOf(this.kept, this.all));
    // One that has just come (from a file, or back again) is the one to look at.
    if (fresh) {
      this.seed = worldOf(fresh) ?? this.seed;
      this.hero = fresh.id;
    }
    this.draw();
  }

  /** Turns to a world, if it is in the list or comes into it. */
  choose(seed: string): void {
    if (seed === this.seed) return;
    this.seed = seed;
    this.hero = null;
    this.back();
  }

  /** The realms of the open world, or why there are none (yet). */
  setRealms(realms: readonly Beginning[], line: string): void {
    this.realms = realms;
    this.realmLine = line;
    if (this.beginner) this.draw();
  }

  /** A portrait has come: into its place, for somebody may be writing in a field meanwhile. */
  repaint(): void {
    const picture = this.hero && this.host.portrait(this.hero);
    if (!picture) return;
    this.portrait.src = picture;
    this.portrait.hidden = false;
  }

  say(text: string): void {
    this.newsEl.textContent = text;
  }

  /** Leaves what was begun for the list. */
  private back(): void {
    this.making = this.going = this.busy = false;
    this.beginner = this.more = null;
    this.asked++;
    this.draw();
  }

  private get world(): WorldEntry | null {
    return this.worlds.find((w) => w.seed === this.seed) ?? null;
  }

  /** The chosen world's heroes, and those who have begun nowhere. */
  private get heroes(): readonly ListedHero[] {
    return [...(this.world?.heroes ?? []), ...this.homeless];
  }

  // ---- What the buttons do.

  private async open(seed: string): Promise<boolean> {
    this.busy = true;
    this.say('');
    const asked = ++this.asked;
    const there = await this.host.open(seed);
    if (asked !== this.asked) return false;
    this.busy = false;
    return there;
  }

  private async makeWorld(text: string): Promise<void> {
    if (this.busy) return;
    const seed = seedOf(text) ?? anySeed();
    if (!(await this.open(seed))) return this.draw();
    this.making = false;
    this.seed = seed;
    this.hero = null;
    // There is nobody in a new world: on to who shall be.
    this.beginner = this.heroes.length ? null : 'new';
    this.draw();
  }

  private async toRealms(who: string): Promise<void> {
    const { seed } = this;
    if (this.busy || seed === null) return;
    if (await this.open(seed)) this.beginner = who;
    this.draw();
  }

  private async inRealm(way: number): Promise<void> {
    const who = this.beginner;
    if (who === null || this.busy) return;
    this.busy = true;
    try {
      if (who === 'new') await this.host.beginNew(way);
      else if (await this.host.take(who)) this.host.begin(way);
    } finally {
      this.busy = false;
    }
  }

  private async removeWorld(w: WorldEntry): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const h of w.heroes) await this.host.heroes.remove(h.id);
      await this.host.forget(w.seed);
    } finally {
      this.seed = this.hero = null;
      this.back();
    }
  }

  private toggle(open: Exclude<Open, null>): void {
    const same = this.more?.kind === open.kind;
    this.more = same ? null : open;
    this.draw();
  }

  // ---- Drawing. All of it anew, for it changes only as something is pressed.

  private draw(): void {
    if (!this.world) this.seed = this.worlds[0]?.seed ?? null;
    if (!this.heroes.some((h) => h.id === this.hero)) this.hero = this.heroes[0]?.id ?? null;
    const at = document.activeElement;
    const key = at instanceof HTMLElement && this.el.contains(at) ? at.dataset.key : undefined;
    this.drawWorlds();
    this.mainEl.replaceChildren(
      ...(!this.world
        ? this.welcome()
        : this.beginner
          ? this.realmPage(this.world)
          : this.heroPage(this.world)),
    );
    if (key) this.el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
  }

  private drawWorlds(): void {
    const cards = this.worlds.map((w) => {
      const globe = el('first-globe', 'span');
      if (w.picture) globe.style.backgroundImage = `url(${w.picture})`;
      const faces = el('first-faces', 'span', ...w.heroes.slice(0, 5).map((h) => face(h, 24)));
      if (w.heroes.length > 5) faces.append(`+${w.heroes.length - 5}`);
      if (!w.heroes.length) faces.append('No heroes yet');
      const card = press(
        'first-world',
        () => this.choose(w.seed),
        globe,
        el('first-world-text', 'span', el('first-name', 'b', worldName(w.seed)), faces),
      );
      card.title = `Seed ${w.seed}`;
      card.dataset.key = `world ${w.seed}`;
      card.setAttribute('aria-pressed', String(w.seed === this.seed));
      return card;
    });
    this.worldsEl.replaceChildren(el('first-heading', 'h2', 'Worlds'), ...cards, this.maker());
  }

  /** The button for a new world, or its form. */
  private maker(): HTMLElement {
    if (!this.making && this.worlds.length) {
      const b = press(
        'first-add',
        () => {
          this.making = true;
          this.draw();
          this.worldsEl.querySelector('input')?.focus();
        },
        iconPicture('plus', { size: 22 }),
        'New world',
      );
      b.dataset.key = 'new world';
      return b;
    }
    const seed = el('ni-field first-seed', 'input');
    seed.type = 'text';
    seed.maxLength = 40;
    seed.spellcheck = false;
    seed.autocomplete = 'off';
    seed.placeholder = 'Any word or number';
    const make = el('ni-button ni-main', 'button', 'Make the world');
    make.type = 'submit';
    const form = el(
      'first-maker',
      'form',
      el('', 'label', 'Seed', seed),
      el('first-note', 'p', 'The same seed makes the same world. Leave it empty for a surprise.'),
      el('first-row', 'div', make),
    );
    if (this.worlds.length) form.lastElementChild!.append(this.button('Cancel', () => this.back()));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.makeWorld(seed.value);
    });
    return form;
  }

  private button(text: string, act: () => void, title = ''): HTMLButtonElement {
    const b = press('ni-button', act, text);
    b.title = title;
    b.dataset.key = text;
    return b;
  }

  private welcome(): HTMLElement[] {
    return [
      el('first-heading', 'h2', 'No world yet'),
      el(
        'first-note',
        'p',
        'Make one at the left. Then choose a realm, and a hero to begin in it.',
      ),
      el('first-row', 'div', ...this.fileButtons()),
      ...this.morePage(),
    ];
  }

  private fileButtons(): HTMLElement[] {
    return [
      this.button(
        'Import a hero',
        () => this.file.click(),
        'Reads a hero that was saved to a file',
      ),
      this.button(
        'Deleted heroes',
        () => this.toggle({ kind: 'gone' }),
        'Heroes you deleted, to restore one of them',
      ),
    ];
  }

  private heroPage(w: WorldEntry): HTMLElement[] {
    const chosen = this.heroes.find((h) => h.id === this.hero);
    const head = el('first-row first-head', 'div', el('first-heading', 'h2', worldName(w.seed)));
    head.append(
      el('first-note first-seed-of', 'span', `Seed ${w.seed}`),
      ...this.fileButtons(),
      this.button('Delete world', () => {
        this.going = !this.going;
        this.draw();
      }),
    );
    const add = press(
      'first-hero first-add',
      () => void this.toRealms('new'),
      iconPicture('plus', { size: 30 }),
      'New hero',
    );
    add.dataset.key = 'new hero';
    const row = el(
      'first-heroes',
      'div',
      ...this.heroes.map((h) => {
        const card = press(
          'first-hero',
          () => {
            this.hero = h.id;
            this.more = null;
            this.draw();
          },
          face(h, 56),
          el('first-name', 'b', nameOf(h)),
          el('first-note', 'span', h.ok ? levelWords(h.hero) : 'Not readable'),
        );
        card.dataset.key = `hero ${h.id}`;
        card.setAttribute('aria-pressed', String(h.id === this.hero));
        return card;
      }),
      add,
    );
    return [
      head,
      ...(this.going ? [this.goingForm(w)] : []),
      chosen
        ? this.chosenCard(chosen)
        : el(
            'first-note',
            'p',
            'Nobody lives here yet. Make a hero, and choose a realm to begin in.',
          ),
      row,
      ...this.morePage(),
    ];
  }

  private chosenCard(h: ListedHero): HTMLElement {
    const text = el('first-chosen-text', 'div', el('first-hero-name', 'h3', nameOf(h)));
    const acts = el('first-row', 'div');
    const card = el('first-chosen', 'section', face(h, 132), text);
    const remove = this.twice('Delete', 'Delete this hero?', () => {
      void this.host.heroes.remove(h.id);
    });
    if (!h.ok) {
      text.append(el('first-note', 'p', h.reason));
      acts.append(remove);
      text.append(acts);
      return card;
    }
    const { hero } = h;
    const { place } = hero;
    text.append(
      el('', 'p', whatWords(hero)),
      el(
        'first-note',
        'p',
        place
          ? `${placeWords(place)} · last played ${lastWords(hero.savedAt, this.now())} · ${playedWords(hero.played)} in all`
          : 'Has not begun yet: choose a realm.',
      ),
    );
    const play = press(
      'ni-button ni-main first-play',
      () => (place ? this.host.heroes.goOn(h.id) : void this.toRealms(h.id)),
      place ? 'Play' : 'Choose a realm',
    );
    play.dataset.key = 'play';
    const level = hero.training?.level ?? 1;
    const left = hero.training ? pointsLeft(hero.points?.given ?? {}) : 0;
    if (left > 0)
      text.append(
        el(
          'first-note',
          'p',
          `${left} attribute ${left === 1 ? 'point' : 'points'} to spend, under “Class and looks”.`,
        ),
      );
    acts.append(
      this.button(
        level <= LEVELS.classAt || left > 0 ? 'Class and looks' : 'Looks',
        () => void this.host.take(h.id).then((ok) => ok && this.host.heroes.looks()),
      ),
      ...(hero.log?.evenings.length
        ? [this.button('Log book', () => this.toggle({ kind: 'log', of: h.id }))]
        : []),
      this.button(
        'Backups',
        () => this.toggle({ kind: 'copies', of: h.id }),
        'Earlier states of this hero, to go back to one',
      ),
      this.button('Export', () => this.host.heroes.save(h.id), 'Saves the hero to a file'),
      remove,
    );
    text.append(play, acts);
    this.portrait.hidden = true;
    this.repaint();
    card.append(this.portrait);
    return card;
  }

  private realmPage(w: WorldEntry): HTMLElement[] {
    const who = this.all.find((h) => h.id === this.beginner);
    return [
      el(
        'first-row first-head',
        'div',
        el(
          'first-heading',
          'h2',
          who ? `Where does ${nameOf(who)} begin?` : 'Where does the new hero begin?',
        ),
        this.button('Back', () => this.back()),
      ),
      el(
        'first-note',
        'p',
        this.realms.length
          ? `The realms of ${worldName(w.seed)}, each at war with the others.`
          : this.realmLine,
      ),
      el(
        'first-realms',
        'div',
        ...this.realms.map((r) => {
          const b = press(
            'first-realm',
            () => void this.inRealm(r.way),
            el('first-name', 'b', r.realm),
            el('', 'span', r.kind),
            el('first-note', 'span', `Begins in ${r.village}`),
          );
          b.dataset.key = `realm ${r.way}`;
          return b;
        }),
      ),
    ];
  }

  /** Whether a world is to go: with heroes in it, only for who writes its name. */
  private goingForm(w: WorldEntry): HTMLElement {
    const n = w.heroes.length;
    const go = el('ni-button ni-main', 'button', 'Delete');
    go.type = 'submit';
    const name = worldName(w.seed);
    const seed = el('ni-field', 'input');
    seed.type = 'text';
    seed.autocomplete = 'off';
    go.disabled = n > 0;
    seed.addEventListener(
      'input',
      () => (go.disabled = seed.value.trim().toLowerCase() !== name.toLowerCase()),
    );
    const form = el(
      'first-going',
      'form',
      el(
        '',
        'p',
        n
          ? `${n === 1 ? 'Its hero goes' : `Its ${n} heroes go`} with it, and can be restored from “Deleted heroes”. Write ${name} to delete it.`
          : 'Delete this world? The same seed makes it again.',
      ),
      el(
        'first-row',
        'div',
        ...(n ? [seed] : []),
        go,
        this.button('Keep it', () => this.back()),
      ),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!go.disabled) void this.removeWorld(w);
    });
    return form;
  }

  /** The log book, or the copies, which come a moment later. */
  private morePage(): HTMLElement[] {
    const { more } = this;
    if (!more) return [];
    const box = el('first-more', 'section');
    if (more.kind === 'log') {
      const h = this.all.find((one) => one.id === more.of);
      if (h?.ok && h.hero.log) box.append(...logPages(h.hero.log));
      return [box];
    }
    const gone = more.kind === 'gone';
    void (gone ? this.host.heroes.gone() : this.host.heroes.copies(more.of)).then((copies) => {
      if (this.more !== more) return;
      const back = (c: (typeof copies)[number]) => this.host.heroes.restore(c);
      box.replaceChildren(
        el('first-name', 'b', gone ? 'Deleted heroes' : 'Backups'),
        ...copies.map((c) =>
          el(
            'first-row',
            'div',
            el('', 'span', copyWords(c, gone)),
            gone
              ? this.button('Restore', () => back(c))
              : this.twice('Restore', 'Restore this?', () => back(c)),
          ),
        ),
      );
      if (!copies.length) box.append(el('first-note', 'p', 'None.'));
    });
    return [box];
  }

  /** A button that asks once more. */
  private twice(text: string, ask: string, act: () => void): HTMLButtonElement {
    let armed = 0;
    const b = this.button(text, () => {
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
      }, 3000);
    });
    return b;
  }
}
