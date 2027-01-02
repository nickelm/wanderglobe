/**
 * What a player sees before the walk and between two walks (P-094, WP-2.292a): the first screen over the
 * page, the list of worlds behind it, the pictures of their globes, and the walk's small menu. The
 * explorer's panel (`startScreen.ts`) takes its place under `?dev`.
 */
import type { Heroes } from '../hero';
import { el } from '../interface/dom';
import { loadFonts } from '../interface/fonts';
import { isSkin, SKINS, skinVars } from '../interface/skin';
import { enterFullScreen } from '../input/fullScreen';
import { browserStorage, FullStore, SkinStore } from '../interface/stores';
import type { WorldLevels } from '../levels';
import { Arrival } from './arrival';
import { EscapeMenu } from './escapeMenu';
import type { EscapeHost } from './escapeMenu';
import { FirstScreen } from './firstScreen';
import { Portraits } from './portraits';
import type { Painter } from './portraits';
import { WorldList } from './worldList';

export { PORTRAITS } from './portraits';
export { WORLD_LIST } from './worldList';

/** An address that asks for a place, a test or the explorer's tools opens on the explorer's panel. */
const EXPLORES = [
  'dev',
  'bench',
  'goto',
  'lat',
  'cam',
  'mode',
  'challenge',
  'class',
  'level',
  'foes',
  'crowd',
];
/** `?history=0` has no realms for a hero to begin in; `?first` has the first screen whatever else is asked. */
export const explores = (query: URLSearchParams): boolean =>
  !query.has('first') && (EXPLORES.some((k) => query.has(k)) || query.get('history') === '0');

export interface FirstShell extends EscapeHost {
  heroes: Heroes;
  levels: WorldLevels;
  /** Opens a world, unless it is open; settles once it is there, or is not to be. */
  open(seed: string): Promise<boolean>;
  /** Drops what the browser keeps of a made world. */
  drop(seed: string): Promise<void>;
  /** The globe's picture, null while there is none to have yet. */
  picture(): Promise<string | null>;
  /** What draws the heroes' portraits. */
  painter(): Promise<Painter>;
  /** Whether the page is at work that the portraits are to wait for. */
  busy(): boolean;
  /** Back from the map to the walk. */
  walk(): void;
  say(text: string): void;
}

/** How often a picture is asked for while the map is not there yet, and how often at the most (ms, times). */
const EVERY = 1500;
const TRIES = 40;

export class First {
  readonly menu: EscapeMenu;
  /** Over the world until the ground round the hero is there. */
  readonly arrival = new Arrival();
  private readonly screen: FirstScreen;
  private readonly list = new WorldList();
  private readonly portraits: Portraits;
  /** Over the map in the walk: the way back. */
  private readonly mapBar = el('ni first-map-bar');
  /** The open world while it has no picture. */
  private bare: string | null = null;
  private asked = -Infinity;
  /** When it was last seen to that the portraits are there. */
  private looked = -Infinity;
  private tries = 0;
  private asking = false;

  constructor(
    private readonly shell: FirstShell,
    private readonly skinAsked: string | null,
    /** The world of the address, turned to if it is in the list. */
    seed: string | null,
  ) {
    const { heroes, levels } = shell;
    this.portraits = new Portraits(
      () => shell.painter(),
      () => this.screen.repaint(),
      () => this.screen.visible && !shell.busy(),
    );
    this.screen = new FirstScreen({
      portrait: (id) => this.portraits.of(id),
      heroes: {
        ...heroes.does,
        goOn: (id) => {
          this.fill();
          heroes.does.goOn(id);
        },
      },
      take: (id) => heroes.take(id),
      open: (s) => shell.open(s),
      forget: async (s) => {
        await this.list.remove(s);
        await shell.drop(s);
        await this.refresh();
      },
      beginNew: async (way) => {
        if ((await heroes.make('Enter the world')) !== 'taken') return;
        this.fill();
        levels.begin(way);
      },
      begin: (way) => {
        this.fill();
        levels.begin(way);
      },
    });
    this.menu = new EscapeMenu(shell);
    const back = el('ni-button ni-main', 'button', 'Back to the walk (M)');
    back.type = 'button';
    back.addEventListener('click', () => shell.walk());
    this.mapBar.append(back);
    this.mapBar.hidden = true;
    levels.screen.onChange = (realms, line) => this.screen.setRealms(realms, line);
    heroes.onList = (all) => {
      this.screen.set({ heroes: all });
      void this.portraits.want(all).catch((e: unknown) => console.warn('The portraits', e));
    };
    document.body.append(this.screen.el, this.mapBar, this.arrival.el, this.menu.el);
    this.dress();
    void loadFonts();
    void heroes.ready
      .then(() => Promise.all([heroes.list(), this.refresh()]))
      .then(() => seed !== null && this.screen.choose(seed))
      .catch((e: unknown) => console.warn('The worlds', e));
  }

