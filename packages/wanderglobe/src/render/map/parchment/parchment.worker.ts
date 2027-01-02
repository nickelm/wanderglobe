/**
 * The parchment map's worker (WP-2.295): takes a gathered sheet, and gives back the picture after
 * each of its two steps. The names wait for the map's italic, which comes in a message of its own.
 */
import { SheetDrawing } from './drawSheet';
import { NAME_FONT } from './names';
import type { FromParchmentWorker, ToParchmentWorker } from './protocol';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ToParchmentWorker>) => void) | null;
  postMessage(message: FromParchmentWorker, transfer?: Transferable[]): void;
  fonts: { add(face: FontFace): void };
};

let drawing: { canvas: OffscreenCanvas; sheet: SheetDrawing } | null = null;
/** The picture is made in the software canvas: nothing of it goes to the GPU the world settles on. */
const SOFTWARE = { willReadFrequently: true } as const;

async function land(data: Extract<ToParchmentWorker, { sheet: unknown }>): Promise<void> {
  const t0 = performance.now();
  const { size } = data.picture;
  const canvas = new OffscreenCanvas(size, size);
  const sheet = new SheetDrawing(canvas.getContext('2d', SOFTWARE)!, data.sheet, data.picture);
  drawing = { canvas, sheet };
  sheet.land();
  const bitmap = await createImageBitmap(canvas);
  ctx.postMessage({ step: 'land', bitmap, ms: performance.now() - t0 }, [bitmap]);
}

async function made(font: ArrayBuffer | null): Promise<void> {
  if (!drawing) return;
  const t0 = performance.now();
  if (font) {
    const face = new FontFace(NAME_FONT, font, { style: 'italic', weight: '500' });
    ctx.fonts.add(await face.load());
  }
  drawing.sheet.made();
  const bitmap = drawing.canvas.transferToImageBitmap();
  drawing = null;
  ctx.postMessage({ step: 'made', bitmap, ms: performance.now() - t0 }, [bitmap]);
}

let queue: Promise<void> = Promise.resolve();
ctx.onmessage = ({ data }) => {
  queue = queue
    .then(() => ('sheet' in data ? land(data) : made(data.font)))
    .catch((e: unknown) => ctx.postMessage({ error: e instanceof Error ? e.message : String(e) }));
};
