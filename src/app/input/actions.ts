/**
 * The input layer's actions (P-019, D-090): every key and button the world view reads goes
 * through a named action, bound to physical keys (`KeyboardEvent.code`, the same place on
 * every layout) and mouse buttons. Contexts say which actions are live: on the ground, in the
 * air, swimming, in the free camera, or over a panel. Two bindings per action; the keybinding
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
  | 'fast'
  | 'teleport'
  | 'copyView'
  | 'collision'
  | BookmarkAction;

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
  autorun: [{ key: 'NumLock' }, { button: 3 }],
  // F9 is P-019's; V is the shell's older key, kept until the keybinding dialog (WP-2.25).
  freeCamera: [{ key: 'F9' }, { key: 'KeyV' }],
  map: [{ key: 'KeyM' }],
  // The free camera (P-019): Shift held for ten times the speed, T brings the character to the
  // camera, P copies the view for a report, G toggles terrain collision.
  fast: [{ key: 'ShiftLeft' }, { key: 'ShiftRight' }],
  teleport: [{ key: 'KeyT' }],
  copyView: [{ key: 'KeyP' }],
  collision: [{ key: 'KeyG' }],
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
];

/** The actions live in each context; the rest read as released there. */
export const CONTEXT_ACTIONS: Readonly<Record<InputContext, readonly Action[]>> = {
  ground: [...MOVEMENT, 'jump', 'freeCamera', 'map'],
  air: [...MOVEMENT, 'jump', 'descend', 'freeCamera', 'map'],
  swim: [...MOVEMENT, 'jump', 'descend', 'freeCamera', 'map'],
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
    ...BOOKMARK_ACTIONS,
    'freeCamera',
    'map',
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
