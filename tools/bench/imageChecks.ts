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
 *
 * On the CDLOD terrain (WP-2.13c) the tiles are the shared grid's one draw and its instances,
 * drawn without skirts, so a crack is a hole in the surface itself. Two more checks run there
 * (WP-2.13d):
 * - **T-junctions.** Every drawn leaf's edges and corners against the cut's rules
 *   (`cutJunctionErrors` in lodCut.ts): levels within one, the morphs of shared edges equal,
 *   a leaf flat on its parent's surface where it meets a coarser one. Target: zero.
 * - **Pops of the selection.** The pop check's picture with the morph's own step taken out:
 *   this frame's leaves drawn with the previous frame's morphs (a leaf split this frame at 0,
 *   one merged at 1), against the previous frame's leaves as they were drawn, each picture
 *   with only the leaves the other frame drew too, or drew the parent or a child of (a leaf
 *   that came into view is no pop). What differs is what splits and merges changed, which by
 *   the cut's rules is nothing. Target: zero.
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
import { Vec3d as Vec3dClass } from '../../src/core/vec3d';
import type { Vec3d } from '../../src/core/vec3d';
import { tileAngularDistance, tileQuad } from '../../src/render/common/terrain/quadtree';
import { placeCameraRelative } from '../../src/render/common/cameraRelative';
import {
  childTiles,
  parentTile,
  tileKeyString,
  tileSampleDirection,
  TILE_TEXELS,
} from '../../src/core/tiles';
import type { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import { cutJunctionErrors } from '../../src/render/common/terrain/lodCut';
import { dataTileFor, facetSampler } from '../../src/render/common/terrain/tileMesh';
import type { CutLeaf } from '../../src/render/common/terrain/lodCut';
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
  /** The CDLOD terrain's T-junctions (edges and corners breaking the cut's rules); -1 for meshes. */
  junctions: number;
  /** Pixels the selection alone changed (the morph's step taken out); -1 for meshes. */
  selectionPopped: number;
  selectionPopMax: number;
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
  /** The CDLOD terrain's leaves of the previous checked frame, with their morphs as drawn. */
  private lastLeaves: readonly CutLeaf[] | null = null;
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
    aimCamera(s);
    const cut = s.terrain.cutMeshes;
    if (cut.length) {
      // The instances still hold last frame's leaves; only the anchors move to this eye.
      s.terrain.placeFrames(eye);
      this.previous = (await this.draw(s.scene, s.camera, cut)).rgb;
      return;
    }
    for (const m of t.visible) placeCameraRelative(m, m.userData.origin as Vec3d, eye);
    this.previous = (await this.draw(s.scene, s.camera, t.visible)).rgb;
  }

  /** The drawn tiles (the shared grid's draw, or the meshes) and the shells drawn with them. */
  private tilesOf(s: WorldScene): { tiles: Iterable<Object3D>; shells: Object3D[] } {
    const cut = s.terrain.cutMeshes;
    const t = this.internals(s.terrain);
    if (cut.length) {
      const shell = s.terrain.cutShellMesh;
      return { tiles: cut, shells: shell && shell.visible ? [shell] : [] };
    }
    return { tiles: t.visible, shells: [...t.shellsShown] };
  }

  /**
   * After the frame: the three checks on what it drew. `interiors` (the tunnels' and the
   * openings' groups, WP-2.35a) are drawn with the tiles for the crack check, so a pixel that
   * looks through an opening must find the interior behind it, or it counts as a crack.
   */
  async after(
    s: WorldScene,
    eye: Readonly<Vec3d>,
    radius: number,
    lowest?: number,
    interiors: readonly Object3D[] = [],
  ): Promise<CheckFrame> {
    const t = this.internals(s.terrain);
    const drawn = this.tilesOf(s);
    const shown: Object3D[] = [];
    for (const g of interiors)
      if (g.visible)
        g.traverse((o) => {
          if (o !== g && o.visible) shown.push(o);
        });
    const tiles = await this.draw(s.scene, s.camera, [...drawn.tiles, ...shown]);
    const shells = drawn.shells.length ? await this.draw(s.scene, s.camera, drawn.shells) : null;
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
    if (lowest === undefined && s.terrain.drawsCut)
      for (const l of s.terrain.drawnLeaves())
        low = Math.min(low, s.terrain.leafMinHeight(l.tile) ?? Infinity);
    else if (lowest === undefined)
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
        if (tiles.depth[j * this.width + i]! <= 0) {
          cracks++;
          // CRACK_DEBUG=1: the drawn leaves within 50 m of the first holes' ground (WP-2.13d).
          if (process.env.CRACK_DEBUG === '1' && cracks <= 3 && s.terrain.drawsCut) {
            // Where the ground beside the hole is: the depth of the pixel above (reversed, so
            // near / depth is the distance along the view axis), along this ray.
            const above =
              tiles.depth[(j - 1) * this.width + i]! > 0
                ? tiles.depth[(j - 1) * this.width + i]!
                : 0;
            const axial = above > 0 ? cam.near / above : hit;
            const along =
              above > 0 ? axial / Math.max(1e-6, -(m[8]! * dx + m[9]! * dy + m[10]! * dz)) : hit;
            const p = eye
              .clone()
              .addScaled(new Vec3dClass(dx, dy, dz), along)
              .normalize();
            const near = s.terrain
              .drawnLeaves()
              .map((l) => ({ l, a: tileAngularDistance(tileQuad(l.tile), p) * radius }))
              .filter((x) => x.a < 150)
              .sort((a, b) => a.a - b.a);
            console.log(`crack at (${i}, ${j}), ground beside it ${along.toFixed(0)} m away:`);
            for (const { l, a } of near)
              console.log(
                `  ${l.tile.face}/${l.tile.level}/${l.tile.x}/${l.tile.y} at ${a.toFixed(1)} m: morph ${l.morph}, ` +
                  `edges ${l.edges.join(' ')}, corners ${l.corners.join(' ')}, coarser ${l.coarser.join(' ')}`,
              );
            traceRay(s, eye, new Vec3dClass(dx, dy, dz), hit, radius);
          }
        }
      }
    }

    const [popped, popMax] = this.previous ? changed(this.previous, tiles.rgb) : [0, 0];
    // The CDLOD terrain: its T-junctions, and the pops of the selection alone.
    let junctions = -1;
    let selectionPopped = -1;
    let selectionPopMax = -1;
    if (s.terrain.drawsCut) {
      const all = s.terrain.lodCut.leaves();
      junctions = cutJunctionErrors(all, s.terrain.drawnLeaves());
      if (this.previous && this.lastLeaves) {
        // Leaves of either frame that the other drew too, or whose parent or child it drew: a
        // leaf that came into view this frame (a turn, a step forward) is no pop, and leaving it
        // out of both pictures keeps it from hiding ground behind it in one of them.
        const now = s.terrain.drawnLeaves();
        const keysOf = (ls: readonly CutLeaf[]) => new Set(ls.map((l) => tileKeyString(l.tile)));
        const seen = (keys: Set<string>) => (l: CutLeaf) =>
          keys.has(tileKeyString(l.tile)) ||
          (l.tile.level > 0 && keys.has(tileKeyString(parentTile(l.tile)!))) ||
          childTiles(l.tile).some((c) => keys.has(tileKeyString(c)));
        const before = keysOf(this.lastLeaves);
        const after = keysOf(now);
        s.terrain.showLeaves(this.lastLeaves.filter(seen(after)));
        const was = await this.draw(s.scene, s.camera, drawn.tiles);
        s.terrain.showLeaves(s.terrain.drawnLeaves(true).filter(seen(before)));
        const held = await this.draw(s.scene, s.camera, drawn.tiles);
        s.terrain.showLeaves(now);
        [selectionPopped, selectionPopMax] = changed(was.rgb, held.rgb);
      }
      this.lastLeaves = s.terrain.drawnLeaves();
    }
    return {
      coplanar,
      overlap,
      cracks,
      mustHit,
      popped,
      popMax,
      junctions,
      selectionPopped,
      selectionPopMax,
    };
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
    const tilesNow = this.tilesOf(s).tiles;
    const tiles = await this.draw(s.scene, s.camera, tilesNow);
    const again = await this.draw(s.scene, s.camera, tilesNow);
    let drawn = 0;
    let selfCoplanar = 0;
    for (let i = 0; i < tiles.depth.length; i++) {
      const a = tiles.depth[i]!;
      const b = again.depth[i]!;
      if (a <= 0) continue;
      drawn++;
      if (b > 0 && Math.abs(a - b) <= COPLANAR_EPSILON * Math.max(a, b)) selfCoplanar++;
    }
    if (s.terrain.drawsCut) {
      // The leaf nearest the eye left out of the instances.
      const leaves = s.terrain.drawnLeaves();
      let near = -1;
      let best = Infinity;
      leaves.forEach((l, k) => {
        const d = tileSampleDirection(l.tile, TILE_TEXELS / 2, TILE_TEXELS / 2)
          .scale(radius)
          .distanceTo(eye);
        if (d < best) {
          best = d;
          near = k;
        }
      });
      let hiddenCracks = 0;
      if (near >= 0) {
        const low = Math.min(...leaves.map((l) => s.terrain.leafMinHeight(l.tile) ?? Infinity));
        s.terrain.showLeaves(leaves.filter((_, k) => k !== near));
        const shellMesh = s.terrain.cutShellMesh;
        const shellShown = shellMesh?.visible ?? false;
        if (shellMesh) shellMesh.visible = false;
        try {
          hiddenCracks = (await this.after(s, eye, radius, low)).cracks;
        } finally {
          if (shellMesh) shellMesh.visible = shellShown;
          s.terrain.showLeaves(leaves);
        }
      }
      this.last = last;
      this.previous = previous;
      return { drawn, selfCoplanar, hiddenCracks };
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

/** Pixels whose color changed by more than POP_THRESHOLD in a channel, and the largest change. */
function changed(
  a: Uint8Array,
  b: Uint8Array,
  counts: (pixel: number) => boolean = () => true,
): [number, number] {
  let popped = 0;
  let popMax = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (!counts(i / 3)) continue;
    const d = Math.max(
      Math.abs(a[i]! - b[i]!),
      Math.abs(a[i + 1]! - b[i + 1]!),
      Math.abs(a[i + 2]! - b[i + 2]!),
    );
    if (d > POP_THRESHOLD) popped++;
    if (d > popMax) popMax = d;
  }
  return [popped, popMax];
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

/**
 * CRACK_DEBUG (WP-2.42): the leaves along a crack pixel's own ray, from the eye to where it meets
 * the floor sphere, each with how far the ray passes over the leaf's own surface at morph 1 (the
 * CPU twin's facets, `facetSampler`): where the ray dips under the surface of a drawn leaf, some
 * triangle should have covered the pixel.
 */
function traceRay(
  s: WorldScene,
  eye: Readonly<Vec3d>,
  d: Readonly<Vec3d>,
  hit: number,
  radius: number,
): void {
  const opts = s.terrain.meshOptions();
  if (!opts) return;
  const leaves = s.terrain.drawnLeaves().map((l) => ({ l, q: tileQuad(l.tile) }));
  const samplers = new Map<string, ((dir: Readonly<Vec3d>) => number) | null>();
  const p = new Vec3dClass();
  let last = '';
  let lowest = { gap: Infinity, at: 0, key: '' };
  let under = '';
  const runs: string[] = [];
  const step = 0.25;
  for (let t = 1; t <= hit; t += t < 2000 ? step : 4) {
    p.copy(eye).addScaled(d, t);
    const dir = p.clone().normalize();
    const found = leaves.find((x) => tileAngularDistance(x.q, dir) === 0);
    const key = found ? tileKeyString(found.l.tile) : 'none';
    let gap = NaN;
    if (found) {
      let f = samplers.get(key);
      if (f === undefined) {
        const data = s.terrain.dataTile(dataTileFor(found.l.tile));
        f = data ? facetSampler(found.l.tile, data, opts) : null;
        samplers.set(key, f);
      }
      if (f) gap = p.length() - radius - f(dir);
      if (gap < lowest.gap) lowest = { gap, at: t, key };
      if (gap < 0 && !under) under = `${t.toFixed(2)} m in ${key} (${gap.toFixed(3)} m)`;
    }
    if (key !== last) {
      runs.push(
        `${t.toFixed(1)} m ${key}${Number.isFinite(gap) ? ` (${gap.toFixed(2)} m over)` : ''}`,
      );
      last = key;
    }
  }
  console.log(`  along the ray: ${runs.join(', ')}`);
  console.log(
    `  lowest over a drawn leaf's own surface: ${lowest.gap.toFixed(3)} m at ${lowest.at.toFixed(2)} m in ${lowest.key}; first under it: ${under || 'never'}`,
  );
}
