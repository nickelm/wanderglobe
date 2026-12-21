/**
 * The places list (the sightseeing registry, `places.ts`): a filter by kind and a scrollable
 * list of the places by name, each with its kind and its line, clicking one picks it. The
 * world view shows it in a panel of its own (`PlacesPanel`, L toggles it), whose pick jumps
 * the free camera there, with Nearest and Next for the kind filtered; the start screen holds
 * one whose pick starts the walk there. Panels follow the visual style's Panels.
 */
import './app.css';
import { PLACE_KINDS, PLACE_LABELS } from '@nickelm/wanderglobe/internal/dev/places';
import type { Place, PlaceKind } from '@nickelm/wanderglobe/internal/dev/places';

/** The filter's value: a kind, or every kind. */
export type PlaceFilter = PlaceKind | 'all';

export class PlaceList {
  readonly el: HTMLDivElement;
  private readonly filter: HTMLSelectElement;
  private readonly list: HTMLDivElement;
  private places: readonly Place[] = [];
  private selected: Place | null = null;

  constructor(private readonly onPick: (p: Place) => void) {
    const el = (this.el = document.createElement('div'));
    el.className = 'wg-place-list';
    this.filter = document.createElement('select');
    this.filter.className = 'wg-place-filter';
    this.filter.addEventListener('change', () => this.fill());
    this.list = document.createElement('div');
    this.list.className = 'wg-place-rows';
    el.append(this.filter, this.list);
    this.setPlaces([]);
  }

  /** The kind filtered (every kind: 'all'). */
  get kind(): PlaceFilter {
    return (this.filter.value || 'all') as PlaceFilter;
  }

  /** Fills the filter with the kinds present and their counts, and the list. */
  setPlaces(places: readonly Place[]): void {
    this.places = places;
    const was = this.filter.value;
    this.filter.replaceChildren();
    const option = (value: string, text: string) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      this.filter.appendChild(o);
    };
    option('all', `All places (${places.length})`);
    for (const k of PLACE_KINDS) {
      const n = places.filter((p) => p.kind === k).length;
      if (n > 0) option(k, `${PLACE_LABELS[k]}s (${n})`);
    }
    if ([...this.filter.options].some((o) => o.value === was)) this.filter.value = was;
    this.fill();
  }

  /** Marks a place as the one picked (amber), scrolling it into view. */
  select(p: Place | null): void {
    this.selected = p;
    for (const row of this.list.children) {
      const on = (row as HTMLElement & { place?: Place }).place === p;
      row.classList.toggle('wg-selected', on);
      if (on) (row as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    }
  }

  private fill(): void {
    this.list.replaceChildren();
    const kind = this.kind;
    const shown = this.places.filter((p) => kind === 'all' || p.kind === kind);
    if (shown.length === 0) {
      const none = document.createElement('div');
      none.className = 'wg-note';
      none.textContent = 'No places yet: they come with the world and its roads.';
      this.list.appendChild(none);
      return;
    }
    for (const p of shown) {
      const row = document.createElement('button') as HTMLButtonElement & { place?: Place };
      row.className = 'wg-place-row';
      row.place = p;
      const name = document.createElement('span');
      name.className = 'wg-place-name';
      name.textContent = p.label;
      const line = document.createElement('span');
      line.className = 'wg-note';
      line.textContent = `${PLACE_LABELS[p.kind]} · ${p.description}`;
      row.append(name, line);
      row.addEventListener('click', () => {
        this.select(p);
        this.onPick(p);
      });
      if (p === this.selected) row.classList.add('wg-selected');
      this.list.appendChild(row);
    }
  }
}

export interface PlacesPanelEvents {
  /** Jump the free camera to a place. */
  pick(p: Place): void;
  /** Jump to the place of a kind nearest the camera, or the next of it. */
  nearest(kind: PlaceFilter): void;
  next(kind: PlaceFilter): void;
}

/** The world view's places panel: the list, Nearest and Next; hidden until toggled. */
export class PlacesPanel {
  readonly el: HTMLDivElement;
  readonly list: PlaceList;

  constructor(events: PlacesPanelEvents, parent: HTMLElement = document.body) {
    const el = (this.el = document.createElement('div'));
    el.className = 'wg-panel wg-places';
    el.hidden = true;
    const title = document.createElement('h2');
    title.textContent = 'Places';
    this.list = new PlaceList((p) => events.pick(p));
    const row = document.createElement('div');
    row.className = 'wg-row';
    const button = (text: string, act: () => void) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.addEventListener('click', () => {
        act();
        b.blur();
      });
      row.appendChild(b);
    };
    button('Nearest', () => events.nearest(this.list.kind));
    button('Next', () => events.next(this.list.kind));
    button('Close', () => (el.hidden = true));
    const note = document.createElement('div');
    note.className = 'wg-note';
    note.textContent = 'Click a place to fly there. L shows and hides this list.';
    el.append(title, this.list.el, row, note);
    parent.appendChild(el);
  }

  toggle(): void {
    this.el.hidden = !this.el.hidden;
  }

  setPlaces(places: readonly Place[]): void {
    this.list.setPlaces(places);
  }
}
