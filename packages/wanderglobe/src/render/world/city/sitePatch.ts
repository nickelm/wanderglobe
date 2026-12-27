/**
 * The ground patches of the settlements in reach, read from the terrain's own data tiles between
 * frames (P-065, D-1172): the planner's worker gets the ground that is drawn, and nothing is
 * synthesized twice. One settlement at a time: ask every frame until the patch comes.
 *
 * `PatchFiller` (world/settlements/grown/groundPatch.ts) does the reading, the same one the
 * tools use, so a town is planned on the same numbers in the app and in a tool. The world's
 * edits are read without any settlement's operators, so it does not matter which came before.
 */
import { tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import type { TileData } from '../../../world/gpu/tileSynth';
import { PatchFiller, patchAreaOf, patchTiles } from '../../../world/settlements/grown/groundPatch';
import type { GroundPatch } from '../../../world/settlements/grown/types';
import type { SettlementInput } from '../../../world/settlements/types';
import type { DrawnTiles } from '../terrain/drawnGround';

/** What the sampler reads of the terrain; `TerrainRenderer` is one. */
export type PatchTerrain = Pick<DrawnTiles, 'currentWorld' | 'dataTile' | 'requestDataTile'>;

/** What a patch is asked for by: a settlement's input, or as much of it. */
export type PatchSite = Pick<SettlementInput, 'key' | 'center' | 'tier' | 'outline'> &
  Partial<Pick<SettlementInput, 'port' | 'piles'>>;

interface Job {
  key: string;
  world: DrawnTiles['currentWorld'];
  tiles: TileKey[];
  /** The tiles come so far, held here: the terrain may let its own go in the meantime. */
  held: Map<string, TileData>;
  filler: PatchFiller;
}

export class SitePatchSampler {
  private job: Job | null = null;

  constructor(private readonly terrain: PatchTerrain) {}

  /** The settlement under way, and how much of its patch is read (0..1). */
  get progress(): { key: string; share: number } | null {
    return this.job && { key: this.job.key, share: this.job.filler.progress };
  }

  /**
   * Goes on with a settlement's patch for at most `budgetMs`: asks the terrain for the level-6
   * tiles it lacks (at `priority`, in its screen-space errors' pixels), and reads once they are
   * all there. The patch when it is whole, else null. Another settlement's key drops the one
   * under way, and so does another world. Ground up to `highWater` (m) counts as water.
   */
  sample(site: PatchSite, budgetMs: number, priority: number, highWater = 0): GroundPatch | null {
    const world = this.terrain.currentWorld;
    if (!world) return null;
    let job = this.job;
    if (!job || job.key !== site.key || job.world !== world) {
      const area = patchAreaOf(site);
      const held = new Map<string, TileData>();
      const filler = new PatchFiller(
        {
          radius: world.radius,
          seed: world.seed,
          tile: (k) => held.get(tileKeyString(k)),
          edits: world.edits ?? null,
          fineRelief: world.fineRelief ?? null,
          highWater,
        },
        site.center,
        area,
      );
      const tiles = patchTiles(site.center, area, world.radius);
      this.job = job = { key: site.key, world, tiles, held, filler };
    }
    let waiting = false;
    for (const t of job.tiles) {
      const key = tileKeyString(t);
      if (job.held.has(key)) continue;
      const data = this.terrain.dataTile(t);
      if (data) job.held.set(key, data);
      else {
        this.terrain.requestDataTile(t, priority);
        waiting = true;
      }
    }
    if (waiting) return null;
    const until = performance.now() + budgetMs;
    if (!job.filler.fill(() => performance.now() < until)) return null;
    this.job = null;
    return job.filler.patch;
  }

  /** Forgets the settlement under way. */
  cancel(): void {
    this.job = null;
  }
}
