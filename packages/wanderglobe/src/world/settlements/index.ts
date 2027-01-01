/**
 * `@nickelm/wanderglobe/settlements` (P-065, WP-2.190, D-1180): the settlements as data, headless.
 * `growSettlement` grows one from its input, a patch of ground, a style pack and a seed;
 * `settlementGame` gives a game its doors, shops, spawn points, walking net and names on the
 * planet. In the world view the plans come from the city layer (`WorldScene.cities.plan(i)`, whose
 * `grown` is the plan `settlementGame` takes), and a historian's pasts go in through its world
 * (`CityWorld.pastOf`).
 */
export { exportSettlement } from './exports';
export type { ExportedFeature, SettlementExport } from './exports';
export { defaultPast, growSettlement } from './grown';
export type { GrowOptions } from './grown';
export { settlementGame } from './grown/exports';
export type {
  GameBuilding,
  GameDoor,
  GameGuardian,
  GamePlace,
  GameShop,
  GameSpawn,
  GameStand,
  SettlementGame,
  Spot,
} from './grown/exports';
export { packForStyle, PACKS } from './grown/packs';
export type { StylePack } from './grown/stylePack';
export type {
  FoundingKind,
  GrownDetail,
  GrownPlan,
  GroundPatch,
  House,
  HouseState,
  HouseType,
  PastEventKind,
  PlaceKind,
  SettlementPast,
  TempleSign,
} from './grown/types';
export type { PackedPlan } from './pack';
export { SPECIALTIES, specialtiesOf } from './specialties';
export { Style, Tier } from './types';
export type { SettlementInput } from './types';
