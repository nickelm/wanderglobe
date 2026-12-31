/**
 * The bars and the book on the page (WP-2.244, P-074, D-1448).
 *
 * - **Three bars of ten**, the first the lowest: 1 to 0 alone, with Ctrl, with Alt. Locked, a press
 *   does what stands there. A place whose thing one cannot do any more is dim, and an empty one is
 *   not drawn but keeps its room, so that nothing moves.
 * - **The book** lists all one can do by kind. While it is open the bars are unlocked: drag from it to
 *   a place, from place to place, or off the bars to clear one; or press to pick up and press again to
 *   put down, which is all a thumb needs. The padlock unlocks them without the book. The keys work
 *   throughout.
 * - **Keys** (P-074). What is picked up can be given a key, alone or with Shift, Ctrl or Alt, and a key
 *   may name whom it is for. They stand first in the book, each with a way to take it off.
 * - **A phone** shows one bar in two rows; a swipe over it, or the dots, change to another. There a
 *   press counts as the finger is lifted, since it may be the beginning of a swipe.
 */
import {
  aim,
  BAR_PLACES,
  BARS,
  bind,
  bookOf,
  homesOf,
  learn,
  mayBind,
  move,
  NO_BARS,
  put,
  unbind,
} from '../../game/bars';
import type { Bars, Binds, Deed, Whom } from '../../game/bars';
import { actionAt, actionName } from '../input/actions';
import type { InputManager } from '../input/inputManager';
import { comboName } from '../input/keyNames';
import { AbilityButton } from './abilityButton';
import type { AbilityLook } from './styleText';
import type { BarsStore } from './barsStore';
import type { Deeds } from './deedView';
import { div, setText } from './dom';

/** What a press travels before it is a drag or a swipe (px). */
const SLOP = 8;
const SWIPE = 30;
const PREFIX = ['', 'Ctrl ', 'Alt '];
const ORDINAL = ['1st', '2nd', '3rd'];
const PADLOCK = {
  open: 'M6 11h12v9H6zM8 11V7a4 4 0 0 1 7.5-2',
  shut: 'M6 11h12v9H6zM8 11V7a4 4 0 0 1 8 0v4',
};
const BOOK = 'M12 6c-2-2-5-2-8-2v14c3 0 6 0 8 2 2-2 5-2 8-2V4c-3 0-6 0-8 2zM12 6v14';

/** Whom a key is for, in the book's list. */
const WHOM_NAMES: Readonly<Record<Whom, string>> = {
  usual: 'as usual',
  chosen: 'the chosen friend',
  me: 'yourself',
  tank: 'the tank',
  weakest: 'whoever is hurt worst',
  under: 'the frame under the mouse',
  assist: 'the main assist’s target',
};

export const keyOf = (at: number): string =>
  `${PREFIX[Math.floor(at / BAR_PLACES)]}${(at + 1) % BAR_PLACES}`;

const placeWords = (at: number): string =>
  `${ORDINAL[Math.floor(at / BAR_PLACES)]} bar, ${(at + 1) % BAR_PLACES}`;

/** A place's button, as either look has it. */
export interface PlaceButton {
  readonly el: HTMLButtonElement;
  /** Its key, for its title. */
  readonly key: string;
  name?: string;
  color?: string | null;
  show(look: Readonly<AbilityLook>): void;
  cooldown(left: number, of: number): void;
}

/** The bars in the game's interface (P-084), which has their place, their look and their lock. */
export interface BarsHost {
  button(at: number, act: (e: PointerEvent) => void): PlaceButton;
  dress(button: PlaceButton, deed: Deed | null): void;
  /** Puts the three rows, the first bar's first, into their window. */
  lay(rows: readonly HTMLElement[]): void;
  /** Asks the input layer for what the key of a place asks. */
  ask(at: number): void;
  /** Whether a bar shows (0 the first), and how that is changed. */
  shows(bar: number): boolean;
  toggle(bar: number): void;
}

/** What is held between the book and a place; `from` the place it was taken off. */
interface Hand {
  deed: Deed;
  from: number | null;
}

