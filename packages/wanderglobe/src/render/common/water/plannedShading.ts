/**
 * The planned rivers and streams in the terrain's fragment stage (docs/water): the nearest reach of
 * a tile's list (`waterTables.ts`), and from it the water, its white water, the wet edge, the bare
 * sediment beside it and the sand of a dry wash.
 *
 * **Where the water is.** Close up the ground carries the channel: the mesh is lifted to the water's
 * level over the carved bed, and the vertex attribute that gives a lake's depth is positive there.
 * Where the mesh is fine enough for the channel (`CARRIED`), that attribute draws the shoreline and
 * the reach says whose water it is. A channel narrower than that, or a coarser tile, is drawn by the
 * distance to its line: the half-width with the section's own ragged edge
 * (`world/water/channelSection.ts`), at least `RiverStyle.minPixels` wide. `RiverStyle.carved` says
 * whether the meshes carry channels at all.
 *
 * **Threads.** A braided or many-threaded belt has threads and bars by the function the ground is
 * carved with (`threadDepth`, ported here); where a thread is below a pixel the belt takes the mean.
 *
 * Offsets are taken from the fragment's position relative to the eye, with the eye split into a
 * whole and a fractional part, so the edge of a stream does not step at float32's 3 cm.
 */
import { StorageBufferAttribute } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  Continue,
  cross,
  dot,
  float,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  select,
  sin,
  smoothstep,
  step,
  vec3,
} from 'three/tsl';
import { CHANNEL_SECTION } from '../../../world/water/channelSection';
import { ChannelType, EX_FLAGS, PATTERN_PERIOD } from '../../../world/water/types';
import { bankNoise } from './riverShading';
import type { RiverStyle } from './riverShading';
import { BELT_BRAID, SPEED_UNIT, WATER_VEC4S, WHITE_STEPS } from './waterTables';
import type { WaterTables } from './waterTables';
import { TableNodes } from '../tableNodes';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type B = Node<'bool'>;

const TAU = 2 * Math.PI;

/** The channel's width over the mesh's spacing at which the mesh begins to carry it, and does. */
export const CARRIED: readonly [number, number] = [1.6, 3.2];
/** The distance to a lake's or the sea's shore (m, positive in it) over which the water is theirs. */
const LAKE_SHORE: readonly [number, number] = [-6, -2];
/**
 * The rise per meter of a mesh's facet over which its standing water is none: on the face of a fall
 * the depth runs from the pool's at the foot to the upper river's at the lip, and says nothing of
 * what lies between.
 */
export const FACE: readonly [number, number] = [1, 1.6];
/** The part of a belt's width its widest thread takes, for the same test. */
const THREAD_SHARE = 0.22;
/** The braid's share over which the ground turns from one channel into threads (`packSections`). */
const BRAIDED: readonly [number, number] = [BELT_BRAID, 0.6];
/** The water's share of a many-threaded belt, for threads below a pixel. */
const BELT_WATER = 0.62;

/** Bare sediment beside the water: river sand and gravel (linear), and a dry wash's bed. */
export const SEDIMENT = {
  sand: [0.46, 0.365, 0.215] as const,
  gravel: [0.3, 0.27, 0.225] as const,
  wash: [0.5, 0.4, 0.25] as const,
  /** The strip's width over the half-width: beside any river, and more inside a full bend. */
  strip: [0.05, 0.45] as const,
  /** The widest strip (m), and how far over the water's level its ground may stand (m). */
  widest: 55,
  height: [0.5, 1.6] as const,
  /** The share of the ground's color it covers. */
  cover: 0.75,
};

const attributes = new WeakMap<WaterTables, StorageBufferAttribute>();

/** The records' storage attribute, one per tables: lists made later are written into it. */
function recordAttribute(tables: WaterTables): StorageBufferAttribute {
  let a = attributes.get(tables);
  if (!a) {
    const made = new StorageBufferAttribute(tables.records, 4);
    attributes.set(tables, made);
    tables.onWrite = (first, count) => {
      made.addUpdateRange(first, count);
      made.needsUpdate = true;
    };
    a = made;
  }
  return a;
}

/**
 * The bed at `xi` (−1 the right edge to 1 the left) of a many-threaded belt: `threadDepth` of
 * `channelSection.ts`, term for term.
 */
