/**
 * The HUD's moving map (WP-2.100): the map scene rendered into its own small
 * render target — at its floor band the map draws the whole globe's tiles at
 * once, too costly for every frame (WP-2.100's benchmark: ~8 ms of the walk's
 * 17) — and that texture drawn into the canvas' square every frame, because
 * the world view's final pass clears the canvas each frame and anything less
 * would flicker.
 *
 * The target is sized to the square at the renderer's current pixel ratio, so
 * the blit maps it 1 : 1; a change of the ratio (the quality governor's steps)
 * sizes it again at the next render. The blit runs with the tone mapping off —
 * the map carries no tone curve, as in the map view itself — and through
 * three's output conversion, which encodes sRGB exactly as the map view's own
 * frames do.
 */
import {
  NoBlending,
  NoToneMapping,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
  Texture,
} from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import type { WorldMapScene } from './mapScene';

export class MapInset {
  private target: RenderTarget | null = null;
  /** What the blit draws; one material for every size, whose shader is compiled once. */
  private readonly image = texture(new Texture(), uv());
  private readonly quad: QuadMesh;
  /** The pixel ratio the target was sized for; a change sizes it again. */
  private ratio = 0;

  constructor(private readonly map: WorldMapScene) {
    const m = new NodeMaterial();
    m.name = 'map inset blit';
    m.blending = NoBlending;
    m.depthTest = false;
    m.depthWrite = false;
    m.fragmentNode = this.image;
    this.quad = new QuadMesh(m);
  }

  /** Renders the map scene into the square's target (`sizeCss` CSS px on a side). */
  render(renderer: WebGPURenderer, sizeCss: number, dt: number): void {
    const ratio = renderer.getPixelRatio();
    if (!this.target || ratio !== this.ratio) {
      this.release();
      const side = Math.max(1, Math.round(sizeCss * ratio));
      this.target = new RenderTarget(side, side, { samples: renderer.samples });
      this.target.texture.name = 'map inset';
      this.image.value = this.target.texture;
      this.ratio = ratio;
    }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    try {
      this.map.renderInset(dt, sizeCss);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  /**
   * Draws the cached map into the canvas' square, `(x, y)` the square's top
   * left corner in CSS pixels — y from the top, which is what the WebGPU
   * backend passes on unflipped (tools/scissor.preview.ts).
   */
  blit(renderer: WebGPURenderer, x: number, y: number, sizeCss: number): void {
    if (!this.target) return;
    const canvas = renderer.domElement;
    const mapping = renderer.toneMapping;
    renderer.toneMapping = NoToneMapping;
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, sizeCss, sizeCss);
    renderer.setViewport(x, y, sizeCss, sizeCss);
    try {
      this.quad.render(renderer);
    } finally {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
      renderer.toneMapping = mapping;
    }
  }

  /** Frees the target and the blit's material. */
  dispose(): void {
    this.release();
    (this.quad.material as NodeMaterial).dispose();
  }

  private release(): void {
    this.target?.dispose();
    this.target = null;
  }
}
