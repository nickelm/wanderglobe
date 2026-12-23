/**
 * The small menu of what the player's character does beside fighting (P-051): sitting, lying
 * down and the emotes. Y opens and closes it, a digit or a click chooses, Escape closes it.
 * While it is open it keeps those keys from the abilities. The game's own actions (gather, open,
 * talk) are not here: a thing in the world asks for them through `PlayerFigure.act`.
 */
import type { Act } from '../../game/animation';
import './actionMenu.css';

const ITEMS: readonly (readonly [Act, string])[] = [
  ['sit', 'Sit'],
  ['lie', 'Lie down'],
  ['wave', 'Wave'],
  ['bow', 'Bow'],
  ['point', 'Point'],
  ['cheer', 'Cheer'],
  ['laugh', 'Laugh'],
  ['shrug', 'Shrug'],
  ['no', 'No'],
  ['dance', 'Dance'],
];

/** The part of `PlayerFigure` it needs. */
export interface Actor {
  readonly acting: Act | null;
  act(what: Act): boolean;
  stopAct(): void;
  /** Fetches the clips of what may be chosen. */
  prepare(acts: readonly Act[]): void;
}

export class ActionMenu {
  private readonly el = document.createElement('div');
  private readonly keys: (e: KeyboardEvent) => void;

  /** `refused` is told when the character has no hands for it, in a fight or in the water. */
  constructor(
    private readonly actor: Actor,
    private readonly refused: (text: string) => void,
    parent: HTMLElement = document.body,
  ) {
    this.el.className = 'nornir-actions';
    this.el.hidden = true;
    this.el.setAttribute('role', 'menu');
    this.el.setAttribute('aria-label', 'Actions');
    ITEMS.forEach(([act, name], i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      const key = document.createElement('kbd');
      key.textContent = String((i + 1) % 10);
      b.append(key, name);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.choose(act);
      });
      // A click without a pointer is Enter or Space on the focused button.
      b.addEventListener('click', (e) => {
        if (e.detail === 0) this.choose(act);
      });
      this.el.append(b);
    });
    parent.append(this.el);
    this.keys = (e) => {
      if (!this.open || e.ctrlKey || e.metaKey || e.altKey) return;
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
      if (!digit && e.code !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (digit) this.choose(ITEMS[(Number(digit[1]) + 9) % 10][0]);
      else this.open = false;
    };
    // On its way down, so that the input layer does not see them.
    window.addEventListener('keydown', this.keys, { capture: true });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  set open(on: boolean) {
    if (on && this.el.hidden) this.actor.prepare(ITEMS.map(([act]) => act));
    this.el.hidden = !on;
  }

  /** Y: the menu, or up from the seat. */
  toggle(): void {
    const { acting } = this.actor;
    if (!this.open && (acting === 'sit' || acting === 'lie')) this.actor.stopAct();
    else this.open = !this.open;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.keys, { capture: true });
    this.el.remove();
  }

  private choose(act: Act): void {
    this.open = false;
    if (!this.actor.act(act)) this.refused('Not now');
  }
}