export function threadDepthNode(xi: F, turns: F, phase: F): F {
  const s = CHANNEL_SECTION;
  const th = turns.mul(TAU / PATTERN_PERIOD);
  let best: F = float(-1) as F;
  for (let i = 0; i < s.threads; i++) {
    const a = phase.mul(7).add(i * 0.37);
    const c = float(-0.72 + (1.44 * i) / (s.threads - 1)).add(
      sin(th.mul(7 + 4 * i).add(a.mul(TAU)))
        .mul(0.62)
        .add(sin(th.mul(13 + 6 * i).add(a.mul(TAU * 1.7))).mul(0.38))
        .mul(s.sway),
    );
    const w = sin(th.mul(5 + 3 * i).add(a.mul(TAU * 2.3)))
      .mul(0.07)
      .add(0.15 + (i === 1 ? 0.07 : 0));
    const y = xi.sub(clamp(c, -0.84, 0.84)).div(w);
    best = max(best, float(1).sub(y.mul(y))) as F;
  }
  return best;
}

/** The half-width's factor at the patterns' clock: `edgeFactor` of `world/water/plannedWater.ts`. */
export function edgeNode(turns: F, phase: F): F {
  const { edge, edgeCycles } = CHANNEL_SECTION;
  const th = turns.mul(TAU / PATTERN_PERIOD);
  return sin(th.mul(edgeCycles[0]).add(phase.mul(TAU)))
    .mul(edge[0])
    .add(sin(th.mul(edgeCycles[1]).add(phase.mul(TAU * 3.7))).mul(edge[1]))
    .add(1) as F;
}

export interface PlannedInputs {
  /** The fragment relative to the eye (m), its position from the planet's center, and its up. */
  relative: V3;
  planet: V3;
  up: V3;
  start: F;
  count: F;
  /** Meters per pixel. */
  footprint: F;
  /** Where the loop runs. */
  gate: B;
  /** The mesh's vertex spacing (m) where it may carry channels, else 0. */
  spacing: F;
  /** The signed depth of standing water over the ground (m) and its change per pixel. */
  lake: F;
  lakeWidth: F;
  /** Signed distance to the sea's or a lake's shore (m), positive in the water; none by a river. */
  shore: F;
  /** The ground's height (m). */
  height: F;
  /** The rise per meter of the mesh's facet here. */
  steep: F;
}

/** What `sample` finds, as variables of the calling shader function. */
export interface PlannedWater {
  /** Water as drawn, and its true share of the pixel (for reflections). */
  cover: F;
  physical: F;
  /** White water of fast reaches. */
  white: F;
  /** How broken the water's surface is, 0 to 1, at any distance: broken water mirrors no sun. */
  broken: F;
  /** The dark, wet edge just outside the water. */
  bank: F;
  /**
   * 1 where standing water in the mesh is a river's or a stream's, in or by its carved channel and
   * not in a lake: `cover` alone says how much of the pixel is water there.
   */
  channel: F;
  /** 1 within the banks of a river or a stream, below sea level too: a river's mouth has no surf. */
  within: F;
  /** Depth of the water (m), and its suspended sediment (mg/l). */
  depth: F;
  silt: F;
  /** Bare sediment beside or between the water, or a dry wash's bed, and its color. */
  sediment: F;
  sedimentColor: V3;
}

export class PlannedShading {
  private readonly records;
  private readonly lists;
  /** Not a number in the shader's text: each world would compile its own. */
  private readonly firstRecord;

  constructor(
    tables: WaterTables,
    private readonly radius: number,
    private readonly style: RiverStyle,
    /** The eye from the planet's center: whole meters, and the rest. */
    private readonly eye: { high: V3; low: V3 },
    nodes = new TableNodes(),
  ) {
    this.records = nodes.table('water records', recordAttribute(tables), 'vec4');
    this.lists = nodes.table('water lists', new StorageBufferAttribute(tables.lists, 1), 'uint');
    this.firstRecord = nodes.number('water lists end', tables.lists.length);
  }

