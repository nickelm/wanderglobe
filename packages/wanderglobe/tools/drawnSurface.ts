/**
 * The terrain's surface as the shared grid draws it, on the CPU (tools): the leaf of the cut over a
 * direction, its two triangles there, each vertex between its parent's surface and its own by the
 * morph it takes (lodCut.ts). For what stands on the drawn ground at a distance.
 */
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { TILE_TEXELS, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { Vec3d } from '../src/core/vec3d';
import { seamDirection } from '../src/render/common/terrain/cutGrid';
import { morphSources, vertexMorph } from '../src/render/common/terrain/lodCut';
import type { CutLeaf } from '../src/render/common/terrain/lodCut';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import { dataTileFor, surfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { SurfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';

const STEP = TILE_TEXELS / TILE_SEGMENTS;

/** The drawn height (m, sea flat) and the leaf's level at a direction; null out of view or not resident. */
export type DrawnAt = (d: Readonly<Vec3d>) => { height: number; level: number } | null;

/** The samplers are kept: take it anew when the edits or the world change. */
export class DrawnSurface {
  private readonly samplers = new Map<string, { own: SurfaceSampler; parent: SurfaceSampler }>();
  private readonly heights = new Map<string, number>();

  constructor(private readonly terrain: TerrainRenderer) {}

  private sampler(t: CutLeaf['tile'], key: string) {
    let s = this.samplers.get(key);
    if (!s) {
      const dk = dataTileFor(t);
      const data = this.terrain.dataTile(dk);
      const opts = this.terrain.meshOptions();
      if (!data || !opts) {
        this.terrain.requestDataTile(dk, 1);
        return null;
      }
      s = {
        own: surfaceSampler(t, t.level, data, opts),
        parent: surfaceSampler(t, Math.max(0, t.level - 1), data, opts),
      };
      this.samplers.set(key, s);
    }
    return s;
  }

  /** The surface this frame's leaves draw. */
  at(leaves: readonly CutLeaf[]): DrawnAt {
    const byKey = new Map(leaves.map((l) => [tileKeyString(l.tile), l]));
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    return (d) => {
      let leaf: CutLeaf | undefined;
      let key = '';
      for (let level = 12; level >= 0 && !leaf; level--) {
        key = tileKeyString(tileForDirection(d, level));
        leaf = byKey.get(key);
      }
      if (!leaf) return null;
      const t = leaf.tile;
      const s = this.sampler(t, key);
      if (!s) return null;
      directionToCubeFace(d, uv);
      const n = TILE_SEGMENTS * (1 << t.level);
      const height = (kind: 'own' | 'parent', i: number, j: number): number => {
        const k = `${key}/${kind}/${i}/${j}`;
        let h = this.heights.get(k);
        if (h === undefined) {
          const dir = seamDirection(t.face, t.x * TILE_SEGMENTS + i, t.y * TILE_SEGMENTS + j, n);
          h = Math.max(0, s[kind](i * STEP, j * STEP, dir));
          this.heights.set(k, h);
        }
        return h;
      };
      const vertex = (i: number, j: number): number => {
        const m = vertexMorph(leaf, i, j);
        const own = height('own', i, j);
        if (m >= 1) return own;
        const [a, b] = morphSources(t, i, j);
        const p = (height('parent', a[0], a[1]) + height('parent', b[0], b[1])) / 2;
        return p + (own - p) * m;
      };
      const fx = uv.u * n - t.x * TILE_SEGMENTS;
      const fy = uv.v * n - t.y * TILE_SEGMENTS;
      const i = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fx)));
      const j = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fy)));
      const a = fx - i;
      const b = fy - j;
      const h =
        a >= b
          ? (1 - a) * vertex(i, j) + (a - b) * vertex(i + 1, j) + b * vertex(i + 1, j + 1)
          : (1 - b) * vertex(i, j) + (b - a) * vertex(i, j + 1) + a * vertex(i + 1, j + 1);
      return { height: h, level: t.level };
    };
  }
}
