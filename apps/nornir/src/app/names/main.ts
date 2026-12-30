/**
 * The names' viewer (`names.html`; P-053, Section 6): the languages of a simulated history, how their
 * words changed, and what any name means and why it was given.
 *
 * The page's address is the view: `seed` (the history's), `language`, `word` (a concept), `type` and
 * `name` (a name's number). `<html data-ready="true">` says that everything is drawn.
 */
import { raceName } from '../../history/record/kinds';
import type { HistoryRecord } from '../../history/record/types';
import type { ConceptId, Language, Name, NameType } from '../../naming/types';
import { cap, count, h, svg } from '../history/dom';
import type { Child } from '../history/dom';
import { applyTheme, openHistory } from '../history/open';
import { themeOf } from '../history/palette';
import {
  conceptsOf, findNames, follow, lettersOf, ownLaws, refusals, sampleOf, storyOf, treeOf, typesOf, wordNow,
} from './model'; // prettier-ignore
import './style.css';

const root = document.getElementById('names')!;
const darkMode = window.matchMedia('(prefers-color-scheme: dark)');
darkMode.addEventListener('change', () => applyTheme(themeOf(darkMode.matches)));

const span = (l: Language): string => `${l.born} to ${l.died < 0 ? 'today' : l.died}`;
const SUFFIX: Readonly<Record<string, string>> = {
  place: 'a place',
  water: 'a water',
  people: 'a people',
  dynasty: 'a house',
  genitive: 'whose',
  female: 'women',
  male: 'men',
};

