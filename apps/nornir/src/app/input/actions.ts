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
 * Escape clears the target, and each of the thirty places of the three bars has an action of its
 * own (WP-2.244, D-1448), `place1` to `place10` those of the first bar. A click on a target selects
 * it (the intent's `clicks`).
 */
export type CombatKey = 'targetNext' | 'clearTarget' | PlaceAction;
export type PlaceAction = `place${number}`;
/** The bars' places in order. */
export const PLACE_ACTIONS: readonly PlaceAction[] = Array.from(
  { length: 30 },
  (_, i) => `place${i + 1}` as const,
);

/** The free camera's bookmarks: a number key recalls, Shift with it stores. */
export const BOOKMARK_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type BookmarkAction = `bookmark${(typeof BOOKMARK_SLOTS)[number]}`;
const BOOKMARK_ACTIONS = BOOKMARK_SLOTS.map((n) => `bookmark${n}` as BookmarkAction);

/** A key held with another one. Alt stands for AltGr too, which some keyboards send as Ctrl and Alt. */
export type Chord = 'ctrl' | 'alt';
/**
 * A physical key (`KeyboardEvent.code`), alone or `with` another, or a mouse button
 * (`MouseEvent.button`: 3 is Mouse 4).
 */
export type Binding = { key: string; with?: Chord } | { button: number };

/**
 * The keys that worked the second bar's places before there were bars. They still do, until a player
 * binds them to something else (P-074).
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
  ...(Object.fromEntries(PLACE_ACTIONS.map((a, i) => [a, placeKeys(i + 1)])) as Record<
    PlaceAction,
    readonly Binding[]
  >),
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

const COMBAT_KEYS: readonly CombatKey[] = ['targetNext', 'clearTarget', ...PLACE_ACTIONS];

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

/** The action that a player would lose who gives `keys` (`Ctrl+KeyF`) to something else, null for none. */
export function actionAt(
  bindings: Readonly<Record<Action, readonly Binding[]>>,
  keys: string,
): Action | null {
  const parts = keys.split('+');
  if (parts.includes('Shift')) return null;
  const held = parts.length > 1 ? (parts[0].toLowerCase() as Chord) : undefined;
  const all = actionsFor(bindings, { key: parts.at(-1)!, ...(held && { with: held }) });
  return all.find((a) => CONTEXT_ACTIONS.ground.includes(a)) ?? null;
}

/** What an action is called where a player is told that a key has it. */
export function actionName(a: Action): string {
  const at = /^place(\d+)$/.exec(a);
  if (at) return `${['1st', '2nd', '3rd'][Math.floor((+at[1] - 1) / 10)]} bar, ${+at[1] % 10}`;
  return a.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
}

/** The actions a key or button triggers under `bindings`. */
export function actionsFor(
  bindings: Readonly<Record<Action, readonly Binding[]>>,
  input: Binding,
): Action[] {
  const out: Action[] = [];
  for (const [action, list] of Object.entries(bindings) as [Action, readonly Binding[]][]) {
    for (const b of list) {
      if ('key' in b && 'key' in input && b.key === input.key && b.with === input.with)
        out.push(action);
      if ('button' in b && 'button' in input && b.button === input.button) out.push(action);
    }
  }
  return out;
}
