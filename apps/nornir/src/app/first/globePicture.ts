/** The picture of a world's globe on its card (P-094): the map of it from as high as it goes, drawn once. */
import { DEG } from '@nickelm/wanderglobe/core';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldMapScene } from '@nickelm/wanderglobe/render';
import { RenderTarget, SRGBColorSpace } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { drawFromAbove } from '../world/roundMapView';

/** The side it is drawn with (px; a row of it is a multiple of 256 bytes), and the side it is kept with. */
const DRAWN = 512;
const KEPT = 192;

/** Which part of a picture the globe fills, from 0 to 1, seen from `high` over a sphere (both m). */
export const globeShare = (radius: number, high: number, fov: number): number =>
  Math.min(1, Math.tan(Math.asin(radius / (radius + high))) / Math.tan(fov / 2));

/**
 * The globe over `spot` as the address of a picture's data; null while its tiles are still coming, which
 * this asks for: call it again later. Call it before a frame is drawn.
 */
export async function globePicture(
  renderer: WebGPURenderer,
  map: WorldMapScene,
  spot: Readonly<Vec3d>,
  radius: number,
): Promise<string | null> {
  const target = new RenderTarget(DRAWN, DRAWN, { samples: renderer.samples });
  target.texture.name = 'globe picture';
  target.texture.colorSpace = SRGBColorSpace;
  try {
    const high = map.orbit.limits.ceiling;
    // By day, whatever the hour is there; the next frame has its own sun again.
    map.sun.copy(spot);
    drawFromAbove(renderer, map, target, DRAWN, spot, high);
    if (map.relief.stats.pending > 0) return null;
    const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, DRAWN, DRAWN);
    const bytes = new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.byteLength);
    // While what draws the map is still compiled it comes back empty.
    if (!bytes[4 * (DRAWN * (DRAWN / 2) + DRAWN / 2) + 3]) return null;
    const whole = new OffscreenCanvas(DRAWN, DRAWN);
    whole.getContext('2d')!.putImageData(new ImageData(bytes, DRAWN, DRAWN), 0, 0);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = KEPT;
    const ctx = canvas.getContext('2d')!;
    const side = DRAWN * globeShare(radius, high, map.camera.fov * DEG);
    const off = (DRAWN - side) / 2;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(whole, off, off, side, side, 0, 0, KEPT, KEPT);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    target.dispose();
  }
}
