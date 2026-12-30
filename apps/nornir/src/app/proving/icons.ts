/**
 * The signs of what lies on a fighter (WP-2.214), drawn here in code: a curse, a slow, a stun, a
 * wound, armor, a ward, speed. They stand in a frame with a number under each, and float over
 * whoever one takes hold of, in place of words (Niklas, 2026-12-27).
 */
import type { Enchantment } from '../../game/classes';
import type { Fighter } from '../../game/combat';

export type SignId =
  | 'strength'
  | 'dexterity'
  | 'sluggish'
  | 'slow'
  | 'stun'
  | 'sleep'
  | 'root'
  | 'bleed'
  | 'armor'
  | 'ward'
  | 'speed'
  | 'sick'
  | 'strong'
  | 'diseased'
  | 'blight'
  | 'renewal'
  | 'haste';

/** A sign: its name for who points at it, its color, and its strokes in a square of 24. */
const SIGNS: Readonly<Record<SignId, { name: string; color: string; path: string }>> = {
  // A dumbbell, over an arrow down.
  strength: {
    name: 'Weakened',
    color: '#ff8f86',
    path: 'M3 5v8M6 3v12M18 3v12M21 5v8M6 9h12M9 18l3 3 3-3',
  },
  // An open hand, over an arrow down.
  dexterity: {
    name: 'Clumsy',
    color: '#f2c14e',
    path: 'M8 15V6M11 14V3M14 14V4M17 14V7M8 11l-3-2M8 15h9M9 18l3 3 3-3',
  },
  // An hourglass.
  sluggish: {
    name: 'Swings slower',
    color: '#a7b6ff',
    path: 'M6 3h12M6 21h12M7 3l10 18M17 3L7 21',
  },
  // A boot, and the ground that holds it.
  slow: { name: 'Slowed', color: '#8fd0ff', path: 'M8 3v11l9 1v3H5V3zM3 21h18' },
  stun: {
    name: 'Stunned',
    color: '#ffe08a',
    path: 'M12 2l2.6 6.6 7 .5-5.4 4.5 1.8 6.9-6-3.8-6 3.8 1.8-6.9L2.4 9.1l7-.5z',
  },
  // A moon.
  sleep: { name: 'Asleep', color: '#b9b4ff', path: 'M20 14A9 9 0 1 1 10 4a7 7 0 0 0 10 10z' },
  // A stem, and the roots under the ground.
  root: {
    name: 'Rooted',
    color: '#d2b56a',
    path: 'M12 3v9M3 12h18M12 12v9M12 14l-5 6M12 14l5 6',
  },
  bleed: {
    name: 'Bleeding',
    color: '#ff7a6b',
    path: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
  },
  // A face with its mouth turned down.
  sick: {
    name: 'Resurrection sickness',
    color: '#c5d86d',
    path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 9.5h.01M15.5 9.5h.01M8 16.5c2-3 6-3 8 0',
  },
  // A flask with something in it.
  diseased: {
    name: 'Diseased',
    color: '#d3d25a',
    path: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8',
  },
  // A mushroom.
  blight: {
    name: 'Blighted',
    color: '#a5da43',
    path: 'M3 12a9 8 0 0 1 18 0zM10 12v7a2 2 0 0 0 4 0v-7',
  },
  // A cross that goes round.
  renewal: {
    name: 'Renewal',
    color: '#8ff0a4',
    path: 'M12 8v8M8 12h8M20 12a8 8 0 1 1-3-6.2M17 2v4h-4',
  },
  // An arrow up, on a line.
  strong: { name: 'Strengthened', color: '#f2c85a', path: 'M12 18V4M6 10l6-6 6 6M5 21h14' },
  // A blade, and what trails it.
  haste: {
    name: 'Swings faster',
    color: '#ffd88a',
    path: 'M20 4L9 15M7 13l4 4M4 20l4-4M3 5h7M3 9h4',
  },
  // A cuirass.
  armor: {
    name: 'Armored',
    color: '#7fe0f0',
    path: 'M7 3L3 7l3 3v11h12V10l3-3-4-4c-1 3-9 3-10 0zM12 9v12',
  },
  // A shield.
  ward: { name: 'Warded', color: '#c9dbff', path: 'M12 2l8 3v6c0 5-3 9-8 11-5-2-8-6-8-11V5z' },
  // Two chevrons.
  speed: { name: 'Faster', color: '#a8e6a0', path: 'M4 4l8 8-8 8M12 4l8 8-8 8' },
};

