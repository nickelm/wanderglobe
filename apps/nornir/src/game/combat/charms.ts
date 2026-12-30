/**
 * What charms lay on fighters and how long it stays (WP-2.213; P-066, part E), a part of `Combat`:
 * curses, armor, wards and chants (`../classes/charms.ts`).
 *
 * - **A curse** replaces the same one on its target, unless that is the stronger; it angers whom it
 *   is laid on and begins a fight. Each of the three stands by itself.
 * - **A chant** is one at a time. It reaches its singer and the friends near it, again every so
 *   often, moving or fighting; it ends by the same key, by its singer's fall or, where it costs mana,
 *   for want of it. The travel chant ends as a fight begins, for whoever fights.
 * - **A ward** turns the first blow that would land, whole, with whatever its style does. The blow
 *   may still break off a cast. A spell goes through it.
 */
import type { Enchantment, Spell } from '../classes';
import type { ArmorOver, Attributes } from '../rules';
import type { Fighter } from './combat';
import type { CombatEvent } from './events';
import type { CombatNumbers } from './numbers';
import { isReadiness, Strengths } from './strengths';

/** What lies on a fighter by charms, each until when (s). */
export class Charmed {
  readonly curses: Record<'strength' | 'dexterity', { points: number; until: number }> = {
    strength: { points: 0, until: -Infinity },
    dexterity: { points: 0, until: -Infinity },
  };
  armor: (ArmorOver & { until: number }) | null = null;
  /** What makes it stronger (WP-2.219). */
  readonly strengths = new Strengths();
  /** Until when a ward waits for a blow; -Infinity without one. */
  ward = -Infinity;
  /** The speed of a travel chant, or of its own burst, on it until then. */
  travel = { speed: 1, until: -Infinity };
  /** What it sings itself, and when that goes round again. */
  chant: { spell: Spell; at: number } | null = null;

  /** The points its curses take from its attributes now, less what strengthens them; null for none. */
  less(now: number): Partial<Attributes> | null {
    const of = (id: 'strength' | 'dexterity') =>
      now < this.curses[id].until ? this.curses[id].points : 0;
    const more = this.strengths.gifts;
    const strength = of('strength') - (more.strength ?? 0);
    const dexterity = of('dexterity') - (more.dexterity ?? 0);
    const { quickness = 0 } = more;
    return strength || dexterity || quickness
      ? { strength, dexterity, ...(quickness ? { quickness: -quickness } : {}) }
      : null;
  }

  over(now: number): ArmorOver | undefined {
    const own = this.armor && now < this.armor.until ? this.armor : undefined;
    const { armor: more } = this.strengths.gifts;
    return more ? { factor: (own?.factor ?? 0) + more, absorbs: own?.absorbs ?? 0 } : own;
  }

  uncurse(): void {
    this.curses.strength = { points: 0, until: -Infinity };
    this.curses.dexterity = { points: 0, until: -Infinity };
  }

  clear(): void {
    this.uncurse();
    this.armor = this.chant = null;
    this.strengths.drop(() => true);
    this.ward = this.travel.until = -Infinity;
  }
}

/** What the charms ask of the combat they are a part of. */
export interface CharmsHost {
  readonly time: number;
  readonly n: CombatNumbers;
  readonly fighters: ReadonlyMap<string, Fighter>;
  emit(e: CombatEvent): void;
  distance(a: Fighter, b: Fighter): number;
  hostile(a: Fighter, b: Fighter): boolean;
  /** It is cursed by `by`, which begins a fight and angers it. */
  provoked(f: Fighter, by: Fighter): void;
}

type Chant = Extract<Enchantment, { kind: 'ward' | 'travel' }>;

export class Charms {
  constructor(private readonly host: CharmsHost) {}

  sings(f: Fighter, { id }: Spell): boolean {
    return f.charmed.chant?.spell.id === id;
  }

