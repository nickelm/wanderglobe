/**
 * What the combat rules tell their host (D-054's rule: the rules lead, the animation follows).
 * The page drains these each frame and draws them: a wind-up leans the figure back, a
 * hit flashes the target and floats its number, a refusal shows its reason. Every event carries
 * the rules' clock (`time`, s) and the fighter it concerns (`id`).
 */
import type { Care, Enchantment, Hold, LineStyleId, SpellId } from '../classes';
import { isSpell, spellName } from '../classes';
import type { Avoided } from '../rules';
import { COMBAT } from './numbers';
import type { AbilityId, AttackId, StyleId } from './numbers';

/** Why an action did not happen. */
export type RefusalReason =
  | 'dead'
  | 'globalCooldown'
  | 'cooldown'
  | 'vigor'
  | 'noTarget'
  | 'noTargetAhead'
  | 'notHostile'
  | 'targetDead'
  | 'sight'
  | 'range'
  | 'facing'
  /** Nearer than a charge may begin (WP-2.170), and no charge there is to make. */
  | 'near'
  | 'noCharge'
  /** A style whose opening is not there (WP-2.197). */
  | 'opening'
  | 'stunned'
  | 'asleep'
  /** Breaking free, where nothing holds or hampers one (WP-2.222). */
  | 'free'
  /** Something keeps it where it is: a root, a sleep. */
  | 'held'
  /** A care for a friend (WP-2.198): not its class's yet, no friend, too far from it, no shield. */
  | 'notLearned'
  | 'noFriend'
  | 'noneFallen'
  | 'concentration'
  | 'friendFar'
  | 'noShield'
  /** A spell (WP-2.206): short of mana, on the move, or a blow has just broken one off. */
  | 'mana'
  | 'moving'
  | 'interrupted'
  /** A chant for the road, in a fight (WP-2.213). */
  | 'fighting'
  /** An attack with a bow in hand (D-1665). */
  | 'bow';

/** An action the player asks for: an ability, Tab, or a selection. */
export type CombatAction =
  | AbilityId
  | LineStyleId
  | Care
  | SpellId
  | 'quickCast'
  | 'surge'
  | 'sprint'
  | 'attack'
  | 'breakFree'
  | 'tab'
  | 'select';

/** What may be held for the next swing: one of the two styles, or one of a line's. */
export type HeldStyle = StyleId | LineStyleId;

/**
 * Why a blow under way did not land (D-1066): who was to take it is dead, or its striker is, or one
 * of the two was stood up anew (`Combat.revive`). Or, by the rules' chances (WP-2.196), it was evaded,
 * parried or blocked, or missed.
 */
export type MissReason = 'targetDead' | 'interrupted' | Undone;
/** A blow that was struck and did nothing: by a chance, or turned by a ward (WP-2.213). */
export type Undone = Avoided | 'turned';

/** Whether a blow was struck and came to nothing by one of the chances, or by a ward. */
export const isAvoided = (r: MissReason): r is Undone => r !== 'targetDead' && r !== 'interrupted';

/** How a cast ended (WP-2.206): let go, or what broke it off. */
export type CastEnd =
  | 'done'
  /** A blow interrupted it. */
  | 'struck'
  | 'moved'
  | 'stunned'
  /** Its target fell or left, or was out of sight or behind the caster as it ended. */
  | 'target'
  | 'sight'
  | 'facing'
  /** The caster fell, or was stood up anew. */
  | 'death';

/** How a sleep, a root or a stun ended (WP-2.222): by its time, a blow, a friend, or its own strength. */
export type HoldEnd = 'time' | 'broken' | 'woken' | 'freed';

/** How a charge ended (WP-2.170). */
export type ChargeEnd =
  /** At its target. */
  | 'arrived'
  /** Its target fell or left the fight, or the charger took another or none. */
  | 'target'
  /** Its own rules broke it off, or it fell. */
  | 'broken'
  /** The ground or what stands on it let it no farther. */
  | 'blocked'
  /** It had its time (`COMBAT.charge.most`). */
  | 'time';

/** How the style a fighter holds for its next swing changed (WP-2.173). */
export type HeldHow =
  /** Chosen, in place of another or of none. */
  | 'chosen'
  /** Chosen again, and so let go. */
  | 'letGo'
  /** It has gone with the swing whose wind-up is told next. */
  | 'struck'
  /** The vigor did not reach as the swing began, and a plain blow went; the refusal is told too. */
  | 'vigor'
  /** Its opening was gone as the swing began, and a plain blow went; told too. */
  | 'opening'
  | 'death'
  | 'revive'
  /** The rule changed (`Combat.setStyles`). */
  | 'mode';

/** How a sprint ended: as asked, out of endurance, by standing still, or as its runner fell. */
export type SprintEnd = 'asked' | 'spent' | 'rested' | 'death';

