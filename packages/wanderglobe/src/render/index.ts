/**
 * `@nickelm/wanderglobe/render`: the world view and the map, and the hooks a game draws its
 * entities with (P-047, Section 2; P-049, Section 1): `WorldScene` with its typed `settings`
 * (WP-2.136) and `WorldMapScene`, a world opened shown in both (`showWorld`) and the renderer's
 * settle kernel for it (`settleBanks`); WebGPU's checks (Rule 7); the cameras (observer, chase,
 * orbit) and the map's inset; camera-relative placement (Rule 4); the model library and builder,
 * the lit and indoor model materials, the objects' shadows, the sun and sky; the render scale and
 * the quality governor; the weather feed; and the facts a panel sets the view with (the layers'
 * modes, the paint's parts, the starting budgets). The `EntityLayer` for rigid and skinned meshes
 * is still to build.
 */
export { WorldScene } from './world/worldScene';
export type { WorldCameraMode } from './world/worldScene';
export { WorldSceneSettings, worldSceneDefaults } from './world/sceneSettings';
export { WorldMapScene } from './map/mapScene';
export type { WorldMapSceneOptions } from './map/mapScene';
export { showWorld } from './showWorld';
export type { ShownWorld } from './showWorld';
export { settleBanks } from './common/terrain/settleBanks';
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
export { indoorModelMaterial } from './world/infra/tunnelLayer';
export { castShadows, SHADOW_CASTERS } from './world/lighting/objectShadow';
export type { ShadowCaster } from './world/lighting/objectShadow';
export { ChaseCamera, DEFAULT_RIG } from './world/camera/chaseCamera';
export type { ChaseRig, ChaseTarget } from './world/camera/chaseCamera';
export { ObserverCamera, OBSERVER_MIN_HEIGHT } from './world/camera/observerCamera';
export type { ObserverPose } from './world/camera/observerCamera';
export type { ObserverStation } from './world/camera/observerStations';
export { BOOST, OrbitCamera } from './common/orbitCamera';
export { MapInset } from './map/mapInset';
export { MAP_FLOOR } from './map/mapCamera';
export { loadLabelFonts } from './map/labels/loadLabelFonts';
export { INFRA_LAYERS } from './map/infra/infraModel';
export type { InfraLayer } from './map/infra/infraModel';
export { PATH_LAYERS } from './map/infra/pathModel';
export type { PathLayer } from './map/infra/pathModel';
export { PlanetLighting } from './world/lighting/planetLighting';
export { WeatherFeed } from './weather/weatherFeed';
export { RENDER_SCALES, RenderScaleController } from './common/renderScale';
export type { RenderScaleSetting } from './common/renderScale';
export { QualityGovernor } from './common/qualityGovernor';
export type { BuildScheduler } from './common/buildScheduler';
export { VIEW_MODES } from './common/globeMesh';
export type { ViewMode } from './common/globeMesh';
export type { TileViewMode } from './common/terrain/tileMesh';
export { GRASS_MODES } from './world/ground/grassLayer';
export type { GrassMode } from './world/ground/grassLayer';
export { FOREST_PAINT_PARTS, parseForestPaint } from './world/forest/forestPaint';
export type { ForestPaintPart } from './world/forest/forestPaint';
export { PAINT_COVER_PARTS, parseCoverPaint } from './world/ground/coverPaint';
export type { CoverPaintPart } from './world/ground/coverPaint';
export { OBJECT_PAINT_PARTS, parseObjectPaint } from './common/models/materialPaint';
export type { ObjectPaintPart } from './common/models/materialPaint';
export { parseSoftForms } from './common/models/softForms';
