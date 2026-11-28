/**
 * The terrain benchmark's image checks (P-017, WP-1.11b), run on the frames of a path by
 * tools/terrainBench.preview.ts. Each renders a part of the terrain on its own, without
 * the post-processing, into targets of its own (no multisampling), and reads the result back:
 *
 * - **Coplanarity.** The depth of the terrain tiles alone and of the canopy shells alone,
 *   from the same camera; a pixel where both draw and their depths agree within a relative
 *   10⁻⁶ is one where the two surfaces lie on each other and fight (P-017, _Z-fighting on
 *   terrain facets_). Target: zero.
 * - **Cracks.** The tiles alone over a magenta clear color. A pixel whose view ray meets the
 *   sphere of the lowest drawn ground (the least height of the drawn tiles), inside the far
 *   plane, must show ground: the ray starts above the ground and is at or under it there.
 *   One that shows the clear color looks through a hole in the surface. Target: zero.
 * - **Pops.** The tiles drawn twice for the same camera: once with the previous frame's
 *   selection, placed for this frame's eye, and once with this frame's. Camera motion
 *   cancels, so what differs is what the selection changed: tiles swapped for finer or
 *   coarser ones, and the geomorph's step. Reported as the pixels whose color changes by
 *   more than 16 of 255 in a channel, and the largest change. Target (P-017): no change
 *   larger than the morph produces in one frame; today's renderer swaps tiles whole.
 *
 * Depth is reversed and floating point, as in the app: the clear value 0 is "nothing drawn".
 */
