/**
 * The list of keys on the main window's Game tab (P-084, WP-2.291b): what one can press, in groups, with
 * the keys as they are now, a player's own among them. A page adds its own (`more`).
 */
import type { Action, Keymap } from '../input/actions';
import { keysAt } from '../input/keymap';
import { comboName } from '../input/keyNames';
import type { SectionView } from './view';

/** Actions of the input layer whose keys stand together, or the keys themselves as words. */
type Of = readonly Action[] | string;
export type KeyLine = readonly [of: Of, does: string];

const GROUPS: readonly (readonly [name: string, lines: readonly KeyLine[]])[] = [
  [
    'Moving',
    [
      [['moveForward'], 'Forward'],
      [['moveBack'], 'Back'],
      [['sidestepLeft'], 'A step to the left'],
      [['sidestepRight'], 'A step to the right'],
      [['turnLeft'], 'Turn left'],
      [['turnRight'], 'Turn right'],
      [['jump'], 'Jump, or up in the water'],
      [['descend'], 'Down in the water'],
      [['toggleRun'], 'Walk or run'],
      [['sprint'], 'Sprint'],
      [['autorun'], 'Run on by yourself'],
    ],
  ],
  [
    'Looking',
    [
      ['Right drag', 'Look and turn'],
      ['Left drag', 'Look round yourself'],
      ['Wheel', 'Nearer and farther'],
      [['resetCamera'], 'The camera behind you again'],
      [['snapback'], 'Whether it swings back as you move'],
      [['freeCamera'], 'Fly'],
    ],
  ],
  [
    'Fighting',
    [
      [['targetNext'], 'The next enemy'],
      [['clearTarget'], 'Let the target go'],
      [['attack'], 'Attack, or leave off'],
      ['1 to 0', 'The first quickbar; the others with the keys beside them'],
      [['drawWeapon'], 'Draw or sheathe'],
    ],
  ],
  [
    'Interface',
    [
      [['tabCharacter'], 'Character'],
      [['tabInventory'], 'Inventory'],
      [['tabAbilities'], 'Abilities'],
      [['tabStyles'], 'Styles'],
      [['tabMagic'], 'Magic'],
      [['tabSpecialization'], 'Specialization'],
      [['tabGroup'], 'Group'],
      [['tabGame'], 'This page'],
      [['enemyNames'], 'Names over enemies'],
      [['friendNames'], 'Names over friends'],
      [['ownName'], 'Your own name'],
      [['roundMap'], 'The round map'],
      [['mapCloser', 'mapFarther'], 'The round map closer, farther out'],
      [['sky'], 'The hour and the weather'],
      [['lockWindows'], 'Move the windows'],
      [['nextLayout'], 'The next layout'],
      [['quickbinds'], 'Quickbinds'],
      [['look'], 'Skin and size'],
      [['fullScreen'], 'Full screen'],
      [['copyView'], 'Copy the view, for a report'],
    ],
  ],
];

/** The sections of the list; what has no key is left out. */
export function keyList(map: Keymap, more: readonly KeyLine[] = []): SectionView[] {
  const line = ([of, name]: KeyLine) => ({
    name,
    keys:
      typeof of === 'string'
        ? of
        : [...new Set(of.flatMap((a) => keysAt(map, a)).map(comboName))].join(', '),
  });
  return [...GROUPS, ...(more.length ? [['Here', more] as const] : [])].map(([name, lines]) => ({
    name,
    cards: [],
    keys: lines.map(line).filter((l) => l.keys !== ''),
  }));
}
