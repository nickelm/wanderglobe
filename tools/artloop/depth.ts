/**
 * The art loop's depth and sky capture (WP-2.110a, P-046, Section 1): beside a rendered still,
 * the same frame's depth and its sky mask, so a shot's image and its metrics come from one run.
 *
 * How: the scene drawn once more, into the same render target the still came from, with an
 * override material whose color node writes the view depth packed linearly into 24 bits of
 * RGB against DEPTH_FAR (fixed, so no frame record is needed to decode). Three's override
 * replaces the whole material while carrying each original's positionNode over, so displaced
 * grass, exaggerated terrain and the water stand where the still shows them. The sky is a
 * background node, not geometry, so a cleared pixel keeps the clear color: pure white, the
 * top code, and that is the mask. The still is already read to its PNG when the pass runs, and
 * every later read re-renders the scene first, so the packed frame is always overwritten
 * before it is seen again.
 *
 * r187 composes the frame's tone curve and the sRGB output encode after the materials, as the
 * renderer's output transform (a material's `toneMapped` no longer keeps either out), so the
 * pass draws its one frame with the renderer's tone mapping off and its output color space
 * linear — both saved and restored — and the packed bytes reach the frame unchanged:
 * `depthCode` is a plain integer read. tests/gpu/depthCapture.test.ts holds the whole chain
 * against planes at known distances, with the world view's own tone curve on the renderer to
 * prove the pass keeps it out.
 *
 * Files: `<id>-depth.png` (RGB the code, white the sky) and `<id>-sky.png` (255 where sky),
 * both the still's size, written beside it; `tools/biomeShots.capture.mjs` renames them with
 * the still and writes `<id>-frame.json` from the shot's own record.
 */
import { Fn, float, positionView, vec4 } from 'three/tsl';
import {
  Color,
  LinearSRGBColorSpace,
  MeshBasicNodeMaterial,
  NoToneMapping,
  type PerspectiveCamera,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';

/**
 * Depths pack linearly against this (m): past any ground view's far plane, so no geometry
 * reaches the sky's top code, while the step stays under a quarter of a meter.
 */
export const DEPTH_FAR = 4_000_000;
/** The top of the 24-bit code (white), the sky's sentinel; geometry stays below it. */
export const SKY_CODE = 16_777_215;

/** The override material: each fragment's view depth as the packed code in RGB. */
export function depthMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.colorNode = Fn(() => {
    const code = positionView.z
      .negate()
      .div(float(DEPTH_FAR))
      .clamp(0, 1)
      .mul(float(SKY_CODE - 1))
      .floor();
    return vec4(
      code.div(float(65_536)).floor().div(float(255)),
      code.div(float(256)).floor().mod(float(256)).div(float(255)),
      code.mod(float(256)).div(float(255)),
      float(1),
    );
  })();
  return m;
}

export interface DepthPass {
  /**
   * Draws the frame's geometry as packed depth and reads it back: `depth` the packed RGB and
   * `sky` the mask as RGB (255 sky, 0 ground), both ready for `encodePng` at the still's size.
   */
  capture(): Promise<{ depth: Uint8Array; sky: Uint8Array }>;
}

/**
 * Makes the pass for a scene. `read` returns the current frame's bytes (the head's
 * `readRgb`); `finish` waits for the GPU (the context's `finish`), as the previews do.
 */
export function makeDepthPass(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  read: () => Promise<Uint8Array>,
  finish: () => Promise<void>,
): DepthPass {
  const material = depthMaterial();
  const white = new Color(1, 1, 1);
  const was = new Color();
  return {
    async capture() {
      const background = scene.backgroundNode;
      const clear = renderer.getClearColor(was);
      const alpha = renderer.getClearAlpha();
      const toneMapping = renderer.toneMapping;
      const space = renderer.outputColorSpace;
      scene.backgroundNode = null;
      scene.overrideMaterial = material;
      renderer.setClearColor(white, 1);
      renderer.toneMapping = NoToneMapping;
      renderer.outputColorSpace = LinearSRGBColorSpace;
      try {
        renderer.render(scene, camera);
        await finish();
        const depth = await read();
        const sky = new Uint8Array(depth.length);
        for (let i = 0; i < depth.length; i += 3) {
          const is = depth[i] === 255 && depth[i + 1] === 255 && depth[i + 2] === 255;
          sky[i] = sky[i + 1] = sky[i + 2] = is ? 255 : 0;
        }
        return { depth, sky };
      } finally {
        scene.overrideMaterial = null;
        scene.backgroundNode = background;
        renderer.setClearColor(clear, alpha);
        renderer.toneMapping = toneMapping;
        renderer.outputColorSpace = space;
      }
    },
  };
}

/** The code a geometry pixel at `meters` of view depth carries (the shader's arithmetic). */
export function codeForMeters(meters: number): number {
  const t = Math.max(0, Math.min(1, meters / DEPTH_FAR));
  return Math.min(SKY_CODE - 1, Math.floor(t * (SKY_CODE - 1)));
}

/** The frame's bytes for `code`: the code's channels, each its own byte. */
export function codeBytes(code: number): [number, number, number] {
  return [Math.floor(code / 65_536), Math.floor(code / 256) % 256, code % 256];
}

/** The packed code at pixel `i` of a depth PNG's bytes. */
export function depthCode(rgb: Uint8Array, i: number): number {
  return rgb[i * 3]! * 65_536 + rgb[i * 3 + 1]! * 256 + rgb[i * 3 + 2]!;
}

/** A depth PNG's bytes as meters of view depth; sky pixels come back as DEPTH_FAR. */
export function depthMeters(rgb: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const code = depthCode(rgb, i);
    out[i] = code >= SKY_CODE ? DEPTH_FAR : ((code + 0.5) / (SKY_CODE - 1)) * DEPTH_FAR;
  }
  return out;
}

/** A sky PNG's bytes as the mask (255 sky, 0 ground). */
export function skyMask(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = rgb[i * 3]!;
  return out;
}
