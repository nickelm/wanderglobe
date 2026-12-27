/**
 * The history viewer (`history.html`): a simulated history of the world on a map, with a timeline
 * to drag through it and a panel that tells the story of whatever is picked.
 *
 * The page's address is the view: `seed` (the history's, the world's own by default), `year`,
 * `layer` (realms, cultures, faiths, people, corruption, factions, land), `select` (`realm/3`),
 * `at` (latitude, longitude and zoom, where the map was moved) and `marks` (the marks shown,
 * where they were changed). `<html data-ready="true">` says that everything is drawn.
 */
import { splitRef } from '../../history/chronicle/prose';
import type { EntityKind, EntityRef, HistoryRecord } from '../../history/record/types';
import { decodeSnapshot } from '../../history/snapshot/format';
import type { HistorySnapshot } from '../../history/snapshot/format';
import type { HistoryAnswer, HistoryAsk } from '../../workers/history.worker';
import { cap, h } from './dom';
import { Legend } from './legend';
import { MapView, MARKS } from './mapView';
import type { MarkKind, Shown, Under } from './mapView';
import { LAYERS, Model } from './model';
import type { Layer } from './model';
import { css, themeOf } from './palette';
import type { Theme } from './palette';
import { Panel } from './panel';
import { latLonOf } from './projection';
import { SearchBox } from './search';
import './style.css';
import { TimelineView } from './timelineView';

const LAYER_NAMES: Record<Layer, string> = {
  realms: 'Realms',
  cultures: 'Peoples',
  faiths: 'Faiths',
  people: 'Population',
  corruption: 'Corruption',
  schools: 'Magic',
  factions: 'Factions',
  land: 'Land',
};
const LAYER_HINTS: Record<Layer, string> = {
  realms: 'Who rules',
  cultures: 'Who lives there',
  faiths: 'What they believe',
  people: 'How many live there',
  corruption: 'What the shards have done to the land',
  schools: 'Which school of magic is strong where, today',
  factions: 'The factions of the present day',
  land: 'The bare ground',
};
/** Years a second. */
const SPEEDS = [10, 25, 50, 100, 200];
const DEFAULT_SHOWN: Shown = {
  names: true,
  places: true,
  ruins: false,
  shards: true,
  wars: true,
  sickness: true,
  traces: false,
};

const root = document.getElementById('history')!;
const darkMode = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(t: Theme): void {
  const style = document.documentElement.style;
  for (const [name, color] of Object.entries(t))
    if (Array.isArray(color)) style.setProperty(`--${name}`, css(color as Theme['ink']));
}

/** The record from the worker, with a word on how far it has come. */
function simulate(
  snapshot: Readonly<HistorySnapshot>,
  seed: string | undefined,
  progress: (fraction: number, year: number) => void,
): Promise<HistoryRecord> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/history.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (e: MessageEvent<HistoryAnswer>) => {
      const a = e.data;
      if (a.kind === 'progress') return progress(a.fraction, a.year);
      worker.terminate();
      if (a.kind === 'error') reject(new Error(a.message));
      else resolve(a.record);
    };
    worker.onerror = (e) => reject(new Error(e.message || 'The history worker did not start.'));
    worker.postMessage({ snapshot, seed } satisfies HistoryAsk);
  });
}

async function boot(): Promise<void> {
  applyTheme(themeOf(darkMode.matches));
  const params = new URLSearchParams(location.search);
  const seed = params.get('seed') ?? undefined;
  const bar = h('progress', { max: 1, value: 0, 'aria-label': 'Simulating' });
  const line = h('p', {}, 'Reading the world …');
  root.append(
    h(
      'div',
      { class: 'loading', role: 'status' },
      h('h1', {}, 'A history of the world'),
      bar,
      line,
    ),
  );
  const response = await fetch(`${import.meta.env.BASE_URL}history/snapshot-1983.json`);
  if (!response.ok) throw new Error(`The world's snapshot did not load (${response.status}).`);
  const snapshot = decodeSnapshot(await response.text());
  line.textContent = 'The years go by …';
  const record = await simulate(snapshot, seed, (fraction, year) => {
    bar.value = fraction;
    line.textContent = `The year ${year}`;
  });
  root.replaceChildren();
  open(new Model(snapshot, record), params);
}

