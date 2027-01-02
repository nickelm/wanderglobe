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
  | 'sprint'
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
  | InterfaceKey
  | BookmarkAction;

/**
 * The combat bindings (P-019's reserved keys; WP-2.126, D-707): Tab cycles the hostiles ahead,
 * Escape clears the target, F6 begins and ends the attack (D-1665), and each of the thirty places of the three bars has an action of its
 * own (WP-2.244, D-1448), `place1` to `place10` those of the first bar. A click on a target selects
 * it (the intent's `clicks`).
 */
export type CombatKey = 'targetNext' | 'clearTarget' | 'attack' | PlaceAction;
export type PlaceAction = `place${number}`;
/** The bars' places in order. */
export const PLACE_ACTIONS: readonly PlaceAction[] = Array.from(
  { length: 30 },
  (_, i) => `place${i + 1}` as const,
);

/**
 * What the interface does (P-084), by key or by a click on it, which asks for the same action
 * (`InputManager.ask`): the eight tabs of the main window, the friends of the group and oneself as the
 * friendly target, that friend's own target and its lead of the group, the names above heads, the round
 * map, the windows' lock, the next layout, the list of quickbinds, the skins, the
 * messages' tabs and the full screen.
 */
export const TAB_ACTIONS = [
  'tabCharacter',
  'tabInventory',
  'tabAbilities',
  'tabStyles',
  'tabMagic',
  'tabSpecialization',
  'tabGroup',
  'tabGame',
] as const;
export type TabAction = (typeof TAB_ACTIONS)[number];
/** The cells of the group's window, eight at the most. */
export const FRIEND_ACTIONS = [
  'friend1',
  'friend2',
  'friend3',
  'friend4',
  'friend5',
  'friend6',
  'friend7',
  'friend8',
] as const;
export const INTERFACE_ACTIONS = [
  ...TAB_ACTIONS,
  ...FRIEND_ACTIONS,
  'friendSelf',
  'clearFriend',
  'assistFriend',
  'leadFriend',
  'enemyNames',
  'friendNames',
  'ownName',
  'roundMap',
  'mapCloser',
  'mapFarther',
  'sky',
  'lockWindows',
  'nextLayout',
  'quickbinds',
  'look',
  'talk',
  'fullScreen',
  'fullOnEntering',
] as const;
export type InterfaceKey = (typeof INTERFACE_ACTIONS)[number];

/** The free camera's bookmarks: a number key recalls, Shift with it stores. */
export const BOOKMARK_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type BookmarkAction = `bookmark${(typeof BOOKMARK_SLOTS)[number]}`;
const BOOKMARK_ACTIONS = BOOKMARK_SLOTS.map((n) => `bookmark${n}` as BookmarkAction);

/** What is held with a key. Alt stands for AltGr too, which some keyboards send as Ctrl and Alt. */
export type Chord = 'ctrl' | 'alt' | 'shift' | 'ctrl+shift' | 'alt+shift';
/**
 * A physical key (`KeyboardEvent.code`) or a mouse button (`MouseEvent.button`: 3 is Mouse 4), alone or
 * `with` others. `keymap.ts` writes them as text and changes them.
 */
export type Binding = { key: string; with?: Chord } | { button: number; with?: Chord };
export type Keymap = Readonly<Record<Action, readonly Binding[]>>;

/**
 * The keys that worked the second bar's places before there were bars. They still do, until a player
 * gives them to something else (P-074).
 */
const SECOND_KEYS: Readonly<Record<number, string>> = {
  11: 'KeyF',
  12: 'KeyG',
  13: 'KeyB',
  14: 'KeyN',
  15: 'KeyJ',
  16: 'KeyK',
  17: 'KeyU',
  18: 'Minus',
  20: 'Equal',
};

/** 1 to 0 for the first bar, with Ctrl for the second and with Alt for the third. */
function placeKeys(n: number): Binding[] {
  const digit = n % 10;
  if (n <= 10) return [{ key: `Digit${digit}` }, { key: `Numpad${digit}` }];
  if (n > 20) return [{ key: `Digit${digit}`, with: 'alt' }];
  const old = SECOND_KEYS[n];
  return [{ key: `Digit${digit}`, with: 'ctrl' }, ...(old ? [{ key: old }] : [])];
}

