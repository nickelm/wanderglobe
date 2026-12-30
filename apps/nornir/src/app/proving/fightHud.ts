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
 * - **The bar.** _Strike_ (1), _Hamstring cut_ (2), _Second wind_ (3) and _Target_ (Tab), each
 *   a button for the mouse and the thumb: its cost, the cooldown sweeping down over it with its
 *   seconds, dimmed while vigor is short, red while the target is out of reach or behind. A style
 *   that goes with the swing asks for neither target nor cooldown: its button is dim where the vigor
 *   will not suffice by the next swing, its cost is that of the swing it would go with, by weapon and
 *   haste, and while it is held it has a thick border in its color and a word, _next_, _waits_ or
 *   _short_ (`styleText.ts`).
 * - **Refusals.** Every refusal's reason, in the middle of the view, fading after two seconds.
 * - **Numbers.** Damage, heals and a slow float up from the head of whoever took them. A
 *   critical hit's is larger and of a color of its own, whoever landed it (D-1029). A hit that a
 *   style went with is one number, with the style's part in small under it (_+46_). What it leaves on
 *   the struck one, or a curse, is a sign (`icons.ts`), and stands in that one's frame while it lasts.
 * - **Held.** A sign with the seconds left stands over whoever is asleep, stunned or rooted (WP-2.222),
 *   so that nobody wakes a foe unawares.
 * - **A fall.** _You have fallen_ and a _Rise_ button.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { CARES, placed, placedSecond, SECOND_PLACES, tending } from '../../game/classes';
import type { Care } from '../../game/classes';
import {
  ABILITY_IDS,
  CHARM_SLOTS,
  charmOffered,
  wanting,
  isAvoided,
  isStyle,
  SPELL_COLORS,
  STYLE_SLOTS,
} from '../../game/combat';
import { CLASSES } from '../../game/classes';
import type { Build, Spell } from '../../game/classes';
import type {
  AbilityId,
  CharmSlot,
  Combat,
  CombatEvent,
  Fighter,
  StyleSlot,
  SwingState,
  Undone,
  Wanting,
} from '../../game/combat';
import {
  abilityLook,
  brokenWords,
  heldColor,
  hitWords,
  SLOT_NAMES,
  slotLook,
  spellLook,
  styleColor,
  swingLook,
} from './styleText';
import type { Company } from '../../game/group';
import { GroupFrames } from './groupFrames';
import type { GroupActions } from './groupFrames';
import { SignRow, signColor, signOf, signPicture, signsOn } from './icons';
import type { SignId } from './icons';
import { swingsOtherwise, swingWords } from './swingText';
import type { AbilityLook } from './styleText';
import type { SwingWords } from './swingText';

