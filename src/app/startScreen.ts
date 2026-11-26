/**
 * The start screen: a panel over the world map with the seed, a Generate button, the
 * generation's status line, the time of day and the weather for the walk, and the
 * "Walk here" button that lights once a spot on the map has been clicked. The screen
 * only reports choices; the app acts.
 */
import './app.css';
import { presetName, WEATHER_PRESETS } from '../world/weather/presets';
import type { WeatherPreset } from '../world/weather/presets';

export interface StartOptions {
  /** Local solar time at the chosen spot (hours). */
  timeOfDay: number;
  weather: WeatherPreset;
}

export interface StartScreenEvents {
  /** Generate the world of this seed. */
  generate(seed: string): void;
  /** Walk from the spot last clicked on the map. */
  walk(): void;
  weatherChanged(preset: WeatherPreset): void;
}

export class StartScreen {
  readonly el: HTMLDivElement;
  readonly options: StartOptions = { timeOfDay: 10, weather: 'fair' };
  private readonly seedInput: HTMLInputElement;
  private readonly status: HTMLDivElement;
  private readonly spotLine: HTMLDivElement;
  private readonly walkButton: HTMLButtonElement;
  private readonly todLabel: HTMLSpanElement;

  constructor(events: StartScreenEvents, seed: string, parent: HTMLElement = document.body) {
    const el = (this.el = document.createElement('div'));
    el.className = 'wg-panel wg-start';
    el.innerHTML = `
      <h1>Wanderglobe</h1>
      <div class="wg-note">A procedural globe. Generate a world, click a spot on the map, and walk.</div>
      <div class="wg-row">
        <label>Seed <input type="text" class="wg-seed" size="14" spellcheck="false"></label>
        <button class="wg-generate">Generate</button>
      </div>
      <div class="wg-status wg-note"></div>
      <h2>Walk</h2>
      <div class="wg-row">
        <label>Time of day <input type="range" class="wg-tod" min="0" max="24" step="0.25"> <span class="wg-tod-label"></span></label>
      </div>
      <div class="wg-row"><label>Weather <select class="wg-weather"></select></label></div>
      <div class="wg-spot wg-note">Click the map to choose where to start.</div>
      <div class="wg-row"><button class="wg-primary wg-walk" disabled>Walk here</button></div>
      <div class="wg-note">Walking: <b>W A S D</b> move, mouse looks (click to capture, Esc frees), <b>Shift</b> runs.
      <b>V</b> toggles the free camera (R/F climb and descend, Q/E turn), <b>M</b> returns to the map.</div>`;
    const q = <T extends Element>(s: string) => el.querySelector(s) as T;
    this.seedInput = q<HTMLInputElement>('.wg-seed');
    this.seedInput.value = seed;
    this.status = q<HTMLDivElement>('.wg-status');
    this.spotLine = q<HTMLDivElement>('.wg-spot');
    this.walkButton = q<HTMLButtonElement>('.wg-walk');
    this.todLabel = q<HTMLSpanElement>('.wg-tod-label');
    const generate = () => events.generate(this.seedInput.value.trim() || '1');
    q<HTMLButtonElement>('.wg-generate').addEventListener('click', generate);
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
    const weather = q<HTMLSelectElement>('.wg-weather');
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
    parent.appendChild(el);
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
