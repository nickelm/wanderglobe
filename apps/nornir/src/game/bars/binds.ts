/**
 * Keys a player gives to one thing (P-074, D-1448): a key, alone or with Ctrl, Alt or Shift, what it
 * does, and on whom. One press is one act; a bind never does two things and never decides whether to.
 * Plain data, as the bars are. No function here changes what it is given.
 */
import { isDeed } from './bars';
import type { Deed } from './bars';

/**
 * Whom a bind is for: as the thing itself would choose, the chosen friend, oneself, the group's tank,
 * whoever of the group is hurt worst, whoever's frame the mouse is over, or the main assist's target.
 */
export const WHOMS = ['usual', 'chosen', 'me', 'tank', 'weakest', 'under', 'assist'] as const;
export type Whom = (typeof WHOMS)[number];

export interface Bind {
  /** The keys, as `comboOf` writes them. */
  readonly keys: string;
  readonly deed: Deed;
  readonly on: Whom;
}
export type Binds = readonly Bind[];

export interface Pressed {
  code: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const HELD = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$|^(CapsLock|NumLock|ScrollLock|Fn)$/;
/** Whether a key is only ever held with others. */
export const isHeld = (code: string): boolean => HELD.test(code) || code === '';

/** Keys as text, such as `Shift+KeyE`. AltGr, which some keyboards send as Ctrl and Alt, is Alt. */
export function comboOf({ code, ctrlKey, altKey, shiftKey }: Pressed): string {
  const held = [altKey ? 'Alt+' : ctrlKey ? 'Ctrl+' : '', shiftKey ? 'Shift+' : ''];
  return held.join('') + code;
}

const COMBO = /^(Ctrl\+|Alt\+)?(Shift\+)?([A-Z][A-Za-z0-9]*)$/;

/** Keys the browser or the system never gives up, and those that end what one is doing. */
const KEPT = new Set([
  ...['KeyW', 'KeyT', 'KeyN', 'Tab'].flatMap((k) => [`Ctrl+${k}`, `Ctrl+Shift+${k}`]),
  'Alt+Tab',
  'Alt+Shift+Tab',
  'Alt+F4',
  'Escape',
  'F11',
  'F12',
]);
export function mayBind(keys: string): boolean {
  const m = COMBO.exec(keys);
  return m !== null && !isHeld(m[3]) && !KEPT.has(keys);
}

/** Gives keys to a thing, and takes them from what had them. */
export const bind = (all: Binds, to: Bind): Binds =>
  mayBind(to.keys) ? [...all.filter((b) => b.keys !== to.keys), to] : all;

export const unbind = (all: Binds, keys: string): Binds => all.filter((b) => b.keys !== keys);

/** Changes whom a bind is for, in its place in the list. */
export const aim = (all: Binds, keys: string, on: Whom): Binds =>
  all.map((b) => (b.keys === keys ? { ...b, on } : b));

/** Reads binds from JSON, without what is not known. */
export function readBinds(raw: unknown): Binds {
  if (!Array.isArray(raw)) return [];
  let all: Binds = [];
  for (const b of raw as unknown[]) {
    const { keys, deed, on } = (b ?? {}) as Partial<Record<keyof Bind, unknown>>;
    if (typeof keys !== 'string' || !isDeed(deed)) continue;
    all = bind(all, { keys, deed, on: WHOMS.find((w) => w === on) ?? 'usual' });
  }
  return all;
}
