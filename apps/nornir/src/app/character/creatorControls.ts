/**
 * The character creator's controls (P-051): sliders, swatches, choices and checks from the
 * browser's own inputs, so that keys, touch and screen readers work as everywhere. Each one
 * reads its value again in `sync`, after an undo or a random draw.
 */

export interface Control {
  readonly el: HTMLElement;
  sync(): void;
}

let ids = 0;

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

export function button(
  text: string,
  act: () => void,
  label = '',
  className = '',
): HTMLButtonElement {
  const b = element('button', className, text);
  b.type = 'button';
  if (label) b.title = label;
  // A sign is read out by its label, a word as it stands.
  if (label && text && !/[a-z]/i.test(text)) b.setAttribute('aria-label', label);
  b.addEventListener('click', act);
  return b;
}

export interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  get(): number;
  /** While it is dragged. */
  set(value: number): void;
  /** It is let go. */
  done(): void;
  say(value: number): string;
}

export function slider(o: SliderOptions): Control {
  const el = element('div', 'nc-slider');
  const id = `nc-${++ids}`;
  const label = element('label', '', o.label);
  label.htmlFor = id;
  const input = element('input');
  Object.assign(input, { type: 'range', id, min: o.min, max: o.max, step: o.step });
  const said = element('output');
  said.htmlFor.add(id);
  const say = () => {
    const words = o.say(Number(input.value));
    said.textContent = words;
    input.setAttribute('aria-valuetext', words);
  };
  input.addEventListener('input', () => {
    o.set(Number(input.value));
    say();
  });
  input.addEventListener('change', () => o.done());
  el.append(label, said, input);
  return {
    el,
    sync() {
      input.value = String(o.get());
      say();
    },
  };
}

export interface Option {
  value: string;
  label: string;
  /** A swatch shows this color in place of the label. */
  color?: string;
  /** At the right of the label, and under it. */
  aside?: string;
  note?: string;
  /** It is shown but cannot be chosen. */
  off?: boolean;
}

/** One of several: a row of swatches or of words, or a list with a note under each. */
export function choice(o: {
  label: string;
  kind: 'swatches' | 'words' | 'list';
  options: readonly Option[];
  get(): string;
  set(value: string): void;
  /** The pointer or the keyboard is on an option that is not chosen: it may be soon. */
  near?(value: string): void;
}): Control {
  const el = element('fieldset', `nc-choice nc-${o.kind}`);
  const name = `nc-${++ids}`;
  const legend = element('legend', '', o.label);
  const said = element('span', 'nc-said');
  if (o.kind === 'swatches') legend.append(said);
  const row = element('div', 'nc-options');
  const inputs = o.options.map((x) => {
    const label = element('label', 'nc-option');
    const input = element('input');
    Object.assign(input, { type: 'radio', name, value: x.value, disabled: x.off ?? false });
    label.classList.toggle('nc-off', x.off ?? false);
    input.addEventListener('change', () => {
      if (!input.checked) return;
      o.set(x.value);
      say();
    });
    if (o.near && !x.off) {
      const near = () => {
        if (!input.checked) o.near!(x.value);
      };
      label.addEventListener('pointerenter', near);
      input.addEventListener('focus', near);
    }
    label.append(input);
    if (x.color) {
      const patch = element('span', 'nc-swatch');
      patch.style.background = x.color;
      input.setAttribute('aria-label', x.label);
      label.title = x.label;
      label.append(patch);
    } else {
      const text = element('span', 'nc-word', x.label);
      if (x.aside) text.append(element('span', 'nc-aside', x.aside));
      if (x.note) text.append(element('span', 'nc-note', x.note));
      label.append(text);
    }
    row.append(label);
    return input;
  });
  const say = () => {
    const at = inputs.findIndex((i) => i.checked);
    said.textContent = at < 0 ? '' : o.options[at].label;
  };
  el.append(legend, row);
  return {
    el,
    sync() {
      const v = o.get();
      for (const i of inputs) i.checked = i.value === v;
      say();
    },
  };
}

export function check(label: string, get: () => boolean, set: (on: boolean) => void): Control {
  const el = element('label', 'nc-check');
  const input = element('input');
  input.type = 'checkbox';
  input.addEventListener('change', () => set(input.checked));
  el.append(input, element('span', '', label));
  return { el, sync: () => void (input.checked = get()) };
}

/** Tabs over their pages, by the keys of the ARIA pattern: arrows, Home and End. */
export function tabs(
  label: string,
  pages: readonly { id: string; name: string; page: HTMLElement }[],
  changed: (id: string) => void,
): { bar: HTMLElement; select(id: string): void; offer(id: string, on: boolean): void } {
  const bar = element('div', 'nc-tabs');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', label);
  const heads = pages.map(({ id, name, page }) => {
    const b = button(name, () => select(id));
    b.setAttribute('role', 'tab');
    b.id = `nc-tab-${id}`;
    b.setAttribute('aria-controls', `nc-page-${id}`);
    page.id = `nc-page-${id}`;
    page.setAttribute('role', 'tabpanel');
    page.setAttribute('aria-labelledby', b.id);
    return b;
  });
  const select = (id: string) => {
    pages.forEach((p, i) => {
      const on = p.id === id;
      p.page.hidden = !on;
      heads[i].setAttribute('aria-selected', String(on));
      heads[i].tabIndex = on ? 0 : -1;
    });
    changed(id);
  };
  bar.addEventListener('keydown', (e) => {
    const shown = heads.filter((b) => !b.hidden);
    const at = shown.indexOf(document.activeElement as HTMLButtonElement);
    const n = shown.length;
    const to = { ArrowRight: at + 1, ArrowLeft: at + n - 1, Home: 0, End: n - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    const head = shown[to % n];
    head.focus();
    select(pages[heads.indexOf(head)].id);
  });
  bar.append(...heads);
  const offer = (id: string, on: boolean) => {
    heads[pages.findIndex((p) => p.id === id)].hidden = !on;
  };
  return { bar, select, offer };
}
