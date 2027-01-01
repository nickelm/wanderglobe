/**
 * The input layer (src/app/input/): actions from keys and buttons, no stuck keys, clicks
 * against drags, the pointer lock held only while a button is, and the fixed step.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { actionsFor, CONTEXT_ACTIONS, DEFAULT_BINDINGS } from '../src/app/input/actions';
import type { Action, Binding } from '../src/app/input/actions';
import { rebind, withSecond } from '../src/app/input/keymap';
import { FixedStep } from '../src/app/input/fixedStep';
import { CLICK_SLOP, InputManager, MAX_DELTA } from '../src/app/input/inputManager';

/**
 * The slice's bindings (WP-2.121, P-019 with D-090's A and D sidestepping, D-097, D-699): every
 * key and button the character's controls, its camera and the fight read, with its action.
 */
const SLICE_BINDINGS: readonly [Binding, Action][] = [
  [{ key: 'KeyW' }, 'moveForward'],
  [{ key: 'ArrowUp' }, 'moveForward'],
  [{ key: 'KeyS' }, 'moveBack'],
  [{ key: 'ArrowDown' }, 'moveBack'],
  [{ key: 'KeyA' }, 'sidestepLeft'],
  [{ key: 'KeyD' }, 'sidestepRight'],
  [{ key: 'KeyQ' }, 'turnLeft'],
  [{ key: 'ArrowLeft' }, 'turnLeft'],
  [{ key: 'KeyE' }, 'turnRight'],
  [{ key: 'ArrowRight' }, 'turnRight'],
  [{ key: 'Space' }, 'jump'],
  [{ key: 'ShiftLeft' }, 'toggleRun'],
  [{ key: 'ShiftRight' }, 'toggleRun'],
  [{ key: 'NumLock' }, 'autorun'],
  [{ button: 3 }, 'autorun'],
  [{ button: 4 }, 'autorun'],
  [{ key: 'Backspace' }, 'resetCamera'],
  [{ key: 'F8' }, 'snapback'],
  [{ key: 'F9' }, 'freeCamera'],
  [{ key: 'Tab' }, 'targetNext'],
  [{ key: 'Escape' }, 'clearTarget'],
  ...Array.from({ length: 10 }, (_, i): [Binding, Action][] => [
    [{ key: `Digit${(i + 1) % 10}` }, `place${i + 1}`],
    [{ key: `Numpad${(i + 1) % 10}` }, `place${i + 1}`],
    [{ key: `Digit${(i + 1) % 10}`, with: 'ctrl' }, `place${i + 11}`],
    [{ key: `Digit${(i + 1) % 10}`, with: 'alt' }, `place${i + 21}`],
  ]).flat(),
];

class FakeDocument extends EventTarget {
  pointerLockElement: unknown = null;
  visibilityState = 'visible';
  exits = 0;
  exitPointerLock(): void {
    this.exits++;
    this.pointerLockElement = null;
    this.dispatchEvent(new Event('pointerlockchange'));
  }
}

class FakeElement extends EventTarget {
  locks: unknown[] = [];
  noRaw = false;
  constructor(private readonly doc: FakeDocument) {
    super();
  }
  requestPointerLock(options?: { unadjustedMovement?: boolean }): Promise<void> {
    this.locks.push(options);
    if (options && this.noRaw) return Promise.reject(new Error('NotSupportedError'));
    this.doc.pointerLockElement = this;
    this.doc.dispatchEvent(new Event('pointerlockchange'));
    return Promise.resolve();
  }
}

const event = (type: string, fields: Record<string, unknown> = {}) => {
  const e = new Event(type, { cancelable: true });
  // Defined, not assigned: some fields (target) are getters on Event.
  for (const [k, v] of Object.entries(fields)) Object.defineProperty(e, k, { value: v });
  return e;
};

