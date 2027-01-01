/**
 * The main window (P-084, WP-2.264): over the whole screen, for when nobody fights. Eight tabs at the top;
 * under them cards, what there is to say of the chosen one at the right, and at the foot the three
 * quickbars. A card that has a button is dragged into a slot, or chosen and then laid into the slot that is
 * pressed. The host fills the pages (`view.ts`) and holds what is dragged; while the window is shut none of
 * this is drawn.
 */
import { TAB_ACTIONS } from '../input/actions';
import type { TabAction } from '../input/actions';
import { button, el, fillOf, flagOf, Slot, textOf } from './dom';
import { iconPicture } from './icons';
import { fitOf } from './layout';
import type { SlotLook } from './slot';
import { TABS } from './tabs';
import type { CardView, MoreView, SectionView } from './view';

/** What it needs at the least (px), however large the player has the interface. */
const LEAST = { width: 1060, height: 560 };

export interface MainHost {
  page(tab: TabAction): readonly SectionView[];
  more(tab: TabAction, card: string): MoreView | null;
  /** Does one of the things a card offers beside its button (`MoreView.acts`). */
  does(tab: TabAction, card: string, act: string): void;
  /** A card's button was pressed: it may be dragged from here, or lie in the hand until a slot is pressed. */
  take(e: PointerEvent, button: string): void;
  /** What is in the hand, by name, and whether it came out of a slot. */
  readonly held: { readonly name: string; readonly placed: boolean } | null;
  /** Lets go of what is in the hand. */
  letGo(): void;
  /** Empties the slot that what is in the hand came from. */
  clearHeld(): void;
  /** Fills the bars as a new character's. */
  startOver(): void;
  /** What was just said, for a few seconds; empty for nothing. */
  readonly news: string;
  /** Tells that the window was opened or shut, for the bars are filled while it is open. */
  opened(on: boolean): void;
}

/** What a thing looks like off the bars: the same tile, and whom it is for. */
export function tileOf({ icon, tile, aim }: SlotLook, cls = ''): HTMLElement {
  const e = el(
    `ni-slot ni-tile${cls && ` ${cls}`}`,
    'span',
    el('ni-slot-icon', 'span', iconPicture(icon)),
    el('ni-slot-aim', 'span'),
  );
  e.dataset.tile = tile;
  e.dataset.aim = aim;
  return e;
}

const FOR: Readonly<Record<SlotLook['aim'], string>> = {
  enemy: 'For an enemy',
  friend: 'For a friend',
  self: 'For yourself',
  none: '',
};

/** A card on a page; made once for its id, and told what changes. */
class Card {
  readonly el: HTMLButtonElement;
  readonly chosen: Slot<boolean>;
  private readonly icon = el('ni-card-tile', 'span');
  private readonly name: Slot<string>;
  private readonly line: Slot<string>;
  private readonly side: Slot<string>;
  private readonly keys: Slot<string>;
  private readonly later: Slot<boolean>;
  private readonly fill: (share: number) => void;
  private readonly bar: HTMLElement;
  private readonly of = new Slot<string>((of) => (this.bar.dataset.of = of));
  private readonly look = new Slot<string>((of) =>
    this.icon.replaceChildren(tileOf(JSON.parse(of) as SlotLook)),
  );

  constructor(press: (e: PointerEvent) => void) {
    const [name, line, side, keys] = ['name', 'line', 'side', 'keys'].map((of) =>
      el(`ni-card-${of}`, 'span'),
    );
    const fill = el('ni-fill', 'span');
    this.bar = el('ni-bar ni-card-bar', 'span', fill);
    this.fill = fillOf(fill);
    this.el = button(
      'ni-card',
      '',
      press,
      this.icon,
      el('ni-card-words', 'span', name, line, this.bar),
      el('ni-card-right', 'span', side, keys),
    );
    this.name = textOf(name);
    this.line = textOf(line);
    this.side = textOf(side);
    this.keys = textOf(keys);
    this.later = flagOf(this.el, 'ni-later');
    this.chosen = flagOf(this.el, 'ni-chosen-card');
  }

  show({ icon, tile, aim, name, line, side, keys = '', share, of, later = false }: CardView): void {
    this.look.set(JSON.stringify({ icon, tile, aim }));
    this.name.set(name);
    this.line.set(line);
    this.side.set(side);
    this.keys.set(keys);
    this.later.set(later);
    this.bar.hidden = share === undefined;
    this.of.set(of ?? '');
    if (share !== undefined) this.fill(share);
  }
}

