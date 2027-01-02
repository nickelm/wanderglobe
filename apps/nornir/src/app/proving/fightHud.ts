/**
 * The proving ground's interim fight interface (WP-2.126, D-713): until WP-2.131 brings the
 * slice's own interface, the fight is shown in the shell's panel style (dark translucent, white
 * monospaced text, amber for what needs the eye, square corners).
 *
 * - **Frames.** The player's health and vigor, _In combat_ while it lasts, how hard it swings and
 *   how often (`swingText.ts`, WP-2.172), the signs of what lies on it; the target's name, health, its
 *   mood where its kind has one (a bärsärk roaring, an ulvhedin howling, a galtbärsärk charging,
 *   raging or spent, a huskarl as a stag, WP-2.161), distance, what the auto-attack waits for, the
 *   signs of what lies on it (`icons.ts`), and its swing while something hastens it, slows it or gives it
 *   strength. The × clears the target, as Escape does.
 * - **The next blow.** Several seconds lie between two: a thin line over the bar fills until the
 *   weapon may swing again, and is bright where it then will, dull where the target is out of reach,
 *   behind or not there. Where styles go with the swing (WP-2.173) it is pale for a plain blow and
 *   thicker and of the held style's color for that one, and hatched where the blow waits.
 * - **The bars** are the player's own to fill (`barsView.ts`, WP-2.244): each place shows its cost, its
 *   wait sweeping down over it with the seconds, dimmed while it cannot be done and red while the
 *   target is out of reach or behind (`deedView.ts`). A style that goes with the swing asks for
 *   neither target nor cooldown: while it is held it has a thick border in its color and a word,
 *   _next_, _waits_ or _short_ (`styleText.ts`).
 * - **Refusals.** Every refusal's reason, in the middle of the view, fading after two seconds.
 * - **Numbers.** Damage, heals and a slow float up from the head of whoever took them. A
 *   critical hit's is larger and of a color of its own, whoever landed it (D-1029). A hit that a
 *   style went with is one number, with the style's part in small under it (_+46_). What it leaves on
 *   the struck one, or a curse, is a sign (`icons.ts`), and stands in that one's frame while it lasts.
 * - **Held.** A sign with the seconds left stands over whoever is asleep, stunned or rooted (WP-2.222),
 *   so that nobody wakes a foe unawares.
 * - **A fall.** _You have fallen_ and a _Rise_ button.
 *
 * Where the game's interface is on (P-084, `gameInterface.ts`), this keeps the numbers, the refusals, the
 * fall and what the bars do; the frames, the bars' look and the signs over heads are that one's.
 */
import './fightHud.css';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { CLASSES } from '../../game/classes';
import type { Build } from '../../game/classes';
import type { Placed } from '../../game/bars';
import type { PursuitKind } from '../../game/character/pursuit';
import { isAvoided, SPELL_COLORS } from '../../game/combat';
import type { Combat, CombatEvent, Fighter, SwingState, Undone } from '../../game/combat';
import { BarsStore } from './barsStore';
import { BarsView } from './barsView';
import type { BarsHost } from './barsView';
import { Deeds } from './deedView';
import type { Moving } from './deedView';
import { div, setText } from './dom';
import { brokenWords, hitWords, swingLook } from './styleText';
import { GroupFrames } from './groupFrames';
import type { GroupActions } from './groupFrames';
import { SignRow, signColor, signOf, signPicture, signsOn } from './icons';
import type { SignId } from './icons';
import { swingsOtherwise, swingWords } from './swingText';
import type { SwingWords } from './swingText';

export interface HudActions extends GroupActions {
  /** Does what stands on a place of the bars. */
  act(deed: Placed): void;
  /** Takes the other weapon in hand. */
  swap(): void;
  /** Turns the player to somebody, or sends it after them, and whom it goes after now. */
  go(how: Moving, id: string): void;
  goes(): { kind: PursuitKind; id: string } | null;
  tab(): void;
  /** Says something that is no refusal. */
  say(text: string): void;
  clear(): void;
  rise(): void;
}

