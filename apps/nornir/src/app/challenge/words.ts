/**
 * The challenge in words (WP-2.125a): the cards at the start, the top and a failure, the goal's
 * line and the start screen's. Plain, in the shell's style; the manuscript's is WP-2.131's.
 */
import { CHALLENGE } from '../../game/challenge';
import type { Attempt, Challenge, ChallengeRecord, ToGoal } from '../../game/challenge';
import type { Card } from './play';

export const WINDS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
const WINDS_SHORT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const windOf = (bearing: number) => ((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8;

/** A distance: whole meters under a kilometer (in tens over a hundred), else kilometers. */
export function distanceText(m: number): string {
  if (m >= 995) return `${(m / 1000).toFixed(1)} km`;
  return `${m >= 100 ? Math.round(m / 10) * 10 : Math.round(m)} m`;
}

/** A time to the second: `24 min 5 s`, `1 h 2 min`. */
export function timeText(s: number): string {
  const t = Math.max(0, Math.round(s));
  const [h, min, sec] = [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60];
  if (h) return `${h} h ${min} min`;
  return min ? `${min} min ${sec} s` : `${sec} s`;
}

const about = (s: number) => `about ${Math.round(s / 60)} minutes`;

/** The goal's line while an attempt runs: its name, how far, which way, and how much higher. */
export function goalText(c: Challenge, to: ToGoal): { name: string; way: string } {
  const up = Math.round(to.up);
  const height =
    up > 5
      ? `${distanceText(up)} above you`
      : up < -5
        ? `${distanceText(-up)} below you`
        : 'level with you';
  return {
    name: c.peak.name,
    way: `${distanceText(to.across)} ${WINDS_SHORT[windOf(to.bearing)]} · ${height}`,
  };
}

/** Nightfall in the last five minutes, else null: until then the sky is the timer (D-713). */
export function nightText(left: number): string | null {
  if (left > CHALLENGE.lastCall) return null;
  return left > 60 ? `Night falls in ${Math.ceil(left / 60)} minutes` : 'Night is falling';
}

export interface CardText {
  title: string;
  lines: string[];
  /** The buttons' labels: the way on, and from the top the walk without a next attempt. */
  go: string;
  other?: string;
}

const tally = (r: Readonly<ChallengeRecord>) =>
  `Attempt ${r.attempt}.` + (r.best === undefined ? '' : ` Best time: ${timeText(r.best)}.`);

/** What a card says. `to` is where the character stands to the goal; `killer` who killed it, if not a fall. */
export function cardText(
  card: Card,
  attempt: Attempt | null,
  to: ToGoal | null,
  killer: string | null = null,
  wakes: string | null = null,
): CardText {
  if (card === 'fallen' || !attempt || !to)
    return {
      title: 'You died',
      lines: [
        killer ? `${killer} killed you.` : 'The fall killed you.',
        ...(wakes ? ['You keep all you have and all you have learned.'] : []),
      ],
      go: wakes ? `Wake ${wakes}` : 'Rise where the walk began',
    };
  const r = attempt.record;
  const { village, peak } = r.challenge;
  const wake = `Wake in ${village.name} the next day`;
  switch (card) {
    case 'start':
      return {
        title: `Reach ${peak.name} before nightfall`,
        lines: [
          `You start in ${village.name}, a ${village.kind}. ${peak.name} stands ${distanceText(to.across)} to the ${WINDS[windOf(to.bearing)]}, ${distanceText(to.up)} above you. A cairn marks its top.`,
          `Night falls in ${about(r.nightfall - r.start)}. Watch the sky: when the last light is gone, the attempt has failed.`,
          'No path is marked. Ground that is too steep cannot be climbed, and a long fall can kill.',
          tally(r),
        ],
        go: 'Set out',
      };
    case 'reached':
      return {
        title: `You reached ${peak.name}`,
        lines: [
          `It took ${timeText(attempt.took ?? 0)}, with ${timeText(r.nightfall - (r.end ?? r.start))} of daylight left.`,
          tally(r),
        ],
        go: `Again from ${village.name}, the next day`,
        other: 'Walk on',
      };
    default:
      return {
        title: card === 'death' ? 'You died' : 'Night has fallen',
        lines: [
          `${card === 'death' ? 'The attempt has failed.' : 'You did not reach the top in time: the attempt has failed.'} ${peak.name} was ${distanceText(to.across)} away, ${distanceText(Math.max(0, to.up))} above you.`,
          tally(r),
        ],
        go: wake,
      };
  }
}

/** The start screen's lines and button: before a challenge is known, and with one saved. */
export function offerText(saved: Readonly<ChallengeRecord> | null): { text: string; go: string } {
  if (!saved)
    return {
      text: 'From a village to a peak on the horizon, on foot, before nightfall. The world chooses both.',
      go: 'Begin the challenge',
    };
  const { village, peak } = saved.challenge;
  const how = { open: 'under way', reached: 'you reached the top', failed: 'failed' }[saved.status];
  return {
    text: `From ${village.name} to ${peak.name} before nightfall. ${tally(saved).replace('.', `: ${how}.`)}`,
    go: saved.status === 'open' ? 'Continue the challenge' : 'Try again the next day',
  };
}
