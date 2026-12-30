/**
 * A group of friends round its leader (WP-2.220; P-070, package 1): the record of who is in it, its
 * main assist, and how a member goes along, whom it fights and what it does, by the rules of a plan
 * (`lists.ts`). The members are `Foes`' bodies on the leader's side.
 *
 * - **Main assist.** The member whose target the others strike: the one that was chosen, or the first
 *   living tank, or the leader.
 * - **When.** The group fights while a foe is after one of it, or once its leader or its main assist
 *   has struck.
 * - **Going along.** Each member has its own place behind the leader. One that casts finishes its spell
 *   first, unless it is left too far behind.
 */
import { CARES, CLASSES } from '../classes';
import type { LineStyleId, Spell, SpellId } from '../classes';
import { charmOffered, charmUntil, isCharm, slotOf, wanting } from '../combat';
import type { Combat, Fighter, Refusal } from '../combat';
import type { Foe, Foes } from '../foes';
import { listFor } from './lists';
import type {
  Action,
  Aim,
  Condition,
  Foe as FoeOf,
  For,
  Plan,
  Role,
  Rule,
  State,
  Who,
} from './lists';
import { TANK_AND_ASSIST } from './plans';

export const GROUP = {
  /** The most there may be with the leader: five or eight is still open (D-1374). */
  most: 8,
  /** A member goes along once its place is `go` m off, until it is `stay` m from it. */
  go: 3,
  stay: 0.8,
  /** Its place, two in a row: so far behind the leader and to its side, and from row to row (m). */
  place: 2.6 * Math.SQRT1_2,
  row: 2,
  /** They help against what is within so far (m). */
  helps: 40,
  /** Fallen, one lies there so long (s), for whoever can raise it (WP-2.218). */
  lies: 300,
  /** A foe that near (m) is on it. */
  close: 6,
  /** How often a member reads its list (s). */
  every: 0.2,
  /** One with spells stands within this share of their reach, and a healer so far from others (m). */
  off: 0.8,
  near: 22,
  /** Foes so near each other (m) are a crowd: a burst reaches them. */
  crowd: 6,
  /** A hold has to last this many times its cast to be worth it. */
  worth: 2,
  /** A leader so far off (m) is run after, whatever is being cast. */
  left: 35,
} as const;

export const roleOf = (f: Fighter): Role => (f.spec.class ? CLASSES[f.spec.class].role : 'damage');

const SLOTS = ['follow', 'answer', 'place', 'plain'] as const;

const share = (f: Fighter): number => f.health / f.full;

/** What a player sees on a fighter at `now`. */
export function shows(f: Fighter, state: State, now: number): boolean {
  switch (state) {
    case 'asleep':
      return f.holds.on('sleep', now);
    case 'stunned':
      return f.holds.on('stun', now);
    case 'rooted':
      return f.rooted(now);
    case 'held':
      return f.rooted(now) || f.out(now) !== null;
    case 'slowed':
      return f.slowed(now);
    case 'cursed':
      return now < f.sluggishUntil || Object.values(f.charmed.curses).some((c) => now < c.until);
    case 'diseased':
      return f.ails.ill(now);
    case 'blighted':
      return f.ails.blight !== null;
    case 'casting':
      return f.casting !== null;
  }
}

/** What a member keeps between two readings of its list. */
interface Mind {
  thinkAt: number;
  /** Whom it has to go to before it can help them. */
  errand: string | null;
  goes: boolean;
  /** It is about to cast, and has to stand still for it; and the foe it has to face for that. */
  stands: boolean;
  faces: string | null;
  /** The rule it last did, and whether one was done beside the others: a care, another weapon. */
  did: Rule | null;
  beside: boolean;
}

export class Company {
  readonly members: Foe[] = [];
  /** The main assist that was chosen; null leaves it to the tank. */
  chosen: string | null = null;
  plan: Plan = TANK_AND_ASSIST;
  private readonly minds = new Map<string, Mind>();
  private readonly combat: Combat;

