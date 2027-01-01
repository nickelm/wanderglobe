/**
 * The frames of the player's group (WP-2.220, P-070): one a member, with its name and level, health,
 * mana, what lies on it, and what it does or whom it fights. A click on a frame chooses that member
 * for the player's heals and cares, and another click lets it be. The line at its foot takes its
 * target as the player's own, and the mark makes it the main assist.
 */
import type { Care } from '../../game/classes';
import type { Combat, Fighter } from '../../game/combat';
import type { Company } from '../../game/group';
import { SignRow, signsOn } from './icons';

export interface GroupActions {
  choose: (id: string) => void;
  assist: (id: string) => void;
  lead: (id: string) => void;
}

const LETTERS: Readonly<Record<Care, string>> = { guard: 'G', protect: 'P', intercept: 'I' };

const el = (cls: string, tag = 'div'): HTMLElement => {
  const d = document.createElement(tag);
  d.className = cls;
  return d;
};
const text = (e: HTMLElement, words: string): void => {
  if (e.textContent !== words) e.textContent = words;
};

/** What a member is doing, in a few words: its spell, else whom it fights. */
export function doing(c: Combat, f: Fighter): string {
  if (f.dead) return 'fallen';
  const out = f.out(c.time);
  if (out) return out;
  const named = (id: string) => (id === f.id ? 'itself' : (c.fighters.get(id)?.name ?? ''));
  if (f.casting) {
    const { spell, target } = f.casting;
    const kind =
      spell.heals ||
      spell.raises ||
      spell.does?.kind === 'strengthen' ||
      spell.does?.kind === 'wake' ||
      spell.does?.kind === 'cure';
    return kind && !spell.own ? `${spell.name} → ${named(target)}` : spell.name;
  }
  const sick = f.sickUntil - c.time;
  if (f.target !== null) return `→ ${named(f.target)}`;
  return sick > 0 ? `sick ${Math.ceil(sick)} s` : '';
}

class Frame {
  readonly el = el('pg-mate');
  private readonly name = el('pg-mate-name');
  private readonly cares = el('pg-mate-cares');
  private readonly mark = el('pg-mate-mark', 'button') as HTMLButtonElement;
  private readonly health = el('pg-mate-bar');
  private readonly mana = el('pg-mate-bar pg-mate-mana');
  private readonly line = el('pg-mate-line', 'button') as HTMLButtonElement;
  private readonly signs = new SignRow();
  private readonly fills = [el('pg-mate-fill'), el('pg-mate-fill')];

  constructor(id: string, actions: GroupActions) {
    this.mark.type = this.line.type = 'button';
    text(this.mark, '★');
    const head = el('pg-mate-head');
    head.append(this.name, this.cares, this.mark);
    this.health.append(this.fills[0]);
    this.mana.append(this.fills[1]);
    this.el.append(head, this.health, this.mana, this.line, this.signs.el);
    const on = (e: HTMLElement, act: (id: string) => void) =>
      e.addEventListener('pointerdown', (p) => {
        p.preventDefault();
        p.stopPropagation();
        act(id);
      });
    on(this.el, actions.choose);
    on(this.mark, actions.lead);
    on(this.line, actions.assist);
    this.line.title = 'Take its target';
  }

  show(c: Combat, f: Fighter, me: Fighter, company: Company, chosen: boolean): void {
    text(this.name, `${f.name} ${f.spec.level ?? ''}`);
    const mine = (Object.keys(LETTERS) as Care[]).filter((k) => me.cares[k] === f.id);
    text(this.cares, mine.map((k) => LETTERS[k]).join(' '));
    this.cares.title = mine.length ? `You ${mine.join(', ')}` : '';
    const assist = company.assist === f;
    this.mark.classList.toggle('pg-on', assist);
    this.mark.title = assist ? 'Main assist: all strike its target' : 'Make it the main assist';
    this.el.classList.toggle('pg-chosen', chosen);
    this.el.classList.toggle('pg-down', f.dead);
    this.el.classList.toggle('pg-low', !f.dead && f.health < 0.35 * f.full);
    this.el.title = `${f.name}: ${Math.ceil(f.health)} of ${f.full}. Click: your heals and cares go to it`;
    this.fills[0].style.width = `${((100 * f.health) / f.full).toFixed(1)}%`;
    this.mana.hidden = !f.spec.mana;
    if (f.spec.mana) this.fills[1].style.width = `${((100 * f.mana) / f.fullMana).toFixed(1)}%`;
    text(this.line, doing(c, f) || '\u00a0');
    this.signs.show(signsOn(f, c.time));
  }
}

export class GroupFrames {
  readonly el = el('pg-group');
  private readonly frames = new Map<string, Frame>();
  /** Whose frame the mouse is over, null for none. */
  under: string | null = null;

  constructor(private readonly actions: GroupActions) {}

  /** Knows the mouse to be over `frame` as that of `id`. */
  watch(frame: HTMLElement, id: string): void {
    frame.addEventListener('pointerenter', () => (this.under = id));
    frame.addEventListener('pointerleave', () => {
      if (this.under === id) this.under = null;
    });
  }

  show(c: Combat, me: Fighter, company: Company | null, chosen: string | null): void {
    const members = company?.members ?? [];
    this.el.hidden = members.length === 0;
    this.el.classList.toggle('pg-many', members.length > 3);
    for (const [id, frame] of this.frames)
      if (!members.some((m) => m.id === id)) {
        frame.el.remove();
        if (this.under === id) this.under = null;
        this.frames.delete(id);
      }
    for (const { id, fighter } of members) {
      let frame = this.frames.get(id);
      if (!frame) {
        this.frames.set(id, (frame = new Frame(id, this.actions)));
        this.el.append(frame.el);
        this.watch(frame.el, id);
      }
      frame.show(c, fighter, me, company!, chosen === id);
    }
  }
}
