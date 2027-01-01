/**
 * The input layer (P-019, WP-2.20): keys and the mouse become an intent the world view samples
 * once a frame, through the named actions of actions.ts.
 *
 * - **Keys** are held by physical code. A key typed into a field, or pressed with the platform key,
 *   triggers nothing. With Ctrl, Alt or Shift it does what is bound to the two together; else with
 *   Shift what it does alone, and with Ctrl or Alt nothing but a step.
 * - **Toggles.** Shift toggles run and walk (run by default, D-090) as it is let go, if no other key
 *   went down with it; autorun toggles, and moving forward or back cancels it.
 * - **Changed keys** (`keymap.ts`, P-084). The key itself must go down last: who runs with W and then
 *   holds Shift does not press Shift W. `capture` hands the next keys or extra mouse button to whoever
 *   asks for them instead.
 * - **The mouse.** A left or right press over the view keeps the mouse while a button is down, over
 *   the interface and out of the window too. Once it is a drag the cursor is hidden; the pointer lock
 *   is taken only where the drag comes near the screen's edge, since the browser says over the
 *   picture how to end it, each time anew (D-1634). Left drag orbits the camera, right drag is mouselook, both buttons move forward.
 *   A press that moves less than CLICK_SLOP pixels before its release is a click, kept with
 *   where it began. Motion spikes over MAX_DELTA pixels in one event, which some browsers send right after locking,
 *   are dropped. The context menu and Mouse 4 and 5's back and forward stay off the view.
 * - **The other mouse buttons** (the wheel's, 4 and 5) are keys, `Mouse3` to `Mouse5`, over a window of
 *   the interface too: a heal for whoever's frame the mouse is over.
 * - **Release.** The window losing focus, the page hiding or the lock lost (Escape) releases
 *   every held key and button: no key stays stuck down.
 *
 * DOM-free in its logic: the targets come in through small interfaces, so tests drive it with
 * plain events.
 */
import { actionsFor, CONTEXT_ACTIONS, DEFAULT_BINDINGS } from './actions';
import type { Action, Binding, Chord, InputContext, Keymap } from './actions';
import { chordOf, comboOf, isHeld, mouseCode } from './keymap';

/** A press that moves less than this (px, summed) before its release is a click. */
export const CLICK_SLOP = 4;
/** Motion over this (px) in one event is a spike and is dropped. */
export const MAX_DELTA = 300;
/** A drag this near the screen's edge (px) takes the pointer lock. */
export const LOCK_EDGE = 48;

/** What the controller and the cameras read, once a frame. */
export interface Intent {
  /** −1..1: forward positive (keys, autorun, both buttons). */
  forward: number;
  /** −1..1: right positive. */
  sidestep: number;
  /** −1..1: clockwise positive (E and Right turn right). */
  turn: number;
  /** Space held (jump; ascend in the air, in water and in the free camera). */
  ascend: boolean;
  /** Shift held: the free camera's ten times the speed. */
  fast: boolean;
  /** X held (descend in the air and in water). */
  descend: boolean;
  /** Running rather than walking. */
  run: boolean;
  autorun: boolean;
  /** Left-drag motion since the last sample (px). */
  orbit: { dx: number; dy: number };
  /** Right-drag motion since the last sample (px). */
  look: { dx: number; dy: number };
  /** Wheel steps since the last sample: positive zooms out. */
  zoom: number;
  /** Clicks since the last sample, at the press's position (client px). */
  clicks: { button: number; x: number; y: number }[];
  /** Actions pressed since the last sample (edges), live in the sampled context. */
  pressed: Set<Action>;
}

/** An intent that moves neither the character nor the camera: while the main window is read. */
export const stillOf = (intent: Readonly<Intent>): Intent => ({
  ...intent,
  forward: 0,
  sidestep: 0,
  turn: 0,
  ascend: false,
  descend: false,
  orbit: { dx: 0, dy: 0 },
  look: { dx: 0, dy: 0 },
  zoom: 0,
  clicks: [],
  pressed: new Set(),
});