/** How a fighter's target changed. */
export type TargetHow =
  | 'tab'
  | 'click'
  | 'clear'
  | 'lost'
  | 'retaliate'
  | 'death'
  /** A fighter's own rules took the target (a wolf's aggro, WP-2.127). */
  | 'aggro'
  /** The target left the fight (`Combat.remove`). */
  | 'gone';

export type CombatEvent =
  | { type: 'target'; time: number; id: string; target: string | null; how: TargetHow }
  /** An ability went off at once. A style that goes with the swing has none: its wind-up tells of it. */
  | { type: 'use'; time: number; id: string; ability: AbilityId; vigor: number }
  /** What is held for the next swing now, null for nothing, and what was before. */
  | {
      type: 'held';
      time: number;
      id: string;
      style: HeldStyle | null;
      was: HeldStyle | null;
      how: HeldHow;
    }
  | {
      type: 'windup';
      time: number;
      id: string;
      target: string;
      ability: AttackId;
      /** Seconds until the blow lands. */
      duration: number;
      /** The style of a line that goes with it; `ability` is then the one of the two it looks like. */
      line?: LineStyleId;
    }
  | {
      type: 'hit';
      time: number;
      id: string;
      target: string;
      ability: AttackId;
      amount: number;
      /** The target's health after the blow. */
      health: number;
      /** There, and true, on a critical hit (`Fighter.critical`); `amount` has it in already. */
      critical?: true;
      /**
       * There on a blow that a style went with, `ability` (WP-2.173): the points of `amount` that are
       * the style's, 0 for one that adds none. The rest is the plain blow.
       */
      style?: number;
      line?: LineStyleId;
      /** The spell it is, where `ability` is `spell`. */
      spell?: SpellId;
      /** Of `amount`: what the weapon in the left hand did, and what the critical hit added (D-1668). */
      second?: number;
      more?: number;
    }
  | {
      type: 'miss';
      time: number;
      id: string;
      target: string;
      ability: AttackId;
      reason: MissReason;
      /** Whose shield blocked it, where another's than the target's. */
      by?: string;
    }
  | {
      type: 'slow';
      time: number;
      id: string;
      target: string;
      factor: number;
      duration: number;
      /** There where the same blow has told of a `hit` just before: a style with the swing (WP-2.173). */
      hit?: true;
    }
  | { type: 'slowEnd'; time: number; id: string }
  /** It begins a spell (WP-2.206), over in `duration` s. */
  | {
      type: 'cast';
      time: number;
      id: string;
      target: string;
      spell: SpellId;
      duration: number;
      quick: boolean;
    }
  /** Its cast is over; the `hit` comes next where it was let go. */
  | {
      type: 'castEnd';
      time: number;
      id: string;
      target: string;
      spell: SpellId;
      quick: boolean;
      how: CastEnd;
    }
  /**
   * A charm takes hold of `target` (WP-2.213): a curse, or its caster's own armor, ward or chant. `on`
   * is false for a chant that ends, by its singer, by a fight or for want of mana. A ward that a chant
   * renews is told of as `renewed`.
   */
  | {
      type: 'enchant';
      time: number;
      id: string;
      target: string;
      spell: SpellId;
      does: Enchantment;
      on: boolean;
      renewed?: true;
    }
  /** Its _Charge_ begins or is over (WP-2.205): it runs faster, and nothing holds it. */
  | { type: 'surge'; time: number; id: string; on: boolean; duration: number }
  /** It sprints from now (D-1580), or no longer, and why. */
  /** It was told to swing at its target, or to leave off (`Combat.attack`). */
  | { type: 'attack'; time: number; id: string; on: boolean; target: string | null }
  | { type: 'sprint'; time: number; id: string; on: true }
  | { type: 'sprint'; time: number; id: string; on: false; how: SprintEnd }
  /** It cares for a friend from now, or no longer (WP-2.198). */
  | { type: 'care'; time: number; id: string; care: Care; friend: string; on: boolean }
  /** It took a blow of `from` that was meant for `friend`: the `hit` comes next, on it. */
  | { type: 'intercept'; time: number; id: string; friend: string; from: string }
  /** Asleep, rooted or stunned: by a spell (WP-2.222), or by a line's style after its `hit` (WP-2.197). */
  | { [H in Hold]: { type: H; time: number; id: string; target: string; duration: number } }[Hold]
  /** `still`: something else keeps it from doing anything yet. */
  | { [H in Hold]: { type: `${H}End`; time: number; id: string; how: HoldEnd; still?: true } }[Hold]
  /** It has broken free of all that held or hampered it. */
  | { type: 'free'; time: number; id: string }
  /** What else a line's style did to whom it hit. */
  | { type: 'wound'; time: number; id: string; target: string; points: number; duration: number }
  | { type: 'slowSwing'; time: number; id: string; target: string; share: number; duration: number }
  /** A wound's tick; `health` is what is left. */
  | {
      type: 'bleed';
      time: number;
      id: string;
      target: string;
      amount: number;
      health: number;
      /** The blight whose tick it is. */
      spell?: SpellId;
    }
  /**
   * A slow of `ability` that did not take, in place of `slow`: its target was charging. `hit` as
   * there. `hold` where it was one of those that did not take, for that or for one before.
   */
  | {
      type: 'immune';
      time: number;
      id: string;
      target: string;
      ability: AttackId;
      hit?: true;
      hold?: Hold;
    }
  /** It charges at its target from here, `distance` m between the bodies, at `speed` (m/s). */
  | {
      type: 'charge';
      time: number;
      id: string;
      target: string;
      distance: number;
      speed: number;
    }
  | { type: 'chargeEnd'; time: number; id: string; target: string; how: ChargeEnd }
  /** A landing hurt it (D-701); `health` is what is left. */
  | { type: 'fall'; time: number; id: string; amount: number; health: number }
  /** `id` healed `target`; `spell` where a heal did it (WP-2.218). */
  | {
      type: 'heal';
      time: number;
      id: string;
      target: string;
      amount: number;
      health: number;
      spell?: SpellId;
    }
  | {
      type: 'refused';
      time: number;
      id: string;
      action: CombatAction;
      reason: RefusalReason;
      /** The reason in words, for the interface. */
      text: string;
    }
  | { type: 'combat'; time: number; id: string; on: boolean }
  /**
   * It fell, by the blow of `by`. `shares`: who took its health since it was whole, each with the share
   * of what they took between them (D-1581: what a kill is worth goes by it).
   */
  | {
      type: 'death';
      time: number;
      id: string;
      by: string | null;
      shares: Readonly<Record<string, number>>;
    }
  /** Stood up again, by its host or by a spell of `by`. */
  | { type: 'revive'; time: number; id: string; by?: string; spell?: SpellId };

