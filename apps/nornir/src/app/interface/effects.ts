/**
 * What lies on a fighter as a row of small tiles: a sign and its few words. What harms comes first and
 * has a notched corner besides its color. Beyond `most` a number says how many more there are.
 */
import { el, Slot } from './dom';
import { iconOf, iconPicture } from './icons';
import type { EffectView } from './view';

export class Effects {
  readonly el = el('ni-effects');
  private readonly now: Slot<string>;
  private all: readonly EffectView[] = [];

  constructor(
    private readonly most: number,
    private readonly size = 15,
  ) {
    this.now = new Slot(() => this.draw());
    this.now.set('');
  }

  show(all: readonly EffectView[]): void {
    this.all = all;
    let key = '';
    for (const e of all) key += `${e.id} ${e.text},`;
    this.now.set(key);
  }

  private draw(): void {
    const { all, most, size } = this;
    this.el.hidden = all.length === 0;
    const shown = all.length > most ? all.slice(0, most - 1) : all;
    this.el.replaceChildren(
      ...shown.map(({ id, text, harms }) => {
        const { color, name } = iconOf(id);
        const one = el(
          `ni-effect${harms ? ' ni-harm' : ''}`,
          'span',
          iconPicture(id, { size }),
          text,
        );
        if (color) one.style.setProperty('--dye', color);
        one.title = name ?? '';
        return one;
      }),
      ...(shown.length < all.length
        ? [el('ni-effect', 'span', `+${all.length - shown.length}`)]
        : []),
    );
  }
}
