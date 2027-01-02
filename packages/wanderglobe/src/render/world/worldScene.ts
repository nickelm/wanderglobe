/**
 * The world view's scene: the M1 debug cube-sphere, the tiled terrain,
 * the sun and two cameras, rendered camera-relative (see common/cameraRelative.ts):
 *
 * - the **observer camera** at a base or port, the world view's own, from the
 *   ground to 20 km;
 * - the **free camera**, an orbit camera from orbit down to 500 m, a development
 *   tool behind a dev flag;
 * - the **chase camera** behind the walker.
 *
 * The frame goes through the post-processing pipeline (post/postPipeline.ts);
 * `postEnabled = false`, or a pipeline that fails, draws directly as before.
 */
import { DebugLineLayer } from './debugLineLayer';
import {
  AgXToneMapping,
  AmbientLight,
  DirectionalLight,
  Group,
  PerspectiveCamera,
  Scene,
  Vector2,
} from 'three/webgpu';
import type { Mesh, Node, Object3D, WebGPURenderer } from 'three/webgpu';
import { DrawingPipelines } from '../common/drawingPipelines';
import { clearCanvas } from '../common/clearCanvas';
import { dropMesh } from '../common/dropMesh';
import { placePlanetCentered } from '../common/cameraRelative';
import { BuildScheduler } from '../common/buildScheduler';
import { bufferAdopter } from '../common/adoptBuffer';
import { EARTH_ORBIT } from '../../core/calendar';
import type { WorldCalendar, OrbitParams } from '../../core/calendar';
import type { CubeGrid } from '../../core/cubeGrid';
import { celestialRotation, moonDirection, moonIlluminatedFraction } from '../../core/moon';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import {
  ObserverCamera,
  OBSERVER_FINE_GROUND_HEIGHT,
  OBSERVER_INSET,
} from './camera/observerCamera';
import { ChaseCamera, PULL_INSET } from './camera/chaseCamera';
import { MAX_TILE_LEVEL } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { LayeredGround } from '../../world/edits/ground';
import { tileCap } from '../../world/edits/stack';
import type { GroundColumn } from '../../world/edits/ground';
import { ClimateTexture } from '../common/climateTexture';
import { CloudLayer } from './clouds/cloudLayer';
import { Volumetrics } from './clouds/volumetrics';
import { WeatherTexture } from './clouds/weatherTexture';
import { SettlementTrees } from './forest/settlementTrees';
import { ForestLayer } from './forest/forestLayer';
import { GrassLayer } from './ground/grassLayer';
import { FLOOR_KIT } from './ground/coverKit';
import { GroundCoverLayer } from './ground/groundCoverLayer';
import { showPassers } from './ground/passerBend';
import { PASSERS, Passers } from './ground/passers';
import type { Passer } from './ground/passers';
import { FieldBoundaryLayer } from './fields/boundaryLayer';
import { GlobeMesh } from '../common/globeMesh';
import { PlanetLighting } from './lighting/planetLighting';
import { TerrainShadow } from './lighting/terrainShadow';
import { ObjectShadow } from './lighting/objectShadow';
import { dustExtinction, WeatherState } from './weather/weatherState';
import { Lightning } from './weather/lightning';
import { Precipitation } from './weather/precipitation';
import { HURRY, NEAR, TerrainRenderer } from './terrain/terrainRenderer';
import { MotionEstimate } from '../common/terrain/prefetch';
import { OrbitCamera, attachOrbitInput } from '../common/orbitCamera';
import { CityLayer } from './city/cityLayer';
import { GrownLayer } from './city/grownLayer';
import { ROOM_LOOK } from './city/roomLight';
import { EffectsSystem } from './effects/effectsSystem';
import { LanternLights } from './city/lanternLights';
import { CarriedGlow, CarriedLight } from './lighting/carriedLight';
import { FlashLights } from './effects/flashLights';
import { StructureLayer } from './infra/structureLayer';
import { SceneObstacles } from './sceneObstacles';
import type { ObstacleField } from '../../world/obstacles';
import { BridgeLayer } from './infra/bridgeLayer';
import { SiteLayer } from './sites/siteLayer';
import { IndoorLight, TunnelLayer } from './infra/tunnelLayer';
import { EntityLayer } from './entities';
import { INDOOR, shelter } from './infra/tunnelLight';
import { OpeningLayer } from './infra/openingLayer';
import { InteriorClear } from './infra/portalCells';
import type { MouthView } from './infra/portalCells';
import type { Alignments } from '../../world/networks/alignments';
import type { InfraScene, OldLine, WalkedLine } from './infra/infraScene';
import { WalkTiles } from './infra/walkTiles';
import { PostPipeline } from './post/postPipeline';
import { WorldSceneSettings } from './sceneSettings';
import { sceneLayers } from './sceneLayers';
import { RENDER_DETAIL } from '../common/terrain/tileMesh';
import { DEFAULT_TILE_MEMORY_MIB } from '../common/terrain/terrainBudget';
import { GROUND_PROFILE } from '../../profiles/ground';
import type { EngineProfile } from '../../profiles/profile';
import type { WeatherView } from '../../world/weather/frame';
import { HIGHEST_TIDE, tidePhase } from '../../world/water/tides';
import { plannedCoast } from '../../world/query/tide';
import { FloodReach, paintedSea } from './water/seaLevel';

export type WorldCameraMode = 'observer' | 'free' | 'chase';

/** What the scene reads from either camera each frame. */
interface ViewCamera {
  readonly eye: Vec3d;
  readonly forward: Vec3d;
  readonly up: Vec3d;
  near: number;
  far: number;
}

export interface WorldSceneOptions {
  radius: number;
  grid: CubeGrid;
  /** Attach mouse and keyboard input to the canvas (default true; off for headless renders). */
  input?: boolean;
  /**
   * The engine profile whose budgets and layers the view takes (WP-2.138; the ground profile by
   * default). The render detail's finest level it sets is module-wide, as
   * `settings.renderDetailLevel` is.
   */
  profile?: EngineProfile;
}

/**
 * The time the ground has had to get wet or to dry in a frame (s): the frame's game seconds
 * where the game clock runs faster than real time, else the frame's real seconds (`effectDt`,
 * 0 while paused). A clock that stands still or was set back counts as real time.
 */
export function wetnessStep(effectDt: number, gameStep: number): number {
  return effectDt > 0 && gameStep > effectDt ? gameStep : effectDt;
}

/** The layers that build before all others (`WorldScene.buildFirst`). */
const GROUND: ReadonlySet<string> = new Set(['terrain']);
const TREES: ReadonlySet<string> = new Set(['terrain', 'trees']);
const COVER: ReadonlySet<string> = new Set(['terrain', 'cover', 'floor']);
const NONE: ReadonlySet<string> = new Set();
/** Materials without which a cover does not come off (`pictureWhole`), by name. */
const PICTURE = /^(ground|ground depth|Background.*|post .*|bloom .*|Character)$/;
/** How long a cover stays for the pipelines of the rest, once those are there (ms). */
const REST_PATIENCE = 4000;

/** The chase camera's reference point over the feet of what it follows (m), a figure's eye. */
const FOLLOWED_EYE = 1.62;
/** The grass and its roots stand this near the eye at most (m). */
const GRASS_NEAR = 100;
/** How far beside a cleared line a tree's crown may stand in it (m). */
const CROWN_REACH = 12;