function picture(path: string): { svg: SVGSVGElement; line: SVGPathElement } {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const line = document.createElementNS(NS, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return { svg, line };
}

export class BarsView {
  /** The bars with what stands beside them, and the book. */
  readonly el = div('pg-bars');
  readonly book = div('pg-book');
  private readonly rows: HTMLDivElement[] = [];
  private readonly buttons: PlaceButton[] = [];
  private readonly dots: HTMLButtonElement[] = [];
  private readonly lock: HTMLButtonElement;
  private readonly lockLine: SVGPathElement;
  private readonly bookButton: HTMLButtonElement;
  private readonly list = div('pg-book-list');
  private readonly foot = div('pg-book-foot');
  private readonly footText = div('');
  private readonly give: HTMLButtonElement;
  private readonly other: HTMLButtonElement;
  private readonly keyList = div('pg-keys');
  private keysListed = '';
  private binds: Binds = [];
  private input: InputManager | null = null;
  private others: Readonly<Record<string, string>> = {};
  /** What waits for its keys, and those that something else has. */
  private asking: { deed: Deed; keys: string | null; note: string } | null = null;
  private readonly shown: HTMLButtonElement[] = [];
  /** What follows the pointer while something is held. */
  readonly ghost = div('pg-ghost');
  private pages = new Map<Deed, AbilityButton>();
  private listed = '';

  private bars: Bars = NO_BARS;
  private of = '';
  private cls = '';
  private locked = true;
  private hand: Hand | null = null;
  /** The bar a phone shows. */
  private page = 0;
  private press: {
    hand: Hand | null;
    at: number | null;
    x: number;
    y: number;
    drags: boolean;
    touch: boolean;
    /** Whether it began in the book, where a finger scrolls. */
    book: boolean;
  } | null = null;

  constructor(
    private readonly deeds: Deeds,
    private readonly store: BarsStore,
    private readonly touch: boolean,
    private readonly actions: { act(d: Deed): void; tab(): void; say(text: string): void },
    /** The game's interface where that has the bars, null for the interim look. */
    private readonly host: BarsHost | null = null,
  ) {
    const rows = div('pg-rows');
    for (let b = 0; b < BARS; b++) {
      const row = div('pg-row');
      for (let i = 0; i < BAR_PLACES; i++) {
        const at = b * BAR_PLACES + i;
        const act = (e: PointerEvent) => this.down(e, at);
        const button = host ? host.button(at, act) : new AbilityButton(keyOf(at), '', act);
        button.el.dataset.place = String(at);
        this.buttons.push(button);
        row.appendChild(button.el);
      }
      this.rows.push(row);
    }
    if (host) host.lay(this.rows);
    else rows.append(...[...this.rows].reverse());
    // A swipe may begin between two places, or on an empty one.
    rows.addEventListener('pointerdown', (e) => {
      if (!(e.target as Element).closest('button')) this.down(e, null);
    });

    const tools = div('pg-tools');
    const dots = div('pg-dots');
    for (let b = 0; b < BARS; b++) {
      const dot = this.button('pg-dot', `${ORDINAL[b]} bar`, () => (this.page = b));
      dot.textContent = String(b + 1);
      this.dots.push(dot);
      dots.appendChild(dot);
    }
    this.bookButton = this.button('pg-tool', 'All you can do, for your bars', () =>
      this.open(this.book.hidden === true),
    );
    this.bookButton.append(picture(BOOK).svg);
    this.lock = this.button('pg-tool', '', () => this.setLocked(!this.locked));
    const { svg, line } = picture(PADLOCK.shut);
    this.lockLine = line;
    this.lock.append(svg);
    const tab = this.button('pg-tool pg-tab', 'The next foe (Tab)', () => actions.tab());
    tab.textContent = 'Target';
    tools.append(dots, tab, this.bookButton, this.lock);
    this.el.append(rows, tools);

    const head = div('pg-book-head');
    const title = div('');
    title.textContent = 'Your bars';
    const reset = this.button('pg-book-word', 'The bars of a new character of your class', () => {
      this.store.set(this.of, null);
      this.drop();
      this.bars = this.first();
    });
    reset.textContent = 'Start over';
    for (const b of [1, 2]) {
      const show = this.button('pg-book-word', `Show the ${ORDINAL[b]} bar`, () =>
        host ? host.toggle(b) : this.store.toggle(b),
      );
      show.textContent = PREFIX[b].trim();
      this.shown.push(show);
    }
    const close = this.button('pg-close', 'Close the book', () => this.open(false));
    close.textContent = '×';
    head.append(title, ...(touch ? [] : this.shown), reset, close);
    this.give = this.button('pg-book-word', 'Then press the key', () => this.answer());
    this.other = this.button('pg-book-word', 'Press another key', () => {
      if (this.asking) this.ask(this.asking.deed);
    });
    this.other.textContent = 'Another key';
    this.foot.append(this.footText, this.give, this.other);
    this.book.append(head, this.list, this.foot);
    this.book.hidden = true;
    this.ghost.hidden = true;

    window.addEventListener('pointermove', (e) => this.moved(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', () => (this.press = null));
    this.setLocked(true);
  }

  private button(cls: string, title: string, act: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.title = title;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      act();
    });
    return b;
  }

  /** The bars of a new character that has what the player has. */
  private first(): Bars {
    return learn(NO_BARS, homesOf(this.deeds.having)).bars;
  }

  /**
   * Takes up the bars of `id`, and gives a place to what is new on them: at the start, and whenever
   * the player's class, level or weapon changes. Keys are the class's (`cls`), whatever it holds.
   */
  take(id: string, cls = id): void {
    this.of = id;
    this.cls = cls;
    this.binds = this.store.binds(cls);
    this.drop();
    const kept = this.store.get(id);
    if (!kept) {
      this.bars = this.first();
      return;
    }
    const { bars, added } = learn(kept, homesOf(this.deeds.having));
    this.bars = bars;
    if (added.length === 0) return;
    this.store.set(id, bars);
    const [[deed, at]] = added;
    const { name } = this.deeds.view(deed, '');
    if (added.length > 1) this.actions.say(`${added.length} new for your bars`);
    else this.actions.say(`${name}: ${at === null ? 'in the book' : placeWords(at)}`);
  }

  /** What stands on a place. */
  on(at: number): Deed | null {
    return this.bars.places[at];
  }

  /** What a key does. */
  key(at: number): void {
    const deed = this.bars.places[at];
    if (deed) this.actions.act(deed);
  }

  /** Does what stands on a place that was pressed, through the input layer where the host has it. */
  private trigger(at: number): void {
    if (this.host) this.host.ask(at);
    else this.key(at);
  }

  /** Opens the book, or closes it. */
  toggleBook(): void {
    this.open(this.book.hidden === true);
  }

  private hides(bar: number): boolean {
    return this.host ? !this.host.shows(bar) : this.store.hidden.has(bar);
  }

  /** Takes its keys from the input layer; `others` are the page's own beside it, by their keys. */
  listen(input: InputManager, others: Readonly<Record<string, string>> = {}): void {
    this.input = input;
    this.others = others;
    input.claims = (keys) => this.binds.some((b) => b.keys === keys);
  }

  /** What a player's own key does. */
  bound(keys: string): void {
    const b = this.binds.find((x) => x.keys === keys);
    if (b) this.deeds.press(b.deed, b.on);
  }

  private keep(binds: Binds): void {
    this.binds = binds;
    this.store.setBinds(this.cls, binds);
  }

  /** Waits for the keys that are to do `deed`. */
  private ask(deed: Deed, note = ''): void {
    const { input } = this;
    if (!input) return;
    this.asking = { deed, keys: null, note };
    input.capture = (keys) => {
      if (keys === null) return this.stopAsking();
      const name = comboName(keys);
      if (!mayBind(keys)) return this.ask(deed, `${name} is the browser’s.`);
      const had = this.binds.find((b) => b.keys === keys);
      const action = actionAt(input.bindings, keys);
      const by = had
        ? this.deeds.title(had.deed)
        : action
          ? actionName(action)
          : (this.others[keys] ?? null);
      if (by === null || had?.deed === deed) return this.settle(deed, keys);
      input.capture = null;
      this.asking = { deed, keys, note: `${name} has: ${by}.` };
    };
  }

  private stopAsking(): void {
    this.asking = null;
    if (this.input) this.input.capture = null;
  }

  private settle(deed: Deed, keys: string): void {
    const on = this.binds.find((b) => b.keys === keys && b.deed === deed)?.on ?? 'usual';
    this.keep(bind(this.binds, { keys, deed, on }));
    this.stopAsking();
    this.drop();
    this.list.scrollTop = 0;
  }

  /** The button at the book's foot: begins to ask, or takes the keys from what had them. */
  private answer(): void {
    const { asking, hand } = this;
    if (asking?.keys) this.settle(asking.deed, asking.keys);
    else if (asking) this.stopAsking();
    else if (hand) this.ask(hand.deed);
  }

  private open(on: boolean): void {
    this.book.hidden = !on;
    this.listed = '';
    this.setLocked(!on);
  }

  private setLocked(on: boolean): void {
    this.locked = on;
    this.drop();
    this.el.classList.toggle('pg-unlocked', !on);
    for (const row of this.rows) row.classList.toggle('pg-unlocked', !on);
    this.lockLine.setAttribute('d', on ? PADLOCK.shut : PADLOCK.open);
    this.lock.title = on ? 'Locked: unlock to move what is on the bars' : 'Lock the bars';
    this.lock.setAttribute('aria-pressed', String(on));
  }

  private change(bars: Bars): void {
    this.bars = bars;
    this.store.set(this.of, bars);
  }

  private drop(): void {
    this.stopAsking();
    this.hand = null;
    this.ghost.hidden = true;
  }

  /** Puts what is held on a place; null for beside the bars. */
  private lay(hand: Hand, at: number | null): void {
    if (this.locked) return;
    if (at === null) {
      if (hand.from !== null) this.change(put(this.bars, hand.from, null));
    } else if (hand.from === null) this.change(put(this.bars, at, hand.deed));
    else if (hand.from !== at) this.change(move(this.bars, hand.from, at));
  }

  private down(e: PointerEvent, at: number | null, listed: Deed | null = null): void {
    if (e.button !== 0) return;
    const touch = e.pointerType === 'touch';
    const deed = at === null ? listed : this.bars.places[at];
    if (this.locked && at !== null && !touch) return this.trigger(at);
    const hand = deed && !this.locked ? { deed, from: at } : null;
    this.press = {
      hand,
      at,
      x: e.clientX,
      y: e.clientY,
      drags: false,
      touch,
      book: listed !== null,
    };
  }

  private moved(e: PointerEvent): void {
    const { press } = this;
    if (press && !press.drags && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) {
      press.drags = true;
      // A finger over the book scrolls it.
      if (press.hand && !(press.touch && press.book)) {
        this.hand = press.hand;
        this.follow();
      }
    }
    if (this.hand) this.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  }

  private follow(): void {
    if (!this.hand) return;
    this.ghost.textContent = this.deeds.title(this.hand.deed);
    this.ghost.hidden = false;
  }

  private up(e: PointerEvent): void {
    const { press } = this;
    if (!press) return;
    this.press = null;
    const { at } = press;
    if (press.drags) {
      if (press.hand && this.hand === press.hand) {
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const place = under?.closest<HTMLElement>('[data-place]')?.dataset.place;
        const beside = !under?.closest('.pg-bars, .pg-row');
        if (place !== undefined) this.lay(this.hand, Number(place));
        else if (beside) this.lay(this.hand, null);
        this.drop();
      } else if (press.touch && !press.book) this.swipe(e.clientX - press.x, e.clientY - press.y);
      return;
    }
    if (this.locked) {
      if (at !== null) this.trigger(at);
      return;
    }
    // A press: it puts down what is held, or takes up what is there.
    if (this.hand && at !== null) {
      this.lay(this.hand, at);
      this.drop();
    } else if (this.hand && press.hand?.deed === this.hand.deed) this.drop();
    else if (press.hand) {
      this.hand = press.hand;
      this.follow();
      this.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      if (press.touch) this.ghost.hidden = true;
    }
  }

  private swipe(dx: number, dy: number): void {
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    this.page = (this.page + (dx < 0 ? 1 : BARS - 1)) % BARS;
  }

  /** Redraws the bars, and the book while it is open. */
  update(): void {
    const { places } = this.bars;
    this.rows.forEach((row, b) => {
      const own = places.slice(b * BAR_PLACES, (b + 1) * BAR_PLACES);
      // The interim look leaves out a bar with nothing on it.
      row.hidden = this.touch
        ? b !== this.page
        : this.locked && (this.hides(b) || (!this.host && !own.some(Boolean)));
      if (row.hidden) return;
      own.forEach((deed, i) => this.show(this.buttons[b * BAR_PLACES + i], deed));
    });
    this.dots.forEach((dot, b) => dot.classList.toggle('pg-on', b === this.page));
    if (!this.book.hidden) this.showBook();
  }

  private show(button: PlaceButton, deed: Deed | null): void {
    const { el } = button;
    this.host?.dress(button, deed);
    el.classList.toggle('pg-empty', deed === null);
    el.classList.toggle('pg-taken', this.hand !== null && this.hand.deed === deed);
    if (!deed) {
      button.name = '';
      button.show({ cost: '', held: false, badge: '', short: false, out: false, title: '' });
      button.cooldown(0, 1);
      return;
    }
    const { name, color, look, left, of } = this.deeds.view(deed, button.key);
    button.name = name;
    button.color = color;
    const own = this.binds.filter((b) => b.deed === deed).map((b) => comboName(b.keys));
    if (own.length) look.title += ` · ${own.join(', ')}`;
    button.show(look);
    button.cooldown(left, of);
  }

  private showBook(): void {
    const chapters = bookOf(this.deeds.having);
    const now = JSON.stringify(chapters);
    if (now !== this.listed) {
      this.listed = now;
      this.pages = new Map();
      this.list.replaceChildren(
        this.keyList,
        ...chapters.map(({ name, deeds }) => {
          const chapter = div('pg-chapter');
          const head = div('pg-chapter-name');
          head.textContent = name;
          const all = div('pg-chapter-all');
          for (const deed of deeds) {
            const b = new AbilityButton('', '', (e) => this.down(e, null, deed));
            this.pages.set(deed, b);
            all.appendChild(b.el);
          }
          chapter.append(head, all);
          return chapter;
        }),
      );
    }
    for (const [deed, b] of this.pages) {
      const { color, look } = this.deeds.view(deed, '');
      b.name = this.deeds.title(deed);
      b.color = color;
      // What it is, and not whether it can be done this moment.
      b.show({ ...look, held: false, badge: '', short: false, out: false });
      b.el.classList.toggle('pg-taken', this.hand?.deed === deed);
      b.el.classList.toggle('pg-on-bar', this.bars.places.includes(deed));
    }
    this.shown.forEach((b, i) => b.setAttribute('aria-pressed', String(!this.hides(i + 1))));
    this.showKeys();
    const { asking, hand } = this;
    const how = this.touch
      ? 'Tap one, then a place. The dots change the bar.'
      : 'Drag one to a place, or click one and then a place. Off the bars clears it.';
    const wait = asking && `${this.deeds.title(asking.deed)}: press its key. Escape leaves it.`;
    setText(
      this.footText,
      asking
        ? `${asking.note} ${asking.keys ? '' : wait}`.trim()
        : hand
          ? this.deeds.view(hand.deed, '').look.title
          : how,
    );
    this.give.hidden = this.touch || (!asking && !hand);
    this.other.hidden = !asking?.keys;
    setText(this.give, asking ? (asking.keys ? 'Take it' : 'Leave it') : 'Give it a key');
  }

  /** The keys a player has given, each with whom it is for. */
  private showKeys(): void {
    const now = JSON.stringify([this.binds, this.binds.map((b) => this.deeds.whoms(b.deed))]);
    if (now === this.keysListed) return;
    this.keysListed = now;
    this.keyList.hidden = this.binds.length === 0 || this.touch;
    const head = div('pg-chapter-name');
    head.textContent = 'Your keys';
    const rows = this.binds.map(({ keys, deed, on }) => {
      const row = div('pg-key-row');
      const name = div('pg-key-name');
      name.textContent = comboName(keys);
      const what = div('pg-key-what');
      what.textContent = this.deeds.title(deed);
      const whoms = this.deeds.whoms(deed);
      const whom = document.createElement('select');
      whom.title = 'Whom it is for';
      whom.hidden = whoms.length < 2;
      whom.append(...whoms.map((w) => new Option(WHOM_NAMES[w], w, false, w === on)));
      whom.addEventListener('change', () => {
        this.keep(aim(this.binds, keys, whom.value as Whom));
        // The keys are the game's again.
        whom.blur();
      });
      const off = this.button('pg-close', `Take ${comboName(keys)} off it`, () =>
        this.keep(unbind(this.binds, keys)),
      );
      off.textContent = '×';
      row.append(name, what, whom, off);
      return row;
    });
    this.keyList.replaceChildren(head, ...rows);
  }
}