/** Where a planet-centered point (m) lands on the screen (CSS px), null behind the eye. */
export type Projector = (p: Readonly<Vec3d>) => { x: number; y: number } | null;

interface Float {
  el: HTMLDivElement;
  id: string;
  born: number;
  /** How far the next one over it is moved up (px). */
  tall: number;
}

/** What a number takes of the height as another comes over it (px): plain, critical, a line under it. */
const FLOAT_TALL = { plain: 18, critical: 32, part: 13 };

/** What stands over a head for as long as it lasts. */
const HEAD_SIGNS: readonly SignId[] = ['sleep', 'stun', 'root'];
/** How far over a head a number begins where a name stands there (px). */
const OVER_NAME = 34;
const FLOAT_LIFE = 1.1;
const REFUSAL_LIFE = 2;
/** How many hits the log keeps. */
const HIT_LOG = 200;
/** What floats up from one that a blow did nothing to. */
const AVOIDED: Readonly<Record<Undone, string>> = {
  evaded: 'Evaded',
  parried: 'Parried',
  blocked: 'Blocked',
  missed: 'Missed',
  turned: 'Warded',
};
const SWING_WORDS: Record<SwingState, string> = {
  swinging: 'attacking',
  none: '',
  idle: '',
  targetDead: 'down',
  notHostile: 'not an enemy',
  sight: 'out of sight',
  range: 'out of reach',
  facing: 'not in front',
  dead: '',
};

export class FightHud {
  readonly el: HTMLDivElement;
  /** Every refusal shown, oldest first, for the browser tools (`?dev`). */
  readonly refusalLog: { time: number; action: string; reason: string; text: string }[] = [];
  /**
   * The last hits, oldest first, for the browser tools (`?dev`): who, whom, how much, critical, what
   * of it was a style's that went with the swing, and all of it in words.
   */
  readonly hitLog: {
    time: number;
    id: string;
    target: string;
    amount: number;
    critical: boolean;
    style?: number;
    text: string;
  }[] = [];
  /** What a fighter's host says of its mood, for the target's line; null for nothing to say. */
  moodOf: ((id: string) => string | null) | null = null;
  /** How tall one is drawn (m), where that is not what the rules have. */
  tallOf: (id: string) => number | undefined = () => undefined;
  /** Whether the player's hands are empty: they strike as the plain weapon does. */
  bare = false;
  private readonly playerHealth: Bar;
  private readonly playerVigor: Bar;
  private readonly playerMana: Bar;
  /** What the player casts, and how much of it is done. */
  private readonly castLine = div('pg-cast');
  private readonly castFill = div('pg-cast-fill');
  private readonly castText = div('pg-cast-text');
  private readonly combatFlag: HTMLDivElement;
  private readonly playerSwing: SwingLine;
  private readonly className = document.createTextNode('You');
  private readonly swingLine: HTMLDivElement;
  private readonly swingFill: HTMLDivElement;
  private readonly targetFrame: HTMLDivElement;
  private readonly targetName: HTMLDivElement;
  private readonly targetHealth: Bar;
  private readonly targetLine: HTMLDivElement;
  private readonly targetSwing: SwingLine;
  /** What the player can do, whom it is done to, and how it looks. */
  readonly deeds: Deeds;
  readonly bars: BarsView;
  private readonly groupFrames: GroupFrames;
  private readonly myFrame: HTMLDivElement;
  /** What lies on the player, and on the target (WP-2.214). */
  private readonly mySigns = new SignRow();
  private readonly targetSigns = new SignRow();
  /** The signs over whoever is held, by its id. */
  private readonly heads = new Map<string, SignRow>();
  readonly refusal: HTMLDivElement;
  private refusalAt = -Infinity;
  readonly fallen: HTMLDivElement;
  private readonly floats: Float[] = [];
  readonly floatLayer: HTMLDivElement;

