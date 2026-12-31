/**
 * The group (P-084): four rows of two. A cell is a health bar with the name and the share in it, the
 * mana as a thin line at its foot, and what harms its owner. It is amber below three quarters and red
 * below two fifths, with a mark for the latter. A click makes its owner the friendly target.
 */
import { FRIEND_ACTIONS } from '../input/actions';
import type { Action } from '../input/actions';
import { el, fillOf, flagOf, shownOf, Slot, textOf } from './dom';
import { Effects } from './effects';
import { iconPicture } from './icons';
import type { MemberView } from './view';

/** Below these shares a cell is amber, and red. */
export const HURT = 0.75;
export const LOW = 0.4;
export const stateOf = (health: number, fallen: boolean): 'well' | 'hurt' | 'low' | 'fallen' =>
  fallen ? 'fallen' : health < LOW ? 'low' : health < HURT ? 'hurt' : 'well';

/** A share in whole percent, rounded up: 0 is for the fallen alone. */
export const shareOf = (health: number): number => Math.ceil(100 * health - 1e-6);

class Cell {
  readonly el = el('ni-cell');
  id: string | null = null;
  private readonly name: Slot<string>;
  private readonly share: Slot<string>;
  private readonly cares: Slot<string>;
  private readonly health: (share: number) => void;
  private readonly mana: (share: number) => void;
  private readonly hasMana: Slot<boolean>;
  private readonly there = shownOf(this.el);
  private readonly chosen = flagOf(this.el, 'ni-picked');
  private readonly leads = flagOf(this.el, 'ni-leads');
  private readonly state = new Slot<string>((s) => (this.el.dataset.state = s));
  private readonly effects = new Effects(3, 13);

  constructor(pick: () => void) {
    const health = el('ni-fill ni-cell-health');
    const mana = el('ni-fill');
    const line = el('ni-cell-mana', 'div', mana);
    const name = el('ni-name');
    const share = el('ni-number');
    const cares = el('ni-cares', 'span');
    const star = el('ni-star', 'span', iconPicture('star', { size: 11 }));
    star.title = 'Main assist';
    this.name = textOf(name);
    this.share = textOf(share);
    this.cares = textOf(cares);
    this.health = fillOf(health);
    this.mana = fillOf(mana);
    this.hasMana = shownOf(line);
    this.el.append(
      health,
      el('ni-cell-row', 'div', star, name, cares, this.effects.el, share),
      line,
    );
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      pick();
    });
  }

  show(m: MemberView | null, chosen: boolean): void {
    this.id = m?.id ?? null;
    this.there.set(m !== null);
    if (!m) return;
    this.name.set(m.name);
    this.share.set(m.fallen ? '✕' : String(shareOf(m.health)));
    this.cares.set(m.cares);
    this.health(m.health);
    this.hasMana.set(m.mana !== null);
    if (m.mana !== null) this.mana(m.mana);
    this.state.set(stateOf(m.health, m.fallen));
    this.chosen.set(chosen);
    this.leads.set(m.leads);
    this.effects.show(m.effects.filter((e) => e.harms));
  }
}

export class GroupWindow {
  readonly el = el('ni-group');
  private readonly cells: Cell[];
  /** The cell the mouse is over. */
  private over: Cell | null = null;

  constructor(ask: (a: Action) => void) {
    this.cells = FRIEND_ACTIONS.map((a) => {
      const cell = new Cell(() => ask(a));
      cell.el.addEventListener('pointerenter', () => (this.over = cell));
      cell.el.addEventListener('pointerleave', () => {
        if (this.over === cell) this.over = null;
      });
      return cell;
    });
    this.el.append(...this.cells.map((c) => c.el));
  }

  /** Whose cell the mouse is over, null for none. */
  get under(): string | null {
    return this.over?.id ?? null;
  }

  show(members: readonly MemberView[], chosen: string | null): void {
    this.cells.forEach((cell, i) => {
      const m = members[i] ?? null;
      cell.show(m, m !== null && m.id === chosen);
    });
  }
}
