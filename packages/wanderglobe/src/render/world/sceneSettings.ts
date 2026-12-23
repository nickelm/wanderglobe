/**
 * The world view's switches that reach past its layers into the kernels and the shared
 * materials (WP-2.136, P-049 Section 1): `WorldScene.settings`. Each was a module's setter the
 * app's shell called itself (`?vegetation=`, `?paintCover=`, `?paintObjects=`, `?growth=`,
 * `?softForms=`, `?shadows=`, `?detailLevel=`, `?lists=old`) and the debug panel tweaked; the
 * values and their effect are those setters', unchanged. Most are shared by every scene of the
 * page (the materials' uniforms are module-wide), as they were.
 */
import { FOREST_PAINT, FOREST_PAINT_PARTS, setForestPaint } from './forest/forestPaint';
import type { ForestPaintPart } from './forest/forestPaint';
import { coverPaintParts, setCoverPaint } from './ground/coverPaint';
import type { CoverPaintPart } from './ground/coverPaint';
import {
  OBJECT_PAINT,
  OBJECT_PAINT_PARTS,
  setObjectPaint,
  setTunnelGrowth,
  TUNNEL_GROWTH,
} from '../common/models/materialPaint';
import type { ObjectPaintPart } from '../common/models/materialPaint';
import { setSoftForms, SOFT_FORMS } from '../common/models/softForms';
import { setObjectShadows } from './lighting/objectShadow';
import type { ObjectShadow } from './lighting/objectShadow';
import { RENDER_DETAIL } from '../common/terrain/tileMesh';
import { SEGMENT_LIST_LEVELS } from '../common/water/riverTables';
import { GROUND_PROFILE } from '../../profiles/ground';
import type { EngineProfile } from '../../profiles/profile';
import { CROWN_SPACING, OPEN_SPACING } from './forest/forestLayer';
import type { SceneLayers } from './sceneLayers';
import { FINE_SCALE_ONE } from '../../world/fineRelief';
import type { FineRelief, FineScales } from '../../world/fineRelief';

/** The scene's parts the settings reach. */
interface SettingsHost {
  readonly terrain: {
    readonly land: { readonly forestFloor: { value: number } };
    scaleFineRelief(s: Partial<FineScales>): boolean;
    readonly currentWorld: { readonly fineRelief?: FineRelief } | null;
  };
  readonly objectShadows: ObjectShadow;
}

export class WorldSceneSettings {
  private sceneLayers: SceneLayers | null = null;

  constructor(private readonly host: SettingsHost) {}

  /**
   * The ground detail's layers (WP-2.138, D-814): `layers.grass.enabled = false`,
   * `layers.trees.range = [0, 150]`, `layers.apply(profile.layers)`, `layers.off('cover,grass')`.
   * Read from the scene's profile at first; the benchmark's `?benchOff=`, the app's URL switches
   * and the debug panel write the same object.
   */
  get layers(): SceneLayers {
    if (!this.sceneLayers) throw new Error('WorldSceneSettings: the scene has no layers yet');
    return this.sceneLayers;
  }

  /** @internal The scene hands its layers over once it has built them. */
  attachLayers(layers: SceneLayers): void {
    this.sceneLayers = layers;
  }

  /** The forest's paint (WP-2.54a): the parts on (bark, leaves, light, floor); true all, false none. */
  get forestPaint(): ForestPaintPart[] {
    return FOREST_PAINT_PARTS.filter((p) =>
      p === 'floor' ? this.host.terrain.land.forestFloor.value > 0.5 : FOREST_PAINT[p].value > 0.5,
    );
  }
  set forestPaint(on: boolean | readonly ForestPaintPart[]) {
    setForestPaint(this.host.terrain.land.forestFloor, on);
  }

  /** The ground cover's paint (WP-2.54b): roots, up, bushes, more, rocks, wood, water. */
  get coverPaint(): CoverPaintPart[] {
    return coverPaintParts();
  }
  set coverPaint(on: boolean | readonly CoverPaintPart[]) {
    setCoverPaint(on);
  }