function open(record: HistoryRecord, params: URLSearchParams): void {
  const tree = treeOf(record);
  const concepts = conceptsOf(record);
  const one = <T>(all: readonly T[], wanted: T | undefined, or: T): T =>
    wanted !== undefined && all.includes(wanted) ? wanted : or;
  let language = one(
    record.languages.map((l) => l.id),
    params.has('language') ? Number(params.get('language')) : undefined,
    record.names[0].language,
  );
  let word: ConceptId = one(
    concepts.map((c) => c.id),
    (params.get('word') ?? undefined) as ConceptId | undefined,
    'river',
  );
  let type = (params.get('type') ?? 'settlement') as NameType;
  let name = params.has('name') ? record.names[Number(params.get('name'))] : undefined;
  let page = 0;

  const hosts = {
    tree: h('div', { class: 'tree' }),
    card: h('div', {}),
    word: h('div', {}),
    names: h('div', {}),
    filter: h('div', {}),
  };
  const label = (l: Language): string => l.label;

  const pick = (
    next: Partial<{ language: number; word: ConceptId; type: NameType; name: Name }>,
  ): void => {
    if (next.language !== undefined && next.language !== language)
      [language, page, name] = [next.language, 0, undefined];
    if (next.type !== undefined) [type, page, name] = [next.type, 0, undefined];
    word = next.word ?? word;
    name = next.name ?? name;
    draw();
  };
  const chooser = (what: string): HTMLElement =>
    h(
      'label',
      {},
      `${what} `,
      h(
        'select',
        {
          onchange: (e: Event) => pick({ language: Number((e.target as HTMLSelectElement).value) }),
        },
        tree.map(({ language: l, depth }) =>
          h(
            'option',
            { value: l.id, selected: l.id === language },
            `${'– '.repeat(depth)}${label(l)}`,
          ),
        ),
      ),
    );

  /** Years to the right, one line to a language, a dot for each law. */
  function drawTree(): void {
    const [width, left, right, row] = [Math.max(300, hosts.tree.clientWidth), 8, 12, 40];
    const x = (year: number): number =>
      left +
      ((width - left - right) * (year - record.startYear)) / (record.endYear - record.startYear);
    const rowOf = new Map(tree.map(({ language: l }, i) => [l.id, 38 + i * row]));
    const height = 38 + tree.length * row;
    const marks: Child[] = [];
    for (let year = record.startYear; year <= record.endYear; year += 500)
      marks.push(
        svg('line', { class: 'grid', x1: x(year), x2: x(year), y1: 14, y2: height - 12 }),
        svg('text', { class: 'tick', x: x(year), y: 10, 'text-anchor': year === record.startYear ? 'start' : year === record.endYear ? 'end' : 'middle' }, year),
      ); // prettier-ignore
    for (const { language: l } of tree) {
      const y = rowOf.get(l.id)!;
      const end = x(l.died < 0 ? record.endYear : l.died);
      const chosen = l.id === language;
      marks.push(
        l.parent >= 0 && svg('line', { class: 'split', x1: x(l.born), x2: x(l.born), y1: rowOf.get(l.parent)!, y2: y }),
        svg('line', { class: `life${chosen ? ' chosen' : ''}`, x1: x(l.born), x2: end, y1: y, y2: y }),
        ownLaws(l).map((law) =>
          svg('circle', { class: 'law', cx: x(law.year), cy: y, r: 4 }, svg('title', {}, `${law.year}: ${law.text}`)),
        ),
        l.died >= 0 && svg('line', { class: 'end', x1: end, x2: end, y1: y - 6, y2: y + 6 }),
        svg('text', { class: `label${chosen ? ' chosen' : ''}`, x: Math.min(x(l.born) + 2, width - 130), y: y - 8 }, `${label(l)}, ${l.palette}`),
        svg('rect', { class: 'hit', x: 0, y: y - 24, width, height: row, tabindex: 0, role: 'button', 'aria-label': `Show ${label(l)}`,
          onclick: () => pick({ language: l.id }),
          onkeydown: (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick({ language: l.id })) },
          svg('title', {}, `${label(l)}, ${span(l)}: ${ownLaws(l).map((q) => `${q.year} ${q.text}`).join('; ')}`)),
      ); // prettier-ignore
    }
    hosts.tree.replaceChildren(
      svg('svg', { width, height, viewBox: `0 0 ${width} ${height}` }, marks),
    );
  }

  function drawCard(): void {
    const l = record.languages[language];
    const x = record.lexicons[language];
    const speakers = record.cultures.filter((c) => c.language === language);
    const laws = ownLaws(l);
    const facts: [string, Child][] = [
      ['Spoken', span(l)],
      ['By', speakers.map((c) => `${record.names[c.name].text} (${raceName(c.people, c.base)})`).join(', ')],
      ['Parted from', l.parent >= 0 && `${label(record.languages[l.parent])} in ${l.born}`],
      ['Sound', x.note],
      ['Leaves out', x.exclusions],
      ['Letters', lettersOf(record, language).join(' ')],
      ['Compounds', x.modifierFirst ? 'the modifier first, as in “Oldford”' : 'the head first, as in “Ford Old”'],
      ['Suffixes', Object.entries(x.suffixes).map(([k, v]) => `${SUFFIX[k] ?? k} -${v.join(', -')}`).join('; ')],
      ['Sound laws', laws.length > 0 && h('ol', { class: 'years' }, laws.map((q) => h('li', {}, h('span', { class: 'year' }, q.year), cap(q.text))))],
    ]; // prettier-ignore
    hosts.card.replaceChildren(
      chooser('Language'),
      h('dl', {}, facts.filter(([, v]) => v).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('details', {}, h('summary', {}, `All ${x.words.length} words`),
        h('ul', { class: 'words' }, concepts.map((c) =>
          h('li', {}, h('button', { type: 'button', onclick: () => pick({ word: c.id }) }, h('i', {}, wordNow(record, c.id, language)), ` ${c.noun}`))))),
    ); // prettier-ignore
  }

  function drawWord(): void {
    const steps = follow(record, word, language);
    hosts.word.replaceChildren(
      h('label', {}, 'Word ', h('select', { onchange: (e: Event) => pick({ word: (e.target as HTMLSelectElement).value as ConceptId }) },
        concepts.map((c) => h('option', { value: c.id, selected: c.id === word }, c.noun)))),
      h('h3', {}, `Down to ${label(record.languages[language])}`),
      h('ol', { class: 'years steps' }, steps.map((s, i) =>
        h('li', {}, h('span', { class: 'year' }, s.year), h('i', {}, s.text),
          h('span', { class: 'soft' }, i === 0 ? ` in ${label(record.languages[s.language])}` : ` ${s.law || 'took another word'}${steps[i - 1].language === s.language ? '' : `, in ${label(record.languages[s.language])}`}`)))),
      h('h3', {}, 'In every language, as last spoken'),
      h('table', {}, h('tbody', {}, tree.map(({ language: l, depth }) =>
        h('tr', { class: l.id === language ? 'chosen' : null },
          h('td', { style: `padding-left:${depth * 14}px` }, h('button', { type: 'button', class: 'plain', onclick: () => pick({ language: l.id }) }, label(l))),
          h('td', {}, h('i', {}, wordNow(record, word, l.id))), h('td', { class: 'soft' }, l.palette))))),
    ); // prettier-ignore
  }

  const story = (n: Name): HTMLElement =>
    h('div', { class: 'story' }, h('h3', {}, cap(n.text)),
      h('dl', {}, storyOf(record, n).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))); // prettier-ignore
  const listed = (all: readonly Name[]): HTMLElement =>
    h('ul', { class: 'names' }, all.map((n) =>
      h('li', {}, h('button', { type: 'button', class: 'plain', 'aria-expanded': n === name, onclick: () => ((name = name === n ? undefined : n), draw()) },
        h('i', {}, n.text), h('span', { class: 'soft' }, ` ${n.translation}`)), n === name && story(n)))); // prettier-ignore

  let query = '';
  const found = h('div', {});
  const search = h('input', {
    type: 'search',
    placeholder: 'Find any name',
    'aria-label': 'Find any name',
    oninput: (e: Event) => {
      query = (e.target as HTMLInputElement).value;
      drawFound();
    },
  });
  function drawFound(): void {
    const all = findNames(record, query);
    found.replaceChildren(
      ...(query.trim() === '' ? [] : all.length > 0 ? [listed(all)] : [h('p', { class: 'soft' }, 'No such name.')]),
    ); // prettier-ignore
  }

  function drawNames(): void {
    const types = typesOf(record, language);
    if (!types.some(([t]) => t === type)) type = types[0]?.[0] ?? 'person';
    const total = types.find(([t]) => t === type)?.[1] ?? 0;
    const shown = sampleOf(record, language, type, 50, page);
    if (name && name.language === language && name.type === type && !shown.includes(name))
      shown.unshift(name);
    hosts.names.replaceChildren(
      search, found, chooser('Language'), ' ',
      h('label', {}, 'Of ', h('select', { onchange: (e: Event) => pick({ type: (e.target as HTMLSelectElement).value as NameType }) },
        types.map(([t, n]) => h('option', { value: t, selected: t === type }, `${t} (${count(n)})`)))),
      types.length > 0 ? listed(shown) : h('p', { class: 'soft' }, 'Spoken before the history begins: no name of the record is in it.'),
      ...(total > 50 ? [h('button', { type: 'button', onclick: () => (page++, (name = undefined), draw()) }, 'Fifty others')] : []),
    ); // prettier-ignore
  }

  function drawFilter(): void {
    const { why, total } = refusals(record);
    hosts.filter.replaceChildren(
      h('div', { class: 'wide' }, h('table', { class: 'numbers' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Language'), h('th', {}, 'draws'), why.map((w) => h('th', {}, w)))),
        h('tbody', {}, tree.map(({ language: l }) => {
          const x = record.lexicons[l.id];
          return h('tr', {}, h('th', {}, label(l)), h('td', {}, count(x.draws)), why.map((w) => h('td', {}, count(x.refused[w] ?? 0))));
        })),
        h('tfoot', {}, h('tr', {}, h('th', {}, 'All'), h('td', {}, count(record.lexicons.reduce((s, x) => s + x.draws, 0))), why.map((w) => h('td', {}, count(total.get(w)!)))))))
    ); // prettier-ignore
  }

  function draw(): void {
    drawTree();
    drawCard();
    drawWord();
    drawNames();
    drawFound();
    const q = new URLSearchParams();
    if (params.has('seed')) q.set('seed', params.get('seed')!);
    q.set('language', String(language));
    q.set('word', word);
    q.set('type', type);
    if (name) q.set('name', String(name.id));
    history.replaceState(null, '', `?${q}`);
  }

  if (name) [language, type] = [name.language, name.type];
  const section = (title: string, note: string, host: HTMLElement): HTMLElement =>
    h('section', {}, h('h2', {}, title), h('p', { class: 'soft' }, note), host);
  root.append(
    h(
      'main',
      {},
      h('header', {}, h('h1', {}, 'The names of the world'),
        h('p', { class: 'soft' }, `${count(record.names.length)} names in ${record.languages.length} languages, over ${count(record.endYear)} years.`),
        h('form', {}, h('label', {}, 'Seed of the history ', h('input', { name: 'seed', value: record.seed, size: 8, autocapitalize: 'off' })), ' ', h('button', {}, 'Open'), ' ',
          h('a', { href: `history.html?seed=${encodeURIComponent(record.seed)}` }, 'its history'))),
      section('The languages', 'A line is a language, a branch a people that parted, a dot a sound law. Pick one.', hosts.tree),
      section('One language', 'What it sounds like and how it changed.', hosts.card),
      section('One word', 'From the first ancestor to today, and beside its kin.', hosts.word),
      section('Names', 'Pick a name to see what it means and why it was given.', hosts.names),
      section('What the filter refused', 'Draws by the list or rule that turned them down. A name is drawn again until one passes; “kept” counts old names that a law would have spoiled.', hosts.filter),
    ),
  ); // prettier-ignore
  draw();
  drawFilter();
  let width = hosts.tree.clientWidth;
  new ResizeObserver(() => {
    if (hosts.tree.clientWidth !== width) {
      width = hosts.tree.clientWidth;
      drawTree();
    }
  }).observe(hosts.tree);
  document.title = `The names of the world, seed ${record.seed}: Nornir`;
  requestAnimationFrame(() => (document.documentElement.dataset.ready = 'true'));
}

async function boot(): Promise<void> {
  applyTheme(themeOf(darkMode.matches));
  const params = new URLSearchParams(location.search);
  const seed = params.get('seed') || undefined;
  const { record } = await openHistory(root, seed, 'The names of the world');
  open(record, params);
}

boot().catch((error: unknown) => {
  console.error(error);
  root.replaceChildren(
    h('div', { class: 'loading', role: 'alert' }, h('h1', {}, 'The names could not be read'),
      h('p', {}, error instanceof Error ? error.message : String(error))),
  ); // prettier-ignore
});
