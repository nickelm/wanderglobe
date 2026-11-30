/**
 * Roads and settlement lights in the terrain fragment shader.
 *
 * - **Roads** use the river machinery: exact distance to segment lists per
 *   tile (RiverTables). A segment with a negative width is concrete (paved
 *   yards); others are roads, each with its surface (RoadSurface: setts, gravel or
 *   dirt) packed into its width as the tables' segment code. Roads narrower than
 *   `minPixels` are drawn that wide at `legibility` strength.
 * - **Causeways**: a segment's code also carries its fill where it runs on a
 *   causeway (`roadCode`); its fill banks, found by distance, by a facet
 *   facing away from the road and by its slope, are faced in dressed stone
 *   (`masonry`), courses by elevation and joints along the segment.
 * - **Tunnel mouths** (`tunnelHole`): where the road tables come as `TunnelTables`,
 *   chords from each portal into the hill follow the roads' segments in the same
 *   buffers, with lists of their own; the terrain discards ground inside a bore there.
 * - **Lights** are disks of warm light per settlement, with a
 *   smooth falloff, in tiered lists (LightTables). A rural glow from the
 *   graph's habitability map, broken into village-sized speckles, fills the
 *   land between towns. The terrain adds both on the night side only.
 * - **Built-up patches** ride on the same records: each town
 *   and industrial site is a patch of roofs and walls (or concrete) in the
 *   terrain by day, in place of instanced buildings.
 */
import { Color, StorageBufferAttribute } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  cross,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  mod,
  normalize,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  storage,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { CityGround } from '../city/cityGround';