  constructor(
    readonly leader: string,
    private readonly foes: Foes,
  ) {
    this.combat = foes.combat;
  }

  add(f: Foe): void {
    this.members.push(f);
    const thinkAt = this.foes.time + (this.members.length % 5) * 0.04;
    this.minds.set(f.id, {
      thinkAt,
      errand: null,
      goes: false,
      stands: false,
      faces: null,
      did: null,
      beside: false,
    });
  }

  drop(f: Foe): void {
    const at = this.members.indexOf(f);
    if (at >= 0) this.members.splice(at, 1);
    this.minds.delete(f.id);
    if (this.chosen === f.id) this.chosen = null;
  }

  /** The leader and the members, in the order they came, the fallen included. */
  get all(): Fighter[] {
    const lead = this.combat.fighters.get(this.leader);
    return [...(lead ? [lead] : []), ...this.members.map((m) => m.fighter)];
  }

  has(id: string | null): boolean {
    return id !== null && (id === this.leader || this.minds.has(id));
  }

  get assist(): Fighter | null {
    const all = this.all.filter((f) => !f.dead);
    return (
      all.find((f) => f.id === this.chosen) ??
      all.find((f) => roleOf(f) === 'tank') ??
      all.find((f) => f.id === this.leader) ??
      all[0] ??
      null
    );
  }

  /** The foes that are after one of the group. */
  private attackers(): Fighter[] {
    const [one] = this.members;
    if (!one) return [];
    return [...this.combat.fighters.values()].filter(
      (o) => !o.dead && this.has(o.target) && this.combat.hostile(one.fighter, o),
    );
  }

  /**
   * Of those foes the ones that neither sleep nor are being put to sleep, by the leader too, or all
   * where all are: nobody wakes one without need.
   */
  private awake(after: readonly Fighter[]): readonly Fighter[] {
    const soon = this.toSleep();
    const up = after.filter((o) => !soon.has(o.id) && !shows(o, 'asleep', this.combat.time));
    return up.length ? up : after;
  }

  /** Whom the sleeps come to that are being cast. */
  private toSleep(): Set<string> {
    const soon = new Set<string>();
    for (const { casting: c, id } of this.all) {
      const at = c && this.combat.fighters.get(c.target);
      if (!at || c.spell.does?.kind !== 'hold' || c.spell.does.hold !== 'sleep') continue;
      const from = this.combat.get(id);
      for (const { f } of this.combat.inArea(from, at, c.spell)) soon.add(f.id);
    }
    return soon;
  }

  /** How many foes that fight stand so near a fighter that one burst reaches them. */
  private crowd(at: Fighter, after: readonly Fighter[]): number {
    return after.filter((o) => o.feet.distanceTo(at.feet) <= GROUP.crowd).length;
  }

  /**
   * The spell for a crowd and whom to cast it at, or its caster: where it holds the most that nobody
   * fights, two at the least. Null where there are not so many.
   */
  private crowdHold(
    f: Fighter,
    spells: readonly Spell[],
    after: readonly Fighter[],
  ): { s: Spell; at: Fighter } | null {
    const { combat } = this;
    const fought = new Set(this.all.filter((g) => !g.dead).map((g) => this.targetOf(g)?.id));
    const soon = this.toSleep();
    let best: { s: Spell; at: Fighter } | null = null;
    let most = 1;
    for (const s of spells) {
      const spare = after.filter(
        (o) =>
          !fought.has(o.id) &&
          !soon.has(o.id) &&
          !o.wound &&
          !shows(o, 'held', combat.time) &&
          combat.wouldHold(o.id, s) >= GROUP.worth * s.cast,
      );
      const middles = s.own
        ? [f]
        : spare.filter((o) => combat.distance(f, o) <= s.range && combat.sight(f, o));
      for (const at of middles) {
        const n = spare.filter((o) => o.feet.distanceTo(at.feet) <= s.area!).length;
        if (n > most) [best, most] = [{ s, at }, n];
      }
    }
    return best;
  }

