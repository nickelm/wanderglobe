/** When a hero has come into another area, so that its name is told once and not at every step along a border. */

export const ARRIVAL = {
  /** How long (s) one must be in an area before it counts as entered: a border waves. */
  stay: 3,
  /** The least time (s) between two titles. */
  gap: 20,
  /** An area told is not told again within this time (s): one who walks along a border goes in and out. */
  again: 180,
};

export class Arrivals {
  /** The area one is in, −1 before the first and at sea. */
  area = -1;
  private next = -1;
  private since = 0;
  private last = -Infinity;
  private readonly told = new Map<number, number>();

  /** The area at a time (s) that only grows; answers the area whose title is due now, or −1. */
  step(time: number, here: number): number {
    if (here < 0 || here === this.area) {
      this.next = -1;
      return -1;
    }
    if (here !== this.next) {
      this.next = here;
      this.since = time;
    }
    const first = this.area < 0;
    if (!first && time - this.since < ARRIVAL.stay) return -1;
    const before = this.told.get(here) ?? -Infinity;
    if (time - before < ARRIVAL.again) {
      this.area = here;
      return -1;
    }
    // Entered soon after another: it waits its turn, and is told if one is still there.
    if (time - this.last < ARRIVAL.gap) return -1;
    this.area = here;
    this.last = time;
    this.told.set(here, time);
    return here;
  }

  /** Put down somewhere else: the area there is told at once. */
  reset(): void {
    this.area = this.next = -1;
    this.last = -Infinity;
    this.told.clear();
  }
}
