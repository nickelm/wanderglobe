/**
 * The drawn ground as the world queries read it (WP-2.118, D-703): a `GroundSource` over the
 * terrain renderer's resident tiles. Over a resident tile of the finest baked level it answers
 * with the facets of the finest mesh, 3 m apart, as `TerrainRenderer.displaySurfaceAt` puts the
 * walker's feet on them — the render detail, the fine relief (drawn or not, D-869), the edits, the furlongs' lift and the exaggeration
 * included — with the ground under a lake and the sea beside them. Where that tile is not resident
 * it asks for it (`request`) and answers from the finest coarser tile that is, through the
 * headless twin (`tileGround`), and the answer says at which level.
 */
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import { MAX_TILE_LEVEL, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import type { FineRelief } from '../../../world/fineRelief';
import type { TileData } from '../../../world/gpu/tileSynth';
import {
  FacetCache,
  FacetTile,
  materialNear,
  setRead,
  tileGround,
} from '../../../world/query/ground';
import type { FacetVertex, GroundSource } from '../../../world/query/ground';
import type { TerrainEdits } from '../../../world/edits';
import type { WorldSeed } from '../../../core/rng';
import { seamDirection } from '../../common/terrain/cutGrid';
import { dataTileFor, lakeSampler, surfaceSampler } from '../../common/terrain/tileMesh';
import type { MeshOptions } from '../../common/terrain/tileMesh';

/** What the source needs of the terrain; `TerrainRenderer` is one (`WorldScene.terrain`). */
export interface DrawnTiles {
  /** The world shown, null before one is. */
  readonly currentWorld: {
    readonly radius: number;
    readonly seed: WorldSeed;
    readonly edits?: TerrainEdits | null;
    readonly fineRelief?: FineRelief | null;
  } | null;
  /** The mesh options; with `world`, the world's own ground, the fine relief in it whether drawn or not. */
  meshOptions(world?: boolean): MeshOptions | null;
  dataTile(key: TileKey): TileData | undefined;
  requestDataTile(key: TileKey, priority: number): void;
  readonly exaggerationUniform: { readonly value: number };
  readonly liftVersion: number;
}

/** The priority of a tile a query needs: over every tile the view asks for. */
const PRIORITY = 1e6;

interface Kept {
  data: TileData;
  lift: number;
  edits: TerrainEdits | null;
  residual: number;
  version: number;
  facets: FacetTile;
  lake: (sx: number, sy: number) => number;
}

/** The world the terrain shows, as a source for `WorldQuery`. */
export function drawnGround(terrain: DrawnTiles): GroundSource {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const at: FacetVertex = { bed: 0, surface: 0 };
  const cache = new FacetCache<Kept>();
  // The coarser tiles' twin, for the world shown.
  let world: DrawnTiles['currentWorld'] = null;
  let coarse: GroundSource | null = null;
  const twin = (): GroundSource | null => {
    const w = terrain.currentWorld;
    if (w !== world) {
      world = w;
      coarse =
        w &&
        tileGround({
          radius: w.radius,
          seed: w.seed,
          edits: w.edits ?? null,
          fineRelief: w.fineRelief ?? null,
          tile: (k) => terrain.dataTile(k),
        });
    }
    return coarse;
  };
  const tileAt = (level: number): TileKey => {
    const n = 1 << level;
    const cell = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));
    return { face: uv.face, level, x: cell(uv.u), y: cell(uv.v) };
  };
  const kept = (t: TileKey, data: TileData): Kept | null => {
    const lift = terrain.liftVersion;
    const edits = terrain.currentWorld?.edits ?? null;
    const residual = edits?.residualVersion ?? 0;
    const version = edits?.version ?? 0;
    const k = FacetCache.key(t.face, t.x, t.y);
    const e = cache.get(
      k,
      (c) =>
        c.data === data &&
        c.lift === lift &&
        c.edits === edits &&
        c.residual === residual &&
        c.version === version,
    );
    if (e) return e;
    const opts = terrain.meshOptions(true);
    if (!opts) return null;
    const ground = surfaceSampler(t, t.level, data, opts);
    const lake = lakeSampler(t, data);
    const facets = new FacetTile(
      t,
      (d, sx, sy, out) => {
        out.bed = ground(sx, sy, d);
        out.surface = Math.max(0, out.bed, lake(sx, sy));
        // The finest level's lift on dry land (WP-2.64a), as `facetSampler` adds it.
        if (opts.finestLift && out.bed > 0.5 && out.surface <= out.bed + 0.01) {
          const up = opts.finestLift(d);
          out.surface += up;
          out.bed += up;
        }
      },
      seamDirection,
    );
    return cache.set(k, { data, lift, edits, residual, version, facets, lake });
  };

  return {
    read(d, out) {
      if (!terrain.currentWorld) return false;
      directionToCubeFace(d, uv);
      const t = tileAt(MAX_TILE_LEVEL);
      const data = terrain.dataTile(dataTileFor(t));
      const z = terrain.exaggerationUniform.value;
      const e = data ? kept(t, data) : null;
      if (!e) {
        if (!twin()?.read(d, out)) return false;
        out.surface *= z;
        out.bed *= z;
        if (out.water !== null) out.water *= z;
        return true;
      }
      e.facets.read(uv, at);
      const n = TILE_TEXELS << t.level;
      const lake = e.lake(uv.u * n - t.x * TILE_TEXELS, uv.v * n - t.y * TILE_TEXELS);
      setRead(out, at.bed * z, at.surface * z, lake * z, t.level);
      return true;
    },
    material(d) {
      directionToCubeFace(d, uv);
      const t = tileAt(MAX_TILE_LEVEL);
      const data = terrain.dataTile(dataTileFor(t));
      if (!data) return twin()?.material?.(d) ?? null;
      const n = TILE_TEXELS << data.key.level;
      return materialNear(
        data,
        uv.u * n - data.key.x * TILE_TEXELS,
        uv.v * n - data.key.y * TILE_TEXELS,
      );
    },
    request(d) {
      directionToCubeFace(d, uv);
      terrain.requestDataTile(dataTileFor(tileAt(MAX_TILE_LEVEL)), PRIORITY);
    },
  };
}
