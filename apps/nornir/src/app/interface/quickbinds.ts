/**
 * The quickbinds (P-084): which keys press which slots beside their numbers. A press on a key, or on a
 * slot of the bars while the list is open, asks for the new one: a key, with Ctrl, Alt or Shift or alone,
 * or an extra mouse button. If it is taken the two swap, and the player is told. Under the list: whom
 * each slot is for, what the second bar's numbers go with, and the full screen.
 */
import { PLACE_ACTIONS } from '../input/actions';
import type { Action, Keymap } from '../input/actions';
import { canLockKeys } from '../input/fullScreen';
import type { InputManager } from '../input/inputManager';
import {
  actionName,
  keysAt,
  placeName,
  mayBind,
  rebind,
  secondOf,
  unbind,
  withSecond,
} from '../input/keymap';
import type { Rebound, Second } from '../input/keymap';
import { comboName } from '../input/keyNames';
import { button, el, textOf } from './dom';
import { iconPicture } from './icons';
import type { KeyStore } from './stores';

const BAR = 10;
/** The number of a place alone and with what may go with its bar. */
const numbersOf = (at: number): string[] => {
  const n = (at + 1) % BAR;
  return [[`Digit${n}`, `Numpad${n}`], [`Ctrl+Digit${n}`, `Shift+Digit${n}`], [`Alt+Digit${n}`]][
    Math.floor(at / BAR)
  ];
};

/** The keys a place has beside its number. */
export const quickKeys = (map: Keymap, at: number): string[] =>
  keysAt(map, PLACE_ACTIONS[at]).filter((k) => !numbersOf(at).includes(k));

/** What stands in a slot's corner: its number, or whatever else presses it. */
export function capOf(map: Keymap, at: number): string {
  const [first] = keysAt(map, PLACE_ACTIONS[at]);
  if (!first) return '';
  return numbersOf(at).includes(first) ? String((at + 1) % BAR) : comboName(first);
}

/** The keys that press a slot, without the number pad's, which are its number's again. */
export const firstKeys = (map: Keymap, at: number): string =>
  keysAt(map, PLACE_ACTIONS[at])
    .map(comboName)
    .filter((k) => !/\bNum /.test(k))
    .join(', ');

/** What the three bars are called after what goes with their numbers. */
export const barNames = (map: Keymap): string[] => [
  '',
  secondOf(map) === 'shift' ? 'Shift' : 'Ctrl',
  'Alt',
];

/** What a player is told of a change: who has the key now, and what its last owner has instead. */
export function changeWords(
  { map, from, gets }: Rebound,
  keys: string,
  what: string,
  nameOf: (a: Action) => string,
): string {
  const now = `${comboName(keys)}: ${what}.`;
  if (!from) return now;
  const left = keysAt(map, from).map(comboName);
  const has = gets ? comboName(gets) : left.length ? left.join(' and ') : 'no key now';
  return `${now} ${nameOf(from)} has ${has}.`;
}

export interface QuickbindsHost {
  readonly input: InputManager;
  readonly store: KeyStore;
  ask(a: Action): void;
  say(text: string): void;
  /** What is in a slot, null for nothing. */
  nameAt(at: number): string | null;
  /** Whom it is for, and who it could be for, by name. */
  whomAt(at: number): { on: string; of: readonly (readonly [id: string, name: string])[] };
  aim(at: number, on: string): void;
  /** Has presses on the slots come here, or no more. */
  picks(take: ((at: number) => void) | null): void;
  /** The page's own keys beside the input layer's, by their text. */
  readonly others: Readonly<Record<string, string>>;
  /** Told of each change of the keys. */
  changed(): void;
}

export class Quickbinds {
  readonly el = el('ni-panel ni-quickbinds');
  private readonly rows = el('ni-quick-rows');
  private readonly line = textOf(this.el.appendChild(el('ni-quick-line')));
  private readonly foot = el('ni-quick-foot');
  /** What waits for its new key, and the key it is to replace. */
  private asking: { at: number; old: string | null } | null = null;
  private said = '';
  private listed = '';

