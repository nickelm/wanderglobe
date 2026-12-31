/**
 * The start screen: a panel over the world map with the seed, a Generate button, the
 * generation's status line, the time of day and the weather for the walk, the
 * "Walk here" button that lights once a spot on the map has been clicked, the world's places
 * (the sightseeing registry, `places.ts`) to start the walk at instead, and the saves: a list
 * to load or delete from, and a name and a Save button for the walk in progress.
 * Above them stand the realms a hero can begin in (`levels/`, P-089). The screen only reports choices;
 * the app acts.
 */
import './app.css';
import { presetName, WEATHER_PRESETS } from '@nickelm/wanderglobe/weather';
import type { Place } from '@nickelm/wanderglobe/dev';
import { PlaceList } from './placesPanel';
import type { WeatherPreset } from '@nickelm/wanderglobe/weather';

export interface StartOptions {
  /** Local solar time at the chosen spot (hours). */
  timeOfDay: number;
  weather: WeatherPreset;
  /** Whether a world's own history settles it (P-059), or the engine. */
  history: boolean;
}

/** A save as the list shows it. */
export interface SaveSummary {
  id: string;
  name: string;
  /** The second line: seed, place, time saved. */
  detail: string;
  /** Written by another generator: the world may differ under it. */
  stale: boolean;
  /** Why it cannot be loaded (a newer build's format, say), shown in place of the detail. */
  problem?: string;
}

export interface StartScreenEvents {
  /** Generate the world of this seed. */
  generate(seed: string): void;
  /** The seed is about to be changed: another world may be asked for. */
  seedTouched(): void;
  /** Walk from the spot last clicked on the map. */
  walk(): void;
  /** Someone turns to the list of places. */
  placesOpened(): void;
  /** Walk from in front of a place, facing it. */
  walkAt(place: Place): void;
  weatherChanged(preset: WeatherPreset): void;
  /** Change the character, or make the first one. */
  character(): void;
  /** Save the walk in progress under this name. */
  save(name: string): void;
  /** Load a save: its world, then the walk where it stood. */
  load(id: string): void;
  /** Delete a save (the screen has asked twice). */
  remove(id: string): void;
}

/** How long a Delete button waits for its second click (ms). */
const CONFIRM_MS = 3000;

export class StartScreen {
  readonly el: HTMLDivElement;
  /** The challenge's box: its lines and its button are its own (`challenge/`). */
  readonly offer: HTMLDivElement;
  /** The realms to begin in (`levels/`). */
  readonly realms: HTMLDivElement;
  readonly options: StartOptions = { timeOfDay: 10, weather: 'live', history: true };
  private readonly seedInput: HTMLInputElement;
  private readonly status: HTMLDivElement;
  private readonly historyBox: HTMLInputElement;
  private readonly spotLine: HTMLDivElement;
  private readonly walkButton: HTMLButtonElement;
  private readonly todLabel: HTMLSpanElement;
  private readonly saveList: HTMLDivElement;
  private readonly saveName: HTMLInputElement;
  private readonly saveButton: HTMLButtonElement;
  private readonly saveNote: HTMLDivElement;
  private readonly weatherSelect: HTMLSelectElement;
  private readonly places: PlaceList;