/** D-090's defaults: A and D sidestep, Q, E and the arrows turn, Shift toggles run. */
export const DEFAULT_BINDINGS: Keymap = {
  moveForward: [{ key: 'KeyW' }, { key: 'ArrowUp' }],
  moveBack: [{ key: 'KeyS' }, { key: 'ArrowDown' }],
  sidestepLeft: [{ key: 'KeyA' }],
  sidestepRight: [{ key: 'KeyD' }],
  turnLeft: [{ key: 'KeyQ' }, { key: 'ArrowLeft' }],
  turnRight: [{ key: 'KeyE' }, { key: 'ArrowRight' }],
  jump: [{ key: 'Space' }],
  descend: [{ key: 'KeyX' }],
  toggleRun: [{ key: 'ShiftLeft' }, { key: 'ShiftRight' }],
  // Where the interface is on (`withInterface`); a bar's slot has it everywhere.
  sprint: [],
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
  attack: [{ key: 'F6' }],
  ...(Object.fromEntries(PLACE_ACTIONS.map((a, i) => [a, placeKeys(i + 1)])) as Record<
    PlaceAction,
    readonly Binding[]
  >),
  // The interface's have keys only where it is on (`withInterface`).
  ...(Object.fromEntries(INTERFACE_ACTIONS.map((a) => [a, []])) as unknown as Record<
    InterfaceKey,
    readonly Binding[]
  >),
  ...(Object.fromEntries(
    BOOKMARK_SLOTS.map((n) => [`bookmark${n}`, [{ key: `Digit${n}` }]]),
  ) as unknown as Record<BookmarkAction, readonly Binding[]>),
};

const TAB_KEYS = ['KeyP', 'KeyI', 'KeyK', 'KeyL', 'KeyB', 'KeyN', 'KeyG', 'F1'];

/**
 * The keys where the interface is on (D-1510): the letters of its tabs and F1, taken from whatever had
 * them on the ground, and its switches with Alt. Copying the place moves from P to Alt with P, the
 * list of places from L to Alt with O. In the free camera, which has no interface, the letters stay as they were.
 */
export function withInterface(bindings: Keymap): Keymap {
  const out = { ...bindings };
  for (const a of CONTEXT_ACTIONS.ground)
    out[a] = out[a].filter((b) => !('key' in b && !b.with && TAB_KEYS.includes(b.key)));
  // The second bar's old letters are free for the quickbinds.
  for (const at of Object.keys(SECOND_KEYS))
    out[`place${at}` as Action] = out[`place${at}` as Action].filter((b) => b.with);
  TAB_ACTIONS.forEach((a, i) => (out[a] = [{ key: TAB_KEYS[i] }]));
  const alt = (key: string): readonly Binding[] => [{ key, with: 'alt' }];
  return {
    ...out,
    sprint: [{ key: 'KeyF' }],
    copyView: alt('KeyP'),
    places: alt('KeyO'),
    enemyNames: alt('KeyN'),
    friendNames: alt('KeyF'),
    ownName: alt('KeyY'),
    roundMap: alt('KeyM'),
    mapCloser: alt('Equal'),
    mapFarther: alt('Minus'),
    sky: alt('KeyH'),
    lockWindows: alt('KeyK'),
    nextLayout: alt('KeyL'),
    quickbinds: alt('KeyB'),
    look: alt('KeyI'),
    fullScreen: alt('Enter'),
  };
}

export type InputContext = 'ground' | 'air' | 'swim' | 'freeCamera' | 'ui';

const MOVEMENT: readonly Action[] = [
  'moveForward',
  'moveBack',
  'sidestepLeft',
  'sidestepRight',
  'turnLeft',
  'turnRight',
  'toggleRun',
  'sprint',
  'autorun',
  'resetCamera',
  'snapback',
];

const COMBAT_KEYS: readonly (CombatKey | InterfaceKey)[] = [
  'targetNext',
  'clearTarget',
  'attack',
  ...PLACE_ACTIONS,
  ...INTERFACE_ACTIONS,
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
  // Over the map: back to the walk.
  ui: ['map', 'clearTarget'],
};

/** The actions a key or button triggers under `bindings`. */
export function actionsFor(bindings: Keymap, input: Binding): Action[] {
  const out: Action[] = [];
  for (const [action, list] of Object.entries(bindings) as [Action, readonly Binding[]][]) {
    for (const b of list) {
      if (b.with !== input.with) continue;
      if ('key' in b && 'key' in input && b.key === input.key) out.push(action);
      if ('button' in b && 'button' in input && b.button === input.button) out.push(action);
    }
  }
  return out;
}