  /** The water at a fragment. Call inside a shader function: the result's fields are variables. */
  sample(i: PlannedInputs): PlannedWater {
    const out = {
      cover: float(0).toVar(),
      physical: float(0).toVar(),
      white: float(0).toVar(),
      broken: float(0).toVar(),
      bank: float(0).toVar(),
      channel: float(0).toVar(),
      within: float(0).toVar(),
      depth: float(1).toVar(),
      silt: float(0).toVar(),
      sediment: float(0).toVar(),
      sedimentColor: vec3(...SEDIMENT.sand).toVar(),
    };
    const { style } = this;
    const mesh = style.carved.mul(step(0.5, i.spacing)).toVar();
    const word = (id: Node<'int'>, k: number) =>
      this.records.element(id.mul(WATER_VEC4S).add(k)) as V4;
    const fp = max(i.footprint, 0.02).toVar();
    // No water stands on a cliff: what falls there is the river's by its line, the rest is rock.
    const face = smoothstep(FACE[0], FACE[1], i.steep).mul(mesh).toVar();
    out.channel.assign(face);
    const minHalf = fp.mul(style.minPixels).mul(0.5).toVar();
    // The nearest channel and the nearest belt by their drawn banks: the record, the place along
    // it, the offset from it, and the half-width with its ragged edge.
    const found = [0, 1].map(() => ({
      gap: float(1e9).toVar(),
      id: int(-1).toVar(),
      along: float(0).toVar(),
      off: vec3(0).toVar(),
      half: float(1).toVar(),
    }));
    // Offsets on the sphere of the records: the fragment stands `height` over it.
    const scale = float(this.radius).div(length(i.planet)).toVar();
    const direct = i.start.greaterThanEqual(this.firstRecord).toVar();
    const first = int(select(direct, i.start.sub(this.firstRecord), i.start)).toVar();
    const end = select(i.gate, int(i.count), int(0));
    const raggedness = CHANNEL_SECTION.edge[0] + CHANNEL_SECTION.edge[1];
    Loop({ start: int(0), end, type: 'int' }, ({ i: k }) => {
      const r = int(first.add(k)).toVar();
      If(direct.not(), () => {
        r.assign(this.lists.element(r).toInt());
      });
      const a = word(r, 0).toVar();
      const b = word(r, 1).toVar();
      const u = b.xyz.sub(a.xyz).toVar();
      const d0 = i.relative.add(this.eye.high.sub(a.xyz).add(this.eye.low)).toVar();
      const q = d0.sub(i.up.mul(dot(d0, i.up))).mul(scale);
      const t = clamp(dot(q, u).div(max(dot(u, u), 1e-6)), 0, 1).toVar();
      const o = q.sub(u.mul(t)).toVar();
      const line = mix(a.w, abs(b.w), t).toVar();
      const x = length(o).toVar();
      const consider = (f: (typeof found)[number]) => {
        // The edge is worked out only where it can be the nearest.
        If(x.sub(max(line.mul(1 + raggedness), minHalf)).lessThan(f.gap), () => {
          const level = word(r, 2);
          const half = line.mul(edgeNode(mix(level.z, level.w, t), word(r, 3).w)).toVar();
          const gap = x.sub(max(half, minHalf)).toVar();
          If(gap.lessThan(f.gap), () => {
            f.gap.assign(gap);
            f.id.assign(r);
            f.along.assign(t);
            f.off.assign(o);
            f.half.assign(half);
          });
        });
      };
      If(b.w.lessThan(0), () => consider(found[1]!)).Else(() => consider(found[0]!));
    });
    // The widest strip beside a bank, and the ground a mesh's water may stand on past it.
    const near = fp.mul(2).add(SEDIMENT.widest + 25);
    Loop({ start: int(0), end: int(2), type: 'int' }, ({ i: which }) => {
      const belted = int(which).equal(int(1)).toVar();
      const id = select(belted, found[1]!.id, found[0]!.id).toVar();
      const best = select(belted, found[1]!.gap, found[0]!.gap).toVar();
      If(best.greaterThan(near), () => {
        Continue();
      });
      const along = select(belted, found[1]!.along, found[0]!.along).toVar();
      const off = select(belted, found[1]!.off, found[0]!.off).toVar();
      const half = select(belted, found[1]!.half, found[0]!.half).toVar();
      const level = word(id, 2).toVar();
      const what = word(id, 3).toVar();
      const form = word(id, 4).toVar();
      const type = int(what.z).toVar();
      const has = (flag: number) =>
        select(type.bitAnd(int(flag)).notEqual(int(0)), float(1), float(0));
      const dry = has(EX_FLAGS.dry).toVar();
      const stream = has(EX_FLAGS.stream).toVar();
      const kind = type.bitAnd(int(15)).toVar();
      const is = (t: number) => select(kind.equal(int(t)), float(1), float(0));
      const phase = what.w;
      const turns = mix(level.z, level.w, along).toVar();
      const surface = mix(level.x, level.y, along).toVar();
      const x = length(off).toVar();
      // Left of the flow is positive, as in the section.
      const from = word(id, 0).xyz;
      const chord = word(id, 1).xyz.sub(from);
      const left = dot(off, normalize(cross(from, chord)));
      const side = clamp(left.div(half.mul(0.3)), -1, 1).toVar();
      const drawn = max(half, minHalf).toVar();
      // Ahead of a river's end lies no bank of its own (as in the section): a lake it runs into is
      // the lake's, up to the last of the river.
      const ahead = abs(dot(off, normalize(chord))).div(max(x, 0.01));
      const banked = float(1)
        .sub(
          smoothstep(CHANNEL_SECTION.ends[0], CHANNEL_SECTION.ends[1], ahead).mul(
            smoothstep(0.9, 1, x.div(drawn)),
          ),
        )
        .toVar();
      const fraction = min(half.div(drawn), 1).toVar();
      // A wide river reads at any distance; a brook fades with its share of the pixel, or a wet
      // country's streams would lie over it as a net of equal lines. A wash is ground: it fades.
      const legibility = style.legibility.mul(mix(float(1), float(0.35), stream));
      const strength = mix(fraction, float(1), legibility)
        .mul(mix(float(1), smoothstep(0.04, 0.3, fraction), stream))
        .toVar();
      // Drawn at its true width, and wide enough on screen for what lies across it.
      const widthPx = half.mul(2).div(fp).toVar();
      const resolved = smoothstep(0.7, 1, fraction)
        .mul(smoothstep(3, 8, widthPx))
        .toVar();

      // The threads of a belt.
      const xi = side.mul(x.div(half)).toVar();
      const belt = smoothstep(BRAIDED[0], BRAIDED[1], what.x).toVar();
      const thread = float(1).toVar();
      const threadWater = float(1).toVar();
      // How bare the ground between threads is: a braided river moves its bars every flood, the
      // islands of a many-threaded one stand for centuries and grow over but for their shores.
      const bare = float(1).toVar();
      const settled = is(ChannelType.Anastomosing).toVar();
      const shoal = float(0).toVar();
      If(belt.greaterThan(0), () => {
        const c = threadDepthNode(xi, turns, phase).toVar();
        const seen = smoothstep(1.5, 4, half.mul(THREAD_SHARE * 2).div(fp));
        // The bed's slope at a thread's edge is about 2 / 0.15 per half-width.
        const edge = max(fp.mul(13).div(half), 1e-3);
        threadWater.assign(mix(float(BELT_WATER), clamp(c.div(edge).add(0.5), 0, 1), seen));
        thread.assign(mix(float(0.6), clamp(c, 0, 1), seen));
        shoal.assign(smoothstep(-0.2, 0, c).mul(seen));
        bare.assign(mix(float(1), smoothstep(-0.55, -0.1, c).mul(seen), settled));
      });
      const wetShare = mix(float(1), threadWater, belt).toVar();

      // By distance, or where the mesh carries the channel by its own shoreline.
      const inside = clamp(float(0.5).sub(x.sub(drawn).div(fp)), 0, 1).toVar();
      const channelWidth = half.mul(2).mul(mix(float(1), float(THREAD_SHARE), belt));
      const carried = mesh
        .mul(smoothstep(CARRIED[0], CARRIED[1], channelWidth.div(max(i.spacing, 0.5))))
        .mul(float(1).sub(face))
        .toVar();
      // A vertex in the channel lifts the mesh as far as the next ones: water stands up to a cell's
      // diagonal past the bank, and a wide river's over low ground beside it. Farther out it is
      // another's, a marsh's pool or a pond.
      const cell = i.spacing.mul(1.45).toVar();
      const by = float(1)
        .sub(
          smoothstep(
            half.add(cell).add(mix(float(1), float(8), carried)),
            half.add(cell.mul(1.25)).add(mix(float(3), float(20), carried)),
            x,
          ),
        )
        .mul(banked)
        .toVar();
      out.within.assign(max(out.within, by));
      out.channel.assign(
        max(
          out.channel,
          by.mul(mesh).mul(float(1).sub(smoothstep(LAKE_SHORE[0], LAKE_SHORE[1], i.shore))),
        ),
      );
      const shore = smoothstep(i.lakeWidth.negate(), i.lakeWidth, i.lake);
      const shape = mix(inside.mul(wetShare), shore.mul(by), carried)
        .mul(float(1).sub(dry))
        .toVar();
      const cover = shape.mul(mix(strength, float(1), carried)).toVar();
      // A brook that runs into a belt's thread ends there: the thread's depth, and none of its foam.
      const wins = cover
        .greaterThan(out.cover)
        .or(belted.and(cover.greaterThan(0.5)))
        .toVar();
      If(belted, () => {
        out.white.mulAssign(float(1).sub(shape));
      });
      out.cover.assign(max(out.cover, cover));
      out.physical.assign(max(out.physical, shape.mul(mix(fraction, float(1), carried))));
      // The depth: the mesh's own, or the section's profile, its mean where that is too narrow. A
      // belt keeps to its own: a brook cuts its bed across the threads, a dark line from the bank.
      const across = float(1).sub(xi.mul(xi)).max(0);
      const profile = mix(across, thread, belt);
      If(wins, () => {
        out.silt.assign(form.w.floor());
        out.depth.assign(
          mix(
            form.z.mul(mix(float(0.67), profile, resolved)),
            max(i.lake, 0),
            carried.mul(float(1).sub(belt)),
          ),
        );
      });

      // White water: throughout a steep reach, and first along the banks. A still oxbow has none.
      const rapid = mix(what.y.floor().div(WHITE_STEPS), fract(what.y).div(0.99), along)
        .mul(float(1).sub(is(ChannelType.Oxbow)))
        .toVar();
      // A channel a few pixels wide averages its ripples and its banks' turns: it glitters no more.
      const narrow = smoothstep(0.08, 0.5, fp.div(max(half.mul(2), 0.5)));
      out.broken.assign(max(out.broken, max(rapid, narrow.mul(0.5)).mul(shape)));
      const edgeWidth = max(max(half.mul(0.33), min(half, 4)), fp);
      const rim = float(1).sub(smoothstep(0, 1, drawn.sub(x).div(edgeWidth)));
      out.white.assign(
        max(
          out.white,
          max(rim, rapid.mul(0.6)).mul(rapid).mul(resolved).mul(shape).mul(style.whiteWater),
        ),
      );

      // Beside the water. The strip of bare sediment is widest inside a bend and on low ground.
      const outside = float(1).sub(shape).toVar();
      const bend = mix(form.x, form.y, along);
      const inner = clamp(bend.mul(side).negate(), 0, 1);
      const ragged = bankNoise(i.planet, max(half.mul(0.6), 6) as F, 5);
      const strip = min(
        half.mul(inner.mul(SEDIMENT.strip[1]).add(SEDIMENT.strip[0])).add(0.5),
        SEDIMENT.widest,
      )
        .mul(ragged.mul(0.45).add(1))
        .toVar();
      const beside = clamp(
        float(0.5).sub(x.sub(drawn.add(strip)).div(max(fp, strip.mul(0.3)))),
        0,
        1,
      ).mul(banked);
      const over = i.height.sub(surface);
      const low = mix(
        float(1),
        float(1).sub(smoothstep(SEDIMENT.height[0], SEDIMENT.height[1], over)),
        mesh,
      );
      // Bars between threads are bare; a wash is bare from edge to edge.
      const bars = inside.mul(belt).mul(bare);
      const strewn = max(beside.mul(low).mul(mix(float(1), bare, belt)), bars)
        .mul(outside)
        .mul(resolved);
      const bed = inside.mul(dry).mul(fraction);
      const sediment = max(strewn.mul(SEDIMENT.cover), bed.mul(0.9)).toVar();
      const coarse = clamp(
        max(max(belt.sub(settled), is(ChannelType.Cascade)), smoothstep(0.02, 0.3, rapid)),
        0,
        1,
      );
      // A wash's threads lie a shade darker than its bars.
      const washed = vec3(...SEDIMENT.wash).mul(mix(float(1), wetShare.mul(-0.16).add(1.04), belt));
      If(sediment.greaterThan(out.sediment).or(wins), () => {
        out.sediment.assign(max(out.sediment, sediment));
        out.sedimentColor.assign(
          mix(mix(vec3(...SEDIMENT.sand), vec3(...SEDIMENT.gravel), coarse), washed, dry),
        );
      });
      // The wet edge: an eighth of the width, 0.3 to 6 m, at least a pixel.
      const damp = max(clamp(half.mul(0.25), 0.3, 6), fp);
      const rimOut = clamp(float(0.5).sub(x.sub(drawn.add(damp)).div(fp)), 0, 1).mul(banked);
      const wetByMesh = float(1)
        .sub(smoothstep(0, 0.35, over))
        .mul(by);
      const damped = mix(mix(rimOut, shoal, belt), wetByMesh, carried)
        .mul(outside)
        .mul(resolved)
        .mul(float(1).sub(dry))
        .mul(style.bank);
      out.bank.assign(max(out.bank, damped));
    });
    // What lies beside one is not under the other's water.
    out.bank.mulAssign(float(1).sub(out.cover));
    out.sediment.mulAssign(float(1).sub(out.cover));
    return out as unknown as PlannedWater;
  }

  /** The speed of a record's water (m/s), from its last word. */
  static speed(silt: F): F {
    return fract(silt).mul(SPEED_UNIT) as F;
  }
}
