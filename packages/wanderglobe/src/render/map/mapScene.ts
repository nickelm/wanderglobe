/**
 * The world map's scene (visual-style, The World Map): an illustrated globe from about
 * 3,000 km down to a zoom floor of about 100 km. It has its own Three.js scene and
 * camera and stays resident beside the world view's scene; the app renders whichever
 * view is active.
 *
 * The base map is the relief mesh (mapRelief.ts) once the world's global pass exists;
 * before that, the cell-grid globe (common/globeMesh.ts) at the same 4× relief stands
 * in. The relief has the cartographic hillshade; the fallback globe has a scene light
 * fixed at the screen's upper left. There is no physical sky, aerial perspective or
 * atmosphere here, only a flat background. Everything is placed camera-relative
 * (common/cameraRelative.ts).
 */
import { SectionTimer } from '../common/sectionTimer';
import type { ZoneRecord } from '../../world/zones';
import {
  AmbientLight,
  DirectionalLight,
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { CubeGrid } from '../../core/cubeGrid';
import type { WorldSeed } from '../../core/rng';
import { KM } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import type { MemoryBudget } from '../../profiles/profile';
import type { World } from '../../world/pipeline';
import type { Point, WorldGraph } from '../../world/graph/graph';
import { placePlanetCentered } from '../common/cameraRelative';
import { DrawingPipelines } from '../common/drawingPipelines';
import { GlobeMesh } from '../common/globeMesh';
import type { ViewMode } from '../common/globeMesh';
import { attachOrbitInput } from '../common/orbitCamera';
import { MapCamera } from './mapCamera';
import { MAP_EXAGGERATION, MapRelief, WASH_DAY } from './mapRelief';
import type { MapReliefWorld } from './mapRelief';
import { mapLightList, MapLights } from './mapLights';
import { backgroundNode } from './mapFinish';
import { graticuleStep, pickSphere, ringStep } from './graticule';
import type { WeatherField } from '../common/weatherField';
import { ZOOM_BANDS, ZoomBands } from './zoomBands';
import { GlyphLayer } from './glyphLayer';
import { drawOverlay, LabelLayer, SETTLE_TIME } from './labels/labelLayer';
import { buildLabels, resizePlaces, samePlaces, withPlaces } from './labels/labelModel';
import type { MapLabel } from './labels/labelModel';
import { perspectiveView } from './labels/labelPlacement';
import type { LabelView } from './labels/labelPlacement';
import type { FontAtlas } from './labels/fontAtlas';
import { layoutGlyphs } from './glyphLayout';
import { CubeGrid as FeatureGrid } from '../../core/cubeGrid';
import { MapOverlayLayer } from './overlays/mapOverlayLayer';
import { hereMark } from './overlays/mapOverlayModel';
import { Biome } from '../../world/biomes';
import { buildInfraOverlays, INFRA_LAYERS } from './infra/infraModel';
import type { InfraLayer } from './infra/infraModel';
import { buildDashOverlays, buildPathOverlays, buildTrailOverlays } from './infra/pathModel';
import type { PathLayer, TrailLine } from './infra/pathModel';
import { layoutCityGlyphs } from './infra/cityGlyphs';
import type { Alignments } from '../../world/networks/alignments';
import { NETWORK } from '../../world/networks/link';
import type { LinkTask } from '../../world/networks/link';
import { SETTLEMENT_GLYPHS } from './glyphLayout';
import type { MapWash } from './mapWash';
import { buildGameLines } from './overlays/gameLines';
import type { GameLine } from './overlays/gameLines';
import { buildNearMarks, buildPlaceMarks } from './overlays/placeMarks';
import type { GamePlace, PlaceLayer } from './overlays/placeMarks';

export interface WorldMapSceneOptions {
  radius: number;
  grid: CubeGrid;
  /** Attach mouse and keyboard input to the canvas (default true; off for headless renders). */
  input?: boolean;
  /** The caches' and the town texture's sizes (the ground profile's by default, WP-2.153). */
  memory?: MemoryBudget;
  /** The live cloud field for the map's weather; none when absent. */
  weather?: WeatherField;
}

/**
 * The hamlets' dots on the small map: drawn from less high than this, gathered so far round its middle,
 * and anew once it has gone so far (m).
 */
const NEAR_DOTS = { below: 120 * KM, reach: 115 * KM, step: 40 * KM };

export class WorldMapScene {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  /** The view's camera: focus, altitude, heading; tilt follows the altitude. */
  orbit: MapCamera;
  /** Tiled relief mesh at 4×; drawn once a terrain world is set. */
  readonly relief: MapRelief;
  private readonly weather: WeatherField | null;
  /** Fallback base map before the global pass: the cell-grid globe. */
  readonly globe: GlobeMesh;
  /** Draw the relief tiles when a terrain world exists (otherwise the cell-grid globe). */
  useTiles = true;
  /**
   * Roads (under the glyphs) and site symbols (over them): the map's
   * infrastructure, drawn by the overlay layer.
   */
  readonly infraLines: MapOverlayLayer<InfraLayer>;
  readonly infraSites: MapOverlayLayer<InfraLayer>;
  /** The paths (WP-2.6 part E): under the roads and the tracks, Region band alone. */
  readonly paths: MapOverlayLayer<PathLayer>;
  /** The trails up the peaks, as they are laid (WP-2.124a), beside the paths. */
  readonly trails: MapOverlayLayer<PathLayer>;
  /** The paths not laid yet (WP-2.174b). */
  readonly dashes: MapOverlayLayer<PathLayer>;
  /** Lines a game lays over the map (P-089), over the roads and under the marks. */
  readonly gameLines: MapOverlayLayer<'game'>;
  /** A dot at each city, town and village, and the shields of a game's places. */
  readonly places: MapOverlayLayer<PlaceLayer>;
  /** The view's mark (WP-2.88): where the free camera, the walker or the chase camera is. */
  readonly here: MapOverlayLayer<'here'>;
  /** The view's place and heading as last set (`setHere`), for redrawing on a new world. */
  private herePlace: { dir: Vec3d; heading: number } | null = null;
  private hereDirty = false;
  /** CPU time per section of `render`: `?dev&cputime=1` in the app, `PERF` in the preview. */
  readonly cpu = new SectionTimer();
  /** Urban fills and settlement glyphs (GUI toggle). */
  showTowns = true;
  /** Whether a game's wash and its lines are drawn (`setWash`, `setGameLines`); the inset leaves the wash out. */
  showGame = true;
  /** Settlement lights on the night side. */
  readonly lights: MapLights;
  /** Mountains, hills, forest tokens and dunes. */
  readonly glyphs: GlyphLayer;
  /** GUI toggle for the glyphs; off by default since D-610's sign-off (2026-12-15). */
  showGlyphs = false;
  /** Names on the map; drawn once fonts are set. */
  readonly labels = new LabelLayer();
  /** GUI toggle for the labels. */
  showLabels = true;
  /** Drawn after the map without a tone curve, so labels keep their colors. */
  private readonly overlayScene = new Scene();
  private viewportWidth = 1;
  private readonly lastEye = new Vec3d();
  private readonly lastForward = new Vec3d();
  /** Real time the camera has been still (s). */
  private stillTime = 0;
  /** Zoom band from the camera altitude, with fades and a change event. */
  readonly bands: ZoomBands;
  /**
   * Each band's eased fade factor (0..1) for shaders: band content multiplies its
   * opacity by its band's factor, so it fades in and out with the band.
   */
  readonly bandFade = { globe: uniform(1), continent: uniform(0), region: uniform(0) };
  /** Unit vector toward the sun, world frame; set by the app from the ephemeris. */
  readonly sun = new Vec3d(1, 0.6, 0.8).normalize();
  private detachInput: (() => void) | null = null;
  private viewportHeight = 1;
  private readonly reliefLight = new DirectionalLight(0xffffff, 2.2);
  private readonly lightDir = new Vec3d();
  private readonly lightRight = new Vec3d();
  /** World and grid waiting to be built; applied on the next render, so a hidden view costs nothing. */
  private pendingGrid: CubeGrid | null = null;
  private pendingWorld: { world: World | null } | null = null;
  /** Valley floor for the climate texture, applied after any pending world. */
  private pendingFloor: { floor: Float32Array | null } | null = null;
  /** The world and grid on display, and whether the lights need rebuilding. */
  private world: World | null = null;
  private grid: CubeGrid;
  private graphData: { graph: WorldGraph } | null = null;
  private lightsDirty = false;
  /** Called with the ground point (unit direction) a click selected, e.g. to pick a place to walk. */
  onGroundPick: ((dir: Readonly<Vec3d>) => void) | null = null;
  /** Called on every frame of the map itself, not of its inset. */
  onFrame: (() => void) | null = null;
  /** Background rim uniforms: planet center relative to the camera, radians per pixel. */
  private readonly planetCenter = uniform(new Vector3());
  private readonly pixelAngle = uniform(0.001);
  /** Graticule and distance rings (GUI toggles), and the selected point for the rings. */
  showGraticule = false;
  showRings = true;
  selection: Vec3d | null = null;

  constructor(
    private readonly renderer: WebGPURenderer,
    options: WorldMapSceneOptions,
  ) {
    this.camera = new PerspectiveCamera(45, 1, 1, 2);
    this.weather = options.weather ?? null;
    this.relief = new MapRelief(this.weather);
    if (options.memory) {
      this.relief.setBudgets(options.memory.mapMeshMiB, options.memory.mapDataMiB);
      this.relief.urban.size = options.memory.mapTownTexels;
    }
    this.orbit = new MapCamera(options.radius);
    this.bands = new ZoomBands(this.orbit.altitude);
    for (const b of ZOOM_BANDS) this.bandFade[b].value = this.bands.fade(b);
    this.globe = new GlobeMesh(options.grid, options.radius);
    this.globe.setExaggeration(MAP_EXAGGERATION);
    const infraUniforms = {
      exaggeration: this.relief.exaggeration,
      daylight: {
        sunDirection: this.relief.sunDirection,
        nightStrength: this.relief.night,
        twilightStrength: this.relief.twilightStrength,
      },
    };
    // Roads draw before the glyphs and night lights; symbols after them. Both are
    // ground truth: they test the globe's depth, so the relief hides them (D-612).
    // The paths draw under the roads: the smallest routes lie under every other,
    // and the relief hides them as it hides the roads.
    this.infraLines = new MapOverlayLayer<InfraLayer>(options.radius, infraUniforms, {
      layers: INFRA_LAYERS.filter((l) => l !== 'sites'),
      renderOrder: -10,
      occluded: true,
    });
    this.paths = new MapOverlayLayer<PathLayer>(options.radius, infraUniforms, {
      layers: ['paths'],
      renderOrder: -12,
      occluded: true,
    });
    this.trails = new MapOverlayLayer<PathLayer>(options.radius, infraUniforms, {
      layers: ['paths'],
      renderOrder: -12,
      occluded: true,
    });
    this.dashes = new MapOverlayLayer<PathLayer>(options.radius, infraUniforms, {
      layers: ['paths'],
      renderOrder: -12,
      occluded: true,
    });
    this.infraSites = new MapOverlayLayer<InfraLayer>(options.radius, infraUniforms, {
      layers: ['sites'],
      renderOrder: 12,
      occluded: true,
    });
    this.gameLines = new MapOverlayLayer<'game'>(options.radius, infraUniforms, {
      layers: ['game'],
      renderOrder: 14,
      occluded: true,
    });
    // Over everything the map draws but its names, and as bright by night as they are.
    const { exaggeration } = infraUniforms;
    this.places = new MapOverlayLayer<PlaceLayer>(
      options.radius,
      { exaggeration },
      {
        layers: ['near', 'towns', 'places'],
        renderOrder: 24,
      },
    );
    this.here = new MapOverlayLayer<'here'>(options.radius, infraUniforms, {
      layers: ['here'],
      renderOrder: 40,
    });
    this.lights = new MapLights(options.radius, this.relief.exaggeration);
    this.glyphs = new GlyphLayer(options.radius, {
      exaggeration: this.relief.exaggeration,
      sunDirection: this.relief.sunDirection,
      nightStrength: this.relief.night,
      twilightStrength: this.relief.twilightStrength,
      finish: this.relief.finish,
      bandFade: { continent: this.bandFade.continent, region: this.bandFade.region },
    });
    this.grid = options.grid;
    // Flat background with a thin pale rim around the globe, finished like the map; the
    // map has no physical sky.
    this.scene.backgroundNode = backgroundNode({
      center: this.planetCenter,
      radius: options.radius,
      pixelAngle: this.pixelAngle,
      strength: this.relief.finish,
    });
    this.scene.add(
      this.globe.group,
      this.relief.group,
      this.glyphs.group,
      this.lights.group,
      this.paths.group,
      this.trails.group,
      this.dashes.group,
      this.infraLines.group,
      this.infraSites.group,
      this.gameLines.group,
      this.places.group,
      this.here.group,
    );
    this.overlayScene.add(this.labels.group);
    this.scene.add(this.reliefLight, new AmbientLight(0xffffff, 0.55));
    this.inputEnabled = options.input !== false;
  }

  /** Whether mouse, touch and keyboard drive this scene's camera (only the active view listens). */
  get inputEnabled(): boolean {
    return this.detachInput !== null;
  }

  set inputEnabled(on: boolean) {
    if (on === this.inputEnabled) return;
    if (on) {
      const detachOrbit = attachOrbitInput(
        this.renderer.domElement,
        this.orbit,
        () => (this.camera.fov * Math.PI) / 180 / this.viewportHeight,
      );
      const detachSelect = this.attachSelection(this.renderer.domElement);
      this.detachInput = () => {
        detachOrbit();
        detachSelect();
      };
    } else {
      this.detachInput!();
      this.detachInput = null;
    }
  }

  /**
   * Selection: a click (press and release within 5 px and 400 ms, so drags still pan)
   * selects the ground point for the distance rings and `onGroundPick`; Escape clears it.
   */
  private attachSelection(el: HTMLElement): () => void {
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      if (performance.now() - d.t > 400) return;
      const rect = el.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = 1 - ((e.clientY - rect.top) / rect.height) * 2;
      this.selectAt(x, y);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') this.selection = null;
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }

  /** Selects the ground point at normalized device coordinates (x, y in −1..1), or clears it. */
  selectAt(x: number, y: number): void {
    const o = this.orbit;
    const t = Math.tan((this.camera.fov * Math.PI) / 360);
    const right = o.forward.clone().cross(o.up);
    const dir = o.forward
      .clone()
      .addScaled(right, x * t * this.camera.aspect)
      .addScaled(o.up, y * t)
      .normalize();
    this.selection = pickSphere(o.eye, dir, o.radius);
    if (this.selection) this.onGroundPick?.(this.selection);
  }

  setGrid(grid: CubeGrid): void {
    this.pendingGrid = grid;
  }

  /** The world to draw; built lazily on the next render. */
  setWorld(world: World | null): void {
    this.pendingWorld = { world };
  }

  setFaceSeed(seed: WorldSeed): void {
    this.globe.setFaceSeed(seed);
  }

  setViewMode(mode: ViewMode): void {
    this.globe.setViewMode(mode);
  }

  /** Valley floor per tectonic cell (physical m) for the snow line. */
  setValleyFloor(floor: Float32Array | null): void {
    this.pendingFloor = { floor };
  }

  /** The world's tiles for the relief mesh (null until the global pass, or for none). */
  setTerrainWorld(world: MapReliefWorld | null): void {
    this.relief.setWorld(world);
  }

  /** Zones from the eroded world, for their labels; null to drop them. */
  setZones(zones: readonly ZoneRecord[] | null): void {
    this.zones = zones;
    this.lightsDirty = true;
  }

  private zones: readonly ZoneRecord[] | null = null;

  /**
   * Colors a game lays over the land (P-089), null for none. Let the colors of the land run a cell or two
   * out to sea, for the map blends from cell to cell.
   */
  setWash(wash: MapWash | null): void {
    this.relief.wash.set(wash);
    this.washed = wash !== null;
  }

  private washed = false;

  /** Lines a game lays over the map, in every band, in place of those before. */
  setGameLines(lines: readonly GameLine[]): void {
    this.pendingLines = lines;
    this.linesDirty = true;
  }

  private pendingLines: readonly GameLine[] = [];
  private linesDirty = false;

  /**
   * Places a game marks, in place of those before: each has a shield and its name in every band, and
   * stands in for its settlement's own dot and name. The same places with other shields keep their
   * names where they stand, so a game may set them again as the pointer moves.
   */
  setGamePlaces(places: readonly GamePlace[]): void {
    this.gamePlaces = places;
    this.placesDirty = true;
  }

  private gamePlaces: readonly GamePlace[] = [];
  private placesDirty = false;
  /** The world's own labels; the game's places come to them (`withPlaces`). */
  private worldLabels: MapLabel[] | null = null;
  private shownLabels: {
    of: MapLabel[];
    places: readonly GamePlace[];
    all: MapLabel[];
  } | null = null;

  private drawPlaces(): void {
    const { world, graphData } = this;
    const labels = this.worldLabels;
    if (!world || !graphData || !labels) return this.places.setOverlays(null, () => 0);
    const places = this.gamePlaces;
    const ground = this.dryGround(world);
    this.places.updateOverlays(buildPlaceMarks(graphData.graph.settlements, places), ground, [
      'towns',
      'places',
    ]);
    this.nearAt = null;
    if (this.shownLabels?.of === labels && samePlaces(this.shownLabels.places, places)) {
      resizePlaces(this.shownLabels.all, places);
      this.labels.invalidate();
    } else {
      const all = withPlaces(labels, places, ground);
      this.labels.setLabels(all);
      this.shownLabels = { of: labels, places, all };
    }
  }

  /** Where the small map's own dots were gathered round, null before (`buildNearMarks`). */
  private nearAt: Vec3d | null = null;
  private nearReach = 0;

  /** Gathers the dots that only the small map has, anew once its middle has gone a way. */
  private drawNear(): void {
    const { world, graphData, orbit } = this;
    if (!world || !graphData || world.info.resolution !== this.grid.n) return;
    const { eye, radius } = orbit;
    const at = new Vec3d(eye.x, eye.y, eye.z).normalize();
    const reach = orbit.altitude < NEAR_DOTS.below ? NEAR_DOTS.reach / radius : 0;
    if (this.nearAt && reach === this.nearReach)
      if (reach === 0 || this.nearAt.distanceTo(at) * radius < NEAR_DOTS.step) return;
    this.nearAt = at;
    this.nearReach = reach;
    this.places.updateOverlays(
      buildNearMarks(graphData.graph.settlements, this.gamePlaces, [at.x, at.y, at.z], reach),
      this.dryGround(world),
      ['near'],
    );
  }

  /** The world graph: habitability for the farmland, urban extents, lights, glyphs and labels. */
  setGraph(graph: WorldGraph | null): void {
    // Farmland lies on settled land.
    this.relief.habitability.set(graph?.habitability ?? null, graph?.resolution ?? 1);
    // Urban extents for the urban fill.
    this.relief.urban.set(graph?.urban ?? null);
    this.graphData = graph ? { graph } : null;
    this.unlaidDirty = true;
    this.lightsDirty = true;
  }

  /**
   * The laid roads, which the Region band draws as they wind (WP-2.295), and
   * the paths' aligned lines (WP-2.6 part E), from the eager record (D-582):
   * drawn under the roads and the tracks once the world they drape on is in,
   * in the Region band alone. Null drops them.
   */
  setAlignments(al: Alignments | null): void {
    this.pendingPaths = al;
    this.pathsDirty = this.infraDirty = true;
    this.laidSince = [];
    this.unlaid = null;
    this.unlaidDirty = true;
  }

  /**
   * Paths laid since (WP-2.174b): their lines come to those drawn. A line costs some 0.03 ms of the
   * main thread at the next frame, so the caller gathers them (`TrailFollower`).
   */
  addPaths(al: Alignments): void {
    this.laidSince.push(al);
    this.laidDrawn = false;
  }

  /**
   * The paths and tracks not laid yet, each a straight dash (D-1120), in place of those before. Where
   * nobody says, the graph's tracks are dashes unless the record has them.
   */
  setUnlaid(tasks: readonly Pick<LinkTask, 'anchors' | 'cls'>[]): void {
    this.unlaid = tasks;
    this.unlaidDirty = true;
  }

  private dashesNow(): readonly Pick<LinkTask, 'anchors' | 'cls'>[] {
    if (this.unlaid) return this.unlaid;
    const tracks = this.graphData?.graph.tracks;
    if (!tracks || this.pendingPaths?.network.includes(NETWORK.Track)) return [];
    return Array.from({ length: tracks.count }, (_, k) => ({
      anchors: tracks.points.slice(3 * tracks.offsets[k]!, 3 * tracks.offsets[k + 1]!),
      cls: 'track' as const,
    }));
  }

  /** What `addPaths` brought since `setAlignments`: a new world drapes it all again. */
  private laidSince: Alignments[] = [];
  private laidDrawn = true;
  private drawnParts = 0;
  private unlaid: readonly Pick<LinkTask, 'anchors' | 'cls'>[] | null = null;
  private unlaidDirty = false;

  private pendingPaths: Alignments | null = null;
  private pathsDirty = false;
  private infraDirty = false;

  /** The trails up the peaks laid so far (WP-2.124a), in place of those before. */
  setTrails(trails: readonly TrailLine[]): void {
    this.pendingTrails = trails;
    this.trailsDirty = true;
  }

  private pendingTrails: readonly TrailLine[] = [];
  private trailsDirty = false;

  /**
   * The view's place on the map (WP-2.88): a pointer at unit direction `dir`, turned to
   * `heading` (rad clockwise from north), redrawn when it moves; null removes it. The app
   * passes the free camera's, the walker's or the chase camera's ground position each frame.
   */
  setHere(dir: Readonly<Vec3d> | null, heading = 0): void {
    const was = this.herePlace;
    if (!dir) {
      if (was) {
        this.herePlace = null;
        this.hereDirty = true;
      }
      return;
    }
    if (was && was.dir.distanceTo(dir) < 1e-9 && Math.abs(was.heading - heading) < 1e-4) return;
    this.herePlace = { dir: dir.clone().normalize(), heading };
    this.hereDirty = true;
  }

  /** The view's place as last set, or null. */
  get herePoint(): Readonly<Vec3d> | null {
    return this.herePlace?.dir ?? null;
  }

  private drawHere(): void {
    if (!this.hereDirty) return;
    this.hereDirty = false;
    const h = this.herePlace;
    const w = this.world;
    const grid = this.grid;
    const dir = new Vec3d();
    // Raw height under the mark, as the overlays drape on it; the sea level offshore.
    const heightAt = (p: Readonly<Point>) =>
      w && w.info.resolution === grid.n
        ? Math.max(0, w.maps.height[grid.cellOfDirection(dir.set(p[0], p[1], p[2]))]!)
        : 0;
    this.here.updateOverlays(
      {
        lines: [],
        marks: h ? [hereMark('here', [h.dir.x, h.dir.y, h.dir.z], h.heading)] : [],
      },
      heightAt,
    );
  }

  /** Shows or hides roads, paths or site symbols; route names go with roads. */
  setInfraVisible(layer: InfraLayer | PathLayer, on: boolean): void {
    if (layer === 'paths')
      for (const l of [this.paths, this.trails, this.dashes]) l.visible.paths = on;
    else {
      this.infraLines.visible[layer] = on;
      this.infraSites.visible[layer] = on;
    }
    this.updateHiddenLabels();
  }

  private updateHiddenLabels(): void {
    this.labels.setHidden([
      ...(this.infraLines.visible.roads ? [] : ['roads']),
      ...(this.infraSites.visible.sites ? [] : ['sites']),
    ]);
  }

  /** The label fonts' atlas (fontAtlas.ts); labels draw once it is set. */
  setLabelFonts(atlas: FontAtlas): void {
    this.labels.setFonts(atlas);
  }

  resize(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.labels.invalidate();
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** The world's heights (m), the sea's 0, for the lines that drape on them. */
  private dryGround(w: World): (p: Readonly<[number, number, number]>) => number {
    const grid = this.grid;
    const dir = new Vec3d();
    return (p) => Math.max(0, w.maps.height[grid.cellOfDirection(dir.set(p[0], p[1], p[2]))]!);
  }

  /**
   * Advances camera easing and renders one frame. `dt` is real seconds since the last
   * frame. `inset` renders as the HUD's moving map (WP-2.100): the label pass and its
   * overlay are skipped (illegible at that size) and the caller owns the viewport.
   */
  render(dt: number, inset = false): void {
    if (!inset) {
      DrawingPipelines.of(this.renderer)?.begin();
      this.onFrame?.();
    }
    const cpu = this.cpu;
    cpu.begin();
    if (this.pendingGrid) {
      if (this.pendingGrid.n !== this.globe.resolution) this.globe.setGrid(this.pendingGrid);
      this.grid = this.pendingGrid;
      this.pendingGrid = null;
    }
    if (this.pendingWorld) {
      this.globe.setWorld(this.pendingWorld.world);
      // Climate for the seasonal snow line, sea ice and lake ice.
      if (this.pendingWorld.world) this.relief.climate.setWorld(this.pendingWorld.world);
      this.world = this.pendingWorld.world;
      this.pendingWorld = null;
      this.hereDirty = true;
      // The paths drape on the world's heights; a new world re-drapes them.
      this.pathsDirty = this.trailsDirty = this.unlaidDirty = this.linesDirty = true;
    }
    if (this.pendingFloor) {
      this.relief.climate.setValleyFloor(this.pendingFloor.floor);
      this.pendingFloor = null;
      this.lightsDirty = true;
    }
    if (this.lightsDirty) {
      // Lights sit on the world's terrain: build them once the graph and world agree.
      this.lightsDirty = false;
      const d = this.graphData;
      const w = this.world;
      if (d && w && w.info.resolution === this.grid.n) {
        const grid = this.grid;
        const dir = new Vec3d();
        this.lights.setLights(
          mapLightList(
            d.graph,
            (x, y, z) => w.maps.height[grid.cellOfDirection(dir.set(x, y, z))]!,
          ),
        );
        const heightAt = (p: Readonly<[number, number, number]>) =>
          w.maps.height[grid.cellOfDirection(dir.set(p[0], p[1], p[2]))]!;
        this.glyphs.setGlyphs([
          ...glyphSets(d.graph, w, grid),
          ...layoutCityGlyphs(d.graph.settlements, (x, y, z) => heightAt([x, y, z])),
        ]);
        this.worldLabels = buildLabels(d.graph, heightAt, this.zones);
      } else {
        this.lights.setLights(null);
        this.glyphs.setGlyphs(null);
        this.worldLabels = this.shownLabels = null;
        this.labels.setLabels(null);
      }
      this.placesDirty = this.infraDirty = true;
    }
    if (this.infraDirty) {
      this.infraDirty = false;
      const { world: w, graphData: d } = this;
      const infra =
        d && w && w.info.resolution === this.grid.n
          ? buildInfraOverlays(d.graph, this.pendingPaths)
          : null;
      const dry = infra ? this.dryGround(w!) : () => 0;
      this.infraLines.setOverlays(infra, dry);
      this.infraSites.setOverlays(infra, dry);
    }
    if (this.placesDirty) {
      this.placesDirty = false;
      this.drawPlaces();
    }
    if (this.pathsDirty) {
      // The paths drape on the world's heights, so they wait for the world; the
      // record itself arrives when the alignment stage ends.
      const w = this.world;
      const al = this.pendingPaths;
      if (al && w && w.info.resolution === this.grid.n) {
        this.pathsDirty = false;
        this.paths.setOverlays(buildPathOverlays(al), this.dryGround(w));
        this.drawnParts = 0;
        this.laidDrawn = this.laidSince.length === 0;
      } else if (!al) {
        this.pathsDirty = false;
        this.paths.setOverlays(null, () => 0);
      }
    }
    const world = this.world;
    const draped = world !== null && world.info.resolution === this.grid.n;
    if (draped && !this.laidDrawn && !this.pathsDirty) {
      this.laidDrawn = true;
      const ground = this.dryGround(world);
      for (; this.drawnParts < this.laidSince.length; this.drawnParts++)
        this.paths.addLines(buildPathOverlays(this.laidSince[this.drawnParts]!), ground);
    }
    if (draped && this.unlaidDirty) {
      this.unlaidDirty = false;
      const dashes = this.dashesNow();
      this.dashes.setOverlays(
        dashes.length > 0 ? buildDashOverlays(dashes) : null,
        this.dryGround(world),
      );
    }
    if (this.trailsDirty && world && world.info.resolution === this.grid.n) {
      this.trailsDirty = false;
      this.trails.setOverlays(
        buildTrailOverlays(this.pendingTrails, this.orbit.radius),
        this.dryGround(world),
      );
    }
    if (this.linesDirty && draped) {
      this.linesDirty = false;
      this.gameLines.setOverlays(
        this.pendingLines.length > 0 ? buildGameLines(this.pendingLines) : null,
        this.dryGround(world),
      );
    }
    cpu.lap('world');

    const o = this.orbit;
    o.terrainMaxHeight = this.globe.maxDisplayedHeight;
    o.update(dt);
    this.bands.update(o.altitude, dt);
    for (const b of ZOOM_BANDS) this.bandFade[b].value = this.bands.fade(b);

    // Camera at the origin, oriented from float64 vectors.
    this.camera.position.set(0, 0, 0);
    this.camera.up.set(o.up.x, o.up.y, o.up.z);
    this.camera.lookAt(o.forward.x, o.forward.y, o.forward.z);
    this.camera.near = o.near;
    this.camera.far = o.far;
    this.camera.updateProjectionMatrix();

    // Relief light from the screen's upper left, toward the viewer: it turns with the
    // camera and never with the sun, so ranges always read the same way.
    const right = this.lightRight.copy(o.forward).cross(o.up);
    this.lightDir
      .set(0, 0, 0)
      .addScaled(right, -1)
      .addScaled(o.up, 1)
      .addScaled(o.forward, -0.8)
      .normalize();
    this.reliefLight.position.set(this.lightDir.x, this.lightDir.y, this.lightDir.z);
    // The hillshade light comes from the screen's upper left at every point.
    this.relief.screenRight.value.set(right.x, right.y, right.z);
    this.relief.screenUp.value.set(o.up.x, o.up.y, o.up.z);
    // Patterns are anchored to the ground; the field grid shows from the Continent band
    // down, fading with the bands.
    this.relief.eye.value.set(o.eye.x, o.eye.y, o.eye.z);
    // The ephemeris sun decides day and night on the map.
    this.relief.sunDirection.value.set(this.sun.x, this.sun.y, this.sun.z);
    // Map scale at the screen center, in drawing-buffer pixels like the shader's
    // derivatives: the coastal halo and lines are placed with it.
    const fovY = (this.camera.fov * Math.PI) / 180;
    const pixelAngle = fovY / (this.viewportHeight * this.renderer.getPixelRatio());
    this.pixelAngle.value = pixelAngle;
    this.planetCenter.value.set(-o.eye.x, -o.eye.y, -o.eye.z);
    this.relief.mapScale.value = o.range * pixelAngle;
    // Graticule spacing and distance rings from the map scale.
    const scale = this.relief.mapScale.value;
    this.relief.graticuleStep.value = graticuleStep(scale, o.radius);
    this.relief.graticuleOn.value = this.showGraticule ? 1 : 0;
    this.relief.ringStep.value = ringStep(scale);
    const sel = this.selection;
    this.relief.ringsOn.value = this.showRings && sel ? 1 : 0;
    if (sel) this.relief.ringCenter.value.set(sel.x, sel.y, sel.z);
    this.relief.washOn.value = this.washed && this.showGame && !inset ? 1 : 0;
    // Night lights: sized in pixels, facing the screen, as strong as the night tint.
    this.lights.update(o.eye, this.sun, pixelAngle, right, o.up);
    this.lights.strength.value =
      this.relief.nightStrength.value * (1 - WASH_DAY * this.relief.washOn.value);
    this.relief.belowGlobe.value = this.bands.fade('continent') + this.bands.fade('region');

    cpu.lap('camera');
    const tiles = this.useTiles && this.relief.hasWorld;
    this.globe.group.visible = !tiles;
    this.relief.group.visible = tiles;
    placePlanetCentered(this.globe.group, o.eye);
    if (tiles) {
      this.relief.update({
        eye: o.eye,
        forward: o.forward,
        up: o.up,
        fovY: (this.camera.fov * Math.PI) / 180,
        aspect: this.camera.aspect,
        viewportHeight: this.viewportHeight,
        radius: o.radius,
        maxHeight: this.globe.maxDisplayedHeight,
      });
    }
    cpu.lap('relief');
    // Overlays in CSS pixels, like the labels.
    const cssPixelAngle = fovY / this.viewportHeight;
    const fades = {
      globe: this.bands.fade('globe'),
      continent: this.bands.fade('continent'),
      region: this.bands.fade('region'),
    };
    this.paths.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    this.trails.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    this.dashes.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    this.infraLines.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    cpu.lap('infra lines');
    this.infraSites.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    cpu.lap('infra sites');
    this.gameLines.visible.game = this.showGame;
    this.gameLines.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    // The inset names nothing: it keeps the dots, the hamlets' too, and leaves the shields out.
    this.places.visible.towns = this.showTowns;
    this.places.visible.places = this.showGame && !inset;
    this.places.visible.near = inset && this.showTowns;
    if (this.places.visible.near) this.drawNear();
    this.places.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    this.drawHere();
    this.here.update(o.eye, cssPixelAngle, o.range * cssPixelAngle, fades, o.up);
    this.relief.urbanOn.value = this.showTowns ? 1 : 0;
    for (const k of SETTLEMENT_GLYPHS) {
      if (this.showTowns) this.glyphs.hidden.delete(k);
      else this.glyphs.hidden.add(k);
    }
    this.glyphs.group.visible = this.showGlyphs;
    this.glyphs.update(o.eye, {
      continent: this.bands.fade('continent'),
      region: this.bands.fade('region'),
    });
    cpu.lap('glyphs');
    // Labels: the collision pass runs once the camera has been still for a moment. The
    // inset skips them — at its size they are illegible — and `renderInset` invalidates
    // the placements on exit, so the map view recomputes them at its own size.
    this.labels.group.visible = this.showLabels && !inset;
    if (inset) {
      this.stillTime = 0;
    } else {
      const moved =
        this.lastEye.distanceTo(o.eye) > 1e-4 * o.altitude ||
        this.lastForward.distanceTo(o.forward) > 1e-5;
      this.stillTime = moved ? 0 : this.stillTime + Math.max(0, dt);
      if (moved) this.labels.invalidate();
      this.lastEye.copy(o.eye);
      this.lastForward.copy(o.forward);
      this.labels.update(
        this.labelView(),
        this.bands.band,
        (b) => this.bands.fade(b),
        dt,
        this.stillTime >= SETTLE_TIME,
        !moved,
      );
    }
    cpu.lap('labels');
    // Weather moves with game time: re-bake the cloud field while the map is on screen.
    this.weather?.bake(this.renderer, performance.now());
    cpu.lap('weather');
    // No tone curve on the map: the world view's AgX would lift the dark background and
    // pale every map color. Restored for that view.
    const toneMapping = this.renderer.toneMapping;
    this.renderer.toneMapping = NoToneMapping;
    try {
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.renderer.toneMapping = toneMapping;
    }
    cpu.lap('render');
    if (!inset && this.showLabels && this.labels.hasFonts)
      drawOverlay(this.renderer, this.overlayScene, this.camera);
    cpu.lap('label overlay');
    cpu.end();
  }

  /**
   * Renders one frame as a square inset of `sizeCss` CSS pixels (WP-2.100's moving map):
   * the caller has aimed the camera north-up over the player and set the viewport and
   * scissor; this pins the scene's viewport notions to the square for the duration. The
   * label placements are invalidated afterward, so the map view's next full frame places
   * them at its own size.
   */
  renderInset(dt: number, sizeCss: number): void {
    const w = this.viewportWidth;
    const h = this.viewportHeight;
    const aspect = this.camera.aspect;
    this.viewportWidth = this.viewportHeight = Math.max(1, sizeCss);
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    try {
      this.render(dt, true);
    } finally {
      this.viewportWidth = w;
      this.viewportHeight = h;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.labels.invalidate();
    }
  }

  /** Screen projection for labels (CSS px), matching the camera this frame. */
  private labelView(): LabelView {
    const o = this.orbit;
    return perspectiveView({
      eye: o.eye,
      forward: o.forward,
      up: o.up,
      fovY: (this.camera.fov * Math.PI) / 180,
      width: this.viewportWidth,
      height: this.viewportHeight,
      near: o.near,
      radius: o.radius,
      exaggeration: this.relief.exaggeration.value,
    });
  }

  /**
   * Frees the relief's tiles while the map is not drawn (WP-2.153): a phone walks with them gone,
   * and the map loads them again when it opens.
   */
  release(): void {
    this.relief.release();
  }

  dispose(): void {
    this.inputEnabled = false;
    this.globe.dispose();
    this.relief.dispose();
    this.paths.dispose();
    this.trails.dispose();
    this.dashes.dispose();
    this.infraLines.dispose();
    this.infraSites.dispose();
    this.gameLines.dispose();
    this.places.dispose();
    this.here.dispose();
    this.lights.dispose();
    this.glyphs.dispose();
    this.labels.dispose();
  }
}

/**
 * Glyph instances for a graph on a world's display maps. The features
 * live on the graph's coarse grid; heights, temperature, biome and wind come from the
 * world's maps, looked up by direction when the two grids differ.
 */
function glyphSets(graph: WorldGraph, w: World, grid: CubeGrid) {
  const fgrid = graph.resolution === grid.n ? grid : new FeatureGrid(graph.resolution);
  const m = w.maps;
  const dir = new Vec3d();
  const cellAt = (x: number, y: number, z: number) => grid.cellOfDirection(dir.set(x, y, z));
  const worldCell = (c: number) =>
    fgrid === grid
      ? c
      : cellAt(fgrid.centers[c * 3]!, fgrid.centers[c * 3 + 1]!, fgrid.centers[c * 3 + 2]!);
  return layoutGlyphs({
    features: graph.features,
    grid: fgrid,
    radius: graph.radius,
    reliefScale: w.info.reliefScale,
    heightAt: (x, y, z) => m.height[cellAt(x, y, z)]!,
    // Snow caps where the annual mean is below freezing at the glyph's point.
    snowAt: (x, y, z) => m.temperature[cellAt(x, y, z)]! < 0,
    sandAt: (c) => m.biome[worldCell(c)] === Biome.HotDesert,
    windAt: (c) => {
      const k = worldCell(c);
      const e = m.windEast[k]!;
      const n = m.windNorth[k]!;
      return e === 0 && n === 0 ? null : Math.atan2(n, e);
    },
  });
}
