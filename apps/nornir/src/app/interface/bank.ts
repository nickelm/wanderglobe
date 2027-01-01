/**
 * The bank at the lower right (P-084): the seven tabs of the main window with their keys, and over them
 * the names above heads (for enemies, for friends and for oneself), the round map, and the windows' lock.
 */
import { TAB_ACTIONS } from '../input/actions';
import type { Action } from '../input/actions';
import { button, el, Slot } from './dom';
import { iconPicture } from './icons';
import type { Layout } from './layout';
import { TABS } from './tabs';

const OVER = {
  enemy: 'Names over enemies',
  friend: 'Names over friends',
  self: 'Your own name',
} as const;

export class Bank {
  readonly el = el('ni-bank');
  private readonly names: Slot<string>;
  private readonly map: Slot<boolean>;
  private readonly lock: Slot<boolean>;

  /** `keyOf` says how a key is called. */
  constructor(ask: (a: Action) => void, keyOf: (a: Action) => string) {
    const side = (kind: 'enemy' | 'friend' | 'self', a: Action) =>
      button(
        'ni-side-button',
        `${OVER[kind]} (${keyOf(a)})`,
        () => ask(a),
        el(`ni-side ni-side-${kind}`, 'span'),
      );
    const enemies = side('enemy', 'enemyNames');
    const friends = side('friend', 'friendNames');
    const own = side('self', 'ownName');
    const names = el(
      'ni-back ni-switch ni-names',
      'div',
      iconPicture('names', { size: 18 }),
      el('', 'span', 'Names'),
      enemies,
      friends,
      own,
    );
    const map = button(
      'ni-back ni-switch',
      `The round map (${keyOf('roundMap')})`,
      () => ask('roundMap'),
      iconPicture('map', { size: 18 }),
      'Map',
    );
    const lock = button('ni-back ni-switch ni-lock', '', () => ask('lockWindows'));
    this.names = new Slot((now) => {
      const on = JSON.parse(now) as boolean[];
      [enemies, friends, own].forEach((b, i) => b.setAttribute('aria-pressed', String(on[i])));
      names.classList.toggle('ni-dim', !on.includes(true));
    });
    this.map = new Slot((on) => {
      map.setAttribute('aria-pressed', String(on));
      map.classList.toggle('ni-dim', !on);
    });
    this.lock = new Slot((on) => {
      lock.replaceChildren(
        iconPicture(on ? 'locked' : 'unlocked', { size: 18 }),
        on ? 'Locked' : 'Unlocked',
      );
      lock.title = `${on ? 'Unlock the windows to move them' : 'Lock the windows'} (${keyOf('lockWindows')})`;
    });
    this.el.append(
      el('ni-switches', 'div', names, map, lock),
      el(
        'ni-back ni-tabs',
        'div',
        ...TAB_ACTIONS.map((a) => {
          const [name, icon] = TABS[a];
          return button(
            'ni-tab',
            `${name} (${keyOf(a)})`,
            () => ask(a),
            iconPicture(icon, { size: 21 }),
            el('ni-tab-key', 'span', keyOf(a)),
          );
        }),
      ),
    );
  }

  show({ names, windows }: Layout, locked: boolean): void {
    this.names.set(JSON.stringify([names.enemies, names.friends, names.own]));
    this.map.set(windows.map.shown);
    this.lock.set(locked);
  }
}
