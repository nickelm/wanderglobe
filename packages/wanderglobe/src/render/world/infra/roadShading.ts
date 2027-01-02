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
 * - **The road profile** (`roadProfile`, P-022, WP-2.30): near the camera, the segment whose
 *   edge is nearest (`coverage`'s `near`) gives a frame across and along the road (`frame`,
 *   camera-relative through `RoadEye`, so it holds still at centimeters), and the profile of
 *   its surface (roadProfile.ts) gives ruts, a grass median, a crown, the packed track, worn
 *   and grass verges, potholes, puddles after rain and setts.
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
import { Color, StorageBufferAttribute, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  cos,
  cross,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  ivec3,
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
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { CityGround, TownSurface } from '../city/cityGround';
import { tileForDirection, tileKey, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { cellHashNode, hashBitsNode } from '../../common/canopyNode';
import { hexToLinear } from '../../common/models/palettes';
import { SEGMENT_CODE_STRIDE } from '../../common/water/riverTables';
import type { RiverRange } from '../../common/water/riverTables';
import { CORRIDOR_BANKS } from '../../../world/edits/corridor';
import { URBAN_VERTICES } from '../../../world/graph/graph';
import { periodicValueNoise } from '../terrain/landShading';
import { WAVE_PERIOD } from '../water/waterShading';
import { FILL_STEP, SURFACE_CODES } from './causeways';
import { localFrame } from './infraScene';
import {
  GAUGE,
  GRIT_CELL,
  MEDIAN_LEAST,
  PROFILE_TABLE,
  POTHOLE_CELL,
  POTHOLE_RADIUS,
} from './roadProfile';
import type { RoadProfile } from './roadProfile';
import { OPENING } from '../../../world/edits/openings';
import type { SegmentBuffers } from './tunnelTables';
import { TableNodes } from '../../common/tableNodes';
import { EXPOSURE_CROSS, EXPOSURE_SHOULDER } from './exposureTables';
import type { ExposureLayout } from './exposureTables';
import { EXPOSURE } from '../../../world/edits/exposure';

/**
 * One storage attribute per segment table, shared by every material that reads it, so the
 * openings' state (`TunnelTables.setOpen`) reaches them all with one upload.
 */
const segmentAttributes = new WeakMap<object, StorageBufferAttribute>();

/** The storage attribute of `tables`' segments (made on first use). */
export function segmentAttribute(tables: SegmentBuffers): StorageBufferAttribute {
  let a = segmentAttributes.get(tables);
  if (!a) segmentAttributes.set(tables, (a = new StorageBufferAttribute(tables.segments, 4)));
  return a;
}

const listAttributes = new WeakMap<object, StorageBufferAttribute>();

/** The storage attribute of `tables`' lists (made on first use), one for every material too. */
export function listAttribute(tables: SegmentBuffers): StorageBufferAttribute {
  let a = listAttributes.get(tables);
  if (!a) listAttributes.set(tables, (a = new StorageBufferAttribute(tables.lists, 1)));
  return a;
}

/**
 * Uploads `count` values of `a` from `start` on with the next draw. Spans asked for since the last
 * one stay in line: the openings and the walks share the segments' attribute.
 */
export function uploadSpan(a: StorageBufferAttribute, start: number, count: number): void {
  if (count <= 0) return;
  const end = start + count;
  const over = a.updateRanges.find((r) => r.start <= end && start <= r.start + r.count);
  if (over) {
    const to = Math.max(end, over.start + over.count);
    over.start = Math.min(start, over.start);
    over.count = to - over.start;
  } else a.addUpdateRange(start, count);
  a.needsUpdate = true;
}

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
  /** 1 draws the road profile near the camera (WP-2.30); 0 the plain roads as before. */
  readonly profile = uniform(1);
  /**
   * 1 paints the paths' marks (WP-2.6); 0 reads none of a tile's paths, so their loop does no
   * work (the profile's `footpaths` layer, WP-2.138).
   */
  readonly paths = uniform(1);
}

/**
 * A path's mark fades out between these footprints (m per pixel; WP-2.6, P-016: the marks
 * are drawn as roads are beyond 3 km — a path is a discovery, not a signpost).
 */
export const PATH_FADE = [1.4, 3.0] as const;

/** How far from a segment's end a path's tread begins to turn toward the next one (m). */
const PATH_TURN = 1.5;

/**
 * The camera's eye split into whole meters (`high`, exact in float32 at a planet's radius) and
 * the rest (`low`), set every frame: a segment's end less `high` is exact, so the road frame
 * (`RoadShading.frame`) is as precise as the fragment's camera-relative position and does not
 * swim with the eye's rounding.
 */
export class RoadEye {
  readonly high = uniform(new Vector3());
  readonly low = uniform(new Vector3());

  set(eye: Readonly<Vec3d>): void {
    const hx = Math.round(eye.x);
    const hy = Math.round(eye.y);
    const hz = Math.round(eye.z);
    this.high.value.set(hx, hy, hz);
    this.low.value.set(eye.x - hx, eye.y - hy, eye.z - hz);
  }
}

/**
 * What `RoadShading.coverage` finds of the road segment whose edge lies nearest a fragment, for
 * the profile: variables the caller declares (`id` at −1, `gap` large); `gap` is the distance
 * from the segment's edge (negative inside). Paved yards (concrete) do not count.
 */
export interface RoadNear {
  id: Node<'int'>;
  gap: F;
}

export class RoadShading {
  private readonly segments;
  private readonly lists;
  /** `layout` for the shader: as numbers in its text each world would compile its own. */
  private readonly from;
  /** The last segment there is. */
  private readonly last;

  /**
   * `tables` are the road tables, or `TunnelTables` holding them and the terrain's openings
   * after them (`openingHole`).
   */
  constructor(
    tables: SegmentBuffers | null,
    private readonly radius: number,
    readonly style = new RoadStyle(),
    /** Where the banks' exposure lies in the segments (WP-2.95b), if they carry it. */
    layout: ExposureLayout | null = null,
    nodes = new TableNodes(),
  ) {
    const segs = tables ? segmentAttribute(tables) : new StorageBufferAttribute(2, 4);
    const lists = tables ? listAttribute(tables) : new StorageBufferAttribute(1, 1);
    this.segments = nodes.table('road segments', segs, 'vec4');
    this.lists = nodes.table('road lists', lists, 'uint');
    this.last = nodes.index('last road segment', segs.count / 2 - 1);
    this.from = layout && {
      segAt: nodes.index('exposure segments at', layout.segAt),
      recAt: nodes.index('exposure records at', layout.recAt),
      fine: nodes.index('exposed segments', layout.fine),
    };
  }

  /**
   * The path segment whose edge is nearest a planet-centered position, and how far off it is (m,
   * negative inside): all a tread asks of the paths, for much less than `coverage` costs a segment.
   * Id −1 where the gate fails, where the paths are not drawn and past `PATH_FADE`.
   */
  nearestPath(
    planetPosition: V3,
    start: F,
    count: F,
    footprint: F,
    gate: Node<'bool'>,
  ): { id: Node<'int'>; gap: F } {
    const found = Fn(() => {
      const p = normalize(planetPosition);
      const nearest = vec2(-1, 1e9).toVar();
      const first = int(start);
      const run = gate.and(this.style.enabled.greaterThan(0)).and(footprint.lessThan(PATH_FADE[1]));
      Loop({ start: int(0), end: select(run, int(count), int(0)), type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt().toVar();
        const a = this.segments.element(id.mul(2)).toVar();
        const b = this.segments.element(id.mul(2).add(1)).toVar();
        const ab = b.xyz.sub(a.xyz).toVar();
        const off = p.sub(a.xyz).toVar();
        const t = clamp(dot(off, ab).div(max(dot(ab, ab), 1e-20)), 0, 1).toVar();
        const { halfWidth } = decodeWidth(a.w, b.w, t);
        const gap = length(off.sub(ab.mul(t)))
          .mul(this.radius)
          .sub(halfWidth);
        nearest.assign(select(gap.lessThan(nearest.y), vec2(id.toFloat(), gap), nearest));
      });
      return nearest;
    })().toVar();
    return { id: found.x.toInt(), gap: found.y } as unknown as { id: Node<'int'>; gap: F };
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
    near?: RoadNear,
  ): V4 {
    return Fn(() => {
      const p = normalize(planetPosition);
      const fp = max(footprint, 0.05);
      // A path's mark fades out as a pixel outgrows it (WP-2.6, P-016). How it is worn into the
      // ground is `pathTread`'s.
      const pathFade = float(1).sub(smoothstep(PATH_FADE[0], PATH_FADE[1], fp));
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
        // A path's mark (a decoded code of 3 or 4) is faded by the footprint. A road's code is 0
        // to 2, whatever fill its code carries above it.
        const mark = mix(float(1), pathFade, step(2.5, code));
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
        if (near) {
          // The road whose edge is nearest, for the profile; not paved yards.
          const gap = d.sub(halfWidth);
          const nearer = gap.lessThan(near.gap).and(signed.greaterThanEqual(0));
          near.id.assign(select(nearer, id, near.id));
          near.gap.assign(select(nearer, gap, near.gap));
        }
        const drawn = max(halfWidth, fp.mul(this.style.minPixels).mul(0.5));
        const strength = mix(min(halfWidth.div(drawn), 1), float(1), this.style.legibility);
        const c = clamp(float(0.5).sub(d.sub(drawn).div(fp)), 0, 1)
          .mul(strength)
          .mul(mark);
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
   * The banks' exposure at a planet-centered position whose drawn height is `height` (m), from
   * the road segment `id` whose edge is nearest (`coverage`'s `near`): the CPU twin is
   * world/edits/exposure.ts's `exposureAt`. The bank's slope across (tan, at the edit's own
   * resolution whatever the level drawn), how surely the point lies on a cut and on a fill, on a
   * cut's rock face under the rockhead, whether a fill is of broken rock, and the road's age; all
   * zero off the banks and where the tables carry no exposure.
   */
  exposure(
    planetPosition: V3,
    id: Node<'int'>,
    height: F,
  ): { steep: F; cut: F; fill: F; rock: F; rubble: F; age: F } {
    const out = {
      steep: float(0).toVar(),
      cut: float(0).toVar(),
      fill: float(0).toVar(),
      rock: float(0).toVar(),
      rubble: float(0).toVar(),
      age: float(0).toVar(),
    };
    const { from } = this;
    if (!from) return out as unknown as { steep: F; cut: F; fill: F; rock: F; rubble: F; age: F };
    If(id.greaterThanEqual(0).and(id.lessThan(from.fine)), () => {
      const base = from.segAt.add(id.mul(6)).toVar();
      const v = (k: number) => this.segments.element(base.add(k));
      const v1 = v(1).toVar();
      If(v1.w.greaterThan(0.5), () => {
        const p = normalize(planetPosition);
        const a = this.segments.element(id.mul(2));
        const b = this.segments.element(id.mul(2).add(1));
        const ab = b.xyz.sub(a.xyz);
        const t = clamp(dot(p.sub(a.xyz), ab).div(max(dot(ab, ab), 1e-20)), 0, 1).toVar();
        const d = length(p.sub(a.xyz.add(ab.mul(t)))).mul(this.radius);
        const rb = from.recAt.add(int(v1.z.sub(1).add(0.5)).mul(6)).toVar();
        const r = (k: number) => this.segments.element(rb.add(k));
        const r4 = r(4).toVar();
        const r5 = r(5).toVar();
        const sd = d.sub(r4.z).toVar();
        If(sd.greaterThan(0).and(sd.lessThan(r5.x)), () => {
          const weight = float(1).sub(smoothstep(r4.w, r5.x, sd));
          const v0 = v(0);
          const z = mix(v0.x, v0.y, t).toVar();
          const g = mix(v0.z, v0.w, t);
          const st = mix(v1.x, v1.y, t).toVar();
          const c0 = mix(v(2), v(4), t).toVar();
          const c1 = mix(v(3), v(5), t).toVar();
          const s0 = r(0).toVar();
          const s1 = r(1).toVar();
          const s2 = r(2).toVar();
          const s3 = r(3).toVar();
          // The ground the bank meets: a plane across the road through the centerline's
          // ground, its cross slope the one that gives the drawn height (D-590).
          const k = EXPOSURE_CROSS(
            s0,
            s1,
            s2,
            s3,
            r4.x,
            r4.y,
            sd,
            st,
            z,
            g,
            r5.y,
            c0,
            c1,
            r4.z,
            height,
          ) as unknown as F;
          const e = g.add(k.mul(sd.add(r4.z))).toVar();
          const T = (x: F) =>
            EXPOSURE_SHOULDER(
              s0,
              s1,
              s2,
              s3,
              r4.x,
              r4.y,
              x,
              st,
              z,
              g.add(k.mul(x.add(r4.z))),
              r5.y,
              c0,
              c1,
            ) as unknown as F;
          const D = EXPOSURE.delta;
          const x0 = max(sd.sub(D), 1e-4);
          const lo = T(x0 as F);
          const hi = T(sd.add(D) as F);
          const mid = T(sd as F);

          // Cut or fill by how far the bank stands from the ground it meets.
          const depth = e.sub(mid).mul(weight).toVar();
          const on = smoothstep(EXPOSURE.ground[0], EXPOSURE.ground[1], abs(depth));
          out.steep.assign(abs(hi.sub(lo)).div(sd.add(D).sub(x0)).mul(weight).mul(on));
          const [r0, r1] = EXPOSURE.rise;
          out.cut.assign(smoothstep(r0, r1, depth));
          out.fill.assign(smoothstep(r0, r1, depth.negate()));
          If(r5.y.greaterThan(0), () => {
            const hr = e.sub(c0.w).sub(z);
            out.rock.assign(
              select(
                hr.greaterThan(0),
                out.cut.mul(
                  float(1).sub(
                    smoothstep(hr.sub(EXPOSURE.rockhead), hr.add(EXPOSURE.rockhead), mid.sub(z)),
                  ),
                ),
                float(0),
              ),
            );
            // A low bank is heaped of soil, a high one of the rock.
            const [low, high] = EXPOSURE.rubbleFrom;
            out.rubble.assign(
              select(c0.w.greaterThan(0), float(0), smoothstep(low, high, z.sub(g))),
            );
          });
          out.age.assign(clamp(r5.z, 0, 1));
        });
      });
    });
    return out as unknown as { steep: F; cut: F; fill: F; rock: F; rubble: F; age: F };
  }

  /**
   * The road frame of segment `id` (`coverage`'s `near`) at a fragment `relative` to the eye:
   * the signed distance across the road (m, positive to the left of the segment's direction,
   * seen from above), the distance along it from its first end (m), its half-width and surface
   * code there, and its direction and the across vector (`up` × direction) in the world frame.
   * The segment's first end is brought to the eye's frame through `eye`, so the frame holds
   * still to the fragment's own precision.
   */
  frame(
    relative: V3,
    up: V3,
    eye: RoadEye,
    id: Node<'int'>,
  ): { x: F; along: F; halfWidth: F; code: F; steps: F; dir: V3; across: V3 } {
    const a = this.segments.element(id.mul(2));
    const b = this.segments.element(id.mul(2).add(1));
    const A = a.xyz.mul(this.radius).sub(eye.high).sub(eye.low);
    const ab = b.xyz.sub(a.xyz).mul(this.radius);
    const flat = ab.sub(up.mul(dot(ab, up)));
    const len = max(length(flat), 1e-3);
    const dir = flat.div(len).toVar();
    const across = normalize(cross(up, dir)).toVar();
    const q = relative.sub(A);
    const along = dot(q, dir).toVar();
    const x = dot(q, across).toVar();
    const t = clamp(along.div(len), 0, 1);
    const { halfWidth, code: packed } = decodeWidth(a.w, b.w, t);
    const steps = floor(packed.div(SURFACE_CODES));
    const code = packed.sub(steps.mul(SURFACE_CODES));
    return { x, along, halfWidth: halfWidth.toVar(), code: code.toVar(), steps, dir, across };
  }

  /**
   * The frame of path segment `id` for its tread: `frame`, with `x` measured from the segment's end
   * for a place past it, the way from the path's line to the place (`from`, m, horizontal), and
   * `across` turned at its ends toward its neighbors in the walk, so that it turns through a bend
   * without a step. Paths' segments lie in the order they are walked.
   */
  pathFrame(
    relative: V3,
    up: V3,
    eye: RoadEye,
    id: Node<'int'>,
  ): { x: F; along: F; halfWidth: F; code: F; track: F; across: V3; from: V3 } {
    const f = this.frame(relative, up, eye, id);
    const end = (i: Node<'int'>, k: number) => this.segments.element(i.mul(2).add(k)).xyz as V3;
    const flat = (v: V3) => v.sub(up.mul(dot(v, up))) as V3;
    const [a, b] = [end(id, 0).toVar(), end(id, 1).toVar()];
    const len = length(flat(b.sub(a) as V3)).mul(this.radius);
    const past = f.along.sub(clamp(f.along, 0, len)).toVar();
    const from = f.across.mul(f.x).add(f.dir.mul(past)).toVar();
    const x = select(
      abs(past).greaterThan(0),
      length(from).mul(select(f.x.lessThan(0), float(-1), float(1))),
      f.x,
    ).toVar();
    // Half the turn is taken at the end itself, less up to `PATH_TURN` m from it.
    const over = min(len.mul(0.5), PATH_TURN);
    const dir = f.dir.toVar();
    const back = f.along.greaterThan(len.mul(0.5)).toVar();
    const near = clamp(
      float(1).sub(max(select(back, len.sub(f.along), f.along), 0).div(over)),
      0,
      1,
    ).toVar();
    If(near.greaterThan(0), () => {
      const beside = id.add(select(back, int(1), int(-1)) as Node<'int'>).toVar();
      const there = beside.greaterThanEqual(0).and(beside.lessThanEqual(this.last));
      const other = select(there, beside, id) as Node<'int'>;
      const [p, q] = [end(other, 0).toVar(), end(other, 1).toVar()];
      const gap = select(back, length(p.sub(b)), length(q.sub(a)));
      const way = flat(q.sub(p) as V3).toVar();
      If(gap.lessThanEqual(0).and(other.notEqual(id)), () => {
        dir.addAssign(
          way
            .div(max(length(way), 1e-12))
            .sub(f.dir)
            .mul(near.mul(0.5)),
        );
      });
    });
    return {
      x,
      along: f.along,
      halfWidth: f.halfWidth,
      code: f.code,
      // A path carries a step of fill where it is a track (`TRACK_CODE`).
      track: f.steps,
      across: normalize(cross(up, dir)).toVar(),
      from,
    } as unknown as {
      x: F;
      along: F;
      halfWidth: F;
      code: F;
      track: F;
      across: V3;
      from: V3;
    };
  }

  /**
   * 1 where a planet-centered position lies in an open opening of the lists
   * `start`..`start + count` (`TunnelTables.rangeFor`), else 0: the formula of
   * `world/edits/openings.ts`, whose CPU twin is `insideOpening`. With a roof above zero, an
   * arched passage along the chord (within its span, over its floor less `OPENING.below`,
   * under the arch, grown by `OPENING.margin`; upright, a shaft's cylinder); below zero, a box
   * from `OPENING.frontFloor` over the floor to −roof. An opening's ends are its floor's
   * planet-centered points over the radius, its widths the half-width (0 while it is closed)
   * and the roof.
   */
  openingHole(planetPosition: V3, start: F, count: F): F {
    return Fn(() => {
      const hole = float(0).toVar();
      const first = int(start);
      const m = OPENING.margin;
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
          .add(min(half, OPENING.rise).mul(sqrt(max(float(1).sub(x.mul(x)), 0))))
          .add(m);
        const roof = select(front, b.w.negate(), arch);
        // A closed opening has a half-width of zero.
        const inside = half
          .greaterThan(0)
          .and(t.greaterThanEqual(-OPENING.overlap))
          .and(t.lessThanEqual(1 + OPENING.overlap))
          .and(lateral.lessThan(select(front, half, half.add(m))))
          .and(v.greaterThan(select(front, float(OPENING.frontFloor), float(-OPENING.below))))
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
  /**
   * Meters from a direction to the nearest road's edge in a tile's list (negative on the road),
   * 1e6 with none: the snow's depth stays off roads (WP-2.45). The lists hold every segment
   * within FINE_MARGIN of their tile, so tiles that share a point agree on it within that.
   */
  gap(direction: V3, start: F, count: F): F {
    return Fn(() => {
      const p = normalize(direction);
      const nearest = float(1e6).toVar();
      const first = int(start);
      Loop({ start: int(0), end: int(count), type: 'int' }, ({ i }) => {
        const id = this.lists.element(first.add(i)).toInt();
        const a = this.segments.element(id.mul(2));
        const b = this.segments.element(id.mul(2).add(1));
        const ab = b.xyz.sub(a.xyz);
        const t = clamp(dot(p.sub(a.xyz), ab).div(max(dot(ab, ab), 1e-20)), 0, 1);
        const d = length(p.sub(a.xyz.add(ab.mul(t)))).mul(this.radius);
        const { halfWidth } = decodeWidth(a.w, b.w, t);
        nearest.assign(min(nearest, d.sub(halfWidth)));
      });
      return nearest;
    })() as F;
  }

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

/** What the road profile needs at a fragment (see `roadProfile`). */
export interface ProfileInput {
  /** The road frame (`RoadShading.frame`). */
  x: F;
  along: F;
  halfWidth: F;
  code: F;
  dir: V3;
  across: V3;
  /** The planet's up at the fragment. */
  up: V3;
  /** The fragment's wrapped coordinates (m, periodic with WAVE_PERIOD). */
  wrapped: V3;
  /** The pixel's size on the ground (m) and its distance from the eye (m). */
  footprint: F;
  distance: F;
  /** Ground wetness 0..1 (LandShading.wetness). */
  wetness: F;
}

/** What the road profile gives at a fragment. */
export interface ProfileOutput {
  /** How much of the road's surface shows (0..1): 0 on the median and beyond the worn verge. */
  road: F;
  /** How much of the ground beside or between the tracks is grass (the median, the grass verge). */
  grass: F;
  /** The median's part of it, which a settlement's traffic treads away. */
  median: F;
  /** The road's albedo factor: ruts, potholes, the packed track, grit, setts and their joints. */
  shade: F;
  /** The profile's height gradient in the world frame (rise per meter, tangent to the ground). */
  gradient: V3;
  /** Standing water (0..1): puddles in ruts and potholes after rain. */
  water: F;
}

/** Hash streams of the profile's lattices. */
const SEED_POTHOLE = 0x2b7e15;
const SEED_GRIT = 0x6a09e6;
const SEED_SETTS = 0x3c6ef3;

/** A lattice cell of `cell` m at wrapped position `p`, and its index wrapped to the wave period. */
function wrappedCell(p: V3, cell: number): { c: V3; key: V3 } {
  const c = floor(p.div(cell));
  const n = WAVE_PERIOD / cell;
  return { c, key: c.sub(floor(c.div(n)).mul(n)) as V3 };
}

/** A table value by surface code: `f` of PROFILE_TABLE's entry `code`. */
function pick(code: F, f: (p: RoadProfile) => number): F {
  let out: F = float(f(PROFILE_TABLE[PROFILE_TABLE.length - 1]!));
  for (let k = PROFILE_TABLE.length - 2; k >= 0; k--)
    out = select(code.lessThan(k + 0.5), float(f(PROFILE_TABLE[k]!)), out) as F;
  return out;
}

/**
 * The road profile at a fragment (roadProfile.ts has the table and the parts). Pure shading: the
 * one height function is untouched, and the ruts and potholes are tilted normals and shades
 * (P-022: under the meso band). Each part fades to the plain road where a pixel outgrows it;
 * the caller fades the whole out by PROFILE_RANGE. Takes no derivatives; call it inside the
 * caller's shader function (it declares variables and branches in the current scope).
 */
export function roadProfile(i: ProfileInput): ProfileOutput {
  const road = float(1).toVar();
  const grass = float(0).toVar();
  const between = float(0).toVar();
  const shade = float(1).toVar();
  const gx = float(0).toVar();
  const gy = float(0).toVar();
  const potGrad = vec3(0).toVar();
  const water = float(0).toVar();
  {
    const code = i.code;
    const fp = max(i.footprint, 1e-3);
    const aa = fp.mul(0.5);
    const half = i.halfWidth;
    // Along the road: slow variation from the center line beside the fragment (16 and 32 m).
    const center = i.wrapped.sub(i.across.mul(i.x));
    const n1 = periodicValueNoise(center, 16);
    const n2 = periodicValueNoise(center, 32);
    // A ragged edge: noise on the fragment itself (2 m).
    const rag = periodicValueNoise(i.wrapped, 2);
    const u = abs(i.x);

    // The worn verge to a ragged edge, then grass; inside the edge the road.
    const verge = pick(code, (p) => p.verge);
    const vergeDetail = float(1).sub(smoothstep(0.3, 1, fp));
    const worn = half.add(verge.mul(rag.mul(0.45).add(0.55)));
    const edge = mix(half, worn, vergeDetail);
    road.assign(float(1).sub(smoothstep(edge.sub(aa), edge.add(aa), u)));
    // Grass thins out toward its edges in clumps of about 0.6 m instead of ending on a line:
    // a soft coverage ramp across each edge, thresholded against a clump noise. Where a pixel
    // outgrows the clumps, the ramp itself is drawn.
    // The noise is in [-1, 1]; the threshold keeps to [0.08, 0.88], so no coverage means no
    // grass and full coverage all grass.
    const clump = periodicValueNoise(i.wrapped, 0.6).mul(0.4).add(0.48);
    const clumpDetail = float(1).sub(smoothstep(0.08, 0.3, fp));
    const clumpSoft = fp.mul(1.5).add(0.06);
    // Thin, half-bare stretches every few meters, so a median or verge is not one stripe.
    const patch = smoothstep(-0.7, 0.2, periodicValueNoise(i.wrapped, 3)).mul(0.5).add(0.5);
    const thin = (cov: F): F =>
      mix(cov, smoothstep(clump, clump.add(clumpSoft), cov.mul(patch)), clumpDetail) as F;
    const grassEdge = half
      .add(verge)
      .add(pick(code, (p) => p.grassVerge).mul(n1.mul(0.3).add(0.7)))
      .add(rag.mul(0.25));
    const pastEdge = smoothstep(edge.sub(max(aa, 0.15)), edge.add(max(aa, 0.15)), u);
    const outer = float(1).sub(
      smoothstep(grassEdge.sub(max(aa, 0.35)), grassEdge.add(max(aa, 0.35)), u),
    );
    grass.assign(thin(pastEdge.mul(outer)).mul(vergeDetail));
    // Clumps that reach over the worn edge stand on the track.
    road.assign(road.mul(float(1).sub(grass)));

    // The grass median of a dirt road, from MEDIAN_LEAST of its width to all of it along the road.
    const medianBase = pick(code, (p) => p.median);
    const medianHalf = medianBase.mul(
      n2
        .mul(0.5)
        .add(0.5)
        .mul(1 - MEDIAN_LEAST)
        .add(MEDIAN_LEAST)
        .add(rag.mul(0.15)),
    );
    const medianDetail = float(1).sub(smoothstep(0.12, 0.35, fp));
    const medianSoft = max(aa, 0.1);
    const median = thin(
      float(1).sub(smoothstep(medianHalf.sub(medianSoft), medianHalf.add(medianSoft), u)),
    )
      .mul(step(0.01, medianHalf))
      .mul(medianDetail);
    road.assign(road.mul(float(1).sub(median)));
    grass.assign(max(grass, median));
    between.assign(median);
    const onTrack = road.toVar();

    // The packed track, paler than loose soil, fading in from far.
    const packedDetail = float(1).sub(smoothstep(0.5, 2, fp));
    shade.assign(
      mix(
        float(1),
        pick(code, (p) => p.packed),
        packedDetail,
      ),
    );

    // The crown: bands a third of the half-width wide, one tilt each.
    const band = half.div(3);
    const xq = floor(i.x.div(band)).add(0.5).mul(band);
    const crownDetail = float(1).sub(smoothstep(0.4, 1.2, fp));
    gx.assign(
      pick(code, (p) => p.crown)
        .mul(-2)
        .mul(xq)
        .div(max(half.mul(half), 0.1))
        .mul(step(u, half))
        .mul(crownDetail),
    );

    // Ruts at a cart's gauge, wandering along the road; walls tilted, floors darker.
    const hasRuts = pick(code, (p) => (p.track === null ? 0 : 1));
    const rutHalf = pick(code, (p) => p.rutHalf).mul(n1.mul(0.25).add(1));
    const xw = i.x.sub(n2.mul(0.12));
    const uw = abs(xw);
    const fromTrack = uw.sub(pick(code, (p) => p.track ?? 0));
    const off = abs(fromTrack).sub(GAUGE / 2);
    const r = abs(off);
    const rutDetail = float(1)
      .sub(smoothstep(rutHalf.mul(0.3), rutHalf.mul(1.2), fp))
      .mul(hasRuts);
    const inRut = float(1)
      .sub(smoothstep(rutHalf.sub(aa), rutHalf.add(aa), r))
      .mul(rutDetail)
      .mul(onTrack);
    const floorHalf = rutHalf.mul(0.45);
    const wall = step(floorHalf, r).mul(inRut);
    // dr/dx: the signs of the rut's side, of the track's side and of the road's side.
    const sideX = select(xw.lessThan(0), float(-1), float(1));
    const sideT = select(fromTrack.lessThan(0), float(-1), float(1));
    const sideR = select(off.lessThan(0), float(-1), float(1));
    const depth = n1.mul(0.4).add(0.6);
    gx.addAssign(
      pick(code, (p) => p.rutWall)
        .mul(depth)
        .mul(sideR)
        .mul(sideT)
        .mul(sideX)
        .mul(wall),
    );
    const rutShade = mix(
      float(1),
      pick(code, (p) => p.rutShade),
      depth,
    );
    shade.assign(
      shade.mul(mix(float(1), rutShade, inRut.mul(mix(float(0.7), float(1), step(r, floorHalf))))),
    );

    // Potholes on the track: a POTHOLE_CELL lattice, each cell's pit at a hashed point in it; a
    // flat, dark floor and a rim of six facets tilted toward the middle.
    const pc = wrappedCell(i.wrapped, POTHOLE_CELL);
    const h = cellHashNode(ivec3(pc.key), uint(SEED_POTHOLE));
    const h2 = cellHashNode(ivec3(pc.key), uint(SEED_POTHOLE ^ 0x5bd1e9));
    const present = step(
      hashBitsNode(h, 0),
      pick(code, (p) => p.potholes),
    ).mul(
      step(
        0.001,
        pick(code, (p) => p.potholes),
      ),
    );
    const rr = mix(float(POTHOLE_RADIUS[0]), float(POTHOLE_RADIUS[1]), hashBitsNode(h, 10));
    const inner = float(POTHOLE_CELL).sub(rr.mul(2));
    const pit = pc.c
      .mul(POTHOLE_CELL)
      .add(vec3(hashBitsNode(h2, 0), hashBitsNode(h2, 10), hashBitsNode(h2, 20)).mul(inner))
      .add(rr);
    const v = i.wrapped.sub(pit);
    const dist = length(v);
    const potDetail = float(1).sub(smoothstep(0.1, 0.35, fp));
    const pot = float(1)
      .sub(smoothstep(rr.sub(aa), rr.add(aa), dist))
      .mul(present)
      .mul(potDetail)
      .mul(onTrack)
      .toVar();
    If(pot.greaterThan(0), () => {
      const level = v.sub(i.up.mul(dot(v, i.up)));
      const angle = atan(dot(level, i.dir), dot(level, i.across));
      const sector = floor(angle.div(Math.PI / 3).add(0.5)).mul(Math.PI / 3);
      const rim = step(rr.mul(0.5), dist).mul(pot);
      potGrad.assign(
        i.across
          .mul(cos(sector))
          .add(i.dir.mul(sin(sector)))
          .mul(0.55)
          .mul(rim),
      );
      shade.assign(
        shade.mul(mix(float(1), mix(float(0.62), float(0.8), rim.div(max(pot, 1e-3))), pot)),
      );
    });

    // Puddles after rain: in the rut floors, broken into pools along the road that join as the
    // ground gets wetter (about a third of the floor at wetness 0.5), and in the potholes.
    If(i.wetness.greaterThan(0.12), () => {
      const wet = smoothstep(0.12, 0.45, i.wetness);
      const pools = smoothstep(
        -0.05,
        0.05,
        periodicValueNoise(i.wrapped, 4).sub(float(0.75).sub(i.wetness.mul(1.1))),
      );
      const rutFloor = float(1)
        .sub(smoothstep(floorHalf.mul(1.3).sub(aa), floorHalf.mul(1.3).add(aa), r))
        .mul(inRut);
      const potWater = float(1)
        .sub(
          smoothstep(
            rr.mul(wet.mul(0.55).add(0.35)).sub(aa),
            rr.mul(wet.mul(0.55).add(0.35)).add(aa),
            dist,
          ),
        )
        .mul(pot);
      water.assign(max(rutFloor.mul(pools), potWater).mul(wet));
    });

    // Grit on gravel: a lightness per GRIT_CELL cell, where cells span a few pixels.
    const grit = pick(code, (p) => p.grit);
    If(grit.greaterThan(0).and(fp.lessThan(0.09)), () => {
      const gc = wrappedCell(i.wrapped, GRIT_CELL);
      const gh = cellHashNode(ivec3(gc.key), uint(SEED_GRIT));
      const gritDetail = float(1).sub(smoothstep(0.03, 0.09, fp));
      shade.assign(shade.mul(hashBitsNode(gh, 0).sub(0.5).mul(2).mul(grit).mul(gritDetail).add(1)));
    });

    // Setts: courses across the road, offset by half a sett every other course; each sett its own
    // shade and tilt, in dark joints; within 30 m.
    const setts = pick(code, (p) => (p.setts ? 1 : 0));
    If(setts.greaterThan(0.5).and(i.distance.lessThan(30)), () => {
      const course = pick(code, (p) => p.setts?.[0] ?? 0.15);
      const length_ = pick(code, (p) => p.setts?.[1] ?? 0.25);
      const ya = i.along.div(course);
      const row = floor(ya);
      const xa = i.x.div(length_).add(fract(row.mul(0.5)));
      const col = floor(xa);
      const sh = cellHashNode(ivec3(vec3(row, col, 0)), uint(SEED_SETTS));
      const settsDetail = float(1)
        .sub(smoothstep(0.02, 0.06, fp))
        .mul(float(1).sub(smoothstep(20, 30, i.distance)))
        .mul(onTrack);
      const fy = fract(ya);
      const fx = fract(xa);
      const jy = min(fy, float(1).sub(fy)).mul(course);
      const jx = min(fx, float(1).sub(fx)).mul(length_);
      const joint = float(1).sub(smoothstep(0.008, 0.02, min(jx, jy)));
      shade.assign(
        shade.mul(
          mix(
            float(1),
            mix(hashBitsNode(sh, 0).sub(0.5).mul(0.2).add(1), float(0.55), joint),
            settsDetail,
          ),
        ),
      );
      gx.addAssign(
        hashBitsNode(sh, 10).sub(0.5).mul(0.16).mul(settsDetail).mul(float(1).sub(joint)),
      );
      gy.addAssign(
        hashBitsNode(sh, 20).sub(0.5).mul(0.16).mul(settsDetail).mul(float(1).sub(joint)),
      );
    });
  }
  return {
    road,
    grass,
    median: between,
    shade,
    gradient: i.across.mul(gx).add(i.dir.mul(gy)).add(potGrad) as V3,
    water,
  };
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
 * (levels 3 to 5) every light. Villages below a tier show there through
 * the rural glow instead. Per level-6 tile (levels 6 and finer) every light again, and the
 * hamlets' ground (`BUILT_HAMLET`, P-065), whose thousands would burden a coarser list.
 */
/** Dark shoulders along wide concrete: width (m), least width on screen (px). */
export const SHOULDER_WIDTH = 12;
export const SHOULDER_PIXELS = 2;
/** Concrete half-widths (m) above this get shoulders: wide paved yards, not lanes. */
export const SHOULDER_MIN_HALF = 15;

export const LIGHT_LEVELS = [0, 1, 3, 6] as const;
/**
 * The widest the edge noise makes a built-up patch: a disk's radius times up to 1.25, an
 * outline's up to 1.1 (`LightShading.sample`'s `wobble` and the outline's factor).
 */
const LIGHT_WOBBLE_MAX = 1.25;
const LIGHT_OUTLINE_NOISE_MAX = 1.1;
export const LIGHT_LEVEL = 1;
const TIER_RADIUS = [5000, 2000, 0, 0];

export class LightTables {
  /** Two vec4 per light: (direction, radius), (intensity, built-up radius, kind, extra). */
  readonly lights: Float32Array;
  readonly lists: Uint32Array;
  /** Towns' urban extent radii, URBAN_VERTICES each (InfraScene.outlines). */
  readonly outlines: Float32Array;
  /** The urban ground's pattern, one vec4 per light (InfraScene.townInfo). */
  readonly info: Float32Array;
  /**
   * Each light's reach (m, WP-2.48): the farthest its light or its built-up patch can fall
   * from its center, the largest of its light's radius and its patch's (the disk's at the
   * edge noise's widest, or the outline's farthest vertex at it), a hundredth over for
   * rounding. `LightShading.sample` skips the lights a fragment lies beyond, which add
   * nothing there.
   */
  readonly reach: Float32Array;
  private readonly ranges = new Map<string, RiverRange>();

  constructor(
    towns: Float32Array,
    radius: number,
    outlines?: Float32Array,
    info?: Float32Array,
    hamlets: Float32Array = new Float32Array(0),
  ) {
    const lights = new Float32Array(towns.length + hamlets.length);
    lights.set(towns);
    lights.set(hamlets, towns.length);
    const firstHamlet = towns.length / 8;
    this.lights = lights.length ? lights : new Float32Array(8);
    this.outlines = outlines?.length ? outlines : new Float32Array(1);
    this.info = new Float32Array((this.lights.length / 8) * 4);
    if (info && info.length === (towns.length / 8) * 4) this.info.set(info);
    const count = lights.length / 8;
    this.reach = new Float32Array(Math.max(1, count));
    for (let i = 0; i < count; i++) {
      const b = i * 8 + 4;
      let patch = lights[b + 1]! * LIGHT_WOBBLE_MAX;
      const shape = lights[b + 3]!;
      if (lights[b + 2]! < 0.5 && shape > 0.5) {
        const base = (Math.round(shape) - 1) * URBAN_VERTICES;
        for (let k = 0; k < URBAN_VERTICES; k++)
          patch = Math.max(patch, (this.outlines[base + k] ?? 0) * LIGHT_OUTLINE_NOISE_MAX);
      }
      this.reach[i] = Math.max(lights[i * 8 + 3]!, patch) * 1.01 + 1;
    }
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
        if (i >= firstHamlet && tier < LIGHT_LEVELS.length - 1) return;
        const keys = new Set<string>([tileKeyString(tileForDirection(p, level))]);
        // Rings no farther apart than half the tier's least tile, so none inside is missed.
        const rings = Math.ceil(reach / (0.35 / (1 << level)));
        for (let ring = 1; ring <= rings; ring++)
          for (let k = 0; k < 8 * ring; k++) {
            const a = (k / (8 * ring)) * 2 * Math.PI;
            const at = (reach * ring) / rings;
            q.copy(p)
              .addScaled(east, at * Math.cos(a))
              .addScaled(north, at * Math.sin(a))
              .normalize();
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
  /** Where the lights' reach starts in `outlines` (WP-2.48). */
  private readonly reachStart;
  /** Beyond this distance (m) the urban ground gives way to its roofs. */
  readonly groundRange = uniform(11_000);

  constructor(
    tables: LightTables | null,
    private readonly radius: number,
    nodes = new TableNodes(),
  ) {
    const l = tables?.lights ?? new Float32Array(8);
    const lists = tables?.lists ?? new Uint32Array(1);
    this.lights = nodes.table('lights', new StorageBufferAttribute(l, 4), 'vec4');
    this.lists = nodes.table('light lists', new StorageBufferAttribute(lists, 1), 'uint');
    // The outlines and, after them, the pattern's four floats per light: one storage
    // buffer, since the terrain's fragment stage is at WebGPU's default of 8.
    // The lights' reach after them (WP-2.48).
    const o = tables?.outlines ?? new Float32Array(1);
    const inf = tables?.info ?? new Float32Array(4);
    const reach = tables?.reach ?? new Float32Array(1);
    const both = new Float32Array(o.length + inf.length + reach.length);
    both.set(o);
    both.set(inf, o.length);
    both.set(reach, o.length + inf.length);
    this.reachStart = nodes.index('light reach at', o.length + inf.length);
    this.outlines = nodes.table('light outlines', new StorageBufferAttribute(both, 1), 'float');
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
    surface?: TownSurface,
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
          planned.assign(
            city.ground(p, this.lights.element(bestId.mul(2)).xyz, bestId, footprint, surface),
          );
        });
      }
      const near = float(1).sub(smoothstep(this.groundRange.mul(0.8), this.groundRange, distance));
      If(planned.w.greaterThan(0.4), () => {
        out.assign(mix(roofs, planned.xyz, near));
        // An earthen settlement's dust runs out into the natural ground.
        If(planned.w.greaterThan(1.5), () => {
          keep.assign(mix(float(1), planned.w.sub(2), near));
        });
        // The plan's surface near the camera only: from afar the roofs.
        if (surface) {
          surface.soil.assign(surface.soil.mul(near));
          surface.dirt.assign(surface.dirt.mul(near));
          surface.grass.assign(surface.grass.mul(near));
          if (surface.own) surface.own.assign(surface.own.mul(near));
        }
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
   *
   * A light the fragment lies beyond (its `LightTables.reach`, or its least drawn radius
   * where a pixel is wider) adds nothing and is skipped after its distance (WP-2.48).
   */
  sample(
    planetPosition: V3,
    start: F,
    count: F,
    footprint: F,
    edgeNoise: F,
    /** `dusty`, a variable, is set near an earthen settlement: its plan says how far its ground goes. */
    planned?: { city: CityGround; keep: F; near: F; dusty?: F } | null,
    /** 0 turns the reach test off, so every light in the list is evaluated (the benchmark's). */
    reachTest: F = float(1) as F,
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
        const d = length(p.sub(a.xyz)).mul(this.radius).toVar();
        // A light adds nothing beyond its reach and its least drawn radius (WP-2.48): the
        // fragment skips the rest of it.
        const reach = max(this.outlines.element(id.add(this.reachStart)), minRadius);
        If(d.lessThan(reach).or(reachTest.lessThan(0.5)), () => {
          const b = this.lights.element(id.mul(2).add(1));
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
          if (planned?.dusty) {
            const near = planned.city.dusty(id).mul(smoothstep(0.7, 1, planned.near));
            planned.dusty.assign(max(planned.dusty, near));
          }
          // A hamlet's disc shows its plan near the camera, and nothing without one.
          const hamlet = planned
            ? planned.city.planned(id).mul(planned.near)
            : (float(0) as unknown as F);
          If(b.z.lessThan(0.5), () => {
            town.assign(max(town, c.mul(select(b.z.greaterThan(0.1), hamlet, float(1)))));
          }).ElseIf(b.z.lessThan(1.5), () => {
            industry.assign(max(industry, c));
          });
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