export interface HudActions extends GroupActions {
  ability(a: AbilityId): void;
  /** The style that a slot of the lines' offers, or that is held in it. */
  slot(s: StyleSlot): void;
  /** Casts the spell at a place of the bar, or makes the next one a quick one (WP-2.206). */
  spell(i: number): void;
  quick(): void;
  /** Takes the other weapon in hand. */
  swap(): void;
  /** Gives the strengthenings that are wanting, one after another, or leaves off (WP-2.219). */
  strengthen(): void;
  /** Casts what a Healer has for the whole group: haste for a fight, or the chant for the road. */
  rally(): void;
  /** Casts what a place for charms offers (WP-2.213). */
  charm(slot: CharmSlot): void;
  /** Casts what holds the target, or wakes a friend; and breaks free oneself (WP-2.222). */
  hold(place: number): void;
  breakFree(): void;
  /** Begins the bärsärk's _Charge_. */
  surge(): void;
  /** Guards, protects or steps in for the friend, or leaves off. */
  care(c: Care): void;
  tab(): void;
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

const HOLD_LETTERS = ['F', 'G', 'B', 'N', 'J', 'K', 'U'] as const;
/** What stands over a head for as long as it lasts. */
const HEAD_SIGNS: readonly SignId[] = ['sleep', 'stun', 'root'];
const FLOAT_LIFE = 1.1;
const REFUSAL_LIFE = 2;
/** How many hits the log keeps. */
const HIT_LOG = 200;
const CARE_NAMES: Readonly<Record<Care, string>> = {
  guard: 'Guard',
  protect: 'Protect',
  intercept: 'Intercept',
};
const CARE_TITLES: Readonly<Record<Care, string>> = {
  guard: 'Your shield blocks for your friend',
  protect: 'You take a share of your friend’s threat',
  intercept: 'You take your friend’s next blow',
};
/** What floats up from one that a blow did nothing to. */
const AVOIDED: Readonly<Record<Undone, string>> = {
  evaded: 'Evaded',
  parried: 'Parried',
  blocked: 'Blocked',
  missed: 'Missed',
  turned: 'Warded',
};
const CHARM_NAMES: Readonly<Record<CharmSlot, string>> = {
  curse: 'Curse',
  ward: 'Ward',
  travel: 'Travel',
};

const SWING_WORDS: Record<SwingState, string> = {
  swinging: 'attacking',
  none: '',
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
  private readonly buttons = new Map<AbilityId, AbilityButton>();
  private readonly slots = new Map<StyleSlot, AbilityButton>();
  private readonly surge: AbilityButton;
  private readonly spells: AbilityButton[] = [];
  private readonly quick: AbilityButton;
  private readonly swap: AbilityButton;
  private readonly strength: AbilityButton;
  private readonly rally: AbilityButton;
  /** Whether the player gives the strengthenings that are wanting, one after another. */
  giving = false;
  /** The weapon the player may change to, for who has two; null for who has not. */
  other: string | null = null;
  private readonly cares = new Map<Care, AbilityButton>();
  /** The player's group (WP-2.220). */
  group: Company | null = null;
  /** Who was chosen for the player's heals and cares: a member, or the player; null for none. */
  chosen: string | null = null;
  private readonly groupFrames: GroupFrames;
  private readonly myFrame: HTMLDivElement;
  /** What lies on the player, and on the target (WP-2.214). */
  private readonly mySigns = new SignRow();
  private readonly targetSigns = new SignRow();
  private readonly charms = new Map<CharmSlot, AbilityButton>();
  private readonly holds: AbilityButton[] = [];
  private readonly free: AbilityButton;
  /** The signs over whoever is held, by its id. */
  private readonly heads = new Map<string, SignRow>();
  private readonly refusal: HTMLDivElement;
  private refusalAt = -Infinity;
  private readonly fallen: HTMLDivElement;
  private readonly floats: Float[] = [];
  private readonly floatLayer: HTMLDivElement;

  constructor(
    parent: HTMLElement,
    private readonly combat: Combat,
    private readonly playerId: string,
    actions: HudActions,
    touch: boolean,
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
    // 5 is _Second wind_'s.
    for (let i = 0; i < 8; i++) {
      const b = new AbilityButton(String(i < 4 ? i + 1 : i + 2), '', () => actions.spell(i));
      this.spells.push(b);
      bar.appendChild(b.el);
    }
    this.quick = new AbilityButton('4', 'Quick Cast', () => actions.quick());
    bar.appendChild(this.quick.el);
    this.swap = new AbilityButton('6', '', () => actions.swap());
    CHARM_SLOTS.forEach((slot, i) => {
      const b = new AbilityButton(String(i + 6), CHARM_NAMES[slot], () => actions.charm(slot));
      this.charms.set(slot, b);
    });
    STYLE_SLOTS.forEach((slot, i) => {
      const b = new AbilityButton(String(i + 1), SLOT_NAMES[slot], () => actions.slot(slot));
      this.slots.set(slot, b);
      bar.appendChild(b.el);
    });
    ABILITY_IDS.forEach((id, i) => {
      const { name } = combat.n.abilities[id];
      const b = new AbilityButton(String(i + 1), name, () => actions.ability(id));
      if (isStyle(id)) b.el.style.setProperty('--pg-style', styleColor(id));
      this.buttons.set(id, b);
      bar.appendChild(b.el);
    });
    bar.append(this.swap.el, ...[...this.charms.values()].map((b) => b.el));
    CARES.forEach((care, i) => {
      const b = new AbilityButton(String(i + 6), CARE_NAMES[care], () => actions.care(care));
      this.cares.set(care, b);
      bar.appendChild(b.el);
    });
    this.strength = new AbilityButton('0', 'Buffs', () => actions.strengthen());
    this.rally = new AbilityButton('−', '', () => actions.rally());
    bar.append(this.strength.el, this.rally.el);
    this.surge = new AbilityButton('9', 'Charge', () => actions.surge());
    bar.appendChild(this.surge.el);
    for (let i = 0; i < SECOND_PLACES; i++) {
      const b = new AbilityButton(HOLD_LETTERS[i], '', () => actions.hold(i));
      this.holds.push(b);
      bar.appendChild(b.el);
    }
    this.free = new AbilityButton('=', 'Break free', () => actions.breakFree());
    bar.appendChild(this.free.el);
    const tab = new AbilityButton('Tab', 'Target', () => actions.tab());
    tab.el.classList.add('pg-tab');
    bar.appendChild(tab.el);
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

    this.el.append(frames, this.groupFrames.el, bar, this.refusal, this.floatLayer, this.fallen);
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

  /** Chooses who the player's heals and cares go to; the same again leaves it to the rule. */
  choose(id: string): void {
    this.chosen = this.chosen === id ? null : id;
  }

  /** The members of the group, without the player. */
  private get friends(): Fighter[] {
    return this.group?.members.map((m) => m.fighter) ?? [];
  }

  /** The member that was chosen, if one was. */
  private get picked(): Fighter | null {
    return this.friends.find((f) => f.id === this.chosen) ?? null;
  }

  /** Whom the player guards, protects and steps in for: the chosen, or whoever is struck most easily. */
  get caredFor(): string | null {
    const { friends, picked } = this;
    if (picked) return picked.id;
    const me = this.combat.get(this.playerId);
    return (
      (this.group?.byWeakness(me)[0] ?? friends.find((f) => !f.dead) ?? friends[0])?.id ?? null
    );
  }

  /** Says what the player is over its bars. */
  setClass({ class: id, level }: Pick<Build, 'class' | 'level'>): void {
    const { one } = CLASSES[id].name;
    this.className.textContent = `You, ${one[0].toUpperCase()}${one.slice(1)} ${level}`;
  }

  /** Redraws the frames, the bar, the refusal and the numbers; `now` in the page's seconds. */
  update(now: number, project: Projector): void {
    const c = this.combat;
    const me = c.get(this.playerId);
    this.playerHealth.set(me.health, me.full);
    this.playerVigor.set(me.vigor, c.n.vigor.max);
    this.mySigns.show(signsOn(me, c.time));
    this.combatFlag.textContent = me.inCombat ? 'in combat' : '';
    this.fallen.hidden = !me.dead;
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
      // The mood first: the line is cut short where it runs out of the frame.
      const mood = t.dead ? null : this.moodOf?.(t.id);
      const parts = mood ? [mood] : [];
      parts.push(`${c.distance(me, t).toFixed(1)} m`);
      const state = c.swingState(this.playerId);
      // Out of a staff's reach is where a caster wants it, while its spells go so far.
      const far = me.spec.spells?.some((x) => c.distance(me, t) <= x.range);
      const s = state === 'range' && far ? '' : SWING_WORDS[state];
      if (s) parts.push(s);
      if (t.target !== this.playerId && this.group?.has(t.target) && !t.dead)
        parts.unshift(`on ${c.get(t.target!).name}`);
      setText(this.targetLine, parts.join(' · '));
      this.targetSigns.show(signsOn(t, c.time));
      this.targetSwing.show(
        c,
        !t.dead &&
          swingsOtherwise({ haste: c.hasteOf(t), swift: 0, might: t.might, critical: t.critical })
          ? t
          : null,
      );
    }

    if (this.chosen !== this.playerId && !this.picked) this.chosen = null;
    this.groupFrames.show(c, me, this.group, this.chosen);
    this.myFrame.classList.toggle(
      'pg-chosen',
      this.chosen === this.playerId && this.friends.length > 0,
    );
    const { caredFor } = this;
    for (const [care, b] of this.cares) {
      b.el.hidden = caredFor === null || !me.spec.cares?.[care];
      if (b.el.hidden) continue;
      const on = me.cares[care] !== null;
      const no = on ? null : c.checkCare(this.playerId, care, caredFor);
      b.show({
        cost: '',
        held: on,
        badge: '',
        short: no !== null,
        out: no?.reason === 'friendFar',
        title: `${CARE_TITLES[care]} (${b.key})`,
      });
      if (care === 'intercept') b.cooldown(me.interceptAt - c.time, c.n.care.intercept.wait);
    }
    this.swap.el.hidden = !this.other;
    if (this.other) this.swap.name = this.other;
    this.surge.el.hidden = !me.spec.surge;
    if (me.spec.surge) {
      const { lasts, speed } = c.n.surge;
      const left = me.surging === null ? 0 : me.surging - c.time;
      this.surge.show({
        cost: '',
        held: left > 0,
        badge: '',
        short: left <= 0 && c.checkSurge(this.playerId) !== null,
        out: false,
        title: `Charge (9): +${Math.round(100 * (speed - 1))}% speed · ${lasts} s · no slow, no stun`,
      });
      // What is left of the run first, then the wait.
      if (left > 0) this.surge.cooldown(left, lasts);
      else this.surge.cooldown(me.surgeAt - c.time, c.surgeWait(this.playerId));
    }
    const known = placed(me.spec.spells);
    const casts = known.length > 0;
    this.showCharms(me, t);
    this.showStrengths(me);
    this.showHolds(me);
    this.showCasting(me, known);
    const lines = c.styles === 'lines' || casts;
    for (const [slot, b] of this.slots) {
      b.el.hidden = !lines || casts;
      if (b.el.hidden) continue;
      const look = slotLook(c, this.playerId, slot, b.key);
      b.name = look.name;
      if (look.style) b.el.style.setProperty('--pg-style', heldColor(look.style.id));
      b.show(look);
    }
    for (const [id, b] of this.buttons) {
      b.el.hidden = lines && isStyle(id);
      if (id === 'secondWind') b.key = lines ? '5' : '3';
      const left = c.cooldown(this.playerId, id);
      const total = Math.max(c.n.globalCooldown, c.n.abilities[id].cooldown);
      b.cooldown(left, left > c.n.globalCooldown ? c.n.abilities[id].cooldown : total);
      b.show(abilityLook(c, this.playerId, id, b.key));
    }

    const age = now - this.refusalAt;
    this.refusal.style.opacity =
      age < REFUSAL_LIFE ? String(Math.min(1, (REFUSAL_LIFE - age) * 2)) : '0';

    this.showHeads(project);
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
      const head = who.feet.clone().addScaled(who.up, who.spec.height + 0.35);
      const at = project(head);
      if (!at) {
        f.el.style.visibility = 'hidden';
        continue;
      }
      f.el.style.visibility = 'visible';
      f.el.style.transform = `translate(${at.x}px, ${at.y - 48 * a}px) translate(-50%, -100%)`;
      f.el.style.opacity = String(a < 0.6 ? 1 : (1 - a) / 0.4);
    }
  }

