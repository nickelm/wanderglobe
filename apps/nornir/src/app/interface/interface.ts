/**
 * The game's interface (P-084, D-1507): a layer of DOM over the view, drawn from a read-only state
 * (`view.ts`) and answering with the input layer's named actions. How it looks (`skin.ts`), where its
 * windows are (`layout.ts`) and what the slots hold (`game/bars`) are kept apart.
 */
import { TAB_ACTIONS } from '../input/actions';
import type { Action, TabAction } from '../input/actions';
import { Bank } from './bank';
import { Compass } from './compass';
import { button, el } from './dom';
import { GroupWindow } from './group';
import './interface.css';
import type { Layout } from './layout';
import { withShown, withTalk, zoomed } from './layout';
import { Look } from './look';
import { MainWindow } from './mainWindow';
import type { MainHost } from './mainWindow';
import { Messages, Quests } from './notes';
import { Plates } from './plates';
import { RoundMap } from './roundMap';
import { SkyPanel } from './skyPanel';
import { SKINS, skinVars } from './skin';
import { slotsWindow } from './slots';
import type { SkinId } from './skin';
import { browserStorage, FullStore } from './stores';
import type { LayoutStore, ScaleStore, SkinStore } from './stores';
import { TalkPanel } from './talkPanel';
import type { Talk } from './talk';
import { Targets } from './targets';
import type { GameView, MarkView, Motion } from './view';
import { Windows } from './windows';

/** How often the whole of the interface is drawn anew (ms). */
export const WHOLE = 66;

/** Everything but those who fight and where they live, of whom it has what one is after alone. */
const onRibbon = ({ kind, target }: MarkView): boolean =>
  (kind !== 'enemy' && kind !== 'friend' && kind !== 'ground') || target === true;

export interface InterfaceHost {
  /** Asks the input layer for an action, as a key would. */
  ask(a: Action): void;
  /** How the key of an action is called. */
  keyOf(a: Action): string;
  /** Says a word in the messages. */
  say(text: string): void;
  /** The three bars of ten, the first bar's row first: what is in them is the bindings'. */
  rows: readonly HTMLElement[];
  /** What the main window asks (WP-2.264). */
  main: MainHost;
  /** Why the main window cannot open now; null where it can. */
  shut(): string | null;
}

export class Interface {
  readonly el = el('ni');
  readonly windows: Windows;
  private readonly targets: Targets;
  private readonly group: GroupWindow;
  private readonly compass = new Compass();
  private readonly quests = new Quests();
  private readonly messages = (['messages', 'messages2'] as const).map(
    (id) =>
      [
        id,
        new Messages(id, (w, at) => {
          const { talk } = this;
          this.talk = { ...talk, open: { ...talk.open, [w]: at } };
        }),
      ] as const,
  );
  private readonly plates = new Plates();
  private readonly map: RoundMap;
  private readonly sky = new SkyPanel();
  private readonly bank: Bank;
  private readonly slots: ReturnType<typeof slotsWindow>;
  private readonly main: MainWindow;
  private readonly look = new Look(this);
  private readonly talks = new TalkPanel(this);
  private readonly full = new FullStore(browserStorage);

  constructor(
    root: HTMLElement,
    private readonly host: InterfaceHost,
    private readonly skins: SkinStore,
    private readonly layouts: LayoutStore,
    private readonly scales: ScaleStore,
  ) {
    const ask = (a: Action) => host.ask(a);
    this.targets = new Targets(ask);
    this.group = new GroupWindow(ask);
    this.bank = new Bank(ask, (a) => host.keyOf(a));
    this.map = new RoundMap(ask, (a) => host.keyOf(a));
    this.windows = new Windows(
      layouts,
      () => ask('lockWindows'),
      () => this.bank.show(this.layout, this.windows?.locked ?? true),
    );
    const w = this.windows;
    for (const [id, m] of this.messages) w.add(id, m.el);
    w.add('quests', this.quests.el);
    w.add('compass', this.compass.el);
    w.add('map', this.map.el);
    w.add('sky', this.sky.el);
    w.add('group', this.group.el);
    this.slots = slotsWindow(host.rows);
    w.add('bars', this.slots.el);
    w.add('targets', this.targets.el);
    w.add('bank', this.bank.el);
    w.toolbar.append(
      button('ni-button', 'Which keys press the slots', () => ask('quickbinds'), 'Quickbinds'),
      button('ni-button', 'The skin and the size of the interface', () => ask('look'), 'Skin'),
      button('ni-button', 'Which tab shows which messages', () => ask('talk'), 'Messages'),
    );
    this.main = new MainWindow(host.main, host.rows, {
      keyOf: (a) => host.keyOf(a),
      ask,
      quickbinds: () => ask('quickbinds'),
      look: () => ask('look'),
      toggleBar: (bar) => this.toggleBar(bar === 1 ? 'ctrl' : 'alt'),
      close: () => (this.tab = null),
    });
    this.el.append(this.plates.el, w.el, w.toolbar, this.main.el, this.look.el, this.talks.el);
    root.append(this.el);
    this.wear();
    this.size();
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
    this.look.show();
  }

  /** How large all of it is, over what the screen gives it. */
  get scale(): number {
    return this.scales.scale;
  }

  set scale(k: number) {
    this.scales.scale = k;
    this.size();
  }

  private size(): void {
    const { scale } = this;
    this.el.style.setProperty('--scale', String(scale));
    this.windows.scale = this.main.scale = this.plates.scale = scale;
    this.look.show();
  }

