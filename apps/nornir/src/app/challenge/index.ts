/**
 * The challenge in the shell (WP-2.125a): the choice for the world on screen, the play
 * (`play.ts`), the summit cairn, the goal's line and the cards, and the start screen's offer. The
 * shell calls `open` and `close` with the world, `landed` as the character lands, `frame` once a
 * frame, and puts `state` into its saves; it holds the clock and the character while `holding`.
 */
import { spotOf } from '../../game/challenge';
import type { Challenge, ChallengeRecord, Climber, SunClock } from '../../game/challenge';
import { pickChallenge } from '../../game/challenge';
import type { WorldSeed, WorldTime } from '@nickelm/wanderglobe/core';
import type { WorldScene } from '@nickelm/wanderglobe/render';
import { RULE_TEXT } from '../../game/challenge';
import { Cairn } from './cairn';
import { ChallengePlay } from './play';
import type { Card, PlayBody, PlayHost } from './play';
import { ChallengeScreen } from './screen';
import { cardText, goalText, nightText, offerText } from './words';
import type { CardText } from './words';
import { challengeWorld } from './world';
import type { ChallengeSource } from './world';

export { PLAYER } from './play';

export interface ChallengeHost extends PlayHost {
  view: Pick<WorldScene, 'entities' | 'lighting'>;
  radius: number;
  /** The start screen's box for the offer. */
  offer: HTMLElement;
  /** The world's events; null while no world is open. */
  sun(): SunClock | null;
  /** From when a first attempt's day is looked for. */
  after: WorldTime;
  /** The drawn ground's height at a place where its finest tile is in, else null. */
  ground(at: ReturnType<typeof spotOf>): number | null;
  /** Whether the goal and the health show in another place: the game's interface has them. */
  lineElsewhere?: boolean;
  /** The fight the player is in, where the walk has one. */
  body?: PlayBody | null;
  /** Begins, or goes on with the saved one: the shell loads the slot or calls `begin`. */
  start(): void;
}

/** The id of a world's challenge slot in the saves' store. */
export const slotOf = (worldKey: string) => `challenge-${worldKey}`;

export class ChallengeGame {
  readonly play: ChallengePlay;
  /** What the slot holds, as far as the shell has read or written it; for the offer. */
  private saved: ChallengeRecord | null = null;
  private world: { source: ChallengeSource; choice: Promise<Challenge> | null } | null = null;
  private readonly screen: ChallengeScreen;
  private cairn: { mark: Cairn; of: Challenge; height: number | null } | null = null;
  private words: { card: Card; text: CardText } | null = null;
  private readonly offerLine = document.createElement('div');
  private readonly offerButton = document.createElement('button');
  private busy = false;
  /** The goal of the attempt under way, null for none: its words, its bearing (rad) and distance (m). */
  goal: { name: string; line: string; bearing: number; away: number } | null = null;

  constructor(private readonly host: ChallengeHost) {
    this.play = new ChallengePlay(host, host.radius, 0, host.body);
    this.screen = new ChallengeScreen((other) => this.play.proceed(other));
    this.offerLine.className = 'wg-note';
    this.offerButton.className = 'wg-primary';
    this.offerButton.addEventListener('click', () => host.start());
    const row = document.createElement('div');
    row.className = 'wg-row';
    row.append(this.offerButton);
    host.offer.append(this.offerLine, row);
    this.showOffer();
  }

  /** A challenge is being played: its attempt runs, or its card shows. */
  get playing(): boolean {
    return this.play.attempt !== null && (this.play.attempt.open || this.play.holding);
  }

  /** A world is on screen. `saved` is its slot's challenge, once read (`setSaved`). */
  open(source: ChallengeSource, seed: WorldSeed): void {
    this.close();
    this.world = { source, choice: null };
    this.play.world(seed);
    this.showOffer();
  }

  close(): void {
    this.world = null;
    this.saved = null;
    this.play.world(0);
    this.dropCairn();
    this.showOffer();
  }

