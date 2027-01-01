/** The name of an area over the world for a moment, as a hero comes into it (P-089). */
import type { Area } from '../../game/director';
import { loadFonts } from '../interface/fonts';
import './levels.css';

/** How long a title stands (s), its coming and going included. */
export const TITLE_TIME = 5;

export const levelsText = ({ low, high }: Pick<Area, 'low' | 'high'>): string =>
  `Levels ${low}–${high}`;

export class AreaTitle {
  readonly el = document.createElement('div');
  private readonly name = document.createElement('div');
  private readonly line = document.createElement('div');
  private timer = 0;

  constructor(parent: HTMLElement = document.body) {
    this.el.className = 'wg-area';
    this.name.className = 'wg-area-name';
    this.el.setAttribute('role', 'status');
    this.el.append(this.name, this.line);
    parent.append(this.el);
    void loadFonts();
  }

  show(area: Pick<Area, 'name' | 'low' | 'high'>): void {
    this.name.textContent = area.name;
    this.line.textContent = levelsText(area);
    this.el.classList.add('wg-area-on');
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), TITLE_TIME * 1000);
  }

  hide(): void {
    window.clearTimeout(this.timer);
    this.el.classList.remove('wg-area-on');
  }
}
