/**
 * The way to a place of the list (WP-2.124a). Most places are there at once. One that shows a trail
 * up a peak (`Place.peak`) waits until the trail is laid, since trails are laid on demand and come
 * into the view at a cut alone: a jump that did not wait would show the mountain without it. A place
 * of the kind `trail` is then seen from the line itself (`trailPlace`), which nobody knows before.
 *
 * The newest place asked for wins; one still waited for is dropped, and so it is when the player goes
 * elsewhere meanwhile (`cancel`). Where the trail cannot be laid, the peak has none or the wait grows
 * past `longest`, the player goes all the same.
 */
import type { TrailFollower } from '../render/trailFollower';
import type { LaidTrail } from '../world/walk';
import { trailPlace } from './places';
import type { Place } from './places';

/** How often a host is told again that it waits (ms): its lines last about two seconds. */
const TELL_AGAIN = 1500;

export class PlaceTrip {
  /** The longest a player waits for a trail (ms); a long one takes a minute on one worker. */
  static readonly longest = 120_000;

  private asked = 0;
  /** What tells that a trail is waited for, and what ends a wait that grows too long. */
  private telling: ReturnType<typeof setInterval> | undefined;
  private patience: ReturnType<typeof setTimeout> | undefined;

  /**
   * `follower` gives the open world's trails (`Engine.trailFollower`); `wait` shows a line while a
   * trail is laid, again and again until it is there.
   */
  constructor(
    private readonly follower: () => TrailFollower | null,
    private readonly wait: (line: string) => void,
  ) {}

  /** Ends a wait: the player has gone elsewhere. Call it wherever the player is moved or leaves. */
  cancel(): void {
    this.asked++;
    this.stopTelling();
  }

  /** Calls `go` with the place once what it shows is there: at once, or when its trail is laid. */
  to(place: Place, go: (place: Place) => void): void {
    this.cancel();
    const mine = this.asked;
    const follower = this.follower();
    if (place.peak === undefined || !follower) return go(place);
    const arrive = (trail: LaidTrail | null) => {
      // Another place was asked for meanwhile, the player went elsewhere, or another world opened.
      if (mine !== this.asked || this.follower() !== follower) return;
      this.cancel();
      follower.cut();
      go(trail ? trailPlace(place, trail, follower.radius) : place);
    };
    const tell = () => this.wait(`Laying ${place.trail ?? 'the trail'}…`);
    void follower
      .arrive(place.peak, () => {
        tell();
        this.telling = setInterval(tell, TELL_AGAIN);
        this.patience = setTimeout(() => arrive(null), PlaceTrip.longest);
      })
      .then(arrive);
  }

  private stopTelling(): void {
    clearInterval(this.telling);
    clearTimeout(this.patience);
  }
}
