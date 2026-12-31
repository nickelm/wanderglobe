/**
 * A slot of the quickbars (P-084): a tile in the color of its kind with an icon, its key, and whom it is
 * for, by shape and color alike: a red diamond for an enemy, a green dot for a friend. What waits is
 * covered from its foot up with the seconds on it.
 */
import { button, el, flagOf, Slot, textOf, titleOf } from './dom';
import { iconPicture } from './icons';
import type { IconId } from './icons';
import type { Tile } from './skin';

/** Whom something is for: the enemy target, the friendly one, oneself, or nobody. */
export type Aim = 'enemy' | 'friend' | 'self' | 'none';

export interface SlotLook {
  readonly icon: IconId;
  readonly tile: Tile;
  readonly aim: Aim;
}

/** How what stands in a slot is just now. */
export interface SlotState {
  /** Held for the next blow, or on. */
  readonly held: boolean;
  /** A word on it: `next`, `waits`. */
  readonly badge: string;
  /** It cannot be done: too little of something, or no opening. */
  readonly short: boolean;
  /** The target is out of reach, behind, or not there. */
  readonly out: boolean;
  readonly title: string;
}

export class SlotButton {
  readonly el: HTMLButtonElement;
  private readonly icon = el('ni-slot-icon');
  private readonly sweep = el('ni-slot-sweep');
  private readonly look = new Slot<SlotLook | null>((l) => {
    const { dataset } = this.el;
    this.icon.replaceChildren(...(l ? [iconPicture(l.icon)] : []));
    dataset.tile = l?.tile ?? 'none';
    dataset.aim = l?.aim ?? 'none';
  });
  private readonly secs: Slot<string>;
  private readonly badge: Slot<string>;
  private readonly title: Slot<string>;
  private readonly held: Slot<boolean>;
  private readonly short: Slot<boolean>;
  private readonly out: Slot<boolean>;
  private readonly wait = new Slot<number>(
    (k) => (this.sweep.style.transform = `scaleY(${k / 100})`),
  );

  private readonly waits: Slot<boolean>;

  constructor(
    /** The key's whole name, for the title. */
    readonly key: string,
    cap: string,
    act: (e: PointerEvent) => void,
  ) {
    const secs = el('ni-slot-secs');
    const badge = el('ni-slot-badge');
    this.el = button(
      'ni-slot',
      '',
      act,
      this.sweep,
      this.icon,
      el('ni-slot-key', 'span', cap),
      el('ni-slot-aim', 'span'),
      secs,
      badge,
    );
    this.secs = textOf(secs);
    this.badge = textOf(badge);
    this.title = titleOf(this.el);
    this.held = flagOf(this.el, 'ni-held');
    this.short = flagOf(this.el, 'ni-short');
    this.out = flagOf(this.el, 'ni-out');
    this.waits = flagOf(this.el, 'ni-waits');
    this.look.set(null);
  }

  dress(look: SlotLook | null): void {
    this.look.set(look);
  }

  show(s: SlotState): void {
    this.held.set(s.held);
    this.badge.set(s.badge);
    this.short.set(s.short);
    this.out.set(s.out);
    this.title.set(s.title);
  }

  /** `left` seconds of a wait of `of`. */
  cooldown(left: number, of: number): void {
    const wait = of > 0 ? Math.round(100 * Math.max(0, Math.min(1, left / of))) : 0;
    this.waits.set(wait > 0);
    this.wait.set(wait);
    this.secs.set(left > 0.05 ? (left >= 10 ? `${Math.ceil(left)}` : left.toFixed(1)) : '');
  }
}