  get overlap(): boolean {
    return this.windows.overlap;
  }

  unlock(): void {
    this.tab = null;
    this.windows.locked = false;
  }

  /** How dense one's own window is. */
  get dense(): number {
    return this.layout.windows.targets.back;
  }

  /** Which tab shows which messages. */
  get talk(): Talk {
    return this.layout.talk;
  }

  set talk(t: Talk) {
    this.relayout(withTalk(this.layout, t));
  }

  private relayout(l: Layout): void {
    this.layouts.layout = l;
    this.windows.refresh();
  }

  /** Says what goes with the numbers of the three bars. */
  nameBars(names: readonly string[]): void {
    this.slots.name(names);
    this.main.nameBars(names);
  }

  /** The tab that the main window shows, null while it is shut. */
  get tab(): TabAction | null {
    return this.main.open;
  }

  /** Opens the main window at a tab, or shuts it. Nothing else of the interface is drawn meanwhile. */
  set tab(tab: TabAction | null) {
    const { main } = this;
    if (tab === main.open) return;
    const no = tab === null || main.open ? null : this.host.shut();
    if (no) {
      this.host.say(no);
      return;
    }
    if (tab !== null && !main.open) this.windows.locked = true;
    this.look.open = this.talks.open = false;
    main.open = tab;
    this.el.classList.toggle('ni-main-open', tab !== null);
    if (tab === null) this.slots.back();
    else this.showMain();
  }

  /** Whether none of its windows over the walk is open. */
  get still(): boolean {
    return this.tab === null && !this.look.open && !this.talks.open;
  }

  /** Draws the main window's page. */
  showMain(): void {
    const { ctrl, alt } = this.layout.bars;
    this.main.showBars([true, ctrl, alt]);
    this.main.show();
  }

  /** Whether what an action switches is on; null for the others. */
  isOn(a: Action): boolean | null {
    if (a === 'sky') return this.layout.windows.sky.shown;
    if (a === 'fullOnEntering') return this.full.on;
    return a === 'fullScreen' ? document.fullscreenElement !== null : null;
  }

  /** Shows or hides the second bar or the third. */
  toggleBar(bar: 'ctrl' | 'alt'): void {
    const { layout: l } = this;
    this.relayout({ ...l, bars: { ...l.bars, [bar]: !l.bars[bar] } });
  }

  /** Does what the interface itself is asked for, by key or click. */
  act(pressed: ReadonlySet<Action>): void {
    const { layout: l } = this;
    // The two stand in the same corner.
    if (pressed.has('look')) {
      this.talks.open = false;
      this.look.open = !this.look.open;
    }
    // These two are done where one sees what comes of it.
    const inWorld = pressed.has('talk') || pressed.has('lockWindows');
    if (this.tab && inWorld) this.tab = null;
    if (pressed.has('talk')) {
      this.look.open = false;
      this.talks.open = !this.talks.open;
    }
    if (pressed.has('sky')) this.relayout(withShown(this.layout, 'sky', !l.windows.sky.shown));
    if (pressed.has('fullOnEntering')) this.full.on = !this.full.on;
    for (const t of TAB_ACTIONS) if (pressed.has(t)) this.tab = this.tab === t ? null : t;
    if (this.tab) {
      // Escape lets go of what is in the hand first, and then shuts the window.
      if (pressed.has('clearTarget'))
        if (this.host.main.held) this.host.main.letGo();
        else this.tab = null;
      return;
    }
    if (pressed.has('lockWindows')) this.windows.locked = !this.windows.locked;
    if (pressed.has('nextLayout')) {
      this.host.say(`Layout: ${this.layouts.next()}`);
      this.windows.refresh();
      this.talks.show();
      return;
    }
    const { names } = l;
    const enemies = names.enemies !== pressed.has('enemyNames');
    const friends = names.friends !== pressed.has('friendNames');
    const own = names.own !== pressed.has('ownName');
    if (enemies !== names.enemies || friends !== names.friends || own !== names.own)
      this.relayout({ ...l, names: { enemies, friends, own } });
    if (pressed.has('roundMap')) this.relayout(withShown(this.layout, 'map', !l.windows.map.shown));
    const by = Number(pressed.has('mapFarther')) - Number(pressed.has('mapCloser'));
    if (by && l.windows.map.shown) this.relayout(zoomed(this.layout, by));
  }

  /**
   * What moves, on every frame. The rest is drawn by `show`, some 15 times a second: nobody reads a
   * number faster, and filling the view costs more than drawing it.
   */
  move(m: Motion): void {
    this.targets.move(m.cast, m.swing);
    this.plates.move(m.head);
    if (this.layout.windows.map.shown) this.map.turn(m.facing);
    if (this.last && this.layout.windows.compass.shown)
      this.compass.show(m.heading, this.last, this.marked);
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
    if (layout.windows.compass.shown) this.compass.show(view.heading, view, this.marked);
    if (layout.windows.map.shown) {
      this.map.show(view.map, layout.zoom, view.marks, now);
      this.map.turn(view.facing);
    }
    if (layout.windows.sky.shown) this.sky.show(view.sky);
    this.quests.show(view);
    for (const [id, m] of this.messages)
      if (layout.windows[id].shown) m.show(view.messages, view.time, layout.talk);
    this.plates.show(view.plates, layout.names);
  }
}
