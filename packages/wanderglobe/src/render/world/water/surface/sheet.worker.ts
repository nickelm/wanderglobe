/**
 * Builds the sheets of the water's surface (`SheetWorkshop`), one tile at a time, from what the
 * layer cuts out of the world. A tile that cannot be built is answered with the reason, and the
 * layer builds it on the main thread. It stands here and not in `workers/`, whose modules import
 * nothing of the renderer: the ground it reads is the terrain meshes' own (`tileMesh.ts`).
 */
import { sheetBuffers, SheetWorkshop } from './sheetJob';
import type { FromSheetWorker, ToSheetWorker } from './sheetWorkers';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ToSheetWorker>) => void) | null;
  postMessage(message: FromSheetWorker, transfer?: Transferable[]): void;
};
const shop = new SheetWorkshop();

ctx.onmessage = ({ data }) => {
  if ('world' in data) shop.setWorld(data.world);
  else if ('tile' in data) shop.hold(data.tile);
  else if ('drop' in data) shop.drop(data.drop);
  else
    try {
      const { sheet, ms } = shop.build(data.cut);
      ctx.postMessage({ job: data.job, sheet, ms }, sheet ? sheetBuffers(sheet) : []);
    } catch (err) {
      ctx.postMessage({ job: data.job, error: String(err) });
    }
};
