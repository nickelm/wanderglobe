/**
 * The engine's façade (WP-2.136, P-049 Section 1, D-788): the renderer on the probed adapter
 * with the post-`init()` backend check (Rule 7), the world view and the map on one cube grid,
 * the GPU context the generation runs on, the weather's grid, a world opened and shown
 * (`openWorld` with the settle kernel, then `showWorld`), the camera and the render loop. The
 * steps are the app shell's of WP-2.116, in its order: a host makes the view (after any switch
 * that must stand before the scene builds its shaders), then the map, then opens worlds.
 *
 *   const probe = await Engine.probe();
 *   if ('problem' in probe) throw new Error(probe.problem);
 *   const engine = await Engine.create({ ...probe, container });
 *   if ('problem' in engine) throw new Error(engine.problem);
 *   engine.createView();
 *   engine.createMap();
 *   await engine.openWorld({ params: { ...DEFAULT_PLANET_PARAMS, seed: 1983 } });
 *   engine.camera.place(spot, heading, pitch, 1.7);
 *   await engine.start((now) => engine.view.render(1 / 60));
 */
import { WebGPURenderer } from 'three/webgpu';
import { CubeGrid } from '../core/cubeGrid';
import type { WorldSeed } from '../core/rng';
import { GpuContext } from '../world/gpu/gpuContext';
import { COARSE_RESOLUTION } from '../world/coarsePass';
import { DEFAULT_PLANET_PARAMS, DEFAULT_GLOBAL_RESOLUTION } from '../world/params';
import type { World } from '../world/pipeline';
import { WeatherGrid } from '../world/weather/grid';
import { WorldStore } from '../world/worldStore';
import { WorldgenClient } from '../workers/worldgenClient';
import { alignPoolSize } from '../workers/alignmentPool';
import { openWorld, warmWorldKernels } from '../world/open/openWorld';
import type { OpenedWorld, OpenWorldOptions } from '../world/open/openWorld';
import {
  isOnWebGpuBackend,
  probeWebGpu,
  rendererDevice,
  requestRendererDevice,
} from '../render/common/webgpuSupport';
import type { RequiredLimits } from '../render/common/webgpuSupport';
import { DrawingPipelines } from '../render/common/drawingPipelines';
import { writeUniformsOnce } from '../render/common/uniformWrites';
import { checkBindingsLightly } from '../render/common/bindingChecks';
import { settleBanks } from '../render/common/terrain/settleBanks';
import { WorldScene } from '../render/world/worldScene';
import { WorldMapScene } from '../render/map/mapScene';
import type { ObserverCamera } from '../render/world/camera/observerCamera';
import { loadTrees } from '../render/common/models/treeKit';
import { showWorld } from '../render/showWorld';
import type { ShownWorld } from '../render/showWorld';
import { drawAhead, firstPicture } from '../render/firstPicture';
import { dressOldWays } from '../render/oldWays';
import type { OldWayHost } from '../render/oldWays';
import { TrailFollower } from '../render/trailFollower';
import type { OldWay } from '../world/networks/oldWays';
import { GpuWatch } from '../world/gpu/gpuWatch';
import { GROUND_PROFILE } from '../profiles/ground';
import type { EngineProfile } from '../profiles/profile';

/** What `Engine.create` needs: the probed adapter and its limits, and where the canvas goes. */
export interface EngineOptions {
  adapter: GPUAdapter;
  limits: RequiredLimits;
  /** The element the renderer's canvas is appended to. */
  container: HTMLElement;
  /**
   * The profile the canvas, the view and the map take their budgets from (the ground profile by
   * default; `DEVICE_PROFILE` on a phone or a tablet, WP-2.153).
   */
  profile?: EngineProfile;
  /**
   * The device is lost (a driver reset, the browser took it back, out of memory): nothing draws
   * again until the page loads anew, so the host says so on the page. The reason is in the
   * console either way.
   */
  onDeviceLost?: (info: GPUDeviceLostInfo) => void;
  /** GPU timestamps by pass, where the adapter has timestamp queries (the benchmark's). */
  trackTimestamp?: boolean;
  /**
   * True: an object's changed uniforms go to the GPU one write each, as three sends them; by
   * default in one write an object (`writeUniformsOnce`), to compare the two.
   */
  splitUniformWrites?: boolean;
  /**
   * True: three looks at every object's textures and samplers in full at each draw, as it does
   * of itself; by default a bind group in which nothing changed is done with sooner
   * (`checkBindingsLightly`), to compare the two.
   */
  threeBindingChecks?: boolean;
  /**
   * False: the scenes are drawn with one sample a pixel in place of four (no MSAA), to measure
   * what the samples cost. WebGPU has no count between the two. The post pipeline's scene target
   * and the layers that read the scene's depth take the renderer's samples when they are made.
   */
  antialias?: boolean;
}

