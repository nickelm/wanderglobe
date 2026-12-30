/**
 * The world view's obstacle records (WP-2.119): an `ObstacleField` over what its layers have
 * placed — the forest's trees, the cover's rocks, the bridge layer's structures, the cities'
 * plans and the tunnel mouths' kerbs — so a body meets what is drawn and nothing is placed twice. A layer
 * switched off gives nothing; nor does any while the terrain is drawn exaggerated.
 */
import { MAX_TILE_LEVEL } from '../../core/tiles';
import type { TerrainEdits } from '../../world/edits';
import { tunnelRecords } from '../../world/networks/tunnels';
import type { Alignments } from '../../world/networks/alignments';
import {
  coverSource,
  kerbSolids,
  ObstacleField,
  structureSource,
  townSource,
  treeSource,
} from '../../world/obstacles';
import type { ObstacleSource, StructureItem } from '../../world/obstacles';
import type { CityLayer } from './city/cityLayer';
import type { ForestLayer } from './forest/forestLayer';
import { COVER_FLOATS } from './ground/groundCoverLayer';
import type { GroundCoverLayer } from './ground/groundCoverLayer';
import type { BridgeLayer } from './infra/bridgeLayer';
import type { SiteLayer } from './sites/siteLayer';
import { finestGround } from './terrain/finestGround';
import type { FinestGround } from './terrain/finestGround';
import type { TerrainRenderer } from './terrain/terrainRenderer';

const NONE: readonly StructureItem[] = [];

/** The layers the records follow; `WorldScene` is one. */
interface ObstacleLayers {
  readonly terrain: TerrainRenderer;
  readonly forest: ForestLayer;
  readonly groundCover: GroundCoverLayer;
  readonly forestFloor: GroundCoverLayer;
  readonly cities: CityLayer;
  readonly bridges: BridgeLayer;
  readonly sites: SiteLayer;
}

/** The ground before there is a world. */
const NO_GROUND = () => null;

export class SceneObstacles {
  readonly field: ObstacleField;
  private world: unknown = null;
  private edits: TerrainEdits | null = null;
  private version = 0;
  /** The operators the edits' stack held then. */
  private operators = 0;
  private relief = true;
  /** The ground under the towns, its tiles kept from block to block. */
  private drawn: FinestGround | null = null;
  private items: readonly StructureItem[] | null = null;
  private stones: readonly StructureItem[] = NONE;
  private roads: Alignments | null = null;
  private structures: ObstacleSource;

  constructor(
    private readonly layers: ObstacleLayers,
    private readonly radius: number,
  ) {
    const { terrain, forest, groundCover, forestFloor, cities } = layers;
    this.structures = structureSource([], radius);
    this.field = new ObstacleField({
      radius,
      sources: [
        // The structures first: a deck underfoot matters more than a tree.
        {
          version: () => this.structures,
          build: (b, put) => this.structures.build(b, put),
        },
        townSource(
          (d, reach) => cities.townsNear(d, reach),
          () => (this.drawn ??= finestGround(terrain))?.ground ?? NO_GROUND,
          radius,
        ),
        treeSource((t, i, j) => forest.placed(t, i, j)),
        coverSource((t, i, j) => groundCover.placed(t, i, j), COVER_FLOATS),
        coverSource((t, i, j) => forestFloor.placed(t, i, j), COVER_FLOATS),
      ],
    });
  }

  /** Once a frame, after the layers have placed theirs. */
  update(): void {
    const { terrain, bridges, sites } = this.layers;
    const world = terrain.currentWorld;
    const edits = terrain.meshOptions()?.edits ?? null;
    const version = edits?.version ?? 0;
    const relief = terrain.drawFineRelief;
    // The layers stand their things on the ground as drawn: again with the fine relief or without.
    // A settlement's ground joins the edits when its plan arrives (P-065).
    const other = world !== this.world || edits !== this.edits || relief !== this.relief;
    if (other || version !== this.version) {
      // Only the blocks that ground reaches are another's: the rest keep their records.
      const { operators } = this;
      if (other || !edits) this.field.clear();
      else this.field.renew((k) => edits.stack.reachedSince(k, operators, MAX_TILE_LEVEL));
      this.world = world;
      this.relief = relief;
      this.edits = edits;
      this.version = version;
      this.operators = edits?.stack.operatorCount ?? 0;
      this.items = null;
      this.drawn = null;
    }
    this.field.enabled = terrain.exaggerationUniform.value === 1;
    const items = bridges.enabled ? bridges.obstacles() : NONE;
    const stones = sites.enabled ? sites.obstacles() : NONE;
    if (items !== this.items || stones !== this.stones || bridges.roads !== this.roads) {
      this.items = items;
      this.stones = stones;
      this.roads = bridges.roads;
      this.structures = structureSource([...items, ...stones, ...this.kerbs()], this.radius);
    }
    this.field.update();
  }

  /** The kerbs of the tunnel mouths' paving. */
  private kerbs(): StructureItem[] {
    if (!this.roads) return [];
    return tunnelRecords(this.roads).map((t) => ({
      center: t.center,
      // The cuttings run on before the portals.
      reach: t.length / 2 + Math.max(...t.approaches.map((a) => a?.d.at(-1) ?? 0)) + 20,
      solids: (put) => {
        kerbSolids(t, this.radius, put);
        return true;
      },
    }));
  }
}
