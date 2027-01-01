/**
 * The game's interface as either page has it (P-084): the proving ground with its fight
 * (`gameInterface.ts`) and the world (`world/worldInterface.ts`). It keeps what a player chose, gives the
 * bars their slots, opens the main window's pages, answers the named actions that keys and clicks ask
 * for, and draws. What there is to show each page says itself: `view` and `motion`.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { itemOf } from '../../game/bars';
import type { Deed, Whom } from '../../game/bars';
import type { Fighter } from '../../game/combat';
import { TabWatch, toggleFullScreen } from '../input/fullScreen';
import { keysAt } from '../input/keymap';
import { PLACE_ACTIONS, withInterface } from '../input/actions';
import type { Action } from '../input/actions';
import type { InputManager } from '../input/inputManager';
import { comboName } from '../input/keyNames';
import { loadFonts } from '../interface/fonts';
import { Interface, WHOLE } from '../interface/interface';
import { MESSAGES, TAKEN } from '../interface/notes';
import { barNames, capOf, firstKeys, offer, Quickbinds } from '../interface/quickbinds';
import { isSkin } from '../interface/skin';
import type { SkinId } from '../interface/skin';
import { SlotButton } from '../interface/slot';
import type { SlotLook } from '../interface/slot';
import { tileOf } from '../interface/mainWindow';
import { KeyStore, LayoutStore, ScaleStore, SkinStore } from '../interface/stores';
import type { Keeper } from '../interface/stores';
import type { GameView, MessageView, Motion } from '../interface/view';
import type { Bag } from './bag';
import type { BarsHost, BarsView, PlaceButton } from './barsView';
import { WHOM_NAMES } from './barsView';
import { lookOf } from './deedLook';
import type { Deeds } from './deedView';
import type { Trained } from './fight';
import { currentCharacter } from '../character/current';
import { itemLook } from './itemLook';
import { mainHost, MainPages } from './mainPages';
import type { FightOf } from './mainPages';
import type { TakenWords } from './takenText';

/** How long what was said last stands in the main window (s). */
const NEWS = 4;
/** An item one does not carry any more. */
const NO_ITEM: SlotLook = { icon: 'bag', tile: 'plain', aim: 'none' };

/** What the interface is raised over: the rules with the player in them, its bars and its bag. */
export interface Raised {
  readonly fight: FightOf;
  readonly deeds: Deeds;
  readonly bars: BarsView;
  readonly bag: Bag;
  train(of: Trained): void;
  /** Opens the editor of the group's script. */
  script(): void;
  /** The page's own keys, which a slot may take. */
  readonly others?: Readonly<Record<string, string>>;
}

/** The names of a class, with a capital letter, and its level. */
export const classWords = (name: string, level: number): string =>
  `${name[0].toUpperCase()}${name.slice(1)} ${level}`;

export abstract class PlayerInterface implements BarsHost {
  private readonly skins: SkinStore;
  private readonly layouts: LayoutStore;
  private readonly scales: ScaleStore;
  private readonly keysKept: KeyStore;
  private readonly buttons: SlotButton[] = [];
  private quick: Quickbinds | null = null;
  /** The names of the keys of each place, for its title. */
  private keyWords: string[] = [];
  private rows: readonly HTMLElement[] = [];
  private raised: Raised | null = null;
  protected ui: Interface | null = null;
  protected readonly said: { text: string; at: number; taken?: MessageView['taken'] }[] = [];
  /** The page's clock (s), for the messages. */
  protected now = 0;
  /** When the whole of it was drawn last (ms). */
  private drawn = -Infinity;

  constructor(
    protected readonly input: InputManager,
    keep: Keeper,
    skin: string | null = null,
  ) {
    this.skins = new SkinStore(keep);
    if (isSkin(skin)) this.skins.skin = skin;
    this.layouts = new LayoutStore(keep);
    this.scales = new ScaleStore(keep);
    this.keysKept = new KeyStore(keep, withInterface(input.bindings));
    input.bindings = this.keysKept.map;
    void loadFonts();
  }

  /** The player in the rules. */
  protected abstract get me(): Fighter;
  /** The state of this frame; the camera looks along `forward`. */
  protected abstract view(forward: Readonly<Vec3d>): GameView;
  /** What moves between two whole views. */
  protected abstract motion(forward: Readonly<Vec3d>): Motion;

  // ---- What the bars ask (`BarsHost`).

  button(at: number, act: (e: PointerEvent) => void): PlaceButton {
    return (this.buttons[at] = new SlotButton('', '', act));
  }

  keys(at: number): string {
    return this.keyWords[at];
  }

  /** Shows the keys as they are now: in the corners of the slots, in their titles, over the bars. */
  private showKeys(): void {
    const { map } = this.keysKept;
    this.buttons.forEach((b, at) => (b.cap = capOf(map, at)));
    this.keyWords = PLACE_ACTIONS.map((a) => keysAt(map, a).map(comboName).join(', '));
    this.ui?.nameBars(barNames(map));
  }

  dress(button: PlaceButton, deed: Deed | null): void {
    (button as SlotButton).dress(deed && this.lookAt(deed));
  }

  private lookAt(deed: Deed): SlotLook {
    const item = itemOf(deed);
    if (item === null) return lookOf(deed);
    const own = this.raised?.bag.find(item);
    return own ? itemLook(own) : NO_ITEM;
  }

  picture(deed: Deed): HTMLElement {
    return tileOf(this.lookAt(deed));
  }

  follows(at: Element): boolean {
    return at.closest('.ni-main-foot') !== null;
  }

  lay(rows: readonly HTMLElement[]): void {
    this.rows = rows;
  }

  ask(at: number): void {
    this.input.ask(PLACE_ACTIONS[at]);
  }