  /** A foe to be held, whom that would take, near enough and in sight; null for none. */
  private toHold(
    f: Fighter,
    foe: Exclude<FoeOf, 'crowd'>,
    s: Spell,
    after: readonly Fighter[],
  ): Fighter | null {
    const { combat } = this;
    const fought = new Set(this.all.filter((g) => !g.dead).map((g) => this.targetOf(g)?.id));
    const meant = new Set(
      this.members.filter((m) => m.fighter !== f).map((m) => m.fighter.casting?.target),
    );
    const fits = after.filter((o) => {
      if (foe === 'spare' && (fought.has(o.id) || shows(o, 'held', combat.time) || o.wound))
        return false;
      if (foe === 'mine' && o.target !== f.id) return false;
      if (foe === 'casting' && !o.casting) return false;
      return (
        !meant.has(o.id) &&
        combat.distance(f, o) <= s.range &&
        combat.sight(f, o) &&
        combat.wouldHold(o.id, s) >= GROUP.worth * s.cast
      );
    });
    // It keeps to the one it is turning to or casts at.
    const now = this.minds.get(f.id)?.faces ?? f.casting?.target;
    return (
      fits.find((o) => o.id === now) ??
      fits.sort((a, b) => a.feet.distanceTo(f.feet) - b.feet.distanceTo(f.feet))[0] ??
      null
    );
  }

  /** Whom one fights: its target, alive, once it has struck or that is after one of the group. */
  private targetOf(f: Fighter | null): Fighter | null {
    const t = f?.target == null ? undefined : this.combat.fighters.get(f.target);
    if (!t || t.dead || !this.combat.hostile(f!, t)) return null;
    return f!.inCombat || this.has(t.target) ? t : null;
  }

  private aim(f: Fighter, aim: Aim, after: readonly Fighter[]): Fighter | null {
    const near = (all: readonly Fighter[]): Fighter | null => {
      let best: Fighter | null = null;
      let least: number = GROUP.helps;
      for (const o of all) {
        const dist = o.feet.distanceTo(f.feet);
        if (dist < least) [best, least] = [o, dist];
      }
      return best;
    };
    // Another's target is left alone while it sleeps and somebody else is awake.
    const attackers = this.attackers();
    const spared = (t: Fighter | null) =>
      t && attackers.includes(t) && !after.includes(t) ? null : t;
    switch (aim) {
      case 'assist': {
        const { assist } = this;
        return assist === f ? null : spared(this.targetOf(assist));
      }
      case 'leader':
        return spared(this.targetOf(this.combat.fighters.get(this.leader) ?? null));
      case 'nearest':
        return near(after);
      case 'mine':
        return near(after.filter((o) => o.target === f.id));
      case 'weakest': {
        const close = after.filter((o) => o.feet.distanceTo(f.feet) < GROUP.helps);
        return close.sort((a, b) => share(a) - share(b))[0] ?? null;
      }
      case 'loose': {
        // It keeps to a foe until that is after it, and goes on to one that is not.
        const loose = after.filter((o) => {
          const at = this.combat.fighters.get(o.target!);
          return at && at !== f && roleOf(at) !== 'tank';
        });
        const now = loose.find((o) => o.id === f.target);
        return now ?? near(loose);
      }
    }
  }

  /** The rule a member last did, for whoever writes its list. */
  did(id: string): Rule | null {
    return this.minds.get(id)?.did ?? null;
  }