  /** `touch`: the list of places opens on the review places, as in the touch menu's panel. */
  constructor(
    events: StartScreenEvents,
    seed: string,
    touch = false,
    parent: HTMLElement = document.body,
  ) {
    const el = (this.el = document.createElement('div'));
    el.className = 'wg-panel wg-start';
    el.innerHTML = `
      <h1>Nornir</h1>
      <div class="wg-note">A world made from a seed. Generate one, choose a realm, and walk.</div>
      <div class="wg-row">
        <label>Seed <input type="text" class="wg-seed" size="14" spellcheck="false"></label>
        <button class="wg-generate">Generate</button>
      </div>
      <div class="wg-row"><label><input type="checkbox" class="wg-history" checked> Towns, roads and names from the world's own history</label></div>
      <div class="wg-status wg-note"></div>
      <h2>Begin here</h2>
      <div class="wg-begin"></div>
      <h2>Character</h2>
      <div class="wg-row">
        <div class="wg-character wg-save-text"></div>
        <button class="wg-character-change"></button>
      </div>
      <h2>Hour and weather</h2>
      <div class="wg-row">
        <label>Time of day <input type="range" class="wg-tod" min="0" max="24" step="0.25"> <span class="wg-tod-label"></span></label>
      </div>
      <div class="wg-row"><label>Weather <select class="wg-weather"></select></label></div>
      <h2>Challenge</h2>
      <div class="wg-offer"></div>
      <h2>Walk elsewhere</h2>
      <div class="wg-spot wg-note">Click the map to choose where to start.</div>
      <div class="wg-row"><button class="wg-primary wg-walk" disabled>Walk here</button></div>
      <div class="wg-note">Or start at a place: the walk begins in front of it, facing it.</div>
      <div class="wg-start-places"></div>
      <h2>Saves</h2>
      <div class="wg-saves"></div>
      <div class="wg-row">
        <label>Name <input type="text" class="wg-save-name" size="18" maxlength="60" spellcheck="false"></label>
        <button class="wg-save" disabled>Save</button>
      </div>
      <div class="wg-save-note wg-note">Walk first: a save keeps where you stand. <b>Ctrl S</b> saves while walking.</div>
      <div class="wg-note">Walking: <b>W A S D</b> move, mouse looks (click to capture, Esc frees), <b>Shift</b> runs.
      <b>V</b> toggles the free camera (R/F climb and descend, Q/E turn), <b>C</b> changes your character, <b>M</b> returns to the map.</div>`;
    const q = <T extends Element>(s: string) => el.querySelector(s) as T;
    this.offer = q<HTMLDivElement>('.wg-offer');
    this.realms = q<HTMLDivElement>('.wg-begin');
    this.seedInput = q<HTMLInputElement>('.wg-seed');
    this.seedInput.value = seed;
    this.status = q<HTMLDivElement>('.wg-status');
    this.historyBox = q<HTMLInputElement>('.wg-history');
    this.historyBox.addEventListener('change', () => {
      this.options.history = this.historyBox.checked;
    });
    this.spotLine = q<HTMLDivElement>('.wg-spot');
    this.walkButton = q<HTMLButtonElement>('.wg-walk');
    this.todLabel = q<HTMLSpanElement>('.wg-tod-label');
    this.saveList = q<HTMLDivElement>('.wg-saves');
    this.saveName = q<HTMLInputElement>('.wg-save-name');
    this.saveButton = q<HTMLButtonElement>('.wg-save');
    this.saveNote = q<HTMLDivElement>('.wg-save-note');
    const save = () => {
      if (!this.saveButton.disabled) events.save(this.saveName.value.trim());
    };
    this.saveButton.addEventListener('click', save);
    this.saveName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') save();
    });
    this.events = events;
    this.characterLine = q<HTMLDivElement>('.wg-character');
    this.characterButton = q<HTMLButtonElement>('.wg-character-change');
    this.characterButton.addEventListener('click', () => events.character());
    this.setCharacter(null);
    this.setSaves([]);
    const generate = () => events.generate(this.seedInput.value.trim() || '1');
    q<HTMLButtonElement>('.wg-generate').addEventListener('click', generate);
    this.seedInput.addEventListener('focus', () => events.seedTouched());
    this.seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') generate();
    });
    const tod = q<HTMLInputElement>('.wg-tod');
    tod.value = String(this.options.timeOfDay);
    const showTod = () => (this.todLabel.textContent = hourText(this.options.timeOfDay));
    tod.addEventListener('input', () => {
      this.options.timeOfDay = Number(tod.value);
      showTod();
    });
    showTod();
    const weather = (this.weatherSelect = q<HTMLSelectElement>('.wg-weather'));
    for (const p of WEATHER_PRESETS) {
      const o = document.createElement('option');
      o.value = p;
      o.textContent = presetName(p);
      weather.appendChild(o);
    }
    weather.value = this.options.weather;
    weather.addEventListener('change', () => {
      this.options.weather = weather.value as WeatherPreset;
      events.weatherChanged(this.options.weather);
    });
    this.walkButton.addEventListener('click', () => events.walk());
    this.places = new PlaceList(
      (p) => events.walkAt(p),
      touch ? 'review' : 'all',
      () => events.placesOpened(),
    );
    q<HTMLDivElement>('.wg-start-places').appendChild(this.places.el);
    parent.appendChild(el);
  }

  private readonly events: StartScreenEvents;
  private readonly characterLine: HTMLDivElement;
  private readonly characterButton: HTMLButtonElement;

  /** Who walks: a name and a people in words, or null before the player has made anyone. */
  setCharacter(who: string | null): void {
    this.characterLine.textContent = who ?? 'You make one before the first walk.';
    this.characterLine.classList.toggle('wg-note', who === null);
    this.characterButton.textContent = who === null ? 'Make one now' : 'Change';
  }

  /** The world's places to start at (empty until its roads are aligned). */
  setPlaces(places: readonly Place[], elsewhere: () => [number, boolean, string]): void {
    this.places.setElsewhere(...elsewhere());
    this.places.setPlaces(places);
  }

  /** Ticks or clears the history's box, as the world on screen has it. */
  setHistory(on: boolean): void {
    this.options.history = this.historyBox.checked = on;
  }

  /** Fills the list of saves, newest first. */
  setSaves(saves: readonly SaveSummary[]): void {
    this.saveList.replaceChildren();
    if (saves.length === 0) {
      const none = document.createElement('div');
      none.className = 'wg-note';
      none.textContent = 'No saves yet.';
      this.saveList.appendChild(none);
      return;
    }
    for (const s of saves) {
      const row = document.createElement('div');
      row.className = 'wg-save-row';
      const text = document.createElement('div');
      text.className = 'wg-save-text';
      const name = document.createElement('div');
      name.textContent = s.name;
      const detail = document.createElement('div');
      detail.className = 'wg-note';
      detail.textContent = s.problem
        ? s.problem
        : s.stale
          ? `${s.detail} · older generator, the world may differ`
          : s.detail;
      text.append(name, detail);
      const load = document.createElement('button');
      load.textContent = 'Load';
      load.addEventListener('click', () => this.events.load(s.id));
      const del = document.createElement('button');
      del.textContent = 'Delete';
      let armed = 0;
      del.addEventListener('click', () => {
        if (armed) {
          clearTimeout(armed);
          this.events.remove(s.id);
          return;
        }
        del.textContent = 'Delete?';
        armed = window.setTimeout(() => {
          armed = 0;
          del.textContent = 'Delete';
        }, CONFIRM_MS);
      });
      row.append(text, load, del);
      this.saveList.appendChild(row);
    }
  }

  /**
   * Whether the walk in progress can be saved: `where` describes it (the Save button
   * lights), null when there is no walk yet. `name` fills the name field when it is empty
   * or still holds the last suggestion.
   */
  setSaveable(where: string | null, name?: string): void {
    this.saveButton.disabled = where === null;
    this.saveNote.textContent =
      where ?? 'Walk first: a save keeps where you stand. Ctrl S saves while walking.';
    if (
      name !== undefined &&
      (this.saveName.value === '' || this.saveName.value === this.suggested)
    )
      this.saveName.value = name;
    if (name !== undefined) this.suggested = name;
  }

  private suggested = '';

  /** Shows and keeps a weather preset (a loaded save's); the app applies it on the walk. */
  setWeather(preset: WeatherPreset): void {
    this.options.weather = preset;
    this.weatherSelect.value = preset;
  }

  get seed(): string {
    return this.seedInput.value.trim() || '1';
  }

  set seed(s: string) {
    this.seedInput.value = s;
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  /** The spot clicked on the map (degrees), or null; the Walk button follows it and the world's readiness. */
  setSpot(spot: { lat: number; lon: number } | null, ready: boolean): void {
    this.spotLine.textContent = spot
      ? `${Math.abs(spot.lat).toFixed(2)}° ${spot.lat < 0 ? 'S' : 'N'}, ${Math.abs(spot.lon).toFixed(2)}° ${spot.lon < 0 ? 'W' : 'E'}${ready ? '' : ' (the terrain must finish first)'}`
      : 'Click the map to choose where to start.';
    this.walkButton.disabled = !(spot && ready);
  }

  set visible(on: boolean) {
    this.el.hidden = !on;
  }

  get visible(): boolean {
    return !this.el.hidden;
  }
}

function hourText(h: number): string {
  const hh = Math.floor(h) % 24;
  const mm = Math.round((h - Math.floor(h)) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