  /** The built world's material textures (WP-2.55a). */
  get objectPaint(): ObjectPaintPart[] {
    return OBJECT_PAINT_PARTS.filter((p) => OBJECT_PAINT[p].value > 0.5);
  }
  set objectPaint(on: boolean | readonly ObjectPaintPart[]) {
    setObjectPaint(on);
  }

  /** The tunnels' lichen and moss (WP-2.54b). */
  get tunnelGrowth(): boolean {
    return TUNNEL_GROWTH.value > 0.5;
  }
  set tunnelGrowth(on: boolean) {
    setTunnelGrowth(on);
  }

  /** The objects' soft forms (WP-2.55b); off draws their flat facets and per-face colors. */
  get softForms(): boolean {
    return SOFT_FORMS.value > 0.5;
  }
  set softForms(on: boolean) {
    setSoftForms(on);
  }

  /**
   * The objects' shadows (WP-2.78), as the URL gives them: `off`, `on`, or the kinds that cast
   * (trees, buildings, cover, walker). Throws a RangeError on a kind it does not know.
   */
  set objectShadows(spec: string | null) {
    setObjectShadows(this.host.objectShadows, spec);
  }

  /**
   * The fine relief's scales (WP-2.15a, D-895; `?fineScale=`): the whole band's and each kind's,
   * 0 to 3, 1 as tuned; a set of some leaves the others. They scale the world's ground, drawn or
   * walked on; the meshes and all that stands on them build again.
   */
  get fineScales(): FineScales {
    return this.host.terrain.currentWorld?.fineRelief?.scales ?? FINE_SCALE_ONE;
  }
  set fineScales(s: Partial<FineScales>) {
    if (this.host.terrain.scaleFineRelief(s)) this.sceneLayers?.regrow();
  }

  /** The finest level the render detail's octaves reach (D-175; 9 by default, 12 down to 6 m). */
  get renderDetailLevel(): number {
    return RENDER_DETAIL.finestLevel;
  }
  set renderDetailLevel(level: number) {
    RENDER_DETAIL.finestLevel = level;
  }

  /**
   * The river and road lists' levels: `current` (WP-2.11b's several levels) or `old` (the single
   * levels of before, for bisecting); set before the world loads.
   */
  get segmentLists(): 'current' | 'old' {
    return SEGMENT_LIST_LEVELS.fine.length === 1 && SEGMENT_LIST_LEVELS.fine[0] === 6
      ? 'old'
      : 'current';
  }
  set segmentLists(v: 'current' | 'old') {
    if (v === 'old') {
      SEGMENT_LIST_LEVELS.fine = [6];
      SEGMENT_LIST_LEVELS.coarse = [3];
    } else {
      SEGMENT_LIST_LEVELS.fine = [6, 7, 8];
      SEGMENT_LIST_LEVELS.coarse = [3, 4, 5];
    }
  }
}

/**
 * The world view's starting budgets and ranges, for a panel's defaults (WP-2.136), from a profile
 * (WP-2.138; the ground profile by default): the selection's error threshold (px), the tile
 * memory (MiB), the build budget (ms), the tree meshes', impostors' and canopy shell's ranges (m)
 * and the forest's spacings (m).
 */
export function worldSceneDefaults(profile: EngineProfile = GROUND_PROFILE): {
  sseThreshold: number;
  tileMemoryMiB: number;
  buildBudgetMs: number;
  treeRange: number;
  impostorRange: number;
  canopyRange: number;
  crownSpacing: number;
  openSpacing: number;
} {
  const b = profile.budgets;
  const l = profile.layers;
  return {
    sseThreshold: b.lod.sseThreshold,
    tileMemoryMiB: b.tileMemoryMiB,
    buildBudgetMs: b.buildBudgetMs,
    treeRange: l.trees.range[1],
    impostorRange: l.impostors.range[1],
    canopyRange: l.canopy.range[1],
    crownSpacing: CROWN_SPACING,
    openSpacing: OPEN_SPACING,
  };
}
