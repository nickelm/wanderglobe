/** Keys as text and their changes (P-084, WP-2.263): swaps, the second bar's Shift, what is kept. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, withInterface } from '../src/app/input/actions';
import type { Action, Keymap } from '../src/app/input/actions';
import { TabWatch } from '../src/app/input/fullScreen';
import {
  actionAt,
  actionName,
  bindingOf,
  comboOf,
  isHeld,
  keysAt,
  keysOf,
  mayBind,
  readKeys,
  rebind,
  secondOf,
  unbind,
  withSecond,
  writeKeys,
} from '../src/app/input/keymap';
import { comboName } from '../src/app/input/keyNames';
import { barNames, capOf, changeWords, quickKeys } from '../src/app/interface/quickbinds';
import { KeyStore } from '../src/app/interface/stores';

const FIRST = withInterface(DEFAULT_BINDINGS);
/** Every key does one thing where the character is there. */
const once = (map: Keymap): void => {
  for (const a of Object.keys(map) as Action[])
    if (/^(place|move|turn|sidestep|tab|target)/.test(a))
      for (const k of keysAt(map, a)) expect(actionAt(map, k), `${a} ${k}`).toBe(a);
};

describe('keys as text', () => {
  it('are written one way, and read back', () => {
    expect(comboOf({ code: 'KeyE' })).toBe('KeyE');
    expect(comboOf({ code: 'KeyE', shiftKey: true })).toBe('Shift+KeyE');
    expect(comboOf({ code: 'Digit1', ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+Digit1');
    // AltGr.
    expect(comboOf({ code: 'Digit1', ctrlKey: true, altKey: true })).toBe('Alt+Digit1');
    for (const k of ['KeyE', 'Shift+KeyE', 'Alt+Shift+Digit1', 'Ctrl+Mouse4', 'Mouse3'])
      expect(keysOf(bindingOf(k)!)).toBe(k);
    expect(bindingOf('Mouse4')).toEqual({ button: 3 });
    // The wheel is the third.
    expect(bindingOf('Mouse3')).toEqual({ button: 1 });
    for (const k of ['', 'x+y', 'Shift+Ctrl+KeyE', 'Shift+']) expect(bindingOf(k), k).toBeNull();
    expect(comboName('Shift+Mouse4')).toBe('Shift Mouse 4');
    expect(['ShiftLeft', 'ControlRight', 'AltLeft', 'KeyA'].map(isHeld)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('are never the browser’s, nor the buttons that turn the view', () => {
    for (const k of [
      ...['Ctrl+KeyW', 'Ctrl+Shift+KeyN', 'Alt+F4', 'Escape', 'Shift+ShiftLeft', 'x+y'],
      ...['Mouse1', 'Shift+Mouse2'],
    ])
      expect(mayBind(k), k).toBe(false);
    for (const k of ['KeyF', 'Shift+KeyW', 'Alt+KeyW', 'Ctrl+Digit1', 'Numpad5', 'Minus', 'Mouse4'])
      expect(mayBind(k), k).toBe(true);
  });

  it('do one thing each at first', () => once(FIRST));
});

describe('a changed key', () => {
  it('is free, or swaps with what had it', () => {
    const one = rebind(FIRST, 'place3', null, 'Shift+KeyE')!;
    expect([one.from, one.gets]).toEqual([null, null]);
    expect(quickKeys(one.map, 2)).toEqual(['Shift+KeyE']);
    const two = rebind(one.map, 'place6', null, 'Shift+KeyF')!;
    // Two slots swap.
    const swap = rebind(two.map, 'place3', 'Shift+KeyE', 'Shift+KeyF')!;
    expect([swap.from, swap.gets]).toEqual(['place6', 'Shift+KeyE']);
    expect([quickKeys(swap.map, 2), quickKeys(swap.map, 5)]).toEqual([
      ['Shift+KeyF'],
      ['Shift+KeyE'],
    ]);
    once(swap.map);
    // A slot and a turn.
    const turn = rebind(one.map, 'place3', 'Shift+KeyE', 'KeyE')!;
    expect(turn.from).toBe('turnRight');
    expect(keysAt(turn.map, 'turnRight').sort()).toEqual(['ArrowRight', 'Shift+KeyE']);
    once(turn.map);
    // A number and another.
    const digits = rebind(FIRST, 'place1', 'Digit1', 'Digit2')!;
    expect([capOf(digits.map, 0), capOf(digits.map, 1)]).toEqual(['2', '1']);
    // Nothing given in exchange: what had it loses it.
    const lost = rebind(FIRST, 'place3', null, 'KeyQ')!;
    expect([lost.from, lost.gets, keysAt(lost.map, 'turnLeft')]).toEqual([
      'turnLeft',
      null,
      ['ArrowLeft'],
    ]);
    // What it was given is as it was.
    expect(keysAt(FIRST, 'turnLeft')).toEqual(['KeyQ', 'ArrowLeft']);
  });

  it('is told', () => {
    const one = rebind(FIRST, 'place3', null, 'Shift+KeyE')!.map;
    const words = (done: ReturnType<typeof rebind>, keys: string) =>
      changeWords(done!, keys, 'Great heal', actionName);
    expect(words(rebind(one, 'place3', 'Shift+KeyE', 'KeyE'), 'KeyE')).toBe(
      'E: Great heal. Turn right has Shift E.',
    );
    expect(words(rebind(one, 'place3', null, 'Digit2'), 'Digit2')).toMatch(
      /^2: Great heal\. Quickbar 1, slot 2 has /,
    );
    expect(words(rebind(one, 'place3', null, 'KeyY'), 'KeyY')).toMatch(/^Y: Great heal\./);
    expect(words(rebind(one, 'place3', null, 'KeyO'), 'KeyO')).toBe('O: Great heal.');
  });

  it('stays its own, and is refused what nobody may have', () => {
    const one = rebind(FIRST, 'place3', null, 'KeyO')!.map;
    const again = rebind(one, 'place3', 'KeyO', 'KeyO')!;
    expect([again.from, quickKeys(again.map, 2)]).toEqual([null, ['KeyO']]);
    expect(rebind(one, 'place3', null, 'Escape')).toBeNull();
    expect(quickKeys(unbind(one, 'place3', 'KeyO'), 2)).toEqual([]);
  });
});

describe('the second bar with Shift', () => {
  it('goes there and back, and leaves what a player changed', () => {
    const own = rebind(FIRST, 'place12', 'Ctrl+Digit2', 'KeyO')!.map;
    const shift = withSecond(own, 'shift');
    expect([secondOf(own), secondOf(shift)]).toEqual(['ctrl', 'shift']);
    expect(barNames(shift)).toEqual(['', 'Shift', 'Alt']);
    expect(actionAt(shift, 'Shift+Digit1')).toBe('place11');
    expect(actionAt(shift, 'Ctrl+Digit1')).toBeNull();
    expect(actionAt(shift, 'Digit1')).toBe('place1');
    expect(keysAt(shift, 'place12')).toContain('KeyO');
    expect(withSecond(shift, 'ctrl')).toEqual(own);
    once(shift);
  });

  it('is offered once, where the page was left with Ctrl down', () => {
    const page = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    let told = 0;
    new TabWatch(page as never, doc as never, () => told++);
    const key = (type: string, code: string, ctrlKey = false) =>
      page.dispatchEvent(Object.assign(new Event(type), { code, ctrlKey }));
    const leave = () => {
      for (const v of ['hidden', 'visible']) {
        doc.visibilityState = v;
        doc.dispatchEvent(new Event('visibilitychange'));
      }
    };
    leave();
    key('keydown', 'ControlLeft', true);
    key('keyup', 'ControlLeft');
    leave();
    key('keydown', 'ControlLeft', true);
    key('keydown', 'Tab', true);
    leave();
    expect(told).toBe(0);
    key('keydown', 'ControlLeft', true);
    leave();
    expect(told).toBe(1);
    key('keydown', 'ControlLeft', true);
    leave();
    expect(told).toBe(1);
  });
});

describe('what is kept', () => {
  it('is what differs, and no key does two things', () => {
    const own = rebind(FIRST, 'place3', null, 'KeyQ')!.map;
    const raw = JSON.parse(JSON.stringify(writeKeys(own, FIRST)));
    expect(Object.keys(raw).sort()).toEqual(['place3', 'turnLeft']);
    expect(readKeys(raw, FIRST)).toEqual(own);
    // An interface that has since given that key to something of its own.
    const late = readKeys({ place3: ['KeyQ'], gone: ['KeyO'], place4: 7 }, FIRST);
    expect(keysAt(late, 'turnLeft')).toEqual(['ArrowLeft']);
    once(late);
    expect(keysAt(readKeys({ place3: ['Escape', 3, 'x+y'] }, FIRST), 'place3')).toEqual([]);
    for (const junk of [null, 7, 'x', {}]) expect(readKeys(junk, FIRST)).toEqual(FIRST);
  });

  it('lasts over a reload, apart from all else', () => {
    const kept = new Map<string, string>();
    const keep = () => ({
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
    const store = new KeyStore(keep as never, FIRST);
    store.map = rebind(store.map, 'place3', null, 'Mouse5')!.map;
    expect([...kept.keys()]).toEqual(['nornir.interface.keys']);
    expect(quickKeys(new KeyStore(keep as never, FIRST).map, 2)).toEqual(['Mouse5']);
  });
});