  /** One step of a member that is asleep or stunned: of all its rules it can do one, break free. */
  struggle(m: Foe): void {
    const mind = this.minds.get(m.id)!;
    if (this.foes.time < mind.thinkAt) return;
    mind.thinkAt = this.foes.time + GROUP.every;
    const f = m.fighter;
    const after = this.attackers();
    const fights = after.length > 0;
    const { target } = f;
    const t = target === null ? null : (this.combat.fighters.get(target) ?? null);
    for (const rule of listFor(this.plan, f.spec.class, roleOf(f)).rules) {
      if (rule.act.do !== 'breakFree') continue;
      if (this.holdsFor(f, rule.when, t, fights, after) === undefined) continue;
      if (this.does(m, rule.act, t, null, mind, after)) mind.did = rule;
      return;
    }
  }

  /** One step of a member: its target, its list and its body. */
  step(m: Foe, dt: number): void {
    const { combat, foes } = this;
    const mind = this.minds.get(m.id)!;
    const f = m.fighter;
    if (foes.time >= mind.thinkAt) {
      mind.thinkAt = foes.time + GROUP.every;
      const after = this.attackers();
      const list = listFor(this.plan, f.spec.class, roleOf(f));
      const fights = after.length > 0 || this.all.some((g) => !g.dead && this.targetOf(g) !== null);
      let t: Fighter | null = null;
      // With its spear in hand it fights who is on it.
      if (m.arms[0] === 'spear') t = after.find((o) => o.target === f.id) ?? null;
      const awake = this.awake(after);
      for (const aim of t ? [] : list.aims) if ((t = this.aim(f, aim, awake))) break;
      if ((t?.id ?? null) !== f.target) combat.engage(m.id, t?.id ?? null);
      foes.setState(m, t ? 'chase' : fights ? 'alert' : 'rest');
      mind.errand = null;
      mind.stands = false;
      mind.faces = null;
      for (const rule of list.rules) {
        const them = this.holdsFor(f, rule.when, t, fights, after);
        if (them === undefined) continue;
        mind.beside = false;
        const done = this.does(m, rule.act, t, them, mind, after);
        if (done || mind.beside) mind.did = rule;
        if (done) break;
      }
    }
    this.move(m, mind, dt);
  }

  // --- The rules ------------------------------------------------------------------------------

  /** One of the group by its place in it, alive. */
  private one(f: Fighter, who: Who): Fighter | null {
    if (who === 'me') return f;
    if (who === 'assist') return this.assist;
    const all = this.all.filter((g) => !g.dead);
    if (who === 'leader') return all.find((g) => g.id === this.leader) ?? null;
    return all.find((g) => roleOf(g) === who && g !== f) ?? null;
  }

  /**
   * Whether all that a rule asks holds: then the friend it is about (`them`), or null where it is about
   * none; undefined where something does not hold.
   */
  private holdsFor(
    f: Fighter,
    when: readonly Condition[],
    t: Fighter | null,
    fights: boolean,
    after: readonly Fighter[],
  ): Fighter | null | undefined {
    let them: Fighter | null = null;
    const than = (value: number, under: boolean, limit: number) =>
      under ? value < limit : value > limit;
    for (const c of when)
      switch (c.is) {
        case 'fight':
        case 'rest':
          if (fights !== (c.is === 'fight')) return undefined;
          break;
        case 'hurt': {
          const hurt = this.all
            .filter((g) => !g.dead && share(g) < c.share)
            .sort((a, b) => share(a) - share(b));
          if (hurt.length < c.count) return undefined;
          them ??= hurt[0];
          break;
        }
        case 'fallen': {
          const raised = (g: Fighter) =>
            this.members.some((m) => m.fighter !== f && m.fighter.casting?.target === g.id);
          const fallen = this.all.find((g) => g.dead && !raised(g));
          if (!fallen) return undefined;
          them = fallen;
          break;
        }
        case 'health': {
          const of = c.of === 'target' ? t : this.one(f, c.of);
          if (!of || !than(share(of), c.under, c.share)) return undefined;
          if (c.of !== 'target') them ??= of;
          break;
        }
        case 'mana':
          if (!f.spec.mana || !than(f.mana / f.fullMana, c.under, c.share)) return undefined;
          break;
        case 'away':
          if (!t || !than(this.combat.distance(f, t), c.under, c.m)) return undefined;
          break;
        case 'after':
          if (!t || (t.target === f.id) !== c.me) return undefined;
          break;
        case 'state': {
          const { state, not = false } = c;
          const is = (g: Fighter | null) => g !== null && shows(g, state, this.combat.time);
          if (c.of === 'friend') {
            const one = this.all.find((g) => g !== f && !g.dead && is(g));
            if ((one !== undefined) === not) return undefined;
            if (one) them ??= one;
            break;
          }
          const of = c.of === 'target' ? t : this.one(f, c.of);
          if (!of || is(of) === not) return undefined;
          if (c.of !== 'target' && !not) them ??= of;
          break;
        }
        case 'kind':
          if (!t?.spec.class) return undefined;
          if ('role' in c ? roleOf(t) !== c.role : t.spec.class !== c.class) return undefined;
          break;
        case 'crowd': {
          const at = c.of === 'me' ? f : t;
          if (!at || this.crowd(at, after) < c.count) return undefined;
          break;
        }
        case 'beset': {
          const of = this.one(f, c.of);
          const on = of ? after.filter((o) => o.target === of.id).length : -1;
          if (c.count === 0 ? on !== 0 : on < c.count) return undefined;
          if (c.count > 0) them ??= of;
          break;
        }
      }
    return them;
  }