  /**
   * Whom a heal for one goes to: who was chosen, or without a choice the most hurt of the group, null
   * for the player (D-1347); one that raises to who has fallen.
   */
  mended({ raises, heals }: Spell): string | null {
    const { friends, picked } = this;
    if (raises)
      return (picked?.dead ? picked : (friends.find((f) => f.dead) ?? friends[0]))?.id ?? null;
    if (picked && !picked.dead) return picked.id;
    if (this.chosen === this.playerId && !heals?.own) return null;
    const share = (f: Fighter) => f.health / f.full;
    const [most] = friends.filter((f) => !f.dead).sort((a, b) => share(a) - share(b));
    if (!most) return null;
    return heals?.own || share(most) < share(this.combat.get(this.playerId)) ? most.id : null;
  }

  /** The curses', the ward's and the chant's buttons (WP-2.213). */
  private showCharms(me: Fighter, target: Fighter | null): void {
    const { combat: c, playerId } = this;
    for (const [slot, b] of this.charms) {
      const spell = charmOffered(me, target, slot, c.time);
      // A Healer has the chant for the road beside its haste (`rallying`).
      b.el.hidden = !spell || tending(me.spec.spells);
      if (b.el.hidden || !spell) continue;
      b.name = spell.name;
      b.el.style.setProperty('--pg-style', SPELL_COLORS[spell.id].body);
      const look = spellLook(c, playerId, spell, b.key);
      const sung = me.charmed.chant?.spell.id === spell.id;
      b.show({ ...look, held: look.held || sung, badge: sung ? 'on' : look.badge });
      b.cooldown((me.spellAt.get(spell.id) ?? 0) - c.time, spell.waits ?? 1);
    }
  }