describe('the input layer', () => {
  let win: EventTarget;
  let doc: FakeDocument;
  let el: FakeElement;
  let input: InputManager;
  const key = (type: 'keydown' | 'keyup', code: string, extra = {}) =>
    win.dispatchEvent(event(type, { code, ...extra }));
  const mouse = (target: EventTarget, type: string, fields: Record<string, unknown>) =>
    target.dispatchEvent(
      event(type, { button: 0, clientX: 0, clientY: 0, movementX: 0, movementY: 0, ...fields }),
    );

  beforeEach(() => {
    win = new EventTarget();
    doc = new FakeDocument();
    el = new FakeElement(doc);
    input = new InputManager({ window: win, element: el, document: doc });
  });

  it('turns keys into movement, and lets go of every key when the window loses focus', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    key('keydown', 'KeyQ');
    let i = input.sample('ground');
    expect([i.forward, i.sidestep, i.turn]).toEqual([1, 1, -1]);
    win.dispatchEvent(new Event('blur'));
    i = input.sample('ground');
    expect([i.forward, i.sidestep, i.turn]).toEqual([0, 0, 0]);
    // A key released while the window was away does not come back.
    key('keyup', 'KeyW');
    expect(input.sample('ground').forward).toBe(0);
  });

  it('keeps an action held while any of its keys is', () => {
    key('keydown', 'KeyW');
    key('keydown', 'ArrowUp');
    key('keyup', 'KeyW');
    expect(input.sample('ground').forward).toBe(1);
    key('keyup', 'ArrowUp');
    expect(input.sample('ground').forward).toBe(0);
  });

  it('runs by default, toggles walk with Shift, and autoruns until moved', () => {
    expect(input.sample('ground').run).toBe(true);
    key('keydown', 'ShiftLeft');
    key('keydown', 'ShiftLeft', { repeat: true });
    key('keyup', 'ShiftLeft');
    expect(input.sample('ground').run).toBe(false);
    key('keydown', 'NumLock');
    key('keyup', 'NumLock');
    let i = input.sample('ground');
    expect([i.autorun, i.forward]).toEqual([true, 1]);
    key('keydown', 'KeyS');
    i = input.sample('ground');
    expect([i.autorun, i.forward]).toEqual([false, -1]);
  });

  it('reports presses as edges, only in the contexts where they are live', () => {
    key('keydown', 'F9');
    expect(input.sample('ground').pressed.has('freeCamera')).toBe(true);
    expect(input.sample('ground').pressed.has('freeCamera')).toBe(false);
    key('keyup', 'F9');
    key('keydown', 'KeyW');
    expect(input.sample('ui').forward).toBe(0);
    expect(input.sample('freeCamera').forward).toBe(1);
    key('keyup', 'KeyW');
    // Shift is the free camera's fast key there: it does not toggle the walker's run.
    key('keydown', 'ShiftLeft');
    let i = input.sample('freeCamera');
    expect([i.fast, i.run]).toEqual([true, true]);
    key('keyup', 'ShiftLeft');
    i = input.sample('ground');
    expect(i.run).toBe(true);
  });

  it('drags with the right button alone in the free camera, and lets go with it', () => {
    input.rightButtonOnly = true;
    mouse(el, 'mousedown', { button: 0 });
    expect(doc.pointerLockElement).toBe(null);
    mouse(win, 'mousemove', { movementX: 9, movementY: 9 });
    mouse(win, 'mouseup', { button: 0 });
    let i = input.sample('freeCamera');
    expect([i.orbit, i.look]).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
    mouse(el, 'mousedown', { button: 2 });
    mouse(win, 'mousemove', { movementX: 7, movementY: -2 });
    expect(doc.pointerLockElement).toBe(el);
    i = input.sample('freeCamera');
    expect(i.look).toEqual({ dx: 7, dy: -2 });
    mouse(win, 'mouseup', { button: 2 });
    expect(doc.pointerLockElement).toBe(null);
  });

  it('toggles autorun with either side button, and resets the camera on Backspace', () => {
    mouse(win, 'mousedown', { button: 4 });
    expect(input.sample('ground').autorun).toBe(true);
    mouse(win, 'mouseup', { button: 4 });
    mouse(win, 'mousedown', { button: 3 });
    expect(input.sample('ground').autorun).toBe(false);
    key('keydown', 'Backspace');
    key('keydown', 'F8');
    const i = input.sample('ground');
    expect([i.pressed.has('resetCamera'), i.pressed.has('snapback')]).toEqual([true, true]);
  });

  it('takes keys past a focused checkbox, not past a text field, and takes focus back on a press', () => {
    const box = { tagName: 'INPUT', type: 'checkbox' };
    key('keydown', 'KeyW', { target: box });
    expect(input.sample('ground').forward).toBe(1);
    key('keyup', 'KeyW', { target: box });
    const field = { tagName: 'INPUT', type: 'text' };
    key('keydown', 'KeyW', { target: field });
    expect(input.sample('ground').forward).toBe(0);
    // A press on the view blurs whatever the panel left focused.
    let blurred = 0;
    Object.defineProperty(doc, 'activeElement', { value: { blur: () => blurred++ } });
    mouse(el, 'mousedown', { button: 0 });
    mouse(win, 'mouseup', { button: 0 });
    expect(blurred).toBe(1);
  });

  it('leaves keys pressed with Ctrl to the shell, but for the steps', () => {
    key('keydown', 'KeyF', { ctrlKey: true });
    expect([...input.sample('ground').pressed]).toEqual([]);
    key('keydown', 'KeyW', { metaKey: true });
    expect(input.sample('ground').forward).toBe(0);
  });

  it('locks the pointer as a drag begins, raw where offered, and lets it go with the last button', () => {
    mouse(el, 'mousedown', { button: 2 });
    mouse(win, 'mousemove', { movementX: 3, movementY: 0 });
    expect(el.locks).toEqual([]);
    mouse(win, 'mousemove', { movementX: 20, movementY: -10 });
    expect(el.locks).toEqual([{ unadjustedMovement: true }]);
    expect(doc.pointerLockElement).toBe(el);
    mouse(el, 'mousedown', { button: 0 });
    // Both buttons move forward.
    expect(input.sample('ground').forward).toBe(1);
    mouse(win, 'mouseup', { button: 0 });
    expect(doc.pointerLockElement).toBe(el);
    mouse(win, 'mouseup', { button: 2 });
    expect(doc.pointerLockElement).toBe(null);
  });

  it('asks for a plain lock where raw movement is refused', async () => {
    el.noRaw = true;
    mouse(el, 'mousedown', { button: 2 });
    mouse(win, 'mousemove', { movementX: 20, movementY: 0 });
    await Promise.resolve();
    await Promise.resolve();
    expect(el.locks).toEqual([{ unadjustedMovement: true }, undefined]);
    expect(doc.pointerLockElement).toBe(el);
  });

  it('tells clicks from drags, drops spikes, and splits orbit from mouselook', () => {
    mouse(el, 'mousedown', { button: 0, clientX: 100, clientY: 50 });
    mouse(win, 'mousemove', { movementX: 1, movementY: 1 });
    mouse(win, 'mouseup', { button: 0 });
    let i = input.sample('ground');
    expect(i.clicks).toEqual([{ button: 0, x: 100, y: 50 }]);
    expect(i.orbit).toEqual({ dx: 0, dy: 0 });
    mouse(el, 'mousedown', { button: 0 });
    mouse(win, 'mousemove', { movementX: CLICK_SLOP + 6, movementY: 0 });
    mouse(win, 'mousemove', { movementX: MAX_DELTA + 1, movementY: 0 });
    mouse(win, 'mousemove', { movementX: 4, movementY: 2 });
    mouse(win, 'mouseup', { button: 0 });
    i = input.sample('ground');
    expect(i.clicks).toEqual([]);
    expect(i.orbit).toEqual({ dx: CLICK_SLOP + 10, dy: 2 });
    expect(i.look).toEqual({ dx: 0, dy: 0 });
    mouse(el, 'mousedown', { button: 2 });
    mouse(win, 'mousemove', { movementX: 10, movementY: -3 });
    expect(input.sample('ground').look).toEqual({ dx: 10, dy: -3 });
  });

  it('releases the buttons when the browser takes the lock, and stays off when disabled', () => {
    mouse(el, 'mousedown', { button: 2 });
    mouse(win, 'mousemove', { movementX: 20, movementY: 0 });
    doc.pointerLockElement = null;
    doc.dispatchEvent(new Event('pointerlockchange'));
    expect(input.dragging).toBe(false);
    input.enabled = false;
    mouse(el, 'mousedown', { button: 0 });
    mouse(win, 'mousemove', { movementX: 20, movementY: 0 });
    expect(el.locks).toEqual([{ unadjustedMovement: true }]);
    const menu = event('contextmenu');
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);
    input.enabled = true;
    const menu2 = event('contextmenu');
    el.dispatchEvent(menu2);
    expect(menu2.defaultPrevented).toBe(true);
  });

  it('stops the page from scrolling on Space and the arrows, held or not', () => {
    // A passive listener cannot prevent the default, and logs a warning each time it tries.
    for (const repeat of [false, true]) {
      const e = event('keydown', { code: 'Space', repeat });
      win.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    }
    const arrow = event('keydown', { code: 'ArrowUp' });
    win.dispatchEvent(arrow);
    expect(arrow.defaultPrevented).toBe(true);
    const side = event('mousedown', { button: 3, clientX: 0, clientY: 0 });
    win.dispatchEvent(side);
    expect(side.defaultPrevented).toBe(true);
  });

  it('takes Tab, Escape and 1 to 3 for combat on the ground, and keeps Tab on the view', () => {
    const tab = event('keydown', { code: 'Tab' });
    win.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    key('keyup', 'Tab');
    for (const code of ['Escape', 'Digit1', 'Digit2', 'Numpad3']) {
      key('keydown', code);
      key('keyup', code);
    }
    expect([...input.sample('ground').pressed].sort()).toEqual([
      'clearTarget',
      'place1',
      'place2',
      'place3',
      'targetNext',
    ]);
    // In the free camera the number keys are the bookmarks', not the abilities'.
    key('keydown', 'Digit1');
    expect([...input.sample('freeCamera').pressed]).toEqual(['bookmark1']);
  });

  it('tells the three bars apart by what is held with a number', () => {
    const at = (code: string, held: object = {}) => {
      const e = event('keydown', { code, ctrlKey: false, altKey: false, ...held });
      win.dispatchEvent(e);
      key('keyup', code);
      return [e.defaultPrevented, ...input.sample('ground').pressed];
    };
    expect(at('Digit2')).toEqual([true, 'place2']);
    expect(at('Digit2', { ctrlKey: true })).toEqual([true, 'place12']);
    expect(at('Digit0', { altKey: true })).toEqual([true, 'place30']);
    // AltGr.
    expect(at('Digit2', { altKey: true, ctrlKey: true })).toEqual([true, 'place22']);
    // What the browser and the page have with Ctrl stays theirs.
    for (const code of ['KeyF', 'KeyR', 'KeyC', 'Tab', 'KeyS'])
      expect(at(code, { ctrlKey: true }), code).toEqual([false]);
    // Alt let go would open the browser's menu.
    expect(at('AltLeft', { altKey: true })).toEqual([true]);
    expect(at('Digit2', { metaKey: true })).toEqual([false]);
  });

  /** Gives keys to a place beside what it has. */
  const give = (place: number, keys: string) =>
    (input.bindings = rebind(input.bindings, `place${place}` as Action, null, keys)!.map);

  it('presses a place with a changed key, and nothing else', () => {
    give(3, 'Shift+KeyE');
    give(4, 'KeyF');
    give(5, 'Ctrl+Digit2');
    const at = (code: string, held: object = {}) => {
      const e = event('keydown', { code, ...held });
      win.dispatchEvent(e);
      const { turn, forward, pressed } = input.sample('ground');
      key('keyup', code, held);
      return [e.defaultPrevented, turn, forward, ...pressed];
    };
    // Shift is down, and the pace stays as it is.
    key('keydown', 'ShiftLeft', { shiftKey: true });
    expect(at('KeyE', { shiftKey: true })).toEqual([true, 0, 0, 'place3']);
    key('keyup', 'ShiftLeft');
    expect(input.sample('ground').run).toBe(true);
    expect(at('KeyE')).toEqual([false, 1, 0, 'turnRight']);
    expect(at('KeyF')).toEqual([true, 0, 0, 'place4']);
    expect(at('Digit2', { ctrlKey: true })).toEqual([true, 0, 0, 'place5']);
    // With Shift a key without a meaning of its own there does what it does alone.
    expect(at('KeyQ', { shiftKey: true })).toEqual([false, -1, 0, 'turnLeft']);
    // Not in the free camera.
    input.sample('freeCamera');
    key('keydown', 'KeyF');
    expect([...input.sample('freeCamera').pressed]).toEqual([]);
  });

  it('keeps the pace while Shift is held for a number', () => {
    input.bindings = withSecond(DEFAULT_BINDINGS, 'shift');
    for (let n = 1; n <= 10; n++) {
      key('keydown', 'ShiftLeft', { shiftKey: true });
      key('keydown', `Digit${n % 10}`, { shiftKey: true });
      const { pressed, run } = input.sample('ground');
      expect([[...pressed], run]).toEqual([[`place${n + 10}`], true]);
      key('keyup', 'ShiftLeft');
      key('keyup', `Digit${n % 10}`);
      expect(input.sample('ground').run).toBe(true);
    }
    // Shift alone still changes it, as it is let go.
    key('keydown', 'ShiftLeft', { shiftKey: true });
    key('keyup', 'ShiftLeft');
    expect(input.sample('ground').run).toBe(false);
  });

  it('has the other mouse buttons for keys, wherever the mouse is', () => {
    give(6, 'Mouse5');
    give(7, 'Shift+Mouse4');
    const press = (button: number, held: object = {}) => {
      mouse(win, 'mousedown', { button, ...held });
      const { pressed } = input.sample('ground');
      mouse(win, 'mouseup', { button, ...held });
      return [...pressed];
    };
    expect(press(4)).toEqual(['place6']);
    key('keydown', 'ShiftLeft', { shiftKey: true });
    expect(press(3, { shiftKey: true })).toEqual(['place7']);
    key('keyup', 'ShiftLeft');
    expect(input.sample('ground')).toMatchObject({ run: true, autorun: false });
    expect(press(3)).toEqual(['autorun']);
    // And to whoever asks for the next keys.
    const got: (string | null)[] = [];
    input.capture = (keys) => got.push(keys);
    expect(press(1, { ctrlKey: true })).toEqual([]);
    expect(got).toEqual(['Ctrl+Mouse3']);
  });

  it('stands still on a halt until a step is pressed anew', () => {
    key('keydown', 'KeyW');
    key('keydown', 'NumLock');
    expect(input.sample('ground').forward).toBe(1);
    input.halt();
    expect(input.sample('ground').forward).toBe(0);
    key('keydown', 'KeyW', { repeat: true });
    expect(input.sample('ground').forward).toBe(0);
    key('keyup', 'KeyW');
    key('keydown', 'KeyW');
    expect(input.sample('ground').forward).toBe(1);
    key('keyup', 'KeyW');
    // Both buttons run; after a halt not until one is let go.
    mouse(el, 'mousedown', { button: 0 });
    mouse(el, 'mousedown', { button: 2 });
    expect(input.sample('ground').forward).toBe(1);
    input.halt();
    expect(input.sample('ground').forward).toBe(0);
    mouse(win, 'mouseup', { button: 0 });
    mouse(el, 'mousedown', { button: 0 });
    expect(input.sample('ground').forward).toBe(1);
  });

  it('goes on running where W went down before Shift', () => {
    give(8, 'Shift+KeyW');
    key('keydown', 'KeyW');
    key('keydown', 'ShiftLeft', { shiftKey: true });
    key('keydown', 'KeyW', { shiftKey: true, repeat: true });
    const { forward, pressed } = input.sample('ground');
    expect([forward, [...pressed]]).toEqual([1, ['moveForward']]);
    key('keyup', 'ShiftLeft');
    // Shift alone, as it is let go.
    expect(input.sample('ground').run).toBe(false);
  });

  it('hands the next keys to who asks for them', () => {
    const got: (string | null)[] = [];
    input.capture = (keys) => got.push(keys);
    key('keydown', 'ShiftLeft', { shiftKey: true });
    key('keydown', 'KeyW', { shiftKey: true });
    key('keydown', 'Escape');
    expect(got).toEqual(['Shift+KeyW', null]);
    const { forward, pressed } = input.sample('ground');
    expect([forward, pressed.has('clearTarget')]).toEqual([0, false]);
  });

  it('steps and turns with a hand on Ctrl', () => {
    key('keydown', 'KeyD', { ctrlKey: true });
    expect(input.sample('ground').sidestep).toBe(1);
    key('keyup', 'KeyD', { ctrlKey: true });
    expect(input.sample('ground').sidestep).toBe(0);
  });

  it('binds every key and button of the slice, live on the ground', () => {
    for (const [binding, action] of SLICE_BINDINGS) {
      expect(actionsFor(DEFAULT_BINDINGS, binding)).toContain(action);
      expect(CONTEXT_ACTIONS.ground).toContain(action);
    }
    // A and D sidestep and never turn (D-090, D-699); Q and E turn and never sidestep.
    expect(actionsFor(DEFAULT_BINDINGS, { key: 'KeyA' })).toEqual(['sidestepLeft']);
    expect(actionsFor(DEFAULT_BINDINGS, { key: 'KeyE' })).toEqual(['turnRight']);
  });

  it('turns each held key of the slice into its movement on the ground', () => {
    const held: [string, Partial<Record<'forward' | 'sidestep' | 'turn', number>>][] = [
      ['KeyW', { forward: 1 }],
      ['ArrowUp', { forward: 1 }],
      ['KeyS', { forward: -1 }],
      ['ArrowDown', { forward: -1 }],
      ['KeyA', { sidestep: -1 }],
      ['KeyD', { sidestep: 1 }],
      ['KeyQ', { turn: -1 }],
      ['ArrowLeft', { turn: -1 }],
      ['KeyE', { turn: 1 }],
      ['ArrowRight', { turn: 1 }],
    ];
    for (const [code, want] of held) {
      key('keydown', code);
      const i = input.sample('ground');
      expect({ forward: i.forward, sidestep: i.sidestep, turn: i.turn }).toEqual({
        forward: 0,
        sidestep: 0,
        turn: 0,
        ...want,
      });
      key('keyup', code);
    }
    // Space: a jump's edge, and held for the ascent in the air and in water.
    key('keydown', 'Space');
    let i = input.sample('ground');
    expect([i.pressed.has('jump'), i.ascend]).toEqual([true, true]);
    key('keyup', 'Space');
    i = input.sample('air');
    expect([i.pressed.has('jump'), i.ascend]).toEqual([false, false]);
  });

  it('cancels autorun with W or S, and toggles it off with its own key', () => {
    key('keydown', 'NumLock');
    key('keyup', 'NumLock');
    expect(input.sample('ground').forward).toBe(1);
    key('keydown', 'KeyW');
    key('keyup', 'KeyW');
    let i = input.sample('ground');
    expect([i.autorun, i.forward]).toEqual([false, 0]);
    key('keydown', 'NumLock');
    key('keyup', 'NumLock');
    key('keydown', 'NumLock');
    key('keyup', 'NumLock');
    i = input.sample('ground');
    expect([i.autorun, i.forward]).toEqual([false, 0]);
    // Sidestepping and turning keep it running.
    mouse(win, 'mousedown', { button: 3 });
    key('keydown', 'KeyD');
    key('keydown', 'KeyQ');
    i = input.sample('ground');
    expect([i.autorun, i.forward, i.sidestep, i.turn]).toEqual([true, 1, 1, -1]);
  });

  it('zooms by the wheel, a notch a step, out on a positive delta', () => {
    const wheel = (deltaY: number) => {
      const e = event('wheel', { deltaY });
      el.dispatchEvent(e);
      return e;
    };
    expect(wheel(120).defaultPrevented).toBe(true);
    wheel(53);
    wheel(-100);
    expect(input.sample('ground').zoom).toBe(1);
    expect(input.sample('ground').zoom).toBe(0);
  });

  it('lets go of held keys and both buttons when the page hides mid-movement', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyA');
    mouse(el, 'mousedown', { button: 0 });
    mouse(el, 'mousedown', { button: 2 });
    expect(input.sample('ground').forward).toBe(1);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    const i = input.sample('ground');
    expect([i.forward, i.sidestep, input.dragging, doc.pointerLockElement]).toEqual([
      0,
      0,
      false,
      null,
    ]);
    // The keys' and buttons' releases, which came while the page was away, change nothing.
    doc.visibilityState = 'visible';
    key('keyup', 'KeyW');
    mouse(win, 'mouseup', { button: 0 });
    expect(input.sample('ground').forward).toBe(0);
  });

  it('keeps sampling cheap', () => {
    key('keydown', 'KeyW');
    const t0 = performance.now();
    for (let k = 0; k < 10_000; k++) input.sample('ground');
    // Under a microsecond or two per frame's sample.
    expect((performance.now() - t0) / 10_000).toBeLessThan(0.02);
  });
});

describe('the fixed step', () => {
  it('cuts frames into steps and says how far the next one is', () => {
    const f = new FixedStep(0.01, 4);
    expect(f.advance(0.025)).toBe(2);
    expect(f.alpha).toBeCloseTo(0.5, 6);
    expect(f.advance(0.005)).toBe(1);
    expect(f.alpha).toBeCloseTo(0, 6);
    // A long frame takes at most maxSteps.
    expect(f.advance(1)).toBe(4);
  });
});
