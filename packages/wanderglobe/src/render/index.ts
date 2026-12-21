/**
 * `@nickelm/wanderglobe/render`: the world view and the map, and the hooks a game draws its entities
 * with (P-047, Section 2): camera-relative placement (Rule 4), the model library and builder,
 * the lit and indoor model materials, the objects' shadows, the chase camera's rig, the sun and
 * sky, and the weather feed. The `EntityLayer` for rigid and skinned meshes is still to build.
 */
export { WorldScene } from './world/worldScene';
export { WorldMapScene } from './map/mapScene';
export type { WorldMapSceneOptions } from './map/mapScene';
export { placeCameraRelative, placePlanetCentered } from './common/cameraRelative';
export { libraryModel, litModelMaterial, modelGeometry } from './common/models/threeModel';
export { indoorModelMaterial } from './world/infra/tunnelLayer';
export { castShadows } from './world/lighting/objectShadow';
export { ChaseCamera, DEFAULT_RIG } from './world/camera/chaseCamera';
export type { ChaseRig, ChaseTarget } from './world/camera/chaseCamera';
export { PlanetLighting } from './world/lighting/planetLighting';
export { WeatherFeed } from './weather/weatherFeed';
