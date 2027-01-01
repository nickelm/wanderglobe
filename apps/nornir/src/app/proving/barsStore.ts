/**
 * Where the proving ground keeps the bars a player has filled (WP-2.244): in the browser, one set for
 * each class, for the class is the page's here and not yet the character's. What was never changed is
 * not kept, so that it follows the class. The keys that press them are the player's, whatever the class
 * (`interface/stores.ts`).
 */
import { BARS, readBars } from '../../game/bars';
import type { Bars } from '../../game/bars';

const KEY = 'nornir.proving.bars';

export class BarsStore {
  private readonly of = new Map<string, Bars>();
  /** The bars that are not shown, 1 for the second; their keys work all the same. */
  readonly hidden = new Set<number>();

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      const raw = JSON.parse(storage()?.getItem(KEY) ?? '{}') as {
        bars?: Record<string, unknown>;
        hidden?: unknown;
      };
      for (const [id, kept] of Object.entries(raw.bars ?? {})) {
        const bars = readBars(kept);
        if (bars) this.of.set(id, bars);
      }
      if (Array.isArray(raw.hidden))
        for (const n of raw.hidden as unknown[])
          if (typeof n === 'number' && n > 0 && n < BARS) this.hidden.add(n);
    } catch {
      // Nothing that can be read: the bars of a new character.
    }
  }

  /** All that is kept, for a hero's record. */
  get all(): { sets: Record<string, Bars>; hidden: number[] } {
    return { sets: Object.fromEntries(this.of), hidden: [...this.hidden] };
  }

  /** Puts a hero's in place of what is here. */
  set all({ sets, hidden }: { sets: Readonly<Record<string, Bars>>; hidden: readonly number[] }) {
    this.of.clear();
    for (const [id, bars] of Object.entries(sets)) this.of.set(id, bars);
    this.hidden.clear();
    for (const n of hidden) if (n > 0 && n < BARS) this.hidden.add(n);
    this.write();
  }

  get(id: string): Bars | null {
    return this.of.get(id) ?? null;
  }

  /** Keeps them, or with null forgets them. */
  set(id: string, bars: Bars | null): void {
    if (bars) this.of.set(id, bars);
    else this.of.delete(id);
    this.write();
  }

  toggle(bar: number): void {
    if (!this.hidden.delete(bar)) this.hidden.add(bar);
    this.write();
  }

  private write(): void {
    try {
      const all = {
        bars: Object.fromEntries(this.of),
        hidden: [...this.hidden],
      };
      this.storage()?.setItem(KEY, JSON.stringify(all));
    } catch {
      // No storage: they last as long as the page.
    }
  }
}
