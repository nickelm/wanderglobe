/**
 * Brings the groups of the land to life round the hero and puts them away behind it (WP-3.22). It knows
 * nothing of bodies: a host makes a group of a haunt and answers for it.
 */
import type { Triple } from '../../history/homes';
import type { Haunt, Haunts } from './haunts';
import { span } from './near';
import { placeAt } from './beat';

export const WAKE = {
  /** A group comes to life this near (m) and is put away this far. */
  near: 320,
  far: 480,
  /** A group that was beaten comes back after this time (s), and only out of sight. */
  again: 600,
  sight: 200,
  /** How often the land is asked (s), and how soon again about ground that was not there yet. */
  every: 0.5,
  wait: 2,
  /** And about a stretch of its round on which one that roams finds no ground. */
  round: 20,
  /** The most fighters alive at once: each costs its rules and its figure. */
  most: 14,
};

/** Why a host made no group: the ground is not known yet, or nobody can stand there. */
export type Unmade = 'wait' | 'never';

export interface WakeHost<G extends object> {
  spawn(haunt: Haunt): G | Unmade;
  dismiss(group: G): void;
  /** The home of one that roams is here now. */
  move(group: G, dir: Triple): void;
  /** How many of it still stand, and whether it is in a fight. */
  living(group: G): number;
  fighting(group: G): boolean;
}

interface Awake<G> {
  haunt: Haunt;
  group: G;
}

export class Wake<G extends object> {
  readonly awake = new Map<string, Awake<G>>();
  /** Until when (s) a haunt is left alone: beaten, or on ground that was not ready. */
  private readonly rests = new Map<string, number>();
  private readonly beaten = new Map<string, number>();
  private asked = -Infinity;

  constructor(
    private readonly haunts: Pick<Haunts, 'near'>,
    private readonly host: WakeHost<G>,
    private readonly radius: number,
  ) {}

  /** The land round the hero at `time` (s), which only grows. At most one group is made each call. */
  step(time: number, x: number, y: number, z: number): void {
    if (time - this.asked < WAKE.every) return;
    this.asked = time;
    const { host, awake } = this;
    const at = (h: Haunt): Triple => placeAt(h, time, this.radius);
    const away = (h: Haunt): number => span(...at(h), x, y, z) * this.radius;
    let alive = 0;
    for (const [id, { haunt, group }] of awake) {
      const living = host.living(group);
      if (living === 0) {
        // Its dead are the host's to fade; the place stays empty for a while.
        this.beaten.set(id, time);
        awake.delete(id);
      } else if (away(haunt) > WAKE.far && !host.fighting(group)) {
        host.dismiss(group);
        awake.delete(id);
      } else {
        alive += living;
        if (haunt.beat) host.move(group, at(haunt));
      }
    }
    for (const [id, until] of this.rests) if (until <= time) this.rests.delete(id);
    const next = this.haunts
      .near(x, y, z, WAKE.near)
      .filter((h) => !awake.has(h.id) && !this.rests.has(h.id))
      .filter((h) => away(h) <= WAKE.near && this.back(h, time, away(h)))
      .sort((a, b) => away(a) - away(b));
    for (const haunt of next) {
      const size = haunt.count + (haunt.kind === 'jattevarg' ? 1 : 0);
      if (alive + size > WAKE.most) continue;
      const group = host.spawn(haunt.beat ? { ...haunt, dir: at(haunt) } : haunt);
      if (group === 'never') this.rests.set(haunt.id, haunt.beat ? time + WAKE.round : Infinity);
      else if (group === 'wait') this.rests.set(haunt.id, time + WAKE.wait);
      else {
        awake.set(haunt.id, { haunt, group });
        return;
      }
    }
  }

  private back(h: Haunt, time: number, distance: number): boolean {
    const at = this.beaten.get(h.id);
    if (at === undefined) return true;
    if (time - at < (h.again ?? WAKE.again) || distance < (h.unseen ?? WAKE.sight)) return false;
    this.beaten.delete(h.id);
    return true;
  }

  /** Everybody goes: another world, or the hero put down elsewhere. */
  clear(): void {
    for (const { group } of this.awake.values()) this.host.dismiss(group);
    this.awake.clear();
    this.rests.clear();
    this.asked = -Infinity;
  }
}
