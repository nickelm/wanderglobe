/**
 * What the panel's rows are made of: the buttons, and the labels under which a phone folds the rows
 * that are seldom wanted, or the panel would cover the figure.
 */

/**
 * A button of a row. It acts on the click, which a browser leaves out where the touch became a
 * scroll of the panel; the fight's own buttons act as they are touched. It never takes the focus:
 * a Space pressed after it is a jump and not the button again.
 */
export function panelButton(
  text: string,
  title: string,
  act: (b: HTMLButtonElement) => void,
): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.title = title;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', () => act(b));
  return b;
}

/** A row's label: the plain word, or on a phone the button that shows and hides the rest. */
export function rowLabel(row: HTMLElement, text: string, what: string): HTMLElement {
  if (!matchMedia('(max-width: 480px), (max-height: 480px)').matches) {
    const label = document.createElement('span');
    label.textContent = text;
    return label;
  }
  row.classList.add('pg-folded');
  return panelButton(text, `Shows or hides ${what}`, () => row.classList.toggle('pg-folded'));
}
