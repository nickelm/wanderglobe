/**
 * A challenge being played (WP-2.125a), without a page: the player's health, the attempt, and which
 * card the screen shows. The shell calls it as the character lands and once a frame, and does what
 * its host asks: puts the character somewhere at a time, and saves.
 *
 * - **Health** is the combat's (`Combat` with the player alone until the wolves come): a fall costs
 *   some or all of it (`fallHarm`, D-701), and it comes back out of a fight.
 * - **Cards** (`Card`) hold the clock and the character: at the start, at the top, and when an
 *   attempt has failed. A death shows for a moment before its card.
 * - **A walk without a challenge** has health too: whoever dies in one rises where it began.
 * - **Saves** (D-712): a challenge has one slot, written every 60 s, at every end and at every
 *   start, so a failure cannot be loaded away and the count stays.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldSeed, WorldTime } from '@nickelm/wanderglobe/core';
import { Attempt, bearingTo, CHALLENGE } from '../../game/challenge';
import type { Challenge, ChallengeRecord, Climber, SunClock } from '../../game/challenge';
import { fallHarm } from '../../game/character/movement';
import type { Landing } from '../../game/character/movement';
import { Combat } from '../../game/combat';
import type { CombatEvent, Fighter } from '../../game/combat';
import { fullVitals } from '../../game/save';
import type { GameState, VitalsRecord } from '../../game/save';

/** What the screen shows over the held world. */
export type Card = 'start' | 'reached' | 'nightfall' | 'death' | 'fallen';

/** What the play asks of the page. */
export interface PlayHost {
  /** Puts the character on the ground at `spot`, facing `heading`; the clock too where a time is given. */
  put(spot: Readonly<Vec3d>, heading: number, time?: WorldTime): void;
  /** Writes the challenge's slot. */
  save(): void;
}

/** The player's name in the combat. */
export const PLAYER = 'player';
/** A death is seen this long before its card (s). */
const DEATH_SHOWN = 2.2;

export class ChallengePlay {
  attempt: Attempt | null = null;
  card: Card | null = null;
  combat!: Combat;
  /** Told of each of the combat's events: the figure acts them. */
  onEvent: ((e: Readonly<CombatEvent>) => void) | null = null;
  private begun: { spot: Vec3d; heading: number } | null = null;
  private diedAgo: number | null = null;
  private sinceSave = 0;

  constructor(
    private readonly host: PlayHost,
    private readonly radius: number,
    private seed: WorldSeed = 0,
  ) {
    this.fresh();
  }

  get player(): Readonly<Fighter> {
    return this.combat.get(PLAYER);
  }

  /** Whether the clock and the character wait for the card. */
  get holding(): boolean {
    return this.card !== null;
  }

  /** Whether the character cannot act. */
  get still(): boolean {
    return this.holding || this.player.dead;
  }

  /** A world is open, or none: nothing is being played. */
  world(seed: WorldSeed): void {
    this.seed = seed;
    this.leave();
  }

  /** A walk without a challenge begins at a place, or a challenge is left for one. */
  walk(spot: Readonly<Vec3d>, heading: number, vitals?: VitalsRecord): void {
    this.leave();
    this.begun = { spot: spot.clone(), heading };
    if (vitals) this.setVitals(vitals);
  }

  private leave(): void {
    this.attempt = null;
    this.card = null;
    this.begun = null;
    this.fresh();
  }

  /** The first attempt at a challenge. */
  begin(challenge: Challenge, sun: SunClock, after: WorldTime): void {
    this.attempt = Attempt.begin(challenge, sun, this.radius, after);
    this.start();
  }

  /** The next attempt, at the next day's start. */
  again(): void {
    if (!this.attempt || this.attempt.open) return;
    this.attempt.next();
    this.start();
  }

  private start(): void {
    const a = this.attempt!;
    this.fresh();
    this.card = 'start';
    this.host.put(a.village, bearingTo(a.village, a.goal), a.record.start);
    this.host.save();
  }

  /**
   * A challenge as a save has it, the character already where the save put it: an open attempt goes on,
   * a failed one shows its card again.
   */
  resume(record: ChallengeRecord, sun: SunClock, vitals?: VitalsRecord): void {
    this.attempt = new Attempt(record, sun, this.radius);
    this.fresh();
    this.card = null;
    if (record.status === 'failed') this.card = record.cause ?? 'nightfall';
    else if (vitals) this.setVitals(vitals);
  }

  /** The card's way on. `other` is its second button: from the top, the walk goes on. */
  proceed(other = false): void {
    const { card } = this;
    if (!card) return;
    this.card = null;
    if (card === 'start' || other) return;
    if (card !== 'fallen') this.again();
    else {
      this.fresh();
      if (this.begun) this.host.put(this.begun.spot, this.begun.heading);
    }
  }

  /** The character landed: what the fall cost. */
  landed(fall: Readonly<Landing>): void {
    this.combat.fall(PLAYER, fallHarm(fall));
  }

  /** One frame of `dt` s at world time `t`, with where the character is. */
  step(dt: number, t: WorldTime, who: Omit<Climber, 'dead'>): void {
    if (this.holding) return;
    this.combat.step(dt);
    this.tell();
    const { attempt } = this;
    const { dead } = this.player;
    if (attempt?.step(t, { ...who, dead })) {
      // The slot first: whatever the player does at the card, the end is written.
      this.host.save();
      this.sinceSave = 0;
      if (!dead) this.card = attempt.record.status === 'reached' ? 'reached' : 'nightfall';
    }
    if (dead) {
      this.diedAgo = (this.diedAgo ?? 0) + dt;
      if (this.diedAgo >= DEATH_SHOWN) this.card = attempt ? 'death' : 'fallen';
      return;
    }
    this.sinceSave += dt;
    if (attempt?.open && this.sinceSave >= CHALLENGE.autosave) {
      this.sinceSave = 0;
      this.host.save();
    }
  }

  /** The play's part of a save's `game` field. */
  get state(): Pick<GameState, 'vitals' | 'challenge'> {
    const { health, vigor, dead } = this.player;
    const vitals = dead ? fullVitals() : { ...fullVitals(), health, vigor };
    return this.attempt ? { vitals, challenge: { ...this.attempt.record } } : { vitals };
  }

  /** A new body: full health, and the rolls of this attempt. */
  private fresh(): void {
    const rose = this.combat?.get(PLAYER).dead ?? false;
    this.combat = new Combat({ seed: this.seed, attempt: this.attempt?.record.attempt ?? 1 });
    this.combat.add(this.combat.playerSpec(PLAYER));
    this.diedAgo = null;
    this.sinceSave = 0;
    if (rose) this.combat.revive(PLAYER);
    this.tell();
  }

  private setVitals(v: VitalsRecord): void {
    const p = this.combat.get(PLAYER);
    p.health = Math.max(1, Math.min(p.spec.health, v.health));
    p.vigor = v.vigor;
  }

  private tell(): void {
    for (const e of this.combat.drain()) this.onEvent?.(e);
  }
}