export class WorldScene {
  /** The engine profile the view was made with (`WorldSceneOptions.profile`). */
  readonly profile: EngineProfile;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  /** The free (debug) camera. */
  readonly orbit: OrbitCamera;
  /** The observer camera: a free camera from standing height to orbit. */
  readonly observer: ObserverCamera;
  /** The chase camera behind a walker or a craft; its input is the app's. */
  readonly chase: ChaseCamera;
  /** Characters, mounts and other actors, placed camera-relative by their owners in `beforeDraw`. */
  readonly actors = new Group();
  /**
   * A game's figures, rigid or skinned (entities/entityLayer.ts, WP-2.120): given to the layer
   * once, posed and placed by their owners in `beforeDraw`, culled and placed camera-relative here.
   */
  readonly entities = new EntityLayer();
  /**
   * Who passes among the plants near the camera (WP-2.228b): ferns, bushes, saplings, tall grass and
   * flowers bend away from them. By default the shown figures of `entities` and what the chase camera
   * follows on foot; a game names its own by `passers.set(figures)`; `passers.enabled` switches it.
   */
  readonly passers = new Passers(() => this.figures());
  private readonly passing: Passer[] = [];
  private readonly followed = { id: 'followed', feet: new Vec3d(), radius: 0.35, height: 1.8 };
  /**
   * Called each frame once the camera has moved, before drawing, with the eye:
   * where actor owners place their objects camera-relative.
   */
  beforeDraw: ((eye: Readonly<Vec3d>) => void) | null = null;
  readonly globe: GlobeMesh;
  /** Sun and camera uniforms shared by every lit planet material. */
  readonly lighting: PlanetLighting;
  /** Climate fields by direction for shaders; set with the world. */
  readonly climate = new ClimateTexture();
  /** Live cloud cover and precipitation from the clock. */
  readonly weather = new WeatherTexture();
  /** The weather at the camera as uniforms for every effect (weather/weatherState.ts). */
  readonly weatherState = new WeatherState();
  /**
   * Mountain shadows on everything the sun lights (lighting/terrainShadow.ts). They need the
   * world's global heights: `shadows.setHeights(global.height, global.n)` with the terrain's world.
   */
  readonly shadows: TerrainShadow;
  /**
   * The objects' shadows within about 120 m (lighting/objectShadow.ts, WP-2.78): trees,
   * buildings, the cover and the walker on the ground and on each other.
   */
  readonly objectShadows: ObjectShadow;
  /**
   * The switches that reach past the layers into the kernels and the shared materials (WP-2.136):
   * the forest's, the cover's and the objects' paint, the tunnels' growth, the soft forms, the
   * objects' shadows by kind, the render detail's finest level and the river lists' levels.
   */
  readonly settings: WorldSceneSettings = new WorldSceneSettings(this);
  /** Tiled LOD terrain; drawn instead of the M1 grid mesh once a world has a global pass. */
  readonly terrain: TerrainRenderer;
  /** The tree kit near the camera, on the terrain's canopy shell. */
  readonly forest: ForestLayer;
  /** Ground cover near a low camera. */
  readonly groundCover: GroundCoverLayer;
  /** What lies under the forests' trees (WP-2.231a): a second cover layer, with the floor's kit. */
  readonly forestFloor: GroundCoverLayer;
  /** The grass carpet (WP-2.49): the mix by default (D-332); mode 'off' draws nothing. */
  readonly grass: GrassLayer;
  /** Buildings of towns and industry near the camera. */
  readonly structures: StructureLayer;
  /** Settlements drawn from their plans. */
  readonly cities: CityLayer;
  readonly grown: GrownLayer;
  /**
   * The one main-thread build budget the terrain, trees, ground cover, buildings and
   * settlements share each frame (WP-2.12a, D-094).
   */
  readonly builds = new BuildScheduler();
  /** Off draws the old town scatter instead of planned settlements. */
  citiesOn = true;
  /** Bridges of the aligned roads. */
  readonly bridges: BridgeLayer;
  /** What the host puts on the world near the eye (P-079). */
  readonly sites: SiteLayer;
  /** The fields' walls, hedges, gates, stiles and cairns, and the terraces' stone faces (WP-2.64c). */
  readonly fieldBoundaries: FieldBoundaryLayer;
  /**
   * What stands on the drawn ground, for bodies, rays and sight (WP-2.119): the trees, rocks and
   * structures the layers draw, kept round the bodies it is told to `follow`. A game sets it as
   * its bodies' and its `WorldQuery`'s `obstacles`; the scene keeps it up to date.
   */
  readonly obstacles: ObstacleField;
  private readonly obstacleHost: SceneObstacles;
  /** Carved tunnels of the aligned roads: bores, torches and portals. */
  readonly tunnels: TunnelLayer;
  /** Debug line work (the edits' debug view, WP-2.91): empty unless a debug view fills it. */
  readonly debugLines = new DebugLineLayer();
  /** The throats of the openings' sites: mouths in slopes, shafts (WP-2.35a). */
  readonly openings: OpeningLayer;
  /**
   * The light at a figure among the actors that may walk into a tunnel (the walker): its owner
   * sets `actorLight.at` and `active` before the scene draws, and a material made with
   * `indoorModelMaterial` reads it (WP-2.36a).
   */
  readonly actorLight = new IndoorLight();
  /**
   * The exposure's adaptation to the camera's enclosure, in stops over the open air's (0..
   * `INDOOR.stops`): it follows the enclosure in `INDOOR.adaptIn` s going in and `adaptOut`
   * coming out, and jumps on a cut (`resetAtmosphere`). Multiplies the renderer's exposure
   * while the frame is drawn (WP-2.36a, D-114).
   */
  adaptation = 0;
  /**
   * Cells and portals (WP-2.36b, D-271): while the camera stands in a tunnel's bore, the
   * outdoors is drawn only while a mouth shows through it, and the frame clears to the rock's
   * dark color outside the mouths' screen rectangles. Off draws everything as before.
   */
  portalCulling = true;
  /** The frame's clear behind the scene: the sky, or the rock inside a bore (`portalCulling`). */
  readonly interiorClear = new InteriorClear();
  /** What the camera saw of its bore at the last frame: null in the open (or culling off). */
  cellView: MouthView | null = null;
  /**
   * The ground the observer camera stands on, in place of the drawn surface (m at a unit
   * direction; null: the surface): for the benchmark's paths through a tunnel's bore.
   */
  observerGround: ((d: Readonly<Vec3d>) => number | null) | null = null;
  private adaptSnap = true;
  private readonly interiorBoxes: number[] = [];
  /** Cloud coverage, cloud shadows and the shell far above the view. */
  readonly clouds: CloudLayer;
  /**
   * Raymarched clouds, fog, dust and rain shafts (clouds/volumetrics.ts), drawn by the
   * pipeline; `volumetrics.quality` sets their cost. Without a pipeline the shell stands in.
   */
  readonly volumetrics: Volumetrics;
  /** Unit vector toward the sun, world frame. Set by the app from the ephemeris. */
  readonly sun = new Vec3d(1, 0.6, 0.8).normalize();
  /**
   * Game time of the frame (s), set by the app each frame before `render`: the moon and the
   * stars are placed from it, with `planetOrbit` and `calendar` (core/moon.ts).
   */
  gameTime = 0;
  /** The planet's orbit and the world's calendar, for the moon and the stars (set by the app). */
  planetOrbit: OrbitParams = EARTH_ORBIT;
  calendar: WorldCalendar = { startDay: 0, startTimeOfDay: 0 };
  /** Unit vector toward the moon, world frame: from the ephemeris at `gameTime`, each frame. */
  readonly moon = new Vec3d(0, -1, 0);
  /** The weather read at the camera each frame, or null for clear air (set by the app). */
  weatherView: WeatherView | null = null;
  /**
   * The post-processing pipeline: volumetrics, overlay, bloom, grade, grain
   * (post/postPipeline.ts). Null if it could not be built or failed while drawing.
   */
  pipeline: PostPipeline | null = null;
  /** Draw through the pipeline; false draws the scene directly, with the renderer's tone curve only. */
  postEnabled = true;
  /**
   * Rain, snow and dust near the camera (weather/precipitation.ts), drawn in the pipeline's
   * overlay; null without a pipeline. `precipitation.enabled` switches the particles.
   */
  precipitation: Precipitation | null = null;
  /**
   * Smoke, fire and explosions: the owners of sources (the app, the city layer) track emitters and send effect events to
   * it; the scene steps and draws it each frame.
   */
  readonly effects: EffectsSystem;
  /** The explosions' flash lights, which light every surface. */
  readonly flashLights = new FlashLights();
  /** The street lanterns' light round the eye, fed by the grown settlements. */
  readonly lanternLights = new LanternLights();
  /** A light the game carries, and the wisp it is seen by: off until its `level` is raised. */
  readonly carriedLight = new CarriedLight();
  readonly carriedGlow = new CarriedGlow(this.carriedLight);
  private readonly effectsWind = new Vec3d();
  /**
   * Lightning: flashes, the bolt and thunder (weather/lightning.ts). The app sets its `seed`
   * (the world's) and `onThunder`; `lightning.enabled` switches it. Without a pipeline it
   * still flashes and thunders, without a bolt.
   */
  readonly lightning: Lightning;
  /** Draw the tiled terrain when available (otherwise the M1 grid mesh). */
  useTiles = true;
  /** Whether the terrain has a world to draw (set by the app). */
  terrainReady = false;
  /** The game time of the last frame's weather update, for the ground's wetness. */
  private wetAt = Number.NaN;
  /**
   * Called on every cut (`resetAtmosphere`): the app holds what it measures from the next
   * frames, which load tiles and compile shaders, and stops sounds that were on their way.
   */
  onCut: (() => void) | null = null;
  /** Called with the eye (planet-centered, m) on every frame, before the layers are updated. */
  onFrame: ((eye: Readonly<Vec3d>) => void) | null = null;
  /**
   * True while the game clock stands still (set by the app): the weather's animation, the
   * particles and the lightning hold, while the camera still moves.
   */
  paused = false;
  private detachInput: (() => void) | null = null;
  private mode: WorldCameraMode = 'free';
  private readonly scratch = new Vec3d();
  /** The chase camera's layered ground (`chaseLayers`). */
  private chaseGround: LayeredGround | null = null;
  /** The observer's layered ground (`observerLayersAt`). */
  private observerLayers: LayeredGround | null = null;
  /** The camera's velocity, for the terrain's look-ahead. */
  private readonly motion = new MotionEstimate();
  /** The viewport's height in CSS pixels: what the terrain's LOD and the input count in. */
  private viewportHeight = 1;
  private readonly bufferSize = new Vector2();
  private readonly sunLight = new DirectionalLight(0xffffff, 2.5);

