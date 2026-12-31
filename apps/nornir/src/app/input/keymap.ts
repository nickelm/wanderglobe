/**
 * Keys as text, and changing them (P-084, WP-2.263). Any key, key combination or extra mouse button may
 * press any slot of the bars; what had it before gets the slot's old one in exchange, whether that was
 * another slot or a step to the left. Plain functions over the input layer's bindings (`actions.ts`):
 * none changes what it is given.
 */
import { actionsFor, CONTEXT_ACTIONS } from './actions';
import type { Action, Binding, Chord, Keymap } from './actions';

export interface Pressed {
  code: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const HELD = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$|^(CapsLock|NumLock|ScrollLock|Fn)$/;
/** Whether a key is only ever held with others. */
export const isHeld = (code: string): boolean => HELD.test(code) || code === '';

/** What is held with a key now. AltGr, which some keyboards send as Ctrl and Alt, is Alt. */
export function chordOf({ ctrlKey, altKey, shiftKey }: Omit<Pressed, 'code'>): Chord | undefined {
  const one = altKey ? 'alt' : ctrlKey ? 'ctrl' : undefined;
  return shiftKey ? (one ? `${one}+shift` : 'shift') : one;
}

const PREFIX: Readonly<Record<Chord, string>> = {
  ctrl: 'Ctrl+',
  alt: 'Alt+',
  shift: 'Shift+',
  'ctrl+shift': 'Ctrl+Shift+',
  'alt+shift': 'Alt+Shift+',
};

/** The browser counts left, wheel, right from 0; players say 1, 3 and 2, and 4 and 5 for the side ones. */
const BUTTONS = [1, 3, 2];
/** The name of a mouse button as a key. */
export const mouseCode = (button: number): string => `Mouse${BUTTONS[button] ?? button + 1}`;
const buttonOf = (n: number): number => (n < 4 ? BUTTONS.indexOf(n) : n - 1);

/** Keys as text, such as `Shift+KeyE` or `Mouse4`. */
export const comboOf = (p: Pressed): string => {
  const chord = chordOf(p);
  return (chord ? PREFIX[chord] : '') + p.code;
};

export const keysOf = (b: Binding): string =>
  (b.with ? PREFIX[b.with] : '') + ('key' in b ? b.key : mouseCode(b.button));

const COMBO = /^(Ctrl\+|Alt\+)?(Shift\+)?([A-Z][A-Za-z0-9]*)$/;

/** Reads keys back, null for what are none. */
export function bindingOf(keys: string): Binding | null {
  const m = COMBO.exec(keys);
  if (!m) return null;
  const held = chordOf({
    ctrlKey: m[1] === 'Ctrl+',
    altKey: m[1] === 'Alt+',
    shiftKey: m[2] !== undefined,
  });
  const mouse = /^Mouse([1-9])$/.exec(m[3]);
  return {
    ...(mouse ? { button: buttonOf(+mouse[1]) } : { key: m[3] }),
    ...(held && { with: held }),
  };
}

/**
 * Keys that the browser or the system never gives up, and those that end what one is doing. The left and
 * the right button turn the view.
 */
const KEPT = new Set([
  ...['KeyW', 'KeyT', 'KeyN', 'Tab'].flatMap((k) => [`Ctrl+${k}`, `Ctrl+Shift+${k}`]),
  'Alt+Tab',
  'Alt+Shift+Tab',
  'Alt+F4',
  'Escape',
  'F11',
  'F12',
]);

/** Whether a player may give these keys to something. */
export function mayBind(keys: string): boolean {
  const code = COMBO.exec(keys)?.[3];
  return code !== undefined && !isHeld(code) && !/^Mouse[12]$/.test(code) && !KEPT.has(keys);
}

/** The contexts in which the character is there, where one key has one meaning. */
const BODILY = new Set([
  ...CONTEXT_ACTIONS.ground,
  ...CONTEXT_ACTIONS.air,
  ...CONTEXT_ACTIONS.swim,
]);

/** What these keys do, null for nothing. The free camera's keys are its own. */
export function actionAt(map: Keymap, keys: string): Action | null {
  const b = bindingOf(keys);
  return (b && actionsFor(map, b).find((a) => BODILY.has(a))) ?? null;
}

/** What an action is called where a player is told that a key has it. */
export function actionName(a: Action): string {
  const at = /^place(\d+)$/.exec(a);
  if (at) return placeName(+at[1] - 1);
  return a.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase());
}

