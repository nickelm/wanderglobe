/**
 * The timeline: a few small tracks over one axis of years, and the hand that picks the year. The
 * lower canvas holds the tracks and changes with the selection and the zoom, the upper one the
 * hand and the pointer, so that dragging the year redraws next to nothing.
 */
import { splitRef } from '../../history/chronicle/prose';
import type { EntityRef, HistoryEvent } from '../../history/record/types';
import { SANS, SERIF } from './mapView';
import { splitName } from './labels';
import type { Model } from './model';
import { contrast, css, realmFill } from './palette';
import type { Rgb, Theme } from './palette';
import { lanes, TimeScale } from './scale';

export interface TimelineHooks {
  year(year: number): void;
  select(ref: EntityRef): void;
  tip(text: string | null, x: number, y: number): void;
}

interface Track {
  id: 'chosen' | 'ages' | 'land' | 'wars' | 'plagues' | 'falls' | 'schisms' | 'axis';
  label: string;
  top: number;
  height: number;
}
interface Mark {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  ref: EntityRef;
  tip: string;
}

/** A realm that ever held this share of the regions has a band of its own; the rest share a gray one. */
const BAND_SHARE = 0.012;
const LANE = 5;

type Ctx = CanvasRenderingContext2D;

export class TimelineView {
  private readonly tracksCanvas: HTMLCanvasElement;
  private readonly handCanvas: HTMLCanvasElement;
  private tracks: Track[] = [];
  private scale: TimeScale;
  private width = 0;
  private height = 0;
  private marks: Mark[] = [];
  private selection: EntityRef | null = null;
  private year = 0;
  private chosenLabel = { text: '', strong: false };
  private pointer: { x: number; y: number } | null = null;
  /** Stacked land: per sample year and band, the share below its lower edge. */
  private readonly bands: { realm: number; share: Float32Array }[] = [];
  private readonly warLane: number[];
  private readonly laneCount: number;
  private readonly sampleYears: number[];

  constructor(
    readonly element: HTMLElement,
    private readonly model: Model,
    private theme: Theme,
    private readonly hooks: TimelineHooks,
  ) {
    const canvas = (): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.setAttribute('aria-hidden', 'true');
      element.append(c);
      return c;
    };
    this.tracksCanvas = canvas();
    this.handCanvas = canvas();
    this.scale = new TimeScale(model.start, model.end, 0, 100);

    const { record } = model;
    this.sampleYears = [...record.regions.sampleYears];
    const at = new Map(this.sampleYears.map((y, i) => [y, i]));
    const rest = new Float32Array(this.sampleYears.length);
    for (const r of record.realms) {
      const share =
        r.peakRegions >= BAND_SHARE * model.regions
          ? new Float32Array(this.sampleYears.length)
          : rest;
      for (const s of r.samples) {
        const i = at.get(s.year);
        if (i !== undefined) share[i] += s.regions / model.regions;
      }
      if (share !== rest) this.bands.push({ realm: r.id, share });
    }
    this.bands.push({ realm: -1, share: rest });