  shows(bar: number): boolean {
    const { bars } = this.layouts.layout;
    return bar === 0 || (bar === 1 ? bars.ctrl : bars.alt);
  }

  // ---- The page's.

  /** Opens it over the page, once the player is in the rules. */
  protected raise(on: Raised): Interface {
    this.raised = on;
    const { deeds, bars, bag } = on;
    deeds.bag = bag;
    const pages = new MainPages({
      get fight() {
        return on.fight;
      },
      bag,
      train: (of) => on.train(of),
      script: () => on.script(),
      character: currentCharacter,
      keysOf: (deed) =>
        bars
          .placesOf(deed)
          .map((at) => firstKeys(this.keysKept.map, at))
          .filter(Boolean)
          .join(', '),
      refuse: (text) => this.say(text),
    });
    const ui = (this.ui = new Interface(
      document.body,
      {
        ask: (a) => this.input.ask(a),
        keyOf: (a) => this.keyOf(a),
        say: (text) => this.say(text),
        rows: this.rows,
        main: mainHost(
          pages,
          on,
          () => {
            const last = this.said.at(-1);
            return last && this.now - last.at < NEWS ? last.text : '';
          },
          () => (this.drawn = -Infinity),
        ),
        shut: () => (this.me.inCombat ? 'Not in a fight' : null),
      },
      this.skins,
      this.layouts,
      this.scales,
    ));
    this.quick = new Quickbinds({
      input: this.input,
      store: this.keysKept,
      ask: (a) => this.input.ask(a),
      say: (text) => this.say(text),
      nameAt: (at) => {
        const deed = bars.on(at);
        return deed && deeds.title(deed);
      },
      whomAt: (at) => {
        const { on, of } = bars.whom(at);
        return { on, of: of.map((w) => [w, WHOM_NAMES[w]] as const) };
      },
      aim: (at, whom) => bars.aim(at, whom as Whom),
      picks: (take) => (bars.picks = take),
      others: on.others ?? {},
      changed: () => this.showKeys(),
    });
    this.showKeys();
    ui.el.append(this.quick.el, bars.ghost);
    // Where the browser keeps Ctrl and a number for its tabs, Shift may go with the second bar.
    new TabWatch(window, document, () => {
      if (barNames(this.keysKept.map)[1] === 'Ctrl')
        ui.el.append(
          offer(
            'Did your browser change tabs? It may keep Ctrl and a number for that. Shift and a number can press the second bar instead.',
            ['Use Shift', () => this.quick!.useSecond('shift')],
            'Keep Ctrl',
          ),
        );
    });
    deeds.under = () => ui.under;
    return ui;
  }

  /** Whether the main window is open; it shuts as a fight begins. */
  get reading(): boolean {
    if (!this.ui?.tab) return false;
    if (!this.me.inCombat) return true;
    this.ui.tab = null;
    return false;
  }

  get skin(): SkinId {
    return this.skins.skin;
  }

  set skin(id: SkinId) {
    if (this.ui) this.ui.skin = id;
    else this.skins.skin = id;
  }

  /** Off while the free camera flies, or the map is open. */
  set shown(on: boolean) {
    if (!this.ui || this.ui.el.hidden !== on) return;
    if (!on) this.ui.tab = null;
    this.ui.el.hidden = !on;
    this.drawn = -Infinity;
  }

  protected keyOf(a: Action): string {
    const [keys] = keysAt(this.input.bindings, a);
    return keys ? comboName(keys) : '';
  }

  /** Puts a few words into the messages. */
  say(text: string): void {
    const last = this.said.at(-1);
    if (last?.text === text) last.at = this.now;
    else this.said.push({ text, at: this.now });
    if (this.said.length > MESSAGES.most) this.said.shift();
  }

  /** Tells of health that one lost: each time, for two blows may be alike. */
  protected sayTaken({ text, critical }: TakenWords): void {
    const { said } = this;
    const told = said.filter((m) => m.taken);
    if (told.length >= TAKEN) said.splice(said.indexOf(told[0]), 1);
    else if (said.length >= MESSAGES.most) said.shift();
    said.push({ text, at: this.now, taken: critical ? 'critical' : 'hit' });
  }

  /** Does what the keys and the clicks asked the interface for. Returns whether the main window was open. */
  act(pressed: ReadonlySet<Action>): boolean {
    const { ui, quick, raised } = this;
    if (!ui || !raised || pressed.size === 0) return false;
    // What a key did shows at once.
    this.drawn = -Infinity;
    const was = ui.tab;
    ui.act(pressed);
    if (quick && was !== ui.tab) quick.open = false;
    if (was) {
      // What is in the hand goes to the slot whose key is pressed.
      const at = PLACE_ACTIONS.findIndex((a) => pressed.has(a));
      if (at >= 0 && raised.bars.held) raised.bars.placeHeld(at);
    }
    if (quick && pressed.has('quickbinds')) quick.open = !quick.open;
    if (pressed.has('fullScreen')) void toggleFullScreen();
    return was !== null;
  }

  /** Draws it, after the frame's camera is known; `now` in ms. */
  draw(forward: Readonly<Vec3d>, now: number): void {
    const { ui } = this;
    if (!ui || ui.el.hidden) return;
    this.now = now / 1000;
    if (now - this.drawn >= WHOLE) {
      this.drawn = now;
      this.quick?.show();
      if (ui.tab) ui.showMain();
      else ui.show(this.view(forward), now);
    } else if (!ui.tab) ui.move(this.motion(forward));
  }

  /** The messages as they stand. */
  protected get messages(): GameView['messages'] {
    return this.said.map(({ text, at, taken }) => ({ text, age: this.now - at, taken }));
  }
}
