/**
 * The bars and the book on the page (WP-2.244, P-074, D-1448).
 *
 * - **Three bars of ten**, the first the lowest: 1 to 0 alone, with Ctrl, with Alt. Locked, a press
 *   does what stands there. A place whose thing one cannot do any more is dim, and an empty one is
 *   not drawn but keeps its room, so that nothing moves.
 * - **The book** lists all one can do by kind. While it is open the bars are unlocked: drag from it to
 *   a place, from place to place, or off the bars to clear one; or press to pick up and press again to
 *   put down, which is all a thumb needs. The padlock unlocks them without the book. The keys work
 *   throughout. In the game's interface the main window takes the book's place (WP-2.264): the bars
 *   are filled there (`editing`) and nowhere else, and are calm meanwhile, whatever waits or is short.
 * - **Keys** are the game's interface's (`interface/quickbinds.ts`): while its list is open, a press on a
 *   place asks for a key for it (`picks`).
 * - **A phone** shows one bar in two rows; a swipe over it, or the dots, change to another. There a
 *   press counts as the finger is lifted, since it may be the beginning of a swipe.
 */
import {
  BAR_PLACES,
  BARS,
  bookOf,
  has,
  homesOf,
  learn,
  move,
  NO_BARS,
  partsOf,
  placedFor,
  put,
} from '../../game/bars';
import type { Bars, Deed, Placed, Whom } from '../../game/bars';
import { AbilityButton } from './abilityButton';
import type { AbilityLook } from './styleText';
import type { BarsStore } from './barsStore';
import { PLAIN } from './deedView';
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

/** Whom a place is for, in words. */
export const WHOM_NAMES: Readonly<Record<Whom, string>> = {
  usual: 'as usual',
  chosen: 'your friendly target',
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
  /** What a thing looks like as it is dragged. */
  picture(deed: Deed): HTMLElement;
  /** Whether what lies in the hand follows the pointer over `at`, though no button is held down. */
  follows(at: Element): boolean;
  /** The names of the keys that press a place. */
  keys(at: number): string;
  /** Puts the three rows, the first bar's first, into their window. */
  lay(rows: readonly HTMLElement[]): void;
  /** Asks the input layer for what the key of a place asks. */
  ask(at: number): void;
  /** Whether a bar shows (0 the first). */
  shows(bar: number): boolean;
}

/** What is held between the book and a place; `from` the place it was taken off. */
interface Hand {
  deed: Placed;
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
  /** What a press on a place does instead of all else, while somebody waits for one. */
  picks: ((at: number) => void) | null = null;
  private readonly shown: HTMLButtonElement[] = [];
  /** What follows the pointer while something is held. */
  readonly ghost = div('pg-ghost');
  private pages = new Map<Deed, AbilityButton>();
  private listed = '';

  private bars: Bars = NO_BARS;
  private of = '';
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
    private readonly actions: { act(d: Placed): void; tab(): void; say(text: string): void },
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
    const reset = this.button('pg-book-word', 'The bars of a new character of your class', () =>
      this.startOver(),
    );
    reset.textContent = 'Start over';
    for (const b of [1, 2]) {
      const show = this.button('pg-book-word', `Show the ${ORDINAL[b]} bar`, () =>
        this.store.toggle(b),
      );
      show.textContent = PREFIX[b].trim();
      this.shown.push(show);
    }
    const close = this.button('pg-close', 'Close the book', () => this.open(false));
    close.textContent = '×';
    head.append(title, ...(touch ? [] : this.shown), reset, close);
    this.foot.append(this.footText);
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
   * the player's class, level or weapon changes.
   */
  take(id: string): void {
    this.of = id;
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
    else {
      const nowhere = this.host ? 'no free slot' : 'in the book';
      this.actions.say(`${name}: ${at === null ? nowhere : placeWords(at)}`);
    }
  }

  /** What stands on a place. */
  on(at: number): Deed | null {
    const placed = this.bars.places[at];
    return placed && partsOf(placed).deed;
  }

