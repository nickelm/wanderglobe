/**
 * Oneself in the middle at the bottom, the friendly target at the left and the enemy one at the right
 * (P-084). The two targets stand apart: neither takes the other's place. A friend's frame has a green
 * foot and rounded bars, an enemy's a red foot, squared bars and a diamond, so that neither needs its
 * color to be told.
 */
import type { Action } from '../input/actions';
import { ConSign } from './conSign';
import { button, el, fillOf, flagOf, shownOf, Slot, textOf, titleOf } from './dom';
import { Effects } from './effects';
import { iconPicture } from './icons';
import type { CastView, LearnedView, SelfView, TargetView } from './view';

type Ask = (a: Action) => void;

/** A bar: its fill in a trough. */
export function bar(cls: string): { el: HTMLDivElement; fill: (share: number) => void } {
  const fill = el('ni-fill');
  return { el: el(`ni-bar ${cls}`, 'div', fill), fill: fillOf(fill) };
}

class TargetPanel {
  readonly el = el('ni-target');
  private readonly name = textOf(el('ni-name'));
  private readonly share: Slot<string>;
  private readonly line: Slot<string>;
  private readonly health = bar('ni-health');
  private readonly effects = new Effects(6);
  private readonly con = new ConSign(13);
  private readonly there: Slot<boolean>;
  private readonly fallen: Slot<boolean>;
  private readonly leads: Slot<boolean>;

  constructor(side: 'friend' | 'enemy', ask: Ask) {
    const name = el('ni-name');
    this.name = textOf(name);
    const share = el('ni-number');
    this.share = textOf(share);
    const line = el('ni-caption-text', 'span');
    this.line = textOf(line);
    const caption = el('ni-caption', 'div', this.effects.el);
    let lead: HTMLButtonElement | null = null;
    if (side === 'friend') {
      lead = button(
        'ni-lead',
        'Main assist: make it the one whose target all strike',
        () => ask('leadFriend'),
        iconPicture('star', { size: 13 }),
      );
      const assist = button('ni-assist', 'Take its target as yours', () => ask('assistFriend'));
      assist.append(line);
      caption.append(lead, assist);
    } else caption.append(line);
    this.leads = new Slot((on) => lead?.setAttribute('aria-pressed', String(on)));
    const panel = el(
      `ni-back ni-unit ni-${side}`,
      'div',
      el('ni-head', 'div', el(`ni-side ni-side-${side}`, 'span'), name, this.con.el, share),
      this.health.el,
    );
    panel.append(
      button(
        'ni-clear',
        side === 'enemy' ? 'Clear the target (Escape)' : 'Clear the friend',
        () => ask(side === 'enemy' ? 'clearTarget' : 'clearFriend'),
        iconPicture('close', { size: 11 }),
      ),
    );
    this.el.append(caption, panel);
    this.there = flagOf(this.el, 'ni-nobody');
    this.fallen = flagOf(this.el, 'ni-fallen');
  }

  show(t: TargetView | null, leads = false): void {
    this.there.set(t === null);
    if (!t) return;
    this.name.set(t.level === null ? t.name : `${t.name} ${t.level}`);
    this.share.set(t.fallen ? 'fallen' : `${Math.ceil(100 * t.health)}%`);
    this.health.fill(t.health);
    this.line.set(t.line);
    this.con.set(t.con);
    this.fallen.set(t.fallen);
    this.leads.set(leads);
    this.effects.show(t.effects);
  }
}

const grouped = new Intl.NumberFormat('en-US');

/** What the experience bar says of itself (D-1669). */
export function learnedWords({ level, into, need }: LearnedView): string {
  if (need <= 0) return `Experience: level ${level} is the last there is for now`;
  const share = Math.floor((100 * into) / need);
  return `Experience: ${share}% of the way to level ${level + 1} (${grouped.format(into)} of ${grouped.format(need)})`;
}

class SelfPanel {
  private readonly learned = el('ni-learned');
  private readonly learns = shownOf(this.learned);
  private readonly learnedDone: (share: number) => void;
  private readonly learnedText: Slot<string>;
  readonly el = el('ni-self');
  private readonly name: Slot<string>;
  private readonly points: Slot<string>;
  private readonly health = bar('ni-health');
  private readonly endurance = bar('ni-endurance');
  private readonly mana = bar('ni-mana');
  private readonly hasMana = shownOf(this.mana.el);
  private readonly effects = new Effects(10);
  private readonly fighting: Slot<boolean>;
  private readonly attacking: Slot<boolean>;
  private readonly swings: Slot<boolean>;
  private readonly chosen: Slot<boolean>;
  private readonly cast = el('ni-cast');
  private readonly casting = shownOf(this.cast);
  private readonly castDone: (share: number) => void;
  private readonly castText: Slot<string>;
  private readonly castColor = new Slot<string>((c) => this.cast.style.setProperty('--dye', c));
  private readonly swing = el('ni-swing');
  private readonly swingDone: (share: number) => void;
  private readonly swingGoes = flagOf(this.swing, 'ni-goes');
  private readonly swingColor = new Slot<string | null>((c) => {
    this.swing.classList.toggle('ni-style', c !== null);
    if (c) this.swing.style.setProperty('--dye', c);
  });
  private readonly tip: Slot<string>;