  /** What the button for the whole group casts now, null for who has none. */
  rallying(): Spell | null {
    const me = this.combat.get(this.playerId);
    const { spells = [] } = me.spec;
    if (!tending(spells)) return null;
    const on = me.target === null ? null : this.combat.get(me.target);
    const fights = me.inCombat || (on !== null && !on.dead);
    const haste = spells.find((s) => s.id === 'groupHaste');
    return (fights ? haste : undefined) ?? spells.find((s) => s.id === 'travel') ?? haste ?? null;
  }

  /** The friend that _Wake_ goes to: the chosen, or the first that sleeps; null for none. */
  sleeper(): string | null {
    const { time } = this.combat;
    const sleeps = (f: Fighter | null) => f?.holds.on('sleep', time) === true;
    const { picked } = this;
    return (sleeps(picked) ? picked : this.friends.find(sleeps))?.id ?? null;
  }

  /** The friend that a cure goes to: the chosen or the first that has what it ends, else the player. */
  private ailing(blights: boolean): string | null {
    const ails = (f: Fighter | null) =>
      f !== null && !f.dead && (f.ails.ill(this.combat.time) || (blights && !!f.ails.blight));
    const { picked } = this;
    if (ails(picked)) return picked!.id;
    if (ails(this.combat.get(this.playerId))) return this.playerId;
    return this.friends.find(ails)?.id ?? null;
  }