/** The events the manager reads; `KeyboardEvent` and `MouseEvent` satisfy them. */
export interface KeyLike {
  code: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  target?: unknown;
  preventDefault(): void;
}
export interface MouseLike {
  button: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  clientX: number;
  clientY: number;
  movementX: number;
  movementY: number;
  /** The buttons that are down, as the browser has them (0: none). */
  buttons?: number;
  /** Where on the screen, for its edges. */
  screenX?: number;
  screenY?: number;
  preventDefault(): void;
}
export interface WheelLike {
  deltaY: number;
  preventDefault(): void;
}

/** Where the manager listens: the window (keys, focus, releases) and the view's element. */
export interface InputTargets {
  window: EventTarget;
  element: EventTarget & {
    requestPointerLock(): Promise<void> | void;
  };
  document: EventTarget & {
    readonly pointerLockElement: unknown;
    readonly visibilityState?: string;
    /** The focused element, given up when the view is pressed (a panel's control keeps it). */
    readonly activeElement?: unknown;
    exitPointerLock(): void;
    /** Bears the class `turning` while a drag hides the cursor (`interface.css`). */
    readonly documentElement?: { classList: { toggle(name: string, on: boolean): unknown } } | null;
  };
  /** The screen that the page is on; without one the lock is taken at once. */
  screen?: {
    readonly width: number;
    readonly height: number;
    readonly availLeft?: number;
    readonly availTop?: number;
  };
}

/** Inputs that take typed text; a focused checkbox, slider or button does not take the keys. */
const TEXT_INPUTS = new Set(['text', 'number', 'search', 'email', 'password', 'url', 'tel']);

