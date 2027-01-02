/** The hour and the weather (P-084, WP-2.291c): a small window of two lines, hidden at first. */
import { el, Slot, textOf, titleOf } from './dom';
import { iconPicture } from './icons';
import type { IconId } from './icons';
import type { SkyView } from './view';

const AIR: Readonly<Record<SkyView['air'], IconId>> = {
  clear: 'sun',
  clouds: 'clouds',
  overcast: 'clouds',
  fog: 'fog',
  rain: 'cloud',
  snow: 'snow',
  storm: 'storm',
  dust: 'fog',
};

const two = (n: number): string => String(n).padStart(2, '0');
/** `14:20` of an hour from 0 to 24. */
export function clockWords(hour: number): string {
  const minutes = Math.floor(hour * 60 + 1e-6) % (24 * 60);
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

export class SkyPanel {
  readonly el = el('ni-back ni-sky');
  private readonly hour: Slot<string>;
  private readonly date: Slot<string>;
  private readonly icon: Slot<IconId>;
  private readonly words: Slot<string>;
  private readonly warmth: Slot<string>;
  private readonly wind: Slot<string>;
  private readonly told: Slot<string>;
  private readonly blows: Slot<number | null>;

  constructor() {
    const [hour, date, icon, words, warmth, wind] = [
      'ni-sky-hour',
      'ni-sky-date',
      'ni-sky-icon',
      'ni-sky-words',
      'ni-sky-warmth',
      'ni-sky-wind-words',
    ].map((c) => el(c, 'span'));
    // An arrow as on a chart of winds: the way the air goes, north up.
    const arrow = el('ni-sky-arrow', 'span', iconPicture('windArrow', { size: 15 }));
    const blows = el('ni-sky-wind', 'span', arrow, wind);
    this.el.append(
      el('ni-sky-line', 'div', icon, hour, date),
      el('ni-sky-line', 'div', warmth, words, blows),
    );
    this.hour = textOf(hour);
    this.date = textOf(date);
    this.icon = new Slot((id) => icon.replaceChildren(iconPicture(id, { size: 18 })));
    this.words = textOf(words);
    this.warmth = textOf(warmth);
    this.wind = textOf(wind);
    this.told = titleOf(blows);
    this.blows = new Slot((to) => {
      arrow.hidden = to === null;
      if (to !== null) arrow.style.transform = `rotate(${to}deg)`;
    });
  }

  show(s: SkyView | null): void {
    this.el.classList.toggle('ni-unknown', s === null);
    if (!s) return;
    this.hour.set(clockWords(s.hour));
    this.date.set(s.date);
    this.icon.set(s.night && s.air === 'clear' ? 'moon' : AIR[s.air]);
    this.words.set(s.words);
    this.warmth.set(`${Math.round(s.warmth)} °C`);
    this.wind.set(s.wind.words);
    this.told.set(s.wind.told);
    this.blows.set(s.wind.to === null ? null : Math.round((s.wind.to * 18) / Math.PI) * 10);
  }
}
