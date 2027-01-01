/**
 * What strengthens a fighter (WP-2.219; P-066, part F), a part of what charms lay on it.
 *
 * One spell lies once on a fighter: the greater of two casters'. A held one is felt while its caster
 * lives and is within `CASTING.holds` m, and comes back as it draws near again; it ends with its
 * caster's fall. Gifts of one kind from several spells add up, but for haste, of which the greatest
 * counts, two of one kind (`ONE_OF`), of which the greater does, and what a blow adds, of which the second counts by half, the third by a quarter.
 */
import { CASTING, ONE_OF } from '../classes';
import type { Gifts, Spell, Strengthening } from '../classes';
import type { Fighter } from './combat';

export interface Held {
  spell: Spell;
  does: Strengthening;
  by: string;
  /** Infinity for one that is held. */
  until: number;
  /** Whether its caster is near enough, for one that is held. */
  felt: boolean;
}

/** Whether it is of what makes one ready (`Combat.strengthen`): held by nobody, and without an end. */
export const isReadiness = (h: Held): boolean =>
  h.does.holds === undefined && h.does.lasts === undefined;

const size = (g: Gifts): number => Object.values(g).reduce((s: number, x: number) => s + x, 0);
const EMPTY: Readonly<Gifts> = {};

export class Strengths {
  readonly held = new Map<string, Held>();
  private sum: Readonly<Gifts> = EMPTY;

  /** All of it that is felt now. */
  get gifts(): Readonly<Gifts> {
    return this.sum;
  }

  /** How many lie on it. */
  get size(): number {
    return this.held.size;
  }

  /** Whether this spell, as great as that or greater, lies here for `ahead` s more. */
  has(spell: Spell, now: number, ahead = 0): boolean {
    const h = this.held.get(spell.id);
    if (!h || h.until <= now + ahead) return false;
    return size(h.does.gives) >= size((spell.does as Strengthening).gives) - 1e-9;
  }

  /** False where a greater one lies here already. */
  lay(spell: Spell, by: string, now: number): boolean {
    const old = this.held.get(spell.id);
    if (old && old.by !== by && this.has(spell, now)) return false;
    const does = spell.does as Strengthening;
    const until = does.lasts === undefined ? Infinity : now + does.lasts;
    this.held.set(spell.id, { spell, does, by, until, felt: true });
    this.add();
    return true;
  }

  /** Ends all that `ends` says; true where something did. */
  drop(ends: (h: Held) => boolean): boolean {
    let any = false;
    for (const [id, h] of this.held) if (ends(h)) any = this.held.delete(id);
    if (any) this.add();
    return any;
  }

  /** For a step that ends now: what has run out, and what is felt. `far`: how far a caster is (m), null if it is gone. True where something changed. */
  step(now: number, far: (by: string) => number | null): boolean {
    if (this.held.size === 0) return false;
    const ended = this.drop(
      (h) => h.until <= now || (h.does.holds !== undefined && far(h.by) === null),
    );
    let changed = false;
    for (const h of this.held.values()) {
      const felt = h.does.holds === undefined || far(h.by)! <= CASTING.holds;
      changed ||= felt !== h.felt;
      h.felt = felt;
    }
    if (changed) this.add();
    return ended || changed;
  }

  /** What each that is felt adds to one kind of gift, the greatest first where not all of them count whole. */
  parts(kind: keyof Gifts): { held: Held; adds: number }[] {
    const all = [...this.held.values()].flatMap((h) => {
      const adds = h.felt && !this.lesser(h) ? h.does.gives[kind] : undefined;
      return adds === undefined ? [] : [{ held: h, adds }];
    });
    if (kind !== 'haste' && kind !== 'edge') return all;
    all.sort((a, b) => b.adds - a.adds);
    return all.map(({ held, adds }, i) => ({
      held,
      adds: kind === 'edge' ? adds / 2 ** i : i === 0 ? adds : 0,
    }));
  }

  /** Whether the other of its kind lies here too, and is felt in its place. */
  lesser({ spell, felt }: Held): boolean {
    return ONE_OF.some(([a, b]) => {
      if (!felt || (spell.id !== a && spell.id !== b)) return false;
      const [one, other] = [this.held.get(a), this.held.get(b)];
      if (!one?.felt || !other?.felt) return false;
      return (size(one.does.gives) < size(other.does.gives) ? a : b) === spell.id;
    });
  }

  private add(): void {
    const kinds = new Set(
      [...this.held.values()].flatMap((h) => Object.keys(h.does.gives) as (keyof Gifts)[]),
    );
    const sum: Gifts = {};
    for (const kind of kinds) {
      const parts = this.parts(kind);
      if (parts.length) sum[kind] = parts.reduce((s, x) => s + x.adds, 0);
    }
    this.sum = sum;
  }
}

/** How much of its concentration a fighter uses. */
export function holding(by: string, all: Iterable<Fighter>): number {
  let n = 0;
  for (const f of all)
    for (const h of f.charmed.strengths.held.values()) if (h.by === by) n += h.does.holds ?? 0;
  return n;
}

/** A strengthening that is wanting, and on whom: null for its caster itself. */
export interface Wanting {
  spell: Spell;
  friend: string | null;
}

/**
 * The next strengthening that `f` has, and one of `friends` or itself has not, friends first; null
 * where none is wanting. What lasts for seconds only is never offered: that is for the fight.
 */
export function wanting(f: Fighter, friends: readonly Fighter[], now: number): Wanting | null {
  const spells = (f.spec.spells ?? []).filter(
    (s) => s.does?.kind === 'strengthen' && (s.does.lasts ?? Infinity) >= 60,
  );
  for (const g of [...friends.filter((x) => !x.dead), f])
    for (const spell of spells) {
      const does = spell.does as Strengthening;
      if (spell.own && !does.group && g !== f) continue;
      // Half a minute before it runs out it is wanting again.
      if (!g.charmed.strengths.has(spell, now, 30)) return { spell, friend: g === f ? null : g.id };
    }
  return null;
}
