/**
 * The compass (P-084): a ribbon that shows a good third of the horizon, with the zone's name and the place's under it. The
 * tape is drawn once, one and a half times round, and slides; the marks are moved on their own.
 */
import { DEG } from '@nickelm/wanderglobe/core';
import { el, Slot, textOf } from './dom';
import type { GameView, MarkView } from './view';

const PX = 3.25;
/** Half of what the ribbon shows (degrees). */
const HALF = 67;
/** So near the middle is what one looks at (degrees). */
const AHEAD = 7;
const NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** An angle as degrees in [0, 360). */
export const degrees = (rad: number): number => (((rad / DEG) % 360) + 360) % 360;
/** How far `bearing` is to the right of `heading`, −180 to 180 (degrees). */
export const offOf = (bearing: number, heading: number): number =>
  ((degrees(bearing - heading) + 180) % 360) - 180;

/** The words of the mark one looks at: the nearest to the middle of the ribbon, if it is near it. */
export function aheadOf(heading: number, marks: readonly MarkView[]): string {
  let words = '';
  let least = AHEAD;
  for (const { label, bearing } of marks) {
    const off = Math.abs(offOf(bearing, heading));
    if (!label || off >= least) continue;
    words = label;
    least = off;
  }
  return words;
}

export class Compass {
  readonly el = el('ni-compass');
  private readonly ribbon = el('ni-back ni-ribbon');
  private readonly tape = el('ni-tape');
  private readonly zone: Slot<string>;
  private readonly place: Slot<string>;
  private readonly ahead: Slot<string>;
  private readonly slide = new Slot<number>(
    (tenths) => (this.tape.style.transform = `translateX(${(-tenths / 10) * PX}px)`),
  );
  private readonly marks: { el: HTMLElement; kind: Slot<string>; at: Slot<number | null> }[] = [];

  constructor() {
    for (let d = -90; d <= 450; d += 15) {
      const at = ((d % 360) + 360) % 360;
      const name = at % 45 === 0 ? NAMES[at / 45] : null;
      const tick = el(name ? `ni-point${name.length === 1 ? ' ni-cardinal' : ''}` : 'ni-tick');
      if (name) tick.textContent = name;
      tick.style.left = `${(d + 90) * PX}px`;
      this.tape.append(tick);
    }
    this.tape.style.left = `${(HALF - 90) * PX}px`;
    this.ribbon.style.width = `${2 * HALF * PX}px`;
    this.ribbon.append(this.tape, el('ni-caret'));
    const zone = el('ni-zone');
    this.zone = textOf(zone);
    const place = el('ni-place');
    this.place = textOf(place);
    const ahead = el('ni-ahead');
    this.ahead = textOf(ahead);
    this.el.append(this.ribbon, zone, place, ahead);
  }

  show(
    heading: number,
    { zone, place }: Pick<GameView, 'zone' | 'place'>,
    marks: readonly MarkView[],
  ): void {
    this.zone.set(zone);
    this.place.set(place);
    this.slide.set(Math.round(10 * degrees(heading)));
    while (this.marks.length < marks.length) {
      const mark = el('ni-mark');
      this.ribbon.append(mark);
      this.marks.push({
        el: mark,
        kind: new Slot((k) => (mark.dataset.kind = k)),
        at: new Slot((x) => {
          mark.hidden = x === null;
          if (x !== null) mark.style.transform = `translateX(${x}px)`;
        }),
      });
    }
    this.marks.forEach((m, i) => {
      const mark = marks[i];
      if (!mark) return void m.at.set(null);
      m.kind.set(mark.kind);
      const off = offOf(mark.bearing, heading);
      // What lies beyond the ribbon waits at its end.
      m.at.set(Math.round(Math.max(-HALF + 2, Math.min(HALF - 2, off)) * PX));
    });
    this.ahead.set(aheadOf(heading, marks));
  }
}
