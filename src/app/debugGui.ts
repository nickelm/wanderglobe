/**
 * lil-gui debug panel: world parameters, generation control, view options, the clock,
 * the map's look, lighting, the atmosphere, GPU self-tests and read-only status values.
 */
import { RENDER_SCALES } from '../render/common/renderScale';
import type { RenderScaleSetting } from '../render/common/renderScale';
import { WEATHER_PRESETS } from '../world/weather/presets';
import type { WeatherPreset } from '../world/weather/presets';
import GUI from 'lil-gui';
import { GRASS_MODES } from '../render/world/ground/grassLayer';
import type { GrassMode } from '../render/world/ground/grassLayer';

export interface WorldGuiParams {
  seed: string;
  /** Tectonic grid: cells per cube-face edge. */
  resolution: number;
  /** Global grid (erosion, drainage): cells per cube-face edge. */
  globalResolution: number;
  plateCount: number;
  oceanFraction: number;
  reliefScale: number;
  temperatureOffset: number;
  moistureScale: number;
  erosionStrength: number;
}

export type AppMode = 'map' | 'walk' | 'fly';

export interface ViewGuiParams {
  /** Which view is on screen: the world map, the walker's chase camera or the free camera. */
  mode: AppMode;
  /** "Color by" mode of the terrain. */
  color: string;
  exaggeration: number;
  wireframe: boolean;
  /** Tiled LOD terrain instead of the coarse grid mesh. */
  tiles: boolean;
  geomorph: boolean;
  /** Screen-space error threshold (pixels). */
  sse: number;
  /** Tile memory budget (MiB). */
  tileMemory: number;
  /** The main-thread build budget the world view's layers share (ms per frame). */
  buildBudget: number;
  /** Prefetch the bubble's level-6 tiles and the look-ahead. */
  prefetch: boolean;
  /** Instanced trees near the camera. */
  trees: boolean;
  /** Ground cover near a low camera. */
  groundCover: boolean;
  /** Crowns inside stands and whole trees on edges and in the open: ranges (km). */
  treeRange: number;
  edgeTreeRange: number;
  /** The forests' canopy shell and its range (km). */
  canopyShell: boolean;
  canopyRange: number;
  /** The forests' placement lattices (m): the crown spacing sets the trunks' density (D-558). */
  crownSpacing: number;
  /** The open land's and fringe's tree lattice (m) (D-558). */
  openSpacing: number;
  /** Instanced buildings of towns and industry near the camera. */
  buildings: boolean;
  /** The objects' soft forms (WP-2.55b): smooth normals and gradients; off, flat facets. */
  softForms: boolean;
  /** Brightness of town lights at night; 0 hides them. */
  nightLights: number;
  /** Canvas resolution relative to the device pixel ratio: 'auto' adapts to the frame time. */
  renderScale: RenderScaleSetting;
  /** Frame rate the automatic render scale holds. */
  targetFps: number;
  /**
   * When the walker's camera eases back behind it after an orbit (P-019): always (after a
   * moment), only while the walker moves, or never.
   */
  cameraFollow: 'always' | 'moving' | 'never';
}

/** Time folder: the clock's rate, the local day and time at the camera. */
export interface TimeGuiParams {
  /** World seconds per real second; 0 pauses. */
  rate: number;
  /** Local day of the year at the camera, 0-based. */
  day: number;
  /** Local solar time at the camera, hours. */
  hours: number;
  /** Local date and time at the camera (read-only). */
  date: string;
  /** Weather under the camera (read-only). */
  weather: string;
}