export class MainWindow {
  readonly el = el('ni-main-window');
  private readonly tabs = new Map<TabAction, HTMLButtonElement>();
  private readonly list = el('ni-main-list');
  private readonly more = el('ni-main-more');
  private readonly says: Slot<string>;
  private readonly clear: HTMLButtonElement;
  private readonly lines: HTMLElement[];
  private readonly labels: { el: HTMLButtonElement; name: Slot<string>; shown: Slot<boolean> }[];
  private tab: TabAction | null = null;
  /** The player's own size of all, over the screen's. */
  private own = 1;
  /** The card that was chosen last on each tab. */
  private readonly chosen = new Map<TabAction, string>();
  private readonly cards = new Map<string, Card>();
  /** The sections that the player opened or closed, by tab and name; the others are as the page has them. */
  private readonly folded = new Map<string, boolean>();
  private listed = '';
  private told = '';

  constructor(
    private readonly host: MainHost,
    private readonly rows: readonly HTMLElement[],
    names: {
      keyOf(a: TabAction): string;
      ask(a: TabAction): void;
      quickbinds(): void;
      look(): void;
      /** Shows the second bar (1) or the third (2) in the main view, or hides it there. */
      toggleBar(bar: number): void;
      close(): void;
    },
  ) {
    const strip = el('ni-main-tabs');
    strip.setAttribute('role', 'tablist');
    for (const a of TAB_ACTIONS) {
      const [name, icon] = TABS[a];
      const tab = button(
        'ni-main-tab',
        `${name} (${names.keyOf(a)})`,
        () => a !== this.tab && names.ask(a),
        iconPicture(icon, { size: 25 }),
        name,
      );
      tab.setAttribute('role', 'tab');
      this.tabs.set(a, tab);
      strip.append(tab);
    }
    strip.append(
      button(
        'ni-main-close',
        'Close (Escape)',
        () => names.close(),
        iconPicture('close', { size: 22 }),
      ),
    );
    const says = el('ni-main-says');
    this.says = textOf(says);
    this.clear = button(
      'ni-button',
      'Leaves its slot empty',
      () => host.clearHeld(),
      'Clear its slot',
    );
    this.labels = rows.map((_, i) => {
      const text = el('', 'span');
      const label = button(
        'ni-main-label',
        '',
        () => names.toggleBar(i),
        text,
        iconPicture('eye', { size: 15 }),
      );
      return {
        el: label,
        name: textOf(text),
        shown: new Slot((on) => {
          label.setAttribute('aria-pressed', String(on));
          label.title = `This bar is ${on ? 'shown' : 'hidden'} in the main view; its keys work all the same`;
        }),
      };
    });
    this.lines = rows.map((_, i) =>
      el('ni-main-line', 'div', ...(i === 0 ? [el('', 'span')] : [this.labels[i].el])),
    );
    const foot = el(
      'ni-main-foot',
      'div',
      el(
        'ni-main-help',
        'div',
        el('ni-main-heading', 'div', 'Quickbars'),
        says,
        el(
          'ni-main-tools',
          'div',
          this.clear,
          button('ni-button', 'Which keys press the slots', () => names.quickbinds(), 'Quickbinds'),
          button('ni-button', 'The skin and the size of the interface', () => names.look(), 'Skin'),
          button(
            'ni-button',
            'The bars of a new character of your class',
            () => host.startOver(),
            'Start over',
          ),
        ),
      ),
      el('ni-main-bars', 'div', ...this.lines),
    );
    this.el.append(strip, el('ni-main-page', 'div', this.list, this.more), foot);
    this.el.hidden = true;
    window.addEventListener('resize', () => this.fit());
  }

  get open(): TabAction | null {
    return this.tab;
  }

  /** Opens a tab, or shuts the window with null. Whoever shuts it takes the rows of slots back. */
  set open(tab: TabAction | null) {
    if (tab === this.tab) return;
    if ((tab === null) !== (this.tab === null)) this.host.opened(tab !== null);
    this.tab = tab;
    this.host.letGo();
    this.el.hidden = tab === null;
    this.listed = this.told = '';
    this.cards.clear();
    if (tab === null) {
      this.list.replaceChildren();
      this.more.replaceChildren();
      return;
    }
    this.rows.forEach((row, i) => this.lines[i].append(row));
    for (const [a, b] of this.tabs) b.setAttribute('aria-selected', String(a === tab));
    this.list.scrollTop = 0;
    this.fit();
  }

  /** Draws it larger or smaller, as far as its three rows of slots have room. */
  set scale(k: number) {
    this.own = k;
    this.fit();
  }

  private fit(): void {
    if (this.tab === null) return;
    const { innerWidth: w, innerHeight: h } = window;
    const most = Math.min(w / LEAST.width, h / LEAST.height);
    this.el.style.setProperty('--fit', Math.min(fitOf(w, h) * this.own, most).toFixed(3));
  }

  /** Says what goes with the numbers of the bars, and which show in the main view. */
  nameBars(names: readonly string[]): void {
    this.labels.forEach((l, i) => l.name.set(names[i]));
  }

  showBars(shown: readonly boolean[]): void {
    this.labels.forEach((l, i) => l.shown.set(shown[i]));
  }

