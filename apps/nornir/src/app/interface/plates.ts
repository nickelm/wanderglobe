/**
 * Names and health bars above heads (P-084): apart for enemies and friends, for those near enough, and
 * for so many at the most; one's target is always among them. An enemy's bar is squared with a diamond
 * before the name and its con behind it, a hollow one where it lets one be, a friend's rounded with a dot; the player has a name alone. Whoever is held keeps the sign of it over its head with
 * the names off, so that nobody wakes a foe unawares (WP-2.222).
 */
import { ConSign } from './conSign';
import { el, fillOf, flagOf, Slot, textOf } from './dom';
import { Effects } from './effects';
import type { Motion, PlateView } from './view';

/** How many at the most, and how far away (m). */
export const PLATES = { most: 30, away: 60, far: 28 };

/** Whose names show. */
export interface Named {
  readonly enemies: boolean;
  readonly friends: boolean;
  readonly own: boolean;
}
const named = ({ side }: PlateView, { enemies, friends, own }: Named): boolean =>
  side === 'enemy' ? enemies : side === 'friend' ? friends : own;

/** Who has a plate: the target first, then the nearest. */
export function platesOf(all: readonly PlateView[], names: Named): PlateView[] {
  return all
    .filter(
      (p) =>
        p.at !== null &&
        (p.target || p.away <= PLATES.away) &&
        (named(p, names) || p.holds.length > 0),
    )
    .sort((a, b) => Number(b.target) - Number(a.target) || a.away - b.away)
    .slice(0, PLATES.most);
}

class Plate {
  readonly el = el('ni-plate');
  private readonly name: Slot<string>;
  private readonly under: Slot<string>;
  private readonly health: (share: number) => void;
  private readonly kind = new Slot<string>((k) => (this.el.dataset.kind = k));
  private readonly target = flagOf(this.el, 'ni-picked');
  private readonly far = flagOf(this.el, 'ni-far');
  private readonly bare = flagOf(this.el, 'ni-bare');
  private readonly gone = flagOf(this.el, 'ni-gone');
  private readonly at = new Slot<string>((t) => (this.el.style.transform = t));
  private readonly holds = new Effects(3, 18);
  private readonly con = new ConSign(12);
  private readonly calm = flagOf(this.el, 'ni-calm');

  constructor() {
    const name = el('ni-plate-name', 'span');
    this.name = textOf(name);
    const under = el('ni-plate-under');
    this.under = textOf(under);
    const fill = el('ni-fill');
    this.health = fillOf(fill);
    this.el.append(
      this.holds.el,
      el('ni-plate-head', 'div', el('ni-side', 'span'), name, this.con.el),
      under,
      el('ni-bar', 'div', fill),
    );
  }

  show(p: PlateView, bare: boolean, scale: number): void {
    this.bare.set(bare);
    this.name.set(p.name);
    this.under.set(p.under?.join('\n') ?? '');
    this.health(p.health);
    this.kind.set(p.side === 'enemy' && p.chief ? 'chief' : p.side);
    this.con.set(p.con);
    this.calm.set(p.calm === true);
    this.target.set(p.target);
    this.far.set(p.away > PLATES.far && !p.target);
    this.holds.show(p.holds);
    this.move(p.at, scale);
  }

  move(at: PlateView['at'], scale: number): void {
    this.gone.set(at === null);
    if (!at) return;
    // Half a pixel is as fine as the eye sees it move.
    const x = Math.round((2 * at.x) / scale) / 2;
    const y = Math.round((2 * at.y) / scale) / 2;
    this.at.set(`translate(${x}px, ${y}px) translate(-50%, -100%)`);
  }
}

export class Plates {
  readonly el = el('ni-plates');
  /** How much larger than designed they are drawn: the style sheet zooms their layer. */
  scale = 1;
  private readonly shown = new Map<string, Plate>();
  /** Plates that nobody has now, kept for the next. */
  private readonly spare: Plate[] = [];

  /** Moves those that are shown to where their heads are now. */
  move(head: Motion['head']): void {
    for (const [id, plate] of this.shown) plate.move(head(id), this.scale);
  }

  show(all: readonly PlateView[], names: Named): void {
    const now = platesOf(all, names);
    for (const [id, plate] of this.shown)
      if (!now.some((p) => p.id === id)) {
        plate.el.hidden = true;
        this.shown.delete(id);
        this.spare.push(plate);
      }
    for (const p of now) {
      let plate = this.shown.get(p.id);
      if (!plate) {
        plate = this.spare.pop() ?? new Plate();
        if (plate.el.parentNode) plate.el.hidden = false;
        else this.el.append(plate.el);
        this.shown.set(p.id, plate);
      }
      plate.show(p, !named(p, names), this.scale);
    }
  }
}
