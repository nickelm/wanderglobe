/** The parchment map's pens on a page of headless Chromium (`tools/parchment.preview.ts`). */
import { SheetDrawing } from '../../src/render/map/parchment/drawSheet';
import type { SheetPicture } from '../../src/render/map/parchment/drawSheet';
import { NAME_FONT } from '../../src/render/map/parchment/names';
import type { ParchmentSheet } from '../../src/render/map/parchment/sheet';

const bytes = (b: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const KINDS: Record<string, new (b: ArrayBuffer) => unknown> = {
  Float32Array,
  Int8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Float64Array,
  Uint8Array,
  Uint32Array,
};

async function png(c: OffscreenCanvas): Promise<string> {
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}

/** The plain data that the tool packed, its arrays as they were. */
export const revive = (json: string): unknown =>
  JSON.parse(json, (_k, v: { $?: string; b?: string } | null) =>
    v && typeof v === 'object' && v.$ ? new KINDS[v.$]!(bytes(v.b!).buffer) : v,
  );

export async function draw(json: string, font: string, options: string) {
  const sheet = revive(json) as ParchmentSheet;
  const o = JSON.parse(options) as SheetPicture;
  const face = new FontFace(NAME_FONT, bytes(font).buffer, { style: 'italic', weight: '500' });
  document.fonts.add(await face.load());
  const c = new OffscreenCanvas(o.size, o.size);
  const d = new SheetDrawing(c.getContext('2d', { willReadFrequently: true })!, sheet, {
    size: o.size,
    look: o.look,
    title: o.title,
    words: o.words,
    cut: o.cut,
  });
  const flush = () => d.ctx.getImageData(0, 0, 1, 1);
  const t0 = performance.now();
  d.land();
  flush();
  const t1 = performance.now();
  const land = await png(c);
  const t2 = performance.now();
  d.made();
  flush();
  const t3 = performance.now();
  return { land, full: await png(c), ms: [t1 - t0, t3 - t2] };
}
