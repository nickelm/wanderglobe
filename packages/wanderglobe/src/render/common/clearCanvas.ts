import { LinearSRGBColorSpace, NoToneMapping } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';

/**
 * Clears the canvas itself. Where the renderer maps tones, three clears a target of its own instead
 * and draws that onto the canvas, with a material whose shader it writes anew whenever another mapping
 * was drawn before.
 */
export function clearCanvas(renderer: WebGPURenderer): void {
  const { toneMapping, outputColorSpace } = renderer;
  renderer.toneMapping = NoToneMapping;
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.clear();
  renderer.toneMapping = toneMapping;
  renderer.outputColorSpace = outputColorSpace;
}