  constructor(
    parent: HTMLElement,
    private readonly combat: Combat,
    private readonly playerId: string,
    actions: HudActions,
    touch: boolean,
    /** The bars' place in the game's interface; null for this one alone. */
    private readonly host: BarsHost | null = null,
  ) {
    this.el = div('pg-fight' + (touch ? ' pg-fight-touch' : ''));
    parent.appendChild(this.el);

    const frames = div('pg-frames');
    const me = div('pg-unit');
    const meName = div('pg-unit-name');
    meName.append(this.className);
    this.combatFlag = div('pg-flag');
    meName.appendChild(this.combatFlag);
    this.playerHealth = new Bar('pg-health');
    this.playerVigor = new Bar('pg-vigor');
    this.playerMana = new Bar('pg-mana');
    this.playerSwing = new SwingLine();
    me.append(
      meName,
      this.playerHealth.el,
      this.playerMana.el,
      this.playerVigor.el,
      this.playerSwing.el,
      this.mySigns.el,
    );
    this.myFrame = me;
    me.addEventListener('pointerdown', () => actions.choose(this.playerId));
    this.groupFrames = new GroupFrames(actions);
    this.groupFrames.watch(me, playerId);

    this.targetFrame = div('pg-unit pg-target');
    const head = div('pg-unit-name');
    this.targetName = div('');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'pg-close';
    close.textContent = '×';
    close.title = 'Clear the target (Escape)';
    close.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      actions.clear();
    });
    head.append(this.targetName, close);
    this.targetHealth = new Bar('pg-health pg-foe');
    this.targetLine = div('pg-unit-line');
    this.targetSwing = new SwingLine();
    this.targetFrame.append(
      head,
      this.targetHealth.el,
      this.targetLine,
      this.targetSigns.el,
      this.targetSwing.el,
    );
    this.targetFrame.hidden = true;
    frames.append(me, this.targetFrame);

    const bar = div('pg-bar');
    this.castLine.append(this.castFill, this.castText);
    this.castLine.hidden = true;
    bar.appendChild(this.castLine);
    this.deeds = new Deeds(combat, playerId, {
      swap: actions.swap,
      refuse: (text, action) => this.refuse(text, combat.time, action),
      go: actions.go,
      goes: actions.goes,
    });
    this.deeds.under = () => this.groupFrames.under;
    this.bars = new BarsView(this.deeds, new BarsStore(browserStorage), touch, actions, host);
    bar.appendChild(this.bars.el);
    this.swingLine = div('pg-swing');
    this.swingFill = div('pg-swing-fill');
    this.swingLine.append(this.swingFill);
    bar.appendChild(this.swingLine);

    this.refusal = div('pg-refusal');
    this.floatLayer = div('pg-floats');

    this.fallen = div('pg-fallen');
    const words = div('');
    words.textContent = 'You have fallen';
    const rise = document.createElement('button');
    rise.type = 'button';
    rise.textContent = 'Rise (R)';
    rise.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      actions.rise();
    });
    this.fallen.append(words, rise);
    this.fallen.hidden = true;

    if (!host) this.el.append(frames, this.groupFrames.el, bar, this.bars.book, this.bars.ghost);
    this.el.append(this.refusal, this.floatLayer, this.fallen);
  }

  /**
   * Shows a refusal from outside the combat rules (a save refused in a fight, WP-2.130) in the
   * same place and way as the rules' own.
   */
  refuse(text: string, now: number, action = 'save', reason = 'refused'): void {
    this.refusal.textContent = text;
    this.refusalAt = now;
    this.refusalLog.push({ time: now, action, reason, text });
  }

  /** Reads the rules' events: refusals, and the numbers that float. */
  events(list: readonly CombatEvent[], now: number): void {
    for (const e of list) {
      switch (e.type) {
        case 'refused':
          if (e.id !== this.playerId) break;
          this.refusal.textContent = e.text;
          this.refusalAt = now;
          this.refusalLog.push({ time: e.time, action: e.action, reason: e.reason, text: e.text });
          break;
        case 'hit': {
          const { time, id, target, amount } = e;
          const critical = e.critical === true;
          const kind = target === this.playerId ? 'hurt' : id === this.playerId ? 'dealt' : 'other';
          if (e.spell === 'keenEdge') {
            this.under(target, `+${amount}`, SPELL_COLORS.keenEdge.body);
            break;
          }
          const w = hitWords(e, this.combat);
          this.float(
            target,
            w.amount,
            critical ? `${kind} pg-critical` : kind,
            now,
            w.part,
            w.color,
          );
          this.hitLog.push({ time, id, target, amount, critical, style: e.style, text: w.log });
          if (this.hitLog.length > HIT_LOG) this.hitLog.shift();
          break;
        }
        case 'miss':
          if (isAvoided(e.reason)) this.float(e.by ?? e.target, AVOIDED[e.reason], 'avoid', now);
          break;
        case 'castEnd': {
          const text = e.id === this.playerId ? brokenWords(e.how) : null;
          if (text) this.refuse(text, now, e.spell, e.how);
          else if (e.how === 'struck') this.float(e.id, 'Interrupted', 'avoid', now);
          break;
        }
        case 'fall':
          this.float(e.id, `${e.amount}`, 'hurt', now);
          break;
        case 'heal':
          if (e.amount >= 0.5) this.float(e.target, `+${Math.round(e.amount)}`, 'heal', now);
          break;
        case 'slow':
          // The cut that goes with the swing says so under its own number.
          this.sign(e.target, 'slow', '', e.hit === true, now);
          break;
        case 'intercept':
          this.float(e.id, 'Intercepts', 'avoid', now);
          break;
        case 'wound':
          this.sign(e.target, 'bleed', '', true, now);
          break;
        case 'enchant': {
          // Over a foe alone: one's own stand in one's frame.
          const sign = e.on && e.target !== e.id ? signOf(e.does) : null;
          if (sign) this.sign(e.target, sign.id, sign.text, false, now);
          break;
        }
        case 'slowSwing':
          this.sign(e.target, 'sluggish', `−${Math.round(100 * e.share)}%`, true, now);
          break;
        case 'bleed':
          this.float(e.target, `${e.amount}`, 'bleed', now);
          break;
        case 'immune':
          // Whoever charges is not slowed (D-1070): said where the slow would have been.
          if (e.hit) this.under(e.target, 'Immune', null);
          else this.float(e.target, 'Immune', 'slow', now);
          break;
      }
    }
  }

  /** Says what the player is over its bars. */
  setClass({ class: id, level }: Pick<Build, 'class' | 'level'>): void {
    const { one } = CLASSES[id].name;
    this.className.textContent = `You, ${one[0].toUpperCase()}${one.slice(1)} ${level}`;
  }

  /** A few words on the target: whom it fights, its mood, how far, what the attack waits for. */
  targetWords(c: Combat, me: Fighter, t: Fighter): string {
    // The mood first: the line is cut short where it runs out of the frame.
    const mood = t.dead ? null : this.moodOf?.(t.id);
    const parts = mood ? [mood] : [];
    parts.push(`${c.distance(me, t).toFixed(1)} m`);
    const state = c.swingState(this.playerId);
    // Out of a staff's reach is where a caster wants it, while its spells go so far.
    const far = me.spec.spells?.some((x) => c.distance(me, t) <= x.range);
    const s = state === 'range' && far ? '' : SWING_WORDS[state];
    if (s) parts.push(s);
    if (t.target !== this.playerId && this.deeds.group?.has(t.target) && !t.dead)
      parts.unshift(`on ${c.get(t.target!).name}`);
    return parts.join(' · ');
  }

  /** Redraws the frames, the bar, the refusal and the numbers; `now` in the page's seconds. */
  update(now: number, project: Projector): void {
    const c = this.combat;
    const me = c.get(this.playerId);
    const { deeds } = this;
    if (deeds.chosen !== this.playerId && !deeds.picked) deeds.chosen = null;
    this.fallen.hidden = !me.dead;
    this.bars.update();
    if (!this.host) {
      this.showFrames(c, me);
      this.showHeads(project);
    }

    const age = now - this.refusalAt;
    this.refusal.style.opacity =
      age < REFUSAL_LIFE ? String(Math.min(1, (REFUSAL_LIFE - age) * 2)) : '0';
    this.showFloats(now, project);
  }

  private showFrames(c: Combat, me: Fighter): void {
    this.playerHealth.set(me.health, me.full);
    this.playerVigor.set(me.vigor, c.n.vigor.max);
    this.mySigns.show(signsOn(me, c.time));
    this.combatFlag.textContent = me.inCombat ? 'in combat' : '';
    this.playerSwing.show(c, me, this.bare);
    this.swingFill.style.transform = `scaleX(${c.swingShare(this.playerId).toFixed(3)})`;
    const line = swingLook(c, this.playerId);
    this.swingLine.classList.toggle('pg-on', line.goes);
    this.swingLine.classList.toggle('pg-trial', line.trial);
    this.swingLine.classList.toggle('pg-with', line.color !== null);
    if (line.color) this.swingLine.style.setProperty('--pg-style', line.color);

    const t = me.target === null ? null : c.get(me.target);
    this.targetFrame.hidden = t === null;
    if (t) {
      const { level } = t.spec;
      this.targetName.textContent = level === undefined ? t.name : `${t.name} ${level}`;
      this.targetHealth.set(t.health, t.full);
      setText(this.targetLine, this.targetWords(c, me, t));
      this.targetSigns.show(signsOn(t, c.time));
      this.targetSwing.show(
        c,
        !t.dead &&
          swingsOtherwise({ haste: c.hasteOf(t), swift: 0, might: t.might, critical: t.critical })
          ? t
          : null,
      );
    }

    const { deeds } = this;
    this.groupFrames.show(c, me, deeds.group, deeds.chosen);
    this.myFrame.classList.toggle(
      'pg-chosen',
      deeds.chosen === this.playerId && deeds.friends.length > 0,
    );
    this.showCasting(me);
  }

  private showFloats(now: number, project: Projector): void {
    const { combat: c } = this;
    const lift = this.host ? OVER_NAME : 0;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      const a = (now - f.born) / FLOAT_LIFE;
      if (a >= 1) {
        f.el.remove();
        this.floats.splice(i, 1);
        continue;
      }
      const who = c.fighters.get(f.id);
      // A wolf that has left the fight takes its numbers with it.
      if (!who) {
        f.el.remove();
        this.floats.splice(i, 1);
        continue;
      }
      const tall = this.tallOf(f.id) ?? who.spec.height;
      const head = who.feet.clone().addScaled(who.up, tall + 0.35);
      const at = project(head);
      if (!at) {
        f.el.style.visibility = 'hidden';
        continue;
      }
      f.el.style.visibility = 'visible';
      f.el.style.transform = `translate(${at.x}px, ${at.y - lift - 48 * a}px) translate(-50%, -100%)`;
      f.el.style.opacity = String(a < 0.6 ? 1 : (1 - a) / 0.4);
    }
  }

  /** The signs over the heads of whoever is held, for as long as they are. */
  private showHeads(project: Projector): void {
    const { combat: c } = this;
    for (const f of c.fighters.values()) {
      const signs = f.dead ? [] : signsOn(f, c.time).filter((s) => HEAD_SIGNS.includes(s.id));
      let row = this.heads.get(f.id);
      const at = signs.length
        ? project(f.feet.clone().addScaled(f.up, f.spec.height + 0.25))
        : null;
      if (!at) {
        row?.el.remove();
        this.heads.delete(f.id);
        continue;
      }
      if (!row) {
        row = new SignRow();
        row.el.classList.add('pg-head');
        this.heads.set(f.id, row);
        this.floatLayer.appendChild(row.el);
      }
      row.show(signs);
      row.el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
    }
    for (const [id, row] of this.heads)
      if (!c.fighters.has(id)) {
        row.el.remove();
        this.heads.delete(id);
      }
  }

  /** The mana and the cast under way (WP-2.206). */
  private showCasting(me: Fighter): void {
    const { combat: c } = this;
    this.playerMana.el.hidden = !me.spec.mana;
    this.el.classList.toggle('pg-casts', me.spec.mana !== undefined && me.spec.mana > 0);
    if (me.spec.mana) this.playerMana.set(me.mana, me.fullMana);
    const { casting } = me;
    this.castLine.hidden = !casting;
    const now = castOf(c, me);
    if (!now) return;
    this.castLine.style.setProperty('--pg-style', now.color);
    this.castFill.style.transform = `scaleX(${now.done.toFixed(3)})`;
    setText(this.castText, now.text);
  }

  /** `part`: a line in small under the text, in `color`. */
  private float(
    id: string,
    text: string,
    kind: string,
    now: number,
    part = '',
    color: string | null = null,
  ): void {
    const el = div(`pg-float pg-${kind}`);
    el.textContent = text;
    // Numbers that come together stack a little.
    let over = 0;
    for (const f of this.floats) if (f.id === id && now - f.born < 0.3) over += f.tall;
    el.style.marginTop = `calc(${-over}px * var(--scale, 1))`;
    this.floatLayer.appendChild(el);
    const tall = kind.includes('critical') ? FLOAT_TALL.critical : FLOAT_TALL.plain;
    this.floats.push({ el, id, born: now, tall });
    if (part) this.under(id, part, color);
    while (this.floats.length > 24) this.floats.shift()!.el.remove();
  }

  /** Shows a sign of what has taken hold of a fighter: under the number it came with, or alone. */
  private sign(id: string, sign: SignId, text: string, withHit: boolean, now: number): void {
    if (!withHit || !this.floats.some((f) => f.id === id)) this.float(id, '', 'sign', now);
    this.under(id, text, signColor(sign), sign);
  }

  /** Puts a line in small under the last number of a fighter. */
  private under(id: string, text: string, color: string | null, sign?: SignId): void {
    const f = this.floats.findLast((x) => x.id === id);
    if (!f) return;
    const line = div('pg-part');
    if (sign) line.append(signPicture(sign, 20));
    line.append(text);
    if (color) line.style.color = color;
    f.el.appendChild(line);
    f.tall += FLOAT_TALL.part;
  }
}