  /** A charm takes hold, or a chant that is sung already ends. */
  lay(from: Fighter, to: Fighter, spell: Spell): void {
    const { time } = this.host;
    const does = spell.does!;
    if (this.sings(from, spell)) return this.silence(from);
    if (this.host.hostile(from, to)) this.host.provoked(to, from);
    const { charmed } = to;
    switch (does.kind) {
      case 'curse': {
        const now = charmed.curses[does.attribute];
        if (time < now.until && now.points > does.points) break;
        charmed.curses[does.attribute] = { points: does.points, until: time + does.lasts };
        break;
      }
      case 'sloth':
        if (time < to.sluggishUntil && to.sluggish > does.share) break;
        to.sluggish = does.share;
        to.sluggishUntil = time + does.lasts;
        break;
      case 'burst':
        Object.assign(charmed.travel, { speed: does.speed, until: time + does.lasts });
        break;
      case 'armor':
        charmed.armor = { factor: does.factor, absorbs: does.absorbs, until: time + does.lasts };
        break;
      case 'strengthen': {
        const all = does.group ? [from, ...this.near(from)] : [to];
        const took = all.filter((f) => f.charmed.strengths.lay(spell, from.id, time));
        for (const f of took) this.tell(from, f, spell, true);
        return;
      }
      case 'ward':
      case 'travel':
        if (does.chant) {
          this.silence(from);
          charmed.chant = { spell, at: time + does.chant.every };
        }
        this.reach(from, does);
    }
    this.tell(from, to, spell, true);
  }

  /** One fighter's charms for a step that ends now. */
  step(f: Fighter): void {
    const { time } = this.host;
    const { charmed } = f;
    if (f.inCombat) charmed.travel.until = -Infinity;
    const { chant } = charmed;
    const less = charmed.strengths.step(time, (by) => {
      const g = this.host.fighters.get(by);
      return !g || g.dead ? null : this.host.distance(f, g);
    });
    if (less) f.health = Math.min(f.health, f.full);
    if (!chant) return;
    const does = chant.spell.does as Chant;
    if (does.kind === 'travel' && f.inCombat) return this.silence(f);
    if (time < chant.at - 1e-9) return;
    const { every, mana } = does.chant!;
    if (f.mana < mana) return this.silence(f);
    f.mana -= mana;
    chant.at += every;
    this.reach(f, does);
    if (does.kind === 'ward') this.tell(f, f, chant.spell, true, true);
  }

  /** Whether a ward turns a blow at a fighter; it is gone then. */
  turns(f: Fighter): boolean {
    if (this.host.time >= f.charmed.ward) return false;
    f.charmed.ward = -Infinity;
    return true;
  }

  /** Its own armor, wards and chant go with spells it has no longer. */
  unlearn(f: Fighter): void {
    const { charmed } = f;
    const has = (kind: Enchantment['kind']) => f.spec.spells?.some((s) => s.does?.kind === kind);
    if (!has('armor')) charmed.armor = null;
    if (charmed.chant && !f.spec.spells?.some((s) => s.id === charmed.chant!.spell.id))
      this.silence(f);
    if (!has('ward')) charmed.ward = -Infinity;
    // What it gave and cannot give any more, on whoever has it.
    for (const g of this.host.fighters.values())
      if (
        g.charmed.strengths.drop(
          (h) =>
            h.by === f.id && !isReadiness(h) && !f.spec.spells?.some((s) => s.id === h.spell.id),
        )
      )
        g.health = Math.min(g.health, g.full);
  }

  silence(f: Fighter): void {
    const { chant } = f.charmed;
    if (!chant) return;
    f.charmed.chant = null;
    if (chant.spell.does!.kind === 'travel') f.charmed.travel.until = -Infinity;
    this.tell(f, f, chant.spell, false);
  }

  /** The friends near one. */
  private near(from: Fighter): Fighter[] {
    const { host } = this;
    return [...host.fighters.values()].filter(
      (f) =>
        f !== from &&
        !f.dead &&
        f.spec.side === from.spec.side &&
        host.distance(f, from) <= host.n.casting.friends,
    );
  }