  /** Does what a rule says; false where it does not fit. */
  private does(
    m: Foe,
    act: Action,
    t: Fighter | null,
    them: Fighter | null,
    mind: Mind,
    after: readonly Fighter[],
  ): boolean {
    const { combat } = this;
    const f = m.fighter;
    const now = combat.time;
    const { spells = [] } = f.spec;
    const own = (id: SpellId) => spells.find((s) => s.id === id);
    switch (act.do) {
      case 'cast': {
        const whom = (on: For) => (on === 'them' ? them : this.one(f, on));
        const to = act.on ? whom(act.on) : null;
        if (act.on && !to) return false;
        return act.spells.some((id) => {
          const s = own(id);
          const atFoe =
            s &&
            (s.damage ||
              s.does?.kind === 'hold' ||
              s.does?.kind === 'disease' ||
              (isCharm(s.does) && !s.own));
          if (!s || (atFoe && !t) || this.lies(f, s, atFoe ? t : to)) return false;
          return this.casts(f, s, s.own || atFoe ? null : to, mind);
        });
      }
      case 'raise': {
        const s = spells.find((x) => x.raises);
        return !!s && !!them?.dead && this.casts(f, s, them, mind);
      }
      case 'secondWind':
        return combat.check(f.id, 'secondWind') === null && combat.use(f.id, 'secondWind');
      case 'breakFree':
        return combat.checkFree(f.id) === null && combat.breakFree(f.id);
      case 'hold': {
        const crowd = act.foe === 'crowd';
        const has = spells.filter(
          (x) => x.does?.kind === 'hold' && x.does.hold === act.hold && !!x.area === crowd,
        );
        if (!has.length) return false;
        // The cast under way goes on, whatever it is.
        if (f.casting) return has.includes(f.casting.spell);
        const one = act.foe === 'crowd' ? null : this.toHold(f, act.foe, has[0], after);
        const { s, at: foe } =
          (crowd ? this.crowdHold(f, has, after) : one && { s: has[0], at: one }) ?? {};
        if (!s || !foe) return false;
        const no = combat.checkSpell(f.id, s.id, foe.id);
        if (!no) return combat.cast(f.id, s.id, foe.id);
        if (no.reason !== 'moving' && no.reason !== 'facing') return false;
        mind.stands = true;
        mind.faces = foe.id;
        return true;
      }
      case 'keep': {
        const friend = this.one(f, act.on);
        const { care } = act;
        if (friend && friend !== f && f.cares[care] !== friend.id)
          if (!combat.checkCare(f.id, care, friend.id))
            mind.beside = combat.care(f.id, care, friend.id);
        return false;
      }
      case 'use':
        return !!t && f.held !== act.style && this.holds(f, act.style);
      case 'care': {
        // Beside what else it does: a care takes no time. Each is for the first whom it reaches.
        const friends = this.byWeakness(f);
        for (const care of CARES) {
          const { reach } = combat.n.care[care];
          const friend = friends.find((g) => combat.distance(f, g) <= reach);
          if (friend && f.cares[care] !== friend.id && !combat.checkCare(f.id, care, friend.id))
            if (combat.care(f.id, care, friend.id)) mind.beside = true;
        }
        return false;
      }
      case 'taunt': {
        if (!t || t.target === f.id) return false;
        const s = f.spec.styles?.findLast((x) => x.does?.kind === 'taunt');
        return !!s && this.holds(f, s.id);
      }
      case 'style': {
        if (f.held || !t) return false;
        for (const slot of SLOTS) {
          const s = combat.offered(f.id, slot);
          if (s && slotOf(s) === slot && this.holds(f, s.id)) return true;
        }
        return false;
      }
      case 'charge':
        return !!t && combat.checkSurge(f.id) === null && combat.surge(f.id);
      case 'quicken':
        if (f.quick || f.castAt <= now || combat.checkQuick(f.id)) return false;
        mind.beside = combat.quicken(f.id);
        return false;
      case 'swap': {
        const [main] = m.arms;
        if (main !== 'bow' && main !== 'spear') return false;
        const near = this.attackers().some(
          (o) => o.target === f.id && combat.distance(f, o) < GROUP.close,
        );
        // Not for one arrow's or one blow's sake: it was struck, or all is quiet round it.
        if (main === 'bow' ? near && f.castAt > now : !near) {
          this.foes.rearm(m, [main === 'bow' ? 'spear' : 'bow']);
          f.swingAt = Math.max(f.swingAt, now + 1);
          mind.beside = true;
        }
        return false;
      }
      case 'curse': {
        const s = t ? charmOffered(f, t, 'curse', now) : null;
        if (!t || !s || !isCharm(s.does) || charmUntil(t, s.does) > now) return false;
        return this.casts(f, s, null, mind);
      }
      case 'strike': {
        const strikes = spells
          .filter((s) => s.damage && !s.area && !s.over)
          .map((s) => ({ s, worth: (s.damage![0] + s.damage![1]) / s.cast }))
          .sort((a, b) => b.worth - a.worth);
        return !!t && strikes.some(({ s }) => this.casts(f, s, null, mind));
      }
      case 'burst': {
        const { round = false } = act;
        const at = round ? f : t;
        if (!at) return false;
        const soon = this.toSleep();
        const wakes = (s: Spell) =>
          combat
            .inArea(f, at, s)
            .some(({ f: o }) => soon.has(o.id) || shows(o, 'asleep', combat.time));
        return spells
          .filter((s) => s.damage && s.area && !s.over && !!s.own === round)
          .some((s) => !wakes(s) && this.casts(f, s, null, mind));
      }
      case 'ward': {
        const s = charmOffered(f, null, 'ward', now);
        if (!s || !isCharm(s.does) || charmUntil(f, s.does) > now) return false;
        return this.casts(f, s, null, mind);
      }
      case 'haste': {
        const s = own('groupHaste');
        const lacks = (g: Fighter) => !g.dead && !g.charmed.strengths.has(s!, now, 2);
        return !!s && this.all.some(lacks) && this.casts(f, s, null, mind);
      }
      case 'strengthen': {
        const friends = this.all.filter((g) => g !== f);
        const next = wanting(f, friends, now);
        const to = next?.friend ? combat.get(next.friend) : null;
        return !!next && this.casts(f, next.spell, to, mind);
      }
    }
  }

