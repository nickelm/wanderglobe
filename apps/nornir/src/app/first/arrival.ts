/**
 * What a player looks at while the ground round the hero settles (P-094, WP-2.292b): the land round it
 * drawn on parchment, the hero in the middle, and how far the ground is. It stands in place of the
 * engine's plain cover, from the moment the walk begins until the ground can be walked on.
 */
import './first.css';
import { el } from '../interface/dom';
import { Settling } from './settling';
import type { GroundNow } from './settling';

/** A picture of the land from above: north up, the hero's place in the middle. */
export interface LandPicture {
  readonly canvas: HTMLCanvasElement;
  /** Draws it again where the world has more of it by now. */
  refresh(): Promise<boolean>;
}
export interface LandAsked {
  /** Its side (px). */
  size: number;
  /** As soon as there is something to see. */
  onStep(picture: LandPicture): void;
  signal: AbortSignal;
}

/** The picture's sides (px), and how often it is drawn again meanwhile (ms). */
const SIZES = [512, 1600] as const;
const AGAIN = 2500;
/** As long as `first-arrival` takes to fade (ms). */
const FADE = 700;

export class Arrival {
  readonly el = el('ni first-arrival');
  private readonly sheet = el('first-sheet');
  private readonly mark = el('first-mark');
  private readonly title = el('first-heading', 'h2');
  private readonly line = el('first-note', 'p');
  private readonly bar = el('first-bar-fill');
  private settling: Settling | null = null;
  private drawing: AbortController | null = null;
  private picture: LandPicture | null = null;
  private drawnAt = 0;
  /** Whether the picture has all its parts. */
  private whole = false;
  private fading = 0;
  private told: string | null = null;

  constructor() {
    const bar = el('first-bar', 'div', this.bar);
    this.mark.setAttribute('aria-hidden', 'true');
    this.sheet.append(this.mark);
    this.el.append(this.sheet, el('first-arrival-words', 'div', this.title, this.line, bar));
    this.el.setAttribute('role', 'status');
    this.el.hidden = true;
  }

  /** Whether it is over the world: the hero stands, and nothing may come at it. */
  get covers(): boolean {
    return this.settling !== null;
  }

  /** The hero is put down somewhere, facing `heading` (rad, clockwise from north). */
  begin(place: string, heading: number, draw: (asked: LandAsked) => Promise<unknown>): void {
    this.end();
    clearTimeout(this.fading);
    const now = performance.now();
    this.settling = new Settling(now);
    this.title.textContent = place;
    this.line.textContent = this.told ?? '';
    this.mark.style.rotate = `${heading}rad`;
    this.bar.style.width = '0';
    this.sheet.classList.remove('first-drawn');
    this.el.classList.remove('first-fading');
    this.el.hidden = false;
    const aborts = (this.drawing = new AbortController());
    const wide = Math.min(innerWidth, innerHeight * 0.8) * devicePixelRatio;
    const size = Math.round(Math.min(SIZES[1], Math.max(SIZES[0], wide)));
    const onStep = (picture: LandPicture) => {
      if (aborts.signal.aborted) return;
      this.drawnAt = performance.now();
      if (this.picture === picture) return;
      this.picture = picture;
      this.sheet.replaceChildren(picture.canvas, this.mark);
      this.sheet.classList.add('first-drawn');
      this.settling?.shown(this.drawnAt);
    };
    draw({ size, onStep, signal: aborts.signal }).then(
      () => (this.whole = this.drawing === aborts),
      (e: unknown) => {
        // The cover does without.
        if (!aborts.signal.aborted) console.warn('The map of the land round the hero', e);
      },
    );
  }

  /** What the engine waits for, in its words; null once it waits for nothing. */
  say(line: string | null): void {
    this.told = line;
    if (line !== null) this.line.textContent = line;
  }

  /** Each frame of the walk while it covers. */
  frame(now: number, ground: Omit<GroundNow, 'waits'> & { standing: boolean }): void {
    const { settling, picture } = this;
    if (!settling) return;
    const { standing, pending } = ground;
    const { share, done } = settling.step(now, {
      waits: standing || this.told !== null,
      pending,
    });
    this.bar.style.width = `${Math.round(100 * share)}%`;
    if (done) return this.end();
    if (picture && this.whole && now - this.drawnAt > AGAIN) {
      this.drawnAt = now;
      void picture.refresh().catch(() => undefined);
    }
  }

  /** Off, with the world behind it; `at once` where that goes too. */
  end(atOnce = false): void {
    this.drawing?.abort(new DOMException('The walk goes on', 'AbortError'));
    this.drawing = this.picture = null;
    this.whole = false;
    if (this.settling) {
      this.settling = null;
      this.el.classList.add('first-fading');
      this.fading = window.setTimeout(() => this.hide(), FADE);
    }
    if (atOnce) this.hide();
  }

  private hide(): void {
    clearTimeout(this.fading);
    this.el.hidden = true;
    this.sheet.replaceChildren(this.mark);
  }
}