/** Why the engine could not start: no WebGPU, or the renderer fell back to WebGL 2. */
export interface EngineFailure {
  problem: string;
}

/** `openWorld`'s options as the engine fills them: its GPU, the settle kernel and its scenes. */
export interface EngineOpenOptions extends Omit<
  OpenWorldOptions,
  'gpu' | 'settle' | 'show' | 'store' | 'worldgen' | 'resolution' | 'globalResolution'
> {
  /** The coarse pass's resolution (`COARSE_RESOLUTION` by default). */
  resolution?: number;
  /** The global pass's resolution (`DEFAULT_GLOBAL_RESOLUTION` by default). */
  globalResolution?: number;
  /** The world cache (the engine's own by default). */
  store?: WorldStore;
  /** The worldgen worker's client (the engine's own by default). */
  worldgen?: WorldgenClient;
  /** After the world is shown in the view and the map, inside the build's scenes stage. */
  shown?: (world: OpenedWorld, shown: ShownWorld) => void;
  /** Each part of the scenes stage as it starts, by name (`showWorld`). */
  onPart?: (part: string) => void;
}

const pixelRatioOf = (p: EngineProfile) =>
  Math.min(window.devicePixelRatio, p.budgets.memory.pixelRatioMax);

export class Engine {
  /** Whether WebGPU is usable here: the adapter and the limits to ask for, or why not. */
  static probe(): Promise<{ adapter: GPUAdapter; limits: RequiredLimits } | EngineFailure> {
    return probeWebGpu();
  }

  /**
   * The renderer on the adapter's device, with its canvas in `container`, after the backend
   * check: a renderer that fell back to WebGL 2 is disposed and the failure returned (Rule 7).
   * Reversed depth: the observer camera needs a near plane under a meter with the horizon
   * thousands of kilometers away.
   */
  static async create(options: EngineOptions): Promise<Engine | EngineFailure> {
    const device = await requestRendererDevice(options.adapter, options.limits);
    // A lost device (driver reset, GPU process crash, out of memory) otherwise shows only as
    // the next readback's AbortError; log the reason the browser gives.
    void device.lost.then((info) => {
      console.error(`WebGPU device lost (${info.reason}): ${info.message || 'no message'}`);
      options.onDeviceLost?.(info);
    });
    const watch = new GpuWatch(device);
    const profile = options.profile ?? GROUND_PROFILE;
    const renderer = new WebGPURenderer({
      antialias: options.antialias ?? true,
      device,
      reversedDepthBuffer: true,
      trackTimestamp: options.trackTimestamp ?? false,
    });
    renderer.setPixelRatio(pixelRatioOf(profile));
    options.container.appendChild(renderer.domElement);
    await renderer.init();
    if (!isOnWebGpuBackend(renderer)) {
      renderer.dispose();
      renderer.domElement.remove();
      return { problem: 'The renderer could not start a WebGPU device and fell back to WebGL 2.' };
    }
    if (!options.splitUniformWrites) writeUniformsOnce(renderer);
    if (!options.threeBindingChecks) checkBindingsLightly(renderer);
    if (profile.budgets.memory.pipelinesBeside)
      DrawingPipelines.on(renderer).first = ['ground', 'ground depth', 'canopy shell'];
    return new Engine(renderer, options.adapter, profile, watch);
  }

  /** The planet's radius (m). */
  readonly radius = DEFAULT_PLANET_PARAMS.radius;
  /** The weather model's grid, which the coarse climate and the world's mean ground fill. */
  readonly weatherGrid = new WeatherGrid();
  /** The cube grid of the view's and the map's globes (`createView`); a coarse world of another resolution replaces it. */
  grid!: CubeGrid;
  private viewScene: WorldScene | null = null;
  private mapScene: WorldMapScene | null = null;
  private gpuContext: GpuContext | null = null;
  /**
   * What lays the trails up the peaks near the player and shows them (WP-2.124a); null with no
   * world open, or one that lays none (`switches.trails`).
   */
  trailFollower: TrailFollower | null = null;
  /**
   * Covers the view while the paths of a new place are laid, with a line that says so, and takes the
   * cover off (null). A host may put its own in place of the engine's plain one.
   */
  onCover: (line: string | null) => void = (line) => {
    if (line === null) {
      this.cover?.remove();
      this.cover = null;
      return;
    }
    if (!this.cover) {
      this.cover = document.createElement('div');
      this.cover.className = 'wg-cover';
      this.cover.style.cssText =
        'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
        'background:#1c2126;color:#e8e2d4;font:16px/1.4 system-ui,sans-serif;pointer-events:none';
      this.renderer.domElement.after(this.cover);
    }
    this.cover.textContent = line;
  };
  private cover: HTMLElement | null = null;
  private ownStore: WorldStore | null = null;
  private ownWorldgen: WorldgenClient | null = null;

