/**
 * The art loop's WebP codec (WP-2.110a, P-046): Chromium's, through Playwright, the same way
 * tools/concept.import.mjs encodes the concepts. The concepts are WebP files the measure
 * runner reads back, and the comparison sheets are written as WebP of a few tenths of a
 * megabyte. On a new machine run `npx playwright install chromium` once.
 */
import { readFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright';

/** Runs `fn` with one Chromium page, closing the browser after. */
export async function withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
  let browser;
  try {
    browser = await chromium.launch();
  } catch (e) {
    throw new Error(
      `Chromium did not start (${(e as Error).message.split('\n')[0]}); run \`npx playwright install chromium\` once`,
      { cause: e },
    );
  }
  try {
    return await fn(await browser.newPage());
  } finally {
    await browser.close();
  }
}

/** Reads an image file scaled to `width` by `height`, as RGB bytes (three per pixel). */
export async function decodeImage(
  page: Page,
  file: string,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const b64 = readFileSync(file).toString('base64');
  const out = await page.evaluate(
    async ({ b64, width, height }) => {
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([raw]));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      const rgb = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        rgb[i * 3] = data[i * 4]!;
        rgb[i * 3 + 1] = data[i * 4 + 1]!;
        rgb[i * 3 + 2] = data[i * 4 + 2]!;
      }
      let s = '';
      for (let i = 0; i < rgb.length; i += 0x8000)
        s += String.fromCharCode(...rgb.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { b64, width, height },
  );
  return Uint8Array.from(atob(out), (c) => c.charCodeAt(0));
}

/** Encodes RGB bytes (three per pixel) as WebP: the highest quality that fits `targetBytes`. */
export async function encodeWebp(
  page: Page,
  rgb: Uint8Array,
  width: number,
  height: number,
  targetBytes = 400_000,
): Promise<Uint8Array> {
  let b64: string;
  {
    // A real base64 of the bytes: the page decodes it with atob.
    const buf = Buffer.from(rgb.buffer, rgb.byteOffset, rgb.byteLength);
    b64 = buf.toString('base64');
  }
  const out = await page.evaluate(
    async ({ b64, width, height, targetBytes }) => {
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      const img = ctx.createImageData(width, height);
      for (let i = 0; i < width * height; i++) {
        img.data[i * 4] = raw[i * 3]!;
        img.data[i * 4 + 1] = raw[i * 3 + 1]!;
        img.data[i * 4 + 2] = raw[i * 3 + 2]!;
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const blobAt = (q: number) =>
        new Promise<Blob>((ok, fail) =>
          canvas.toBlob(
            (b) => (b ? ok(b) : fail(new Error('the canvas produced no blob'))),
            'image/webp',
            q,
          ),
        );
      const top = await blobAt(0.95);
      if (top.type !== 'image/webp') throw new Error('this Chromium cannot encode WebP');
      let best = top.size <= targetBytes ? top : null;
      if (!best) {
        let lo = 0.5;
        let hi = 0.95;
        for (let i = 0; i < 7; i++) {
          const q = (lo + hi) / 2;
          const blob = await blobAt(q);
          if (blob.size <= targetBytes) {
            best = blob;
            lo = q;
          } else hi = q;
        }
      }
      const blob = best ?? (await blobAt(0.5));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000)
        s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { b64, width, height, targetBytes },
  );
  return Uint8Array.from(atob(out), (c) => c.charCodeAt(0));
}
