/**
 * The signs of what lies on a fighter (WP-2.214), drawn as icons are (`interface/icons.json`): a curse, a slow, a stun, a
 * wound, armor, a ward, speed. They stand in a frame with a number under each, and float over
 * whoever one takes hold of, in place of words (Niklas, 2026-12-27).
 */
import type { Enchantment } from '../../game/classes';
import type { Fighter } from '../../game/combat';
import { iconOf, iconPicture } from '../interface/icons';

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

export interface Sign {
  id: SignId;
  /** What stands under it: seconds, points, a share. */
  text: string;
}

/** A sign's picture, `size` px a side. */
export function signPicture(id: SignId, size: number): SVGSVGElement | HTMLImageElement {
  const { color } = iconOf(`sign.${id}`);
  const p = iconPicture(`sign.${id}`, { size, weight: 2.4 });
  if (color) p.style.color = color;
  return p;
}
export const signColor = (id: SignId): string => iconOf(`sign.${id}`).color ?? '#fff';
export const signName = (id: SignId): string => iconOf(`sign.${id}`).name ?? id;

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
        one.title = signName(id);
        const under = document.createElement('span');
        under.textContent = text;
        one.append(signPicture(id, 18), under);
        return one;
      }),
    );
  }
}