  private dress(): void {
    const { skinAsked } = this;
    const skin = SKINS[isSkin(skinAsked) ? skinAsked : new SkinStore(browserStorage).skin];
    for (const e of [this.screen.el, this.mapBar, this.arrival.el, this.menu.el])
      for (const [k, v] of Object.entries(skinVars(skin))) e.style.setProperty(k, v);
  }

  /** The whole screen, if the player has it so; a browser allows it soon after a click or a key alone. */
  private fill(): void {
    if (new FullStore(browserStorage).on) void enterFullScreen();
  }

  /** The page was loaded anew on a hero's way: full screen again with the first click or key. */
  fillLater(): void {
    const done = new AbortController();
    const go = (e: Event) => {
      // Escape and the keys that are the browser's own count for nothing.
      if (e instanceof KeyboardEvent && /^(Escape|F\d+)$/.test(e.key)) return;
      done.abort();
      this.fill();
    };
    for (const on of ['pointerup', 'keydown'])
      window.addEventListener(on, go, { capture: true, signal: done.signal });
  }

  private async refresh(): Promise<void> {
    this.screen.set({ worlds: await this.list.all() });
  }

  get visible(): boolean {
    return this.screen.visible;
  }

  /** Whether the screen hides all that is behind it, and nothing there has to be drawn. */
  get covers(): boolean {
    return this.screen.visible && this.bare === null;
  }

  /** Whether the heroes' screen is over the page; `map` while the walk looks at its map. */
  show(what: 'heroes' | 'map' | 'walk'): void {
    this.screen.visible = what === 'heroes';
    this.mapBar.hidden = what !== 'map';
    this.menu.open = false;
    if (what !== 'walk') this.arrival.end(true);
    if (what !== 'walk') this.dress();
  }

  say(text: string): void {
    this.screen.say(text);
  }

  /** A world is on the screen: it is in the list from now on, and has its picture taken. */
  async opened(seed: string): Promise<void> {
    await this.list.add(seed);
    const all = await this.list.all();
    this.screen.set({ worlds: all });
    this.bare = all.find((w) => w.seed === seed)?.picture ? null : seed;
    this.tries = 0;
  }

  /** Before each frame is drawn. */
  frame(now: number): void {
    if (now - this.looked > EVERY) {
      this.looked = now;
      void this.portraits.go().catch((e: unknown) => console.warn('The portraits', e));
    }
    const { bare } = this;
    if (bare === null || this.asking || now - this.asked < EVERY) return;
    if (++this.tries > TRIES) {
      this.bare = null;
      return;
    }
    this.asking = true;
    this.asked = now;
    void this.shell
      .picture()
      .then(async (picture) => {
        if (picture === null || this.bare !== bare) return;
        this.bare = null;
        await this.list.paint(bare, picture);
        await this.refresh();
      })
      .catch((e: unknown) => {
        this.bare = null;
        console.warn('The picture of the globe', e);
      })
      .finally(() => (this.asking = false));
  }

  /** The open world is going. */
  worldGoes(): void {
    this.arrival.end(true);
    this.bare = null;
  }
}