/** Map folder: the world map's relief, hillshade and layers. */
export interface MapGuiParams {
  /** Relief exaggeration on the map (default 4×). */
  exaggeration: number;
  /** 0 = no relief shading, 1 = full cartographic hillshade. */
  hillshade: number;
  /** Light elevation above the ground (degrees). */
  lightElevation: number;
  /** Darkest a shadowed slope gets, relative to flat ground. */
  ambient: number;
  /** Forest stipple and farmland with its field grid. */
  patterns: boolean;
  /** Night tint and twilight strength 0..1. */
  night: number;
  twilight: number;
  /** Seasonal snow, sea ice and lake ice. */
  seasons: boolean;
  /** Clouds and precipitation hatching from the live weather. */
  weather: boolean;
  /** Cloud opacity scale (1 = 25% to 45% by coverage). */
  cloudOpacity: number;
  /** Latitude and longitude lines. */
  graticule: boolean;
  /** Distance rings around the clicked point; Escape clears it. */
  distanceRings: boolean;
  /** Vignette and paper grain strength. */
  finish: number;
  /** Mountain, hill, forest and dune glyphs. */
  glyphs: boolean;
  /** Names on the map. */
  labels: boolean;
  /** Settlements and infrastructure. */
  towns: boolean;
  roads: boolean;
  /** Footpaths and game trails (WP-2.6). */
  paths: boolean;
  sites: boolean;
}

export interface LightingGuiParams {
  atmosphere: boolean;
  /** Air density relative to Earth's (scales scattering and absorption). */
  airDensity: number;
  exposure: number;
  /** Multiplier on the atmosphere's sky light on surfaces. */
  skyLight: number;
  /** Starlight and airglow on the night side. */
  nightLight: number;
  /** Water wave slope multiplier (0 = mirror-flat). */
  waves: number;
  /** Coastal foam multiplier (0 = none). */
  foam: number;
  /** Shifts surface temperatures for snow and season tint (°C). */
  temperatureShift: number;
  /** Terrain albedo detail-noise strength. */
  detail: number;
  /** Micro-facets near a low camera (0 = off). */
  microFacets: number;
  /** Farmland patchwork on settled, flat lowland. */
  farmland: boolean;
  /** How readable sub-pixel rivers are (0 = physically faint). */
  riverLegibility: number;
  /** White water on fast reaches and the dark river bank. */
  riverWhiteWater: boolean;
  riverBanks: boolean;
  /** Roads drawn on the terrain. */
  roads: boolean;
  /** The road profile near the camera: ruts, median, verges, potholes, puddles, setts. */
  roadProfile: boolean;
  /** How readable sub-pixel roads are. */
  roadLegibility: number;
  /** Settlement lights on the night side (0 = off). */
  nightLights: number;
  clouds: boolean;
  /** Cloud coverage bias (positive is cloudier). */
  cloudCover: number;
}

/**
 * Atmosphere folder: post-processing, volumetric clouds and air, the weather shown,
 * particles, lightning, shadows, snow sparkle, haze and sound. The starting values come
 * from the scene (atmosphereSettings.ts).
 */
export interface AtmosphereGuiParams {
  /** Draw through the post-processing pipeline; off draws directly, without volumetrics or particles. */
  post: boolean;
  bloom: boolean;
  /** Time-of-day color grade. */
  grade: boolean;
  grain: boolean;
  /**
   * Hold the frame rate by lowering the volumetric quality, then the particles
   * (render/common/qualityGovernor.ts). Choosing a quality or a density by hand turns it off.
   */
  autoQuality: boolean;
  /** Volumetric quality: march steps, light samples and resolution. */
  quality: 'low' | 'medium' | 'high';
  /** Raymarched clouds; fog, dust, haze and rain veils. */
  volumetricClouds: boolean;
  volumetricAir: boolean;
  /** High cirrus amount 0..1. */
  cirrus: number;
  /** The weather shown: `live` is the model's own, the others presets of it. */
  weather: WeatherPreset;
  /** Rain, snow and dust particles near the camera, and how many (1 = as tuned). */
  particles: boolean;
  particleDensity: number;
  lightning: boolean;
  /** Mountain shadows, and their penumbra relative to the sun's disk. */
  shadows: boolean;
  shadowSoftness: number;
  /** The objects' shadow map within about 120 m (WP-2.78). */
  objectShadows: boolean;
  /** Glints on sunlit snow (0 = none). */
  sparkle: number;
  /** The painted light (WP-2.51): the soft ramp and the shadow tint; off is pure Lambert. */
  paintedLight: boolean;
  /** Clear-air haze in front of nearby ground (1 = all of the in-scattered light). */
  haze: number;
  /** Master volume 0..1 of rain, wind and thunder; mute. */
  volume: number;
  mute: boolean;
  /** What the automatic quality has set (read-only). */
  status: string;
}