const typing = (target: unknown): boolean => {
  const t = target as
    { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined;
  if (!t) return false;
  if (t.tagName === 'INPUT') return TEXT_INPUTS.has(t.type ?? 'text');
  return t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable === true;
};

/** What moves or turns the character. */
const STEPS: ReadonlySet<Action> = new Set<Action>([
  'moveForward',
  'moveBack',
  'sidestepLeft',
  'sidestepRight',
  'turnLeft',
  'turnRight',
  'jump',
]);
/** The buttons that turn the view; the others are keys. */
const turnsView = (button: number): boolean => button === 0 || button === 2;
const isPlace = (a: Action): boolean => /^place\d/.test(a);
/** What is held, off an event, whose fields are not its own. */
const held = ({ ctrlKey, altKey, shiftKey }: MouseLike) => ({ ctrlKey, altKey, shiftKey });

export class InputManager {
  /** Bindings in force; a player's changes replace them (`keymap.ts`). */
  bindings: Keymap = DEFAULT_BINDINGS;
  /** Takes the next keys in place of the game, null for Escape; it ends itself by being taken off. */
  capture: ((keys: string | null) => void) | null = null;
  /** Whether Shift is down and nothing went down with it yet. */
  private shiftAlone = false;
  /** Run is the default state after loading (D-090). */
  run = true;
  /**
   * Whether the mouse and the keys' default actions are the input layer's: off while the map
   * or the free camera, which handle their own drags (WP-2.22 moves the free camera here),
   * have the view. Keys are tracked either way, so none is stuck when it turns on.
   */
  private on = true;
  /** The context of the last sample: toggles only act where they are live. */
  private context: InputContext = 'ground';
  /**
   * Only the right button drags (the free camera, Niklas 2026-11-29): it takes the pointer
   * while held and looks; the left button is left alone.
   */
  rightButtonOnly = false;
  autorun = false;
  private readonly held = new Set<Action>();
  private readonly keys = new Map<string, Action[]>();
  private readonly buttons = new Set<number>();
  /** Both buttons run no more, until one of them is let go. */
  private halted = false;
  private readonly pressedSince = new Set<Action>();
  /** A drag is under way, or ended with the last release: its context menu stays away. */
  private turned = false;
  /** The lock was asked for in this drag. */
  private asked = false;
  private press: { button: number; x: number; y: number; moved: number } | null = null;
  private orbit = { dx: 0, dy: 0 };
  private look = { dx: 0, dy: 0 };
  private zoom = 0;
  private clicks: Intent['clicks'] = [];
  private readonly off: (() => void)[] = [];

  constructor(private readonly t: InputTargets) {
    const on = <E>(target: EventTarget, type: string, fn: (e: E) => void, passive = true) => {
      const h = fn as unknown as EventListener;
      target.addEventListener(type, h, { passive });
      this.off.push(() => target.removeEventListener(type, h));
    };
    // Not passive: Space and the arrows must not scroll the page, and a passive listener
    // that tries to stop them logs a warning on every key repeat.
    on<KeyLike>(t.window, 'keydown', (e) => this.keyDown(e), false);
    on<KeyLike>(t.window, 'keyup', (e) => this.keyUp(e));
    on(t.window, 'blur', () => this.releaseAll());
    on(t.document, 'visibilitychange', () => {
      if (t.document.visibilityState === 'hidden') this.releaseAll();
    });
    on(t.document, 'pointerlockchange', () => this.lockChanged());
    on<MouseLike>(t.element, 'mousedown', (e) => this.mouseDown(e), false);
    on<MouseLike>(t.window, 'mousedown', (e) => this.sideDown(e), false);
    on<MouseLike>(t.window, 'mouseup', (e) => this.mouseUp(e), false);
    on<MouseLike>(t.window, 'mousemove', (e) => this.mouseMove(e));
    on<WheelLike>(
      t.element,
      'wheel',
      (e) => {
        if (!this.on) return;
        e.preventDefault();
        this.zoom += Math.sign(e.deltaY);
      },
      false,
    );
    on<MouseLike>(
      t.element,
      'contextmenu',
      (e) => {
        if (this.on) e.preventDefault();
      },
      false,
    );
    // Where the drag ends over the interface, too.
    on<MouseLike>(
      t.window,
      'contextmenu',
      (e) => {
        if (this.on && this.turned) e.preventDefault();
      },
      false,
    );
    // Mouse 4 and 5 navigate back and forward on release unless stopped.
    on<MouseLike>(
      t.window,
      'auxclick',
      (e) => {
        if (this.on && !turnsView(e.button)) e.preventDefault();
      },
      false,
    );
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (!on) {
      this.buttons.clear();
      this.press = null;
      this.letCursorGo();
    }
  }

  /** Whether the view holds the pointer lock now. */
  get locked(): boolean {
    return this.t.document.pointerLockElement === this.t.element;
  }

  /** Whether a mouse button is held over the view now. */
  get dragging(): boolean {
    return this.buttons.size > 0;
  }

  /** Whether a left drag alone is under way (the camera orbits). */
  get orbiting(): boolean {
    return this.buttons.has(0) && !this.buttons.has(2);
  }

  /** The intent since the last sample, for `context`; clears the motion, clicks and edges. */
  sample(context: InputContext): Intent {
    this.context = context;
    const live = new Set(CONTEXT_ACTIONS[context]);
    const h = (a: Action) => live.has(a) && this.held.has(a);
    const bothButtons = this.buttons.has(0) && this.buttons.has(2) && !this.halted;
    const pressed = new Set([...this.pressedSince].filter((a) => live.has(a)));
    const moving = live.has('moveForward');
    const intent: Intent = {
      forward: moving
        ? Math.max(
            -1,
            Math.min(
              1,
              (h('moveForward') || this.autorun || bothButtons ? 1 : 0) - (h('moveBack') ? 1 : 0),
            ),
          )
        : 0,
      sidestep: (h('sidestepRight') ? 1 : 0) - (h('sidestepLeft') ? 1 : 0),
      turn: (h('turnRight') ? 1 : 0) - (h('turnLeft') ? 1 : 0),
      ascend: h('jump'),
      fast: h('fast'),
      descend: h('descend'),
      run: this.run,
      autorun: this.autorun,
      orbit: this.orbit,
      look: this.look,
      zoom: this.zoom,
      clicks: this.clicks,
      pressed,
    };
    this.orbit = { dx: 0, dy: 0 };
    this.look = { dx: 0, dy: 0 };
    this.zoom = 0;
    this.clicks = [];
    this.pressedSince.clear();
    return intent;
  }

  /**
   * Asks for an action as a key does that is pressed once: what a click on the interface does (P-084).
   * It is in the next intent, if it is live there.
   */
  ask(action: Action): void {
    this.edge(action);
  }

  /**
   * Stops the character, whatever is held: a step or a turn counts again once its key is let go and
   * pressed anew. The mouse goes on turning the view.
   */
  halt(): void {
    for (const a of STEPS) this.held.delete(a);
    this.autorun = false;
    this.halted = this.buttons.has(0) && this.buttons.has(2);
  }

  /** Lets go of every key and button, and of the pointer lock. */
  releaseAll(): void {
    this.shiftAlone = false;
    this.held.clear();
    this.keys.clear();
    this.buttons.clear();
    this.press = null;
    this.letCursorGo();
  }

  dispose(): void {
    this.releaseAll();
    for (const f of this.off) f();
    this.off.length = 0;
  }

  private trigger(actions: Action[], down: boolean): void {
    for (const a of actions) {
      if (!down) {
        // Released only when no other key or button bound to it is still held.
        if (![...this.keys.values()].some((l) => l.includes(a))) this.held.delete(a);
        continue;
      }
      if (!this.held.has(a) && a !== 'toggleRun') this.edge(a);
      this.held.add(a);
    }
  }

  private edge(a: Action): void {
    this.pressedSince.add(a);
    // Toggles only where they are live (Shift is also the free camera's fast key).
    if (!CONTEXT_ACTIONS[this.context].includes(a)) return;
    if (a === 'toggleRun') this.run = !this.run;
    if (a === 'autorun') this.autorun = !this.autorun;
    if (a === 'moveForward' || a === 'moveBack') this.autorun = false;
  }

  private keyDown(e: KeyLike): void {
    if (typing(e.target) || e.metaKey) return;
    if (this.capture && !(isHeld(e.code) && e.code !== '')) {
      e.preventDefault();
      if (!e.repeat) this.capture(e.code === 'Escape' ? null : comboOf(e));
      return;
    }
    const shift = e.code === 'ShiftLeft' || e.code === 'ShiftRight';
    if (!e.repeat) this.shiftAlone = shift;
    // Alt alone would open the browser's menu as it is let go.
    if (this.on && (e.code === 'AltLeft' || e.code === 'AltRight')) e.preventDefault();
    const { actions, chord } = this.doneBy({ key: e.code }, isHeld(e.code) ? {} : e);
    if (actions.length === 0) return;
    // Space and the arrows would scroll the page, Tab would move the focus off the view, F1 would open
    // the browser's help, and what goes with Ctrl or Alt is the browser's. A slot's key is no one else's on the page.
    if (
      this.on &&
      (chord ||
        e.code === 'Space' ||
        e.code === 'Tab' ||
        e.code === 'F1' ||
        e.code.startsWith('Arrow') ||
        actions.some(isPlace))
    )
      e.preventDefault();
    if (e.repeat || this.keys.has(e.code)) return;
    this.keys.set(e.code, actions);
    this.trigger(actions, true);
  }

  /**
   * What a key or a button does with what is held: what is bound to them together; with Shift else what
   * it does alone; with Ctrl or Alt its step or turn, so that one may set off while a hand is still on
   * Ctrl. The rest is the browser's, and Ctrl S the page's own.
   */
  private doneBy(
    input: Binding,
    held: Omit<KeyLike, 'code' | 'preventDefault'>,
  ): { actions: Action[]; chord: Chord | undefined } {
    const live = CONTEXT_ACTIONS[this.context];
    const chord = chordOf(held);
    if (!chord) return { actions: actionsFor(this.bindings, input), chord };
    if (this.on) {
      const own = actionsFor(this.bindings, { ...input, with: chord }).filter((a) =>
        live.includes(a),
      );
      if (own.length) return { actions: own, chord };
    }
    const alone = actionsFor(this.bindings, input);
    if (chord === 'shift') return { actions: alone, chord: undefined };
    const steps = this.on && !(chord.startsWith('ctrl') && 'key' in input && input.key === 'KeyS');
    return { actions: steps ? alone.filter((a) => STEPS.has(a) && live.includes(a)) : [], chord };
  }

  private keyUp(e: KeyLike): void {
    const actions = this.letGo(e.code);
    if (!actions) return;
    if (this.shiftAlone && actions.includes('toggleRun')) this.edge('toggleRun');
    this.shiftAlone = false;
  }

  /** What the key that is let go did. */
  private letGo(code: string): Action[] | undefined {
    const actions = this.keys.get(code);
    if (!actions) return;
    this.keys.delete(code);
    this.trigger(actions, false);
    return actions;
  }

  /** A button beside the two that turn the view: a key, wherever the mouse is. */
  private sideDown(e: MouseLike): void {
    if (!this.on || turnsView(e.button)) return;
    e.preventDefault();
    this.shiftAlone = false;
    const code = mouseCode(e.button);
    if (this.capture) return this.capture(comboOf({ ...held(e), code }));
    const { actions } = this.doneBy({ button: e.button }, held(e));
    if (actions.length === 0 || this.keys.has(code)) return;
    this.keys.set(code, actions);
    this.trigger(actions, true);
  }

  private mouseDown(e: MouseLike): void {
    if (!this.on) return;
    // Back to the view: a panel's control gives up the focus, and with it the keys.
    const focused = this.t.document.activeElement as { blur?: () => void } | null | undefined;
    if (focused && focused !== this.t.element && typeof focused.blur === 'function') focused.blur();
    if (!turnsView(e.button)) return;
    if (this.rightButtonOnly && e.button !== 2) return;
    e.preventDefault();
    this.buttons.add(e.button);
    this.press = { button: e.button, x: e.clientX, y: e.clientY, moved: 0 };
    if (this.buttons.size === 1) this.turned = this.asked = false;
  }

  private mouseUp(e: MouseLike): void {
    if (!turnsView(e.button)) {
      if (this.on) e.preventDefault();
      this.letGo(mouseCode(e.button));
      return;
    }
    this.halted = false;
    if (!this.buttons.delete(e.button)) return;
    const p = this.press;
    if (p && p.button === e.button && p.moved < CLICK_SLOP)
      this.clicks.push({ button: p.button, x: p.x, y: p.y });
    if (p && p.button === e.button) this.press = null;
    if (this.buttons.size === 0) this.letCursorGo();
  }

  /** The cursor is seen again, where it is, or where the lock took it. */
  private letCursorGo(): void {
    this.t.document.documentElement?.classList.toggle('turning', false);
    if (this.locked) this.t.document.exitPointerLock();
  }

  /** A drag under way: no cursor, and the lock where the screen would end it. */
  private dragOn(e: MouseLike): void {
    if (!this.turned) this.t.document.documentElement?.classList.toggle('turning', true);
    this.turned = true;
    if (this.asked || this.locked) return;
    const s = this.t.screen;
    const near = (at: number | undefined, from: number, size: number) =>
      at === undefined || at < from + LOCK_EDGE || at >= from + size - LOCK_EDGE;
    if (
      s &&
      !near(e.screenX, s.availLeft ?? 0, s.width) &&
      !near(e.screenY, s.availTop ?? 0, s.height)
    )
      return;
    this.asked = true;
    this.lock();
  }

  private mouseMove(e: MouseLike): void {
    const dx = e.movementX;
    const dy = e.movementY;
    if (Math.abs(dx) > MAX_DELTA || Math.abs(dy) > MAX_DELTA) return;
    if (this.buttons.size === 0) return;
    // Let go where the page did not hear of it. Under the lock it hears all, and Chromium sends a
    // movement without buttons as it grants one.
    if (e.buttons === 0 && !this.asked) {
      this.buttons.clear();
      this.press = null;
      this.halted = false;
      return this.letCursorGo();
    }
    if (this.press) {
      this.press.moved += Math.abs(dx) + Math.abs(dy);
      if (this.press.moved < CLICK_SLOP) return;
    }
    this.dragOn(e);
    if (this.buttons.has(2)) {
      this.look.dx += dx;
      this.look.dy += dy;
    } else if (this.buttons.has(0)) {
      this.orbit.dx += dx;
      this.orbit.dy += dy;
    }
  }

  /** Not asked for raw: the drag began with the system's own speed of the pointer, and keeps it. */
  private lock(): void {
    try {
      void Promise.resolve(this.t.element.requestPointerLock()).catch(() => undefined);
    } catch {
      // No lock: the drag goes on as far as the screen does.
    }
  }

  private lockChanged(): void {
    const locked = this.t.document.pointerLockElement === this.t.element;
    // Locked after every button was already released: give it back at once (a drag's lock).
    if (locked && this.buttons.size === 0) this.t.document.exitPointerLock();
    // The browser took the lock (Escape) while a button was held.
    if (!locked && this.buttons.size > 0) this.releaseAll();
  }
}