  /**
   * Whether what goes on by itself lies there already, on all it would come to, or would wake a foe that
   * sleeps: then it is not cast.
   */
  private lies(f: Fighter, s: Spell, on: Fighter | null): boolean {
    const { combat } = this;
    const { time } = combat;
    if (f.casting?.spell === s) return false;
    if (s.heals?.over) {
      const all = s.heals.to === 'one' ? [on ?? f] : this.all.filter((g) => !g.dead);
      return all.every((g) => g.ails.renewal !== null || g.health >= g.full);
    }
    const disease = s.does?.kind === 'disease';
    if (!s.over && !disease) return false;
    const reached = combat.inArea(f, s.own ? f : on!, s).map((x) => x.f);
    const has = (g: Fighter) => (disease ? g.ails.ill(time) : g.ails.blight !== null);
    return reached.every(has) || (!!s.area && reached.some((g) => shows(g, 'asleep', time)));
  }

  private holds(f: Fighter, id: LineStyleId): boolean {
    if (f.held === id) return true;
    if (this.combat.checkStyle(f.id, id)) return false;
    return this.combat.useStyle(f.id, id);
  }

  /**
   * Casts a spell if it may now. Where the friend is only too far off or out of sight, it goes there,
   * and where it still moves, it waits for its feet: both are doing it.
   */
  private casts(f: Fighter, s: Spell, friend: Fighter | null, mind: Mind): boolean {
    const { combat } = this;
    if (f.casting && s.cast > 0) return true;
    const to = friend && friend !== f ? friend.id : null;
    if (to && (combat.distance(f, friend!) > s.range || !combat.sight(f, friend!))) {
      mind.errand = to;
      return true;
    }
    const no: Refusal | null = combat.checkSpell(f.id, s.id, to);
    if (!no) return combat.cast(f.id, s.id, to);
    mind.stands = no.reason === 'moving';
    return mind.stands;
  }