import { tileForDirection, tileKey, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { hexToLinear } from '../../common/models/palettes';
import { SEGMENT_CODE_STRIDE } from '../../common/water/riverTables';
import type { RiverRange } from '../../common/water/riverTables';
import { CORRIDOR_BANKS } from '../../../world/edits/corridor';
import { URBAN_VERTICES } from '../../../world/graph/graph';
import { FILL_STEP, SURFACE_CODES } from './causeways';
import { localFrame } from './infraScene';
import { MOUTH_FRONT_FLOOR, MOUTH_OVERLAP, TUNNEL } from './tunnelRecords';
import type { SegmentBuffers } from './tunnelTables';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** How roads are drawn; shared across materials, so GUI settings survive world changes. */
export class RoadStyle {
  readonly minPixels = uniform(1.4);
  readonly legibility = uniform(0.65);
  /** 0 hides roads and pavement. */
  readonly enabled = uniform(1);
  /** Night light strength; 0 turns lights off. */
  readonly lights = uniform(1);
}

export class RoadShading {
  private readonly segments;
  private readonly lists;

  /**
   * `tables` are the road tables, or `TunnelTables` holding them and the tunnel mouths
   * after them (`tunnelHole`).
   */
  constructor(
    tables: SegmentBuffers | null,
    private readonly radius: number,
    readonly style = new RoadStyle(),
  ) {
    const segs = tables?.segments ?? new Float32Array(8);
    const lists = tables?.lists ?? new Uint32Array(1);
    this.segments = storage(
      new StorageBufferAttribute(segs, 4),
      'vec4',
      segs.length / 4,
    ).toReadOnly();
    this.lists = storage(new StorageBufferAttribute(lists, 1), 'uint', lists.length).toReadOnly();
  }

  /**
   * (coverage, concrete, shoulder, surface) at a planet-centered position: coverage 0..1
   * by any segment, how much of that is concrete, the dark shoulder outside
   * wide concrete (paved yards): a band SHOULDER_WIDTH m wide, at least
   * SHOULDER_PIXELS wide on screen, so a yard reads from the air; and the RoadSurface
   * code of the segment that covers most (the better road where two cover alike).
   */
  coverage(
    planetPosition: V3,
    start: F,
    count: F,
    footprint: F,
    gate?: Node<'bool'>,
    bank?: CausewayBank,
  ): V4 {
    return Fn(() => {
      const p = normalize(planetPosition);
      const fp = max(footprint, 0.05);
      const cover = float(0).toVar();
      const concrete = float(0).toVar();
      const shoulder = float(0).toVar();
      const surface = float(0).toVar();
      const best = float(-1).toVar();
      const band = max(float(SHOULDER_WIDTH), fp.mul(SHOULDER_PIXELS));
      const first = int(start);
      // No segments where the gate fails (e.g. at sea), or with roads hidden.
      const run = this.style.enabled.greaterThan(0);
      const end = select(gate ? gate.and(run) : run, int(count), int(0));
      Loop({ start: int(0), end, type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.segments.element(id.mul(2));
        const b = this.segments.element(id.mul(2).add(1));
        const ab = b.xyz.sub(a.xyz);
        const t = clamp(dot(p.sub(a.xyz), ab).div(max(dot(ab, ab), 1e-20)), 0, 1);
        const d = length(p.sub(a.xyz.add(ab.mul(t)))).mul(this.radius);
        const { signed, halfWidth, code: packed } = decodeWidth(a.w, b.w, t);
        const steps = floor(packed.div(SURFACE_CODES));
        const code = packed.sub(steps.mul(SURFACE_CODES));
        if (bank) {
          // A causeway's fill bank: beyond the formation's edge, out to the fill's run (and
          // the fade), on a facet that faces away from the road and slopes like a bank.
          const fill = steps.mul(FILL_STEP);
          const away = d.sub(halfWidth);
          const reach = fill.mul(CORRIDOR_BANKS.fillRun).add(CORRIDOR_BANKS.fade * 0.5);
          const out = normalize(p.sub(a.xyz.add(ab.mul(t))));
          const level = bank.normal.sub(bank.up.mul(dot(bank.normal, bank.up)));
          const facing = dot(level, out).div(max(length(level), 1e-4));
          const face = step(0.5, fill)
            .mul(smoothstep(0.1, 0.6, away))
            .mul(float(1).sub(smoothstep(reach.sub(2), reach, away)))
            .mul(smoothstep(0.35, 0.65, facing))
            .mul(smoothstep(BANK_STEEP[0], BANK_STEEP[1], bank.steep));
          // Along the segment in whole blocks, so joints meet where segments do.
          const blocks = max(floor(length(ab).mul(this.radius).div(MASONRY.block).add(0.5)), 1);
          bank.along.assign(select(face.greaterThan(bank.face), t.mul(blocks), bank.along));
          bank.face.assign(max(bank.face, face));
        }
        const drawn = max(halfWidth, fp.mul(this.style.minPixels).mul(0.5));
        const strength = mix(min(halfWidth.div(drawn), 1), float(1), this.style.legibility);
        const c = clamp(float(0.5).sub(d.sub(drawn).div(fp)), 0, 1).mul(strength);
        cover.assign(max(cover, c));
        concrete.assign(max(concrete, select(signed.lessThan(0), c, float(0))));
        // The surface of the most covering segment; a lower code (a better road) wins a tie.
        const score = c.sub(code.mul(1e-3));
        surface.assign(select(score.greaterThan(best), code, surface));
        best.assign(max(best, score));
        // Outside the drawn edge, over a band, on concrete at least SHOULDER_MIN_HALF wide.
        const outside = d.sub(drawn);
        const s = clamp(float(0.5).add(outside.div(fp)), 0, 1)
          .mul(clamp(float(0.5).sub(outside.sub(band).div(fp)), 0, 1))
          .mul(select(signed.lessThan(-SHOULDER_MIN_HALF), float(1), float(0)));
        shoulder.assign(max(shoulder, s));
      });
      const on = this.style.enabled;
      return vec4(
        cover.mul(on),
        concrete.mul(on),
        shoulder.mul(float(1).sub(cover)).mul(on),
        surface,
      );
    })() as V4;
  }

  /**
   * 1 where a planet-centered position lies in a tunnel's mouth, else 0: within one of the
   * mouth chords `start`..`start + count` of the lists (`TunnelTables.rangeFor`) along its
   * span, over its floor less a meter and under the bore's profile, both grown by
   * `TUNNEL.holeMargin`; before a face (a chord whose spring is negative), between the
   * cutting's walls from MOUTH_FRONT_FLOOR over the floor up to −spring. The terrain
   * discards the ground there, so a bore shows behind its portal, the cutting before it is
   * open and the camera can enter (`insideMouth` is the CPU twin). A chord's ends are its
   * floor's planet-centered points over the radius; its widths hold the half-width (the
   * bore's, or the cutting's) and the walls' height to the springing (or −the box's top).
   */
  tunnelHole(planetPosition: V3, start: F, count: F): F {
    return Fn(() => {
      const hole = float(0).toVar();
      const first = int(start);
      const m = TUNNEL.holeMargin;
      Loop({ start: int(0), end: int(count), type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.segments.element(id.mul(2));
        const b = this.segments.element(id.mul(2).add(1));
        const A = a.xyz.mul(this.radius);
        const ab = b.xyz.sub(a.xyz).mul(this.radius);
        const q = planetPosition.sub(A);
        const t = dot(q, ab).div(max(dot(ab, ab), 1e-6));
        const r = q.sub(ab.mul(t));
        const up = normalize(A.add(ab.mul(t)));
        const v = dot(r, up);
        const lateral = length(r.sub(up.mul(v)));
        const half = a.w;
        const x = min(lateral.div(max(half, 0.1)), 1);
        // Before a face (a negative spring): the box between the cutting's walls, up to −spring.
        const front = b.w.lessThan(0);
        const arch = b.w
          .add(min(half, TUNNEL.rise).mul(sqrt(max(float(1).sub(x.mul(x)), 0))))
          .add(m);
        const roof = select(front, b.w.negate(), arch);
        const inside = t
          .greaterThanEqual(-MOUTH_OVERLAP)
          .and(t.lessThanEqual(1 + MOUTH_OVERLAP))
          .and(lateral.lessThan(select(front, half, half.add(m))))
          .and(v.greaterThan(select(front, float(MOUTH_FRONT_FLOOR), float(-1))))
          .and(v.lessThan(roof));
        hole.assign(max(hole, select(inside, float(1), float(0))));
      });
      return hole;
    })() as F;
  }

  /**
   * 1 where a planet-centered position lies within `margin` m of any paved
   * segment's edge, else 0: the lane cut through a forest's canopy shell along
   * roads. Independent of the style, so
   * hiding the road paint does not close the lanes.
   */
  clearance(planetPosition: V3, start: F, count: F, margin: F, gate?: Node<'bool'>): F {
    return Fn(() => {
      const p = normalize(planetPosition);
      const clear = float(0).toVar();
      const first = int(start);
      const end = gate ? select(gate, int(count), int(0)) : int(count);
      Loop({ start: int(0), end, type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.segments.element(id.mul(2));
        const b = this.segments.element(id.mul(2).add(1));
        const ab = b.xyz.sub(a.xyz);
        const t = clamp(dot(p.sub(a.xyz), ab).div(max(dot(ab, ab), 1e-20)), 0, 1);
        const d = length(p.sub(a.xyz.add(ab.mul(t)))).mul(this.radius);
        const { halfWidth } = decodeWidth(a.w, b.w, t);
        clear.assign(max(clear, select(d.lessThan(halfWidth.add(margin)), float(1), float(0))));
      });
      return clear;
    })() as F;
  }
}

/**
 * What `RoadShading.coverage` finds of a causeway's faced bank at a fragment: given the
 * facet's normal, the planet's up and the facet's steepness (tan of its slope at true
 * scale), it raises `face` (0..1, a variable the caller declares at 0) to how surely the
 * fragment lies on a faced bank, and sets `along` to its position along that bank's
 * segment in whole masonry blocks.
 */
export interface CausewayBank {
  normal: V3;
  up: V3;
  steep: F;
  face: F;
  along: F;
}

/** A faced bank's facet slopes at least this (tan), fully from the second: the bank is 1 : 1.5. */
export const BANK_STEEP = [0.3, 0.45] as const;

/**
 * Dressed stone of causeway banks: courses `course` m high by elevation, blocks about
 * `block` m long, offset by half a block every course, joints in dark mortar; colors
 * sRGB, from the bridge kit's stone.
 */
export const MASONRY = {
  course: 0.7,
  block: 1.6,
  /** Joint widths as shares of a course and of a block. */
  joint: [0.07, 0.04] as const,
  stones: ['#A49B8B', '#B3AA98', '#958C7D'] as const,
  mortar: '#5F584E',
};

const linear = (hex: string) => vec3(...hexToLinear(hex));

/**
 * The albedo (linear) of a faced bank at elevation `height` (m) and `along` blocks along
 * its segment, its courses and joints fading to their mean where a pixel spans
 * `footprint` m and more.
 */
export function masonry(height: F, along: F, footprint: F): V3 {
  return Fn(() => {
    const y = height.div(MASONRY.course);
    const row = floor(y);
    const x = along.add(row.mul(0.5));
    const col = floor(x);
    const fy = fract(y);
    const fx = fract(x);
    const jy = MASONRY.joint[0];
    const jx = MASONRY.joint[1];
    const mortar = max(
      float(1).sub(smoothstep(jy * 0.5, jy, min(fy, float(1).sub(fy)))),
      float(1).sub(smoothstep(jx * 0.5, jx, min(fx, float(1).sub(fx)))),
    );
    const h = fract(sin(row.mul(12.9898).add(col.mul(78.233))).mul(43758.5453));
    const [s0, s1, s2] = MASONRY.stones.map(linear) as unknown as [V3, V3, V3];
    const stone = mix(mix(s0, s1, step(0.4, h)), s2, step(0.75, h));
    const mean = s0.add(s1).add(s2).div(3).mul(0.9).add(linear(MASONRY.mortar).mul(0.1));
    const detail = float(1).sub(smoothstep(0.05, 0.3, footprint));
    return mix(mean, mix(stone, linear(MASONRY.mortar), mortar), detail);
  })() as V3;
}

/**
 * A road segment's packed widths (RiverTables, `SEGMENT_CODE_STRIDE`) at t along it: the
 * signed half-width (negative on concrete), its magnitude and the segment's code.
 */
function decodeWidth(wa: F, wb: F, t: F): { signed: F; halfWidth: F; code: F } {
  const code = floor(abs(wa).div(SEGMENT_CODE_STRIDE));
  const packed = mix(wa, wb, t);
  const halfWidth = abs(packed).sub(code.mul(SEGMENT_CODE_STRIDE));
  const signed = select(packed.lessThan(0), halfWidth.negate(), halfWidth);
  return { signed, halfWidth, code };
}

/**
 * Light lists in three tiers, so coarse meshes loop over few lights:
 * per face (level 0) only lights of at least TIER_RADIUS[0], per level-1
 * tile (levels 1–2) those of at least TIER_RADIUS[1], per level-3 tile
 * (levels 3 and finer) every light. Villages below a tier show there through
 * the rural glow instead.
 */
/** Dark shoulders along wide concrete: width (m), least width on screen (px). */
export const SHOULDER_WIDTH = 12;
export const SHOULDER_PIXELS = 2;
/** Concrete half-widths (m) above this get shoulders: wide paved yards, not lanes. */
export const SHOULDER_MIN_HALF = 15;

export const LIGHT_LEVELS = [0, 1, 3] as const;
export const LIGHT_LEVEL = 1;
const TIER_RADIUS = [5000, 2000, 0];

export class LightTables {
  /** Two vec4 per light: (direction, radius), (intensity, built-up radius, kind, extra). */
  readonly lights: Float32Array;
  readonly lists: Uint32Array;
  /** Towns' urban extent radii, URBAN_VERTICES each (InfraScene.outlines). */
  readonly outlines: Float32Array;
  /** The urban ground's pattern, one vec4 per light (InfraScene.townInfo). */
  readonly info: Float32Array;
  private readonly ranges = new Map<string, RiverRange>();

  constructor(lights: Float32Array, radius: number, outlines?: Float32Array, info?: Float32Array) {
    this.lights = lights.length ? lights : new Float32Array(8);
    this.outlines = outlines?.length ? outlines : new Float32Array(1);
    this.info =
      info && info.length === (this.lights.length / 8) * 4
        ? info
        : new Float32Array((this.lights.length / 8) * 4);
    const count = lights.length / 8;
    const byTile = new Map<string, number[]>();
    const p = new Vec3d();
    const q = new Vec3d();
    for (let i = 0; i < count; i++) {
      p.set(lights[i * 8]!, lights[i * 8 + 1]!, lights[i * 8 + 2]!);
      const r = lights[i * 8 + 3]!;
      const reach = (r + 2000) / radius;
      const { east, north } = localFrame(p);
      LIGHT_LEVELS.forEach((level, tier) => {
        if (r < TIER_RADIUS[tier]!) return;
        const keys = new Set<string>();
        for (let k = -1; k < 8; k++) {
          q.copy(p);
          if (k >= 0) {
            const a = (k / 8) * 2 * Math.PI;
            q.addScaled(east, reach * Math.cos(a))
              .addScaled(north, reach * Math.sin(a))
              .normalize();
          }
          keys.add(tileKeyString(tileForDirection(q, level)));
        }
        for (const key of keys) {
          let l = byTile.get(key);
          if (!l) byTile.set(key, (l = []));
          l.push(i);
        }
      });
    }
    const all: number[] = [];
    for (const [key, ids] of byTile) {
      this.ranges.set(key, { start: all.length, count: ids.length });
      all.push(...ids);
    }
    this.lists = Uint32Array.from(all.length ? all : [0]);
  }

  rangeFor(t: TileKey): RiverRange {
    const level = [...LIGHT_LEVELS].reverse().find((l) => t.level >= l) ?? 0;
    const s = t.level - level;
    return (
      this.ranges.get(tileKeyString(tileKey(t.face, level, t.x >> s, t.y >> s))) ?? {
        start: 0,
        count: 0,
      }
    );
  }
}

/**
 * Speckle 0..1 for rural lights: value noise on a CELL m lattice of planet
 * positions, so the countryside glows in village-sized dots, not evenly.
 */
export function ruralSpeckle(planetPosition: V3, cell = 2500): F {
  return Fn(() => {
    const q = planetPosition.div(cell);
    const i = floor(q);
    const f = fract(q);
    const w = f.mul(f).mul(float(3).sub(f.mul(2)));
    const hash = (o: [number, number, number]) =>
      fract(sin(dot(i.add(vec3(...o)), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
    const x00 = mix(hash([0, 0, 0]), hash([1, 0, 0]), w.x);
    const x10 = mix(hash([0, 1, 0]), hash([1, 1, 0]), w.x);
    const x01 = mix(hash([0, 0, 1]), hash([1, 0, 1]), w.x);
    const x11 = mix(hash([0, 1, 1]), hash([1, 1, 1]), w.x);
    return mix(mix(x00, x10, w.y), mix(x01, x11, w.y), w.z);
  })() as F;
}

export class LightShading {
  private readonly lights;
  private readonly lists;
  private readonly outlines;
  /** Beyond this distance (m) the urban ground gives way to its roofs. */
  readonly groundRange = uniform(11_000);

  constructor(
    tables: LightTables | null,
    private readonly radius: number,
  ) {
    const l = tables?.lights ?? new Float32Array(8);
    const lists = tables?.lists ?? new Uint32Array(1);
    this.lights = storage(new StorageBufferAttribute(l, 4), 'vec4', l.length / 4).toReadOnly();
    this.lists = storage(new StorageBufferAttribute(lists, 1), 'uint', lists.length).toReadOnly();
    // The outlines and, after them, the pattern's four floats per light: one storage
    // buffer, since the terrain's fragment stage is at WebGPU's default of 8.
    const o = tables?.outlines ?? new Float32Array(1);
    const inf = tables?.info ?? new Float32Array(4);
    const both = new Float32Array(o.length + inf.length);
    both.set(o);
    both.set(inf, o.length);
    this.outlines = storage(new StorageBufferAttribute(both, 1), 'float', both.length).toReadOnly();
  }

  /**
   * For the canopy shell: the nearest town's built mask at a planet-centered
   * position: 1 built, 0 natural ground, −1 unplanned (or no town).
   */
  plannedBuilt(planetPosition: V3, start: F, count: F, city: CityGround): F {
    return Fn(() => {
      const p = normalize(planetPosition);
      const best = float(1e9).toVar();
      const bestId = int(-1).toVar();
      const first = int(start);
      Loop({ start: int(0), end: int(count), type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.lights.element(id.mul(2));
        const b = this.lights.element(id.mul(2).add(1));
        const share = length(p.sub(a.xyz)).mul(this.radius).div(max(b.y, 1));
        If(b.z.lessThan(0.5).and(b.y.greaterThan(0)).and(share.lessThan(best)), () => {
          best.assign(share);
          bestId.assign(id);
        });
      });
      const out = float(-1).toVar();
      If(bestId.greaterThanEqual(0), () => {
        out.assign(city.builtAt(p, this.lights.element(bestId.mul(2)).xyz, bestId));
      });
      return out;
    })() as F;
  }

  /**
   * The urban ground's albedo at a planet-centered position inside a built-up patch
   * the nearest town's or industrial site's: a planned town's plan near the camera, the
   * roofs of `builtAlbedo` (the far representation) beyond `groundRange`, and for a town
   * without a plan the natural ground near the camera (`w` is how much of the cover the
   * urban ground keeps). Call it inside built-up cover only.
   */
  urbanGround(
    planetPosition: V3,
    start: F,
    count: F,
    footprint: F,
    distance: F,
    city?: CityGround | null,
  ): V4 {
    return Fn(() => {
      const p = normalize(planetPosition);
      const best = float(1e9).toVar();
      const bestId = int(-1).toVar();
      const bestD = float(0).toVar();
      const bestR = float(1).toVar();
      const bestIndustry = float(0).toVar();
      const first = int(start);
      Loop({ start: int(0), end: int(count), type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.lights.element(id.mul(2));
        const b = this.lights.element(id.mul(2).add(1));
        const d = length(p.sub(a.xyz)).mul(this.radius);
        const share = d.div(max(b.y, 1));
        If(b.z.lessThan(1.5).and(b.y.greaterThan(0)).and(share.lessThan(best)), () => {
          best.assign(share);
          bestId.assign(id);
          bestD.assign(d);
          bestR.assign(b.y);
          bestIndustry.assign(select(b.z.greaterThan(0.5), float(1), float(0)));
        });
      });
      const roofs = builtAlbedo(planetPosition, footprint, bestIndustry);
      const out = roofs.toVar();
      // How much of the built-up cover the urban ground keeps (0: the natural ground).
      const keep = float(1).toVar();
      // Planned towns draw their plan's ground near the camera.
      const planned = vec4(0).toVar();
      if (city) {
        If(bestId.greaterThanEqual(0), () => {
          planned.assign(city.ground(p, this.lights.element(bestId.mul(2)).xyz, bestId, footprint));
        });
      }
      const near = float(1).sub(smoothstep(this.groundRange.mul(0.8), this.groundRange, distance));
      If(planned.w.greaterThan(0.4), () => {
        out.assign(mix(roofs, planned.xyz, near));
      })
        .ElseIf(planned.w.greaterThan(0.1), () => {
          keep.assign(0);
        })
        .ElseIf(bestId.greaterThanEqual(0), () => {
          // A town without a plan: its roofs from afar, the natural ground near the camera
          // (the interim street grid went on 2026-11-30, Niklas; WP-2.4 plans these towns).
          keep.assign(smoothstep(this.groundRange.mul(0.8), this.groundRange, distance));
        });
      return vec4(out, keep);
    })() as V4;
  }

  /**
   * A town's urban extent radius (m) toward unit direction `p` from its center
   * `c`: its outline `shape` (1-based) interpolated by bearing, counterclockwise
   * from east, as `townRadiusToward` on the CPU.
   */
  private outlineRadius(p: V3, c: V3, shape: F): F {
    const east = normalize(cross(vec3(0, 1, 0), c));
    const north = cross(c, east);
    const d = p.sub(c);
    const bearing = atan(dot(d, north), dot(d, east));
    const t = fract(bearing.div(2 * Math.PI).add(1)).mul(URBAN_VERTICES);
    const i0 = floor(t);
    const f = t.sub(i0);
    const base = shape.sub(1).mul(URBAN_VERTICES);
    const r0 = this.outlines.element(int(base.add(i0)));
    const r1 = this.outlines.element(int(base.add(mod(i0.add(1), URBAN_VERTICES))));
    return mix(r0, r1, f) as F;
  }

  /**
   * One pass over the light list at a planet-centered position:
   * (town cover, industry cover, emission, paint; paint is 0: no record paints).
   *
   * - **Built-up patches**: a disk of each record's built-up
   *   radius, or a town's urban extent polygon where it has one (decision
   *   103), its edge broken by `edgeNoise` (0..1, a few km across) and
   *   softened over a quarter radius. A patch is at least `minPixels` wide,
   *   its cover thinned by the area ratio, so towns stay visible as dots from
   *   altitude without growing.
   * - **Emission** (relative units, before color): Σ intensity × (1 − (d / r)²)²,
   *   each disk at least 1.5 pixels wide so towns stay visible from orbit.
   */
  sample(
    planetPosition: V3,
    start: F,
    count: F,
    footprint: F,
    edgeNoise: F,
    planned?: { city: CityGround; keep: F } | null,
  ): V4 {
    return Fn(() => {
      const p = normalize(planetPosition);
      const town = float(0).toVar();
      const industry = float(0).toVar();
      const total = float(0).toVar();
      const paint = float(0).toVar();
      const first = int(start);
      const minRadius = max(footprint, 1).mul(1.5);
      const minBuilt = max(footprint, 1).mul(1.2);
      const wobble = edgeNoise.sub(0.5).mul(0.5).add(1);
      // The settlements' lights as points on a LIGHT_CELL lattice: a third of the cells hold
      // a small bright spot, giving way to their mean (0.15 of the old even glow) where cells
      // shrink below two pixels: a dim warm glow, not lit ground.
      const P = p.mul(this.radius);
      const q = P.div(LIGHT_CELL);
      const h = fract(sin(dot(floor(q), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
      const spot = smoothstep(0.3, 0.15, length(fract(q).sub(0.5)));
      const resolved = clamp(
        float(LIGHT_CELL / 2)
          .div(max(footprint, 1e-3))
          .sub(1),
        0,
        1,
      );
      const points = mix(float(0.15), step(h, 0.33).mul(spot).mul(4), resolved);
      // The halo off the built-up patch: none near the camera, all of it from orbit.
      const halo = smoothstep(150, 1500, footprint);
      Loop({ start: int(0), end: int(count), type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.lights.element(id.mul(2));
        const b = this.lights.element(id.mul(2).add(1));
        const d = length(p.sub(a.xyz)).mul(this.radius);
        // Built-up patch: the town's outline where it has one (less wobble: it is
        // already irregular), else the disk.
        const shaped = b.z.lessThan(0.5).and(b.w.greaterThan(0.5));
        const built = b.y.mul(wobble).toVar();
        If(shaped, () => {
          built.assign(this.outlineRadius(p, a.xyz, b.w).mul(edgeNoise.sub(0.5).mul(0.2).add(1)));
        });
        const shown = max(built, minBuilt);
        const thin = min(built.div(shown), 1);
        const edge = max(shown.mul(0.25), footprint);
        const c = clamp(shown.sub(d).div(edge), 0, 1)
          .mul(thin.mul(thin))
          .mul(select(b.y.greaterThan(0), float(1), float(0)));
        // Night light. A town's and an industry's light falls in points over its built-up
        // patch; the soft halo round it is for views from far up, where a pixel holds the
        // whole town. A planned town lights itself near the camera (its lamps
        // and windows): its points show only by `planned.keep` there.
        const r = max(a.w, minRadius);
        const scale = min(a.w.div(r), 1);
        const x = clamp(float(1).sub(d.mul(d).div(r.mul(r))), 0, 1);
        const own = planned
          ? float(1).sub(planned.city.planned(id).mul(float(1).sub(planned.keep)))
          : float(1);
        const settled = select(b.z.lessThan(1.5), mix(halo, points, c).mul(own), float(1));
        total.addAssign(b.x.mul(x.mul(x)).mul(scale.mul(scale).mul(0.7).add(0.3)).mul(settled));
        If(b.z.lessThan(0.5), () => {
          town.assign(max(town, c));
        }).ElseIf(b.z.lessThan(1.5), () => {
          industry.assign(max(industry, c));
        });
      });
      return vec4(town, industry, total, paint);
    })() as V4;
  }
}

/**
 * Albedo of a built-up patch: blocks of roofs and walls in the
 * settlement palette of docs/visual-style.md on a BLOCK m lattice, fading to
 * their mean where blocks shrink below a few pixels; industry in concrete.
 * `industry` is the share of industrial cover.
 */
const BLOCK = 70;
/** The settlements' far lights' lattice (m). */
const LIGHT_CELL = 30;
export function builtAlbedo(planetPosition: V3, footprint: F, industry: F): V3 {
  return Fn(() => {
    const lin = (h: number) => {
      const c = new Color().setHex(h);
      return vec3(c.r, c.g, c.b);
    };
    const roofRed = lin(0x8e5a48);
    const roofGray = lin(0x5e5e62);
    const wallA = lin(0xc9bfaf);
    const wallB = lin(0xb5a898);
    const concrete = lin(0x9a968e);
    const h = fract(
      sin(dot(floor(planetPosition.div(BLOCK)), vec3(127.1, 311.7, 74.7))).mul(43758.5453),
    );
    const block = select(
      h.lessThan(0.3),
      roofRed,
      select(h.lessThan(0.55), roofGray, select(h.lessThan(0.8), wallA, wallB)),
    );
    const mean = roofRed.mul(0.3).add(roofGray.mul(0.25)).add(wallA.mul(0.25)).add(wallB.mul(0.2));
    const resolved = clamp(
      float(BLOCK / 3)
        .div(max(footprint, 1e-3))
        .sub(1),
      0,
      1,
    );
    const townColor = mix(mean, block, resolved);
    return mix(townColor, concrete, industry);
  })() as V3;
}

/** Selects a factor of 0 on the day side to 1 at night, from the sun's elevation at `up`. */
export function nightFactor(up: V3, sunDirection: V3): F {
  return clamp(dot(up, sunDirection).mul(-1).add(0.03).div(0.15), 0, 1) as F;
}