  constructor(
    readonly renderer: WebGPURenderer,
    options: WorldSceneOptions,
  ) {
    this.camera = new PerspectiveCamera(45, 1, 1, 2);
    this.orbit = new OrbitCamera(options.radius);
    this.observer = new ObserverCamera(options.radius);
    this.chase = new ChaseCamera(options.radius);
    this.lighting = new PlanetLighting(options.radius);
    // The explosions' flashes and the lanterns light every surface: hooked before lit materials
    // are built.
    this.lighting.localLight = (relative) =>
      this.flashLights.at(relative).add(this.lanternLights.at(relative)) as Node<'vec3'>;
    this.lighting.carried = this.carriedLight;
    // Clouds first: their shadow hook must be in place before lit materials are built.
    this.clouds = new CloudLayer(options.radius, this.lighting, this.weather);
    this.lighting.sunVisibility = (p) => this.clouds.shadow(p);
    this.lighting.overcast = (p) => this.clouds.overcast(p);
    // Likewise the terrain's shadow; its bake reads the terrain's tiles.
    this.shadows = new TerrainShadow(this.lighting.sunDirection, options.radius);
    this.lighting.terrainShadow = (p) => this.shadows.visibility(p);
    // And the objects' shadow map, read at the camera-relative point.
    this.objectShadows = new ObjectShadow(
      renderer.reversedDepthBuffer,
      (options.profile ?? GROUND_PROFILE).budgets.memory.objectShadowTexels,
    );
    this.lighting.objectShadow = (relative, normal, receive, own, steady) =>
      this.objectShadows.visibility(relative, normal, receive, own, steady);
    this.terrain = new TerrainRenderer(this.lighting, this.climate);
    // The tile meshes' data from GPU pages, written on three's own device (WP-2.12c).
    this.terrain.adoptBuffer = bufferAdopter(renderer);
    this.shadows.tiles = this.terrain;
    this.forest = new ForestLayer(this.terrain, this.lighting, this.climate, this.terrain.land);
    this.groundCover = new GroundCoverLayer(
      this.terrain,
      this.lighting,
      this.climate,
      this.terrain.land,
    );
    this.forestFloor = new GroundCoverLayer(
      this.terrain,
      this.lighting,
      this.climate,
      this.terrain.land,
      FLOOR_KIT,
    );
    this.forestFloor.giants = () => this.forest.giants;
    this.forest.onGrow = (kit, r) => {
      this.forestFloor.grow(kit, r);
      this.groundCover.grow(kit, r);
    };
    this.grass = new GrassLayer(this.terrain, this.lighting);
    this.structures = new StructureLayer(this.terrain, this.lighting);
    this.cities = new CityLayer(this.terrain, this.lighting);
    // The settlements that grew, near the eye; the city layer's boxes take over farther out (P-065).
    this.grown = new GrownLayer(
      this.lighting,
      { land: this.terrain.land, climate: this.climate },
      this.terrain.exaggerationUniform,
      (options.profile ?? GROUND_PROFILE).budgets.memory.earthTexels,
    );
    this.cities.grown = this.grown;
    this.cities.group.add(this.grown.group);
    // Their trees are the forest's (WP-2.294).
    this.grown.trees = new SettlementTrees(
      this.forest,
      this.lighting,
      this.climate,
      this.terrain.land,
      () => this.renderer.samples > 1,
    );
    this.grown.group.add(this.grown.trees.group);
    this.grown.lanternLights = this.lanternLights;
    this.fieldBoundaries = new FieldBoundaryLayer(this.terrain, this.lighting);
    for (const layer of [
      this.terrain,
      this.forest,
      this.groundCover,
      this.forestFloor,
      this.structures,
      this.cities,
      this.grown,
      this.fieldBoundaries,
    ])
      layer.builds = this.builds;
    // Woods and parks inside planned towns keep their trees and canopy.
    const cityBuilt = (d: Readonly<Vec3d>) => (this.cities.enabled ? this.cities.builtAt(d) : null);
    this.forest.cityBuilt = cityBuilt;
    this.terrain.cityBuilt = cityBuilt;
    this.groundCover.cityBuilt = cityBuilt;
    this.forestFloor.cityBuilt = cityBuilt;
    this.groundCover.planted = (c, reach) =>
      this.cities.enabled ? this.cities.planted(c, reach) : [];
    // What grows on a settlement's ground is placed anew, and nothing else, and stands as it was
    // until then.
    this.cities.onNearPlan = (center, reach, since) => {
      const stack = this.terrain.edits?.stack;
      const R = options.radius;
      const touched = (t: TileKey, more = 0): boolean => {
        const { c, angle } = tileCap(t);
        return (
          c.distanceTo(center) < angle + (reach + more) / R ||
          (stack?.reachedSince(t, since, MAX_TILE_LEVEL) ?? false)
        );
      };
      this.forest.dropWhere((t) => touched(t));
      this.groundCover.dropWhere((t) => touched(t));
      this.forestFloor.dropWhere((t) => touched(t, FLOOR_KIT.reach));
      const eye = this.scratch.copy(this.lastEye).normalize();
      if (eye.distanceTo(center) * R < reach + GRASS_NEAR) this.grass.refresh();
    };
    this.cities.onDust = (center, reach) => {
      const dusted = (t: TileKey): boolean => {
        const { c, angle } = tileCap(t);
        return c.distanceTo(center) < angle + reach / options.radius;
      };
      this.groundCover.dropWhere(dusted);
      this.forestFloor.dropWhere(dusted);
    };
    this.grass.townGrass = (c, reach) =>
      this.cities.enabled ? this.cities.grassTester(c, reach) : null;
    this.bridges = new BridgeLayer(this.terrain, this.lighting);
    this.sites = new SiteLayer(this.terrain, this.lighting);
    this.sites.onFlowers = (key, { dir, radius, flowers: strength = 0 }) =>
      this.grass.flowers.setSpot(key, { at: new Vec3d(...dir), radius, strength, sort: 'daisy' });
    // Trees and the shell over them leave the ground a site keeps clear, and what grows low there too.
    this.sites.onClear = (lines) => {
      this.terrain.currentWorld?.infra?.keepClear(lines);
      const R = options.radius;
      const round = lines.map(({ a, b, reach }) => {
        const from = new Vec3d(...a);
        const to = new Vec3d(...b);
        const far = from.distanceTo(to) / 2 + (reach + CROWN_REACH) / R;
        return { middle: from.add(to).scale(0.5), far };
      });
      const touched = (t: TileKey, more = 0): boolean => {
        const { c, angle } = tileCap(t);
        return round.some(({ middle, far }) => c.distanceTo(middle) < angle + far + more / R);
      };
      this.forest.dropWhere((t) => touched(t));
      this.groundCover.dropWhere((t) => touched(t));
      this.forestFloor.dropWhere((t) => touched(t, FLOOR_KIT.reach));
      const eye = this.scratch.copy(this.lastEye).normalize();
      if (round.some(({ middle, far }) => eye.distanceTo(middle) < far + GRASS_NEAR / R))
        this.grass.refresh();
      this.terrain.lowerShell((t) => touched(t));
    };
    this.tunnels = new TunnelLayer(this.terrain, this.lighting);
    this.openings = new OpeningLayer(this.terrain, this.lighting);
    this.obstacleHost = new SceneObstacles(this, options.radius);
    this.obstacles = this.obstacleHost.field;
    // The sky, drawn behind everything: its LUT, the sun, the moon and the stars.
    // Inside a bore, the rock's dark color but where a mouth shows (`interiorClear`).
    this.scene.backgroundNode = this.interiorClear.node(this.lighting.atmosphere.skyNode());
    this.globe = new GlobeMesh(options.grid, options.radius);
    this.scene.add(
      this.globe.group,
      this.terrain.group,
      this.forest.group,
      this.groundCover.group,
      this.forestFloor.group,
      this.grass.group,
      this.structures.group,
      this.cities.group,
      this.fieldBoundaries.group,
      this.bridges.group,
      this.sites.group,
      this.tunnels.group,
      this.openings.group,
      this.clouds.group,
      this.actors,
      this.entities.group,
      this.debugLines.group,
    );
    // Smoke, fire and explosions: one system for every source.
    this.effects = new EffectsSystem(this.lighting, options.radius, this.flashLights);
    this.effects.groundAt = (d) =>
      this.useTiles && this.terrainReady ? this.terrain.displayHeightAt(d) : 0;
    this.cities.effects = this.effects;
    this.grown.effects = this.effects;
    this.scene.add(this.effects.group, this.carriedGlow.mesh);

    // Scene lights serve only the M1 grid mesh (a debug view); the terrain lights itself.
    // Light directions are translation-invariant, so camera-relative offsets do not affect them.
    this.scene.add(this.sunLight, new AmbientLight(0xffffff, 0.35));
    renderer.toneMapping = AgXToneMapping;
    try {
      this.pipeline = new PostPipeline(renderer);
    } catch (error) {
      console.warn('Post-processing is unavailable; the world view draws directly.', error);
    }
    this.volumetrics = new Volumetrics({
      lighting: this.lighting,
      clouds: this.clouds,
      weather: this.weather,
      state: this.weatherState,
    });
    if (this.pipeline) this.volumetrics.attach(this.pipeline);
    this.lightning = new Lightning(
      options.radius,
      this.weatherState,
      this.lighting,
      this.pipeline?.sceneDistance ?? null,
    );
    this.lightning.groundAt = (d) =>
      this.useTiles && this.terrainReady ? this.terrain.displayHeightAt(d) : null;
    if (this.pipeline) {
      this.precipitation = new Precipitation(
        this.weatherState,
        this.lighting,
        this.pipeline.sceneDistance,
        this.pipeline.interiors,
      );
      this.pipeline.overlay.add(this.precipitation.group, this.lightning.group);
    }
    this.inputEnabled = options.input !== false;
    // The profile's budgets and layers (WP-2.138): under the ground profile each value written
    // is the one its module already held.
    const profile = (this.profile = options.profile ?? GROUND_PROFILE);
    const b = profile.budgets;
    this.terrain.lod = { ...b.lod, cull: true };
    // The terrain's caches start at the ground profile's tile memory; another is set here (the
    // setter's product may differ from the caches' first in the last bit).
    if (b.tileMemoryMiB !== DEFAULT_TILE_MEMORY_MIB) this.terrain.budgetMiB = b.tileMemoryMiB;
    this.terrain.pools = b.memory;
    this.cities.citiesAhead = b.memory.mapCitiesAhead;
    this.cities.plannerRest = b.memory.plannerRest;
    this.terrain.prefetch.bubble = b.prefetch.bubble;
    this.terrain.prefetch.aheadSeconds = b.prefetch.aheadSeconds;
    this.builds.budgetMs = b.buildBudgetMs;
    if (this.pipeline) this.pipeline.occlusion.range = b.occlusionRange;
    this.builds.weights.set('terrain', b.terrainShare);
    RENDER_DETAIL.finestLevel = b.renderDetailLevel;
    this.settings.attachLayers(sceneLayers(this, profile.layers));
  }