  /** Whom one cares for, in order: the healers, then whoever wears the least, and no other tank. */
  byWeakness(f: Fighter): Fighter[] {
    const weight = (g: Fighter) =>
      roleOf(g) === 'healer'
        ? -1
        : ['cloth', 'leather', 'mail', 'plate'].indexOf(g.spec.guard?.armor?.weight ?? 'cloth');
    const others = this.all.filter((g) => g !== f && !g.dead && roleOf(g) !== 'tank');
    return others.sort((a, b) => weight(a) - weight(b));
  }

  // --- Its body -------------------------------------------------------------------------------

  private move(m: Foe, mind: Mind, dt: number): void {
    const { foes, combat } = this;
    const f = m.fighter;
    const lead = combat.fighters.get(this.leader);
    if (!lead) return foes.halt(m, dt);
    const t = foes.targetOf(m);
    const l = foes.toward(m, lead.feet);
    if (f.casting && l.dist < GROUP.left) {
      const at = combat.fighters.get(f.casting.target);
      if (at && at !== f) foes.face(m, at);
      return foes.halt(m, dt);
    }
    const pace = f.speedFactor(combat.time);
    const run = Math.min(m.top, Math.max(m.n.speed.chase, 1.1 * lead.velocity.length()));
    const faced = mind.faces === null ? undefined : combat.fighters.get(mind.faces);
    if (faced) {
      foes.face(m, faced);
      return foes.halt(m, dt);
    }
    const errand = mind.errand === null ? undefined : combat.fighters.get(mind.errand);
    if (errand) return this.goTo(m, errand, 2, run * pace, dt);
    // For a spell it stops, but not while a leader who fights nobody goes on.
    if (mind.stands && !t && (m.state === 'alert' || lead.velocity.length() < 0.5))
      return foes.halt(m, dt);
    if (t) {
      const reach = this.reachOf(f);
      if (reach === null) return this.close(m, t, l, pace, dt);
      if (combat.distance(f, t) > reach * GROUP.off || !combat.sight(f, t))
        return this.goTo(m, t, 2, run * pace, dt);
      foes.face(m, t);
      return foes.halt(m, dt);
    }
    if (m.state === 'alert') {
      // A healer: near enough to all, and where it stands while it is.
      const far = this.all.find((g) => !g.dead && f.feet.distanceTo(g.feet) > GROUP.near);
      if (far) return this.goTo(m, far, 2, run * pace, dt);
      const at = this.targetOf(this.assist);
      if (at) foes.face(m, at);
      return foes.halt(m, dt);
    }
    // Along with the leader, each at its own place behind it.
    const k = this.members.indexOf(m);
    const side = (k % 2 === 0 ? -1 : 1) * GROUP.place;
    const back = GROUP.place + Math.floor(k / 2) * GROUP.row;
    const [sin, cos] = [Math.sin(lead.heading), Math.cos(lead.heading)];
    const e = l.e - sin * back + cos * side;
    const nn = l.nn - cos * back - sin * side;
    const dist = Math.hypot(e, nn);
    // Who only turns round does not send the others running to its new back.
    const still = lead.velocity.length() < 0.5 && l.dist < back + GROUP.go;
    mind.goes = dist > (mind.goes ? GROUP.stay : GROUP.go) && (mind.goes || !still);
    if (!mind.goes) return foes.halt(m, dt);
    foes.drive(m, e / dist, nn / dist, Math.min(run, 1 + dist * 2) * pace, dt);
  }