  /** The friend a spell of the second bar goes to; null for one that goes to the target, or for none. */
  helped({ does }: Spell): string | null {
    if (does?.kind === 'wake') return this.sleeper();
    return does?.kind === 'cure' ? this.ailing(does.blights) : null;
  }

  /** The buttons of the second bar (`placedSecond`), and of breaking free (WP-2.222). */
  private showHolds(me: Fighter): void {
    const { combat: c, playerId } = this;
    const places = placedSecond(me.spec.spells);
    for (const [i, b] of this.holds.entries()) {
      const spell = places[i];
      const kind = spell?.does?.kind;
      // Nobody has a use for _Wake_ alone.
      b.el.hidden = !spell || (kind === 'wake' && this.friends.length === 0);
      if (b.el.hidden || !spell) continue;
      b.name = spell.name;
      b.el.style.setProperty('--pg-style', SPELL_COLORS[spell.id].body);
      const helps = kind === 'wake' || kind === 'cure';
      const friend = this.helped(spell);
      const look = spellLook(c, playerId, spell, b.key, friend);
      const on = me.target === null ? null : c.get(me.target);
      const holds = kind === 'hold' && on !== null && !on.dead && c.hostile(me, on);
      const immune = holds && c.wouldHold(on.id, spell) <= 0;
      b.cooldown((me.spellAt.get(spell.id) ?? 0) - c.time, spell.waits ?? 1);
      if (helps) b.show({ ...look, short: look.short || friend === null });
      else b.show({ ...look, short: look.short || immune, badge: immune ? 'immune' : look.badge });
    }
    this.free.el.hidden = !me.spec.breaksFree;
    if (this.free.el.hidden) return;
    const { waits } = c.n.free;
    this.free.show({
      cost: '',
      held: false,
      badge: '',
      short: c.checkFree(playerId) !== null,
      out: false,
      title: `Break free (=): ends sleep, stun, root, slows, curses, wounds and illness · every ${waits / 60} min`,
    });
    this.free.cooldown(me.freeAt - c.time, waits);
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

  /** The strengthening that is wanting next, null for none. */
  wanting(): Wanting | null {
    return wanting(this.combat.get(this.playerId), this.friends, this.combat.time);
  }

  private showStrengths(me: Fighter): void {
    const { combat: c, playerId } = this;
    const all = (me.spec.spells ?? []).filter((s) => s.does?.kind === 'strengthen');
    const next = this.wanting();
    this.strength.el.hidden = !all.some((s) => s.id !== 'groupHaste');
    if (!this.strength.el.hidden) {
      const most = me.spec.concentration ?? 0;
      const look = next ? spellLook(c, playerId, next.spell, '0', next.friend) : null;
      const to = next?.friend ? c.get(next.friend).name : 'yourself';
      this.strength.el.style.setProperty('--pg-style', SPELL_COLORS.haste.body);
      this.strength.show({
        cost: most > 0 ? `${c.holding(playerId)}/${most}` : (look?.cost ?? ''),
        held: this.giving,
        badge: this.giving ? 'on' : next ? '' : 'all',
        short: !next || look!.short,
        out: look?.out ?? false,
        title: look ? `${look.title} · on ${to}` : 'Nothing is wanting (0)',
      });
    }
    const spell = this.rallying();
    this.rally.el.hidden = !spell;
    if (!spell) return;
    this.rally.name = spell.name;
    this.rally.el.style.setProperty('--pg-style', SPELL_COLORS[spell.id].body);
    const look = spellLook(c, playerId, spell, '−');
    const sung = me.charmed.chant?.spell.id === spell.id;
    this.rally.show({ ...look, held: look.held || sung, badge: sung ? 'on' : look.badge });
  }

  /** The spells' buttons, _Quick Cast_, the mana and the cast under way (WP-2.206). */
  private showCasting(me: Fighter, known: readonly (Spell | undefined)[]): void {
    const { combat: c, playerId } = this;
    this.playerMana.el.hidden = !me.spec.mana;
    this.el.classList.toggle('pg-casts', me.spec.mana !== undefined && me.spec.mana > 0);
    if (me.spec.mana) this.playerMana.set(me.mana, me.fullMana);
    this.spells.forEach((b, i) => {
      const spell = known[i];
      b.el.hidden = !spell;
      if (!spell) return;
      b.name = spell.name;
      b.el.style.setProperty('--pg-style', SPELL_COLORS[spell.id].body);
      b.show(spellLook(c, playerId, spell, b.key, this.mended(spell)));
      // The wait after an interruption, which Quick Cast passes over, or the spell's own.
      const broken = me.quick ? 0 : me.castAt - c.time;
      const own = (me.spellAt.get(spell.id) ?? 0) - c.time;
      if (own > broken) b.cooldown(own, spell.waits!);
      else b.cooldown(broken, c.n.casting.interrupted.waits);
    });
    this.quick.el.hidden = !me.spec.quickCast;
    if (me.spec.quickCast) {
      const { lasts, waits } = c.n.casting.quick;
      this.quick.show({
        cost: '',
        held: me.quick || me.casting?.quick === true,
        badge: me.quick ? 'next' : '',
        short: c.checkQuick(playerId) !== null,
        out: false,
        title: `Quick Cast (4): next spell in ${lasts} s, not interrupted · every ${waits} s`,
      });
      this.quick.cooldown(me.quickAt - c.time, waits);
    }
    const { casting } = me;
    this.castLine.hidden = !casting;
    if (!casting) return;
    const { spell, from, until, quick, target } = casting;
    const done = Math.min(1, (c.time - from) / (until - from));
    this.castLine.style.setProperty('--pg-style', SPELL_COLORS[spell.id].body);
    this.castFill.style.transform = `scaleX(${done.toFixed(3)})`;
    const left = Math.max(0, until - c.time).toFixed(1);
    const to =
      target !== playerId && (spell.heals || spell.raises)
        ? `, ${c.fighters.get(target)?.name}`
        : '';
    setText(this.castText, `${spell.name}${to}${quick ? ', quick' : ''} ${left} s`);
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
    el.style.marginTop = `${-over}px`;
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

class AbilityButton {
  readonly el: HTMLButtonElement;
  private readonly sweep: HTMLDivElement;
  private readonly secs: HTMLDivElement;
  private readonly badge: HTMLDivElement;
  private readonly cost: HTMLDivElement;
  private lastSecs = '';

  private readonly keyEl = div('pg-key');
  private readonly nameEl = div('pg-name');

  constructor(
    private at: string,
    name: string,
    act: () => void,
  ) {
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = 'pg-ability';
    this.keyEl.textContent = at;
    this.nameEl.textContent = name;
    this.cost = div('pg-cost');
    this.sweep = div('pg-sweep');
    this.secs = div('pg-secs');
    this.badge = div('pg-badge');
    this.el.append(this.sweep, this.keyEl, this.nameEl, this.cost, this.secs, this.badge);
    this.el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      act();
    });
  }

  get key(): string {
    return this.at;
  }

  set key(k: string) {
    this.at = k;
    setText(this.keyEl, k);
  }

  set name(n: string) {
    setText(this.nameEl, n);
  }

  show(look: Readonly<AbilityLook>): void {
    const { classList } = this.el;
    classList.toggle('pg-short', look.short);
    classList.toggle('pg-out', look.out);
    classList.toggle('pg-held', look.held);
    setText(this.badge, look.badge);
    setText(this.cost, look.cost);
    if (this.el.title !== look.title) this.el.title = look.title;
    const pressed = String(look.held);
    if (this.el.getAttribute('aria-pressed') !== pressed)
      this.el.setAttribute('aria-pressed', pressed);
  }

  /** `left` seconds of a cooldown of `total` seconds. */
  cooldown(left: number, total: number): void {
    const k = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    this.sweep.style.height = `${(100 * k).toFixed(1)}%`;
    const s = left > 0.05 ? (left >= 10 ? `${Math.ceil(left)}` : left.toFixed(1)) : '';
    if (s !== this.lastSecs) {
      this.lastSecs = s;
      this.secs.textContent = s;
    }
  }
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  if (cls) d.className = cls;
  return d;
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
