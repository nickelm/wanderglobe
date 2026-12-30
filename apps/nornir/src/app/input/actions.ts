/**
 * The input layer's actions (P-019, D-090): every key and button the world view reads goes
 * through a named action, bound to physical keys (`KeyboardEvent.code`, the same place on
 * every layout) and mouse buttons. Contexts say which actions are live: on the ground, in the
 * air, swimming, in the free camera, or over a panel. Two bindings per action (autorun has a
 * third, for mice whose back button is Mouse 5); the keybinding
 * dialog (WP-2.25) will let the player change them.
 */

export type Action =
  | 'moveForward'
  | 'moveBack'
  | 'sidestepLeft'
  | 'sidestepRight'
  | 'turnLeft'
  | 'turnRight'
  | 'jump'
  | 'descend'
  | 'toggleRun'
  | 'autorun'
  | 'freeCamera'
  | 'map'
  | 'places'
  | 'hud'
  | 'resetCamera'
  | 'snapback'
  | 'fast'
  | 'teleport'
  | 'copyView'
  | 'collision'
  | 'actionMenu'
  | 'drawWeapon'
  | 'playerLight'
  | CombatKey
  | BookmarkAction;

/**
 * The combat bindings (P-019's reserved keys; WP-2.126, D-707): Tab cycles the hostiles ahead,
 * Escape clears the target, 1 to 3 use the abilities. A click on a target selects it (the
 * intent's `clicks`).
 */
export type CombatKey =
  | 'targetNext'
  | 'clearTarget'
  | 'ability1'
  | 'ability2'
  | 'ability3'
  | 'ability4'
  | 'ability5'
  | 'ability6'
  | 'ability7'
  | 'ability8'
  | 'ability9'
  | 'ability10'
  | 'ability11'
  | 'ability12'
  | 'ability13'
  | 'ability14'
  | 'ability15'
  | 'ability16'
  | 'ability17'
  | 'ability18'
  | 'ability19';

/** The free camera's bookmarks: a number key recalls, Shift with it stores. */
export const BOOKMARK_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type BookmarkAction = `bookmark${(typeof BOOKMARK_SLOTS)[number]}`;
const BOOKMARK_ACTIONS = BOOKMARK_SLOTS.map((n) => `bookmark${n}` as BookmarkAction);

/** A physical key (`KeyboardEvent.code`) or a mouse button (`MouseEvent.button`: 3 is Mouse 4). */
export type Binding = { key: string } | { button: number };

/** D-090's defaults: A and D sidestep, Q, E and the arrows turn, Shift toggles run. */
export const DEFAULT_BINDINGS: Readonly<Record<Action, readonly Binding[]>> = {
  moveForward: [{ key: 'KeyW' }, { key: 'ArrowUp' }],
  moveBack: [{ key: 'KeyS' }, { key: 'ArrowDown' }],
  sidestepLeft: [{ key: 'KeyA' }],
  sidestepRight: [{ key: 'KeyD' }],
  turnLeft: [{ key: 'KeyQ' }, { key: 'ArrowLeft' }],
  turnRight: [{ key: 'KeyE' }, { key: 'ArrowRight' }],
  jump: [{ key: 'Space' }],
  descend: [{ key: 'KeyX' }],
  toggleRun: [{ key: 'ShiftLeft' }, { key: 'ShiftRight' }],
  // Both side buttons: a mouse's back button sends Mouse 4 or Mouse 5 depending on the mouse
  // and its driver (Niklas's MX Anywhere 3S).
  autorun: [{ key: 'NumLock' }, { button: 3 }, { button: 4 }],
  // F9 is P-019's; V is the shell's older key, kept until the keybinding dialog (WP-2.25).
  freeCamera: [{ key: 'F9' }, { key: 'KeyV' }],
  map: [{ key: 'KeyM' }],
  // The places list (WP-2.2e): the world's sightseeing places to fly to.
  places: [{ key: 'KeyL' }],
  // The orientation HUD (WP-2.100): the compass, the coordinates, the moving map inset.
  hud: [{ key: 'KeyH' }],
  // The chase camera (Niklas 2026-11-29): Backspace puts it back behind the character, F8
  // switches its snapback after an orbit on and off.
  resetCamera: [{ key: 'Backspace' }],
  snapback: [{ key: 'F8' }],
  // The free camera (P-019): Shift held for ten times the speed, T brings the character to the
  // camera, P copies the view for a report, G toggles terrain collision.
  fast: [{ key: 'ShiftLeft' }, { key: 'ShiftRight' }],
  teleport: [{ key: 'KeyT' }],
  copyView: [{ key: 'KeyP' }],
  collision: [{ key: 'KeyG' }],
  // The character's emotes and its rest, and its weapon outside a fight (P-051): keys P-019
  // leaves free.
  actionMenu: [{ key: 'KeyY' }],
  drawWeapon: [{ key: 'KeyZ' }],
  // The player's light (playerLight.ts), on foot and in the water; T is `teleport` in the free camera.
  playerLight: [{ key: 'KeyT' }],
  targetNext: [{ key: 'Tab' }],
  clearTarget: [{ key: 'Escape' }],
  ability1: [{ key: 'Digit1' }, { key: 'Numpad1' }],
  ability2: [{ key: 'Digit2' }, { key: 'Numpad2' }],
  ability3: [{ key: 'Digit3' }, { key: 'Numpad3' }],
  ability4: [{ key: 'Digit4' }, { key: 'Numpad4' }],
  ability5: [{ key: 'Digit5' }, { key: 'Numpad5' }],
  ability6: [{ key: 'Digit6' }, { key: 'Numpad6' }],
  ability7: [{ key: 'Digit7' }, { key: 'Numpad7' }],
  ability8: [{ key: 'Digit8' }, { key: 'Numpad8' }],
  ability9: [{ key: 'Digit9' }, { key: 'Numpad9' }],
  ability10: [{ key: 'Digit0' }, { key: 'Numpad0' }],
  ability11: [{ key: 'Minus' }],
  // Sleep, root, stun and waking a friend, and breaking free (WP-2.222).
  ability12: [{ key: 'KeyF' }],
  ability13: [{ key: 'KeyG' }],
  ability14: [{ key: 'KeyB' }],
  ability15: [{ key: 'KeyN' }],
  ability16: [{ key: 'Equal' }],
  // What holds a crowd (WP-2.223).
  ability17: [{ key: 'KeyJ' }],
  ability18: [{ key: 'KeyK' }],
  ability19: [{ key: 'KeyU' }],
  ...(Object.fromEntries(
    BOOKMARK_SLOTS.map((n) => [`bookmark${n}`, [{ key: `Digit${n}` }]]),
  ) as unknown as Record<BookmarkAction, readonly Binding[]>),
};

