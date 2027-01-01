/**
 * Items and gear (P-051): the records and their tables (`types.ts`), the item types and the part
 * catalog's interface (`catalog.ts`), dyes, wear, trim and styles (`materials.ts`), names
 * (`names.ts`), the seeded generator (`generate.ts`), the starting sets (`starting.ts`), wearing
 * and holding (`equipment.ts`), the bag (`bag.ts`) and reading stored gear (`read.ts`). Headless: the app draws what
 * these records say.
 */
export * from './types';
export * from './catalog';
export * from './materials';
export * from './names';
export * from './historyNames';
export * from './nameCheck';
export * from './generate';
export * from './equipment';
export * from './bag';
export * from './starting';
export * from './read';
