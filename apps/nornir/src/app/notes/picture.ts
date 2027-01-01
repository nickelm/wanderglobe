/**
 * The frame on the screen as a picture (WP-3.37). It is read back through the graphics device: some
 * browsers draw a WebGPU canvas into a 2D one as black.
 */

/** The picture's width (px) at the most, and its quality. */
const PICTURE = { width: 1280, quality: 0.8 };

/**
 * The frame just drawn on `canvas`, as a JPEG data URL. Call it in the same task as the drawing: the
 * canvas gives its texture away afterwards.
 */
export async function framePicture(device: GPUDevice, canvas: HTMLCanvasElement): Promise<string> {
  const texture = canvas.getContext('webgpu')!.getCurrentTexture();
  const { width, height, format } = texture;
  const rowBytes = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    label: 'a note’s picture',
    size: rowBytes * height,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: rowBytes }, [width, height]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const image = new ImageData(width, height);
    image.data.set(
      pixels(new Uint8Array(buffer.getMappedRange()), width, height, rowBytes, format),
    );
    const whole = new OffscreenCanvas(width, height);
    whole.getContext('2d')!.putImageData(image, 0, 0);
    const k = Math.min(1, PICTURE.width / width);
    const small = document.createElement('canvas');
    small.width = Math.round(width * k);
    small.height = Math.round(height * k);
    small.getContext('2d')!.drawImage(whole, 0, 0, small.width, small.height);
    return small.toDataURL('image/jpeg', PICTURE.quality);
  } finally {
    buffer.destroy();
  }
}

/** Rows of `rowBytes` in a canvas's format as opaque RGBA without gaps. */
export function pixels(
  from: Uint8Array,
  width: number,
  height: number,
  rowBytes: number,
  format: string,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const red = format.startsWith('bgra') ? 2 : 0;
  for (let y = 0, o = 0; y < height; y++)
    for (let x = 0, i = y * rowBytes; x < width; x++, i += 4, o += 4) {
      out[o] = from[i + red];
      out[o + 1] = from[i + 1];
      out[o + 2] = from[i + 2 - red];
      out[o + 3] = 255;
    }
  return out;
}
