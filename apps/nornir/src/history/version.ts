/**
 * What names a history before it is simulated. It is part of the cache key of the world the
 * history settles (P-059), so it must change with anything that would tell another history of the
 * same land: bump `HISTORY_VERSION` with a change of the simulation, the naming or the plan. What
 * only adds to the record and leaves the settled world as it was, such as the aqueducts (D-1493),
 * bumps `MARK_FORMAT` (`app/worldMarks.ts`) instead, and the marks of a kept world are told again.
 */
export const HISTORY_VERSION = 15;

/** The key of the history of a world, by its own seed unless another is named. */
export const historyKey = (seed?: string): string =>
  `nornir-${HISTORY_VERSION}${seed === undefined ? '' : `-${seed}`}`;
