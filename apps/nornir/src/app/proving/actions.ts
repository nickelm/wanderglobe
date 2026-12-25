/**
 * The proving ground's buttons for what its fight has no rule for yet (P-051): a guard held up, a
 * spell, a stun, the weapon drawn, and the things done in the world, at a spot before the
 * character. They tell the figure alone; no rule hears of them.
 */
import type { Act, DriveEvent } from '../../game/animation';
import type { PlayerFigure } from '../character/player';
import { rowLabel } from './rows';

const WORLD: readonly (readonly [Act, string])[] = [
  ['gather', 'Gather'],
  ['loot', 'Loot'],
  ['open', 'Open'],
  ['door', 'Door'],
  ['talk', 'Talk'],
];

/** `refused` is told when the character cannot do it now. */
export function actionRows(player: PlayerFigure, refused: (text: string) => void): HTMLElement[] {
  const tell = (e: DriveEvent) => {
    const f = player.figure;
    if (f && !(f.animator.state.base === 'dead')) f.drive.events.push(e);
  };
  const row = (label: string, what: string) => {
    const el = document.createElement('div');
    el.className = 'pg-wolves';
    el.append(rowLabel(el, label, what));
    return el;
  };
  const button = (to: HTMLElement, text: string, title: string, act: (b: HTMLElement) => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = title;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      act(b);
    });
    to.append(b);
  };
  const fight = row('Fight', 'what the fight has no rule for yet');
  /** A state that goes on until the button is pressed again. */
  const hold = (text: string, title: string, on: () => void, off: () => void) => {
    let held = false;
    button(fight, text, title, (b) => {
      held = !held;
      b.classList.toggle('active', held);
      (held ? on : off)();
    });
  };
  hold(
    'Block',
    'Holds the guard up; no rule yet',
    () => tell({ type: 'block', on: true }),
    () => tell({ type: 'block', on: false }),
  );
  hold(
    'Cast',
    'Begins a spell, and lets it go; no rule yet',
    () => tell({ type: 'castStart' }),
    () => tell({ type: 'castRelease' }),
  );
  hold(
    'Stun',
    'Dazed until pressed again; no rule yet',
    () => tell({ type: 'stun', on: true }),
    () => tell({ type: 'stun', on: false }),
  );
  button(fight, 'Draw', 'Draws the weapon or puts it away (Z)', () => {
    if (!player.toggleWeapon()) refused('Not now');
  });
  const world = row('Do', 'the things done in the world');
  for (const [act, text] of WORLD)
    button(world, text, `${text}, then on until you move`, () => {
      if (player.acting === act) player.stopAct();
      else if (!player.act(act)) refused('Not now');
    });
  return [fight, world];
}
