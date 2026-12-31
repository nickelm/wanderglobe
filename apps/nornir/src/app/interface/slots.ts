/** The window of the quickbars (P-084): the first bar large in the middle, the other two small beside it. */
import { el } from './dom';

export function slotsWindow(rows: readonly HTMLElement[]): HTMLElement {
  const [first, ctrl, alt] = rows.map((row, i) => {
    row.classList.add('ni-row');
    return el(
      `ni-bar-group ni-bar-group-${i}`,
      'div',
      ...(i === 0 ? [] : [el('ni-bar-name', 'div', ['', 'Ctrl', 'Alt'][i])]),
      row,
    );
  });
  return el('ni-bars', 'div', ctrl, first, alt);
}
