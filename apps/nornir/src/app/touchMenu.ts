/**
 * The touch screen's menu (WP-2.162's review on a phone): what L, F9, T, M and [ ] do on a
 * keyboard, as a row of buttons at the top left of the world view.
 *
 * - **Walking**: Places opens and closes the places list (`placesPanel.ts`), and −1 h and +1 h
 *   move the clock. The map has its own button beside Jump (`proving/touch.ts`).
 * - **In the free camera**, where a place's view is seen from: Next jumps to the list's next
 *   place, Stand here brings the character under the camera and walks on from there, Back
 *   returns to the character where it was left, and Map opens the map.
 *
 * On the map the start screen has the places in its own list. The bar hides under a
 * challenge's card. Panels follow the visual style's _User Interface_.
 */
import './touchMenu.css';

export type TouchMenuAct = 'places' | 'next' | 'stand' | 'back' | 'map' | 'earlier' | 'later';
export type TouchMenuMode = 'walk' | 'fly' | 'map';

const BUTTONS: readonly { act: TouchMenuAct; text: string; title: string; flyOnly?: true }[] = [
  { act: 'places', text: 'Places', title: 'Show or hide the list of places' },
  { act: 'next', text: 'Next', title: 'Fly to the next place of the list', flyOnly: true },
  { act: 'stand', text: 'Stand here', title: 'Walk on from under the camera', flyOnly: true },
  { act: 'back', text: 'Back', title: 'Back to the character', flyOnly: true },
  { act: 'map', text: 'Map', title: 'Open the map', flyOnly: true },
  { act: 'earlier', text: '−1 h', title: 'An hour back' },
  { act: 'later', text: '+1 h', title: 'An hour on' },
];

/** The buttons a view shows, in their order. */
export function touchMenuActs(mode: TouchMenuMode): TouchMenuAct[] {
  if (mode === 'map') return [];
  return BUTTONS.filter((b) => mode === 'fly' || !b.flyOnly).map((b) => b.act);
}

export class TouchMenu {
  private readonly el: HTMLDivElement;
  private readonly buttons = new Map<TouchMenuAct, HTMLButtonElement>();
  private mode: TouchMenuMode | null = null;

  constructor(act: (a: TouchMenuAct) => void, parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'wg-touch-menu';
    this.el.hidden = true;
    for (const b of BUTTONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = b.text;
      button.title = b.title;
      button.addEventListener('click', () => act(b.act));
      this.buttons.set(b.act, button);
      this.el.appendChild(button);
    }
    parent.appendChild(this.el);
  }

  /** Shows a view's buttons; on the map, none. Cheap when nothing changed. */
  show(mode: TouchMenuMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const acts = touchMenuActs(mode);
    this.el.hidden = acts.length === 0;
    for (const [a, b] of this.buttons) b.hidden = !acts.includes(a);
  }
}
