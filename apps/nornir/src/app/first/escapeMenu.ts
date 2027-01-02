/** The small menu that Escape opens in the walk when nothing is chosen (P-094): on, the settings, the heroes. */
import './first.css';
import { el } from '../interface/dom';

export interface EscapeHost {
  settings(): void;
  leave(): void;
  /** Why one may not leave now; null where one may. */
  held(): string | null;
}

export class EscapeMenu {
  readonly el = el('ni first-escape');
  private readonly leaves: HTMLButtonElement;
  private readonly why = el('first-note', 'p');

  constructor(private readonly host: EscapeHost) {
    const b = (text: string, act: () => void) => {
      const e = el('ni-button', 'button', text);
      e.type = 'button';
      e.addEventListener('click', () => {
        this.open = false;
        act();
      });
      return e;
    };
    this.leaves = b('Leave to the heroes', () => host.leave());
    const box = el(
      'first-escape-box',
      'div',
      b('Go on', () => undefined),
      b('Settings', () => host.settings()),
      this.leaves,
      this.why,
    );
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Menu');
    this.el.append(box);
    this.el.hidden = true;
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  set open(on: boolean) {
    this.el.hidden = !on;
    if (!on) return;
    const held = this.host.held();
    this.leaves.disabled = held !== null;
    this.why.textContent = held ?? '';
    this.el.querySelector('button')!.focus();
  }
}
