/** A button of the fight (WP-2.126): what it does, its cost, its wait, and a word on it. */
import { div, setText } from './dom';
import type { AbilityLook } from './styleText';

export class AbilityButton {
  readonly el: HTMLButtonElement;
  private readonly sweep: HTMLDivElement;
  private readonly secs: HTMLDivElement;
  private readonly badge: HTMLDivElement;
  private readonly cost: HTMLDivElement;
  private lastSecs = '';
  private dye: string | null = null;

  private readonly keyEl = div('pg-key');
  private readonly nameEl = div('pg-name');

  constructor(
    readonly key: string,
    name: string,
    act: (e: PointerEvent) => void,
  ) {
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = 'pg-ability';
    this.keyEl.textContent = key;
    this.nameEl.textContent = name;
    this.cost = div('pg-cost');
    this.sweep = div('pg-sweep');
    this.secs = div('pg-secs');
    this.badge = div('pg-badge');
    this.el.append(this.sweep, this.keyEl, this.nameEl, this.cost, this.secs, this.badge);
    this.el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      act(e);
    });
  }

  set name(n: string) {
    if (this.nameEl.textContent === n) return;
    this.nameEl.textContent = n;
    this.nameEl.classList.toggle('pg-long', /[^ ]{9}/.test(n));
  }

  /** Its own color, null for none. */
  set color(c: string | null) {
    if (c === this.dye) return;
    this.dye = c;
    if (c) this.el.style.setProperty('--pg-style', c);
    else this.el.style.removeProperty('--pg-style');
  }

  show(look: Readonly<AbilityLook>): void {
    const { classList } = this.el;
    classList.toggle('pg-short', look.short);
    classList.toggle('pg-out', look.out);
    classList.toggle('pg-held', look.held);
    setText(this.badge, look.badge);
    setText(this.cost, look.cost);
    if (this.el.title !== look.title) this.el.title = look.title;
    const pressed = String(look.held);
    if (this.el.getAttribute('aria-pressed') !== pressed)
      this.el.setAttribute('aria-pressed', pressed);
  }

  /** `left` seconds of a cooldown of `total` seconds. */
  cooldown(left: number, total: number): void {
    const k = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    this.sweep.style.height = `${(100 * k).toFixed(1)}%`;
    const s = left > 0.05 ? (left >= 10 ? `${Math.ceil(left)}` : left.toFixed(1)) : '';
    if (s !== this.lastSecs) {
      this.lastSecs = s;
      this.secs.textContent = s;
    }
  }
}
