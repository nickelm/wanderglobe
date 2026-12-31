/**
 * The panel beside the map: what is selected, told from the record, or the state of the world in
 * the year when nothing is. Every name in it is a link, and every event can be asked for its
 * causes and for what came of it.
 */
import type { Why } from '../../history/chronicle/chronicle';
import {
  causeText,
  nameIdOf,
  segments,
  settlementsByRegion,
  splitRef,
} from '../../history/chronicle/prose';
import {
  lastAt,
  rulerAt,
  settlementPeopleAt,
  settlementStateAt,
  sizeOf,
} from '../../history/record/timeline';
import { kindsOf, raceName } from '../../history/record/kinds';
import type {
  CaveUse,
  Cause,
  Deed,
  Effect,
  EntityRef,
  HallHistory,
  Heirloom,
  HistoryEvent,
  Settlement,
  SiegeEnd,
  Traits,
  WorkKind,
} from '../../history/record/types';
import { CAVE_KINDS } from '../../history/snapshot/format';
import type { PlaceKind } from '../../history/snapshot/format';
import { PROVINCES, ROCKS } from '../../history/snapshot/tables';
import { climateWords, groundWords, landscapesOf } from './climate';
import { about, cap, count, h, plural, svg } from './dom';
import type { Child } from './dom';
import {
  deedLevels,
  editWords,
  effectWords,
  eventWord,
  FALL_WORDS,
  FATE_WORDS,
  FLOOR_WORDS,
  ordinal,
  traceAge,
  WORK_WORDS,
} from './model';
import type { Model } from './model';
import { css, factionFill } from './palette';
import type { Rgb } from './palette';

export interface PanelHooks {
  select(ref: EntityRef | null): void;
  goTo(year: number): void;
  show(ref: EntityRef): void;
  hover(ref: EntityRef | null): void;
  back(): void;
  forward(): void;
  /** Fits the timeline to a span of years. */
  frame(from: number, to: number): void;
  realmColor(realm: number): Rgb;
  familyColor(layer: 'cultures' | 'faiths', id: number): Rgb;
  dark(): boolean;
  /** An address that opens the page at an entity. */
  href(ref: EntityRef): string;
}

const SIEGE_WORDS: Readonly<Record<SiegeEnd, string>> = {
  gate: 'the gate was broken',
  hunger: 'it was starved out',
  'second mouth': 'taken by a second way in',
  lifted: 'the army went home',
};

/** Events listed before the reader asks for more. */
const FIRST = 40;

type OnYear = (year: number) => void;

export class Panel {
  private readonly body: HTMLElement;
  private readonly title: HTMLElement;
  private readonly backButton: HTMLButtonElement;
  private readonly forwardButton: HTMLButtonElement;
  private readonly homeButton: HTMLButtonElement;
  private ref: EntityRef | null = null;
  private onYear: OnYear[] = [];
  private year = 0;
  private late = 0;
  private lastHome = 0;