  constructor(private readonly host: QuickbindsHost) {
    const close = button(
      'ni-button ni-drop',
      'Close',
      () => (this.open = false),
      iconPicture('close', { size: 12 }),
    );
    this.el.prepend(el('ni-quick-head', 'div', el('ni-quick-title', 'div', 'Quickbinds'), close));
    this.el.append(this.rows, this.foot);
    this.el.hidden = true;
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  set open(on: boolean) {
    this.el.hidden = !on;
    this.said = '';
    this.stop();
    this.host.picks(on ? (at) => this.pick(at) : null);
    this.show();
  }

  private get map(): Keymap {
    return this.host.store.map;
  }

  private keep(map: Keymap): void {
    this.host.store.map = this.host.input.bindings = map;
    this.host.changed();
  }

  /** A slot was pressed: its first quickbind is asked for anew, or one beside its number. */
  private pick(at: number): void {
    this.ask(at, quickKeys(this.map, at)[0] ?? null);
  }

  private ask(at: number, old: string | null): void {
    this.asking = { at, old };
    this.said = '';
    this.host.input.capture = (keys) => {
      if (keys === null) this.stop();
      else this.settle(keys);
      this.show();
    };
    this.show();
  }

  private stop(): void {
    this.asking = null;
    this.host.input.capture = null;
  }

  private nameOf(at: number): string {
    return this.host.nameAt(at) ?? placeName(at);
  }

  private settle(keys: string): void {
    const { at, old } = this.asking!;
    if (!mayBind(keys)) {
      this.said = `${comboName(keys)} cannot be given away. Another one?`;
      return;
    }
    const done = rebind(this.map, PLACE_ACTIONS[at], old, keys)!;
    this.stop();
    this.keep(done.map);
    const other = this.host.others[keys];
    this.said =
      changeWords(done, keys, this.nameOf(at), (a) => {
        const place = PLACE_ACTIONS.indexOf(a as (typeof PLACE_ACTIONS)[number]);
        return place < 0 ? actionName(a) : this.nameOf(place);
      }) + (other ? ` The page’s ${other} has no key now.` : '');
    this.host.say(this.said);
  }

  /** Draws the list, if anything in it is new. */
  show(): void {
    if (!this.open) return;
    const { host, map, asking } = this;
    this.line.set(
      asking && !this.said
        ? `${this.nameOf(asking.at)}: press the new key. Escape leaves it as it is.`
        : this.said ||
            'Any key can press a slot. Click a key below or a slot, then press the new one.',
    );
    const places = PLACE_ACTIONS.map((_, at) => at).filter(
      (at) => at === asking?.at || quickKeys(map, at).length > 0,
    );
    const all = places.map((at) => ({
      at,
      name: host.nameAt(at),
      keys: quickKeys(map, at),
      whom: host.whomAt(at),
    }));
    const now = JSON.stringify([all, asking, secondOf(map)]);
    if (now === this.listed) return;
    this.listed = now;
    this.rows.replaceChildren(...all.map((row) => this.row(row)));
    this.foot.replaceChildren(...this.feet());
  }

  private row({
    at,
    name,
    keys,
    whom,
  }: {
    at: number;
    name: string | null;
    keys: string[];
    whom: ReturnType<QuickbindsHost['whomAt']>;
  }): HTMLElement {
    const { asking } = this;
    const waits = (old: string | null) => asking?.at === at && asking.old === old;
    const cap = (k: string | null) => {
      const b = button(
        `ni-button ni-quick-key${waits(k) ? ' ni-main' : ''}`,
        'Press the new key after this',
        () => this.ask(at, k),
        waits(k) || k === null ? 'Press a key' : comboName(k),
      );
      if (k === null) return b;
      const off = button(
        'ni-button ni-drop',
        `Take ${comboName(k)} off it`,
        () => {
          this.stop();
          this.keep(unbind(this.map, PLACE_ACTIONS[at], k));
          this.show();
        },
        iconPicture('close', { size: 10 }),
      );
      return el('ni-quick-pair', 'div', b, off);
    };
    const caps = el('ni-quick-caps', 'div', ...keys.map(cap), ...(waits(null) ? [cap(null)] : []));
    const what = el(
      'ni-quick-what',
      'div',
      el('ni-quick-name', 'div', name ?? 'Empty'),
      el('ni-quick-where', 'div', placeName(at)),
    );
    if (whom.of.length > 1) {
      const select = el('ni-field', 'select');
      select.title = 'Whom it is for';
      select.append(
        ...whom.of.map(([id, n]) => new Option(`For: ${n}`, id, false, id === whom.on)),
      );
      select.addEventListener('change', () => {
        this.host.aim(at, select.value);
        // The keys are the game's again.
        select.blur();
        this.show();
      });
      what.append(select);
    }
    return el('ni-quick-row', 'div', caps, el('ni-quick-arrow', 'div', '→'), what);
  }

  private feet(): HTMLElement[] {
    const { host, map } = this;
    const second = (on: Second, name: string) => {
      const b = button(
        'ni-button',
        `${name} and a number press the second bar`,
        () => {
          this.useSecond(on);
          this.show();
        },
        name,
      );
      b.setAttribute('aria-pressed', String(secondOf(map) === on));
      return b;
    };
    return [
      el(
        'ni-quick-choice',
        'div',
        el('', 'span', 'The second bar’s numbers go with'),
        second('ctrl', 'Ctrl'),
        second('shift', 'Shift'),
      ),
      el(
        'ni-quick-note',
        'div',
        canLockKeys()
          ? 'If your browser changes tabs with Ctrl and a number, take Shift, or play in full screen: there it leaves the keys to the game.'
          : 'If your browser changes tabs with Ctrl and a number, take Shift.',
      ),
      el(
        'ni-quick-choice',
        'div',
        button('ni-button', '', () => host.ask('fullScreen'), 'Full screen'),
        button(
          'ni-button',
          'All keys as they were at first',
          () => {
            this.stop();
            this.keep(host.store.first);
            this.said = 'All keys are as they were at first.';
            this.show();
          },
          'Reset keys',
        ),
      ),
    ];
  }

  /** Has the second bar's numbers go with Ctrl or with Shift. */
  useSecond(on: Second): void {
    this.stop();
    this.keep(withSecond(this.map, on));
    this.said = `The second bar: ${on === 'shift' ? 'Shift' : 'Ctrl'} and a number.`;
    this.host.say(this.said);
  }
}

/** A question with two answers, over the messages: nothing waits for it. */
export function offer(
  text: string,
  yes: readonly [name: string, act: () => void],
  no: string,
): HTMLElement {
  const box = el('ni-offer', 'div', el('', 'div', text));
  const answer = (name: string, cls: string, act: () => void) =>
    button(
      `ni-button${cls}`,
      '',
      () => {
        act();
        box.remove();
      },
      name,
    );
  box.append(
    el(
      'ni-quick-choice',
      'div',
      answer(yes[0], ' ni-main', yes[1]),
      answer(no, '', () => undefined),
    ),
  );
  return box;
}
