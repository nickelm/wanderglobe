/** The hero: what a player has made and earned, apart from any world (WP-3.37, P-097). */
export {
  BARS_VERSION,
  HERO_VERSION,
  LEARNED_VERSION,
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
  LearnedPart,
  Near,
  PlacePart,
  Realm,
  TrainingPart,
} from './record';
export { CLIMB, killWorth, learn, needAt, wayOn } from './climb';
export type { Learned } from './climb';
export { Learning } from './learning';
export type { Lesson, LearningHost } from './learning';
export { nearest, placeWords, townNear, wakesAt } from './whereNow';
export type { Start, Towns, Woken } from './whereNow';