  /** Whom what stands on a place is for, and who it could be for: one alone where that is no question. */
  whom(at: number): { on: Whom; of: readonly Whom[] } {
    const placed = this.bars.places[at];
    if (!placed) return { on: 'usual', of: [] };
    const { deed, on } = partsOf(placed);
    return { on, of: this.deeds.whoms(deed) };
  }

  aim(at: number, on: Whom): void {
    const deed = this.on(at);
    if (deed) this.change(put(this.bars, at, placedFor(deed, on)));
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

  // ---- What the main window does with them (WP-2.264).

  /** Whether the bars are being filled: a press on a place then does nothing that stands there. */
  set editing(on: boolean) {
    this.setLocked(!on);
  }

  /** What is in the hand, and the place it came from; null for nothing. */
  get held(): { readonly deed: Deed; readonly from: number | null } | null {
    const { hand } = this;
    return hand && { deed: partsOf(hand.deed).deed, from: hand.from };
  }

  /** A press on something that is not on the bars: it may be dragged to a place, or stay in the hand. */
  pick(e: PointerEvent, deed: Deed): void {
    this.down(e, null, deed);
  }

  /** Puts what is in the hand on a place; null leaves the place it came from empty. */
  placeHeld(at: number | null): void {
    if (this.hand) this.lay(this.hand, at);
    this.drop();
  }

  letGo(): void {
    this.press = null;
    this.drop();
  }

  /** The bars of a new character of the class. */
  startOver(): void {
    this.store.set(this.of, null);
    this.drop();
    this.bars = this.first();
  }

  /** The places where a thing stands. */
  placesOf(deed: Deed): number[] {
    return this.bars.places.flatMap((p, at) => (p && partsOf(p).deed === deed ? [at] : []));
  }

  private hides(bar: number): boolean {
    return this.host ? !this.host.shows(bar) : this.store.hidden.has(bar);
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
    if (this.picks && at !== null) return this.picks(at);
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
    if (!this.hand) return;
    this.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    if (this.host)
      this.ghost.hidden =
        !press?.drags && !(e.target instanceof Element && this.host.follows(e.target));
  }

  private follow(): void {
    if (!this.hand) return;
    const { deed } = partsOf(this.hand.deed);
    this.ghost.replaceChildren(this.host?.picture(deed) ?? this.deeds.title(deed));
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
      // Taken off a card, it shows once the pointer comes to the bars.
      if (press.touch || (this.host && press.at === null)) this.ghost.hidden = true;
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
      own.forEach((placed, i) => this.show(b * BAR_PLACES + i, placed));
    });
    this.dots.forEach((dot, b) => dot.classList.toggle('pg-on', b === this.page));
    if (!this.book.hidden) this.showBook();
  }

  private show(at: number, placed: Placed | null): void {
    const button = this.buttons[at];
    const { el } = button;
    const { deed, on } = placed ? partsOf(placed) : { deed: null, on: 'usual' as const };
    this.host?.dress(button, deed && this.deeds.as(deed));
    el.classList.toggle('pg-empty', deed === null);
    el.classList.toggle('pg-taken', this.hand !== null && this.hand.deed === placed);
    if (!deed) {
      button.name = '';
      button.show(PLAIN);
      button.cooldown(0, 1);
      return;
    }
    const { name, color, look, left, of } = this.deeds.view(
      deed,
      this.host?.keys(at) ?? button.key,
    );
    button.name = name;
    button.color = color;
    if (on !== 'usual') look.title += ` · for ${WHOM_NAMES[on]}`;
    if (this.host && !this.locked) {
      const short = !has(this.deeds.having, deed);
      button.show({ ...PLAIN, short, title: look.title });
      button.cooldown(0, 1);
      return;
    }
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
      b.el.classList.toggle(
        'pg-on-bar',
        this.bars.places.some((p) => p && partsOf(p).deed === deed),
      );
    }
    this.shown.forEach((b, i) => b.setAttribute('aria-pressed', String(!this.hides(i + 1))));
    const { hand } = this;
    const how = this.touch
      ? 'Tap one, then a place. The dots change the bar.'
      : 'Drag one to a place, or click one and then a place. Off the bars clears it.';
    setText(this.footText, hand ? this.deeds.view(partsOf(hand.deed).deed, '').look.title : how);
  }
}
