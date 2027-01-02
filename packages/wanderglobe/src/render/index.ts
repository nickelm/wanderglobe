/**
 * `@nickelm/wanderglobe/render`: the world view and the map, and the hooks a game draws its
 * entities with (P-047, Section 2; P-049, Section 1): `WorldScene` with its typed `settings`
 * (WP-2.136) and `WorldMapScene`, a world opened shown in both (`showWorld`) and the renderer's
 * settle kernel for it (`settleBanks`); the drawn ground for the world queries (`drawnGround`,
 * WP-2.118, `/query`); WebGPU's checks (Rule 7); the cameras (observer, chase,
 * orbit) and the map's inset; a square of the world drawn on parchment (`parchmentMap`, WP-2.295); camera-relative placement (Rule 4); the model library and builder,
 * the lit and indoor model materials, the objects' shadows, the sun and sky; the render scale and
 * the quality governor; the weather feed; the starting budgets (`worldSceneDefaults`) and the
 * types the view's and the map's settings are written in (the view and grass modes, the map's
 * layers, the paint's parts). The debug panel's lists of those modes and its parsers of the URL
 * switches are on `/dev` (WP-2.137, D-810). A game's figures, rigid or skinned, draw through the
 * `EntityLayer` (`WorldScene.entities`) in an `entityMaterial`, posed by an `EntitySkeleton`
 * (WP-2.120, P-051), and the plants near the camera give way to them (`WorldScene.passers`); the ramp's classes (`RAMP`) and a tunnel's light at a figure (`IndoorLight`)
 * are here for its materials. The water's own surface over the terrain's painted water, behind the
 * caller's flag, is `attachWaterSurface` (docs/water/water-surface.md), and the mist, spray and
 * rainbows at the waterfalls, behind a flag of their own, `attachWaterfallMist`
 * (docs/water/waterfall-mist.md).
 */
export { WorldScene } from './world/worldScene';
export type { WorldCameraMode } from './world/worldScene';
export { WorldSceneSettings, worldSceneDefaults } from './world/sceneSettings';
export type { LayerHandle, SceneLayers } from './world/sceneLayers';
export { WorldMapScene } from './map/mapScene';
export type { WorldMapSceneOptions } from './map/mapScene';
export type { MapWash } from './map/mapWash';
export type { GameLine } from './map/overlays/gameLines';
export type { GamePlace } from './map/overlays/placeMarks';
export type { PlaceShield } from './map/overlays/mapOverlayModel';
export { showWorld } from './showWorld';
export type { ShownWorld } from './showWorld';
export { settleBanks } from './common/terrain/settleBanks';
export { drawnGround } from './world/terrain/drawnGround';
export type { DrawnTiles } from './world/terrain/drawnGround';
export type { InfraScene } from './world/infra/infraScene';
export {
  describeAdapter,
  isOnWebGpuBackend,
  isSoftwareAdapter,
  probeWebGpu,
  rendererDevice,
  requestRendererDevice,
  showFatalError,
  showSoftwareAdapterNotice,
  showWebGpuRequired,
  softwareAdapterNotice,
} from './common/webgpuSupport';
export type { RequiredLimits } from './common/webgpuSupport';
export { placeCameraRelative, placePlanetCentered } from './common/cameraRelative';
export { libraryModel, litModelMaterial, modelGeometry } from './common/models/threeModel';
export { IndoorLight, indoorModelMaterial } from './world/infra/tunnelLayer';
export { EntityLayer, EntitySkeleton, entityMaterial } from './world/entities';
export type { Entity, EntityMaterialOptions, EntityOptions } from './world/entities';
export { castShadows, SHADOW_CASTERS } from './world/lighting/objectShadow';
export type { ShadowCaster } from './world/lighting/objectShadow';
export type { Passer, Passers } from './world/ground/passers';
export { ChaseCamera, DEFAULT_RIG } from './world/camera/chaseCamera';
export type { ChaseRig, ChaseTarget } from './world/camera/chaseCamera';
export { ObserverCamera, OBSERVER_MIN_HEIGHT } from './world/camera/observerCamera';
export type { ObserverPose } from './world/camera/observerCamera';
export type { ObserverStation } from './world/camera/observerStations';
export { BOOST, OrbitCamera } from './common/orbitCamera';
export { MapInset } from './map/mapInset';
export { parchmentMap, PARCHMENT_MOST } from './map/parchment/parchmentMap';
export type {
  ParchmentLack,
  ParchmentMap,
  ParchmentMark,
  ParchmentOptions,
  ParchmentStep,
  PlaceSign,
} from './map/parchment/parchmentMap';
export { MAP_FLOOR } from './map/mapCamera';
export { loadLabelFonts } from './map/labels/loadLabelFonts';
export type { InfraLayer } from './map/infra/infraModel';
export type { PathLayer } from './map/infra/pathModel';
export { CARRIED_LOOK, CarriedGlow, CarriedLight } from './world/lighting/carriedLight';
export { PlanetLighting, RAMP } from './world/lighting/planetLighting';
export type { RampClass } from './world/lighting/planetLighting';
export { WeatherFeed } from './weather/weatherFeed';
export { RENDER_SCALES, RenderScaleController } from './common/renderScale';
export type { RenderScaleSetting } from './common/renderScale';
export { QualityGovernor } from './common/qualityGovernor';
export { attachWaterSurface, WaterSurface } from './world/water/surface/waterSurface';
export type { WaterSurfaceOptions, WaterSurfaceStats } from './world/water/surface/waterSurface';
export { attachWaterfallMist, WaterfallMist } from './world/water/mist/waterfallMist';
export type { WaterfallMistStats } from './world/water/mist/waterfallMist';
export type { BuildScheduler } from './common/buildScheduler';
export type { ViewMode } from './common/globeMesh';
export type { TileViewMode } from './common/terrain/tileMesh';
export type { GrassMode } from './world/ground/grassLayer';
export type { ForestPaintPart } from './world/forest/forestPaint';
export type { CoverPaintPart } from './world/ground/coverPaint';
export type { ObjectPaintPart } from './common/models/materialPaint';