  /**
   * Whether mouse, touch and keyboard drive this scene's camera. Both views share one
   * canvas, so only the active view listens.
   */
  get inputEnabled(): boolean {
    return this.detachInput !== null;
  }

  /**
   * Whether the scene's own input takes touch only (the free camera, WP-2.22: the app's
   * input layer has the mouse, the wheel and the keys). Read when input is enabled.
   */
  inputTouchOnly = false;

  set inputEnabled(on: boolean) {
    if (on === this.inputEnabled) return;
    if (on && this.mode === 'chase') {
      // The chase target's input belongs to the app.
      this.detachInput = () => {};
    } else if (on) {
      this.detachInput = attachOrbitInput(
        this.renderer.domElement,
        this.mode === 'observer' ? this.observer : this.orbit,
        () => (this.camera.fov * Math.PI) / 180 / this.viewportHeight,
        this.inputTouchOnly,
      );
    } else {
      this.detachInput!();
      this.detachInput = null;
    }
  }

  /** Which camera draws the view; input follows it. */
  get cameraMode(): WorldCameraMode {
    return this.mode;
  }

  set cameraMode(mode: WorldCameraMode) {
    if (mode === this.mode) return;
    const listening = this.inputEnabled;
    this.inputEnabled = false;
    this.mode = mode;
    this.inputEnabled = listening;
  }

