/**
 * The sRGB transfer curve, byte to linear and back, as the renderer's output encode applies it
 * (three writes linear shader values through it into the frame's bytes). The art loop's
 * measurement reads frame bytes as linear light (WP-2.110a): OKLab needs the curve for color.
 * It lives here once.
 */

/** An sRGB byte (0..255) as linear light (0..1). */
export function srgbByteToLinear(b: number): number {
  const c = b / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Linear light (0..1) as the sRGB byte the renderer writes. */
export function linearToSrgbByte(x: number): number {
  const c = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
}