  constructor(
    readonly element: HTMLElement,
    private readonly model: Model,
    private readonly hooks: PanelHooks,
  ) {
    const button = (label: string, sign: string, on: () => void): HTMLButtonElement =>
      h(
        'button',
        { type: 'button', class: 'icon', 'aria-label': label, title: label, onclick: on },
        sign,
      );
    this.backButton = button('Back ( [ )', '←', () => hooks.back());
    this.forwardButton = button('Forward ( ] )', '→', () => hooks.forward());
    this.homeButton = h(
      'button',
      {
        type: 'button',
        class: 'plain',
        title: 'Nothing selected (Esc)',
        onclick: () => hooks.select(null),
      },
      'This year',
    );
    this.title = h('span', { class: 'sheet-title' });
    this.body = h('div', { class: 'panel-body', tabindex: -1 });
    element.append(
      h(
        'div',
        { class: 'panel-bar' },
        this.backButton,
        this.forwardButton,
        this.title,
        this.homeButton,
      ),
      this.body,
    );
    // Pointing at a name shows it on the map.
    this.body.addEventListener('pointerover', (e) => {
      const a = (e.target as Element).closest('a[data-ref]');
      hooks.hover(a ? (a.getAttribute('data-ref') as EntityRef) : null);
    });
    this.body.addEventListener('pointerleave', () => hooks.hover(null));
    this.body.addEventListener('click', (e) => {
      const a = (e.target as Element).closest('a[data-ref]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      hooks.hover(null);
      hooks.select(a.getAttribute('data-ref') as EntityRef);
    });
  }

  /** Shows an entity's page; `here` is the region it was picked on, if it was picked on the map. */
  show(
    ref: EntityRef | null,
    year: number,
    canBack: boolean,
    canForward: boolean,
    here = -1,
  ): void {
    const same = ref === this.ref && this.body.childElementCount > 0;
    this.year = year;
    this.ref = ref;
    this.backButton.disabled = !canBack;
    this.forwardButton.disabled = !canForward;
    this.homeButton.hidden = ref === null;
    this.onYear = [];
    const page = ref ? this.page(ref) : this.home();
    if (ref && here >= 0 && ref !== `region/${here}`)
      page.unshift(
        h('p', { class: 'here' }, 'You picked ', this.link(`region/${here}`, year), '.'),
      );
    this.body.replaceChildren(...page);
    this.title.textContent = ref
      ? cap(this.model.name(ref, ref.startsWith('region/') ? year : this.model.end))
      : `The year ${year}`;
    if (!same) this.body.scrollTop = 0;
    for (const f of this.onYear) f(year);
  }

  setYear(year: number): void {
    if (year === this.year) return;
    this.year = year;
    if (this.ref) {
      for (const f of this.onYear) f(year);
      return;
    }
    this.title.textContent = `The year ${year}`;
    // The list of a year is work; ten times a second is as often as it can be read.
    window.clearTimeout(this.late);
    const now = performance.now();
    if (now - this.lastHome > 110) this.redrawHome();
    else this.late = window.setTimeout(() => this.redrawHome(), 110);
  }
  private redrawHome(): void {
    if (this.ref) return;
    this.lastHome = performance.now();
    this.body.replaceChildren(...this.home());
  }

  // ---- Pieces ----

  /** An entity's name as a link. */
  link(ref: EntityRef, year = this.model.end, text?: string): HTMLElement {
    const [kind, id] = splitRef(ref);
    const said = text ?? this.model.name(ref, year);
    if (kind === 'treaty' || said === '?') return h('span', {}, said);
    void id;
    return h('a', { href: this.hooks.href(ref), 'data-ref': ref, class: `ref ref-${kind}` }, said);
  }
  /** A sentence of the record, its names links. */
  private sentence(text: string, year: number, stop = true): Child[] {
    const parts: Child[] = segments(this.model.record, text, year).map((s) =>
      typeof s === 'string' ? s : this.link(s.ref, year, s.text),
    );
    return stop && !/[.!?]$/.test(text) ? [...parts, '.'] : parts;
  }
  private swatch(c: Rgb): HTMLElement {
    return h('span', { class: 'swatch', style: `background:${css(c)}` });
  }
  private goButton(year: number): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'go',
        title: `Show the map in ${year}`,
        onclick: () => this.hooks.goTo(year),
      },
      `Go to ${year}`,
    );
  }
  private facts(rows: readonly (readonly [string, Child] | null | false)[]): HTMLElement {
    const list = h('dl', { class: 'facts' });
    for (const row of rows) {
      if (!row || row[1] === null || row[1] === undefined || row[1] === false || row[1] === '')
        continue;
      list.append(h('dt', {}, row[0]), h('dd', {}, row[1]));
    }
    return list;
  }
  private section(title: string, ...children: Child[]): HTMLElement {
    return h('section', {}, h('h3', {}, title), ...children);
  }
  private list(items: readonly Child[], what: string, most = 8): Child {
    if (items.length <= most + 2)
      return h(
        'ul',
        { class: 'rows' },
        items.map((x) => h('li', {}, x)),
      );
    const list = h(
      'ul',
      { class: 'rows' },
      items.slice(0, most).map((x) => h('li', {}, x)),
    );
    const more = h(
      'button',
      {
        type: 'button',
        class: 'more',
        onclick: () => {
          list.append(...items.slice(most).map((x) => h('li', {}, x)));
          more.remove();
        },
      },
      `All ${count(items.length)} ${what}`,
    );
    return [list, more];
  }
  /** A line that follows the year: "In 1203: …". */
  private live(text: (year: number) => Child): HTMLElement {
    const line = h('p', { class: 'live' });
    this.onYear.push((year) =>
      line.replaceChildren(h('b', {}, `In ${year}: `), h('span', {}, text(year))),
    );
    return line;
  }

  private span(from: number, to: number, still = 'today'): string {
    return to < 0 ? `${from} – ${still}` : from === to ? `${from}` : `${from} – ${to}`;
  }

  /** The kind, the name and what the name means. */
  private header(ref: EntityRef, kind: string, dates: Child, swatch?: Rgb): HTMLElement {
    const { model } = this;
    const { record } = model;
    const id = nameIdOf(record, ref);
    const name = record.names[id];
    const box = h(
      'header',
      { class: 'entity' },
      h('p', { class: 'kind' }, swatch ? this.swatch(swatch) : null, kind),
      h('h2', {}, cap(model.name(ref, ref.startsWith('region/') ? this.year : model.end))),
      h('p', { class: 'dates' }, dates),
    );
    if (name) box.append(this.nameStory(ref, id));
    const actions = h('p', { class: 'actions' });
    if (model.placeOf(ref, this.year))
      actions.append(
        h(
          'button',
          { type: 'button', class: 'go', onclick: () => this.hooks.show(ref) },
          'Show on the map',
        ),
      );
    const span = model.spanOf(ref);
    if (span && span[1] - span[0] > 3 && span[1] - span[0] < 2400)
      actions.append(
        h(
          'button',
          { type: 'button', class: 'go', onclick: () => this.hooks.frame(...span) },
          'Fit the timeline',
        ),
      );
    if (actions.childElementCount > 0) box.append(actions);
    return box;
  }

  private nameStory(ref: EntityRef, id: number): HTMLElement {
    const { record } = this.model;
    const name = record.names[id];
    const language = record.languages[name.language];
    const [kind, n] = splitRef(ref);
    const names =
      kind === 'settlement'
        ? record.settlements[n].names
        : kind === 'realm'
          ? record.realms[n].names
          : [];
    const forms: Child[] = [];
    // Earlier names, then the shapes the present one has had.
    for (const old of names.slice(0, -1)) {
      const x = record.names[old.name];
      forms.push(
        h(
          'li',
          {},
          h('span', { class: 'year' }, old.year),
          h('i', {}, cap(x.text)),
          ` “${x.translation}”`,
        ),
      );
    }
    if (name.forms.length > 1)
      for (const f of name.forms)
        forms.push(h('li', {}, h('span', { class: 'year' }, f.year), h('i', {}, cap(f.text))));
    const said = name.translation && name.translation.toLowerCase() !== name.text.toLowerCase();
    const native = name.native.toLowerCase() !== name.text.toLowerCase() ? name.native : '';
    const reason = 'event' in name.reason ? record.events[name.reason.event] : null;
    return h(
      'details',
      { class: 'name-story' },
      h(
        'summary',
        {},
        said ? `“${cap(name.translation)}”` : 'What the name means',
        language ? h('span', { class: 'soft' }, `, in ${language.label}`) : null,
      ),
      this.facts([
        ['Meaning', name.gloss],
        ['Native form', native && h('i', {}, native)],
        ['Given', `${name.year}`],
        [
          'Why',
          reason
            ? this.sentence(reason.text, reason.year)
            : 'fact' in name.reason
              ? this.sentence(name.reason.fact, name.year)
              : null,
        ],
        forms.length > 0 && ['Over time', h('ul', { class: 'forms' }, forms)],
        language &&
          language.laws.length > 0 && [
            'The language',
            h(
              'ul',
              { class: 'forms' },
              language.laws
                .slice(0, 6)
                .map((l) => h('li', {}, h('span', { class: 'year' }, l.year), l.text)),
            ),
          ],
      ]),
    );
  }

  // ---- Events, their causes and consequences ----

  private event(e: HistoryEvent, open = false): HTMLElement {
    const more = h('div', { class: 'more-of', hidden: !open });
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'why',
        'aria-expanded': open,
        'aria-label': `Why, and what came of it: ${this.model.name(`event/${e.id}`, e.year)}`,
        onclick: () => {
          const now = more.hidden;
          if (now && more.childElementCount === 0) more.append(...this.causality(e));
          more.hidden = !now;
          toggle.setAttribute('aria-expanded', String(now));
        },
      },
      'why',
    );
    if (open) more.append(...this.causality(e));
    return h(
      'li',
      { class: `event${e.weight >= 0.6 ? ' weighty' : ''}`, 'data-year': e.year },
      h('span', { class: 'year' }, this.link(`event/${e.id}`, e.year, String(e.year))),
      h('div', {}, h('span', { class: 'said' }, this.sentence(e.text, e.year), ' ', toggle), more),
    );
  }

  private causality(e: HistoryEvent): HTMLElement[] {
    const { chronicle } = this.model;
    const why = chronicle.why(e.id, 5);
    const came = chronicle.led(e.id);
    const out: HTMLElement[] = [h('div', { class: 'actions' }, this.goButton(e.year))];
    const causes = this.causes(why, 0);
    out.push(h('h4', {}, 'Why'));
    out.push(causes ?? h('p', { class: 'soft' }, 'No cause is remembered.'));
    if (came.length > 0) {
      out.push(h('h4', {}, 'What came of it'));
      const list = h('ul', { class: 'came' });
      const add = (from: number, to: number): void => {
        for (const x of came.slice(from, to)) {
          const how = x.because.find(
            (c): c is Extract<Cause, { event: number }> => 'event' in c && c.event === e.id,
          );
          list.append(
            h(
              'li',
              {},
              h('span', { class: 'year' }, this.link(`event/${x.id}`, x.year, String(x.year))),
              h('span', { title: how?.how }, this.sentence(x.text, x.year)),
            ),
          );
        }
      };
      add(0, 6);
      out.push(list);
      if (came.length > 6) {
        const rest = h(
          'button',
          {
            type: 'button',
            class: 'more',
            onclick: () => {
              add(6, came.length);
              rest.remove();
            },
          },
          `${came.length - 6} more`,
        );
        out.push(rest);
      }
    }
    return out;
  }

  /** The chain of causes as an indented tree. Deeper than two steps opens on asking. */
  private causes(why: Why, depth: number): HTMLElement | null {
    if (why.causes.length + why.facts.length === 0) return null;
    const year = why.event.year;
    const list = h('ul', { class: 'tree' });
    for (const f of why.facts)
      list.append(h('li', { class: 'fact' }, cap(sentenceEnd(this.plain(f, year)))));
    for (const c of why.causes) {
      const deeper = this.causes(c, depth + 1);
      const item = h(
        'li',
        {},
        c.how ? h('span', { class: 'how' }, `${cap(this.plain(c.how, year))}: `) : null,
        h(
          'span',
          { class: 'year' },
          this.link(`event/${c.event.id}`, c.event.year, String(c.event.year)),
          ' ',
        ),
        this.sentence(c.event.text, c.event.year),
      );
      if (deeper && depth < 1) item.append(deeper);
      else if (deeper)
        item.append(h('details', { class: 'deeper' }, h('summary', {}, 'and before that'), deeper));
      list.append(item);
    }
    return list;
  }
  private plain(text: string, year: number): string {
    return segments(this.model.record, text, year)
      .map((s) => (typeof s === 'string' ? s : s.text))
      .join('');
  }

  /** An entity's events in order: the weightiest first asked for where they are many. */
  private events(all: readonly HistoryEvent[], title = 'What happened'): HTMLElement {
    const box = this.section(title);
    if (all.length === 0) {
      box.append(h('p', { class: 'soft' }, 'The chronicle is silent.'));
      return box;
    }
    const few =
      all.length <= FIRST + 10
        ? all
        : [...all]
            .sort((a, b) => b.weight - a.weight || a.id - b.id)
            .slice(0, FIRST)
            .sort((a, b) => a.id - b.id);
    const list = h('ol', { class: 'events' });
    const hand = h('li', { class: 'hand', 'aria-hidden': 'true' });
    const fill = (events: readonly HistoryEvent[]): void => {
      list.replaceChildren(...events.map((e) => this.event(e)));
      mark(this.year);
    };
    const mark = (year: number): void => {
      hand.textContent = String(year);
      let before: Element | null = null;
      for (const li of list.children) {
        if (li === hand) continue;
        const later = Number(li.getAttribute('data-year')) > year;
        li.classList.toggle('later', later);
        if (later) before ??= li;
      }
      if (list.children.length > 0) list.insertBefore(hand, before);
    };
    this.onYear.push(mark);
    fill(few);
    box.append(list);
    if (few !== all) {
      const some = h(
        'p',
        { class: 'soft some' },
        `The ${few.length} weightiest of ${count(all.length)} events. `,
        h(
          'button',
          {
            type: 'button',
            class: 'more',
            onclick: () => {
              fill(all);
              some.remove();
            },
          },
          'Show all',
        ),
      );
      list.before(some);
    }
    return box;
  }

  // ---- Small drawings ----

  /** One value over time, with the year's hand. */
  private spark(
    points: readonly { year: number; value: number }[],
    label: string,
    unit: (v: number) => string,
    color: Rgb,
    step = false,
    most = 0,
  ): HTMLElement | null {
    if (points.length < 2) return null;
    const [w, hgt] = [320, 46];
    const from = points[0].year;
    const to = Math.max(from + 1, points[points.length - 1].year);
    const top = Math.max(1e-9, ...points.map((p) => p.value));
    const x = (year: number): number => ((year - from) / (to - from)) * w;
    const y = (v: number): number => hgt - 2 - (v / top) * (hgt - 8);
    let d = '';
    points.forEach((p, i) => {
      if (step && i > 0) d += `H${x(p.year).toFixed(1)}`;
      d += `${i === 0 ? 'M' : 'L'}${x(p.year).toFixed(1)} ${y(p.value).toFixed(1)}`;
    });
    const hand = svg('line', { y1: 0, y2: hgt, class: 'spark-hand' });
    const dot = svg('circle', { r: 3.5, class: 'spark-dot' });
    const said = h('span', { class: 'spark-now' });
    this.onYear.push((year) => {
      const on = year >= from && year <= to;
      hand.style.display = dot.style.display = on ? '' : 'none';
      let k = 0;
      while (k < points.length - 1 && points[k + 1].year <= year) k++;
      const a = points[k];
      const b = points[Math.min(points.length - 1, k + 1)];
      const t = step || b.year === a.year ? 0 : (year - a.year) / (b.year - a.year);
      const v = a.value + (b.value - a.value) * Math.max(0, Math.min(1, t));
      hand.setAttribute('x1', String(x(year)));
      hand.setAttribute('x2', String(x(year)));
      dot.setAttribute('cx', String(x(year)));
      dot.setAttribute('cy', String(y(v)));
      said.textContent = on ? `${year}: ${unit(v)}` : '';
    });
    const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
    return h(
      'figure',
      { class: 'spark' },
      h(
        'figcaption',
        {},
        h(
          'span',
          {},
          `${label}, at most ${unit(Math.max(most, peak.value))}${unit(most) === unit(peak.value) || most < peak.value ? ` in ${peak.year}` : ''}`,
        ),
        said,
      ),
      svg(
        'svg',
        {
          viewBox: `0 0 ${w} ${hgt}`,
          preserveAspectRatio: 'none',
          role: 'img',
          'aria-label': `${label} over time`,
        },
        svg('path', { d: `${d}V${hgt - 2}H0Z`, fill: css(color, 0.55) }),
        svg('path', { d, class: 'spark-line' }),
        hand,
        dot,
      ),
      h('div', { class: 'spark-axis' }, h('span', {}, from), h('span', {}, to)),
    );
  }

  /** Who had a region when: one bar a holder, over the whole of history. */
  private strip(
    title: string,
    changes: readonly { year: number; value: number; event: number }[],
    kind: 'realm' | 'culture' | 'faith',
    color: (id: number) => Rgb,
  ): HTMLElement | null {
    const { start, end } = this.model;
    const runs = changes
      .map((c, i) => ({ ...c, to: changes[i + 1]?.year ?? end }))
      .filter((c) => c.value >= 0 && c.to > c.year);
    if (runs.length === 0) return null;
    const x = (y: number): number => ((y - start) / (end - start)) * 100;
    const hand = h('span', { class: 'strip-hand' });
    this.onYear.push((year) => (hand.style.left = `${x(year)}%`));
    return this.section(
      title,
      h(
        'div',
        { class: 'strip', 'aria-hidden': 'true' },
        runs.map((r) =>
          h('span', {
            class: 'run',
            title: `${cap(this.model.name(`${kind}/${r.value}`, r.year))}, ${this.span(r.year, r.to)}`,
            style: `left:${x(r.year)}%;width:${Math.max(0.3, x(r.to) - x(r.year))}%;background:${css(color(r.value))}`,
          }),
        ),
        hand,
      ),
      this.list(
        [...runs]
          .reverse()
          .map((r) => [
            h('span', { class: 'years' }, this.span(r.year, r.to === end ? -1 : r.to)),
            this.swatch(color(r.value)),
            this.link(`${kind}/${r.value}`, r.year),
          ]),
        'changes of hand',
        6,
      ),
    );
  }

  // ---- Nothing selected: the year ----

  private home(): HTMLElement[] {
    const { model, year } = this;
    const { record } = model;
    const s = model.at(year);
    const realms = model.realmsAt(year);
    const wars = model.warsAt(year);
    const sick = model.outbreaksAt(year);
    let people = 0;
    let held = 0;
    for (let r = 0; r < model.regions; r++) {
      people += s.people[r];
      if (s.owner[r] >= 0) held += model.snapshot.regions.area[r];
    }
    const age = record.ages.find((a) => a.from <= year && (year < a.to || a.to >= model.end));
    const stat = (label: string, value: string): HTMLElement =>
      h(
        'div',
        { class: 'stat' },
        h('span', { class: 'label' }, label),
        h('span', { class: 'value' }, value),
      );
    const out: HTMLElement[] = [
      h(
        'header',
        { class: 'entity' },
        h('p', { class: 'kind' }, age ? cap(record.names[age.name]?.text ?? '') : 'The world'),
        h('h2', {}, `The year ${year}`),
        age?.text ? h('p', { class: 'soft' }, this.sentence(age.text, year)) : null,
      ),
      h(
        'div',
        { class: 'stats' },
        stat('People', about(people)),
        stat('Realms', count(realms.length)),
        stat('Land under rule', `${Math.round((100 * held) / model.totalArea)}%`),
        stat('Wars', count(wars.length)),
      ),
    ];
    if (realms.length > 0) {
      const most = s.held[realms[0].id];
      out.push(
        this.section(
          'Realms by size',
          h(
            'ol',
            { class: 'bars' },
            realms.slice(0, 10).map((r) => {
              const over = s.overlord[r.id];
              return h(
                'li',
                {},
                h(
                  'span',
                  { class: 'bar-name' },
                  this.link(`realm/${r.id}`, year, cap(model.name(`realm/${r.id}`, year))),
                  over >= 0
                    ? h('span', { class: 'soft' }, ' under ', this.link(`realm/${over}`, year))
                    : null,
                ),
                h(
                  'span',
                  { class: 'bar', title: `${s.held[r.id]} regions, ${about(s.folk[r.id])} people` },
                  h('span', {
                    style: `width:${(100 * s.held[r.id]) / most}%;background:${css(this.hooks.realmColor(r.id))}`,
                  }),
                ),
                h('span', { class: 'bar-value' }, s.held[r.id]),
              );
            }),
          ),
          realms.length > 10
            ? h(
                'p',
                { class: 'soft' },
                `and ${plural(realms.length - 10, 'smaller realm')}. Numbers are regions of about 500 km².`,
              )
            : h('p', { class: 'soft' }, 'Numbers are regions of about 500 km².'),
        ),
      );
    } else
      out.push(
        this.section(
          'Realms',
          h('p', { class: 'soft' }, 'No one rules more than their own hearth yet.'),
        ),
      );
    if (wars.length > 0)
      out.push(
        this.section(
          'Wars being fought',
          this.list(
            wars.map((w) => [
              this.link(`war/${w.id}`, year, cap(model.name(`war/${w.id}`, year))),
              h('span', { class: 'soft' }, ` since ${w.start}, `),
              this.names(
                w.attackers.map((x) => `realm/${x}` as EntityRef),
                year,
              ),
              ' against ',
              this.names(
                w.defenders.map((x) => `realm/${x}` as EntityRef),
                year,
              ),
            ]),
            'wars',
            5,
          ),
        ),
      );
    if (sick.length > 0)
      out.push(
        this.section(
          'Sickness',
          this.list(
            sick.map((o) => {
              const e = record.events[o.events[0]];
              const lands = [...o.regions.values()].filter((y) => y <= year).length;
              return [
                this.link(
                  `event/${e.id}`,
                  year,
                  e.name !== undefined ? cap(model.name(`event/${e.id}`, year)) : 'A plague',
                ),
                h('span', { class: 'soft' }, ` since ${e.year}, in ${plural(lands, 'region')}`),
              ];
            }),
            'plagues',
          ),
        ),
      );
    // The latest events that mattered: the weightiest of the last lifetime.
    const upto = model.after(year);
    const recent: HistoryEvent[] = [];
    for (let i = upto - 1; i >= 0 && record.events[i].year > year - 60; i--)
      recent.push(record.events[i]);
    const told = recent
      .map((e) => ({ e, v: e.weight - (year - e.year) / 150 }))
      .sort((a, b) => b.v - a.v || b.e.id - a.e.id)
      .slice(0, 9)
      .map((x) => x.e)
      .sort((a, b) => b.id - a.id);
    out.push(
      this.section(
        'Lately',
        told.length > 0
          ? h(
              'ol',
              { class: 'events' },
              told.map((e) => this.event(e)),
            )
          : h('p', { class: 'soft' }, 'Nothing that was remembered.'),
      ),
    );
    const yearOf = (event: number): number => record.events[event].year;
    const asked = record.riddles.filter(
      (r) => yearOf(r.opened) <= year && (r.solved < 0 || yearOf(r.solved) > year),
    );
    if (asked.length > 0)
      out.push(
        this.section(
          'Questions nobody has answered',
          this.list(
            [...asked].reverse().map((r) => this.sentence(r.question, year)),
            'questions',
            5,
          ),
        ),
      );
    const made = record.treasures.filter((t) => t.made <= year);
    if (made.length > 0)
      out.push(
        this.section(
          'Treasures',
          this.list(
            made.map((t) => {
              const at = lastAt(t.places, year);
              return [
                this.link(`treasure/${t.id}`, year),
                h(
                  'span',
                  { class: 'soft' },
                  `, a ${t.kind}, ${at?.state === 'kept' ? 'at ' : (at?.state ?? 'new')}`,
                ),
                at?.state === 'kept' && this.link(`settlement/${at.settlement}`, year),
              ];
            }),
            'treasures',
            5,
          ),
        ),
      );
    return out;
  }

  /** "A, B and C"; of many, the first few until the rest are asked for. */
  private names(refs: readonly EntityRef[], year: number, all = false): Child[] {
    const most = 8;
    if (!all && refs.length > most + 2) {
      const box = h('span', {});
      const more = h(
        'button',
        {
          type: 'button',
          class: 'more inline',
          onclick: () => box.replaceChildren(h('span', {}, this.names(refs, year, true))),
        },
        `${refs.length - most} more`,
      );
      box.append(
        h(
          'span',
          {},
          refs.slice(0, most).map((r) => [this.link(r, year), ', ']),
        ),
        more,
      );
      return [box];
    }
    return refs.flatMap((r, i): Child[] => [
      i === 0 ? '' : i === refs.length - 1 ? ' and ' : ', ',
      this.link(r, year),
    ]);
  }

  // ---- Pages by kind ----

  private page(ref: EntityRef): HTMLElement[] {
    const [kind, id] = splitRef(ref);
    const events = this.model.chronicle.of(ref);
    switch (kind) {
      case 'realm':
        return this.realm(id, events);
      case 'settlement':
        return this.settlement(id, events);
      case 'person':
        return this.person(id, events);
      case 'war':
        return this.war(id, events);
      case 'shard':
        return this.shard(id, events);
      case 'culture':
        return this.culture(id, events);
      case 'faith':
        return this.faith(id, events);
      case 'faction':
        return this.faction(id, events);
      case 'tribe':
        return this.tribe(id, events);
      case 'trace':
        return this.trace(id, events);
      case 'region':
        return this.region(id, events);
      case 'dynasty':
        return this.dynasty(id, events);
      case 'event':
        return this.eventPage(id);
      case 'deed':
        return this.deed(id);
      case 'feature':
        return this.feature(id, events);
      case 'cave':
        return this.cave(id, events);
      case 'work':
        return this.work(id, events);
      case 'treasure':
        return this.treasure(id, events);
      default:
        return [h('p', {}, 'Nothing is written of this.')];
    }
  }

  private realm(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const r = record.realms[id];
    const color = this.hooks.realmColor(id);
    const vassals = record.realms.filter((x) => x.overlords.some((o) => o.realm === id));
    const wars = record.wars.filter((w) => w.attackers.includes(id) || w.defenders.includes(id));
    const pacts = record.treaties.filter((t) => t.parties.includes(id) && t.kind !== 'peace');
    const tenants = record.tenancies.filter((x) => x.realm === id);
    const roads = record.deepRoads.filter((x) => x.realm === id);
    return [
      this.header(
        `realm/${id}`,
        `Realm, ${r.government}`,
        `${this.span(r.born, r.died)}${r.died < 0 ? '' : `, ${plural(r.died - r.born, 'year')}`}`,
        color,
      ),
      this.live((year) => {
        const s = model.at(year);
        if (year < r.born) return 'not yet founded.';
        if (s.held[id] === 0) return r.died >= 0 && year >= r.died ? 'gone.' : 'without land.';
        const ruler = rulerAt(r, year);
        const over = s.overlord[id];
        return [
          `${plural(s.held[id], 'region')}, ${about(s.folk[id])} people`,
          ruler >= 0 ? [', under ', this.link(`person/${ruler}`, year)] : null,
          over >= 0 ? [', vassal of ', this.link(`realm/${over}`, year)] : null,
          '.',
        ];
      }),
      this.spark(
        r.samples.map((x) => ({ year: x.year, value: x.regions })),
        'Regions held',
        (v) => count(v),
        color,
      ),
      this.facts([
        [
          'Capital',
          r.capitals.map((c, i) => [
            i > 0 ? h('br') : null,
            this.link(`settlement/${c.settlement}`, c.year),
            r.capitals.length > 1 ? h('span', { class: 'soft' }, ` from ${c.year}`) : null,
          ]),
        ],
        ['People', r.culture >= 0 && this.link(`culture/${r.culture}`)],
        ['Faith', r.faith >= 0 && this.link(`faith/${r.faith}`)],
        [
          'Houses',
          r.dynasties.length > 0 &&
            this.names(
              r.dynasties.map((d) => `dynasty/${d}` as EntityRef),
              model.end,
            ),
        ],
        [
          'Vassal of',
          r.overlords.some((o) => o.realm >= 0) &&
            r.overlords.map((o, i) =>
              o.realm < 0
                ? h('span', { class: 'soft' }, ` until ${o.year}`)
                : [
                    i > 0 ? h('br') : null,
                    this.link(`realm/${o.realm}`, o.year),
                    h('span', { class: 'soft' }, ` from ${o.year}`),
                  ],
            ),
        ],
        [
          'Vassals',
          vassals.length > 0 &&
            this.names(
              vassals.map((v) => `realm/${v.id}` as EntityRef),
              model.end,
            ),
        ],
        [
          'Beneath its fields',
          tenants.length > 0 &&
            tenants
              .slice(-6)
              .map((x, i) => [
                i > 0 ? h('br') : null,
                this.link(`culture/${x.culture}`, x.from),
                ` ${x.pays}, `,
                this.link(`event/${x.event}`, x.from, this.span(x.from, x.to)),
              ]),
        ],
        [
          'Deep roads',
          roads.length > 0 &&
            roads.map((x, i) => [
              i > 0 ? h('br') : null,
              this.link(`settlement/${x.ends[0]}`, x.made),
              ' to ',
              this.link(`settlement/${x.ends[1]}`, x.made),
              `, ${count(x.length / 1000)} km, `,
              this.link(`event/${x.event}`, x.made, this.span(x.made, x.closed)),
            ]),
        ],
        ['Born of', r.bornEvent >= 0 && this.brief(r.bornEvent)],
        ['Ended', r.endEvent >= 0 && this.brief(r.endEvent)],
      ]),
      r.rulers.length > 0 &&
        this.section(
          r.rulers.length === 1 ? 'Ruler' : `${r.rulers.length} rulers`,
          this.list(
            r.rulers.map((x) => [
              h('span', { class: 'years' }, this.span(x.from, x.to)),
              this.link(`person/${x.person}`, x.to < 0 ? model.end : x.to),
            ]),
            'rulers',
            5,
          ),
        ),
      wars.length > 0 &&
        this.section(
          'Wars',
          this.list(
            wars.map((w) => [
              h('span', { class: 'years' }, this.span(w.start, w.end)),
              this.link(`war/${w.id}`, w.start, cap(model.name(`war/${w.id}`, w.start))),
            ]),
            'wars',
            5,
          ),
        ),
      pacts.length > 0 &&
        this.section(
          'Pacts',
          this.list(
            pacts.map((t) => [
              h('span', { class: 'years' }, this.span(t.start, t.end)),
              `${cap(t.kind)} with `,
              this.link(`realm/${t.parties[0] === id ? t.parties[1] : t.parties[0]}`, t.start),
              t.goods
                ? h(
                    'span',
                    { class: 'soft' },
                    `, ${t.parties[0] === id ? `${t.goods[0]} for ${t.goods[1]}` : `${t.goods[1]} for ${t.goods[0]}`}`,
                  )
                : null,
            ]),
            'pacts',
            4,
          ),
        ),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  /** An event in a few words, for a list of facts. */
  private brief(id: number): Child {
    const e = this.model.record.events[id];
    return e
      ? [
          this.sentence(e.text, e.year, false),
          ' (',
          this.link(`event/${id}`, e.year, String(e.year)),
          ')',
        ]
      : null;
  }

  private settlement(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const s = record.settlements[id];
    const last = s.states[s.states.length - 1];
    const ruined = last?.state === 'ruined';
    const now = settlementPeopleAt(s, model.end);
    const own = record.traces.filter((t) => t.settlement === id);
    const traces = own.filter((t) => t.kind !== 'aqueduct');
    const water = own.filter((t) => t.kind === 'aqueduct');
    const capitals = record.realms.filter((r) => r.capitals.some((c) => c.settlement === id));
    const kept = record.treasures.filter((t) => t.places.some((p) => p.state === 'kept' && p.settlement === id)); // prettier-ignore
    const hall = record.halls.find((x) => x.settlement === id);
    const fall = hall?.falls.find((f) => f.again < 0);
    const points = [
      ...s.people.map((p) => ({ year: p.year, value: p.people })),
      { year: model.end, value: now },
    ];
    return [
      this.header(
        `settlement/${id}`,
        ruined ? (fall ? 'Fallen hall' : 'Ruin') : cap(sizeOf(now)),
        ruined ? `${s.founded} – ${last.year}, a ruin since` : `founded ${s.founded}`,
      ),
      this.live((year) => {
        const state = settlementStateAt(s, year);
        if (!state) return 'not yet founded.';
        const people = settlementPeopleAt(s, year);
        const owner = model.at(year).owner[s.region];
        return [
          state === 'ruined'
            ? (hall?.falls.some((f) => f.year <= year && (f.again < 0 || f.again > year)) && 'a fallen hall') || 'a ruin' // prettier-ignore
            : `${sizeOf(people) === 'city' ? 'a city' : `a ${sizeOf(people)}`}, ${state}, of ${about(people)} people`,
          owner >= 0 ? [', in ', this.link(`realm/${owner}`, year)] : ', under no realm',
          ...(hall?.falls.flatMap((f) => f.holders) ?? [])
            .filter((x) => x.from <= year && (x.to < 0 || x.to > year))
            .map((x) => `, held by ${x.words}`),
          '.',
        ];
      }),
      // Its peak may lie between two of the counts that were written down.
      this.spark(points, 'People', about, [140, 112, 72], false, s.peak),
      this.facts([
        ['Built by', this.link(`culture/${s.culture}`)],
        [
          'Seat of',
          capitals.length > 0 &&
            this.names(
              capitals.map((r) => `realm/${r.id}` as EntityRef),
              model.end,
            ),
        ],
        ['Region', this.link(`region/${s.region}`)],
        [
          'Today',
          s.states[s.states.length - 1].state === 'ruined'
            ? (fall?.holders.some((x) => x.to < 0) && `${cap(fall.holders.at(-1)!.words)} live${/^(a|an) /.test(fall.holders.at(-1)!.words) ? 's' : ''} there.`) || 'Nobody lives there.' // prettier-ignore
            : `It still stands, ${standsWhere(s.kind)}.`,
        ],
        ...(s.under ? this.below(s) : []),
        ...(hall ? this.troubles(hall) : []),
        [
          'Water',
          water.length > 0 &&
            this.names(
              water.map((t) => `trace/${t.id}` as EntityRef),
              model.end,
            ),
        ],
        [
          'Left behind',
          traces.length > 0 &&
            this.names(
              traces.map((t) => `trace/${t.id}` as EntityRef),
              model.end,
            ),
        ],
        [
          'Has kept',
          kept.length > 0 &&
            this.names(
              kept.map((t) => `treasure/${t.id}` as EntityRef),
              model.end,
            ),
        ],
      ]),
      this.riddles(`settlement/${id}`),
      s.states.length > 1 &&
        this.section(
          'How it fared',
          this.list(
            s.states.map((x) => [
              h('span', { class: 'years' }, x.year),
              cap(x.state),
              x.event >= 0 ? [h('span', { class: 'soft' }, ': '), this.brief(x.event)] : null,
            ]),
            'changes',
            5,
          ),
        ),
      hall !== undefined && hall.falls.length > 0 && this.falls(hall),
      hall !== undefined &&
        hall.sieges.length > 0 &&
        this.section(
          'Sieges',
          this.list(
            hall.sieges.map((x) => [
              h('span', { class: 'years' }, this.span(x.from, x.to)),
              this.link(`realm/${x.attacker}`, x.from),
              ' against ',
              this.link(`realm/${x.defender}`, x.from),
              h('span', { class: 'soft' }, `, ${x.outcome ? SIEGE_WORDS[x.outcome] : 'not over'}`),
            ]),
            'sieges',
            4,
          ),
        ),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  /** A treasure's page: what it is, where it has been, and what nobody knows of it. */
  private treasure(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const t = record.treasures[id];
    const { state } = t.places[t.places.length - 1];
    return [
      this.header(
        `treasure/${id}`,
        `Treasure, a ${t.kind}`,
        `made ${t.made}${state === 'gone' ? `, gone since ${t.places.at(-1)!.year}` : ''}`,
      ),
      this.live((year) => {
        const at = year < t.made ? null : lastAt(t.places, year);
        if (!at) return 'not yet made.';
        const town = this.link(`settlement/${at.settlement}`, year);
        if (at.state === 'kept') return ['kept at ', town, '.'];
        return at.state === 'gone'
          ? 'there is no such thing any more.'
          : 'lost, and nobody can say where it lies.';
      }),
      this.facts([
        ['Made by', this.link(`person/${t.maker}`, t.made)],
        ['Of the', this.link(`culture/${t.culture}`)],
      ]),
      this.section(
        'Where it has been',
        this.list(
          t.places.map((p) => [
            h('span', { class: 'years' }, p.year),
            p.state === 'kept'
              ? this.link(`settlement/${p.settlement}`, p.year)
              : [
                  h('span', { class: 'soft' }, `${p.state}, from `),
                  this.link(`settlement/${p.settlement}`, p.year),
                ],
          ]),
          'places',
          8,
        ),
      ),
      this.riddles(`treasure/${id}`),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  /** What is asked about an entity: the question, what is known, and the answer for whoever wants it. */
  private riddles(ref: EntityRef): HTMLElement | null {
    const { record, end } = this.model;
    const all = record.riddles.filter((r) => r.about.includes(ref));
    if (all.length === 0) return null;
    return this.section(
      all.length > 1 ? 'Questions' : 'A question',
      ...all.map((r) => {
        const answer = h('p', { hidden: true }, this.sentence(r.answer, end));
        const show = h(
          'button',
          {
            type: 'button',
            class: 'more',
            onclick: () => {
              answer.hidden = false;
              show.remove();
            },
          },
          'Show the answer',
        );
        return h(
          'div',
          {},
          h('p', {}, h('b', {}, this.sentence(r.question, end))),
          this.list(
            r.clues.map((e) => [
              h('span', { class: 'years' }, record.events[e].year),
              this.sentence(record.events[e].text, record.events[e].year),
            ]),
            'clues',
          ),
          r.solved >= 0
            ? h(
                'p',
                {},
                `Answered in ${record.events[r.solved].year}: `,
                this.sentence(r.answer, end),
              )
            : [show, answer],
        );
      }),
    );
  }

  /** An heirloom in a line: its name, what the name means and what is told of it. */
  private heirloom(x: Heirloom): HTMLElement {
    const name = this.model.record.names[x.name];
    const { end } = this.model;
    return h(
      'div',
      {},
      h('i', {}, name.text),
      ` “${name.translation}”. `,
      this.sentence(x.because, end),
    );
  }

  private person(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const p = record.persons[id];
    const children = record.persons.filter((x) => x.parents.includes(id));
    const borne = record.heirlooms.filter((x) => x.bearer === id);
    const age = (p.died < 0 ? model.end : p.died) - p.born;
    return [
      this.header(
        `person/${id}`,
        p.roles[0] ? cap(p.roles[0].role) : 'Person',
        `${this.span(p.born, p.died)}, ${p.died < 0 ? `${age} years old` : `lived ${plural(age, 'year')}`}`,
      ),
      this.facts([
        [
          'Parents',
          p.parents.length > 0 &&
            this.names(
              p.parents.map((x) => `person/${x}` as EntityRef),
              model.end,
            ),
        ],
        ['Spouse', p.spouse >= 0 && this.link(`person/${p.spouse}`)],
        [
          'Children',
          children.length > 0 &&
            this.names(
              children.map((x) => `person/${x.id}` as EntityRef),
              model.end,
            ),
        ],
        ['House', p.dynasty >= 0 && this.link(`dynasty/${p.dynasty}`)],
        ['People', p.culture >= 0 && this.link(`culture/${p.culture}`)],
        [
          'Was',
          p.roles.length > 0 &&
            h(
              'ul',
              { class: 'forms' },
              p.roles.map((r) =>
                h(
                  'li',
                  {},
                  `${cap(r.role)}, `,
                  this.link(r.ref, r.from),
                  h('span', { class: 'soft' }, ` ${this.span(r.from, r.to)}`),
                ),
              ),
            ),
        ],
        ['Called', p.epithet && [`${p.epithet.text}: `, this.brief(p.epithet.event)]],
        ['Remembered', borne.length > 0 && borne.map((x) => this.heirloom(x))],
        [
          'Died',
          p.died >= 0 && [
            cap(p.death) || 'Not told',
            p.deathEvent >= 0 ? [h('br'), this.brief(p.deathEvent)] : null,
          ],
        ],
      ]),
      this.events(events),
    ];
  }

  private war(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const w = model.record.wars[id];
    const fights = events.filter((e) => e.kind === 'battle' || e.kind === 'siege');
    const side = (realms: readonly number[]): Child =>
      realms.map((r, i) => [
        i > 0 ? h('br') : null,
        this.swatch(this.hooks.realmColor(r)),
        this.link(`realm/${r}`, w.start),
      ]);
    const kinds: Record<string, string> = {
      conquest: 'War of conquest',
      border: 'Border war',
      wealth: 'War for wealth',
      succession: 'War of succession',
      holy: 'Holy war',
      shard: 'War over a shard',
      revolt: 'Revolt',
    };
    return [
      this.header(`war/${id}`, kinds[w.kind] ?? 'War', this.span(w.start, w.end, 'still fought')),
      this.facts([
        ['Attackers', side(w.attackers)],
        ['Defenders', side(w.defenders)],
        ['Fought over', w.goal >= 0 && this.link(`region/${w.goal}`, w.start)],
        ['Outcome', w.outcome && this.sentence(w.outcome, w.end < 0 ? model.end : w.end)],
        ['Dead', about(w.dead)],
        [
          'Fighting',
          [
            [fights.filter((e) => e.kind === 'battle').length, 'battle'] as const,
            [fights.filter((e) => e.kind === 'siege').length, 'siege'] as const,
          ]
            .filter(([n]) => n > 0)
            .map(([n, what]) => plural(n, what))
            .join(', '),
        ],
        [
          'Land taken',
          model
            .landTaken(id)
            .map((x, i) => [
              i > 0 ? h('br') : null,
              `${plural(x.regions, 'district')} by `,
              this.link(`realm/${x.realm}`, w.start),
            ]),
        ],
      ]),
      h('div', { class: 'actions' }, this.goButton(w.start)),
      this.events(events),
    ];
  }

  private shard(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const s = record.shards[id];
    const keepers = s.keepers.map((k, i) => ({ ...k, to: s.keepers[i + 1]?.year ?? model.end }));
    const faiths = record.faiths.filter((f) => f.shard === id);
    const cultures = record.cultures.filter((c) => c.school?.shard === id);
    const factions = record.factions.filter((f) => f.shard === id || f.shards.includes(id));
    const strong = record.schools[id].strength.filter((x) => x > 127).length;
    const hybrids = record.hybrids.filter((x) => x.parents.includes(id));
    return [
      this.header(`shard/${id}`, `Shard of ${s.aspect}`, `fell in ${s.fell}`),
      this.live((year) => {
        if (year < s.fell) return 'not yet fallen.';
        const k = lastAt(s.keepers, year);
        const c = model.at(year).corruption;
        let lands = 0;
        for (let r = 0; r < c.length; r++) if (c[r] > 0.25 && this.nearestShard(r) === id) lands++;
        return [
          k && k.realm >= 0 ? ['kept by ', this.link(`realm/${k.realm}`, year)] : 'kept by no one',
          `, its power heavy on ${plural(lands, 'region')}.`,
        ];
      }),
      this.facts([
        ['Why here', this.sentence(cap(s.because), s.fell)],
        ['Region', this.link(`region/${s.region}`)],
        [
          'Faiths',
          faiths.length > 0 &&
            this.names(
              faiths.map((f) => `faith/${f.id}` as EntityRef),
              model.end,
            ),
        ],
        [
          'Its school',
          cultures.length > 0 && [
            'kept by ',
            this.names(
              cultures.map((c) => `culture/${c.id}` as EntityRef),
              model.end,
            ),
          ],
        ],
        [
          'Its magic',
          [
            `strong in ${plural(strong, 'region')} today, where ${about(record.schools[id].people)} live`,
          ],
        ],
        [
          'Hybrids',
          hybrids.length > 0 &&
            hybrids.map((x, i) => [
              i > 0 ? ', ' : null,
              `${record.names[x.name].text}, “${record.names[x.name].translation}”, ${x.kind} with `,
              this.link(`shard/${x.parents[x.parents[0] === id ? 1 : 0]}`),
            ]),
        ],
        [
          'Today',
          factions.length > 0 &&
            this.names(
              factions.map((f) => `faction/${f.id}` as EntityRef),
              model.end,
            ),
        ],
      ]),
      keepers.some((k) => k.realm >= 0) &&
        this.section(
          'Keepers',
          this.list(
            keepers
              .filter((k) => k.realm >= 0)
              .reverse()
              .map((k) => [
                h('span', { class: 'years' }, this.span(k.year, k.to === model.end ? -1 : k.to)),
                this.swatch(this.hooks.realmColor(k.realm)),
                this.link(`realm/${k.realm}`, k.year),
              ]),
            'keepers',
            5,
          ),
        ),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  private nearest: Int8Array | null = null;
  private nearestShard(region: number): number {
    if (!this.nearest) {
      const { model } = this;
      this.nearest = Int8Array.from({ length: model.regions }, (_, r) => {
        const d = model.regionDir(r);
        let [best, most] = [-1, -2];
        for (const s of model.record.shards) {
          const dot = d[0] * s.dir[0] + d[1] * s.dir[1] + d[2] * s.dir[2];
          if (dot > most) [best, most] = [s.id, dot];
        }
        return best;
      });
    }
    return this.nearest[region];
  }

  private culture(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const c = record.cultures[id];
    const daughters = record.cultures.filter((x) => x.parent === id);
    const language = record.languages[c.language];
    const heirlooms = this.model.record.heirlooms.filter((x) => x.culture === id);
    return [
      this.header(
        `culture/${id}`,
        `People, ${raceName(c.people, c.base)}`,
        this.span(c.born, c.died),
        this.hooks.familyColor('cultures', id),
      ),
      this.live((year) => this.spread(model.at(year).culture, id, year)),
      this.facts([
        ['Holds highest', c.values.join(', ')],
        [
          'Builds',
          [`${cap(c.building)}, in ${c.stone}: `, this.sentence(c.stoneBecause, model.end)],
        ],
        ['Buries its dead', c.burial],
        [
          'Raises',
          [`${cap(c.customs.raises)}: `, this.sentence(c.customs.raisesBecause, model.end)],
        ],
        [
          'Fears',
          [
            `${cap(c.customs.fears)}, and they ${c.customs.against}: `,
            this.sentence(c.customs.fearsBecause, model.end),
          ],
        ],
        ['Feasts', [`${cap(c.customs.feast)}: `, this.sentence(c.customs.feastBecause, model.end)]],
        ['Carves and weaves', c.motifs.join(', ')],
        ['Has learned', c.crafts.length > 0 && c.crafts.map((x) => x.craft).join(', ')],
        [
          'School of magic',
          c.school && [
            this.link(`shard/${c.school.shard}`),
            ': ',
            this.sentence(c.school.because, model.end),
          ],
        ],
        ['Divided from', c.parent >= 0 && this.link(`culture/${c.parent}`)],
        [
          'Gave rise to',
          daughters.length > 0 &&
            this.names(
              daughters.map((x) => `culture/${x.id}` as EntityRef),
              model.end,
            ),
        ],
        [
          'Language',
          language && [
            language.label,
            language.parent >= 0
              ? `, a daughter of ${record.languages[language.parent].label}`
              : '',
          ],
        ],
        [
          'Words',
          language &&
            language.samples.length > 0 &&
            language.samples
              .slice(0, 8)
              .map(([k, form], i) => [i > 0 ? ', ' : '', h('i', {}, form), ` ${k}`]),
        ],
        ['Homeland', this.link(`region/${c.homeland}`, c.born)],
      ]),
      this.section('Character', this.traits(c.traitsAtBirth, c.traits, c.born, c.died)),
      ...(heirlooms.length > 0
        ? [this.section('Heirlooms', ...heirlooms.map((x) => this.heirloom(x)))]
        : []),
      this.events(events),
    ];
  }
  private spread(map: Int16Array, id: number, year: number): Child {
    const s = this.model.at(year);
    let [regions, people] = [0, 0];
    for (let r = 0; r < map.length; r++)
      if (map[r] === id) {
        regions++;
        people += s.people[r];
      }
    return regions === 0
      ? 'in no region the chronicle knows of.'
      : `${plural(regions, 'region')}, ${about(people)} people.`;
  }

  /** Six leanings, from what a people was at its birth to what it is. */
  private traits(was: Traits, is: Traits, born: number, died: number): HTMLElement {
    const axes: [keyof Traits, string, string][] = [
      ['zeal', 'easygoing', 'zealous'],
      ['insularity', 'outgoing', 'insular'],
      ['martial', 'peaceable', 'martial'],
      ['trade', 'self-sufficient', 'trading'],
      ['piety', 'worldly', 'pious'],
      ['openness', 'traditional', 'open to the new'],
    ];
    const x = (v: number): number => 50 + 47 * Math.max(-1, Math.min(1, v));
    return h(
      'div',
      { class: 'traits' },
      axes.map(([k, low, high]) =>
        h(
          'div',
          {
            class: 'trait',
            title: `${k}: ${was[k].toFixed(2)} at first, ${is[k].toFixed(2)} at last`,
          },
          h('span', { class: 'low' }, low),
          h(
            'span',
            { class: 'track' },
            h('span', {
              class: 'drift',
              style: `left:${Math.min(x(was[k]), x(is[k]))}%;width:${Math.abs(x(is[k]) - x(was[k]))}%`,
            }),
            h('span', { class: 'was', style: `left:${x(was[k])}%` }),
            h('span', { class: 'is', style: `left:${x(is[k])}%` }),
          ),
          h('span', { class: 'high' }, high),
        ),
      ),
      h(
        'p',
        { class: 'soft key' },
        h('span', { class: 'was' }),
        ` at its birth in ${born}   `,
        h('span', { class: 'is' }),
        died < 0 ? ' today' : ` when it faded in ${died}`,
      ),
    );
  }

  private faith(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const f = record.faiths[id];
    const stance = { worship: 'worships', ward: 'wards the world against', shun: 'shuns' }[
      f.stance
    ];
    const daughters = record.faiths.filter((x) => x.parent === id);
    return [
      this.header(
        `faith/${id}`,
        'Faith',
        this.span(f.born, f.died),
        this.hooks.familyColor('faiths', id),
      ),
      this.live((year) => this.spread(model.at(year).faith, id, year)),
      this.facts([
        [
          'It',
          f.shard >= 0 ? [`${stance} `, this.link(`shard/${f.shard}`)] : 'honors the land itself',
        ],
        [
          'Teaches',
          f.tenets.length > 0 &&
            h(
              'ul',
              { class: 'forms' },
              f.tenets.map((t) => h('li', {}, cap(sentenceEnd(t)))),
            ),
        ],
        ['Founder', f.founder >= 0 && this.link(`person/${f.founder}`, f.born)],
        ['Holy place', f.holySite >= 0 && this.link(`settlement/${f.holySite}`)],
        ['Broke from', f.parent >= 0 && this.link(`faith/${f.parent}`)],
        [
          'Broke from it',
          daughters.length > 0 &&
            this.names(
              daughters.map((x) => `faith/${x.id}` as EntityRef),
              model.end,
            ),
        ],
      ]),
      this.events(events),
    ];
  }

  private faction(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const f = record.factions[id];
    const ink = [
      css([91, 42, 134], 0.95),
      css([91, 42, 134], 0.62),
      css([91, 42, 134], 0.38),
      css([91, 42, 134], 0.22),
    ];
    const schools = [...f.schools].sort((a, b) => b.weight - a.weight);
    return [
      this.header(
        `faction/${id}`,
        f.base ? 'Realm of the present' : 'Neutral lands of the present',
        `as of ${model.end}`,
        factionFill(id, this.hooks.dark()),
      ),
      f.text ? h('p', {}, this.sentence(f.text, model.end)) : null,
      this.facts([
        [
          'Native races',
          f.base
            ? kindsOf(f.base)
                .map((k) => raceName(k, f.base))
                .join(', ')
            : null,
        ],
        ['Holiest place', this.link(`shard/${f.shard}`)],
        [
          'Also holds',
          f.shards.length > 0 &&
            this.names(
              f.shards.map((x) => `shard/${x}` as EntityRef),
              model.end,
            ),
        ],
        ['Capital', f.capital >= 0 && this.link(`settlement/${f.capital}`)],
        ['People', `${about(f.people)}, ${Math.round(f.share * 100)}% of the world`],
        ['Chiefly', f.culture >= 0 && this.link(`culture/${f.culture}`)],
        ['Faith', f.faith >= 0 && this.link(`faith/${f.faith}`)],
        [
          'States',
          f.realms.length > 0 &&
            this.names(
              f.realms.map((r) => `realm/${r}` as EntityRef),
              model.end,
            ),
        ],
        ['Land', plural(f.regions.length, 'region')],
        [
          'Sanctuary',
          f.sanctuary && [
            this.link(`settlement/${f.sanctuary.settlement}`),
            `, ${(f.sanctuary.radius / 1000).toFixed(1)} km round: `,
            this.sentence(f.sanctuary.because, model.end),
          ],
        ],
      ]),
      f.starts.length > 0 &&
        this.section(
          'Where its adventurers could begin',
          this.list(
            f.starts.map((c) => [
              this.link(`settlement/${c.settlement}`),
              h('span', { class: 'soft' }, ` ${model.startWords(c)}`),
            ]),
            'villages',
          ),
        ),
      schools.length > 0 &&
        this.section(
          'Schools of magic',
          h(
            'div',
            { class: 'share', 'aria-hidden': 'true' },
            schools.map((s, i) =>
              h('span', { style: `width:${s.weight * 100}%;background:${ink[Math.min(3, i)]}` }),
            ),
          ),
          h(
            'ul',
            { class: 'rows' },
            schools
              .filter((s) => s.weight >= 0.005)
              .map((s, i) =>
                h(
                  'li',
                  {},
                  h('span', { class: 'swatch', style: `background:${ink[Math.min(3, i)]}` }),
                  this.link(`shard/${s.shard}`),
                  h(
                    'span',
                    { class: 'soft' },
                    ` ${record.shards[s.shard].aspect}, ${Math.round(s.weight * 100)}%`,
                  ),
                ),
              ),
          ),
        ),
      this.section(
        'How it stands with the others',
        h(
          'ul',
          { class: 'rows' },
          f.attitudes.map((a) =>
            h(
              'li',
              {},
              h('span', { class: `stance ${a.stance}` }, cap(a.stance)),
              ' toward ',
              this.link(`faction/${a.faction}`),
              h(
                'span',
                { class: 'soft' },
                ' (',
                a.score > 0 ? '+' : '',
                a.score.toFixed(2).replace('-', '−'),
                '): ',
              ),
              this.sentence(a.because, model.end),
            ),
          ),
        ),
      ),
      this.deeds(record.deeds.filter((d) => d.faction === id)),
      this.events(events, 'How it came to be'),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  private tribe(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const t = model.record.tribes[id];
    return [
      this.header(`tribe/${id}`, 'Tribe of the present', `as of ${model.end}`),
      h('p', {}, this.sentence(t.text, model.end)),
      this.facts([
        ['Home', this.link(`region/${t.home}`)],
        ['People', `${about(t.people)}, ${t.kind}`],
        ['Of the', this.link(`culture/${t.culture}`)],
        ['Faith', t.faith >= 0 && this.link(`faith/${t.faith}`)],
        ['Land', plural(t.regions.length, 'region')],
      ]),
      t.stances.length > 0 &&
        this.section(
          'How it stands with the factions beside it',
          h(
            'ul',
            { class: 'rows' },
            t.stances.map((a) =>
              h(
                'li',
                {},
                h('span', { class: `stance ${a.stance}` }, cap(a.stance)),
                ' toward ',
                this.link(`faction/${a.faction}`),
                ': ',
                this.sentence(a.because, model.end),
              ),
            ),
          ),
        ),
      this.events(events, 'How it came to be'),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  private trace(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { record } = this.model;
    const t = record.traces[id];
    const { call } = t.edit;
    const work = record.works.find((w) => w.trace === id);
    const size = editWords(record, t.edit);
    return [
      this.header(
        `trace/${id}`,
        cap(t.kind),
        t.left < 0
          ? `made ${t.made}, still kept`
          : `made ${t.made}${t.left > t.made ? `, left ${t.left}` : ''}`,
      ),
      t.text ? h('p', {}, this.sentence(t.text, t.left >= 0 ? t.left : this.model.end)) : null,
      this.facts([
        ['State', `${cap(t.state)}, ${traceAge(t)}`],
        ['Holds', t.kind === 'tomb' && t.person >= 0 && this.link(`person/${t.person}`, t.made)],
        // The dead raised no tomb, and a scar and a field of battle were built by no one.
        t.kind === 'tomb' && ['Raised by', t.realm >= 0 && this.link(`realm/${t.realm}`, t.made)],
        t.kind === 'scar' && [
          'Shard kept by',
          t.realm >= 0 && this.link(`realm/${t.realm}`, t.made),
        ],
        !['tomb', 'scar', 'battlefield'].includes(t.kind) && [
          'Built by',
          [
            t.person >= 0
              ? [
                  this.link(`person/${t.person}`, t.made),
                  t.realm >= 0 || t.culture >= 0 ? ', ' : '',
                ]
              : null,
            // A realm that held a town when it was left did not build it.
            t.realm >= 0 && t.settlement < 0
              ? this.link(`realm/${t.realm}`, t.made)
              : t.culture >= 0
                ? this.link(`culture/${t.culture}`)
                : null,
          ],
        ],
        ['People', t.realm >= 0 && t.culture >= 0 && this.link(`culture/${t.culture}`)],
        ['Last under', t.settlement >= 0 && t.realm >= 0 && this.link(`realm/${t.realm}`, t.left)],
        ['Was', t.settlement >= 0 && this.link(`settlement/${t.settlement}`, t.made)],
        ['Stone', t.stone],
        ['Region', this.link(`region/${t.region}`)],
        ['Made by', t.origin >= 0 && this.brief(t.origin)],
        ['Left by', t.cause >= 0 && t.cause !== t.origin && this.brief(t.cause)],
        ['The work', work && this.link(`work/${work.id}`, t.made)],
        [
          'Asks the ground for',
          [h('code', {}, call), ' ', this.sentence(size, this.model.end, false)],
        ],
      ]),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  private region(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const s = model.snapshot.regions;
    const settlements = [...(settlementsByRegion(record)[id] ?? [])].sort(
      (a, b) => b.peak - a.peak,
    );
    const features = record.features.filter((f) => {
      const g = model.snapshot.features.find((x) => x.id === f.feature);
      return (
        g !== undefined && g.kind !== 'continent' && g.kind !== 'ocean' && g.regions.includes(id)
      );
    });
    const people = [...record.regions.sampleYears].map((year, k) => ({
      year,
      value: record.regions.people[k * model.regions + id],
    }));
    const ground = landscapesOf(model.snapshot, id);
    const t = model.timeline;
    const tribe = record.tribes.find((x) => x.regions.includes(id));
    const below =
      record.regions.under[(record.regions.sampleYears.length - 1) * model.regions + id];
    const share = record.regions.minority[id] >= 0 ? record.regions.minorityShare[id] / 255 : 0;
    const caves = record.caves.filter((c) => c.region === id);
    const beneath = t.beneath(id);
    const terms = record.tenancies
      .flatMap((x) => x.regions.filter((y) => y.region === id).map((y) => ({ ...x, ...y })))
      .sort((a, b) => a.from - b.from)
      .slice(-4);
    return [
      this.header(`region/${id}`, 'Region', `${count(s.area[id])} km² ${groundWords(ground)}`),
      this.live((year) => {
        const at = model.at(year);
        const o = at.owner[id];
        const c = at.culture[id];
        const rot = at.corruption[id];
        return [
          `${about(at.people[id])} people`,
          c >= 0 && at.people[id] >= 1 ? [', ', this.link(`culture/${c}`, year)] : null,
          o >= 0 ? [', in ', this.link(`realm/${o}`, year)] : ', under no realm',
          rot > 0.1
            ? `, ${rot > 0.6 ? 'deep in' : rot > 0.3 ? 'under' : 'at the edge of'} a shard’s corruption`
            : null,
          '.',
        ];
      }),
      this.spark(people, 'People', about, [140, 112, 72]),
      this.facts([
        [
          'Ground',
          `${count(s.height[id])} m above the sea, ${PROVINCES[s.province[id]]}, ${ROCKS[s.stone[id]]}`,
        ],
        ['Magic', model.magicWords(id)],
        ['Climate', climateWords(s.temperature[id], s.rain[id], ground)],
        [
          'Water',
          [
            s.river[id] > 5 ? `a river of ${count(s.river[id])} m³/s` : null,
            s.coast[id] > 0 ? `${s.river[id] > 5 ? ', ' : ''}on the sea` : null,
          ],
        ],
        ['Home of', tribe !== undefined && this.link(`tribe/${tribe.id}`)],
        ['Under the ground', below >= 1 && `about ${about(below)} people live there today`],
        [
          'Beside them',
          share >= 0.02 && [
            this.link(`culture/${record.regions.minority[id]}`),
            `, ${Math.max(1, Math.round(100 * share))} in a hundred today`,
          ],
        ],
        [
          'Beneath the fields',
          beneath.culture >= 0 && [
            this.link(`culture/${beneath.culture}`),
            beneath.owner < 0
              ? ', under no realm'
              : [', under ', this.link(`realm/${beneath.owner}`)],
            beneath.faith < 0 ? null : [', of ', this.link(`faith/${beneath.faith}`)],
          ],
        ],
        [
          'Terms',
          terms.length > 0 &&
            terms.map((x, i) => [
              i > 0 ? h('br') : null,
              this.link(`culture/${x.culture}`, x.from),
              ' with ',
              this.link(`realm/${x.realm}`, x.from),
              `: they ${x.pays}, `,
              this.link(`event/${x.event}`, x.from, this.span(x.from, x.to)),
            ]),
        ],
        [
          'Caves',
          caves.length > 0 &&
            this.names(
              caves.map((c) => `cave/${c.cave}` as EntityRef),
              model.end,
            ),
        ],
        ['Could feed', `${about(record.regions.capacity[id])} people`],
        [
          'Named lands',
          features.length > 0 &&
            this.names(
              features.slice(0, 8).map((f) => `feature/${f.feature}` as EntityRef),
              model.end,
            ),
        ],
      ]),
      this.strip('Who held it', t.owner.changesOf(id), 'realm', (r) => this.hooks.realmColor(r)),
      this.strip('Who lived there', t.culture.changesOf(id), 'culture', (c) =>
        this.hooks.familyColor('cultures', c),
      ),
      this.strip('Who lived beneath the fields', t.below.culture.changesOf(id), 'culture', (c) =>
        this.hooks.familyColor('cultures', c),
      ),
      this.strip('Whose those beneath were', t.below.owner.changesOf(id), 'realm', (r) =>
        this.hooks.realmColor(r),
      ),
      this.strip('What they believed', t.faith.changesOf(id), 'faith', (f) =>
        this.hooks.familyColor('faiths', f),
      ),
      this.deeds(record.deeds.filter((d) => d.region === id)),
      settlements.length > 0 &&
        this.section(
          'Settlements',
          this.list(
            settlements.map((x) => [
              h('span', { class: 'years' }, x.founded),
              this.link(`settlement/${x.id}`),
              h(
                'span',
                { class: 'soft' },
                `, ${x.states.at(-1)?.state === 'ruined' ? `a ruin since ${x.states.at(-1)!.year}` : about(settlementPeopleAt(x, model.end))}, at most ${about(x.peak)}`,
              ),
            ]),
            'settlements',
            6,
          ),
        ),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  private dynasty(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const { record } = model;
    const d = record.dynasties[id];
    const members = record.persons.filter((p) => p.dynasty === id);
    return [
      this.header(`dynasty/${id}`, 'Dynasty', this.span(d.born, d.died)),
      this.facts([
        ['Founder', d.founder >= 0 && this.link(`person/${d.founder}`)],
        [
          'Ruled',
          d.realms.length > 0 &&
            this.names(
              d.realms.map((r) => `realm/${r}` as EntityRef),
              model.end,
            ),
        ],
      ]),
      this.section(
        plural(members.length, 'member'),
        this.list(
          members.map((p) => [
            h('span', { class: 'years' }, this.span(p.born, p.died)),
            this.link(`person/${p.id}`),
          ]),
          'members',
          8,
        ),
      ),
      this.events(events),
    ];
  }

  private eventPage(id: number): HTMLElement[] {
    const { model } = this;
    const e = model.record.events[id];
    if (!e) return [h('p', {}, 'No such event.')];
    const named = e.name !== undefined;
    const outbreak = model.outbreaks.find((o) => o.events.includes(id));
    const deed = e.kind === 'deed' && model.record.deeds.find((d) => d.event === id);
    // Where a realm's loss is the sum of its districts', the districts are told apart from it.
    const total = e.effects.some((x) => isToll(x) && x.ref.startsWith('realm/'));
    const byDistrict = e.effects.filter((x) => total && isToll(x) && x.ref.startsWith('region/'));
    const changed = e.effects.filter((x) => !byDistrict.includes(x));
    return [
      named
        ? this.header(`event/${id}`, cap(eventWord(e)), String(e.year))
        : h(
            'header',
            { class: 'entity' },
            h('p', { class: 'kind' }, cap(eventWord(e))),
            h('h2', {}, `The year ${e.year}`),
          ),
      h('p', { class: 'lead' }, this.sentence(e.text, e.year)),
      this.facts([
        ['For heroes', deed && this.deedLine(deed)],
        ['Where', e.region >= 0 && this.link(`region/${e.region}`, e.year)],
        ['War', e.war !== undefined && this.link(`war/${e.war}`, e.year)],
        [
          'Who',
          e.who.length > 0 &&
            e.who.map((w, i) => [
              i > 0 ? h('br') : null,
              `${cap(w.role)}: `,
              this.link(w.ref, e.year),
            ]),
        ],
        ['Changed', this.effects(e, changed, total)],
        ['By district', this.effects(e, byDistrict, false)],
        [
          'Spread',
          outbreak &&
            outbreak.regions.size > 1 &&
            `${plural(outbreak.regions.size, 'region')}, ${this.span(outbreak.from, outbreak.to)}`,
        ],
      ]),
      ...this.causality(e),
    ];
  }

  /** What became of whom, a line each. */
  private effects(e: HistoryEvent, all: readonly Effect[], inAll: boolean): Child {
    if (all.length === 0) return null;
    const line = (x: Effect): Child => [
      this.link(x.ref, x.year ?? e.year, cap(this.model.name(x.ref, x.year ?? e.year))),
      ` ${effectWords(x)}`,
      inAll && isToll(x) ? ' in all' : '',
      x.year !== undefined && x.year !== e.year
        ? `, ${x.ref.startsWith('region/') ? 'in' : 'from'} ${x.year}`
        : '',
    ];
    return h(
      'ul',
      { class: 'forms' },
      all.slice(0, 14).map((x) => h('li', {}, line(x))),
      all.length > 14 ? h('li', { class: 'soft' }, `and ${all.length - 14} more`) : null,
    );
  }

  /** A deed as a link, with whom it would suit. */
  private deedLine(d: Deed): Child {
    return [
      this.link(`deed/${d.id}`, d.year, cap(this.model.name(`deed/${d.id}`))),
      h('span', { class: 'soft' }, `, ${deedLevels(d)}`),
    ];
  }
  private deeds(all: readonly Deed[]): HTMLElement | null {
    const free = all.filter((d) => d.claimants.length === 0);
    if (free.length === 0) return null;
    return this.section(
      'Deeds nobody has claimed',
      this.list(
        free.map((d) => [h('span', { class: 'years' }, d.year), this.deedLine(d)]),
        'deeds',
        6,
      ),
    );
  }

  private deed(id: number): HTMLElement[] {
    const d = this.model.record.deeds[id];
    return [
      h(
        'header',
        { class: 'entity' },
        h('p', { class: 'kind' }, 'A deed nobody has claimed'),
        h('h2', {}, cap(this.plain(d.what, d.year))),
      ),
      this.facts([
        ['When', String(d.year)],
        ['Where', this.link(`region/${d.region}`, d.year)],
        ['Remembered by', d.realm >= 0 && this.link(`realm/${d.realm}`, d.year)],
        ['Faction', d.faction >= 0 && this.link(`faction/${d.faction}`)],
        ['Fit for', `${deedLevels(d)}, a company of ${d.company}`],
        ['Did not come back', d.fallen > 0 && String(d.fallen)],
        ['Claimed by', d.claimants.length > 0 ? d.claimants.join(', ') : 'no one'],
      ]),
      this.events([this.model.record.events[d.event]]),
    ];
  }

  /** What a settlement has under the ground. */
  private below(s: Settlement): [string, Child][] {
    const ruined = s.states[s.states.length - 1].state === 'ruined';
    const names = ['first', ...s.digs.slice(1).map((d) => `${d.levels}${ordinal(d.levels)}`)];
    return [
      ['Under the ground', `${plural(s.levels, 'level')}, the lowest ${count(s.depth)} m down`],
      ['Cave', s.cave >= 0 && this.link(`cave/${s.cave}`)],
      ['Over the ground', !ruined && s.above > 0 && `about ${about(s.above)} of its people`],
      [
        'Dug',
        s.digs.length > 1 &&
          h(
            'ul',
            { class: 'forms' },
            s.digs.map((d, k) =>
              h('li', {}, h('span', { class: 'year' }, d.year), `${names[k]} level`),
            ),
          ),
      ],
    ];
  }

  /** Which floors of a hall are lost today, and what its ways in are like. */
  private troubles(x: HallHistory): [string, Child][] {
    const { record } = this.model;
    const { levels } = record.settlements[x.settlement];
    const lost = Array.from({ length: levels }, (_, k) =>
      x.floors.findLast((f) => f.level === k + 1),
    ).filter((f) => f !== undefined && f.state !== 'open');
    return [
      [
        'Lost levels',
        lost.length > 0 &&
          h(
            'ul',
            { class: 'forms' },
            lost.map((f) =>
              h(
                'li',
                {},
                `the ${f!.level}${ordinal(f!.level)} ${FLOOR_WORDS[f!.state]} since `,
                this.link(`event/${f!.event}`, f!.year, String(f!.year)),
              ),
            ),
          ),
      ],
      [
        'Ways in',
        h(
          'ul',
          { class: 'forms' },
          x.gates.map((g) => {
            const now = g.states[g.states.length - 1];
            const road = g.road === undefined ? undefined : record.deepRoads[g.road];
            return h(
              'li',
              {},
              g.kind === 'gate' ? 'the gate' : `a ${g.kind}`,
              g.cave === undefined
                ? null
                : record.caves.some((c) => c.cave === g.cave)
                  ? [' through ', this.link(`cave/${g.cave}`)]
                  : ' through a cave',
              road && [
                ' to ',
                this.link(`settlement/${road.ends.find((e) => e !== x.settlement)!}`),
              ],
              `, ${now.state}`,
              now.by === undefined ? null : [' by ', this.link(now.by, now.year)],
              ' ',
              this.link(`event/${now.event}`, now.year, `since ${now.year}`),
            );
          }),
        ),
      ],
    ];
  }

  /** How a hall fell, each time, what was left in it, and what has lived there since. */
  private falls(x: HallHistory): HTMLElement {
    return this.section(
      x.falls.length === 1 ? 'Its fall' : `It fell ${x.falls.length} times`,
      ...x.falls.map((f) =>
        this.facts([
          ['Fell', this.brief(f.event)],
          ['By', FALL_WORDS[f.cause]],
          ['Foretold', f.signs.length > 0 && f.signs.map((e, i) => [i > 0 ? h('br') : null, this.brief(e)])], // prettier-ignore
          ['Lost', `${count(f.dead)} dead, ${count(f.fled)} fled`],
          [
            'Left there',
            f.left.map((l, i) => [
              i > 0 ? h('br') : null,
              this.sentence(l.what, f.year, false),
              h('span', { class: 'soft' }, ` on the ${l.level}${ordinal(l.level)} level`),
            ]),
          ],
          [
            'Held by',
            f.holders.length > 0 &&
              f.holders.map((o, i) => [
                i > 0 ? h('br') : null,
                `${o.words}, on level${o.levels[0] === o.levels[1] ? ` ${o.levels[0]}` : `s ${o.levels[0]} to ${o.levels[1]}`}, `,
                this.link(`event/${o.event}`, o.from, this.span(o.from, o.to)),
                o.by === undefined ? null : [', until ', this.link(o.by, o.to)],
              ]),
          ],
          ['Lived in again', f.again >= 0 && String(f.again)],
        ]),
      ),
    );
  }

  private cave(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const c = model.cave(id);
    const s = model.snapshot.caves;
    if (!c) return [h('p', {}, 'Nothing is written of this.')];
    return [
      this.header(`cave/${id}`, cap(CAVE_KINDS[s.kind[id]]), `named ${c.names[0].year}`),
      this.facts([
        ['Rock', ROCKS[s.rock[id]]],
        ['Passages', `about ${about(s.length[id])} m on ${plural(s.levels[id], 'level')}`],
        ['Region', this.link(`region/${c.region}`)],
        [
          'Today',
          c.uses[c.uses.length - 1].to < 0
            ? USE_WORDS[c.uses[c.uses.length - 1].use]
            : 'Nobody uses it.',
        ],
      ]),
      this.section(
        'What it was for',
        this.list(
          c.uses.map((u) => [
            h('span', { class: 'years' }, `${u.from}–${u.to < 0 ? 'today' : u.to}`),
            cap(USE_WORDS[u.use]),
            u.by ? [', ', this.link(u.by, u.from)] : u.being ? `, of ${u.being}` : null,
          ]),
          'uses',
        ),
      ),
      this.events(events),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  /** A great work: who began it and why, what it cost, how far it came, and what came of it. */
  private work(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { record, end } = this.model;
    const w = record.works[id];
    const began = record.events[w.begunEvent];
    const own = new Set([w.begunEvent, w.finishedEvent, w.endedEvent]);
    const after = events.filter((e) => !own.has(e.id));
    const later = record.works.find((x) => x.after === id);
    const tall: Readonly<Record<WorkKind, string>> = {
      canal: 'deep',
      dam: 'high',
      wall: 'high',
      mound: 'high',
      causeway: 'high',
      terraces: 'high, step by step',
      drain: 'deep',
    };
    const long =
      w.line.length > 0
        ? `${(w.length / 1000).toFixed(1)} km long, `
        : w.kind === 'dam'
          ? ''
          : `${count(2 * w.length)} m across, `;
    const last = w.ended >= 0 ? w.ended : end;
    return [
      this.header(
        `work/${id}`,
        cap(WORK_WORDS[w.kind]),
        `begun ${w.begun}${w.finished >= 0 ? `, done ${w.finished}` : ''}${w.ended >= 0 ? `, ${w.fate === 'failed' ? 'lost' : 'given up'} ${w.ended}` : ''}`,
      ),
      this.facts([
        [
          'Begun by',
          [
            this.link(`person/${w.builders[0].person}`, w.begun),
            ', ',
            this.link(`realm/${w.realm}`, w.begun),
          ],
        ],
        [
          'Gone on with by',
          w.builders.length > 1 &&
            this.list(
              w.builders
                .slice(1)
                .map((b) => [
                  h('span', { class: 'years' }, b.from),
                  this.link(`person/${b.person}`, b.from),
                ]),
              'builders',
            ),
        ],
        ['For', w.person >= 0 && this.link(`person/${w.person}`, w.begun)],
        ['Size', `${long}${w.height} m ${tall[w.kind]}`],
        [
          'Price',
          `${count(w.done)} years of labor by up to ${plural(w.hands, 'person', 'people')} at a time, ${w.dead === 0 ? 'and no deaths' : `and ${plural(w.dead, 'death')}`}`,
        ],
        [
          'Progress',
          w.finished >= 0
            ? `done in ${plural(w.finished - w.begun, 'year')}`
            : `${Math.floor((100 * w.done) / w.need)}% after ${plural(last - w.begun, 'year')}`,
        ],
        ['Today', FATE_WORDS[w.fate]],
        ['Took up', w.after >= 0 && this.link(`work/${w.after}`, w.begun)],
        ['Taken up by', later && this.link(`work/${later.id}`, later.begun)],
        ['Region', this.link(`region/${w.region}`, w.begun)],
        ['On the ground', w.trace >= 0 && this.link(`trace/${w.trace}`)],
      ]),
      this.section(
        'Why',
        this.list(
          began.because.map((c) => this.sentence(causeText(record, c), w.begun)),
          'why',
        ),
      ),
      this.events(
        events.filter((e) => own.has(e.id)),
        'Its story',
      ),
      after.length > 0 ? this.events(after, 'What came of it') : null,
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }

  private feature(id: number, events: HistoryEvent[]): HTMLElement[] {
    const { model } = this;
    const f = model.snapshot.features.find((x) => x.id === id);
    const names = model.record.features.find((x) => x.feature === id)?.names ?? [];
    return [
      this.header(
        `feature/${id}`,
        cap(f?.wonder ?? f?.kind ?? 'land'),
        names.length > 0 ? `named ${names[0].year}` : '',
      ),
      this.facts([
        ['Highest point', f && f.height > 0 && `${count(f.height)} m`],
        ['Regions', f && plural(f.regions.length, 'region')],
        [
          'Names',
          names.length > 1 &&
            h(
              'ul',
              { class: 'forms' },
              names.map((n) =>
                h(
                  'li',
                  {},
                  h('span', { class: 'year' }, n.year),
                  cap(model.record.names[n.name].text),
                  ` “${model.record.names[n.name].translation}”`,
                ),
              ),
            ),
        ],
      ]),
      events.length > 0 ? this.events(events) : null,
    ].filter((x): x is HTMLElement => x instanceof HTMLElement);
  }
}

const USE_WORDS: Readonly<Record<CaveUse, string>> = {
  home: 'a home',
  shrine: 'a shrine',
  refuge: 'a refuge',
  burial: 'a place for the dead',
  lair: 'a lair',
};
/** Where a settlement stands, to stand after "It still stands, ". */
export const standsWhere = (kind: PlaceKind): string =>
  kind === 'open ground'
    ? 'on open ground'
    : kind === 'mountain hall'
      ? 'inside its mountain'
      : kind === 'low hill'
        ? 'under its hill'
        : kind === 'cave'
          ? 'in its cave'
          : `by its ${kind}`;

/** People lost, to be summed over districts. */
const isToll = (x: Effect): boolean => x.what === 'lost' && x.text === 'people';
const sentenceEnd = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