export type InputContext = 'ground' | 'air' | 'swim' | 'freeCamera' | 'ui';

const MOVEMENT: readonly Action[] = [
  'moveForward',
  'moveBack',
  'sidestepLeft',
  'sidestepRight',
  'turnLeft',
  'turnRight',
  'toggleRun',
  'autorun',
  'resetCamera',
  'snapback',
];

const COMBAT_KEYS: readonly CombatKey[] = [
  'targetNext',
  'clearTarget',
  'ability1',
  'ability2',
  'ability3',
  'ability4',
  'ability5',
  'ability6',
  'ability7',
  'ability8',
  'ability9',
  'ability10',
  'ability11',
  'ability12',
  'ability13',
  'ability14',
  'ability15',
  'ability16',
  'ability17',
  'ability18',
  'ability19',
];

/** The actions live in each context; the rest read as released there. */
export const CONTEXT_ACTIONS: Readonly<Record<InputContext, readonly Action[]>> = {
  ground: [
    ...MOVEMENT,
    ...COMBAT_KEYS,
    'jump',
    'freeCamera',
    'map',
    'places',
    'hud',
    'copyView',
    'actionMenu',
    'drawWeapon',
    'playerLight',
  ],
  air: [
    ...MOVEMENT,
    ...COMBAT_KEYS,
    'jump',
    'descend',
    'freeCamera',
    'map',
    'places',
    'hud',
    'playerLight',
  ],
  swim: [
    ...MOVEMENT,
    ...COMBAT_KEYS,
    'jump',
    'descend',
    'freeCamera',
    'map',
    'places',
    'hud',
    'copyView',
    'playerLight',
  ],
  freeCamera: [
    'moveForward',
    'moveBack',
    'sidestepLeft',
    'sidestepRight',
    'turnLeft',
    'turnRight',
    'jump',
    'descend',
    'fast',
    'teleport',
    'copyView',
    'collision',
    'hud',
    ...BOOKMARK_ACTIONS,
    'freeCamera',
    'map',
    'places',
  ],
  ui: [],
};

/** The actions a key or button triggers under `bindings`. */
export function actionsFor(
  bindings: Readonly<Record<Action, readonly Binding[]>>,
  input: Binding,
): Action[] {
  const out: Action[] = [];
  for (const [action, list] of Object.entries(bindings) as [Action, readonly Binding[]][]) {
    for (const b of list) {
      if ('key' in b && 'key' in input && b.key === input.key) out.push(action);
      if ('button' in b && 'button' in input && b.button === input.button) out.push(action);
    }
  }
  return out;
}
