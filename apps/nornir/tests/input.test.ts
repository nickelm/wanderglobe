/**
 * The input layer (src/app/input/): actions from keys and buttons, no stuck keys, clicks
 * against drags, the pointer lock held only while a button is, and the fixed step.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FixedStep } from '../src/app/input/fixedStep';
import { CLICK_SLOP, InputManager, MAX_DELTA } from '../src/app/input/inputManager';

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
  constructor(private readonly doc: FakeDocument) {
    super();
  }
  requestPointerLock(options?: { unadjustedMovement?: boolean }): Promise<void> {
    this.locks.push(options);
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
    expect(doc.pointerLockElement).toBe(el);
    mouse(win, 'mousemove', { movementX: 7, movementY: -2 });
    i = input.sample('freeCamera');
    expect(i.look).toEqual({ dx: 7, dy: -2 });
    mouse(win, 'mouseup', { button: 2 });
    expect(doc.pointerLockElement).toBe(null);
  });

  it('toggles autorun with either side button, and resets the camera on Backspace', () => {
    mouse(el, 'mousedown', { button: 4 });
    expect(input.sample('ground').autorun).toBe(true);
    mouse(el, 'mousedown', { button: 3 });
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

  it('leaves keys pressed with Ctrl to the shell', () => {
    key('keydown', 'KeyW', { ctrlKey: true });
    expect(input.sample('ground').forward).toBe(0);
  });

  it('locks the pointer for a drag, raw where offered, and lets it go with the last button', () => {
    mouse(el, 'mousedown', { button: 2 });
    expect(el.locks).toEqual([{ unadjustedMovement: true }]);
    expect(doc.pointerLockElement).toBe(el);
    mouse(win, 'mousemove', { movementX: 3, movementY: 0 });
    mouse(win, 'mousemove', { movementX: 20, movementY: -10 });
    mouse(el, 'mousedown', { button: 0 });
    // Both buttons move forward.
    expect(input.sample('ground').forward).toBe(1);
    mouse(win, 'mouseup', { button: 0 });
    expect(doc.pointerLockElement).toBe(el);
    mouse(win, 'mouseup', { button: 2 });
    expect(doc.pointerLockElement).toBe(null);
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
    doc.pointerLockElement = null;
    doc.dispatchEvent(new Event('pointerlockchange'));
    expect(input.dragging).toBe(false);
    input.enabled = false;
    mouse(el, 'mousedown', { button: 0 });
    expect(el.locks.length).toBe(1);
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
    el.dispatchEvent(side);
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
      'ability1',
      'ability2',
      'ability3',
      'clearTarget',
      'targetNext',
    ]);
    // In the free camera the number keys are the bookmarks', not the abilities'.
    key('keydown', 'Digit1');
    expect([...input.sample('freeCamera').pressed]).toEqual(['bookmark1']);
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
