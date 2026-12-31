/** The window of the quickbars (P-084): the first bar large in the middle, the other two small beside it. */
import { el, textOf } from './dom';

export function slotsWindow(rows: readonly HTMLElement[]): {
  el: HTMLElement;
  /** Says what goes with the numbers of the second bar and the third. */
  name(names: readonly string[]): void;
  /** Takes the rows back that the main window had. */
  back(): void;
} {
  const names = rows.map(() => el('ni-bar-name'));
  const groups = rows.map((row, i) => {
    row.classList.add('ni-row');
    return el(`ni-bar-group ni-bar-group-${i}`, 'div', ...(i === 0 ? [] : [names[i]]), row);
  });
  const [first, second, third] = groups;
  const texts = names.map(textOf);
  return {
    el: el('ni-bars', 'div', second, first, third),
    name: (all) => texts.forEach((t, i) => t.set(all[i])),
    back: () => groups.forEach((g, i) => g.append(rows[i])),
  };
}
