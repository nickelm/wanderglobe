/**
 * Bands of light in the air (WP-2.166): every trace of a scene in one mesh and one draw, laid anew
 * each frame. Two kinds of band:
 *
 * - **A sheet** between an edge's two ends, as the edge swept it: layered bands of color with torn
 *   borders, brightest at the outer end.
 * - **A line** along a path, turned to the eye wherever that is (in the vertex shader), so that a
 *   sweep seen from its side is no hair: a crisp core, a body and a soft rim.
 *
 * Both thin out as they age and are torn away from the oldest end. The color covers as well as it
 * shines (premultiplied: `one, one minus source alpha`): light alone would be lost before a bright
 * sky. It is written before the tone mapping, unlit and without fog.
 *
 * The vertices are measured from the mesh's own place, which its owner puts relative to the eye
 * (Rule 4). A frame writes into the same arrays and nothing is made after the constructor.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  float,
  Fn,
  mix,
  modelWorldMatrix,
  screenSize,
  sin,
  smoothstep,
  uniformArray,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import type { TraceColors } from '../../game/combat';

/** The most vertices a frame may have; what is more is left out. */
export const MOST_VERTICES = 12000;
/** Half the width of the thinnest line that is drawn (px). */
const THINNEST = 1.6;
/** Different sets of colors in one scene. */
const PALETTES = 12;

/** The colors of the bands and the motes, by number, shared by both materials. */
export class TracePalette {
  private readonly known = new Map<TraceColors, number>();
  private readonly colors = Array.from({ length: PALETTES * 3 }, () => new Vector3());
  readonly node = uniformArray(this.colors, 'vec3');

  /** The number of a set of colors; a new one is taken in. */
  index(c: TraceColors): number {
    const have = this.known.get(c);
    if (have !== undefined) return have;
    const i = this.known.size % PALETTES;
    [c.core, c.body, c.rim].forEach((hex, k) => {
      const l = new Color(hex);
      this.colors[i * 3 + k].set(l.r, l.g, l.b);
    });
    this.known.set(c, i);
    return i;
  }

  /** One of a set's three colors in a shader: 0 the core, 1 the body, 2 the rim. */
  color(index: Node<'float'>, which: 0 | 1 | 2): Node<'vec3'> {
    return this.node.element(
      index
        .mul(3)
        .add(which + 0.5)
        .toInt(),
    ) as unknown as Node<'vec3'>;
  }
}

/** What the material adds to its colors: brighter than white is for the tone mapping. */
export const GLOW = { core: 2.6, body: 1.25, rim: 0.85 } as const;

/** Lays three layers over each other: color times cover, and the cover. */
export function layered(
  colors: readonly [Node<'vec3'>, Node<'vec3'>, Node<'vec3'>],
  core: Node<'float'>,
  body: Node<'float'>,
  rim: Node<'float'>,
): Node<'vec4'> {
  const [c, b, r] = colors;
  let rgb = r.mul(GLOW.rim).mul(rim) as Node<'vec3'>;
  let cover = rim as Node<'float'>;
  rgb = mix(rgb, b.mul(GLOW.body), body) as Node<'vec3'>;
  cover = mix(cover, float(1), body) as Node<'float'>;
  rgb = mix(rgb, c.mul(GLOW.core), core) as Node<'vec3'>;
  cover = mix(cover, float(1), core) as Node<'float'>;
  return vec4(rgb, cover) as Node<'vec4'>;
}

/** The blending both materials have. */
export function lightMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  m.name = 'fight light';
  m.blending = CustomBlending;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  return m;
}

export class Ribbons {
  readonly mesh: Mesh;
  /** Of the frame that is laid. */
  vertices = 0;
  triangles = 0;
  private readonly place = new Float32Array(MOST_VERTICES * 4);
  private readonly way = new Float32Array(MOST_VERTICES * 4);
  private readonly look = new Float32Array(MOST_VERTICES * 4);
  private readonly index = new Uint16Array(MOST_VERTICES * 3);
  private readonly attributes: BufferAttribute[];
  private readonly ranges = [0, 1, 2, 3].map(() => ({ start: 0, count: 0 }));
  /** Whether the next pair goes on from the last one. */
  private open = false;
  private palette = 0;
  private seed = 0;