/** A refusal before it is stamped: the reason and, where it helps, a number for the words. */
export interface Refusal {
  reason: RefusalReason;
  /** Seconds left (cooldowns), points needed (vigor), meters away (range). */
  value?: number;
  /** The vigor is wanted for the next swing and not for now. */
  bySwing?: true;
}

/** The words the interface shows for a refusal. */
export function refusalText(r: Refusal, action: CombatAction): string {
  const v = r.value ?? 0;
  switch (r.reason) {
    case 'dead':
      return 'You have fallen';
    case 'globalCooldown':
      return `Not ready yet (${Math.max(0.1, v).toFixed(1)} s)`;
    case 'cooldown':
      return `${actionName(action)} is not ready (${Math.ceil(v)} s)`;
    case 'vigor':
      if (r.bySwing) return 'Not enough endurance by the next swing';
      return `Not enough endurance (needs ${Math.ceil(v)})`;
    case 'noTarget':
      return 'No target';
    case 'noTargetAhead':
      return 'No enemy ahead';
    case 'notHostile':
      return 'Not an enemy';
    case 'targetDead':
      return 'The target is down';
    case 'sight':
      return 'Target out of sight';
    case 'range':
      return `Out of reach (${v.toFixed(1)} m)`;
    case 'facing':
      return 'The target must be in front of you';
    case 'near':
      return `Too close to charge (${v.toFixed(1)} m)`;
    case 'noCharge':
      return 'No charge left';
    case 'opening':
      return 'No opening for that now';
    case 'stunned':
      return 'You are stunned';
    case 'asleep':
      return 'You are asleep';
    case 'free':
      return 'Nothing holds you';
    case 'held':
      return 'You cannot move';
    case 'notLearned':
      return 'Not learned yet';
    case 'noFriend':
      return 'No friend here';
    case 'concentration':
      return 'You can hold no more';
    case 'noneFallen':
      return 'No fallen friend';
    case 'friendFar':
      return 'Too far from your friend';
    case 'noShield':
      return 'That needs a shield';
    case 'mana':
      return `Not enough mana (needs ${Math.ceil(v)})`;
    case 'moving':
      return 'Stand still to cast';
    case 'fighting':
      return 'You are in a fight';
    case 'bow':
      return 'You have a bow in your hands';
    case 'interrupted':
      return `Interrupted (${Math.max(0.1, v).toFixed(1)} s)`;
  }
}

function actionName(a: CombatAction): string {
  if (a === 'tab') return 'Tab';
  if (a === 'select') return 'Selection';
  if (a === 'surge') return 'Charge';
  if (a === 'sprint') return 'Sprint';
  if (a === 'attack') return 'The attack';
  if (a === 'breakFree') return 'Break free';
  if (a === 'quickCast') return 'Quick Cast';
  if (a === 'guard' || a === 'protect' || a === 'intercept') return a[0].toUpperCase() + a.slice(1);
  if (isSpell(a)) return spellName(a);
  return a in COMBAT.abilities ? COMBAT.abilities[a as AbilityId].name : 'The style';
}
