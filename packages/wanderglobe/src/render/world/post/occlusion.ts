/**
 * Screen-space occlusion near the eye (WP-2.258, P-081, D-1467): corners, the foot of a wall and
 * the narrow places between houses see less of the sky, and no material knows of its neighbors.
 * Three steps, on the depth the scene pass leaves behind:
 *
 * 1. **Occlusion**, at half the frame's resolution. A pixel's place and the normal of its surface
 *    come from the depth alone, the normal from the nearer neighbor on either axis, so that it is
 *    not bent at an edge. Twelve taps on a spiral within `radius` meters round the place, on the
 *    screen, ask how high what stands there reaches over the surface, less the farther off it is.
 *    The spiral turns from pixel to pixel in a pattern of 4 × 4 that stays put on the screen:
 *    nothing moves from frame to frame but the picture itself.
 * 2. **Smoothing** over the same 4 × 4 pixels, of one surface only, which evens the pattern out.
 * 3. **The final pass** (`postPipeline.ts`) reads the four pixels round its own that lie at its
 *    depth and darkens the scene before the air in front of it is added.
 *
 * Light from the sun reaches a corner as well as a field, and the finished picture no longer tells
 * it from the sky's: a pixel that is bright keeps a share of its light (`sun`).
 *
 * The targets hold how much is hidden, not how much is seen, so an empty one darkens nothing:
 * until the shaders are compiled the frame is drawn as without this stage.
 */
