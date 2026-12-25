/** The search box over everything that has a name. */
import type { EntityRef } from '../../history/record/types';
import { cap, h } from './dom';
import type { Entry, Model } from './model';

export class SearchBox {
  readonly element: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;
  private found: Entry[] = [];
  private at = -1;

  constructor(
    private readonly model: Model,
    private readonly pick: (ref: EntityRef) => void,
  ) {
    this.input = h('input', {
      type: 'search',
      placeholder: 'Search names',
      role: 'combobox',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Search names',
      'aria-expanded': 'false',
      'aria-controls': 'found',
      'aria-autocomplete': 'list',
      title: 'Search names ( / )',
      oninput: () => this.refresh(),
      onfocus: () => this.refresh(),
      onblur: () => window.setTimeout(() => this.close(), 150),
      onkeydown: (e: KeyboardEvent) => this.key(e),
    });
    this.list = h('ul', {
      id: 'found',
      role: 'listbox',
      'aria-label': 'Found names',
      hidden: true,
    });
    this.element = h('div', { class: 'search', role: 'search' }, this.input, this.list);
  }

  focus(): void {
    this.input.focus();
    this.input.select();
  }

  private refresh(): void {
    this.found = this.model.search(this.input.value);
    this.at = this.found.length > 0 ? 0 : -1;
    this.list.replaceChildren(
      ...this.found.map((e, i) =>
        h(
          'li',
          {
            role: 'option',
            id: `found-${i}`,
            // The box keeps its focus, so the list stands until the click; taken any earlier, a
            // tap would go on to what lies under the list.
            onpointerdown: (ev: Event) => ev.preventDefault(),
            onclick: () => this.take(e),
          },
          h('span', {}, cap(e.name)),
          h('span', { class: 'soft' }, e.note),
        ),
      ),
    );
    if (this.found.length === 0 && this.input.value.trim())
      this.list.append(h('li', { class: 'soft none' }, 'No one by that name'));
    const open = this.list.childElementCount > 0;
    this.list.hidden = !open;
    this.input.setAttribute('aria-expanded', String(open));
    this.mark();
  }
  private mark(): void {
    [...this.list.children].forEach((li, i) =>
      li.setAttribute('aria-selected', String(i === this.at)),
    );
    if (this.at >= 0) {
      this.input.setAttribute('aria-activedescendant', `found-${this.at}`);
      this.list.children[this.at].scrollIntoView({ block: 'nearest' });
    } else this.input.removeAttribute('aria-activedescendant');
  }
  private key(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = this.found.length;
      if (n > 0) this.at = (this.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      this.mark();
    } else if (e.key === 'Enter' && this.at >= 0) {
      e.preventDefault();
      this.take(this.found[this.at]);
    } else if (e.key === 'Escape') this.close();
  }
  private take(e: Entry): void {
    this.input.value = '';
    this.close();
    this.input.blur();
    this.pick(e.ref);
  }
  private close(): void {
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
  }
}