  /**
   * Infrastructure drawn on the terrain: buildings and tree
   * clearings here; roads and lights come with the terrain world.
   */
  setInfrastructure(scene: InfraScene | null): void {
    this.structures.setScene(scene);
    this.forest.setInfrastructure(scene);
    this.groundCover.setInfrastructure(scene);
    this.forestFloor.setInfrastructure(scene);
    this.grass.setInfrastructure(scene);
    this.openings.setSites(scene?.openingSites ?? [], this.orbit.radius);
  }

  private readonly lastEye = new Vec3d();
  private hurried = false;
  private groundAt = -Infinity;

  /**
   * Nothing of the view is seen (it is under a cover): a frame may then build for `HURRY` times as
   * long, and the ground takes its levels without a morph.
   */
  get hurry(): boolean {
    return this.hurried;
  }
  set hurry(on: boolean) {
    if (on === this.hurried) return;
    this.hurried = on;
    this.partialSince = performance.now();
    const times = (v: number) => (on ? v * HURRY : v / HURRY);
    this.terrain.hurried = on;
    this.builds.budgetMs = times(this.builds.budgetMs);
    this.obstacles.perFrame = times(this.obstacles.perFrame);
    this.cities.patchBudgetMs = times(this.cities.patchBudgetMs);
    this.sites.budgetMs = times(this.sites.budgetMs);
    // The first fills, slow while their code is compiled, run under the cover.
    for (const l of [this.groundCover, this.forestFloor]) l.fillBudgetMs = times(l.fillBudgetMs);
  }

  /**
   * Whether the ground round `d` is final, where the eye is: the tiles drawn there, the settlements
   * whose ground may reach it, and round a followed body everything it can meet.
   */
  standsAt(d: Readonly<Vec3d>): boolean {
    return (
      this.terrain.standsAt(d) &&
      (!this.obstacles.following || !this.obstacles.enabled || this.obstacles.ready(d)) &&
      this.cities.plannedNear(d, NEAR) &&
      this.pictureWhole()
    );
  }

  private partialSince = Infinity;

  /**
   * Whether the last frame had the pipelines of all it was to draw, or of the ground and the sky at
   * least while the rest has been given its time (`REST_PATIENCE`).
   */
  private pictureWhole(): boolean {
    const waiting = DrawingPipelines.of(this.renderer)?.waiting ?? [];
    const now = performance.now();
    if (waiting.length === 0 || waiting.some((name) => PICTURE.test(name))) {
      this.partialSince = now;
      return waiting.length === 0;
    }
    return now - this.partialSince > REST_PATIENCE;
  }

  private samples: Mesh[] | null = null;
  /** The grown trees and undergrowth the samples were made with. */
  private sampled: readonly unknown[] = [null, null, null];

  /**
   * Draws the scene before there is a world in it, with one of each mesh that every world has, so
   * that their shaders are written and compiled beside the loading (`DrawingPipelines`). To call now
   * and then; false while something is still on its way. Call `endAhead` once a world is in the scene.
   */
  drawAhead(): boolean {
    const pipelines = DrawingPipelines.of(this.renderer);
    if (!pipelines || this.terrain.currentWorld) return true;
    const { renderer, scene, camera } = this;
    // The grown trees' impostors are baked meanwhile; with them the forest has other materials.
    const grown = this.forest.step();
    const now = [this.forest.grown, this.forestFloor.undergrowth, this.groundCover.undergrowth];
    if (now.some((x, i) => x !== this.sampled[i])) this.endAhead();
    this.sampled = now;
    this.samples ??= [
      ...this.forest.sample(),
      ...this.groundCover.sample(renderer),
      ...this.forestFloor.sample(renderer),
      ...this.grass.sample(renderer),
    ];
    for (const mesh of this.samples) {
      mesh.visible = true;
      mesh.frustumCulled = false;
    }
    const had = scene.children.map((c) => c.visible);
    // The lights as they are: a shader's text is kept by the scene's.
    const lit = (c: Object3D) => (c as { isLight?: boolean }).isLight === true;
    for (const c of scene.children) c.visible = c === this.terrain.group || (c.visible && lit(c));
    scene.add(...this.samples);
    const hide = this.terrain.showAhead();
    pipelines.begin();
    const before = pipelines.skipped;
    try {
      if (this.pipeline) this.pipeline.renderAhead(scene, camera);
      else renderer.render(scene, camera);
      // Nothing of it is shown, whatever lies over the canvas.
      clearCanvas(renderer);
    } finally {
      hide();
      scene.remove(...this.samples);
      scene.children.forEach((c, i) => (c.visible = had[i]!));
    }
    return grown && pipelines.skipped === before;
  }

  /** Drops what `drawAhead` drew; the pipelines stay with their materials. */
  endAhead(): void {
    for (const mesh of this.samples ?? []) dropMesh(mesh);
    this.samples = null;
  }

  /**
   * What builds before all else this frame: the terrain where ground near the eye is missing, and under
   * a cover also the trees round the body, then the ground cover there.
   */
  private buildFirst(): ReadonlySet<string> {
    if (this.hurried) return this.forest.stats.ready < NEAR ? TREES : COVER;
    return this.terrain.nearMissing ? GROUND : NONE;
  }

  /**
   * The page draws something else over a view that stands still (Nornir's character creator): all
   * that waits for ground here waits for that too, and leaves it the GPU.
   */
  resting = false;

  /** Whether ground round the eye is missing: what lies far off waits meanwhile. */
  get groundMissing(): boolean {
    if (this.resting) return true;
    // Ground that waits for its kernel is not on its way: what lies far off goes on meanwhile.
    if (this.terrain.compiling) return false;
    const drawn = performance.now() - this.groundAt < 3000;
    return drawn && (this.hurried || this.terrain.nearMissing);
  }

  /** Whether the fine ground waits for its kernel, which compiles (`TerrainRenderer.compiling`). */
  get groundCompiling(): boolean {
    return this.terrain.compiling;
  }

  /** Resolves when no ground round the eye is missing: for tiles asked for beside the view's own. */
  async quiet(): Promise<void> {
    while (this.groundMissing) await new Promise((r) => setTimeout(r, 100));
  }

  /**
   * Takes lines walked after the world was shown into the view (the trails up the peaks,
   * WP-2.124a): their paint, and trees, cover, grass and fields that keep off them. Only what a
   * line reaches is built again, so call it at a cut, never while the player looks on. `paths` are
   * footpaths and game trails laid since (WP-2.174b), which bring their footbridges and fords. True
   * where the tables had no room and the world was set again, which drops every tile.
   */
  addWalks(
    lines: readonly WalkedLine[],
    paths: Alignments | null = null,
    old: readonly OldLine[] = [],
  ): boolean {
    const world = this.terrain.currentWorld;
    const infra = world?.infra;
    if (!infra || (lines.length === 0 && !paths && old.length === 0)) return false;
    const first = infra.addWalks(lines, paths, old);
    if (paths) this.bridges.addPaths(paths);
    const near = new WalkTiles(infra.pathSegments, first, infra.radius);
    world.farmland?.addPaths(infra.pathSegments, first);
    const again = !this.terrain.addWalks(first, near);
    if (again) this.terrain.setWorld(world);
    this.forest.dropNear(near);
    this.groundCover.dropNear(near);
    this.forestFloor.dropNear(near);
    this.grass.dropNear(near);
    if (world.farmland) this.fieldBoundaries.dropNear(near);
    return again;
  }

  /**
   * The surface at a direction where the tide moves the water or bares the bed (m), else null: the
   * cameras keep over it. The app gives it from its world queries; without it the sea stands at 0.
   */
  tideSurface: ((d: Readonly<Vec3d>) => number | null) | null = null;