export interface Sign {
  id: SignId;
  /** What stands under it: seconds, points, a share. */
  text: string;
}

const NS = 'http://www.w3.org/2000/svg';

/** A sign's picture, `size` px a side. */
export function signPicture(id: SignId, size: number): SVGSVGElement {
  const { name, color, path } = SIGNS[id];
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24',
    width: `${size}`,
    height: `${size}`,
    fill: 'none',
    stroke: color,
    'stroke-width': '2.4',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    role: 'img',
    'aria-label': name,
  }))
    svg.setAttribute(k, v);
  const line = document.createElementNS(NS, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}
export const signColor = (id: SignId): string => SIGNS[id].color;

/** The sign of a charm that is laid on a foe. */
export const signOf = (does: Enchantment): Sign | null =>
  does.kind === 'curse'
    ? { id: does.attribute, text: `−${does.points}` }
    : does.kind === 'sloth'
      ? { id: 'sluggish', text: `−${Math.round(100 * does.share)}%` }
      : does.kind === 'disease'
        ? { id: 'diseased', text: '' }
        : null;

/** Seconds, or minutes where there are more than one and a half. */
const left = (s: number): string => (s > 90 ? `${Math.ceil(s / 60)}m` : `${Math.ceil(s)}`);

/** All that lies on a fighter at `now`, what harms it first. */
export function signsOn(f: Fighter, now: number): Sign[] {
  const { charmed } = f;
  const until = (id: SignId, end: number): Sign[] =>
    end > now ? [{ id, text: left(end - now) }] : [];
  const points = (id: 'strength' | 'dexterity'): Sign[] =>
    now < charmed.curses[id].until ? [{ id, text: `−${charmed.curses[id].points}` }] : [];
  // What lasts for seconds has its own sign; the rest is counted.
  const gifts = [...charmed.strengths.held.values()].filter((h) => h.felt);
  const brief = gifts.find((h) => (h.does.lasts ?? Infinity) < 60);
  const strong = gifts.length - (brief ? 1 : 0);
  return [
    ...until('haste', brief?.until ?? 0),
    ...(strong ? [{ id: 'strong' as const, text: `${strong}` }] : []),
    ...until('sleep', f.holds.until.sleep),
    ...until('stun', f.holds.until.stun),
    ...until('root', f.holds.until.root),
    ...(f.slowed(now) ? until('slow', f.slowUntil) : []),
    ...until('bleed', f.wound?.until ?? 0),
    ...until('blight', f.ails.blight?.until ?? 0),
    ...until('diseased', f.ails.diseased),
    ...points('strength'),
    ...points('dexterity'),
    ...until('sluggish', f.sluggishUntil),
    ...until('sick', f.sickUntil),
    ...until('renewal', f.ails.renewal?.until ?? 0),
    ...until('armor', charmed.armor?.until ?? 0),
    ...(charmed.ward > now ? [{ id: 'ward' as const, text: '' }] : []),
    ...(charmed.travel.until > now
      ? [{ id: 'speed' as const, text: `+${Math.round(100 * (charmed.travel.speed - 1))}%` }]
      : []),
  ];
}

/** A row of signs in a frame, made anew when something of it changes. */
export class SignRow {
  readonly el = document.createElement('div');
  private last = '';

  constructor() {
    this.el.className = 'pg-signs';
    this.el.hidden = true;
  }

  show(signs: readonly Sign[]): void {
    const now = signs.map((s) => `${s.id} ${s.text}`).join();
    if (now === this.last) return;
    this.last = now;
    this.el.hidden = signs.length === 0;
    this.el.replaceChildren(
      ...signs.map(({ id, text }) => {
        const one = document.createElement('div');
        one.className = 'pg-sign';
        one.title = SIGNS[id].name;
        const under = document.createElement('span');
        under.textContent = text;
        one.append(signPicture(id, 18), under);
        return one;
      }),
    );
  }
}