  private constructor(
    readonly renderer: WebGPURenderer,
    readonly adapter: GPUAdapter,
    /** The profile the view and the map take their budgets from unless `createView` names one. */
    readonly profile: EngineProfile,
    /** What keeps the GPU from answering: the pipelines asked of it, and a question a second. */
    readonly watch: GpuWatch,
  ) {}

  /** Physical pixels per CSS pixel at full scale: the screen's, up to the profile's most. */
  get pixelRatio(): number {
    return pixelRatioOf(this.profile);
  }

  /** The world view (`createView`). */
  get view(): WorldScene {
    if (!this.viewScene) throw new Error('Engine: createView() first');
    return this.viewScene;
  }

  /** The world map (`createMap`). */
  get map(): WorldMapScene {
    if (!this.mapScene) throw new Error('Engine: createMap() first');
    return this.mapScene;
  }

  /** The free camera of the world view: `place(spot, heading, pitch, height)`, `setPose`. */
  get camera(): ObserverCamera {
    return this.view.observer;
  }

  /** The raw GPU context the generation's kernels run on (the renderer's device). */
  get gpu(): GpuContext {
    this.gpuContext ??= new GpuContext(rendererDevice(this.renderer));
    return this.gpuContext;
  }

  /**
   * Builds the world view on the grid of `resolution` cells a face (the coarse pass's by
   * default). Module-wide switches the scene reads as it builds its shaders (the saga study's,
   * the benchmark's trials) are set before. `profile` sets the view's budgets and layers (the
   * ground profile by default, WP-2.138); its layers switch at run time through
   * `view.settings.layers`.
   */
  createView(
    options: { resolution?: number; input?: boolean; profile?: EngineProfile } = {},
  ): WorldScene {
    this.grid = new CubeGrid(options.resolution ?? COARSE_RESOLUTION);
    this.viewScene = new WorldScene(this.renderer, {
      radius: this.radius,
      grid: this.grid,
      input: options.input ?? false,
      profile: options.profile ?? this.profile,
    });
    this.viewScene.shadows.besides = true;
    return this.viewScene;
  }

  /** Builds the world map on the view's grid, its weather the view's cloud field. */
  createMap(options: { input?: boolean } = {}): WorldMapScene {
    this.mapScene = new WorldMapScene(this.renderer, {
      radius: this.radius,
      grid: this.grid,
      input: options.input ?? false,
      weather: this.view.clouds,
      memory: this.view.profile.budgets.memory,
    });
    return this.mapScene;
  }

  /**
   * Shows a coarse world in the view's and the map's globes (and the view's climate), a new grid
   * where its resolution differs; the weather's field emptied and the atmosphere reset.
   */
  showCoarse(world: World, seed: WorldSeed, resolution: number): void {
    const view = this.view;
    const map = this.map;
    if (this.grid.n !== resolution) {
      this.grid = new CubeGrid(resolution);
      view.globe.setGrid(this.grid);
      map.setGrid(this.grid);
    }
    view.globe.setFaceSeed(seed);
    view.globe.setWorld(world);
    map.setFaceSeed(seed);
    map.setWorld(world);
    view.climate.setWorld(world);
  }

  /**
   * The host draws something else on the engine's GPU while it draws neither the view nor the map
   * (a character creator): what the engine makes beside its frames rests with them, or the other
   * picture waits behind it. The first frame after it is set back goes on.
   */
  get resting(): boolean {
    return this.view.resting;
  }
  set resting(on: boolean) {
    this.view.resting = on;
    if (on) this.trailFollower?.rest();
  }

  /**
   * Has the largest kernels of a world compiled beside whatever else goes on, before one is opened
   * (`warmWorldKernels`): some drivers take ten seconds and more for each. `fresh` adds those only a
   * world that is not stored needs. Not on a phone, which has no memory for it beside a world.
   */
  warmKernels(
    world: Pick<EngineOpenOptions, 'params' | 'resolution' | 'globalResolution' | 'switches'>,
    fresh = false,
  ): Promise<void> {
    const { params, resolution, globalResolution, switches } = world;
    return warmWorldKernels(
      this.gpu,
      {
        params,
        resolution: resolution ?? COARSE_RESOLUTION,
        globalResolution: globalResolution ?? DEFAULT_GLOBAL_RESOLUTION,
      },
      { fresh, switches },
    );
  }