  constructor(private readonly palettes: TracePalette) {
    const g = new BufferGeometry();
    const own = (a: Float32Array | Uint16Array, size: number) => {
      const at = new BufferAttribute(a, size);
      at.setUsage(DynamicDrawUsage);
      return at;
    };
    this.attributes = [own(this.place, 4), own(this.way, 4), own(this.look, 4), own(this.index, 1)];
    g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
    g.setAttribute('tracePlace', this.attributes[0]);
    g.setAttribute('traceWay', this.attributes[1]);
    g.setAttribute('traceLook', this.attributes[2]);
    g.setIndex(this.attributes[3]);
    this.mesh = new Mesh(g, this.material());
    this.mesh.name = 'traces';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  /** Begins a frame: nothing is laid. */
  begin(): void {
    this.vertices = this.triangles = 0;
    this.open = false;
  }

  /** Begins a band in these colors; `seed` says where it is torn. */
  band(colors: TraceColors, seed: number): void {
    this.open = false;
    this.palette = this.palettes.index(colors);
    this.seed = seed;
  }

  /**
   * The next place of a sheet: its inner and its outer end in `ends` at `o`, how old it is (0 to 1,
   * gone), how far along the band (m), and how dense (0 to 1).
   */
  sheet(
    ends: ArrayLike<number>,
    o: number,
    width: number,
    age: number,
    along: number,
    dense: number,
  ): void {
    if (!this.room()) return;
    for (let side = 0; side < 2; side++) {
      const i = this.vertices++ * 4;
      for (let k = 0; k < 3; k++) {
        const outer = ends[o + 3 + k];
        this.place[i + k] = side === 1 ? outer : outer + (ends[o + k] - outer) * width;
        this.way[i + k] = 0;
      }
      this.place[i + 3] = age;
      this.way[i + 3] = 0;
      this.look[i] = side;
      this.look[i + 1] = along + this.seed;
      // A sheet has its colors' number and 32.
      this.look[i + 2] = this.palette + 32;
      this.look[i + 3] = dense;
    }
    this.join();
  }

  /** The next place of a line: where it is, which way it goes, and half its width (m). */
  line(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    half: number,
    age: number,
    along: number,
    dense: number,
  ): void {
    if (!this.room()) return;
    for (let side = -1; side < 2; side += 2) {
      const i = this.vertices++ * 4;
      this.place[i] = x;
      this.place[i + 1] = y;
      this.place[i + 2] = z;
      this.place[i + 3] = age;
      this.way[i] = dx;
      this.way[i + 1] = dy;
      this.way[i + 2] = dz;
      this.way[i + 3] = side * half;
      this.look[i] = side;
      this.look[i + 1] = along + this.seed;
      this.look[i + 2] = this.palette;
      this.look[i + 3] = dense;
    }
    this.join();
  }

  /** Ends the frame: what was laid is handed over. */
  end(): void {
    const used = [
      this.vertices * 4,
      this.vertices * 4,
      this.vertices * 4,
      // The index goes over in pairs.
      this.triangles * 3 + ((this.triangles * 3) % 2),
    ];
    this.mesh.visible = this.triangles > 0;
    if (this.triangles === 0) return;
    this.mesh.geometry.setDrawRange(0, this.triangles * 3);
    for (let i = 0; i < 4; i++) {
      const a = this.attributes[i];
      const r = this.ranges[i];
      r.count = used[i];
      a.updateRanges.length = 0;
      a.updateRanges.push(r);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicNodeMaterial).dispose();
    this.mesh.removeFromParent();
  }

  private room(): boolean {
    if (this.vertices + 2 <= MOST_VERTICES) return true;
    this.open = false;
    return false;
  }

  private join(): void {
    if (this.open) {
      const v = this.vertices - 4;
      const o = this.triangles * 3;
      this.index[o] = v;
      this.index[o + 1] = v + 1;
      this.index[o + 2] = v + 2;
      this.index[o + 3] = v + 1;
      this.index[o + 4] = v + 3;
      this.index[o + 5] = v + 2;
      this.triangles += 2;
    }
    this.open = true;
  }

  private material(): MeshBasicNodeMaterial {
    const m = lightMaterial();
    const place = attribute<'vec4'>('tracePlace', 'vec4');
    const way = attribute<'vec4'>('traceWay', 'vec4');
    const look = attribute<'vec4'>('traceLook', 'vec4');
    // Half its width in pixels. A line too thin to draw is drawn as thin as can be and paler, or
    // it would break up into dots.
    const world = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz;
    const pixels = way.w
      .abs()
      .mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y)
      .mul(screenSize.y.mul(0.5))
      .div(cameraPosition.sub(world).length().max(0.05));
    const widened = float(THINNEST).div(pixels.max(0.02)).max(1);
    m.positionNode = Fn(() => {
      const p = place.xyz;
      const eye = cameraPosition.sub(world);
      // Across the line and across the way to the eye; a line that points at it has no width.
      const across = way.xyz.cross(eye);
      const long = across.length().max(1e-6);
      return p.add(across.div(long).mul(way.w).mul(widened));
    })();
    const v = varying(look.x);
    const s = varying(look.y);
    const dense = varying(look.w);
    const age = varying(place.w);
    const pale = varying(mix(float(1).div(widened), float(1), smoothstep(15.5, 16.5, look.z)));
    const sheet = varying(smoothstep(15.5, 16.5, look.z));
    const which = look.z.sub(smoothstep(15.5, 16.5, look.z).mul(32));
    const colors = [0, 1, 2].map((k) =>
      varying(this.palettes.color(which as Node<'float'>, k as 0 | 1 | 2)),
    ) as unknown as [Node<'vec3'>, Node<'vec3'>, Node<'vec3'>];
    m.outputNode = Fn(() => {
      // Slow waves along the band: where its borders are torn. The same in every frame.
      const wave = sin(s.mul(7.1))
        .add(sin(s.mul(17.3).add(1.7)).mul(0.6))
        .add(sin(s.mul(37.9).add(v.mul(3)).add(4.1)).mul(0.35))
        .mul(0.25);
      const left = float(1).sub(age).saturate();

      // The line: |v| from its middle to its rim.
      const d = v.abs();
      const thin = left.mul(0.85).add(0.15);
      const lCore = smoothstep(0.2, 0.11, d.div(thin)).mul(smoothstep(0.1, 0.55, left));
      const lBody = smoothstep(0.52, 0.34, d.div(thin).add(wave.mul(0.18)));
      const soft = float(1).sub(d).saturate();
      const lRim = soft.mul(soft).mul(0.75);

      // The sheet: v from the inner end to the outer. Its borders draw back outward as it ages.
      const from = age.mul(0.55);
      const inner = v.sub(from).add(wave.mul(0.11));
      const sRim = smoothstep(0.02, 0.4, inner).mul(0.6);
      const sBody = smoothstep(0.42, 0.5, inner)
        .mul(0.5)
        .add(smoothstep(0.66, 0.72, inner).mul(0.4));
      const sCore = smoothstep(0.9, 0.96, inner)
        .mul(smoothstep(0.35, 0.8, left))
        .mul(0.85);
      // Thin gaps along the sweep, like the grain of a brush.
      const grain = sin(v.mul(31).add(sin(s.mul(2.3)).mul(1.3)))
        .mul(0.5)
        .add(0.5);
      const brushed = mix(float(1), grain.mul(0.7).add(0.3), age.mul(0.7).add(0.3));

      const core = mix(lCore, sCore, sheet);
      const body = mix(lBody, sBody.mul(brushed), sheet).mul(dense);
      const rim = mix(lRim, sRim.mul(brushed), sheet).mul(dense);
      const all = layered(
        colors,
        core.mul(dense.mul(1.25).min(1)) as Node<'float'>,
        body as Node<'float'>,
        rim as Node<'float'>,
      );
      // Torn away from the oldest end, and soft in the last moment.
      const torn = smoothstep(0, 0.22, left.add(wave.mul(0.24).mul(age)));
      return all.mul(torn).mul(pale);
    })() as unknown as Node<'vec4'>;
    m.colorNode = vec3(1);
    return m;
  }
}