export interface TimeGuiCallbacks {
  rateChanged(rate: number): void;
  /** Jumps to a local day of the year at the camera. */
  dayChanged(day: number): void;
  /** Jumps to a local time on the current day. */
  hoursChanged(hours: number): void;
}

export interface DebugGuiStatus {
  generation: string;
  altitudeKm: number;
  latDeg: number;
  lonDeg: number;
  /** Map zoom band, or "—" in the world view. */
  band: string;
  backend: string;
  /** Drawing-buffer size and render scale. */
  resolution: string;
  compute: string;
  tiles: string;
  trees: string;
  buildings: string;
  /** The shared build budget's last frame: time spent per layer, and who was turned away. */
  builds: string;
  /** The walker's ground and speed. */
  walker: string;
}

export interface DebugGuiCallbacks {
  regenerate(): void;
  /** Deletes all cached worlds from IndexedDB. */
  clearCache(): void;
  cancel(): void;
  /** Shows the last build's stage timings on the build screen. */
  timings(): void;
  /** Shows the last build's checks (WP-2.99, D-501) on the build screen. */
  checks(): void;
  viewChanged(view: ViewGuiParams): void;
  shapeChanged(view: ViewGuiParams): void;
  /** The view mode changed from the panel. */
  modeChanged(mode: AppMode): void;
}

export const RESOLUTIONS = [32, 64, 128, 256] as const;
/** Global grid sizes; DEFAULT_GLOBAL_RESOLUTION (src/world/params.ts) is the default. */
export const GLOBAL_RESOLUTIONS = [256, 512, 1024] as const;
export { DEFAULT_GLOBAL_RESOLUTION } from '../world/params';
/** The clock rates the Time folder offers (world seconds per real second). */
export const TIME_RATES = [0, 1, 4, 16, 64, 256] as const;

export class DebugGui {
  /** The time sliders being dragged or typed in. */
  private readonly timeHeldBy = new Set<unknown>();

  /** Whether a time slider is held: the app then leaves the day and hour to it. */
  get timeHeld(): boolean {
    return this.timeHeldBy.size > 0;
  }

  readonly gui = new GUI({ title: 'Debug' });
  readonly status: DebugGuiStatus = {
    generation: 'idle',
    altitudeKm: 0,
    latDeg: 0,
    lonDeg: 0,
    band: '—',
    backend: '—',
    resolution: '—',
    compute: 'pending',
    tiles: '—',
    trees: '—',
    buildings: '—',
    builds: '—',
    walker: '—',
  };

  constructor(
    readonly world: WorldGuiParams,
    readonly view: ViewGuiParams,
    colorModes: readonly string[],
    private readonly callbacks: DebugGuiCallbacks,
  ) {
    const regen = () => callbacks.regenerate();
    // A control done with gives the keys back to the game (Niklas, 2026-11-30): a changed
    // dropdown, checkbox or committed field, and a pressed button (Space would press it again).
    const letGo = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      const toggle = t instanceof HTMLInputElement && (t.type === 'checkbox' || t.type === 'radio');
      if (e.type === 'change' || toggle) t.blur();
      // A button's click lands on the label inside it.
      t.closest('button')?.blur();
    };
    this.gui.domElement.addEventListener('change', letGo);
    this.gui.domElement.addEventListener('click', letGo);

