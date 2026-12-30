/** The two things every part of the fight's interface does with the page. */
export function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  if (cls) d.className = cls;
  return d;
}

/** Writes a text where it is another than the last: a write the same as before still costs a layout. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
