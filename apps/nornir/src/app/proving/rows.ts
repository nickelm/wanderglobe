/**
 * The panel's rows on a phone: one that is seldom wanted begins folded under its label, or the panel
 * would cover the figure, and a tap unfolds it.
 */

/** A row's label: the plain word, or on a phone the button that shows and hides the rest. */
export function rowLabel(row: HTMLElement, text: string, what: string): HTMLElement {
  if (!matchMedia('(max-width: 480px), (max-height: 480px)').matches) {
    const label = document.createElement('span');
    label.textContent = text;
    return label;
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.title = `Shows or hides ${what}`;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    row.classList.toggle('pg-folded');
  });
  row.classList.add('pg-folded');
  return b;
}
