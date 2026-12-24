/**
 * The naming layer (P-053): every generated name has a language, a year, a meaning and a reason.
 * Headless and below the history: it imports the engine's core and nothing else.
 */
import { Naming } from './service';
import type { NamingService } from './types';

export * from './types';
export { CONCEPT_IDS } from './conceptIds';

/** An empty register of names for one history. The same seed and calls give the same names. */
export function createNaming(seed: string | number): NamingService {
  return new Naming(seed);
}