    const w = this.gui.addFolder('World');
    w.add(world, 'seed').name('Seed').onFinishChange(regen);
    w.add({ regenerate: regen }, 'regenerate').name('Regenerate');
    w.add(
      {
        randomize: () => {
          world.seed = randomSeed();
          this.refresh();
          regen();
        },
      },
      'randomize',
    ).name('Random seed');
    w.add({ cancel: () => callbacks.cancel() }, 'cancel').name('Cancel generation');
    w.add({ clear: () => callbacks.clearCache() }, 'clear').name('Clear world cache');
    w.add({ timings: () => callbacks.timings() }, 'timings').name('Build timings');
    w.add({ checks: () => callbacks.checks() }, 'checks').name('Build checks');
    w.add(world, 'resolution', [...RESOLUTIONS])
      .name('Tectonic cells per face')
      .onFinishChange(regen);
    w.add(world, 'globalResolution', [...GLOBAL_RESOLUTIONS])
      .name('Global cells per face')
      .onFinishChange(regen);
    w.add(world, 'erosionStrength', 0, 2, 0.05).name('Erosion strength').onFinishChange(regen);
    w.add(world, 'plateCount', 6, 40, 1).name('Plates').onFinishChange(regen);
    w.add(world, 'oceanFraction', 0.4, 0.9, 0.01).name('Ocean fraction').onFinishChange(regen);
    w.add(world, 'reliefScale', 0.05, 1, 0.005).name('Relief scale').onFinishChange(regen);
    w.add(world, 'temperatureOffset', -20, 20, 0.5)
      .name('Temperature offset (°C)')
      .onFinishChange(regen);
    w.add(world, 'moistureScale', 0.2, 2, 0.05).name('Moisture scale').onFinishChange(regen);
    w.close();

    const v = this.gui.addFolder('View');
    v.add(
      { open: () => window.open(`${import.meta.env.BASE_URL}viewer.html`, '_blank') },
      'open',
    ).name('Model viewer (new tab)');
    v.add(
      { open: () => window.open(`${import.meta.env.BASE_URL}effects.html`, '_blank') },
      'open',
    ).name('Effects sandbox (new tab)');
    v.add(view, 'mode', {
      'World map': 'map',
      'Walk (chase camera)': 'walk',
      'Fly (free camera)': 'fly',
    })
      .name('View')
      .listen()
      .onChange((m: AppMode) => callbacks.modeChanged(m));
    v.add(view, 'color', [...colorModes])
      .name('Color by')
      .onChange(() => callbacks.viewChanged(view));
    v.add(view, 'exaggeration', 1, 40, 1)
      .name('Height exaggeration')
      .onFinishChange(() => callbacks.shapeChanged(view));
    v.add(view, 'wireframe')
      .name('Wireframe (grid)')
      .onChange(() => callbacks.viewChanged(view));
    v.add(view, 'renderScale', [...RENDER_SCALES])
      .name('Render scale')
      .onChange(() => callbacks.viewChanged(view));
    v.add(view, 'targetFps', 20, 60, 5)
      .name('Target FPS (auto scale)')
      .onChange(() => callbacks.viewChanged(view));
    v.add(view, 'cameraFollow', ['always', 'moving', 'never'])
      .name('Camera follows')
      .listen()
      .onChange(() => callbacks.viewChanged(view));
    const t = v.addFolder('Terrain tiles');
    const changed = () => callbacks.viewChanged(view);
    t.add(view, 'tiles').name('Tiled terrain').onChange(changed);
    t.add(view, 'geomorph').name('Geomorphing').onChange(changed);
    t.add(view, 'sse', 0.5, 8, 0.25).name('Detail (error px)').onChange(changed);
    t.add(view, 'tileMemory', 128, 2048, 64).name('Tile memory (MiB)').onFinishChange(changed);
    t.add(view, 'buildBudget', 1, 30, 1).name('Build budget (ms)').onFinishChange(changed);
    t.add(view, 'prefetch').name('Prefetch (bubble, ahead)').onChange(changed);
    t.add(view, 'trees').name('Trees').onChange(changed);
    t.add(view, 'groundCover').name('Ground cover').onChange(changed);
    t.add(view, 'treeRange', 0.05, 1, 0.01).name('Mesh tree range (km)').onFinishChange(changed);
    t.add(view, 'edgeTreeRange', 0.5, 6, 0.1).name('Impostor range (km)').onFinishChange(changed);
    t.add(view, 'crownSpacing', 8, 14, 0.5).name('Crown lattice (m)').onFinishChange(changed);
    t.add(view, 'openSpacing', 12, 24, 0.5).name('Open lattice (m)').onFinishChange(changed);
    t.add(view, 'canopyShell').name('Forest canopy (shell)').onChange(changed);
    t.add(view, 'canopyRange', 2, 20, 1).name('Canopy range (km)').onFinishChange(changed);
    t.add(view, 'buildings').name('Buildings').onChange(changed);
    t.add(view, 'softForms').name('Soft forms on objects').onChange(changed);
    t.add(view, 'nightLights', 0, 10, 0.1).name('Night lights (buildings)').onChange(changed);
    t.close();