function open(model: Model, params: URLSearchParams): void {
  let theme = themeOf(darkMode.matches);
  const inRange = (y: number): number => Math.max(model.start, Math.min(model.end, Math.round(y)));
  const exists = (ref: string | null): ref is EntityRef =>
    ref !== null && /^[a-z]+\/\d+$/.test(ref) && model.chronicle.exists(ref as EntityRef);

  const asked = Number(params.get('year') ?? NaN);
  let year = Number.isFinite(asked) ? inRange(asked) : model.end;
  let layer: Layer = LAYERS.find((l) => l === params.get('layer')) ?? 'realms';
  const wanted = params.get('select');
  let selection: EntityRef | null = exists(wanted) ? wanted : null;
  const shown: Shown = { ...DEFAULT_SHOWN };
  const marks = params.get('marks');
  if (marks !== null) for (const m of MARKS) shown[m] = marks.split(',').includes(m);
  /** Selections, and where in them the reader stands. */
  const trail: (EntityRef | null)[] = [selection];
  let stand = 0;

  // ---- The page ----

  const mapHost = h('div', { class: 'map' });
  const panelHost = h('aside', { class: 'panel', 'aria-label': 'What the chronicle says' });
  const timelineHost = h('div', {
    class: 'tracks',
    role: 'slider',
    tabindex: 0,
    'aria-label': 'Year',
    'aria-valuemin': model.start,
    'aria-valuemax': model.end,
  });
  const tip = h('div', { class: 'tip', role: 'tooltip', hidden: true });

  const layerButtons = LAYERS.map((l, i) =>
    h(
      'button',
      {
        type: 'button',
        role: 'radio',
        title: `${LAYER_HINTS[l]} (${i + 1})`,
        onclick: () => setLayer(l),
      },
      LAYER_NAMES[l],
    ),
  );
  const yearField = h('input', {
    type: 'number',
    class: 'year-field',
    'aria-label': 'Year',
    min: model.start,
    max: model.end,
    onchange: () => setYear(Number(yearField.value)),
  });
  const play = h('button', { type: 'button', class: 'play', onclick: () => setPlaying(!playing) });
  const speed = h(
    'select',
    { 'aria-label': 'Speed', title: 'Speed' },
    SPEEDS.map((s) => h('option', { value: s, selected: s === 50 }, `${s} years/s`)),
  );
  const step = (by: number): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: `step${Math.abs(by) === 1 ? ' fine' : ''}`,
        title: `${by > 0 ? 'Forward' : 'Back'} ${Math.abs(by)} ${Math.abs(by) === 1 ? 'year' : 'years'}`,
        'aria-label': `${by > 0 ? 'Forward' : 'Back'} ${Math.abs(by)}`,
        onclick: () => setYear(year + by),
      },
      by > 0 ? `+${by}` : `−${-by}`,
    );
  const wholeButton = h(
    'button',
    {
      type: 'button',
      class: 'text',
      onclick: () => {
        timeline.showYears(model.start, model.end);
        refreshWhole();
      },
    },
    'All years',
  );
  const zoomTime = (f: number, sign: string, label: string): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: 'icon',
        'aria-label': label,
        title: `${label} (or the wheel on the timeline)`,
        onclick: () => {
          timeline.zoom(f);
          refreshWhole();
        },
      },
      sign,
    );
  const search = new SearchBox(model, (ref) => {
    select(ref);
    const at = model.placeOf(ref, year);
    if (at) map.center(at, Math.max(map.zoom, 1), covered());
  });

  root.append(
    h(
      'div',
      { class: 'app' },
      h(
        'header',
        { class: 'top' },
        h(
          'h1',
          {},
          'A history of the world',
          h('span', { class: 'soft' }, ` seed ${model.record.seed}`),
        ),
        h(
          'div',
          { class: 'layers', role: 'radiogroup', 'aria-label': 'What the map shows' },
          layerButtons,
        ),
        search.element,
      ),
      mapHost,
      panelHost,
      h(
        'footer',
        { class: 'time' },
        h(
          'div',
          { class: 'controls' },
          h('div', { class: 'group' }, step(-100), step(-10), step(-1)),
          play,
          yearField,
          h('div', { class: 'group' }, step(1), step(10), step(100)),
          speed,
          h(
            'div',
            { class: 'group right' },
            zoomTime(1 / 1.6, '−', 'Show more years'),
            zoomTime(1.6, '+', 'Show fewer years'),
            wholeButton,
          ),
        ),
        timelineHost,
      ),
      tip,
    ),
  );

  // ---- The parts ----

  const map = new MapView(mapHost, model, theme, shown, {
    pick,
    hover: (under) => hover(under),
    moved: () => {
      home.hidden = map.isHome;
      writeAddress();
    },
  });
  const home = h(
    'button',
    { type: 'button', class: 'text', hidden: true, onclick: () => map.goHome() },
    'Whole world',
  );
  mapHost.append(
    h(
      'div',
      { class: 'zoom' },
      home,
      h(
        'button',
        {
          type: 'button',
          class: 'icon',
          'aria-label': 'Nearer',
          title: 'Nearer',
          onclick: () => map.zoomBy(1.6),
        },
        '+',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'icon',
          'aria-label': 'Farther',
          title: 'Farther',
          onclick: () => map.zoomBy(1 / 1.6),
        },
        '−',
      ),
    ),
  );
  const legend = new Legend(model, map, shown, {
    toggle: (mark: MarkKind, on: boolean) => {
      shown[mark] = on;
      map.setShown(shown);
      writeAddress();
    },
    select: (ref) => select(ref),
  });
  mapHost.append(legend.element);

  const timeline = new TimelineView(timelineHost, model, theme, {
    year: setYear,
    select: (ref) => select(ref),
    tip: (text, x, y) => showTip(text, x, y, true),
  });
  const panel = new Panel(panelHost, model, {
    select: (ref) => select(ref),
    goTo: (y) => setYear(y),
    show: (ref) => {
      const at = model.placeOf(ref, year);
      // What spreads over lands is seen from farther off than a place.
      const wide = ['realm', 'faction', 'culture', 'faith'].includes(splitRef(ref)[0]);
      if (at) map.center(at, Math.max(map.zoom, wide ? 1.6 : 3));
      sheet(false);
    },
    hover: (ref) => map.setHover(ref),
    back: () => walk(-1),
    forward: () => walk(1),
    frame: (a, b) => {
      timeline.showYears(a, b);
      refreshWhole();
    },
    realmColor: (id) => map.realmColor(model.at(year), id),
    familyColor: (l, id) => map.families(l)[id],
    dark: () => theme.dark,
    href: (ref) => address(ref),
  });

  // ---- State ----

  function address(ref: EntityRef | null): string {
    const q = new URLSearchParams();
    if (params.has('seed')) q.set('seed', params.get('seed')!);
    q.set('year', String(year));
    if (layer !== 'realms') q.set('layer', layer);
    if (ref) q.set('select', ref);
    if (!map.isHome) {
      const [lat, lon] = latLonOf(map.view.c);
      q.set('at', `${lat.toFixed(1)},${lon.toFixed(1)},${map.zoom.toFixed(2)}`);
    }
    if (MARKS.some((m) => shown[m] !== DEFAULT_SHOWN[m]))
      q.set('marks', MARKS.filter((m) => shown[m]).join(','));
    // A reference reads better unescaped, and a query may hold it so.
    return `?${q.toString().replaceAll('%2F', '/').replaceAll('%2C', ',')}`;
  }
  let writing = 0;
  function writeAddress(): void {
    window.clearTimeout(writing);
    writing = window.setTimeout(() => history.replaceState(null, '', address(selection)), 200);
  }

  let frame = 0;
  function setYear(to: number): void {
    if (!Number.isFinite(to)) return;
    const next = inRange(to);
    if (next === year) {
      yearField.value = String(year);
      return;
    }
    year = next;
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      drawYear();
    });
  }
  function drawYear(): void {
    map.setYear(year);
    timeline.setYear(year);
    legend.setYear(year);
    panel.setYear(year);
    if (document.activeElement !== yearField || playing) yearField.value = String(year);
    refreshWhole();
    writeAddress();
  }
  function refreshWhole(): void {
    wholeButton.hidden = timeline.isWhole;
  }

  function setLayer(to: Layer): void {
    layer = to;
    layerButtons.forEach((b, i) => {
      const on = LAYERS[i] === to;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    layerButtons[LAYERS.indexOf(to)].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    map.setLayer(to);
    legend.setLayer(to);
    writeAddress();
  }

  function select(ref: EntityRef | null, here = -1): void {
    if (ref !== trail[stand]) {
      trail.splice(stand + 1);
      trail.push(ref);
      stand = trail.length - 1;
    }
    present(here);
    if (ref) sheet(true);
  }
  function present(here = -1): void {
    selection = trail[stand];
    map.setHover(null);
    map.setSelection(selection);
    timeline.setSelection(selection);
    panel.show(selection, year, stand > 0, stand < trail.length - 1, here);
    writeAddress();
  }
  function walk(by: number): void {
    const to = stand + by;
    if (to < 0 || to >= trail.length) return;
    stand = to;
    present();
  }

  /** What a place on the map belongs to, in the layer shown. */
  function holder(region: number): EntityRef | null {
    const s = model.at(year);
    const of = (kind: EntityKind, id: number): EntityRef | null =>
      id >= 0 ? `${kind}/${id}` : null;
    switch (layer) {
      case 'realms':
        return of('realm', s.owner[region]);
      case 'cultures':
        return s.people[region] >= 1 ? of('culture', s.culture[region]) : null;
      case 'faiths':
        return s.people[region] >= 1 ? of('faith', s.faith[region]) : null;
      case 'factions':
        return of('faction', model.factionOf[region]) ?? of('tribe', model.tribeOf[region]);
      default:
        return null;
    }
  }
  /** A click: the mark under it; else the land's holder; on the holder already picked, the region. */
  function pick(under: Under): void {
    showTip(null);
    if (under.ref) return select(under.ref);
    if (under.region < 0) return select(null);
    const top = holder(under.region);
    const region: EntityRef = `region/${under.region}`;
    if (top && top !== selection) select(top, under.region);
    else select(region);
  }

  function hover(under: Under | null): void {
    const canvas = mapHost.querySelector<HTMLElement>('.map-marks')!;
    if (!under || (!under.ref && under.region < 0)) {
      map.setHover(null);
      showTip(null);
      canvas.style.cursor = '';
      return;
    }
    const top = under.ref ?? holder(under.region) ?? (`region/${under.region}` as EntityRef);
    canvas.style.cursor = 'pointer';
    map.setHover(top === selection ? null : top);
    const box = mapHost.getBoundingClientRect();
    showTip(
      legend.describe(top, under.region, year, top === selection),
      box.left + under.x,
      box.top + under.y,
    );
  }

  function showTip(text: string | null, x = 0, y = 0, above = false): void {
    tip.hidden = !text;
    if (!text) return;
    const [first, ...rest] = text.split('\n');
    tip.replaceChildren(h('b', {}, first), ...rest.map((t) => h('span', {}, t)));
    const w = tip.offsetWidth;
    const hgt = tip.offsetHeight;
    const left = Math.max(6, Math.min(window.innerWidth - w - 6, above ? x - w / 2 : x + 14));
    const under = above ? y - hgt - 6 : y + 16;
    tip.style.left = `${left}px`;
    tip.style.top = `${under + hgt > window.innerHeight - 6 ? y - hgt - 12 : Math.max(6, under)}px`;
  }

  // ---- Time that runs ----

  let playing = false;
  let last = 0;
  let exact = 0;
  function setPlaying(on: boolean): void {
    playing = on;
    play.replaceChildren(icon(on));
    play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    play.title = `${on ? 'Pause' : 'Play'} (space)`;
    if (!on) return;
    if (year >= model.end) setYear(model.start);
    exact = year >= model.end ? model.start : year;
    last = performance.now();
    const run = (now: number): void => {
      if (!playing) return;
      // A hand on the timeline goes before the clock.
      if (Math.abs(exact - year) > 1.5) exact = year;
      exact += (Math.min(100, now - last) / 1000) * Number(speed.value);
      last = now;
      setYear(exact);
      if (exact >= model.end) return setPlaying(false);
      requestAnimationFrame(run);
    };
    requestAnimationFrame(run);
  }
  function icon(pause: boolean): SVGElement {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(s.namespaceURI, 'path');
    p.setAttribute('d', pause ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M4 2l10 6-10 6z');
    s.append(p);
    return s as SVGElement;
  }

  // ---- The phone's sheet ----

  const narrow = window.matchMedia('(max-width: 760px)');
  function sheet(up: boolean): void {
    if (narrow.matches) panelHost.classList.toggle('up', up);
  }
  /** Height of the map that the sheet stands over. */
  function covered(): number {
    if (!narrow.matches || !panelHost.classList.contains('up')) return 0;
    const map = mapHost.getBoundingClientRect();
    return Math.max(0, map.bottom - panelHost.getBoundingClientRect().top);
  }
  const panelBar = panelHost.querySelector('.panel-bar')!;
  let grabbed: number | null = null;
  panelBar.addEventListener('pointerdown', (e) => (grabbed = (e as PointerEvent).clientY));
  panelBar.addEventListener('pointerup', (e) => {
    if (grabbed === null || (e.target as Element).closest('button')) return;
    const by = (e as PointerEvent).clientY - grabbed;
    grabbed = null;
    if (narrow.matches) panelHost.classList.toggle('up', Math.abs(by) < 8 ? undefined : by < 0);
  });

  // ---- Keys ----

  window.addEventListener('keydown', (e) => {
    const on = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (on.matches('input, select, textarea')) {
      if (e.key === 'Escape') on.blur();
      return;
    }
    const inRadio = on.getAttribute('role') === 'radio';
    const by = e.shiftKey ? 100 : 10;
    const act: Record<string, (() => void) | undefined> = {
      ArrowLeft: () => (inRadio ? turnLayer(-1) : setYear(year - by)),
      ArrowRight: () => (inRadio ? turnLayer(1) : setYear(year + by)),
      ',': () => setYear(year - 1),
      '.': () => setYear(year + 1),
      PageDown: on.closest('.panel') ? undefined : () => setYear(year - 100),
      PageUp: on.closest('.panel') ? undefined : () => setYear(year + 100),
      Home: on.closest('.panel') ? undefined : () => setYear(model.start),
      End: on.closest('.panel') ? undefined : () => setYear(model.end),
      ' ': on.matches('button, a, summary') ? undefined : () => setPlaying(!playing),
      '/': () => search.focus(),
      '[': () => walk(-1),
      ']': () => walk(1),
      Escape: () => (selection ? select(null) : undefined),
    };
    const digit = Number(e.key);
    const run =
      digit >= 1 && digit <= LAYERS.length ? () => setLayer(LAYERS[digit - 1]) : act[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  });
  function turnLayer(by: number): void {
    const next = (LAYERS.indexOf(layer) + by + LAYERS.length) % LAYERS.length;
    setLayer(LAYERS[next]);
    layerButtons[next].focus();
  }

  // ---- Size and light ----

  const fit = (): void => {
    timeline.layout(timelineHost.clientWidth, timelineHost.clientWidth < 700);
    // The phone's sheet stands on the timeline.
    const foot = timelineHost.parentElement!.offsetHeight;
    root.style.setProperty('--time-height', `${foot}px`);
    map.resize();
  };
  new ResizeObserver(fit).observe(mapHost);
  // Names keep clear of the key and the buttons.
  const cover = new ResizeObserver(() => {
    const box = mapHost.getBoundingClientRect();
    map.setCovered(
      [...mapHost.querySelectorAll('.legend, .zoom')].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
      }),
    );
  });
  for (const e of mapHost.querySelectorAll('.legend, .zoom')) cover.observe(e);
  cover.observe(mapHost);
  darkMode.addEventListener('change', () => {
    theme = themeOf(darkMode.matches);
    applyTheme(theme);
    map.setTheme(theme);
    timeline.setTheme(theme);
    legend.refresh();
    present();
  });

  setPlaying(false);
  map.setYear(year);
  fit();
  setLayer(layer);
  const at = (params.get('at') ?? '').split(',').map(Number);
  if (at.length === 3 && at.every(Number.isFinite)) map.look(at[0], at[1], at[2]);
  present();
  drawYear();
  if (selection) sheet(true);

  // For the page's tests: the parts, by name.
  Object.assign(window, {
    historyViewer: {
      model,
      map,
      timeline,
      setYear,
      select,
      setLayer,
      get year() {
        return year;
      },
      get selection() {
        return selection;
      },
    },
  });
  document.title = `${cap('a history of the world')}, seed ${model.record.seed}: Nornir`;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => (document.documentElement.dataset.ready = 'true')),
  );
}

boot().catch((error: unknown) => {
  console.error(error);
  root.replaceChildren(
    h(
      'div',
      { class: 'loading', role: 'alert' },
      h('h1', {}, 'The chronicle could not be read'),
      h('p', {}, error instanceof Error ? error.message : String(error)),
    ),
  );
});