import {
  HalfFloatType,
  NearestFilter,
  NoBlending,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
  RGFormat,
  Vector2,
} from 'three/webgpu';
import type { Node, PerspectiveCamera, Texture, WebGPURenderer } from 'three/webgpu';
import {
  abs,
  clamp,
  cos,
  cross,
  dot,
  float,
  floor,
  Fn,
  If,
  int,
  ivec2,
  max,
  min,
  normalize,
  screenCoordinate,
  select,
  sin,
  smoothstep,
  sqrt,
  texture,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import type { ViewRays } from './viewRays';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type IV2 = Node<'ivec2'>;

export const OCCLUSION = {
  /** How far round a place something counts as standing over it (m). */
  radius: 2.2,
  /** The same on the screen, as a share of the frame's height at most: a wall at arm's length. */
  reach: 0.16,
  /** Taps per pixel and the angle from one to the next (rad): the golden one. */
  taps: 12,
  turn: 2.399963,
  /**
   * The sine of the angle over the surface under which nothing counts (13°): the open ground is a
   * mesh, and its hollows have creases.
   */
  low: 0.22,
  /**
   * The mean of the taps at which half of the sky counts as hidden. What is hidden rises quickly
   * from nothing, so that the foot of a wall shows across a street, and slowly toward all of it, so
   * that a gap behind a post is not black.
   */
  half: 0.11,
  /** The most that is taken of a pixel's light. */
  most: 0.85,
  /** The share of `range` from which it fades out. */
  fade: 0.6,
  /** Exposed luminance from which a pixel counts as lit by the sun and up to which it does more, */
  sun: [0.25, 1.1] as const,
  /** and the share of the darkening it is then spared. */
  spared: 0.45,
  /** Depths apart, as a share of `radius` or of the distance, at which two pixels are strangers. */
  apart: [0.3, 0.015] as const,
};

/** How much of the sky a tap hides: `v` from the place to it (m), `n` the surface's normal. */
export function tapHides(v: readonly [number, number, number], n: readonly number[]): number {
  const d = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  const over = (v[0] * n[0]! + v[1] * n[1]! + v[2] * n[2]!) / Math.max(d, 1e-4);
  const near = Math.max(0, 1 - (d / OCCLUSION.radius) ** 2);
  return near * Math.max(0, over - OCCLUSION.low);
}

function quadMaterial(name: string): NodeMaterial {
  const m = new NodeMaterial();
  m.name = name;
  m.blending = NoBlending;
  m.depthTest = false;
  m.depthWrite = false;
  return m;
}

const clampTexel = (texel: Node, last: Node): IV2 =>
  (clamp as unknown as (x: Node, low: Node, high: Node) => IV2)(texel, ivec2(0, 0), last);

const fetch = (map: Texture, texel: Node): V4 =>
  texture(map, texel).setSampler(false) as unknown as V4;

export class Occlusion {
  /** How far from the eye it is found (m); 0 leaves the stage out of the frame. */
  range = 0;
  /** The scene's word that nothing is that near (an eye high over the ground). */
  idle = false;
  /** Its weight (0 to 1), for a comparison side by side. */
  readonly amount = uniform(1);

  private readonly raw = Occlusion.target('post occlusion, raw');
  private readonly smooth = Occlusion.target('post occlusion');
  private readonly halfSize = uniform(new Vector2(1, 1));
  /** Pixels a meter takes at one meter's distance. */
  private readonly scale = uniform(1);
  private readonly far = uniform(1);
  private find: QuadMesh | null = null;
  private even: QuadMesh | null = null;

  /** Render passes of the stage, and its targets. */
  static readonly passes = 2;

  /**
   * @param depthAt The scene's reversed depth at a pixel.
   * @param rays The camera's rays, current.
   * @param fullSize The frame's size (pixels).
   */
  constructor(
    private readonly depthAt: (pixel: IV2) => F,
    private readonly rays: ViewRays,
    private readonly fullSize: Node<'vec2'> & { value: Vector2 },
  ) {}

  private static target(name: string): RenderTarget {
    const t = new RenderTarget(1, 1, {
      type: HalfFloatType,
      format: RGFormat,
      depthBuffer: false,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    });
    t.texture.name = name;
    return t;
  }

  /** Whether the final pass has the stage in it, drawn this frame or not. */
  get on(): boolean {
    return this.range > 0;
  }

  setSize(width: number, height: number): void {
    const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)];
    this.halfSize.value.set(w, h);
    this.raw.setSize(w, h);
    this.smooth.setSize(w, h);
  }

  /** Finds the frame's occlusion. Returns whether it drew. */
  render(renderer: WebGPURenderer, camera: PerspectiveCamera): boolean {
    this.far.value = this.idle ? 0 : this.range;
    if (this.idle) return false;
    this.scale.value = 0.5 * this.fullSize.value.y * camera.projectionMatrix.elements[5]!;
    if (!this.find) {
      const m = quadMaterial('post occlusion, raw');
      m.fragmentNode = this.findNode();
      this.find = new QuadMesh(m);
    }
    if (!this.even) {
      const m = quadMaterial('post occlusion');
      m.fragmentNode = this.evenNode();
      this.even = new QuadMesh(m);
    }
    renderer.setRenderTarget(this.raw);
    this.find.render(renderer);
    renderer.setRenderTarget(this.smooth);
    this.even.render(renderer);
    return true;
  }

  /** Camera-relative place (m, world axes) of the surface at a pixel. */
  private placeAt(pixel: V2, depth: F): V3 {
    return this.rays
      .ray(pixel.add(0.5).div(this.fullSize) as V2)
      .mul(this.rays.viewDepth(depth)) as V3;
  }

  private findNode(): V4 {
    const o = OCCLUSION;
    return Fn(() => {
      const low = ivec2(screenCoordinate.xy).toVar();
      const last = ivec2(this.fullSize).sub(1).toVar();
      const pixel = clampTexel(low.mul(2), last).toVar();
      const depth = this.depthAt(pixel).toVar();
      const z = select(depth.greaterThan(0), this.rays.viewDepth(depth), float(1e7)).toVar();
      const hidden = float(0).toVar();
      If(z.lessThan(this.far), () => {
        const at = this.placeAt(vec2(pixel) as V2, depth).toVar();
        // The surface's normal from the neighbor nearer in depth on either axis.
        const step = (i: number, j: number): V3 => {
          const side = (s: number) => {
            const q = clampTexel(pixel.add(ivec2(i * s, j * s)), last).toVar();
            const d = this.depthAt(q).toVar();
            return { away: abs(this.rays.viewDepth(d).sub(z)), v: this.placeAt(vec2(q) as V2, d) };
          };
          const [a, b] = [side(1), side(-1)];
          return select(a.away.lessThan(b.away), a.v.sub(at), at.sub(b.v)) as V3;
        };
        const n = normalize(cross(step(0, 1), step(1, 0))).toVar();
        n.assign(select(dot(n, at).greaterThan(0), n.negate(), n));
        const wide = min(this.scale.mul(o.radius).div(z), this.fullSize.y.mul(o.reach)).toVar();
        // The pattern of 4 × 4: sixteen turns of the spiral, neighbors far apart, and as many places
        // of its taps between one ring and the next.
        const cell = low.x.bitAnd(3).add(low.y.bitAnd(3).mul(4)).toVar();
        const turn = float(cell.mul(int(7)).bitAnd(15))
          .div(16)
          .mul(2 * Math.PI)
          .toVar();
        const shift = float(cell.mul(int(11)).add(int(5)).bitAnd(15))
          .add(0.5)
          .div(16)
          .toVar();
        for (let k = 0; k < o.taps; k++) {
          const a = turn.add(k * o.turn);
          const r = shift.add(k).div(o.taps).mul(wide);
          const q = clampTexel(
            ivec2(
              floor(
                vec2(pixel)
                  .add(0.5)
                  .add(vec2(cos(a), sin(a)).mul(r)),
              ),
            ),
            last,
          ).toVar();
          const d = this.depthAt(q).toVar();
          const v = this.placeAt(vec2(q) as V2, d)
            .sub(at)
            .toVar();
          const away = dot(v, v).toVar();
          const near = max(float(1).sub(away.div(o.radius * o.radius)), 0);
          const over = dot(v, n).div(sqrt(max(away, 1e-8)));
          hidden.addAssign(near.mul(max(over.sub(o.low), 0)));
        }
        hidden.divAssign(o.taps);
        hidden.assign(
          hidden
            .div(hidden.add(o.half))
            .mul(smoothstep(this.far.mul(o.fade), this.far, z).oneMinus()),
        );
      });
      return vec4(hidden, min(z, 6e4), 0, 1);
    })() as V4;
  }

  /** How alike the depths of two pixels are (0 to 1). */
  private static alike(a: F, b: F): F {
    const wide = max(float(OCCLUSION.apart[0] * OCCLUSION.radius), b.mul(OCCLUSION.apart[1]));
    const m = a.sub(b).div(wide).toVar();
    return float(1).div(m.mul(m).mul(m).mul(m).add(1)) as F;
  }

  private evenNode(): V4 {
    return Fn(() => {
      const low = ivec2(screenCoordinate.xy).toVar();
      const last = ivec2(this.halfSize).sub(1).toVar();
      const own = fetch(this.raw.texture, low).toVar();
      const sum = float(0).toVar();
      const weight = float(1e-4).toVar();
      If(own.y.lessThan(this.far), () => {
        for (let j = -2; j < 2; j++)
          for (let i = -2; i < 2; i++) {
            const t = fetch(this.raw.texture, clampTexel(low.add(ivec2(i, j)), last)).toVar();
            const w = Occlusion.alike(t.y as F, own.y as F).toVar();
            sum.addAssign(t.x.mul(w));
            weight.addAssign(w);
          }
      });
      return vec4(sum.div(weight), own.y, 0, 1);
    })() as V4;
  }

  /**
   * What is left (0 to 1) of the light of a pixel of exposed luminance `bright` at reversed depth
   * `depth`. Call inside a shader function.
   */
  left(pixel: IV2, depth: F, bright: F): F {
    const o = OCCLUSION;
    const left = float(1).toVar();
    const z = select(depth.greaterThan(0), this.rays.viewDepth(depth), float(1e7)).toVar();
    If(z.lessThan(this.far), () => {
      const last = ivec2(this.halfSize).sub(1).toVar();
      // A half-size pixel stands where the first of its four does; the smoothing's box lies half a
      // pixel before its middle.
      const at = vec2(pixel).mul(0.5).add(0.5).toVar();
      const base = floor(at).toVar();
      const f = at.sub(base).toVar();
      const sum = float(0).toVar();
      const weight = float(1e-4).toVar();
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const t = fetch(
            this.smooth.texture,
            clampTexel(ivec2(base).add(ivec2(i, j)), last),
          ).toVar();
          const even = (i ? f.x : f.x.oneMinus()).mul(j ? f.y : f.y.oneMinus());
          const w = even
            .add(0.02)
            .mul(Occlusion.alike(t.y as F, z as F))
            .toVar();
          sum.addAssign(t.x.mul(w));
          weight.addAssign(w);
        }
      const spared = smoothstep(o.sun[0], o.sun[1], bright).mul(o.spared).oneMinus();
      left.assign(sum.div(weight).mul(o.most).mul(spared).mul(this.amount).oneMinus());
    });
    return left as F;
  }

  /** Frees the targets' memory; the next frame allocates them again. */
  release(): void {
    this.raw.dispose();
    this.smooth.dispose();
  }

  dispose(): void {
    this.release();
    for (const q of [this.find, this.even]) (q?.material as NodeMaterial | undefined)?.dispose();
    this.find = this.even = null;
  }
}
