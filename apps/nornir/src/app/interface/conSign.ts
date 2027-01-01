/**
 * How an enemy compares with the player (D-1581): a color, and a sign with it, so that nothing is told by
 * the color alone. Chevrons point up for the stronger and down for the weaker, more of them for more; two
 * lines are an equal, one is no match. Signs, words and colors are the icon registry's (`con.*`).
 */
import { el, Slot } from './dom';
import { iconOf, iconPicture } from './icons';
import type { IconId } from './icons';

type OfCon<T> = T extends `con.${infer C}` ? C : never;
export type ConId = OfCon<IconId>;

/** The sign of a con; nothing for who has none. */
export class ConSign {
  readonly el = el('ni-con', 'span');
  private readonly id = new Slot<ConId | null>((con) => {
    this.el.hidden = con === null;
    this.el.replaceChildren();
    if (con === null) return;
    const { name = '', color = '' } = iconOf(`con.${con}`);
    this.el.title = name;
    this.el.style.color = color;
    this.el.append(iconPicture(`con.${con}`, { size: this.size, weight: 3.2 }));
  });

  constructor(private readonly size: number) {
    this.set(null);
  }

  set(con: ConId | null): void {
    this.id.set(con);
  }
}