  /** Draws the page that is open. */
  show(): void {
    const { tab, host, chosen } = this;
    if (!tab) return;
    const page = host.page(tab);
    const all = page.flatMap((s) => s.cards);
    const heads = JSON.stringify(
      page.map(({ name, note, sample, cards, folds, keys }) => [
        name,
        note,
        sample,
        folds,
        keys,
        cards.map((c) => c.id),
      ]),
    );
    if (heads !== this.listed) {
      this.listed = heads;
      this.lay(page);
    }
    for (const c of all) this.cards.get(c.id)!.show(c);
    if (!all.some((c) => c.id === chosen.get(tab))) {
      const seen = page.filter((s) => this.isOpen(s)).flatMap((s) => s.cards);
      const first = seen.find((c) => !c.later) ?? seen.at(0) ?? all.at(0);
      if (first) chosen.set(tab, first.id);
      else chosen.delete(tab);
    }
    const now = all.find((c) => c.id === chosen.get(tab));
    for (const [id, card] of this.cards) card.chosen.set(id === now?.id);
    const { held } = host;
    this.clear.hidden = !held?.placed;
    this.says.set(held ? `${held.name}: click a slot, or press its key.` : host.news);
    this.tell(now ?? null, now ? host.more(tab, now.id) : null);
  }

  private isOpen({ name, folds }: SectionView): boolean {
    return this.folded.get(`${this.tab}/${name}`) ?? folds !== 'closed';
  }

  private lay(page: readonly SectionView[]): void {
    const { cards } = this;
    const kept = new Set(page.flatMap((s) => s.cards.map((c) => c.id)));
    for (const id of [...cards.keys()]) if (!kept.has(id)) cards.delete(id);
    this.list.replaceChildren(
      ...page.map((section) => {
        const { name, note, sample, folds, keys, cards: own } = section;
        const grid = el(keys ? 'ni-key-lines' : 'ni-cards');
        for (const k of keys ?? [])
          grid.append(
            el('ni-key-line', 'div', el('', 'span', k.name), el('ni-key-names', 'span', k.keys)),
          );
        for (const c of own) {
          let card = cards.get(c.id);
          if (!card) cards.set(c.id, (card = new Card((e) => this.press(e, c.id))));
          grid.append(card.el);
        }
        const head = folds
          ? button('ni-section-name ni-fold', '', () => fold(), el('ni-fold-mark', 'span'), name)
          : el('ni-section-name', 'div', el('', 'span', name));
        const mark = () => {
          grid.hidden = !this.isOpen(section);
          if (folds) head.setAttribute('aria-expanded', String(!grid.hidden));
        };
        const fold = () => {
          this.folded.set(`${this.tab}/${name}`, !!grid.hidden);
          mark();
        };
        mark();
        if (sample) head.append(el('ni-sample-mark', 'span', 'Sample'));
        if (note) head.append(el('ni-section-note', 'span', note));
        return el('ni-section', 'section', head, grid);
      }),
    );
  }

  private press(e: PointerEvent, id: string): void {
    const { tab, host } = this;
    if (!tab) return;
    this.chosen.set(tab, id);
    const card = host
      .page(tab)
      .flatMap((s) => s.cards)
      .find((c) => c.id === id);
    if (card?.button) host.take(e, card.button);
    else host.letGo();
    this.show();
  }

  private tell(card: CardView | null, more: MoreView | null): void {
    const { tab, host } = this;
    const { id, icon, tile, aim, name, button: goes } = card ?? {};
    const now = JSON.stringify([id, icon, tile, name, goes, more]);
    if (now === this.told) return;
    this.told = now;
    if (!card || !more || !tab) return this.more.replaceChildren();
    const big = tileOf(card, 'ni-more-tile');
    if (goes) {
      big.classList.add('ni-more-button');
      big.title = 'Drag it to a quickbar, or click it and then a slot';
      big.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        host.take(e, goes);
      });
    }
    const facts = [...(aim && FOR[aim] ? [FOR[aim]] : []), ...more.facts];
    this.more.replaceChildren(
      big,
      el('ni-more-name', 'div', card.name),
      ...(more.lead ? [el('ni-more-lead', 'div', more.lead)] : []),
      el('ni-more-facts', 'div', ...facts.map((f) => el('', 'div', f))),
      ...(more.sums ?? []).map(({ name, total, rows }) =>
        el(
          'ni-sum',
          'div',
          el('ni-sum-head', 'div', el('', 'span', name), el('', 'span', total ?? '')),
          ...rows.map((r) =>
            el('ni-sum-row', 'div', el('', 'span', r.name), el('', 'span', r.value)),
          ),
        ),
      ),
      el(
        'ni-more-acts',
        'div',
        ...more.acts.map((a) => {
          const b = button('ni-button', '', () => host.does(tab, card.id, a.id), a.name);
          if (a.on !== undefined) b.setAttribute('aria-pressed', String(a.on));
          return b;
        }),
      ),
    );
  }
}
