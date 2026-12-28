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
import { charmOffered, charmUntil, slotOf, wanting } from '../combat';
import type { Combat, Fighter, Refusal } from '../combat';
import type { Foe, Foes } from '../foes';
import { TANK_AND_ASSIST } from './lists';
import type { Aim, Plan, Role, Rule } from './lists';

export const GROUP = {
  /** The most there may be with the leader (D-1350), and how many the proving ground has. */
  most: 5,
  proving: 3,
  /** A member goes along once its place is `go` m off, until it is `stay` m from it. */
  go: 3,
  stay: 0.8,
  /** Its place: so far from the leader (m), and how far round from its back the first two are (rad). */
  place: 2.6,
  round: Math.PI / 4,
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
  /** A leader so far off (m) is run after, whatever is being cast. */
  left: 35,
} as const;

export const roleOf = (f: Fighter): Role => (f.spec.class ? CLASSES[f.spec.class].role : 'damage');

const share = (f: Fighter): number => f.health / f.full;

/** What a member keeps between two readings of its list. */
interface Mind {
  thinkAt: number;
  /** Whom it has to go to before it can help them. */
  errand: string | null;
  goes: boolean;
  /** It is about to cast, and has to stand still for it. */
  stands: boolean;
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
    this.minds.set(f.id, { thinkAt, errand: null, goes: false, stands: false });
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
    switch (aim) {
      case 'assist': {
        const { assist } = this;
        return assist === f ? null : this.targetOf(assist);
      }
      case 'leader':
        return this.targetOf(this.combat.fighters.get(this.leader) ?? null);
      case 'nearest':
        return near(after);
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

  /** One step of a member: its target, its list and its body. */
  step(m: Foe, dt: number): void {
    const { combat, foes } = this;
    const mind = this.minds.get(m.id)!;
    const f = m.fighter;
    if (foes.time >= mind.thinkAt) {
      mind.thinkAt = foes.time + GROUP.every;
      const after = this.attackers();
      const list = this.plan[roleOf(f)];
      const fights = after.length > 0 || this.all.some((g) => !g.dead && this.targetOf(g) !== null);
      let t: Fighter | null = null;
      // With its spear in hand it fights who is on it.
      if (m.arms[0] === 'spear') t = after.find((o) => o.target === f.id) ?? null;
      for (const aim of t ? [] : list.aims) if ((t = this.aim(f, aim, after))) break;
      if ((t?.id ?? null) !== f.target) combat.engage(m.id, t?.id ?? null);
      foes.setState(m, t ? 'chase' : fights ? 'alert' : 'rest');
      mind.errand = null;
      mind.stands = false;
      for (const rule of list.rules) {
        if (rule.when && (rule.when === 'fight') !== fights) continue;
        if (this.does(m, rule, t, mind)) break;
      }
    }
    this.move(m, mind, dt);
  }

  // --- The rules ------------------------------------------------------------------------------

  /** Does what a rule says; false where it does not fit. */
  private does(m: Foe, rule: Rule, t: Fighter | null, mind: Mind): boolean {
    const { combat } = this;
    const f = m.fighter;
    const now = combat.time;
    const { spells = [] } = f.spec;
    const own = (id: SpellId) => spells.find((s) => s.id === id);
    switch (rule.do) {
      case 'heal': {
        const hurt = this.all
          .filter((g) => !g.dead && share(g) < rule.under)
          .sort((a, b) => share(a) - share(b));
        if (hurt.length < (rule.many ?? 1)) return false;
        return rule.spells.some((id) => {
          const s = own(id);
          return !!s && this.casts(f, s, s.own ? null : hurt[0], mind);
        });
      }
      case 'raise': {
        const s = spells.find((x) => x.raises);
        const raised = (g: Fighter) =>
          this.members.some((m) => m.fighter !== f && m.fighter.casting?.target === g.id);
        const fallen = s && this.all.find((g) => g.dead && !raised(g));
        return !!fallen && this.casts(f, s, fallen, mind);
      }
      case 'recover':
        return (
          share(f) < rule.under &&
          combat.check(f.id, 'secondWind') === null &&
          combat.use(f.id, 'secondWind')
        );
      case 'care': {
        // Beside what else it does: a care takes no time. Each is for the first whom it reaches.
        const friends = this.byWeakness(f);
        for (const care of CARES) {
          const { reach } = combat.n.care[care];
          const friend = friends.find((g) => combat.distance(f, g) <= reach);
          if (friend && f.cares[care] !== friend.id && !combat.checkCare(f.id, care, friend.id))
            combat.care(f.id, care, friend.id);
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
        for (const slot of rule.slots) {
          const s = combat.offered(f.id, slot);
          if (s && slotOf(s) === slot && this.holds(f, s.id)) return true;
        }
        return false;
      }
      case 'charge':
        return (
          !!t &&
          combat.distance(f, t) > rule.over &&
          combat.checkSurge(f.id) === null &&
          combat.surge(f.id)
        );
      case 'quicken':
        if (f.quick || f.castAt <= now || combat.checkQuick(f.id)) return false;
        combat.quicken(f.id);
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
        }
        return false;
      }
      case 'curse': {
        const s = t && share(t) > rule.over ? charmOffered(f, t, 'curse', now) : null;
        if (!s || s.does?.kind === 'strengthen' || charmUntil(t, s.does!) > now) return false;
        return this.casts(f, s, null, mind);
      }
      case 'strike': {
        const strikes = spells
          .filter((s) => s.damage)
          .map((s) => ({ s, worth: (s.damage![0] + s.damage![1]) / s.cast }))
          .sort((a, b) => b.worth - a.worth);
        return !!t && strikes.some(({ s }) => this.casts(f, s, null, mind));
      }
      case 'ward': {
        const s = charmOffered(f, null, 'ward', now);
        if (!s || s.does?.kind === 'strengthen' || charmUntil(f, s.does!) > now) return false;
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
    const a =
      lead.heading + Math.PI + (k % 2 === 0 ? 1 : -1) * GROUP.round * (1 + Math.floor(k / 2));
    const e = l.e + Math.sin(a) * GROUP.place;
    const nn = l.nn + Math.cos(a) * GROUP.place;
    const dist = Math.hypot(e, nn);
    // Who only turns round does not send the others running to its new back.
    const still = lead.velocity.length() < 0.5 && l.dist < GROUP.place + GROUP.go;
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
    const all = (f.spec.spells ?? []).filter((s) => s.damage).map((s) => s.range);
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