  /** A ward or a chant takes hold of its caster, and of the friends it goes to. */
  private reach(from: Fighter, does: Chant): void {
    const { host } = this;
    const near = this.near(from);
    if (does.kind === 'travel') {
      // A little longer than until the next, so that it never lapses between two.
      const until = host.time + does.chant.every + 1;
      for (const f of [from, ...near])
        if (!f.inCombat) Object.assign(f.charmed.travel, { speed: does.speed, until });
      return;
    }
    // Without the chant it is for one friend, the nearest that has none.
    const bare = near
      .filter((f) => f.charmed.ward <= host.time)
      .sort((a, b) => host.distance(a, from) - host.distance(b, from));
    const friends = does.chant ? near : does.friend ? bare.slice(0, 1) : [];
    for (const f of [from, ...friends]) f.charmed.ward = host.time + does.lasts;
  }

  private tell(from: Fighter, to: Fighter, spell: Spell, on: boolean, renewed = false): void {
    this.host.emit({
      type: 'enchant',
      time: this.host.time,
      id: from.id,
      target: to.id,
      spell: spell.id,
      does: spell.does!,
      on,
      ...(renewed ? { renewed } : {}),
    });
  }
}

/** What an interface offers in one place of its bar: the curses, one's own armor and ward, the chant for the road. */
export const CHARM_SLOTS = ['curse', 'ward', 'travel'] as const;
/** All but what strengthens, holds or makes ill, which have places of their own (`strengths.ts`, `holds.ts`, `ills.ts`). */
type Lone = Exclude<Enchantment, { kind: 'strengthen' | 'hold' | 'wake' | 'disease' | 'cure' }>;
export const isCharm = (does: Enchantment | undefined): does is Lone =>
  does !== undefined && does.kind in SLOT_OF;
export type CharmSlot = (typeof CHARM_SLOTS)[number];

const SLOT_OF: Readonly<Record<Lone['kind'], CharmSlot>> = {
  curse: 'curse',
  sloth: 'curse',
  armor: 'ward',
  ward: 'ward',
  travel: 'travel',
  burst: 'travel',
};

/** The place for charms that a spell belongs to; null for what is no charm. */
export const charmSlotOf = ({ does }: Pick<Spell, 'does'>): CharmSlot | null =>
  isCharm(does) ? SLOT_OF[does.kind] : null;

/** Until when a spell's own charm lies on whom it is for (s); -Infinity where it does not. */
export function charmUntil(on: Fighter | null, does: Lone): number {
  if (!on) return -Infinity;
  switch (does.kind) {
    case 'curse':
      return on.charmed.curses[does.attribute].until;
    case 'sloth':
      return on.sluggishUntil;
    case 'armor':
      return on.charmed.armor?.until ?? -Infinity;
    case 'ward':
      return on.charmed.chant?.spell.does!.kind === 'ward' ? Infinity : on.charmed.ward;
    case 'burst':
      return on.charmed.travel.until;
    case 'travel':
      return on.charmed.chant?.spell.does!.kind === 'travel' ? Infinity : -Infinity;
  }
}

/**
 * The spell a place offers `f` now: the first whose charm is not there yet and that need not be
 * waited for; else a chant that is on, which it ends, or the one whose charm ends first. Null where
 * it has none.
 */
export function charmOffered(
  f: Fighter,
  target: Fighter | null,
  slot: CharmSlot,
  now: number,
): Spell | null {
  const all = (f.spec.spells ?? []).filter((s) => charmSlotOf(s) === slot);
  const until = (s: Spell) => Math.max(now, charmUntil(s.own ? f : target, s.does as Lone));
  // A chant that is on comes first of those that lie there.
  const ends = (s: Spell) => (until(s) === Infinity ? 0 : until(s));
  const waits = (s: Spell) => (until(s) > now || (f.spellAt.get(s.id) ?? 0) > now ? 1 : 0);
  return all.sort((a, b) => waits(a) - waits(b) || (waits(a) ? ends(a) - ends(b) : 0))[0] ?? null;
}
