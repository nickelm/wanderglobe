/**
 * The settle pass of a world opened (WP-2.94b part 3, D-578), as `openWorld` runs it when its
 * `settle` switch is on: the residual over the world's banks, baked on the GPU by the settle
 * kernel and set on the edits before the terrain reads them; not stored (part 4 stores it). A
 * failure leaves the banks as the stack draws them. The shell's of WP-2.116, moved as it was;
 * `Engine.openWorld` passes it in, since the kernel is the renderer's.
 */
import { Noise3 } from '../../../core/noise';
import { rng } from '../../../core/rng';
import { settleBlocks } from '../../../world/networks/settleBlocks';
import { tunnelMouthSegments, tunnelRecords } from '../../../world/networks/tunnels';
import type { SettleInput } from '../../../world/open/openWorld';
import { bakeResidual, SettleKernel } from './settleKernel';
import { renderDetailOctaves } from './tileMesh';

export async function settleBanks({
  edits,
  synth,
  alignments,
  params,
}: SettleInput): Promise<void> {
  const R = params.radius;
  const t0 = performance.now();
  let kernel: SettleKernel | null = null;
  try {
    const records = tunnelRecords(alignments);
    const { bank, opened } = settleBlocks(alignments, R, tunnelMouthSegments(records, R));
    kernel = await SettleKernel.create(synth.gpu, {
      radius: R,
      reliefScale: params.reliefScale,
      detail: new Noise3(rng(params.seed, 'render-detail')),
      edits,
      octaves: (level) => renderDetailOctaves(level, R).length,
    });
    const { pages, stats } = await bakeResidual(kernel, synth, { bank, opened });
    edits.setResidual(pages);
    const sz = pages.sizes();
    console.info(
      `Settle: ${stats.ownBlocks} bank blocks in ${stats.patches} patches, ${stats.keptBlocks} kept ` +
        `(${(sz.coded / 1e6).toFixed(1)} MB coded) in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
    );
  } catch (err) {
    console.warn('The settle pass failed: the banks stay as the edits draw them', err);
  } finally {
    kernel?.dispose();
  }
}
