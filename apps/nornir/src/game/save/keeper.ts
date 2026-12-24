/**
 * When a game may be saved and when it saves itself (WP-2.130, D-712, D-866): headless, so the
 * rules run in Node tests as on the page.
 *
 * - **No save in a fight.** A save is refused while the player is in combat by the rules (damage
 *   dealt or taken within the combat window, `COMBAT.combatWindow`), while hostiles hunt it
 *   (wolves howling at it, chasing it or held below it, and the other foes the same, WP-2.161),
 *   and once it has fallen; the refusal says why in words.
 * - **One slot per attempt.** An attempt runs from a start (the page opened fresh, a reset, the
 *   rise after a fall) to the player's fall, its failure. Every save of an attempt overwrites the
 *   attempt's one slot; the fall overwrites it once more, marked failed, so loading it cannot
 *   undo the defeat: a failed attempt is not resumed, the next one begins at the start.
 * - **The autosave** every `SAVE_RULES.autosaveEvery` seconds of play since the last save, held
 *   back while a fight lasts and taken as soon as it ends; and at success (a fight survived: the
 *   player comes out of a fight standing) and at failure (the fall).
 * - **The quiet after a load**: `SAVE_RULES.quiet` seconds in which no wolf takes aggro
 *   (`Wolves.quiet`).
 *
 * The keeper decides; its host writes the record and calls nothing back. The clock is play time
 * (the seconds the host's frames hand it), so a hidden page does not autosave.
 */
import type { Combat } from '../combat';
import type { Wolves } from '../wolves';
import { ATTEMPT_VERSION } from './gameState';
import type { AttemptRecord } from './gameState';

export const SAVE_RULES = {
  /** Seconds of play between autosaves (D-712). */
  autosaveEvery: 60,
  /** Seconds after a load in which no wolf takes aggro (D-712). */
  quiet: 60,
};

/** Why a save is written. */
export type SaveWhy = 'manual' | 'autosave' | 'success' | 'failure';

/** What the save rules need to know of the fight, each frame. */
export interface FightState {
  /** The player has fallen. */
  fallen: boolean;
  /** In combat by the rules: damage dealt or taken within the combat window. */
  inCombat: boolean;
  /**
   * Hostiles hunting the player: wolves howling at it, chasing it or held below it, and the
   * other hunters' own count.
   */
  hunted: number;
  /** How many of them are not wolves; none when left out. */
  others?: number;
}

/** Who else hunts besides the wolves: the foes' rules (`Foes.hunting`). */
export interface Hunters {
  /** How many of them hunt the fighter `player` now. */
  hunting(player: string): number;
}

/**
 * The fight as the save rules see it, from the combat rules, the wolves (if any) and the other
 * hunters (if any).
 */
export function fightState(
  combat: Combat,
  player: string,
  wolves?: Wolves | null,
  others?: readonly Hunters[],
): FightState {
  const p = combat.get(player);
  let hunted = 0;
  if (wolves)
    for (const w of wolves.all) if (!w.removed && w.fighting && w.pack.target === player) hunted++;
  if (!others) return { fallen: p.dead, inCombat: p.inCombat, hunted };
  let more = 0;
  for (const o of others) more += o.hunting(player);
  return { fallen: p.dead, inCombat: p.inCombat, hunted: hunted + more, others: more };
}

/** Why a save is refused now, in words; null when it may go ahead. */
export function saveRefusal(f: FightState): string | null {
  if (f.fallen) return 'You have fallen: this attempt is over';
  if (f.inCombat) return 'You cannot save in a fight';
  if (f.hunted > 0)
    return (f.others ?? 0) > 0
      ? 'You cannot save while foes hunt you'
      : 'You cannot save while vargar hunt you';
  return null;
}

/** A new attempt's record. */
export function newAttempt(number: number, startedAt: number): AttemptRecord {
  return { v: ATTEMPT_VERSION, number, outcome: 'open', startedAt, wins: 0 };
}

export class SaveKeeper {
  /** Seconds of play since the last save, or since the attempt began or was loaded. */
  sinceSave = 0;
  /** The attempt under way, and its slot's state. */
  attempt: AttemptRecord;
  /** Whether the last frame was in a fight (a save refused). */
  private fighting = false;

  constructor(
    attempt: AttemptRecord,
    readonly every = SAVE_RULES.autosaveEvery,
  ) {
    this.attempt = { ...attempt };
  }

  /** Begins attempt `number` (at the start), its clock at zero. */
  begin(number: number, startedAt: number): void {
    this.attempt = newAttempt(number, startedAt);
    this.sinceSave = 0;
    this.fighting = false;
  }

  /** Takes up an attempt loaded from its slot, its clock at zero. It must be open. */
  resume(attempt: AttemptRecord): void {
    if (attempt.outcome !== 'open') throw new Error('SaveKeeper: a failed attempt is not resumed');
    this.attempt = { ...attempt };
    this.sinceSave = 0;
    this.fighting = false;
  }

  /**
   * The player asks to save: null when it may (the clock starts again), else the refusal.
   */
  ask(f: FightState): string | null {
    if (this.attempt.outcome === 'failed') return 'You have fallen: this attempt is over';
    const no = saveRefusal(f);
    if (no) return no;
    this.sinceSave = 0;
    return null;
  }

  /**
   * One frame of `dt` seconds of play: the save due now, if any. `failure` the frame the player
   * falls (the attempt is marked failed, ended at `wall`, seconds since the Unix epoch);
   * `success` the frame a fight ends with the player standing (a win counted); `autosave` once
   * `every` seconds have passed since the last save and no fight holds it back. Whatever it
   * returns starts the clock again, whether or not the host's write succeeds.
   */
  frame(dt: number, f: FightState, wall: number): SaveWhy | null {
    if (this.attempt.outcome === 'failed') return null;
    this.sinceSave += Math.max(0, dt);
    if (f.fallen) {
      this.attempt = { ...this.attempt, outcome: 'failed', endedAt: wall };
      this.fighting = false;
      this.sinceSave = 0;
      return 'failure';
    }
    const fighting = saveRefusal(f) !== null;
    const ended = this.fighting && !fighting;
    this.fighting = fighting;
    if (ended) {
      this.attempt = { ...this.attempt, wins: this.attempt.wins + 1 };
      this.sinceSave = 0;
      return 'success';
    }
    if (!fighting && this.sinceSave >= this.every) {
      this.sinceSave = 0;
      return 'autosave';
    }
    return null;
  }

  /** Seconds until the next autosave, were no fight to hold it back. */
  get autosaveIn(): number {
    return Math.max(0, this.every - this.sinceSave);
  }
}
