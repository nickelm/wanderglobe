/**
 * The settle pass for the tools (WP-2.94b part 3): the residual pages of the bank blocks round
 * some places (the edits report's windows, the render preview's seams), baked on the GPU as the
 * app bakes the whole world's (`bakeResidual`), and set on the edits so every reader adds them.
 */
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import type { WorldSeed } from '../src/core/rng';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import type { Vec3d } from '../src/core/vec3d';
import { bakeResidual, SettleKernel } from '../src/render/common/terrain/settleKernel';
import type { BakeStats } from '../src/render/common/terrain/settleKernel';
import { renderDetailOctaves } from '../src/render/common/terrain/tileMesh';
import { blockKey, SETTLE } from '../src/world/edits/settle';
import type { ResidualPages } from '../src/world/edits/residual';
import type { TerrainEdits } from '../src/world/edits/terrainEdits';
import type { TileSynthesizer } from '../src/world/gpu/tileSynth';
import type { Alignments } from '../src/world/networks/alignments';
import type { Openings } from '../src/world/edits/openings';
import { settleBlocks } from '../src/world/networks/settleBlocks';

/**
 * Bakes the residual of the bank blocks within `half` m (a square on the raster) of `centers`
 * (every bank block without them, or those `keep` keeps) and sets it on `edits`.
 */
export async function settleAround(
  synth: TileSynthesizer,
  edits: TerrainEdits,
  al: Alignments,
  openings: Openings | null,
  params: { seed: WorldSeed; radius: number; reliefScale: number },
  /** The ground at an anchor (m, the global height field's bilinear): the edits' heights' zero (D-675). */
  ground: (d: Readonly<Vec3d>) => number,
  centers: readonly Readonly<Vec3d>[] | null,
  half: number,
  log: (line: string) => void = () => {},
  keep?: (key: number) => boolean,
  profile = false,
): Promise<{ pages: ResidualPages; stats: BakeStats }> {
  const R = params.radius;
  const { bank, opened } = settleBlocks(al, R, openings);
  let only = keep;
  if (centers) {
    const want = new Set<number>();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const B = SETTLE.block;
    const r = Math.ceil((half * (SETTLE.cells / B)) / ((Math.PI / 2) * R)) + 1;
    for (const c of centers) {
      directionToCubeFace(c, uv);
      const cx = Math.floor((uv.u * SETTLE.cells) / B);
      const cy = Math.floor((uv.v * SETTLE.cells) / B);
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) want.add(blockKey(uv.face, x, y));
    }
    only = (key) => want.has(key);
  }
  const kernel = new SettleKernel(synth.gpu, {
    radius: R,
    reliefScale: params.reliefScale,
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits,
    anchorGround: ground,
    octaves: (level) => renderDetailOctaves(level, R).length,
  });
  try {
    const out = await bakeResidual(kernel, synth, { bank, opened, only, log, profile });
    edits.setResidual(out.pages);
    const s = out.stats;
    log(
      `settle: ${s.ownBlocks} bank blocks in ${s.patches} patches (${s.evaluatedBlocks} evaluated), ` +
        `${s.keptBlocks} kept; ${(s.totalMs / 1000).toFixed(1)} s (synthesis ${(s.synthMs / 1000).toFixed(1)}, ` +
        `GPU ${(s.gpuMs / 1000).toFixed(1)}, CPU ${(s.cpuMs / 1000).toFixed(1)})`,
    );
    return out;
  } finally {
    kernel.dispose();
  }
}