  constructor(ask: Ask) {
    const name = el('ni-name');
    this.name = textOf(name);
    const points = el('ni-number');
    this.points = textOf(points);
    const castFill = el('ni-fill');
    const castText = el('ni-cast-text');
    this.cast.append(castFill, castText);
    this.castDone = fillOf(castFill);
    this.castText = textOf(castText);
    const swingFill = el('ni-fill');
    this.swing.append(swingFill);
    this.swingDone = fillOf(swingFill);
    const sword = el('ni-fighting', 'span', iconPicture('sword', { size: 14 }));
    sword.title = 'In combat';
    const swords = el('ni-attacking', 'span', iconPicture('swords', { size: 15 }));
    swords.title = 'You are attacking';
    const panel = el(
      'ni-back ni-unit',
      'div',
      el('ni-head', 'div', name, sword, swords, points),
      this.health.el,
      el('ni-two', 'div', this.endurance.el, this.mana.el),
    );
    panel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      ask('friendSelf');
    });
    this.fighting = flagOf(panel, 'ni-in-combat');
    this.attacking = flagOf(panel, 'ni-at-it');
    this.swings = shownOf(this.swing);
    this.chosen = flagOf(panel, 'ni-picked');
    this.tip = titleOf(panel);
    const learnedFill = el('ni-fill');
    const learnedText = el('ni-learned-text');
    const way = el('ni-learned-way', 'div', learnedFill);
    this.learned.append(way, learnedText);
    this.learnedDone = fillOf(learnedFill);
    this.learnedText = textOf(learnedText);
    // Its words come over it at once; the frame's own title stays away meanwhile.
    this.learned.title = '';
    panel.append(this.learned);
    this.el.append(this.cast, this.effects.el, panel, this.swing);
  }

  show(s: SelfView, chosen: boolean): void {
    this.name.set(s.name);
    this.points.set(`${Math.ceil(s.points)} / ${s.full}`);
    this.health.fill(s.health);
    this.endurance.fill(s.endurance);
    this.hasMana.set(s.mana !== null);
    if (s.mana !== null) this.mana.fill(s.mana);
    this.tip.set(
      `Endurance ${Math.round(100 * s.endurance)}%${
        s.mana === null ? '' : `, mana ${Math.round(100 * s.mana)}%`
      }. Click: you are your own friendly target`,
    );
    this.fighting.set(s.fighting);
    this.attacking.set(s.attacking);
    this.swings.set(s.attacking);
    this.chosen.set(chosen);
    this.effects.show(s.effects);
    this.move(s.cast, s.swing.done);
    this.swingGoes.set(s.swing.goes);
    this.swingColor.set(s.swing.color);
    this.learns.set(s.learned !== null);
    if (s.learned) {
      const { into, need } = s.learned;
      this.learnedDone(need > 0 ? into / need : 1);
      this.learnedText.set(learnedWords(s.learned));
    }
  }

  move(cast: CastView | null, swing: number): void {
    this.casting.set(cast !== null);
    if (cast) {
      this.castText.set(cast.text);
      this.castDone(cast.done);
      this.castColor.set(cast.color);
    }
    this.swingDone(swing);
  }
}

export class Targets {
  readonly el = el('ni-targets');
  private readonly friend: TargetPanel;
  private readonly self: SelfPanel;
  private readonly enemy: TargetPanel;

  constructor(ask: Ask) {
    this.friend = new TargetPanel('friend', ask);
    this.self = new SelfPanel(ask);
    this.enemy = new TargetPanel('enemy', ask);
    this.el.append(this.friend.el, this.self.el, this.enemy.el);
  }

  /** The cast and the time to the next blow, on every frame. */
  move(cast: CastView | null, swing: number): void {
    this.self.move(cast, swing);
  }

  show(self: SelfView, friend: TargetView | null, enemy: TargetView | null, leads: boolean): void {
    this.friend.show(friend, leads);
    this.self.show(self, friend?.id === self.id);
    this.enemy.show(enemy);
  }
}
