/**
 * The bank at the lower right (P-084): the seven tabs of the main window with their keys, and over them
 * the names above heads (for enemies, for friends, or for both), the round map, and the windows' lock.
 */
import { TAB_ACTIONS } from '../input/actions';
import type { Action, TabAction } from '../input/actions';
import { button, el, Slot } from './dom';
import { iconPicture } from './icons';
import type { IconId } from './icons';
import type { Layout } from './layout';

const TABS: Readonly<Record<TabAction, readonly [name: string, icon: IconId]>> = {
  tabCharacter: ['Character', 'person'],
  tabInventory: ['Inventory', 'bag'],
  tabAbilities: ['Abilities', 'star'],
  tabStyles: ['Styles', 'sword'],
  tabMagic: ['Magic', 'book'],
  tabSpecialization: ['Specialization', 'branch'],
  tabGroup: ['Group', 'people'],
};

export class Bank {
  readonly el = el('ni-bank');
  private readonly names: Slot<string>;
  private readonly map: Slot<boolean>;
  private readonly lock: Slot<boolean>;

  /** `keyOf` says how a key is called; `ready` the tabs that open something already. */
  constructor(
    ask: (a: Action) => void,
    keyOf: (a: Action) => string,
    ready: ReadonlySet<TabAction>,
  ) {
    const side = (kind: 'enemy' | 'friend', a: Action) =>
      button(
        'ni-side-button',
        `Names over ${kind === 'enemy' ? 'enemies' : 'friends'} (${keyOf(a)})`,
        () => ask(a),
        el(`ni-side ni-side-${kind}`, 'span'),
      );
    const enemies = side('enemy', 'enemyNames');
    const friends = side('friend', 'friendNames');
    const names = el(
      'ni-back ni-switch ni-names',
      'div',
      iconPicture('names', { size: 18 }),
      el('', 'span', 'Names'),
      enemies,
      friends,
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
      const [e, f] = JSON.parse(now) as [boolean, boolean];
      enemies.setAttribute('aria-pressed', String(e));
      friends.setAttribute('aria-pressed', String(f));
      names.classList.toggle('ni-dim', !e && !f);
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
          const there = ready.has(a);
          return button(
            `ni-tab${there ? '' : ' ni-dim'}`,
            `${name} (${keyOf(a)})${there ? '' : ': comes with the main window'}`,
            () => ask(a),
            iconPicture(icon, { size: 21 }),
            el('ni-tab-key', 'span', keyOf(a)),
          );
        }),
      ),
    );
  }

  show({ names, windows }: Layout, locked: boolean): void {
    this.names.set(JSON.stringify([names.enemies, names.friends]));
    this.map.set(windows.map.shown);
    this.lock.set(locked);
  }
}