import {
  Color,
  DepthTexture,
  FloatType,
  LinearSRGBColorSpace,
  MeshBasicNodeMaterial,
  QuadMesh,
  RenderTarget,
  UnsignedByteType,
} from 'three/webgpu';
import type { Mesh, Object3D, PerspectiveCamera, Scene, WebGPURenderer } from 'three/webgpu';
import { texture, vec4 } from 'three/tsl';
import type { Vec3d } from '../../src/core/vec3d';
import { placeCameraRelative } from '../../src/render/common/cameraRelative';
import type { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import type { WorldScene } from '../../src/render/world/worldScene';

/** The layer the checks draw with; nothing else in the scene uses it. */
const CHECK_LAYER = 30;
const MAGENTA = new Color(1, 0, 1);
/** Relative depth difference under which two surfaces count as coplanar. */
export const COPLANAR_EPSILON = 1e-6;
/** Color change (of 255, any channel) above which a pixel counts as popped. */
export const POP_THRESHOLD = 16;

export interface CheckFrame {
  /** Pixels where tiles and shells draw at the same depth. */
  coplanar: number;
  /** Pixels where both draw at all (the base of `coplanar`). */
  overlap: number;
  /** Pixels that should show ground and show the clear color. */
  cracks: number;
  /** Pixels that must show ground (the base of `cracks`). */
  mustHit: number;
  /** Pixels whose color the selection change moved by more than POP_THRESHOLD. */
  popped: number;
  /** The largest change in a channel (of 255). */
  popMax: number;
}

interface Layered {
  rgb: Uint8Array;
  depth: Float32Array;
}

/** What the checks need of the scene's private parts. */
interface TerrainInternals {
  visible: Set<Mesh>;
  shellsShown: Set<Mesh>;
  exaggeration: number;
}

export class ImageChecks {
  private readonly target: RenderTarget;
  private readonly depthCopy: RenderTarget;
  private readonly quad: QuadMesh;
  private readonly copyMaterial = new MeshBasicNodeMaterial();
  /** The previous frame's selection rendered for this frame's camera (`before`). */
  private previous: Uint8Array | null = null;
  /** The last frame's images, for saving a frame that fails a check. */
  last: { tiles: Layered; shells: Layered | null } | null = null;

  constructor(
    private readonly renderer: WebGPURenderer,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.target = new RenderTarget(width, height, { type: UnsignedByteType, depthBuffer: true });
    this.target.texture.colorSpace = LinearSRGBColorSpace;
    const depth = new DepthTexture(width, height);
    depth.type = FloatType;
    this.target.depthTexture = depth;
    this.depthCopy = new RenderTarget(width, height, { type: FloatType, depthBuffer: false });
    this.copyMaterial.colorNode = vec4(texture(depth).x, 0, 0, 1);
    this.quad = new QuadMesh(this.copyMaterial);
  }

  private internals(terrain: TerrainRenderer): TerrainInternals {
    return terrain as unknown as TerrainInternals;
  }

  /** Draws only `objects` (and the scene's lights) into the check target and reads it back. */
  private async draw(scene: Scene, camera: PerspectiveCamera, objects: Iterable<Object3D>) {
    const r = this.renderer;
    const enabled: Object3D[] = [];
    for (const o of objects) {
      o.layers.enable(CHECK_LAYER);
      enabled.push(o);
    }
    scene.traverse((o) => {
      if ((o as { isLight?: boolean }).isLight) {
        o.layers.enable(CHECK_LAYER);
        enabled.push(o);
      }
    });
    const mask = camera.layers.mask;
    const background = scene.backgroundNode;
    const clear = r.getClearColor(new Color());
    const alpha = r.getClearAlpha();
    const before = r.getRenderTarget();
    const autoClear = r.autoClear;
    try {
      r.autoClear = true;
      camera.layers.set(CHECK_LAYER);
      scene.backgroundNode = null;
      r.setClearColor(MAGENTA, 1);
      r.setRenderTarget(this.target);
      r.render(scene, camera);
      r.setRenderTarget(this.depthCopy);
      this.quad.render(r);
    } finally {
      camera.layers.mask = mask;
      scene.backgroundNode = background;
      r.setClearColor(clear, alpha);
      r.setRenderTarget(before);
      r.autoClear = autoClear;
      for (const o of enabled) o.layers.disable(CHECK_LAYER);
    }
    const rgba = (await r.readRenderTargetPixelsAsync(
      this.target,
      0,
      0,
      this.width,
      this.height,
    )) as Uint8Array;
    const d4 = (await r.readRenderTargetPixelsAsync(
      this.depthCopy,
      0,
      0,
      this.width,
      this.height,
    )) as Float32Array;
    const n = this.width * this.height;
    const rgb = new Uint8Array(n * 3);
    const depth = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      rgb[i * 3] = rgba[i * 4]!;
      rgb[i * 3 + 1] = rgba[i * 4 + 1]!;
      rgb[i * 3 + 2] = rgba[i * 4 + 2]!;
      depth[i] = d4[i * 4]!;
    }
    return { rgb, depth };
  }

  /**
   * Before the frame: the previous frame's tiles, placed for this frame's eye, through the
   * camera aimed as this frame will aim it. Call after the observer has moved and before
   * `scene.render`.
   */
  async before(s: WorldScene, eye: Readonly<Vec3d>): Promise<void> {
    const t = this.internals(s.terrain);
    for (const m of t.visible) placeCameraRelative(m, m.userData.origin as Vec3d, eye);
    aimCamera(s);
    this.previous = (await this.draw(s.scene, s.camera, t.visible)).rgb;
  }

  /** After the frame: the three checks on what it drew. */
  async after(
    s: WorldScene,
    eye: Readonly<Vec3d>,
    radius: number,
    lowest?: number,
  ): Promise<CheckFrame> {
    const t = this.internals(s.terrain);
    const tiles = await this.draw(s.scene, s.camera, t.visible);
    const shells = t.shellsShown.size ? await this.draw(s.scene, s.camera, t.shellsShown) : null;
    this.last = { tiles, shells };
    const n = this.width * this.height;

    let coplanar = 0;
    let overlap = 0;
    if (shells) {
      for (let i = 0; i < n; i++) {
        const a = tiles.depth[i]!;
        const b = shells.depth[i]!;
        if (a <= 0 || b <= 0) continue;
        overlap++;
        if (Math.abs(a - b) <= COPLANAR_EPSILON * Math.max(a, b)) coplanar++;
      }
    }

    // The lowest drawn ground: every visible point of the surface lies in a drawn tile.
    let low = lowest ?? Infinity;
    if (lowest === undefined)
      for (const m of t.visible) low = Math.min(low, m.userData.minHeight as number);
    const floor = radius + low * t.exaggeration;
    let cracks = 0;
    let mustHit = 0;
    const cam = s.camera;
    cam.updateMatrixWorld();
    const ex = eye.x;
    const ey = eye.y;
    const ez = eye.z;
    const e2 = ex * ex + ey * ey + ez * ez;
    const tanY = Math.tan((cam.fov * Math.PI) / 360);
    const tanX = tanY * cam.aspect;
    const m = cam.matrixWorld.elements;
    for (let j = 0; j < this.height; j++) {
      // Row 0 of the read-back is the top of the picture.
      const vy = (1 - (2 * (j + 0.5)) / this.height) * tanY;
      for (let i = 0; i < this.width; i++) {
        const vx = ((2 * (i + 0.5)) / this.width - 1) * tanX;
        // The view ray in world axes (the camera looks down its −Z).
        let dx = m[0]! * vx + m[4]! * vy - m[8]!;
        let dy = m[1]! * vx + m[5]! * vy - m[9]!;
        let dz = m[2]! * vx + m[6]! * vy - m[10]!;
        const len = Math.hypot(dx, dy, dz);
        dx /= len;
        dy /= len;
        dz /= len;
        // |eye + s d| = floor: s² + 2 b s + c = 0.
        const b = ex * dx + ey * dy + ez * dz;
        const c = e2 - floor * floor;
        const disc = b * b - c;
        if (disc < 0) continue;
        const hit = -b - Math.sqrt(disc);
        if (hit <= cam.near || hit >= cam.far) continue;
        mustHit++;
        if (tiles.depth[j * this.width + i]! <= 0) cracks++;
      }
    }

    let popped = 0;
    let popMax = 0;
    if (this.previous) {
      const a = this.previous;
      const b = tiles.rgb;
      for (let i = 0; i < n; i++) {
        const d = Math.max(
          Math.abs(a[i * 3]! - b[i * 3]!),
          Math.abs(a[i * 3 + 1]! - b[i * 3 + 1]!),
          Math.abs(a[i * 3 + 2]! - b[i * 3 + 2]!),
        );
        if (d > POP_THRESHOLD) popped++;
        if (d > popMax) popMax = d;
      }
    }
    return { coplanar, overlap, cracks, mustHit, popped, popMax };
  }

  /**
   * Controls that each check can fail: the tiles against themselves must be coplanar on
   * every pixel they draw, and with the tile nearest the eye hidden, its ground must show as
   * cracks. Run after a frame; restores what it hides.
   */
  async controls(
    s: WorldScene,
    eye: Readonly<Vec3d>,
    radius: number,
  ): Promise<{ drawn: number; selfCoplanar: number; hiddenCracks: number }> {
    const t = this.internals(s.terrain);
    const last = this.last;
    const previous = this.previous;
    this.previous = null;
    const tiles = await this.draw(s.scene, s.camera, t.visible);
    const again = await this.draw(s.scene, s.camera, t.visible);
    let drawn = 0;
    let selfCoplanar = 0;
    for (let i = 0; i < tiles.depth.length; i++) {
      const a = tiles.depth[i]!;
      const b = again.depth[i]!;
      if (a <= 0) continue;
      drawn++;
      if (b > 0 && Math.abs(a - b) <= COPLANAR_EPSILON * Math.max(a, b)) selfCoplanar++;
    }
    let nearest: Mesh | null = null;
    let best = Infinity;
    for (const m of t.visible) {
      const d = (m.userData.origin as Vec3d).distanceTo(eye);
      if (d < best) {
        best = d;
        nearest = m;
      }
    }
    let hiddenCracks = 0;
    if (nearest) {
      const rest = new Set(t.visible);
      rest.delete(nearest);
      const saved = t.visible;
      t.visible = rest;
      try {
        // The lowest ground of all drawn tiles, the hidden one included.
        const shells = t.shellsShown;
        t.shellsShown = new Set();
        const low = Math.min(...[...saved].map((m) => m.userData.minHeight as number));
        hiddenCracks = (await this.after(s, eye, radius, low)).cracks;
        t.shellsShown = shells;
      } finally {
        t.visible = saved;
      }
    }
    this.last = last;
    this.previous = previous;
    return { drawn, selfCoplanar, hiddenCracks };
  }

  /**
   * A picture of the last frame's failures: the tiles in gray, coplanar pixels red, cracks
   * magenta, popped pixels (where `before` ran) yellow.
   */
  failureImage(): Uint8Array | null {
    if (!this.last) return null;
    const { tiles, shells } = this.last;
    const n = this.width * this.height;
    const out = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      const g = tiles.depth[i]! > 0 ? 40 + (tiles.rgb[i * 3 + 1]! >> 1) : 0;
      let r = g;
      let gg = g;
      let b = g;
      if (tiles.depth[i]! <= 0) {
        r = 255;
        b = 255;
        gg = 0;
      }
      if (shells && tiles.depth[i]! > 0 && shells.depth[i]! > 0) {
        const a = tiles.depth[i]!;
        const s = shells.depth[i]!;
        if (Math.abs(a - s) <= COPLANAR_EPSILON * Math.max(a, s)) {
          r = 255;
          gg = 0;
          b = 0;
        }
      }
      if (this.previous) {
        const p = this.previous;
        const d = Math.max(
          Math.abs(p[i * 3]! - tiles.rgb[i * 3]!),
          Math.abs(p[i * 3 + 1]! - tiles.rgb[i * 3 + 1]!),
          Math.abs(p[i * 3 + 2]! - tiles.rgb[i * 3 + 2]!),
        );
        if (d > POP_THRESHOLD) {
          r = 255;
          gg = 220;
          b = 0;
        }
      }
      out[i * 3] = r;
      out[i * 3 + 1] = gg;
      out[i * 3 + 2] = b;
    }
    return out;
  }

  dispose(): void {
    this.target.dispose();
    this.depthCopy.dispose();
    this.copyMaterial.dispose();
  }
}

/** Aims the scene's camera from the observer, as `WorldScene.render` does in observer mode. */
export function aimCamera(s: WorldScene): void {
  const o = s.observer;
  const cam = s.camera;
  cam.position.set(0, 0, 0);
  cam.up.set(o.up.x, o.up.y, o.up.z);
  cam.lookAt(o.forward.x, o.forward.y, o.forward.z);
  cam.near = o.near;
  cam.far = o.far;
  cam.fov = (o.fov * 180) / Math.PI;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}