  private goTo(m: Foe, to: Fighter, off: number, speed: number, dt: number): void {
    const { e, nn, dist } = this.foes.toward(m, to.feet);
    if (dist <= off) return this.foes.halt(m, dt);
    this.foes.drive(m, e / dist, nn / dist, speed, dt);
  }

  /** How far one's strikes go (m), the shortest of those it has; null for one that fights hand to hand. */
  private reachOf(f: Fighter): number | null {
    const all = (f.spec.spells ?? []).filter((s) => s.damage && !s.own).map((s) => s.range);
    // A close shot is for who is close; nobody runs up for it.
    return all.length ? Math.max(Math.min(...all), 25) : null;
  }

  /** Up to a foe: a tank to its side, seen from the leader; any other behind it, when it looks elsewhere. */
  private close(m: Foe, t: Fighter, l: { e: number; nn: number }, pace: number, dt: number): void {
    const { foes, combat } = this;
    const f = m.fighter;
    const { e, nn, dist } = foes.toward(m, t.feet);
    const behind = roleOf(f) !== 'tank' && t.target !== f.id;
    const k = this.members.indexOf(m);
    const a = behind
      ? t.heading + Math.PI + (k % 2 === 0 ? 0.35 : -0.35)
      : Math.atan2(l.e - e, l.nn - nn) + Math.PI / 2;
    const ring = t.spec.radius + f.spec.radius + m.n.stand;
    const se = e + Math.sin(a) * ring;
    const sn = nn + Math.cos(a) * ring;
    const sd = Math.hypot(se, sn);
    const reach = combat.distance(f, t) <= m.n.swing.reach;
    if (reach || dist < ring * 2) foes.face(m, t);
    if (sd < m.n.slot.hold || (reach && foes.striking(m))) return foes.halt(m, dt);
    let de = se / sd;
    let dn = sn / sd;
    // Round the foe and not through it.
    if (dist < ring * 2.5 && sd > ring && dist > 0.1) {
      const side = e * sn - nn * se > 0 ? 1 : -1;
      de -= (side * nn) / dist;
      dn += (side * e) / dist;
      const n = Math.hypot(de, dn) || 1;
      de /= n;
      dn /= n;
    }
    foes.drive(m, de, dn, Math.min(m.n.speed.chase, Math.max(1.5, sd * 4)) * pace, dt, reach);
  }
}
