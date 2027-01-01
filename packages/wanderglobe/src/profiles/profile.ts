/**
 * Engine profiles (P-049, Section 9; D-784, D-794; WP-2.138): a profile names the kind of viewer
 * the engine serves and sets which domain modules run, the runtime budgets, the ground detail's
 * layers and a few defaults. It never sets what the world is: no stage of the generator reads a
 * profile, and `core` and `world` never import this entry (lint). A profile changes when and how
 * much is computed, never what.
 *
 * Renderer-free data: the renderer reads it (`WorldScene`'s `profile` option and
 * `settings.layers`), and a game may define its own from the published ones (`defineProfile`).
 */
import type { LayerPatch, ProfileLayers } from './layers';
import type { ModuleId } from './registry';

/** The terrain selection's options a profile sets (`LodOptions` but the tests' `cull`). */
export interface LodBudget {
  /** Screen-space error a tile may show before it splits (px). */
  readonly sseThreshold: number;
  /** The selection's deepest level. */
  readonly maxLevel: number;
  /** Relief per meter of vertex spacing, before exaggeration (a typical steep slope). */
  readonly reliefPerSpacing: number;
  /** How much of a node's error from its data counts (D-094, D-144). */
  readonly dataErrorScale: number;
  /** The geomorph's band in levels. */
  readonly morphRange: number;
}

/** Where the terrain loads ahead of the camera. */
export interface PrefetchBudget {
  /** The bubble of coarse tiles promoted round the eye's ground point (m; 0: none). */
  readonly bubble: number;
  /** The bubble's tile level. */
  readonly bubbleLevel: number;
  /** How far ahead along the camera's velocity the selection looks (s). */
  readonly aheadSeconds: number;
}

/**
 * What the engine reserves whatever it draws (WP-2.153): the pools and targets a device with
 * little memory pays for before the first frame. A smaller terrain pool draws coarser ground
 * where the cut outgrows it, never a hole: a tile without a slot is drawn by its parent.
 */
export interface MemoryBudget {
  /** The most physical pixels per CSS pixel the canvas and its frame targets have. */
  readonly pixelRatioMax: number;
  /** Tiles in the shared grid's pool, 203 KB each. */
  readonly terrainSlots: number;
  /**
   * Whether the terrain's selection coarsens where its cut outgrows the pool (`fitSelection`).
   * False where the pool is larger than any cut.
   */
  readonly terrainYields: boolean;
  /** Baked tiles' pages on the GPU, 152 KB each with their strata. */
  readonly terrainPages: number;
  /** Tiles whose full samples stay on the GPU for the detail kernel, 1.1 MB each. */
  readonly terrainSamples: number;
  /** The object shadow map's texels a side. */
  readonly objectShadowTexels: number;
  /**
   * Texels a side of the earthen houses' surface textures, five of them, 512 at most; under 512
   * they are drawn without relief and with fewer reads.
   */
  readonly earthTexels: number;
  /** The map's tile data (MiB), on the CPU. */
  readonly mapDataMiB: number;
  /** The map's tile meshes (MiB), on the GPU and once more on the CPU. */
  readonly mapMeshMiB: number;
  /** The map's town texture: texels a side of each cube face. */
  readonly mapTownTexels: number;
  /**
   * The most workers that align roads and trace seams at once while a world is built, each with
   * copies of its links' tiles (up to 14 MB a link, two links a worker). The roads are the same
   * whatever their number. A host passes it to `openWorld` (`switches.alignWorkers`).
   */
  readonly buildWorkers: number;
  /**
   * Whether the world map's cities are planned as a world opens, to draw them from their blocks.
   * A city grown takes some 200 MiB for a moment; without it the map has a city's outline until
   * the camera has been near.
   */
  readonly mapCitiesAhead: boolean;
  /**
   * Seconds without work after which the settlement planner's worker is ended, its memory with it;
   * the next settlement starts another. Infinity keeps it.
   */
  readonly plannerRest: number;
  /**
   * The workers that lay the trails up the peaks near the player while the view is drawn
   * (WP-2.124a), each with its copies of a trail's tiles. With none, trails are laid only while the
   * map is drawn, by one.
   */
  readonly trailWorkers: number;
  /**
   * Whether drawing pipelines are compiled beside the page, several at once, and those of every
   * world as the first one loads (`DrawingPipelines`). Without it each is compiled where it is first
   * drawn, one after the other, and the picture waits: a phone's browser ended a page that asked for
   * many at once.
   */
  readonly pipelinesBeside: boolean;
  /**
   * Whether the grown trees are drawn unless a host asks for the simple ones (`?trees=simple`, WP-2.248c): their
   * impostors, leaves and forms take some 100 MB with every kind and shape.
   */
  readonly grownTrees: boolean;
}