    const byTime = record.wars
      .map((w) => ({
        id: w.id,
        start: w.start,
        end: Math.max(w.start + 6, w.end < 0 ? model.end : w.end),
      }))
      .sort((p, q) => p.start - q.start || p.id - q.id);
    this.warLane = [];
    lanes(byTime, 3, 6).forEach((lane, k) => (this.warLane[byTime[k].id] = lane));
    this.laneCount = Math.max(1, ...this.warLane.map((l) => l + 1));
    this.listen();
  }

  get domain(): [number, number] {
    return [this.scale.from, this.scale.to];
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.draw();
  }
  setSelection(ref: EntityRef | null): void {
    this.selection = ref;
    this.draw();
  }
  setYear(year: number): void {
    this.year = year;
    const shown = this.scale.showing(year, this.model.start, this.model.end);
    if (shown !== this.scale) {
      this.scale = shown;
      this.draw();
    } else this.drawHand();
    this.element.setAttribute('aria-valuenow', String(year));
    this.element.setAttribute('aria-valuetext', `Year ${year}`);
  }
  showYears(from: number, to: number): void {
    const { start, end } = this.model;
    const pad = Math.max(10, (to - from) * 0.12);
    const a = Math.max(start, from - pad);
    const b = Math.min(end, Math.max(a + 20, to + pad));
    this.scale = new TimeScale(a, b, this.scale.left, this.scale.right);
    this.draw();
  }
  zoom(factor: number, about = this.year): void {
    this.scale = this.scale.zoomed(factor, about, this.model.start, this.model.end);
    this.draw();
  }
  get isWhole(): boolean {
    return this.scale.from <= this.model.start && this.scale.to >= this.model.end;
  }

  /** Lays the tracks out for a width and gives the height they need. */
  layout(width: number, compact: boolean): number {
    this.width = width;
    const left = compact ? 12 : 104;
    this.scale = new TimeScale(this.scale.from, this.scale.to, left, width - (compact ? 12 : 20));
    const rows: [Track['id'], string, number][] = compact
      ? [
          ['chosen', '', 13],
          ['ages', 'Ages', 15],
          ['land', 'Land held', 40],
          ['wars', 'Wars', this.laneCount * 3 + 3],
          ['axis', '', 18],
        ]
      : [
          ['chosen', '', 14],
          ['ages', 'Ages', 17],
          ['land', 'Land held', 72],
          ['wars', 'Wars', this.laneCount * LANE + 4],
          ['plagues', 'Plagues', 11],
          ['falls', 'Realms fall', 11],
          ['schisms', 'Schisms', 11],
          ['axis', '', 19],
        ];
    let y = 2;
    this.tracks = rows.map(([id, label, height]) => {
      const t = { id, label, top: y, height };
      y += height + (id === 'land' || id === 'ages' ? 4 : 2);
      return t;
    });
    this.height = y;
    this.element.style.height = `${y}px`;
    this.draw();
    return y;
  }

  private track(id: Track['id']): Track | undefined {
    return this.tracks.find((t) => t.id === id);
  }

  private pen(canvas: HTMLCanvasElement): Ctx {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(this.width * dpr);
    const h = Math.round(this.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    return g;
  }

  // ---- The tracks ----

  private draw(): void {
    if (this.width === 0) return;
    const { theme, scale } = this;
    const g = this.pen(this.tracksCanvas);
    this.marks = [];
    const plot = (t: Track, draw: () => void): void => {
      g.save();
      g.beginPath();
      g.rect(scale.left - 4, t.top - 1, scale.right - scale.left + 8, t.height + 2);
      g.clip();
      draw();
      g.restore();
    };
    // Hairlines at the round years, through all the tracks.
    const axis = this.track('axis')!;
    const ticks = scale.ticks(64);
    g.strokeStyle = css(theme.line);
    g.lineWidth = 1;
    g.beginPath();
    for (const y of ticks) {
      const x = Math.round(scale.x(y)) + 0.5;
      g.moveTo(x, this.tracks[1].top);
      g.lineTo(x, axis.top + 3);
    }
    g.stroke();
    if (scale.left > 60) {
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      g.font = `11px ${SANS}`;
      for (const t of this.tracks) {
        if (!t.label) continue;
        g.fillStyle = css(theme.soft);
        g.fillText(t.label, scale.left - 12, t.id === 'land' ? t.top + 7 : t.top + t.height / 2);
      }
      const land = this.track('land')!;
      g.font = `10px ${SANS}`;
      g.fillText('0–100% of regions', scale.left - 12, land.top + 21);
    }
    for (const t of this.tracks)
      plot(t, () => {
        if (t.id === 'chosen') this.drawChosen(g, t);
        else if (t.id === 'ages') this.drawAges(g, t);
        else if (t.id === 'land') this.drawLand(g, t);
        else if (t.id === 'wars') this.drawWars(g, t);
        else if (t.id !== 'axis') this.drawEvents(g, t);
      });
    this.drawHand();
  }

  private add(ref: EntityRef, tip: string, x0: number, x1: number, y0: number, y1: number): void {
    this.marks.push({ ref, tip, x0, x1, y0, y1 });
  }

  /** How strongly something is drawn while another thing is selected. */
  private related(ref: EntityRef, events: readonly HistoryEvent[]): boolean {
    if (!this.selection || this.selection === ref) return true;
    const [kind, id] = splitRef(ref);
    return kind === 'war'
      ? events.some((e) => e.war === id)
      : kind === 'event' && events.some((e) => e.id === id);
  }
  private chosenEvents(): HistoryEvent[] {
    return this.selection ? this.model.chronicle.of(this.selection) : [];
  }

  /** The selected thing's own row: how long it was, and its events. With nothing selected, the great events. */
  private drawChosen(g: Ctx, t: Track): void {
    const { model, scale, theme, selection } = this;
    const mid = t.top + t.height / 2;
    const { record } = model;
    if (!selection) {
      const great = record.events.filter((e) => e.weight >= 0.75);
      const shown =
        great.length > 90 ? [...great].sort((a, b) => b.weight - a.weight).slice(0, 90) : great;
      for (const e of shown) this.tick(g, e, mid, 3, theme.ink, 0.7);
      this.gutter('Great events');
      return;
    }
    const span = model.spanOf(selection);
    if (span) {
      const [x0, x1] = [scale.x(span[0]), scale.x(span[1])];
      g.fillStyle = css(theme.accent, 0.28);
      g.beginPath();
      g.roundRect(x0, mid - 3, Math.max(2, x1 - x0), 6, 3);
      g.fill();
    }
    const events = this.chosenEvents();
    const least = events.length > 250 ? 0.3 : 0;
    for (const e of events)
      if (e.weight >= least) this.tick(g, e, mid, 2.2 + 2 * e.weight, theme.accent, 0.8);
    const name = model.name(selection, selection.startsWith('region/') ? this.year : model.end);
    this.gutter(selection.startsWith('realm/') ? splitName(name).core : name, true);
  }
  private tick(g: Ctx, e: HistoryEvent, y: number, r: number, ink: Rgb, alpha: number): void {
    const x = this.scale.x(e.year);
    if (x < this.scale.left - 4 || x > this.scale.right + 4) return;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = css(ink, alpha);
    g.fill();
    this.add(
      `event/${e.id}`,
      `${e.year}: ${this.model.name(`event/${e.id}`, e.year)}`,
      x - 5,
      x + 5,
      y - 7,
      y + 7,
    );
  }
  /** What to write before the row; `drawHand` does, outside the plot's clip. */
  private gutter(text: string, strong = false): void {
    this.chosenLabel = { text, strong };
  }
  private drawAges(g: Ctx, t: Track): void {
    const { model, scale, theme } = this;
    model.record.ages.forEach((age, k) => {
      const x0 = Math.max(scale.left - 4, scale.x(age.from));
      const x1 = Math.min(scale.right + 4, scale.x(Math.min(age.to, model.end)));
      if (x1 <= x0) return;
      g.fillStyle = css(theme.soft, k % 2 === 0 ? 0.13 : 0.22);
      g.fillRect(x0 + 0.5, t.top, x1 - x0 - 1, t.height);
      const name = model.record.names[age.name]?.text ?? '';
      g.font = `italic 12px ${SERIF}`;
      const room = x1 - x0 - 8;
      const short = name.replace(/^the /i, '');
      const text = [name, short].find((n) => g.measureText(n).width <= room);
      if (text) {
        g.fillStyle = css(theme.ink);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(
          text.charAt(0).toUpperCase() + text.slice(1),
          (x0 + x1) / 2,
          t.top + t.height / 2 + 0.5,
        );
      }
    });
  }

  private drawLand(g: Ctx, t: Track): void {
    const { model, scale, theme, selection } = this;
    const years = this.sampleYears;
    const floor = t.top + t.height;
    const y = (share: number): number => floor - share * t.height;
    const below = new Float32Array(years.length);
    // Only the samples in view, and one to each side.
    let a = 0;
    while (a < years.length - 2 && years[a + 1] < scale.from) a++;
    let b = years.length - 1;
    while (b > 1 && years[b - 1] > scale.to) b--;
    g.strokeStyle = css(theme.line);
    g.lineWidth = 1;
    g.strokeRect(scale.left - 3.5, t.top + 0.5, scale.right - scale.left + 7, t.height - 1);
    const [kind, chosen] = selection ? splitRef(selection) : ['', -1];
    const picking = kind === 'realm';
    for (const { realm, share } of this.bands) {
      let first = a;
      while (first < b && share[first + 1] === 0) first++;
      let last = b;
      while (last > first && share[last - 1] === 0) last--;
      if (first === last && share[first] === 0) continue;
      g.beginPath();
      for (let i = first; i <= last; i++) g.lineTo(scale.x(years[i]), y(below[i] + share[i]));
      for (let i = last; i >= first; i--) g.lineTo(scale.x(years[i]), y(below[i]));
      g.closePath();
      const c = realm < 0 ? theme.soft : realmFill(model.record.realms[realm].color, theme.dark);
      const faded = picking && realm !== chosen;
      g.fillStyle = css(c, realm < 0 ? 0.25 : faded ? 0.3 : 1);
      g.fill();
      // A hair of the paper between bands; more would eat the thin ones.
      g.strokeStyle = css(theme.surface, 0.5);
      g.lineWidth = 0.3;
      g.stroke();
      if (realm >= 0) this.nameBand(g, realm, share, below, a, b, y, faded);
      for (let i = a; i <= b; i++) below[i] += share[i];
    }
  }

  /** A realm's name in its band, where it is widest, if it fits there. */
  private nameBand(
    g: Ctx,
    realm: number,
    share: Float32Array,
    below: Float32Array,
    a: number,
    b: number,
    y: (share: number) => number,
    faded: boolean,
  ): void {
    const { scale, model, theme } = this;
    let best = a;
    for (let i = a; i <= b; i++) if (share[i] > share[best]) best = i;
    const top = y(below[best] + share[best]);
    const bottom = y(below[best]);
    if (bottom - top < 12) return;
    const size = Math.min(13, (bottom - top) * 0.75);
    g.font = `600 ${size}px ${SERIF}`;
    const year = this.sampleYears[best];
    const name = splitName(model.name(`realm/${realm}`, year)).core;
    const half = g.measureText(name).width / 2;
    const x = Math.max(scale.left + half + 2, Math.min(scale.right - half - 2, scale.x(year)));
    const mid = (top + bottom) / 2;
    // The whole name must lie in the band.
    for (let i = a; i <= b; i++) {
      const at = scale.x(this.sampleYears[i]);
      if (Math.abs(at - x) > half) continue;
      if (y(below[i] + share[i]) > mid - size * 0.42 || y(below[i]) < mid + size * 0.42) return;
    }
    const fill = realmFill(model.record.realms[realm].color, theme.dark);
    g.fillStyle = css(
      contrast(theme.ink, fill) >= 4.5 ? theme.ink : ([255, 255, 255] as Rgb),
      faded ? 0.5 : 1,
    );
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, x, mid + 0.5);
    this.add(
      `realm/${realm}`,
      model.name(`realm/${realm}`, year),
      x - half,
      x + half,
      mid - size / 2,
      mid + size / 2,
    );
  }

  private drawWars(g: Ctx, t: Track): void {
    const { model, scale, theme } = this;
    const lane = (t.height - 3) / this.laneCount;
    const most = Math.max(1, ...model.record.wars.map((w) => w.dead));
    const chosen = this.chosenEvents();
    for (const w of model.record.wars) {
      const k = this.warLane[w.id];
      const end = w.end < 0 ? model.end : w.end;
      const x0 = scale.x(w.start);
      const x1 = Math.max(x0 + 2.5, scale.x(end));
      if (x1 < scale.left - 4 || x0 > scale.right + 4) continue;
      const y = t.top + 1 + Math.max(0, k) * lane;
      const near = this.related(`war/${w.id}`, chosen);
      // Darker, the more it cost.
      g.fillStyle = css(theme.war, (near ? 1 : 0.22) * (0.4 + 0.6 * Math.sqrt(w.dead / most)));
      g.fillRect(x0, y, x1 - x0, Math.max(1.5, lane - 1.5));
      const until =
        w.end < 0 ? 'still fought' : w.end === w.start ? `${w.start}` : `${w.start}–${w.end}`;
      this.add(
        `war/${w.id}`,
        `${cap(model.name(`war/${w.id}`))}, ${until}, ${w.dead.toLocaleString('en')} dead`,
        x0 - 2,
        x1 + 2,
        y - 1,
        y + lane,
      );
    }
  }

  private drawEvents(g: Ctx, t: Track): void {
    const { model, scale, theme } = this;
    const { record } = model;
    const y = t.top + t.height / 2;
    const chosen = this.chosenEvents();
    const events =
      t.id === 'plagues'
        ? model.outbreaks.map((o) => record.events[o.events[0]])
        : record.events.filter((e) => e.kind === (t.id === 'falls' ? 'realm-falls' : 'schism'));
    for (const e of events) {
      const x = scale.x(e.year);
      if (x < scale.left - 4 || x > scale.right + 4) continue;
      const ref: EntityRef = `event/${e.id}`;
      const near = this.related(ref, chosen);
      const alpha = near ? 0.9 : 0.2;
      g.beginPath();
      if (t.id === 'plagues') {
        const o = model.outbreaks.find((q) => q.events[0] === e.id)!;
        const r = Math.min(5, 1.8 + Math.sqrt(o.regions.size) * 0.28);
        g.arc(x, y, r, 0, 7);
        g.fillStyle = css(theme.plague, alpha * 0.85);
        g.fill();
      } else if (t.id === 'falls') {
        const r = 2.4 + 2 * e.weight;
        g.moveTo(x - r, y - r * 0.8);
        g.lineTo(x + r, y - r * 0.8);
        g.lineTo(x, y + r);
        g.closePath();
        g.fillStyle = css(theme.ink, alpha * 0.75);
        g.fill();
      } else {
        // One road that forks.
        g.moveTo(x, y + 4.5);
        g.lineTo(x, y);
        g.lineTo(x - 3, y - 4);
        g.moveTo(x, y);
        g.lineTo(x + 3, y - 4);
        g.strokeStyle = css(theme.shard, alpha);
        g.lineWidth = 1.5;
        g.stroke();
      }
      this.add(ref, `${e.year}: ${cap(model.name(ref, e.year))}`, x - 5, x + 5, y - 6, y + 6);
    }
  }

  // ---- The hand and the pointer ----

  private drawHand(): void {
    if (this.width === 0) return;
    const { scale, theme, pointer } = this;
    const g = this.pen(this.handCanvas);
    if (scale.left > 60) {
      // The selected thing's name, before its row.
      const t = this.tracks[0];
      g.font = `${this.chosenLabel.strong ? 600 : 400} 11px ${SANS}`;
      g.fillStyle = css(this.chosenLabel.strong ? theme.accent : theme.soft);
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      let text = cap(this.chosenLabel.text);
      while (text.length > 3 && g.measureText(text).width > scale.left - 18)
        text = `${text.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
      g.fillText(text, scale.left - 12, t.top + t.height / 2);
    }
    const axis = this.track('axis')!;
    const bottom = axis.top + 3;
    if (pointer && pointer.x >= scale.left && pointer.x <= scale.right) {
      const x = Math.round(pointer.x) + 0.5;
      g.strokeStyle = css(theme.soft, 0.6);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, bottom);
      g.stroke();
    }
    const x = scale.x(this.year);
    g.strokeStyle = css(theme.surface, 0.8);
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, bottom);
    g.stroke();
    g.strokeStyle = css(theme.accent);
    g.lineWidth = 1.8;
    g.stroke();
    // The year, on the axis, and the round years that it leaves room for.
    g.font = `600 11.5px ${SANS}`;
    // Out of the years shown, it stands at the end it lies beyond.
    const label =
      this.year < scale.from
        ? `‹ ${this.year}`
        : this.year > scale.to
          ? `${this.year} ›`
          : String(this.year);
    const w = g.measureText(label).width + 10;
    const lx = Math.max(scale.left - 8, Math.min(scale.right + 8 - w, x - w / 2));
    g.font = `11px ${SANS}`;
    g.fillStyle = css(theme.soft);
    g.textAlign = 'left';
    g.textBaseline = 'top';
    for (const y of scale.ticks(64)) {
      const wide = g.measureText(String(y)).width;
      const at = Math.max(scale.left - 2, Math.min(scale.right + 4 - wide, scale.x(y) - wide / 2));
      if (at + wide > lx - 4 && at < lx + w + 4) continue;
      g.fillText(String(y), at, axis.top + 5);
    }
    g.font = `600 11.5px ${SANS}`;
    g.fillStyle = css(theme.accent);
    g.beginPath();
    g.roundRect(lx, bottom, w, 16, 3);
    g.fill();
    g.fillStyle = css(theme.surface);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(label, lx + 5, bottom + 8.5);
  }

  /** The mark at a point; the last drawn wins, and a mark of the pointer's own row before others. */
  private markAt(x: number, y: number): Mark | null {
    let found: Mark | null = null;
    let least = Infinity;
    for (const m of this.marks) {
      if (x < m.x0 - 2 || x > m.x1 + 2 || y < m.y0 || y > m.y1) continue;
      const d = Math.abs(x - (m.x0 + m.x1) / 2) + Math.abs(y - (m.y0 + m.y1) / 2);
      if (d <= least) [found, least] = [m, d];
    }
    return found;
  }

  /** The realm whose band is at a point of the land track. */
  private bandAt(x: number, y: number): string | null {
    const t = this.track('land');
    if (!t || y < t.top || y > t.top + t.height) return null;
    const year = this.scale.year(x);
    const share = (t.top + t.height - y) / t.height;
    const years = this.sampleYears;
    let i = 0;
    while (i < years.length - 1 && years[i + 1] <= year) i++;
    let below = 0;
    for (const b of this.bands) {
      below += b.share[i];
      if (share > below) continue;
      if (b.share[i] === 0) continue;
      const part = `${(100 * b.share[i]).toFixed(b.share[i] < 0.1 ? 1 : 0)}% of the regions in ${years[i]}`;
      return b.realm < 0
        ? `Smaller realms together, ${part}`
        : `${cap(this.model.name(`realm/${b.realm}`, year))}, ${part}`;
    }
    return `${year}: held by no realm`;
  }

  private ageAt(x: number, y: number): string | null {
    const t = this.track('ages');
    if (!t || y < t.top || y > t.top + t.height) return null;
    const year = this.scale.year(x);
    const age = this.model.record.ages.find((a) => a.from <= year && year <= a.to);
    if (!age) return null;
    return `${cap(this.model.record.names[age.name]?.text ?? '')}, ${age.from}–${age.to}`;
  }

  private listen(): void {
    const el = this.element;
    const at = (e: MouseEvent): { x: number; y: number } => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    let down: { x: number; mark: Mark | null } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      const p = at(e);
      down = { x: p.x, mark: this.markAt(p.x, p.y) };
      if (!down.mark) this.hooks.year(this.scale.year(p.x));
      this.hooks.tip(null, 0, 0);
    });
    el.addEventListener('pointermove', (e) => {
      const p = at(e);
      if (down) {
        if (down.mark && Math.abs(p.x - down.x) < 5) return;
        down.mark = null;
        this.pointer = null;
        this.hooks.year(this.scale.year(p.x));
        return;
      }
      if (e.pointerType !== 'mouse') return;
      this.pointer = p;
      const mark = this.markAt(p.x, p.y);
      el.style.cursor = mark ? 'pointer' : 'ew-resize';
      const text =
        mark?.tip ??
        this.bandAt(p.x, p.y) ??
        this.ageAt(p.x, p.y) ??
        `Year ${this.scale.year(p.x)}`;
      this.hooks.tip(
        p.x < this.scale.left - 6 ? null : text,
        e.clientX,
        el.getBoundingClientRect().top,
      );
      this.drawHand();
    });
    el.addEventListener('pointerup', () => {
      if (down?.mark) this.hooks.select(down.mark.ref);
      down = null;
    });
    el.addEventListener('pointercancel', () => (down = null));
    el.addEventListener('pointerleave', () => {
      this.pointer = null;
      this.hooks.tip(null, 0, 0);
      this.drawHand();
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const { start, end } = this.model;
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const s = this.scale;
          const span = s.to - s.from;
          const from = Math.max(start, Math.min(end - span, s.from + e.deltaX / s.perYear));
          this.scale = new TimeScale(from, from + span, s.left, s.right);
          this.draw();
        } else this.zoom(Math.exp(-e.deltaY / 400), this.scale.year(at(e).x));
      },
      { passive: false },
    );
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
