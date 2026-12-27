/**
 * The population (P-027, section 14, package 1; WP-3.3), headless: the field of counts, the people
 * picked out of it, the followed heroes, and the authority that changes them. `chronicle.ts` tells a
 * life in sentences.
 */
export { lifeOf } from './chronicle';
export type { Sighting } from './chronicle';
export type { TickReport } from './field';
export { idOf, RECORD_BYTES } from './heroes';
export { ORDERS } from './lives';
export type { Order } from './lives';
export { ACTIVITIES, bandOf, BANDS, CLASS_COUNT, CLASSES_OF, POPULATION } from './numbers';
export type { Activity } from './numbers';
export { Population, POPULATION_VERSION } from './population';
export type {
  Command,
  Fate,
  Flag,
  HeroView,
  Match,
  Options,
  PopulationSave,
  Query,
  Result,
} from './population';
export { metersBetween, regionOf, syntheticRegion } from './region';
export type { Cell, Direction, Hamlet, Region, School, Side } from './region';
export { MAGIC } from './resonance';
export type { MagicTuning, SpellView } from './resonance';
export { FORM_OF, FORMS } from './spells';
export type { Form } from './spells';