  /**
   * Opens a world (`openWorld`) on the engine's GPU, with the settle kernel, and shows it in the
   * view and the map (`showWorld`) as its build's scenes stage; the coarse world is shown as soon
   * as it exists, unless the host shows it itself (`onCoarse`). Null when cancelled.
   */
  async openWorld(options: EngineOpenOptions): Promise<OpenedWorld | null> {
    const resolution = options.resolution ?? COARSE_RESOLUTION;
    this.trailFollower?.dispose();
    this.trailFollower = null;
    const { watch } = this;
    watch.closed();
    const { onTimings, switches, params } = options;
    // Before the first tree is placed: every tree then has its shape.
    if ((switches?.grownTrees ?? true) && this.view.profile.budgets.memory.grownTrees)
      this.view.forest.grow(loadTrees(), this.renderer);
    const ahead = drawAhead(this.view, {
      radius: params.radius,
      forms: switches?.bigForms ?? true,
    });
    let done: Parameters<NonNullable<typeof options.onDone>>[0] | null = null;
    const opening = openWorld({
      ...options,
      onDone: (d) => (done = d),
      // What the GPU was asked for is told as it stands when the report is read.
      onTimings:
        onTimings &&
        ((r) =>
          onTimings({
            title: r.title,
            phases: r.phases,
            get text() {
              return `${r.text}\n\n${watch.report()}`;
            },
          })),
      resolution,
      globalResolution: options.globalResolution ?? DEFAULT_GLOBAL_RESOLUTION,
      gpu: this.gpu,
      store: options.store ?? (this.ownStore ??= new WorldStore(indexedDB)),
      worldgen: options.worldgen ?? (this.ownWorldgen ??= new WorldgenClient()),
      settle: settleBanks,
      // The follower below lays them and shows them.
      latePaths: options.latePaths ?? true,
      onCoarse:
        options.onCoarse ??
        ((world) => {
          this.showCoarse(world, options.params.seed, resolution);
          this.view.resetAtmosphere();
        }),
      show: (world, part) => {
        if (options.switches)
          this.view.cities.earthen = options.switches.earthen ?? this.view.cities.earthen;
        const shown = showWorld(this.view, this.map, world, this.weatherGrid, (name) => {
          options.onPart?.(name);
          part(name);
        });
        part('trails up the peaks');
        if (world.trails || world.paths)
          this.trailFollower = new TrailFollower(this.view, this.map, world.trails, {
            radius: world.params.radius,
            behindWalk: this.view.profile.budgets.memory.trailWorkers,
            onMap: options.switches?.alignWorkers ?? alignPoolSize(),
            paths: world.paths,
            cover: (line) => this.onCover(line),
          });
        part("the game's own");
        options.shown?.(world, shown);
      },
    });
    // The terrain's kernels behind the build's own, which it has just asked for. A phone compiles
    // them once the world is made, when there is room.
    if ((switches?.alignWorkers ?? alignPoolSize()) > 2)
      this.view.terrain.warm(this.gpu, {
        n: Math.max(options.globalResolution ?? DEFAULT_GLOBAL_RESOLUTION, resolution),
        radius: params.radius,
        reliefScale: params.reliefScale,
        forms: switches?.bigForms ?? true,
      });
    let opened: OpenedWorld | null;
    try {
      opened = await opening;
      if (opened) {
        const t0 = performance.now();
        await firstPicture(this.view, this.mapScene, options.cancelled);
        if (done) {
          const { fromCache, ms } = done as { fromCache: boolean; ms: number };
          options.onDone?.({ fromCache, ms: ms + performance.now() - t0 });
        }
        watch.opened();
      }
    } finally {
      ahead.end();
    }
    // The trails of earlier visits are there with the first frame.
    await (this.trailFollower as TrailFollower | null)?.ready;
    return opened;
  }

  /**
   * Lays old ways on the open world (P-079, WP-3.8b): roads nobody keeps up, by the places they led
   * through. `host` says where what stands at their ends came to stand and what is left of each
   * piece. They come into the view as the paths do, and what stands along them as the host's sites.
   */
  async setOldWays(world: OpenedWorld, ways: readonly OldWay[], host: OldWayHost): Promise<void> {
    const follower = this.trailFollower;
    if (!world.oldWays || !follower) return;
    const laid = await world.oldWays(ways, (key, toward) => host.endAt(key, toward));
    // Another world may have been opened meanwhile.
    if (this.trailFollower !== follower) return laid.paths.dispose();
    follower.setOldWays({
      paths: laid.paths,
      lines: (part) =>
        dressOldWays(
          part,
          laid.pieces,
          host,
          (sites) => this.view.sites.addSites(sites),
          world.paths?.inView ?? (world.alignments ? [world.alignments] : []),
        ),
    });
  }

  /** Runs `frame` every animation frame (the renderer's loop). */
  start(frame: (now: number) => void): Promise<void> {
    return this.renderer.setAnimationLoop(frame);
  }

  /** Stops the render loop. */
  stop(): void {
    void this.renderer.setAnimationLoop(null);
  }

  /** Ends the engine's own worker and closes its own world cache. */
  dispose(): void {
    this.stop();
    this.trailFollower?.dispose();
    this.ownWorldgen?.dispose();
    this.ownStore?.close();
  }
}
