/**
 * What each tab of the messages shows (P-084, WP-2.291b): the tabs with their names and windows, and for
 * each kind of message its color and the tabs that show it. Every press counts at once and is kept with
 * the layout.
 */
import { button, el } from './dom';
import { iconPicture } from './icons';
import {
  DEFAULT_TALK,
  KIND_NAMES,
  KINDS,
  moved,
  nextDye,
  TALK_LIMITS,
  withKind,
  withName,
  withoutTab,
  withTab,
} from './talk';
import type { Talk } from './talk';

export interface TalkHost {
  talk: Talk;
}

export class TalkPanel {
  readonly el = el('ni-panel ni-talk');
  private readonly tabs = el('ni-talk-list');
  private readonly kinds = el('ni-talk-kinds');

  constructor(private readonly host: TalkHost) {
    this.el.append(
      el(
        'ni-quick-head',
        'div',
        el('ni-quick-title', 'div', 'Messages'),
        button(
          'ni-button ni-drop',
          'Close',
          () => (this.open = false),
          iconPicture('close', { size: 12 }),
        ),
      ),
      this.tabs,
      this.kinds,
      el(
        'ni-quick-choice',
        'div',
        button('ni-button', 'One more tab', () => this.set(withTab), 'Add a tab'),
        button(
          'ni-button',
          'Tabs and colors as at first',
          () => this.set(() => DEFAULT_TALK),
          'Reset',
        ),
      ),
    );
    this.el.hidden = true;
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  set open(on: boolean) {
    this.el.hidden = !on;
    this.show();
  }

  private set(change: (t: Talk) => Talk): void {
    this.host.talk = change(this.host.talk);
    this.show();
  }

  /** Draws it as it is now. */
  show(): void {
    if (!this.open) return;
    const { talk } = this.host;
    this.el.style.setProperty('--tabs', String(talk.tabs.length));
    this.tabs.replaceChildren(
      ...talk.tabs.map((tab, i) => {
        const name = el('ni-field', 'input');
        name.type = 'text';
        name.maxLength = TALK_LIMITS.name;
        name.value = tab.name;
        name.setAttribute('aria-label', `The name of tab ${i + 1}`);
        name.addEventListener('change', () => this.set((t) => withName(t, i, name.value)));
        name.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === 'Escape') name.blur();
        });
        const second = tab.window === 'messages2';
        const drop = button(
          'ni-button ni-drop',
          `Forget the tab ${tab.name}`,
          () => this.set((t) => withoutTab(t, i)),
          iconPicture('close', { size: 12 }),
        );
        drop.hidden = talk.tabs.length < 2;
        return el(
          'ni-talk-row',
          'div',
          el('ni-talk-number', 'span', String(i + 1)),
          name,
          button(
            'ni-button',
            `Move it to the ${second ? 'first' : 'second'} window`,
            () => this.set((t) => moved(t, i)),
            second ? 'Second window' : 'First window',
          ),
          drop,
        );
      }),
    );
    this.kinds.replaceChildren(
      el('ni-talk-head', 'span', 'Shown in tab'),
      ...talk.tabs.map((_, i) => el('ni-talk-number', 'span', String(i + 1))),
      ...KINDS.flatMap((kind) => {
        const dye = talk.colors[kind];
        const color = button(
          'ni-talk-dye',
          `${KIND_NAMES[kind]}: ${dye}. Press for another color`,
          () => this.set((t) => nextDye(t, kind)),
          KIND_NAMES[kind],
        );
        color.dataset.dye = dye;
        return [
          color,
          ...talk.tabs.map((tab, i) => {
            const on = tab.kinds.includes(kind);
            const b = button(
              'ni-talk-check',
              `${KIND_NAMES[kind]} in ${tab.name}`,
              () => this.set((t) => withKind(t, i, kind, !on)),
              ...(on ? [iconPicture('check', { size: 16 })] : []),
            );
            b.setAttribute('aria-pressed', String(on));
            return b;
          }),
        ];
      }),
    );
  }
}
