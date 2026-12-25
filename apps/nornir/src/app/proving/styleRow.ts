/**
 * The panel's row _Styles_ (WP-2.173): the switch between the two rules of the styles, for a phone
 * without an address to type. It may be pressed in the middle of a fight: what is held is let go,
 * and a blow under way lands by the rule it was begun by (`Combat.setStyles`).
 */
import type { Combat, StyleMode } from '../../game/combat';
import { STYLE_RULES } from './styleText';

/** `changed` is told of the rule that is on from now. */
export function styleRow(combat: Combat, changed: (mode: StyleMode) => void): HTMLElement {
  const row = document.createElement('div');
  row.className = 'pg-wolves pg-styles';
  const label = document.createElement('span');
  label.textContent = 'Styles';
  row.append(label);
  const buttons = STYLE_RULES.map(({ mode, name, title }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.title = title;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (combat.styles === mode) return;
      combat.setStyles(mode);
      show();
      changed(mode);
    });
    row.append(b);
    return { b, mode };
  });
  const show = () => {
    for (const { b, mode } of buttons) {
      const on = combat.styles === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  show();
  return row;
}
