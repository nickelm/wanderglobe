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
import { DEFAULT_LOD } from '../common/terrain/quadtree';
import { DEFAULT_TILE_MEMORY_MIB } from '../common/terrain/terrainBudget';
import { FOREST_TIERS } from './forest/impostorMaterial';
import { CROWN_SPACING, OPEN_SPACING } from './forest/forestLayer';

/** The scene's parts the settings reach. */
interface SettingsHost {
  readonly terrain: { readonly land: { readonly forestFloor: { value: number } } };
  readonly objectShadows: ObjectShadow;
}

export class WorldSceneSettings {
  constructor(private readonly host: SettingsHost) {}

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
 * The world view's starting budgets and ranges, for a panel's defaults (WP-2.136; WP-2.138
 * gathers them into the ground profile): the selection's error threshold (px), the tile memory
 * (MiB), the tree meshes' and impostors' ranges (m) and the forest's spacings (m). Read when
 * called, as the constants stand.
 */
export function worldSceneDefaults(): {
  sseThreshold: number;
  tileMemoryMiB: number;
  treeRange: number;
  impostorRange: number;
  crownSpacing: number;
  openSpacing: number;
} {
  return {
    sseThreshold: DEFAULT_LOD.sseThreshold,
    tileMemoryMiB: DEFAULT_TILE_MEMORY_MIB,
    treeRange: FOREST_TIERS.meshRange,
    impostorRange: FOREST_TIERS.impostorRange,
    crownSpacing: CROWN_SPACING,
    openSpacing: OPEN_SPACING,
  };
}
