/** Small helpers of the interface's DOM: elements, and writers that touch the page only on a change. */

export function el<K extends keyof HTMLElementTagNameMap = 'div'>(
  cls: string,
  tag: K = 'div' as K,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...children);
  return e;
}

/** A button that acts as it is pressed, and leaves the keys with the game. */
export function button(
  cls: string,
  title: string,
  act: (e: PointerEvent) => void,
  ...children: (Node | string)[]
): HTMLButtonElement {
  const b = el(cls, 'button', ...children);
  b.type = 'button';
  b.title = title;
  b.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    act(e);
  });
  return b;
}

/** Remembers what it wrote last, and writes only something else. */
export class Slot<T> {
  private last: T | undefined;
  constructor(private readonly write: (value: T) => void) {}
  set(value: T): boolean {
    if (value === this.last) return false;
    this.last = value;
    this.write(value);
    return true;
  }
}

export const textOf = (e: HTMLElement): Slot<string> => new Slot((t) => (e.textContent = t));
export const flagOf = (e: Element, cls: string): Slot<boolean> =>
  new Slot((on) => e.classList.toggle(cls, on));
export const shownOf = (e: HTMLElement): Slot<boolean> => new Slot((on) => (e.hidden = !on));
export const titleOf = (e: HTMLElement): Slot<string> => new Slot((t) => (e.title = t));

/** A bar's fill, moved by a transform so that nothing is laid out anew; `share` in steps of 1/500. */
export function fillOf(e: HTMLElement): (share: number) => void {
  const slot = new Slot<number>((k) => (e.style.transform = `scaleX(${k / 500})`));
  return (share) => slot.set(Math.round(500 * Math.max(0, Math.min(1, share))));
}
