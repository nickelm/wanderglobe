/** The class a player was last, on either page: in the browser, until a character has one of its own (D-1567). */
import { classNamed, LEVELS, trainable } from '../../game/classes';
import type { Keeper } from '../interface/stores';
import type { Trained } from './fight';

const KEY = 'nornir.class';

export class ClassStore {
  constructor(private readonly keep: Keeper) {}

  /** What was kept, null for nothing that can be read. */
  read(): Trained | null {
    try {
      const raw: unknown = JSON.parse(this.keep()?.getItem(KEY) ?? 'null');
      if (typeof raw !== 'object' || raw === null) return null;
      const { class: named, level, trains } = raw as Record<string, unknown>;
      const id = typeof named === 'string' ? classNamed(named) : undefined;
      if (!id || typeof level !== 'number' || !Number.isInteger(level)) return null;
      return {
        class: id,
        level: Math.min(LEVELS.most, Math.max(1, level)),
        trains: trainable(id).find((l) => l === trains),
      };
    } catch {
      return null;
    }
  }

  write(of: Trained): void {
    try {
      this.keep()?.setItem(KEY, JSON.stringify(of));
    } catch {
      // Full or barred: for this visit only.
    }
  }
}
