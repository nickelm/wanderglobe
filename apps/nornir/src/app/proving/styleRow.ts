/**
 * The panel's row _Styles_ (WP-2.173): the switch between the two rules of the styles, for a phone
 * without an address to type. It may be pressed in the middle of a fight: what is held is let go,
 * and a blow under way lands by the rule it was begun by (`Combat.setStyles`).
 */
import type { Combat } from '../../game/combat';
import { panelButton } from './rows';
import { STYLE_RULES } from './styleText';

export function styleRow(combat: Combat): HTMLElement {
  const row = document.createElement('div');
  row.className = 'pg-wolves pg-styles';
  const label = document.createElement('span');
  label.textContent = 'Styles';
  row.append(label);
  const buttons = STYLE_RULES.map(({ mode, name, title }) => {
    const b = panelButton(name, title, () => {
      if (combat.styles !== mode) combat.setStyles(mode);
      show();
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