  /** The drawn surface with its snow (WP-2.47), or the water's at the tide's level. */
  private cameraGround(d: Readonly<Vec3d>): number | null {
    const g = this.terrain.drawnSurfaceAt(d);
    if (g === null || g > HIGHEST_TIDE) return g;
    return (this.tideSurface?.(d) ?? g) + (this.waveAt?.(d) ?? 0);
  }

  /**
   * How high the drawn waves stand over the flat water at a direction (m): the cameras keep over
   * them. Set by the water's surface while it is attached (`WaterSurface.waveAt`).
   */
  waveAt: ((d: Readonly<Vec3d>) => number) | null = null;

  /**
   * Moves the painted sea with the tide under `eye` (docs/water/water-surface.md), for a view that
   * draws no surface of its own over it: the app calls it each frame on phones and tablets. At high
   * tide the paint covers the low ground by the sea too. `tide` is a share of half the range (−1 to
   * 1) in place of the time's.
   */
  paintTide(eye: Readonly<Vec3d>, tide?: number): void {
    const d = this.scratch.copy(eye).normalize();
    const phase = tide ?? tidePhase(d, this.gameTime, this.planetOrbit, this.calendar);
    this.drawnTide = phase;
    const world = this.terrain.currentWorld;
    const coast = plannedCoast(world?.rivers);
    const sea = paintedSea(coast, d, phase);
    if (coast && world && this.floodReach?.coast !== coast)
      this.floodReach = new FloodReach(coast, world.radius);
    this.terrain.water.low.set(sea, this.floodReach ?? undefined);
    this.lighting.atmosphere.sky.seaDrop = sea?.drop ?? 0;
  }

  private floodReach: FloodReach | null = null;

  /**
   * The tide as the sea is drawn, painted or as a surface: a share of half the range (−1 to 1), set
   * by whichever draws it. Boats lie on it.
   */
  drawnTide = 0;

  /** The chase camera's layered ground over the drawn surface, while the world has interiors. */
  private chaseLayers(): ((d: Readonly<Vec3d>, h: number) => GroundColumn | null) | null {
    const layers = this.terrain.edits?.layers ?? null;
    if (!layers || layers.empty) return null;
    if (this.chaseGround?.layers !== layers)
      this.chaseGround = new LayeredGround(layers, (d) => this.cameraGround(d), PULL_INSET);
    const ground = this.chaseGround;
    return (d, h) => ground.at(d, h);
  }