    const st = this.gui.addFolder('Status');
    st.add(this.status, 'generation').name('Generation').disable().listen();
    st.add(this.status, 'altitudeKm').name('Altitude (km)').decimals(3).disable().listen();
    st.add(this.status, 'latDeg').name('Latitude (°)').decimals(3).disable().listen();
    st.add(this.status, 'lonDeg').name('Longitude (°)').decimals(3).disable().listen();
    st.add(this.status, 'band').name('Zoom band').disable().listen();
    st.add(this.status, 'backend').name('Backend').disable().listen();
    st.add(this.status, 'resolution').name('Resolution').disable().listen();
    st.add(this.status, 'compute').name('GPU compute').disable().listen();
    st.add(this.status, 'tiles').name('Tiles').disable().listen();
    st.add(this.status, 'trees').name('Trees').disable().listen();
    st.add(this.status, 'buildings').name('Buildings').disable().listen();
    st.add(this.status, 'builds').name('Builds').disable().listen();
    st.add(this.status, 'walker').name('Walker').disable().listen();
  }

  /** Adds a top-level folder above Status (lil-gui appends, so move its element). */
  private folderBeforeStatus(title: string): GUI {
    const f = this.gui.addFolder(title);
    const status = this.gui.folders.find((x) => x._title === 'Status');
    if (status) this.gui.$children.insertBefore(f.domElement, status.domElement);
    return f;
  }

  /** Adds the Time folder: the clock's rate, the local day and time, the weather under the camera. */
  addTimeControls(time: TimeGuiParams, daysPerYear: number, callbacks: TimeGuiCallbacks): void {
    const f = this.folderBeforeStatus('Time');
    f.add(time, 'rate', [...TIME_RATES])
      .name('Clock rate (×)')
      .listen()
      .onChange((r: number) => callbacks.rateChanged(r));
    f.add(time, 'date').name('Local date').disable().listen();
    // Applied as they move. While one is held (dragged or typed in) the app stops writing the
    // clock into it, which otherwise overwrote a drag every frame (WP-1.12).
    const day = f
      .add(time, 'day', 0, Math.ceil(daysPerYear) - 1, 1)
      .name('Day of year')
      .listen()
      .onChange((d: number) => callbacks.dayChanged(d));
    const hours = f
      .add(time, 'hours', 0, 24, 0.05)
      .name('Local time (h)')
      .listen()
      .onChange((h: number) => callbacks.hoursChanged(h));
    for (const c of [day, hours]) {
      const el = c.domElement;
      const hold = () => {
        this.timeHeldBy.add(c);
      };
      el.addEventListener('pointerdown', hold);
      el.addEventListener('focusin', hold);
      el.addEventListener('focusout', () => {
        this.timeHeldBy.delete(c);
      });
      window.addEventListener('pointerup', () => {
        if (!el.contains(document.activeElement)) this.timeHeldBy.delete(c);
      });
    }
    f.add(time, 'weather').name('Weather here').disable().listen();
  }

  /** Adds the Map folder: the world map's relief, hillshade and layers. */
  addMapControls(map: MapGuiParams, changed: (m: MapGuiParams) => void): void {
    const f = this.folderBeforeStatus('Map');
    const apply = () => changed(map);
    f.add(map, 'exaggeration', 1, 12, 0.5).name('Relief exaggeration').onChange(apply);
    f.add(map, 'hillshade', 0, 2, 0.05).name('Hillshade strength').onChange(apply);
    f.add(map, 'lightElevation', 15, 75, 1).name('Light elevation (°)').onChange(apply);
    f.add(map, 'ambient', 0, 1, 0.05).name('Shadow floor').onChange(apply);
    f.add(map, 'patterns').name('Patterns (forest, farmland)').onChange(apply);
    f.add(map, 'night', 0, 1, 0.05).name('Night').onChange(apply);
    f.add(map, 'twilight', 0, 1, 0.05).name('Twilight').onChange(apply);
    f.add(map, 'seasons').name('Seasons (snow, ice)').onChange(apply);
    f.add(map, 'weather').name('Weather (clouds, rain)').onChange(apply);
    f.add(map, 'cloudOpacity', 0, 2, 0.05).name('Cloud opacity').onChange(apply);
    f.add(map, 'graticule').name('Graticule').onChange(apply);
    f.add(map, 'distanceRings').name('Distance rings (click; Esc)').onChange(apply);
    f.add(map, 'finish', 0, 3, 0.05).name('Paper finish').onChange(apply);
    f.add(map, 'glyphs').name('Glyphs (relief, settlements)').onChange(apply);
    f.add(map, 'labels').name('Labels').onChange(apply);
    const infra = f.addFolder('Settlements and infrastructure');
    const infraLayers: [keyof MapGuiParams, string][] = [
      ['towns', 'Towns (urban fill, glyphs)'],
      ['roads', 'Roads and route names'],
      ['paths', 'Paths (footpaths, trails)'],
      ['sites', 'Bridges'],
    ];
    for (const [key, name] of infraLayers) infra.add(map, key).name(name).onChange(apply);
    f.close();
  }

  addLightingControls(light: LightingGuiParams, changed: (l: LightingGuiParams) => void): void {
    const f = this.folderBeforeStatus('Lighting');
    const apply = () => changed(light);
    f.add(light, 'atmosphere').name('Atmosphere').onChange(apply);
    f.add(light, 'airDensity', 0, 4, 0.05).name('Air density (× Earth)').onFinishChange(apply);
    f.add(light, 'exposure', 0.2, 4, 0.05).name('Exposure').onChange(apply);
    f.add(light, 'skyLight', 0, 4, 0.05).name('Sky light').onChange(apply);
    f.add(light, 'nightLight', 0, 0.1, 0.001).name('Night light').onChange(apply);
    f.add(light, 'waves', 0, 3, 0.05).name('Water waves').onChange(apply);
    f.add(light, 'foam', 0, 3, 0.05).name('Coastal foam').onChange(apply);
    f.add(light, 'temperatureShift', -20, 20, 0.5)
      .name('Snow: temperature shift (°C)')
      .onChange(apply);
    f.add(light, 'detail', 0, 3, 0.05).name('Ground detail').onChange(apply);
    f.add(light, 'microFacets', 0, 2, 0.05).name('Micro-facets').onChange(apply);
    f.add(light, 'farmland').name('Farmland').onChange(apply);
    f.add(light, 'riverLegibility', 0, 1, 0.05).name('River legibility').onChange(apply);
    f.add(light, 'riverWhiteWater').name('River white water').onChange(apply);
    f.add(light, 'riverBanks').name('River banks').onChange(apply);
    f.add(light, 'roads').name('Roads').onChange(apply);
    f.add(light, 'roadProfile').name('Road profile').onChange(apply);
    f.add(light, 'roadLegibility', 0, 1, 0.05).name('Road legibility').onChange(apply);
    f.add(light, 'nightLights', 0, 3, 0.1).name('Night lights').onChange(apply);
    f.add(light, 'clouds').name('Clouds').onChange(apply);
    f.add(light, 'cloudCover', -0.5, 0.5, 0.01).name('Cloud cover').onChange(apply);
    f.close();
  }

  /**
   * Adds the painterly style study's folder (WP-2.49): the grass carpet's treatment (the mix by
   * default, `off` for comparison; D-332) and its blades' tip contrast. The objects' treatments
   * went with the ink hull in WP-2.55b (D-381).
   */
  addStudyControls(
    study: { grass: GrassMode; grassTips: number },
    changed: (s: { grass: GrassMode; grassTips: number }) => void,
  ): void {
    const f = this.folderBeforeStatus('Painterly study');
    const apply = () => changed(study);
    f.add(study, 'grass', [...GRASS_MODES])
      .name('Grass carpet')
      .onChange(apply);
    f.add(study, 'grassTips', 0, 3, 0.25).name('Grass tip contrast').onChange(apply);
    f.close();
  }

  /**
   * Adds the Vegetation folder (WP-2.54a): the trees' bark and leaf clusters, the forest's
   * painted light and transmitted rim, and the forest floor, each on or off (all on by default;
   * all off is the look before the package).
   */
  addVegetationControls(
    v: { bark: boolean; leaves: boolean; light: boolean; floor: boolean },
    changed: (v: { bark: boolean; leaves: boolean; light: boolean; floor: boolean }) => void,
  ): void {
    const f = this.folderBeforeStatus('Vegetation in the paint');
    const apply = () => changed(v);
    f.add(v, 'bark').name('Bark').onChange(apply);
    f.add(v, 'leaves').name('Leaf clusters').onChange(apply);
    f.add(v, 'light').name('Forest light and rim').onChange(apply);
    f.add(v, 'floor').name('Forest floor').onChange(apply);
    f.close();
  }

  /**
   * Adds the Ground cover in the paint folder (WP-2.54b): the cover's roots, the plants' up
   * normals, the bushes as clumps, more bushes and the understory, rock and wood, and none by water, each on or off
   * (all on by default; all off is the look before the package).
   */
  addCoverPaintControls(
    v: Record<'roots' | 'up' | 'bushes' | 'more' | 'rocks' | 'wood' | 'water', boolean>,
    changed: (
      v: Record<'roots' | 'up' | 'bushes' | 'more' | 'rocks' | 'wood' | 'water', boolean>,
    ) => void,
  ): void {
    const f = this.folderBeforeStatus('Ground cover in the paint');
    const apply = () => changed(v);
    f.add(v, 'roots').name('Roots take the ground').onChange(apply);
    f.add(v, 'up').name('Plants lit as the ground').onChange(apply);
    f.add(v, 'bushes').name('Bushes as clumps').onChange(apply);
    f.add(v, 'more').name('More bushes, understory').onChange(apply);
    f.add(v, 'rocks').name('Rock texture').onChange(apply);
    f.add(v, 'wood').name('Wood and mushrooms').onChange(apply);
    f.add(v, 'water').name('None in rivers, on beaches').onChange(apply);
    f.close();
  }

  /**
   * Adds the Atmosphere folder (see `AtmosphereGuiParams`). `changed` applies the values;
   * `weatherChanged` shows another weather.
   */
  addAtmosphereControls(
    a: AtmosphereGuiParams,
    changed: (a: AtmosphereGuiParams) => void,
    weatherChanged: (preset: WeatherPreset) => void,
  ): void {
    const f = this.folderBeforeStatus('Atmosphere');
    const apply = () => changed(a);
    f.add(a, 'weather', [...WEATHER_PRESETS])
      .name('Weather')
      .listen()
      .onChange((preset: WeatherPreset) => weatherChanged(preset));
    f.add(a, 'autoQuality').name('Automatic quality (hold FPS)').listen().onChange(apply);
    f.add(a, 'status').name('Quality now').disable().listen();
    // A choice made by hand stands: it turns the automatic off.
    const manual = () => {
      a.autoQuality = false;
      apply();
    };
    const v = f.addFolder('Clouds, fog and dust (volumetric)');
    v.add(a, 'quality', ['low', 'medium', 'high']).name('Quality').onChange(manual);
    v.add(a, 'volumetricClouds').name('Clouds').onChange(apply);
    v.add(a, 'volumetricAir').name('Fog, dust, rain veils').onChange(apply);
    v.add(a, 'cirrus', 0, 1, 0.05).name('Cirrus').onChange(apply);
    v.add(a, 'haze', 0, 1, 0.01).name('Clear-air haze').onChange(apply);
    const w = f.addFolder('Rain, snow, lightning');
    w.add(a, 'particles').name('Particles').onChange(apply);
    w.add(a, 'particleDensity', 0.25, 2, 0.05).name('Particle density').onChange(manual);
    w.add(a, 'lightning').name('Lightning').onChange(apply);
    const s = f.addFolder('Shadows and snow');
    s.add(a, 'shadows').name('Mountain shadows').onChange(apply);
    s.add(a, 'shadowSoftness', 0, 4, 0.05).name('Shadow softness').onChange(apply);
    s.add(a, 'objectShadows').name('Object shadows (trees, houses)').onChange(apply);
    s.add(a, 'sparkle', 0, 3, 0.05).name('Snow sparkle').onChange(apply);
    s.add(a, 'paintedLight').name('Painted light').listen().onChange(apply);
    const p = f.addFolder('Post-processing');
    p.add(a, 'post').name('Post-processing').onChange(apply);
    p.add(a, 'bloom').name('Bloom').onChange(apply);
    p.add(a, 'grade').name('Time-of-day grade').onChange(apply);
    p.add(a, 'grain').name('Film grain').onChange(apply);
    const sound = f.addFolder('Sound');
    sound.add(a, 'volume', 0, 1, 0.05).name('Volume').listen().onChange(apply);
    sound.add(a, 'mute').name('Mute').listen().onChange(apply);
    for (const group of [v, w, s, p, sound]) group.close();
    f.close();
  }

  /**
   * Adds the Self-tests folder: one status line per test and a button that runs them all.
   * `run` reports each test's status ('running', 'ok' or a failure message).
   */
  addSelfTests(
    names: readonly string[],
    run: (report: (name: string, status: string) => void) => Promise<void>,
  ): void {
    const f = this.gui.addFolder('Self-tests');
    const status: Record<string, string> = {};
    for (const n of names) status[n] = 'not run';
    let running = false;
    f.add(
      {
        run: () => {
          if (running) return;
          running = true;
          void run((name, s) => (status[name] = s)).finally(() => (running = false));
        },
      },
      'run',
    ).name('Run GPU self-tests');
    for (const n of names) f.add(status, n).disable().listen();
    f.close();
  }

  /** Places (WP-2.2e): a button that shows and hides the places list (L in the world view). */
  addPlaces(toggle: () => void): void {
    const f = this.folderBeforeStatus('Places');
    f.add({ toggle }, 'toggle').name('Places list (L)');
  }

  refresh(): void {
    this.gui.controllersRecursive().forEach((c) => c.updateDisplay());
  }

  /**
   * Applies the View folder's values to the scene, as a changed control does. Called once
   * at startup: until then the scene keeps its layers' own defaults, and the structure
   * layer's is off, which kept the planned settlements' buildings hidden (WP-2.4a).
   */
  applyView(): void {
    this.callbacks.viewChanged(this.view);
  }
}

/** A seed of eight digits, from the browser's own randomness (the world itself is deterministic from it). */
export function randomSeed(): string {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0]! % 1e8);
}
