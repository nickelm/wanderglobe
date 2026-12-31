/**
 * The game's interface (P-084, D-1507): a layer of DOM over the view, drawn from a read-only state
 * (`view.ts`) and answering with the input layer's named actions. How it looks (`skin.ts`), where its
 * windows are (`layout.ts`) and what the slots hold (`game/bars`) are kept apart.
 */
import type { Action, TabAction } from '../input/actions';
import { Bank } from './bank';
import { Compass } from './compass';
import { button, el } from './dom';
import { GroupWindow } from './group';
import './interface.css';
import type { Layout } from './layout';
import { withWindow } from './layout';
import { Messages, Quests } from './notes';
import { Plates } from './plates';
import { RoundMap } from './roundMap';
import { SKINS, skinVars } from './skin';
import { slotsWindow } from './slots';
import type { SkinId } from './skin';
import type { LayoutStore, SkinStore } from './stores';
import { Targets } from './targets';
import type { GameView, MarkView, Motion } from './view';
import { Windows } from './windows';

/** How often the whole of the interface is drawn anew (ms). */
export const WHOLE = 66;

const onRibbon = (m: MarkView): boolean => m.kind === 'goal' || m.target === true;

export interface InterfaceHost {
  /** Asks the input layer for an action, as a key would. */
  ask(a: Action): void;
  /** How the key of an action is called. */
  keyOf(a: Action): string;
  /** Says a word in the messages. */
  say(text: string): void;
  /** The three bars of ten, the first bar's row first: what is in them is the bindings'. */
  rows: readonly HTMLElement[];
  /** The tabs that open something already. */
  ready: ReadonlySet<TabAction>;
}

export class Interface {
  readonly el = el('ni');
  readonly windows: Windows;
  private readonly targets: Targets;
  private readonly group: GroupWindow;
  private readonly compass = new Compass();
  private readonly quests = new Quests();
  private readonly messages = new Messages();
  private readonly plates = new Plates();
  private readonly map = new RoundMap();
  private readonly bank: Bank;
  private readonly slots: ReturnType<typeof slotsWindow>;

  constructor(
    root: HTMLElement,
    private readonly host: InterfaceHost,
    private readonly skins: SkinStore,
    private readonly layouts: LayoutStore,
  ) {
    const ask = (a: Action) => host.ask(a);
    this.targets = new Targets(ask);
    this.group = new GroupWindow(ask);
    this.bank = new Bank(ask, (a) => host.keyOf(a), host.ready);
    this.windows = new Windows(
      layouts,
      () => ask('lockWindows'),
      () => this.bank.show(this.layout, this.windows?.locked ?? true),
    );
    const w = this.windows;
    w.add('messages', this.messages.el);
    w.add('quests', this.quests.el);
    w.add('compass', this.compass.el);
    w.add('map', this.map.el);
    w.add('group', this.group.el);
    this.slots = slotsWindow(host.rows);
    w.add('bars', this.slots.el);
    w.add('targets', this.targets.el);
    w.add('bank', this.bank.el);
    w.toolbar.append(
      button('ni-button', 'Which keys press the slots', () => ask('quickbinds'), 'Quickbinds'),
    );
    this.el.append(this.plates.el, w.el, w.toolbar);
    root.append(this.el);
    this.wear();
  }

  /** The last whole view, and its marks on the ribbon. */
  private last: GameView | null = null;
  private marked: readonly MarkView[] = [];

  get layout(): Layout {
    return this.layouts.layout;
  }

  /** Whose cell in the group the mouse is over. */
  get under(): string | null {
    return this.group.under;
  }

  get skin(): SkinId {
    return this.skins.skin;
  }

  set skin(id: SkinId) {
    this.skins.skin = id;
    this.wear();
  }

  private wear(): void {
    const skin = SKINS[this.skins.skin];
    for (const [k, v] of Object.entries(skinVars(skin))) this.el.style.setProperty(k, v);
    this.el.dataset.skin = this.skins.skin;
    this.el.dataset.tile = skin.icons.tile;
    this.map.dress(skin);
    this.windows.dress(skin);
  }

  private relayout(l: Layout): void {
    this.layouts.layout = l;
    this.windows.refresh();
  }

  /** Says what goes with the numbers of the three bars. */
  nameBars(names: readonly string[]): void {
    this.slots.name(names);
  }

  /** Shows or hides the second bar or the third. */
  toggleBar(bar: 'ctrl' | 'alt'): void {
    const { layout: l } = this;
    this.relayout({ ...l, bars: { ...l.bars, [bar]: !l.bars[bar] } });
  }

  /** Does what the interface itself is asked for, by key or click. */
  act(pressed: ReadonlySet<Action>): void {
    const { layout: l } = this;
    if (pressed.has('lockWindows')) this.windows.locked = !this.windows.locked;
    if (pressed.has('nextLayout')) {
      this.host.say(`Layout: ${this.layouts.next()}`);
      this.windows.refresh();
      return;
    }
    const { names } = l;
    const enemies = names.enemies !== pressed.has('enemyNames');
    const friends = names.friends !== pressed.has('friendNames');
    if (enemies !== names.enemies || friends !== names.friends)
      this.relayout({ ...l, names: { enemies, friends } });
    if (pressed.has('roundMap'))
      this.relayout(withWindow(this.layout, 'map', { shown: !l.windows.map.shown }));
  }

  /**
   * What moves, on every frame. The rest is drawn by `show`, some 15 times a second: nobody reads a
   * number faster, and filling the view costs more than drawing it.
   */
  move(m: Motion): void {
    this.targets.move(m.cast, m.swing);
    this.plates.move(m.head);
    if (this.last && this.layout.windows.compass.shown)
      this.compass.show(m.heading, this.last.zone, this.marked);
  }

  /** The whole of it; `now` in ms. */
  show(view: GameView, now: number): void {
    const { layout } = this;
    this.last = view;
    this.marked = view.marks.filter(onRibbon);
    const friend = view.friend?.id ?? null;
    this.targets.show(
      view.self,
      view.friend,
      view.enemy,
      view.group.some((m) => m.leads && m.id === friend),
    );
    this.group.show(view.group, friend);
    if (layout.windows.compass.shown) this.compass.show(view.heading, view.zone, this.marked);
    if (layout.windows.map.shown) this.map.show(view.map, view.heading, view.marks, now);
    this.quests.show(view);
    this.messages.show(view.messages);
    this.plates.show(view.plates, layout.names);
  }
}
