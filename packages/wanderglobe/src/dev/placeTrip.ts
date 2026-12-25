/**
 * The way to a place of the list (WP-2.124a). Most places are there at once. One that shows a trail
 * up a peak (`Place.peak`) waits until the trail is laid, since trails are laid on demand and come
 * into the view at a cut alone: a jump that did not wait would show the mountain without it. A place
 * of the kind `trail` is then seen from the line itself (`trailPlace`), which nobody knows before.
 *
 * The newest place asked for wins; one still waited for is dropped. Where the trail cannot be laid,
 * or the peak has none, the player goes all the same.
 */
import type { TrailFollower } from '../render/trailFollower';
import { trailPlace } from './places';
import type { Place } from './places';

/** How often a host is told again that it waits (ms): its lines last about two seconds. */
const TELL_AGAIN = 1500;

export class PlaceTrip {
  private asked = 0;

  /**
   * `follower` gives the open world's trails (`Engine.trailFollower`); `wait` shows a line while a
   * trail is laid, again and again until it is there.
   */
  constructor(
    private readonly follower: () => TrailFollower | null,
    private readonly wait: (line: string) => void,
  ) {}

  /** Calls `go` with the place once what it shows is there: at once, or when its trail is laid. */
  to(place: Place, go: (place: Place) => void): void {
    const mine = ++this.asked;
    const follower = this.follower();
    if (place.peak === undefined || !follower) return go(place);
    let telling: ReturnType<typeof setInterval> | undefined;
    const tell = () => {
      if (mine === this.asked) this.wait(`Laying ${place.trail ?? 'the trail'}…`);
    };
    void follower
      .arrive(place.peak, () => {
        tell();
        telling = setInterval(tell, TELL_AGAIN);
      })
      .then((trail) => {
        clearInterval(telling);
        // Another place was asked for meanwhile, or another world opened.
        if (mine !== this.asked || this.follower() !== follower) return;
        go(trail ? trailPlace(place, trail, follower.radius) : place);
      });
  }
}