/** A profile's runtime budgets: how much the engine computes, and how far. */
export interface EngineBudgets {
  /** The lowest the observer's eye goes over the ground (m). */
  readonly eyeHeightFloor: number;
  /** The terrain selection. */
  readonly lod: LodBudget;
  /** The finest level the render detail's octaves reach (D-175). */
  readonly renderDetailLevel: number;
  /** Tile memory for the terrain's data and meshes (MiB). */
  readonly tileMemoryMiB: number;
  /** The pools and targets reserved whatever is drawn. */
  readonly memory: MemoryBudget;
  /** The world view's main-thread build budget per frame, shared by its layers (ms; D-094). */
  readonly buildBudgetMs: number;
  /** The terrain's weight in the shared build budget, beside the layers' shares. */
  readonly terrainShare: number;
  /**
   * How far from the eye corners and the feet of walls are darkened by what stands round them (m;
   * `render/world/post/occlusion.ts`, WP-2.258); 0 leaves the two passes out.
   */
  readonly occlusionRange: number;
  /** Loading ahead of the camera. */
  readonly prefetch: PrefetchBudget;
  /**
   * The quality governor's steps down from full quality, in the order it takes them: each names
   * what gives way (`volumetrics` one level of the clouds' quality, `particles` half the rain
   * and snow).
   */
  readonly governor: readonly GovernorStep[];
}

/** A step the quality governor takes down (`src/dev/atmosphereSettings.ts` maps it). */
export type GovernorStep = 'volumetrics' | 'particles';

/** A profile's defaults: the camera's rig and its eye. */
export interface ProfileDefaults {
  /** The camera the view starts with. */
  readonly camera: 'chase' | 'observer';
  /** The eye's height over the ground at the start (m). */
  readonly eyeHeight: number;
}

/** An engine profile: an id, its modules, its budgets, its layers and its defaults. */
export interface EngineProfile {
  /** The profile's name (`ground`, or a game's own). */
  readonly id: string;
  /** The domain modules that run (the shared core always does). */
  readonly modules: readonly ModuleId[];
  readonly budgets: EngineBudgets;
  /** The ground detail, every layer named (`LAYER_NAMES`). */
  readonly layers: ProfileLayers;
  readonly defaults: ProfileDefaults;
}

/** A change to a profile: any field, the budgets and the layers by part. */
export interface ProfilePatch {
  readonly modules?: readonly ModuleId[];
  readonly budgets?: Partial<
    Omit<EngineBudgets, 'lod' | 'memory' | 'prefetch'> & {
      lod: Partial<LodBudget>;
      memory: Partial<MemoryBudget>;
      prefetch: Partial<PrefetchBudget>;
    }
  >;
  readonly layers?: LayerPatch;
  readonly defaults?: Partial<ProfileDefaults>;
}

function freezeDeep<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    for (const v of Object.values(o)) freezeDeep(v);
    Object.freeze(o);
  }
  return o;
}

/**
 * A profile of a game's own, from a published one and a change: `defineProfile(GROUND_PROFILE,
 * 'mounted', { budgets: { prefetch: { aheadSeconds: 6 } } })`. The result is frozen; the base is
 * left as it is.
 */
export function defineProfile(
  base: EngineProfile,
  id: string,
  patch: ProfilePatch = {},
): EngineProfile {
  const b = patch.budgets ?? {};
  const layers = { ...base.layers } as Record<string, unknown>;
  for (const [name, change] of Object.entries(patch.layers ?? {})) {
    const was = base.layers[name as keyof ProfileLayers];
    if (!was) throw new RangeError(`defineProfile: no layer named "${name}"`);
    layers[name] = { ...was, ...change };
  }
  return freezeDeep({
    id,
    modules: [...(patch.modules ?? base.modules)],
    budgets: {
      ...base.budgets,
      ...b,
      lod: { ...base.budgets.lod, ...b.lod },
      memory: { ...base.budgets.memory, ...b.memory },
      prefetch: { ...base.budgets.prefetch, ...b.prefetch },
      governor: [...(b.governor ?? base.budgets.governor)],
    },
    layers: layers as unknown as ProfileLayers,
    defaults: { ...base.defaults, ...patch.defaults },
  });
}

/** @internal Freezes a published profile. */
export function publishProfile(p: EngineProfile): EngineProfile {
  return freezeDeep(p);
}