  /** The slot's challenge, for the start screen's offer; null when it holds none. */
  setSaved(record: ChallengeRecord | null): void {
    this.saved = record;
    this.showOffer();
  }

  /** The first attempt in this world: chooses its village and peak (once), and starts there. */
  async begin(): Promise<void> {
    const { world } = this;
    if (!world || this.busy) return;
    this.busy = true;
    this.showOffer();
    try {
      world.choice ??= pickChallenge(challengeWorld(world.source)).then(({ challenge, facts }) => {
        const deg = (x: number) => `${((x * 180) / Math.PI).toFixed(1)}°`;
        console.info(
          `Challenge: ${challenge.village.name} to ${challenge.peak.name}, ` +
            `${(challenge.distance / 1000).toFixed(1)} km, ${challenge.climb.toFixed(0)} m up; ` +
            `rule: ${RULE_TEXT[challenge.rule]}; ${deg(facts.overHorizon)} over the horizon, ` +
            `gentlest flank ${deg(facts.approach)}, ${facts.looked} pairs looked at.`,
        );
        return challenge;
      });
      const challenge = await world.choice;
      const sun = this.host.sun();
      if (this.world === world && sun) this.play.begin(challenge, sun, this.host.after);
    } catch (err) {
      world.choice = null;
      throw err;
    } finally {
      this.busy = false;
      this.showOffer();
    }
  }

  private showOffer(): void {
    const { text, go } = offerText(this.saved);
    this.offerLine.textContent = text;
    this.offerButton.textContent = this.busy ? 'Looking for a village and a peak…' : go;
    this.offerButton.disabled = this.busy || !this.world;
  }

  /**
   * One frame of `dt` s at world time `t`: the rules, the cairn and the screen. `heading` is the
   * camera's (rad); `walking` whether the character's own view is up. A card stands alone.
   */
  frame(
    dt: number,
    t: WorldTime,
    who: Omit<Climber, 'dead'>,
    heading: number,
    walking: boolean,
  ): void {
    const { play } = this;
    play.step(dt, t, who);
    const { attempt, player } = play;
    if (attempt && this.saved !== attempt.record) {
      this.saved = attempt.record;
      this.showOffer();
    }
    this.markTop();
    const to = attempt?.toGoal(who.spot, who.feet) ?? null;
    if (play.card !== (this.words?.card ?? null))
      this.words = play.card && {
        card: play.card,
        text: cardText(
          play.card,
          attempt,
          to,
          this.host.body?.killer,
          play.card === 'fallen' ? this.host.wakes?.()?.where : null,
        ),
      };
    this.screen.setCard(this.words?.text ?? null);
    const shown = walking && !play.holding;
    const line =
      shown && attempt?.open && to
        ? {
            ...goalText(attempt.record.challenge, to),
            turn: to.bearing - heading,
            night: nightText(attempt.record.nightfall - t),
          }
        : null;
    this.goal =
      line && to
        ? {
            name: line.name,
            line: [line.way, line.night].filter(Boolean).join(' · '),
            bearing: to.bearing,
            away: to.across,
          }
        : null;
    if (this.host.lineElsewhere) return;
    const hurt = player.health < player.spec.health;
    this.screen.setLine(
      line,
      shown && (line || hurt) ? { now: player.health, full: player.spec.health } : null,
    );
  }

  /** The cairn stands while its challenge is known here, on the drawn ground once that is in. */
  private markTop(): void {
    const c = this.play.attempt?.record.challenge ?? null;
    if (!c) return this.dropCairn();
    if (this.cairn?.of !== c) {
      this.dropCairn();
      this.cairn = { mark: new Cairn(this.host.view), of: c, height: null };
    }
    const at = spotOf(c.peak.spot);
    const height = this.host.ground(at) ?? this.cairn!.height ?? c.peak.height;
    if (height === this.cairn!.height) return;
    this.cairn!.height = height;
    this.cairn!.mark.place(at, height, this.host.radius);
  }

  private dropCairn(): void {
    this.cairn?.mark.dispose();
    this.cairn = null;
  }
}
