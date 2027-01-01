/** The hero: what a player has made and earned, apart from any world (WP-3.37, P-097). */
export {
  BARS_VERSION,
  HERO_VERSION,
  PLACE_VERSION,
  readHero,
  REALMS,
  TRAINING_VERSION,
  trainingOf,
  writeHero,
} from './record';
export type {
  BarsPart,
  HeroRead,
  HeroRecord,
  Near,
  PlacePart,
  Realm,
  TrainingPart,
} from './record';
export { nearest, placeWords, wakesAt } from './whereNow';
export type { Start, Towns, Woken } from './whereNow';