/** What a fighter is casting, in words, and how much of it is done; null for nothing. */
export function castOf(
  c: Combat,
  f: Fighter,
): { text: string; done: number; color: string } | null {
  if (!f.casting) return null;
  const { spell, from, until, quick, target } = f.casting;
  const left = Math.max(0, until - c.time).toFixed(1);
  const to =
    target !== f.id && (spell.heals || spell.raises) ? `, ${c.fighters.get(target)?.name}` : '';
  return {
    text: `${spell.name}${to}${quick ? ', quick' : ''} ${left} s`,
    done: Math.min(1, (c.time - from) / (until - from)),
    color: SPELL_COLORS[spell.id].body,
  };
}

const browserStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** A line that breaks between its facts alone: a range and a number's name stay in one piece. */
const whole = (text: string): string =>
  text.replaceAll('–', '\u2060–\u2060').replace(/ (?=[−+\d]|s\b)/g, '\u00a0');

/** A fighter's swing in a line, written anew when something of it changes; what makes it is its title. */
class SwingLine {
  readonly el = div('pg-unit-line pg-swings');
  private readonly last: unknown[] = [];

  /** Of nobody, there is no line. */
  show(c: Combat, f: Fighter | null, bare = false): void {
    const now = f ? [f.id, f.spec.swing, c.hasteOf(f), f.might, f.critical, bare] : [null];
    if (now.length === this.last.length && now.every((x, i) => x === this.last[i])) return;
    this.last.splice(0, this.last.length, ...now);
    const words: SwingWords = f ? swingWords(c.explain(f.id), bare) : { swing: '', made: '' };
    this.el.textContent = whole(words.swing);
    this.el.title = words.made;
    this.el.hidden = words.swing === '';
  }
}

class Bar {
  readonly el: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private last = '';

  constructor(cls: string) {
    this.el = div(`pg-meter ${cls}`);
    this.fill = div('pg-meter-fill');
    this.text = div('pg-meter-text');
    this.el.append(this.fill, this.text);
  }

  set(v: number, max: number): void {
    const label = `${Math.round(v)} / ${max}`;
    if (label === this.last) return;
    this.last = label;
    this.fill.style.width = `${(100 * Math.max(0, Math.min(1, v / max))).toFixed(1)}%`;
    this.text.textContent = label;
  }
}