  /**
   * The observer's layered ground over the drawn surface, while the world has interiors: its
   * floor and ceiling under the eye (a bore's void) and the surface over it where it is
   * lifted to, so flying underground needs no G (D-443). The bench's pinned floor, when the
   * app gives one, is the surface here as it is for the clamp.
   */
  private observerLayersAt(): void {
    const layers = this.terrain.edits?.layers ?? null;
    const ob = this.observer;
    if (!layers || layers.empty) {
      ob.layersAt = null;
      ob.aboveAt = null;
      return;
    }
    if (this.observerLayers?.layers !== layers) {
      // The observer's own ground (the bench's floor, the fine or coarse drawn surface) is
      // the terrain of the column, read anew each query.
      const groundAt = (d: Readonly<Vec3d>) => ob.groundAt?.(d) ?? null;
      this.observerLayers = new LayeredGround(layers, groundAt, OBSERVER_INSET);
    }
    const ground = this.observerLayers;
    ob.layersAt = (d, h, reach) => ground.at(d, h, reach);
    ob.aboveAt = (d, feet) => ground.above(d, feet);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.viewportHeight = Math.max(1, height);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** The passers while the host has named none. */
  private figures(): readonly Passer[] {
    const out = this.passing;
    out.length = 0;
    this.entities.passers(this.lastEye, PASSERS.range, out);
    const { pos, up, onGround } = this.chase.target;
    if (this.mode !== 'chase' || !onGround) return out;
    // Its figure may be one of the entities already.
    const feet = this.followed.feet.copy(pos).addScaled(up, -FOLLOWED_EYE);
    if (!out.some((p) => p.feet.distanceTo(feet) < 1)) out.push(this.followed);
    return out;
  }

  /** Advances camera easing and renders one frame. `dt` is real seconds since the last frame. */
  render(dt: number): void {
    const tiles = this.useTiles && this.terrainReady;
    let o: ViewCamera;
    /** Height of the eye above the ground (m). */
    let aboveGround: number;
    if (this.mode === 'chase') {
      const ch = this.chase;
      ch.terrainMaxHeight = this.globe.maxDisplayedHeight;
      // The drawn surface with its snow (WP-2.47), so the eye never sinks into the snow; and the
      // layered ground over it, so the boom shortens against a tunnel's arch and walls (D-111).
      ch.groundAt = tiles ? (d) => this.cameraGround(d) : null;
      ch.lowest = this.tideSurface ? -HIGHEST_TIDE : 0;
      ch.layersAt = tiles ? this.chaseLayers() : null;
      ch.update(dt);
      this.camera.fov = ch.fov / DEG;
      o = ch;
      aboveGround = ch.height;
    } else if (this.mode === 'observer') {
      const ob = this.observer;
      ob.terrainMaxHeight = this.globe.maxDisplayedHeight;
      // The finest drawn surface with its snow (WP-2.47), asked after each move so the observer
      // and the free camera never dip into it; from high up the coarse tiles' height, so orbit
      // does not pin a fine tile under the eye.
      const stand = this.observerGround;
      ob.groundAt = stand
        ? (d) => stand(d) ?? this.cameraGround(d)
        : tiles
          ? (d) =>
              ob.height > OBSERVER_FINE_GROUND_HEIGHT
                ? this.terrain.displayHeightAt(d)
                : this.cameraGround(d)
          : null;
      // The layered ground over the same surface (D-443): the eye flies a bore's void —
      // its floor, its crown, its walls — instead of clamping to the terrain's height.
      if (tiles) this.observerLayersAt();
      else {
        ob.layersAt = null;
        ob.aboveAt = null;
      }
      ob.update(dt);
      this.camera.fov = ob.fov / DEG;
      o = ob;
      aboveGround = ob.height;
    } else {
      const fc = this.orbit;
      fc.terrainMaxHeight = this.globe.maxDisplayedHeight;
      // Ground clamp and near plane from the tile data under the camera (null until loaded).
      const under = this.scratch.copy(fc.eye).normalize();
      const coarse = tiles ? this.terrain.displayHeightAt(under) : null;
      // Low over a snowfield, the snow drawn over the ground too (WP-2.47).
      fc.groundHeight = coarse === null ? null : coarse + this.terrain.snowDepthAt(under);
      fc.update(dt);
      this.camera.fov = 45;
      o = fc;
      aboveGround = fc.altitude - Math.max(0, fc.groundHeight ?? 0);
    }

    if (this.terrainReady) this.onFrame?.(o.eye);
    this.lastEye.copy(o.eye);
    // Camera at the origin, oriented from float64 vectors.
    this.camera.position.set(0, 0, 0);
    this.camera.up.set(o.up.x, o.up.y, o.up.z);
    this.camera.lookAt(o.forward.x, o.forward.y, o.forward.z);
    this.camera.near = o.near;
    this.camera.far = o.far;
    this.camera.updateProjectionMatrix();

    // Nothing stands near an eye this high; a tower or a cliff may stand beside a lower one.
    if (this.pipeline)
      this.pipeline.occlusion.idle = aboveGround > 2 * this.pipeline.occlusion.range;

    // The effects' clock: real seconds, none while the game is paused.
    const effectDt = this.paused ? 0 : dt;
    this.sunLight.position.set(this.sun.x, this.sun.y, this.sun.z);
    // The shell shows only where the pipeline does not draw the volumetric clouds.
    this.clouds.volumetric =
      this.postEnabled &&
      this.pipeline !== null &&
      this.pipeline.volumetricsEnabled &&
      this.pipeline.volumetrics === this.volumetrics.source;
    this.clouds.update(o.eye);
    moonDirection(this.gameTime, this.planetOrbit, this.calendar, this.moon);
    this.lighting.update(o.eye, this.sun, this.moon);
    // The ground gets wet and dries in game time: under time acceleration a shower's wet
    // ground would otherwise last for hours of game time (3 real minutes at 60×). Never
    // slower than real time, so a view whose game clock stands still settles (previews).
    const wetDt = wetnessStep(effectDt, this.gameTime - this.wetAt);
    this.wetAt = this.gameTime;
    this.weatherState.update(
      this.weatherView,
      o.eye,
      o.eye.length() - this.lighting.radius,
      this.gameTime,
      effectDt,
      wetDt,
    );
    // Which marches run this frame and between which heights, the key light, the fog's drift.
    this.volumetrics.groundScale = this.terrain.exaggerationUniform.value;
    this.volumetrics.update(o.eye, effectDt);
    // Lightning first: its flash lights the particles too. Particles and the bolt have a least
    // width in pixels of the drawing buffer, which the render scale and the display's pixel
    // ratio make finer or coarser than CSS pixels; in CSS pixels a skyfall thinned to dots at
    // a low render scale.
    const fovY = (this.camera.fov * Math.PI) / 180;
    const bufferHeight = Math.max(1, this.renderer.getDrawingBufferSize(this.bufferSize).y);
    this.lightning.update({
      view: this.weatherView,
      eye: o.eye,
      gameTime: this.gameTime,
      dt: effectDt,
      pixelAngle: fovY / bufferHeight,
    });
    this.precipitation?.update({
      eye: o.eye,
      forward: o.forward,
      up: o.up,
      dt: effectDt,
      fovY,
      aspect: this.camera.aspect,
      viewportHeight: bufferHeight,
      aboveGround,
      near: o.near,
    });
    this.lighting.atmosphere.sky.setCelestial(
      this.lighting.sunElevation,
      this.lighting.night,
      moonIlluminatedFraction(this.sun, this.moon),
      celestialRotation(this.gameTime, this.planetOrbit, this.calendar),
      this.weatherState.clock.value,
    );

    // World object placement: float64 subtraction first, then write float32.
    placePlanetCentered(this.globe.group, o.eye);
    this.debugLines.update(o.eye);
    // A figure's owner marks it again in `beforeDraw` while it is drawn.
    this.actorLight.active = false;
    this.beforeDraw?.(o.eye);
    const entityShadows = tiles && this.objectShadows.enabled;
    this.entities.update(
      o.eye,
      { eye: o.eye, forward: o.forward, up: o.up, fovY, aspect: this.camera.aspect },
      entityShadows ? this.sun : null,
    );
    this.passers.update(o.eye, effectDt);
    showPassers(this.passers);
    // After the owners have moved their sources and fired their events this frame. No wind
    // in a tunnel (as of the last frame's place).
    const w = this.weatherState.wind.value;
    const calm = 1 - shelter(this.tunnels.inward);
    this.effects.overlay = this.postEnabled ? this.pipeline : null;
    this.effects.update(this.renderer, {
      eye: o.eye,
      dt: effectDt,
      wind: this.effectsWind.set(w.x * calm, w.y * calm, w.z * calm),
      pixelAngle: fovY / bufferHeight,
      murk: this.weatherState.fog.value + dustExtinction(this.weatherState.dust.value),
    });

    // Micro-facets only while the camera is low enough to see them.
    this.terrain.micro.setCamera(aboveGround);
    this.globe.group.visible = !tiles;
    this.terrain.group.visible = tiles;
    if (!tiles) this.lanternLights.finish(0);
    if (tiles) {
      this.builds.beginFrame();
      this.groundAt = performance.now();
      this.cities.resting = this.groundMissing;
      this.builds.first = this.buildFirst();
      // The interiors first: what they draw plugs the terrain's openings this frame (D-110).
      this.tunnels.update(o.eye, aboveGround);
      this.openings.update(o.eye, aboveGround);
      this.terrain.update({
        eye: o.eye,
        velocity: this.motion.update(o.eye, dt),
        dt,
        forward: o.forward,
        up: o.up,
        fovY: (this.camera.fov * Math.PI) / 180,
        aspect: this.camera.aspect,
        viewportHeight: this.viewportHeight,
        radius: this.orbit.radius,
        maxHeight: this.globe.maxDisplayedHeight,
      });
      // The recesses of entrances whose openings the terrain kept closed.
      this.tunnels.syncRecesses();
      this.openings.syncRecesses();
      // Near a tunnel: rain, snow and fog stay outside its bore, a figure in it takes its light.
      this.tunnels.lightFigure(this.actorLight, o.eye);
      this.entities.eachLight((l) => this.tunnels.lightFigure(l, o.eye));
      const boxes = this.tunnels.boxes(o.eye, this.interiorBoxes);
      // Trees and buildings skip tiles outside the frustum.
      const cull = {
        eye: o.eye,
        forward: o.forward,
        up: o.up,
        fovY: (this.camera.fov * Math.PI) / 180,
        aspect: this.camera.aspect,
      };
      this.forest.step();
      this.forest.update(o.eye, aboveGround, cull);
      this.groundCover.update(
        o.eye,
        aboveGround,
        cull,
        { view: this.weatherView, gameTime: this.gameTime, dt: effectDt },
        this.renderer,
      );
      this.forestFloor.update(
        o.eye,
        aboveGround,
        cull,
        { view: this.weatherView, gameTime: this.gameTime, dt: effectDt },
        this.renderer,
      );
      this.grass.update(
        o.eye,
        aboveGround,
        { view: this.weatherView, gameTime: this.gameTime, dt: effectDt },
        this.renderer,
        cull,
      );
      // Settlements from their plans replace the town scatter where they draw.
      this.cities.enabled = this.structures.enabled && this.citiesOn && this.cities.hasWorld;
      this.structures.towns = !this.cities.enabled;
      this.structures.update(o.eye, aboveGround, cull);
      this.grown.tide = this.drawnTide;
      this.grown.update(o.eye, aboveGround, cull);
      // The same in a settlement's rooms.
      this.grown.lightFigure(this.actorLight, o.eye);
      this.entities.eachLight((l) => this.grown.lightFigure(l, o.eye));
      const sheltered = this.grown.shelters(o.eye, this.interiorBoxes, boxes);
      this.pipeline?.interiors.set(this.interiorBoxes, sheltered);
      // Snow and water in the sun would burn out a dark room's windows.
      if (this.pipeline)
        this.pipeline.bloomThresholdScale = this.grown.indoors ? ROOM_LOOK.glare : 1;
      this.cities.update(o.eye, aboveGround, cull);
      this.bridges.update(o.eye, aboveGround);
      this.sites.update(o.eye, aboveGround);
      this.obstacleHost.update();
      this.fieldBoundaries.update(o.eye, aboveGround);
      // Last: the cells and portals hide what the camera cannot see from inside a bore.
      this.cellView = this.portalCulling
        ? this.tunnels.cells({
            eye: o.eye,
            forward: o.forward,
            up: o.up,
            fovY,
            aspect: this.camera.aspect,
            width: this.bufferSize.x,
            height: bufferHeight,
          })
        : null;
    } else {
      this.cellView = null;
      this.pipeline?.interiors.set([], 0);
      this.actorLight.clear();
      this.entities.eachLight((l) => l.clear());
      this.tunnels.enclosure = this.tunnels.inward = 0;
      this.bridges.group.visible = false;
      this.sites.group.visible = false;
      this.fieldBoundaries.group.visible = false;
      this.tunnels.group.visible = false;
      this.openings.group.visible = false;
      this.forest.group.visible = false;
      this.groundCover.group.visible = false;
      this.forestFloor.group.visible = false;
      this.grass.group.visible = false;
      this.structures.group.visible = false;
      this.cities.group.visible = false;
    }

    // Cloud coverage for shadows, re-baked when the clouds have moved.
    this.clouds.bake(this.renderer, performance.now());
    // The sky-view LUT, re-baked when the camera's height or the lights have changed.
    this.lighting.atmosphere.bakeSky(this.renderer);
    // Mountain shadows, a compute pass or so per frame while the sun is low.
    this.shadows.exaggeration = this.terrain.exaggerationUniform.value;
    if (tiles) this.shadows.update(this.renderer, o.eye, this.sun, dt);
    else this.shadows.strength.value = 0;
    // Rain darkens the ground.
    this.terrain.land.wetness.value = this.weatherState.wetness.value;
    // The sea follows the wind: the gusts' streaks run along it, and storms raise
    // whitecaps. Only the direction is taken: the wind is read at the camera's height.
    const wind = this.weatherState.wind.value;
    const windSpeed = wind.length();
    if (windSpeed > 0.5) this.terrain.water.windDirection.value.copy(wind).divideScalar(windSpeed);
    else this.terrain.water.windDirection.value.set(0, 0, 0);
    this.terrain.water.seaState.value = 1 + 0.9 * this.weatherState.storm.value;
    DrawingPipelines.of(this.renderer)?.begin();
    // The objects' shadow map, once the casters are placed for the frame (WP-2.78).
    this.objectShadows.update(
      this.renderer,
      this.scene,
      tiles
        ? [
            this.forest.group,
            this.groundCover.group,
            this.forestFloor.group,
            this.structures.group,
            this.cities.group,
            this.fieldBoundaries.group,
            this.bridges.group,
            this.sites.group,
            this.actors,
            this.entities.group,
          ]
        : [],
      {
        eye: o.eye,
        sun: this.sun,
        forward: o.forward,
        groundAt: (d) => (tiles ? this.terrain.displayHeightAt(d) : null),
        radius: this.lighting.radius,
      },
    );
    // Within the map's reach the crowns' own shadows shade the forest floor, not its paint
    // (D-363): the painted shade eases off where the map's shadows fade in.
    const os = this.objectShadows;
    const land = this.terrain.land;
    land.objectFloor.value = os.on.value > 0 && os.casters.trees ? 1 : 0;
    land.objectFloorRange.value.set(os.reach * os.fadeStart.value, os.reach * os.fadeEnd.value);
    this.adapt(dt);
    const opened = 2 ** this.adaptation;
    this.carriedLight.update(o.eye, opened);
    this.carriedGlow.update(o.eye, opened);
    this.draw(o.eye);
  }

  /** Eases the exposure's adaptation toward the camera's enclosure (`adaptation`). */
  private adapt(dt: number): void {
    const target = INDOOR.stops * this.tunnels.enclosure;
    // On a cut, or a frame with no time to ease over (previews draw with none), it is there.
    if (this.adaptSnap || !(dt > 0)) {
      this.adaptation = target;
      this.adaptSnap = false;
      return;
    }
    const tau = target > this.adaptation ? INDOOR.adaptIn : INDOOR.adaptOut;
    this.adaptation += (target - this.adaptation) * (1 - Math.exp(-dt / tau));
    if (Math.abs(target - this.adaptation) < 1e-4) this.adaptation = target;
  }

  /** Draws the frame at the exposure the camera's enclosure has adapted to. */
  private draw(eye: Readonly<Vec3d>): void {
    // Inside a tunnel the exposure opens up (`adaptation`); in the open it is the renderer's.
    const exposure = this.renderer.toneMappingExposure;
    const restore = this.cull(this.cellView);
    if (this.adaptation === 0 && !restore) {
      this.drawFrame(eye);
      return;
    }
    this.renderer.toneMappingExposure = exposure * 2 ** this.adaptation;
    try {
      this.drawFrame(eye);
    } finally {
      this.renderer.toneMappingExposure = exposure;
      restore?.();
    }
  }

  /**
   * Applies the cells and portals for the frame (`portalCulling`): the clear, and while no mouth
   * shows, the outdoors' layers hidden and the volumetrics and the overlay left out. Returns
   * what puts them back after the frame, or null in the open.
   */
  private cull(view: MouthView | null): (() => void) | null {
    if (!view) {
      this.interiorClear.open();
      return null;
    }
    this.interiorClear.inside(view.mouths);
    if (view.mouths[0] || view.mouths[1]) return () => {};
    // No mouth shows: nothing of the outdoors cell can reach the frame.
    const hidden = [
      this.terrain.group,
      this.forest.group,
      this.groundCover.group,
      this.forestFloor.group,
      this.grass.group,
      this.structures.group,
      this.cities.group,
      this.fieldBoundaries.group,
      this.bridges.group,
      this.sites.group,
      this.openings.group,
      this.clouds.group,
      this.precipitation?.group,
      this.lightning.group,
    ].filter((g): g is Group => g !== undefined && g.visible);
    for (const g of hidden) g.visible = false;
    const pipeline = this.pipeline;
    const volumetrics = pipeline?.volumetricsEnabled ?? false;
    if (pipeline) pipeline.volumetricsEnabled = false;
    return () => {
      for (const g of hidden) g.visible = true;
      if (pipeline) pipeline.volumetricsEnabled = volumetrics;
    };
  }

  /** Draws the frame through the pipeline, or directly without one. */
  private drawFrame(eye: Readonly<Vec3d>): void {
    const pipeline = this.postEnabled ? this.pipeline : null;
    if (pipeline) {
      // The time-of-day grade follows the sun's elevation at the camera; the sun rises in the east.
      const up = this.scratch.copy(eye).normalize();
      pipeline.sunElevation.value = Math.asin(Math.min(1, Math.max(-1, up.dot(this.sun))));
      const eastward = this.sun.x * up.z - this.sun.z * up.x;
      pipeline.morning.value = Math.min(1, Math.max(-1, eastward / 0.2));
      try {
        pipeline.render(this.scene, this.camera);
        return;
      } catch (error) {
        console.warn('Post-processing failed; the world view draws directly.', error);
        pipeline.dispose();
        this.pipeline = null;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * After a camera cut or a jump of the game clock (a new flight, another station, a seek):
   * the effects that remember the last frame start over. The ground takes its wetness from
   * the weather at the new place, fog banks and particles forget the old camera, no thunder
   * plays for the time skipped, and the mountain shadows fade in again.
   */
  resetAtmosphere(): void {
    this.adaptSnap = true;
    this.weatherState.reset();
    this.volumetrics.reset();
    this.precipitation?.reset();
    this.lightning.reset();
    this.effects.clear();
    this.shadows.reset();
    this.onCut?.();
  }

  dispose(): void {
    this.inputEnabled = false;
    this.globe.dispose();
    this.terrain.dispose();
    this.forest.dispose();
    this.groundCover.dispose();
    this.forestFloor.dispose();
    this.grass.dispose();
    this.structures.dispose();
    this.cities.dispose();
    this.grown.dispose();
    this.bridges.dispose();
    this.sites.dispose();
    this.fieldBoundaries.dispose();
    this.tunnels.dispose();
    this.openings.dispose();
    this.clouds.dispose();
    this.weather.dispose();
    this.shadows.dispose();
    this.objectShadows.dispose();
    this.lighting.atmosphere.dispose();
    this.precipitation?.dispose();
    this.effects.dispose();
    this.carriedGlow.dispose();
    this.entities.dispose();
    this.lightning.dispose();
    this.pipeline?.dispose();
  }
}