/** Where a place is, as the design has it: `Quickbar 2, slot 3`. */
export const placeName = (at: number): string =>
  `Quickbar ${Math.floor(at / 10) + 1}, slot ${(at % 10) + 1}`;

/** The keys of an action, as text. */
export const keysAt = (map: Keymap, a: Action): string[] => map[a].map(keysOf);

const without = (list: readonly Binding[], keys: string): Binding[] =>
  list.filter((b) => keysOf(b) !== keys);

export interface Rebound {
  readonly map: Keymap;
  /** What had the keys before; null where they were free. */
  readonly from: Action | null;
  /** What that one has in exchange; null for nothing. */
  readonly gets: string | null;
}

/**
 * Gives `keys` to an action, in place of `old` or, with null, beside what it has. If they are taken the
 * two swap: what had them gets `old`. Null for keys that nobody may have.
 */
export function rebind(
  map: Keymap,
  action: Action,
  old: string | null,
  keys: string,
): Rebound | null {
  if (!mayBind(keys)) return null;
  const from = actionAt(map, keys);
  if (from === action) {
    const kept = old === null || old === keys ? map[action] : without(map[action], old);
    return { map: { ...map, [action]: kept }, from: null, gets: null };
  }
  const to = bindingOf(keys)!;
  const back = old !== null && keysAt(map, action).includes(old) ? bindingOf(old) : null;
  const own = back ? map[action].map((b) => (keysOf(b) === old ? to : b)) : [...map[action], to];
  const next: Record<Action, readonly Binding[]> = { ...map, [action]: own };
  if (from)
    next[from] = back
      ? map[from].map((b) => (keysOf(b) === keys ? back : b))
      : without(map[from], keys);
  return { map: next, from, gets: from && back ? old : null };
}

/** Takes keys off an action. */
export const unbind = (map: Keymap, action: Action, keys: string): Keymap => ({
  ...map,
  [action]: without(map[action], keys),
});

/** What the second bar's numbers go with. */
export type Second = 'ctrl' | 'shift';
const digitOf = (at: number): string => `Digit${(at + 1) % 10}`;

/** What they go with now: with Shift where Shift and 1 press its first slot. */
export const secondOf = (map: Keymap): Second =>
  keysAt(map, 'place11').includes('Shift+Digit1') ? 'shift' : 'ctrl';

/**
 * Has the second bar's numbers go with Shift in place of Ctrl, or the reverse: some browsers keep Ctrl
 * with a number for their tabs. Only numbers that still have the other are changed.
 */
export function withSecond(map: Keymap, on: Second): Keymap {
  const [was, now] = on === 'shift' ? ['Ctrl+', 'Shift+'] : ['Shift+', 'Ctrl+'];
  let next = map;
  for (let i = 0; i < 10; i++) {
    const place = `place${i + 11}` as const;
    if (keysAt(next, place).includes(was + digitOf(i)))
      next = rebind(next, place, was + digitOf(i), now + digitOf(i))!.map;
  }
  return next;
}

/** What differs from the first keys, as plain data. */
export function writeKeys(map: Keymap, first: Keymap): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of Object.keys(first) as Action[])
    if (keysAt(map, a).join() !== keysAt(first, a).join()) out[a] = keysAt(map, a);
  return out;
}

/** Reads that back over the first keys. What is not known is left out; no keys do two things. */
export function readKeys(raw: unknown, first: Keymap): Keymap {
  if (typeof raw !== 'object' || raw === null) return first;
  const own = new Map<Action, Binding[]>();
  const taken = new Set<string>();
  for (const [a, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Object.hasOwn(first, a) || !Array.isArray(list)) continue;
    const action = a as Action;
    const may = (k: unknown): k is string =>
      typeof k === 'string' && !taken.has(k) && (mayBind(k) || keysAt(first, action).includes(k));
    const keys = (list as unknown[]).filter(may);
    if (BODILY.has(action)) for (const k of keys) taken.add(k);
    own.set(
      action,
      [...new Set(keys)].map((k) => bindingOf(k)!),
    );
  }
  const map: Record<Action, readonly Binding[]> = { ...first };
  for (const a of Object.keys(first) as Action[])
    map[a] =
      own.get(a) ?? (BODILY.has(a) ? first[a].filter((b) => !taken.has(keysOf(b))) : first[a]);
  return map;
}
