/**
 * The urban ground from settlement plans: the
 * terrain shader reads each planned town's per-chunk feature fields (`chunkField`)
 * near the camera, in place of the interim street grid.
 *
 * Buffers, written in place with update ranges:
 * - `recordPlan`: per light record, 0, or 1 + the plan slot drawing its ground;
 * - `plans`: per plan slot, (first chunk index i, j, chunks across, table base), its mask, and
 *   an earthen settlement's dust (`setDust`);
 * - `chunks`: per plan slot, CHUNKS_PER_PLAN entries: the field slot of each chunk or −1;
 * - `fields`: FIELD_SLOTS fields of FIELD_TEXELS² u32 texels.
 *
 * A planned town whose chunk has no field yet draws neutral built ground, not the
 * interim grid, so the grid's streets never show under the plan's buildings.
 */
import { Color, StorageBufferAttribute } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  cross,
  dot,
  float,
  floor,
  Fn,
  If,
  int,
  length,
  max,
  mix,
  normalize,
  select,
  sin,
  smoothstep,
  uint,
  uintBitsToFloat,
  vec3,
  vec4,
} from 'three/tsl';
import { TableNodes } from '../../common/tableNodes';
import {
  CHUNK,
  FIELD_TEXELS,
  FIELD_WORDS,
  MASK_CELL,
  NO_SEGMENT,
  SEG_ORIGIN,
  SEG_SCALE,
  SEG_WORDS,
  MASK_MAX_CELLS,
  NO_BLOCK,
} from '../../../world/settlements/pack';
import type { PackedPlan } from '../../../world/settlements/pack';
import { Ground, StreetKind } from '../../../world/settlements/types';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type I = Node<'int'>;

export const PLAN_SLOTS = 16;
/** Chunks a plan's table holds: a 24 × 24 km square at most. */
export const CHUNKS_PER_PLAN = 24 * 24;
export const FIELD_SLOTS = 128;
/** Chunk indices are stored biased, so negative ones fit a u32. */
const BIAS = 1 << 15;
/**
 * Words per plan slot: chunk grid (i0, j0, across, table base), mask (x0, y0, nx, ny), dust (linear
 * rgb and 1, as floats, where the settlement is earthen, 2 where it is a wet land's; else 0), and
 * a wet land's green (linear rgb and a spare).
 */
const PLAN_WORDS = 16;
const DUST_AT = 8;
const MASK_WORDS = MASK_MAX_CELLS / 32;

const lin = (h: number) => {
  const c = new Color().setHex(h);
  return vec3(c.r, c.g, c.b);
};

/** Ground colors by `Ground`, then street surfaces (palette, plus sports and cemetery). */
const GROUND_HEX: Record<number, number> = {
  [Ground.Courtyard]: 0xa89f8e,
  [Ground.Garden]: 0x7e9456,
  [Ground.Park]: 0x6f8a4e,
  [Ground.Square]: 0xc9bca4,
  [Ground.Yard]: 0x8a7a62,
  [Ground.Paving]: 0xa0968a,
  [Ground.Gravel]: 0x8a8172,
  [Ground.Green]: 0x7fa860,
  [Ground.Cemetery]: 0x7e8c6a,
  [Ground.Croft]: 0x7c9558,
};

/**
 * What a planned town's ground is made of at a point (WP-2.44), 0..1 each: `soil`, beaten earth
 * in the soil's color (streets, lanes, paths); `dirt` and `grass`, the share the painted kit's
 * dirt and grass wear. Variables the caller makes; `CityGround.ground` assigns them.
 */
export interface TownSurface {
  soil: F;
  dirt: F;
  grass: F;
  /**
   * An earthen settlement's streets (WP-2.225): the distance to the nearest one's edge (m, negative
   * inside; `NO_STREET` where there is none) and to its middle, 1 where carts pass through it, 1 on
   * a square; and the way from its middle to the point as a unit vector.
   */
  street?: V4;
  away?: V3;
  /**
   * In a wet land's settlement (WP-2.229), the color of its bare ground, which a road through it
   * wears, and the share of the ground that is the settlement's.
   */
  bare?: V3;
  own?: F;
  /** Where the land's own ground shows through the pastures: open ground there, never a wood's floor. */
  open?: F;
}

/** How far a settlement's ground varies (WP-2.271), 0..1 each. */
const PATCHES = {
  /** Grass over a yard, a lawn's dry patches, and the soil's share of a yard's color. */
  weeds: 0.8,
  dry: 0.55,
  soil: 0.72,
  /** The wild ground over the pastures at a village's edge, and over its greens and gardens. */
  wild: { croft: 0.6, lawn: 0.3 },
} as const;

/** `TownSurface.street`'s distance where no street is near. */
export const NO_STREET = 1e4;

/**
 * Words of the town ground's buffer lent to another ground table, as floats (the terrain's
 * fragment stage is at WebGPU's default of 8 storage buffers, so a new table shares this one).
 */
export interface GroundTail {
  /** The tail as floats, written on the CPU. */
  readonly floats: Float32Array;
  /** Uploads the tail. */
  touch(): void;
  /** Vec4 `i` of the tail on the GPU (inlined). */
  vec4(i: Node<'int'>): Node<'vec4'>;
}

export class CityGround {
  /**
   * One u32 buffer (the terrain's fragment stage is at WebGPU's default of 8 storage
   * buffers): per light record its plan slot + 1; per plan slot (i0 + BIAS, j0 + BIAS,
   * chunks across, table base); per plan slot CHUNKS_PER_PLAN field slots + 1 (0: none);
   * then the fields; then, where asked, a tail lent to another ground table (`GroundTail`).
   */
  readonly attr: StorageBufferAttribute;
  /** The words after the town's tables, lent to another table (the furlongs, WP-2.64a). */
  readonly tail: GroundTail | null;
  private readonly data;
  private readonly words: Uint32Array;
  private readonly floats: Float32Array;
  private readonly plansAt: number;
  private readonly chunksAt: number;
  private readonly fieldsAt: number;
  private readonly masksAt: number;
  /** The same for the shaders: as numbers in their text each world would compile its own. */
  private readonly from;

  constructor(
    private readonly lightCount: number,
    private readonly radius: number,
    tailVec4s = 0,
    nodes = new TableNodes(),
  ) {
    this.plansAt = Math.max(1, lightCount);
    this.chunksAt = this.plansAt + PLAN_SLOTS * PLAN_WORDS;
    this.masksAt = this.chunksAt + PLAN_SLOTS * CHUNKS_PER_PLAN;
    this.fieldsAt = this.masksAt + PLAN_SLOTS * MASK_WORDS;
    const tailAt = this.fieldsAt + FIELD_SLOTS * FIELD_WORDS;
    this.from = {
      plans: nodes.index('town plans at', this.plansAt),
      chunks: nodes.index('town chunks at', this.chunksAt),
      masks: nodes.index('town masks at', this.masksAt),
      fields: nodes.index('town fields at', this.fieldsAt),
      tail: nodes.index('town tail at', tailAt),
    };
    const from = this.from;
    this.words = new Uint32Array(tailAt + tailVec4s * 4);
    this.floats = new Float32Array(this.words.buffer);
    this.attr = new StorageBufferAttribute(this.words, 1);
    this.data = nodes.table('town ground', this.attr, 'uint');
    const data = this.data;
    const word = (i: I) => uintBitsToFloat(data.element(i)) as unknown as F;
    this.tail =
      tailVec4s > 0
        ? {
            floats: new Float32Array(this.words.buffer, tailAt * 4, tailVec4s * 4),
            touch: () => this.touch(tailAt, tailVec4s * 4),
            vec4: (i: I) => {
              const at = from.tail.add(i.mul(4)).toVar();
              return vec4(word(at), word(at.add(1)), word(at.add(2)), word(at.add(3))) as V4;
            },
          }
        : null;
  }

  private touch(start: number, count: number): void {
    this.attr.addUpdateRange(start, count);
    this.attr.needsUpdate = true;
  }

  /** Light record `record` draws plan slot `slot`'s ground (−1: none). */
  setRecord(record: number, slot: number): void {
    if (record < 0 || record >= this.lightCount) return;
    this.words[record] = slot + 1;
    this.touch(record, 1);
  }

  /**
   * Plan slot `slot` covers chunks from (i0, j0), `across` per row, and its built mask
   * its chunk table is cleared.
   */
  setPlan(
    slot: number,
    i0: number,
    j0: number,
    across: number,
    mask: Pick<PackedPlan, 'mask' | 'maskX0' | 'maskY0' | 'maskNx' | 'maskNy'>,
  ): void {
    const at = this.plansAt + slot * PLAN_WORDS;
    this.words.set(
      [
        i0 + BIAS,
        j0 + BIAS,
        across,
        slot * CHUNKS_PER_PLAN,
        mask.maskX0 + BIAS,
        mask.maskY0 + BIAS,
        mask.maskNx,
        mask.maskNy,
        ...new Array<number>(PLAN_WORDS - DUST_AT).fill(0),
      ],
      at,
    );
    this.touch(at, PLAN_WORDS);
    const m = this.masksAt + slot * MASK_WORDS;
    this.words.fill(0, m, m + MASK_WORDS);
    this.words.set(mask.mask.subarray(0, MASK_WORDS), m);
    this.touch(m, MASK_WORDS);
    const c = this.chunksAt + slot * CHUNKS_PER_PLAN;
    this.words.fill(0, c, c + CHUNKS_PER_PLAN);
    this.touch(c, CHUNKS_PER_PLAN);
  }

  /**
   * The ground of plan slot `slot` is trodden dust of this color (linear, before the terrain's own
   * tint for moisture): an earthen settlement's (WP-2.210), or with `green` a wet land's
   * (WP-2.229), where only the ways and the ground about the houses are trodden and that color
   * grows between them.
   */
  setDust(
    slot: number,
    dust: readonly [number, number, number],
    green?: readonly [number, number, number],
  ): void {
    const at = this.plansAt + slot * PLAN_WORDS + DUST_AT;
    this.floats.set(green ? [...dust, 2, ...green] : [...dust, 1], at);
    this.touch(at, 4);
  }

  /** Chunk `index` of plan slot `slot` reads field slot `field` (−1: none). */
  setChunk(slot: number, index: number, field: number): void {
    if (index < 0 || index >= CHUNKS_PER_PLAN) return;
    const at = this.chunksAt + slot * CHUNKS_PER_PLAN + index;
    this.words[at] = field + 1;
    this.touch(at, 1);
  }

  writeField(field: number, data: Uint32Array): void {
    const at = this.fieldsAt + field * FIELD_WORDS;
    this.words.set(data.subarray(0, FIELD_WORDS), at);
    this.touch(at, FIELD_WORDS);
  }

  /** Whether local (x, y) of plan slot `slot` is built by its mask (inline in a `Fn`). */
  private maskBit(slot: I, x: F, y: F): Node<'bool'> {
    const pa = this.from.plans.add(slot.mul(PLAN_WORDS));
    const mx = int(floor(x.div(MASK_CELL))).sub(int(this.data.element(pa.add(4))).sub(BIAS));
    const my = int(floor(y.div(MASK_CELL))).sub(int(this.data.element(pa.add(5))).sub(BIAS));
    const nx = int(this.data.element(pa.add(6)));
    const ny = int(this.data.element(pa.add(7)));
    const inside = mx
      .greaterThanEqual(0)
      .and(my.greaterThanEqual(0))
      .and(mx.lessThan(nx))
      .and(my.lessThan(ny));
    const k = select(inside, my.mul(nx).add(mx), int(0));
    const word = this.data.element(
      this.from.masks.add(slot.mul(MASK_WORDS)).add(k.shiftRight(int(5))),
    );
    const bit = word.shiftRight(uint(k.bitAnd(int(31)))).bitAnd(uint(1));
    return inside.and(bit.equal(uint(1)));
  }

  /** 1 where light record `record` has a plan on the GPU (its lights are its own), else 0. */
  planned(record: I): F {
    return select(this.data.element(record).greaterThan(uint(0)), float(1), float(0)) as F;
  }

  /** 1 where light record `record`'s plan is an earthen settlement's with its dust set, else 0. */
  dusty(record: I): F {
    const slot = int(this.data.element(record)).sub(1);
    const flag = this.from.plans
      .add((select(slot.greaterThan(0), slot, int(0)) as I).mul(PLAN_WORDS))
      .add(DUST_AT + 3);
    return select(
      slot.greaterThanEqual(0).and(this.data.element(flag).notEqual(uint(0))),
      float(1),
      float(0),
    ) as F;
  }

  /**
   * For the canopy shell: 1 where planned town `record` (centered on `c`)
   * builds at `p`, 0 where it leaves the natural ground, −1 for an unplanned town.
   */
  builtAt(p: V3, c: V3, record: I): F {
    return Fn(() => {
      const out = float(-1).toVar();
      const slot = int(this.data.element(record)).sub(1).toVar();
      If(slot.greaterThanEqual(0), () => {
        const east = normalize(cross(vec3(0, 1, 0), c));
        const north = cross(c, east);
        const k = float(this.radius).div(dot(p, c));
        out.assign(
          select(
            this.maskBit(slot, dot(p, east).mul(k) as F, dot(p, north).mul(k) as F),
            float(1),
            float(0),
          ),
        );
      });
      return out;
    })() as F;
  }

  /**
   * The planned ground at unit direction `p` for light record `record` centered on
   * `c`: vec4(albedo, 1) where a field covers it; (neutral, 0.5) where the chunk's field
   * is not built (far from the camera); (0, 0.25) off the plan's blocks and streets or
   * outside its chunks, where the natural ground shows; (0, 0) for unplanned towns. In an earthen
   * settlement, near the camera, (dust, 2 + the share of the ground that is trodden); on a grown
   * settlement's pasture, (albedo, 2 + its share of the ground).
   */
  ground(p: V3, c: V3, record: I, footprint: F, surface?: TownSurface): V4 {
    return Fn(() => {
      const out = vec4(0).toVar();
      const slot = int(this.data.element(record)).sub(1).toVar();
      If(slot.greaterThanEqual(0), () => {
        const neutral = mix(lin(GROUND_HEX[Ground.Courtyard]!), lin(0x8e8a80), 0.5);
        out.assign(vec4(neutral, 0.5));
        const pa = this.from.plans.add(slot.mul(PLAN_WORDS));
        const plan = {
          x: int(this.data.element(pa)).sub(BIAS),
          y: int(this.data.element(pa.add(1))).sub(BIAS),
          z: int(this.data.element(pa.add(2))),
          w: int(this.data.element(pa.add(3))),
        };
        const east = normalize(cross(vec3(0, 1, 0), c));
        const north = cross(c, east);
        const k = float(this.radius).div(dot(p, c));
        const x = dot(p, east).mul(k);
        const y = dot(p, north).mul(k);
        const ci = floor(x.div(CHUNK));
        const cj = floor(y.div(CHUNK));
        const li = int(ci).sub(plan.x);
        const lj = int(cj).sub(plan.y);
        const across = plan.z;
        // Outside the plan's chunks: the natural ground.
        out.assign(vec4(0, 0, 0, 0.25));
        If(
          li
            .greaterThanEqual(0)
            .and(lj.greaterThanEqual(0))
            .and(li.lessThan(across))
            .and(lj.mul(across).add(li).lessThan(CHUNKS_PER_PLAN)),
          () => {
            const field = int(
              this.data.element(this.from.chunks.add(plan.w).add(lj.mul(across)).add(li)),
            )
              .sub(1)
              .toVar();
            // No field yet (far from the camera): the mask tells built from natural ground.
            out.assign(
              select(this.maskBit(slot, x as F, y as F), vec4(neutral, 0.5), vec4(0, 0, 0, 0.25)),
            );
            If(field.greaterThanEqual(0), () => {
              const step = CHUNK / FIELD_TEXELS;
              const tx = clamp(x.sub(ci.mul(CHUNK)).div(step).sub(0.5), 0, FIELD_TEXELS - 1.001);
              const ty = clamp(y.sub(cj.mul(CHUNK)).div(step).sub(0.5), 0, FIELD_TEXELS - 1.001);
              const i0 = int(floor(tx));
              const j0 = int(floor(ty));
              const fx = tx.sub(floor(tx));
              const fy = ty.sub(floor(ty));
              const base = this.from.fields.add(field.mul(FIELD_WORDS));
              const texel = (i: I, j: I) => this.data.element(base.add(j.mul(FIELD_TEXELS)).add(i));
              const i1 = select(i0.lessThan(FIELD_TEXELS - 1), i0.add(1), i0) as I;
              const j1 = select(j0.lessThan(FIELD_TEXELS - 1), j0.add(1), j0) as I;
              const t00 = texel(i0, j0);
              const t10 = texel(i1, j0);
              const t01 = texel(i0, j1);
              const t11 = texel(i1, j1);
              // The exact distance to the street segments the four texels name:
              // edges stay crisp and streets narrower than a texel stay whole.
              const lx = x.sub(ci.mul(CHUNK)).add(SEG_ORIGIN).mul(SEG_SCALE);
              const ly = y.sub(cj.mul(CHUNK)).add(SEG_ORIGIN).mul(SEG_SCALE);
              const d = float(1e4).toVar();
              const kind = uint(255).toVar();
              // From the nearest street's middle: east, north (m).
              const from = vec3(0).toVar();
              // 0 round its end, where no wheel turns.
              const along = float(0).toVar();
              const segAt = int(base).add(FIELD_TEXELS * FIELD_TEXELS);
              for (const t of [t00, t10, t01, t11]) {
                const id = t.bitAnd(uint(0xffff)).toVar();
                If(id.notEqual(uint(NO_SEGMENT)), () => {
                  const o = segAt.add(int(id).mul(SEG_WORDS));
                  const wa = this.data.element(o);
                  const wb = this.data.element(o.add(1));
                  const wc = this.data.element(o.add(2));
                  const ax = float(wa.bitAnd(uint(0xffff)));
                  const ay = float(wa.shiftRight(uint(16)));
                  const bx = float(wb.bitAnd(uint(0xffff)));
                  const by = float(wb.shiftRight(uint(16)));
                  const ex = bx.sub(ax);
                  const ey = by.sub(ay);
                  const h = clamp(
                    lx
                      .sub(ax)
                      .mul(ex)
                      .add(ly.sub(ay).mul(ey))
                      .div(max(ex.mul(ex).add(ey.mul(ey)), 1e-6)),
                    0,
                    1,
                  );
                  const px = lx.sub(ax.add(ex.mul(h)));
                  const py = ly.sub(ay.add(ey.mul(h)));
                  const ds = px
                    .mul(px)
                    .add(py.mul(py))
                    .sqrt()
                    .div(SEG_SCALE)
                    .sub(float(wc.bitAnd(uint(255))).div(16));
                  If(ds.lessThan(d), () => {
                    d.assign(ds);
                    along.assign(h.mul(float(1).sub(h)).mul(1e3).clamp(0, 1));
                    from.assign(vec3(px, py, 0).div(SEG_SCALE));
                    kind.assign(wc.shiftRight(uint(8)).bitAnd(uint(255)));
                  });
                });
              }
              // The two grounds that meet here, by their share of the four texels. Taken from the
              // nearest texel alone, a yard was a square of 7.8 m with ruled sides (WP-2.270).
              const near = select(
                fy.lessThan(0.5),
                select(fx.lessThan(0.5), t00, t10),
                select(fx.lessThan(0.5), t01, t11),
              );
              const classes = [t00, t10, t01, t11].map((t) =>
                t.shiftRight(uint(16)).bitAnd(uint(255)).toVar(),
              );
              const weights = [
                float(1).sub(fx).mul(float(1).sub(fy)),
                fx.mul(float(1).sub(fy)),
                float(1).sub(fx).mul(fy),
                fx.mul(fy),
              ].map((w) => (w as F).toVar());
              const shareOf = (g: Node<'uint'>) =>
                classes
                  .map((c, i) => select(c.equal(g), weights[i]!, float(0)) as F)
                  .reduce((p, q) => p.add(q) as F);
              const first = classes[0]!.toVar();
              const most = shareOf(first).toVar();
              for (const c of classes.slice(1)) {
                const w = shareOf(c).toVar();
                If(w.greaterThan(most), () => {
                  most.assign(w);
                  first.assign(c);
                });
              }
              const second = first.toVar();
              const next = float(0).toVar();
              for (const c of classes) {
                const w = shareOf(c).toVar();
                If(c.notEqual(first).and(w.greaterThan(next)), () => {
                  next.assign(w);
                  second.assign(c);
                });
              }
              // Slow bends of 12 to 20 m and the wear of single steps.
              const bend = sin(x.mul(0.42).add(sin(y.mul(0.31)).mul(1.9)))
                .add(sin(y.mul(0.51).sub(sin(x.mul(0.27)).mul(2.1))))
                .mul(0.5)
                .toVar();
              const worn = sin(x.mul(1.9).add(sin(y.mul(1.3)).mul(1.6)))
                .add(sin(y.mul(2.3).sub(sin(x.mul(1.1)).mul(1.9))))
                .mul(0.5)
                .toVar();
              const fp = max(footprint, 0.05);
              // Counted from the lower class, so that the line runs on where the two change places.
              const order = select(first.lessThan(second), float(1), float(-1));
              const soft = max(float(0.09), fp.mul(FIELD_TEXELS / CHUNK));
              const firstShare = smoothstep(
                soft.negate(),
                soft,
                most
                  .sub(next)
                  .add(order.mul(bend.mul(0.4).add(worn.mul(0.15))).mul(clamp(next.mul(3), 0, 1))),
              ).toVar();
              const ground = near.shiftRight(uint(16)).bitAnd(uint(255)).toVar();
              // Gardens alternate lawn and yard in 22 m squares (a parcel or so), gently.
              const checker = abs(floor(x.div(22)).add(floor(y.div(22)))).mod(2);
              const garden = mix(lin(GROUND_HEX[Ground.Garden]!), lin(0xa69a80), checker.mul(0.3));
              const colorOf = (g: Node<'uint'>): V3 => {
                // Off the blocks: trodden grass beside the streets (WP-2.44), verges beyond.
                let color: V3 = select(
                  g.equal(uint(NO_BLOCK)),
                  mix(lin(0x8a9a60), lin(0x8e9663), smoothstep(5.5, 2.5, d.add(bend))),
                  lin(GROUND_HEX[Ground.Courtyard]!),
                ) as V3;
                for (const [k2, hex] of Object.entries(GROUND_HEX))
                  color = select(g.equal(uint(Number(k2))), lin(hex), color) as V3;
                return select(g.equal(uint(Ground.Garden)), garden, color) as V3;
              };
              const block = mix(colorOf(second), colorOf(first), firstShare).toVar();
              const isGreen = (g: Node<'uint'>) =>
                g
                  .equal(uint(NO_BLOCK))
                  .or(g.equal(uint(Ground.Garden)))
                  .or(g.equal(uint(Ground.Park)))
                  .or(g.equal(uint(Ground.Green)))
                  .or(g.equal(uint(Ground.Croft)))
                  .or(g.equal(uint(Ground.Cemetery)));
              const isLaid = (g: Node<'uint'>) =>
                g.equal(uint(Ground.Square)).or(g.equal(uint(Ground.Paving)));
              const grassOf = (g: Node<'uint'>) => select(isGreen(g), float(1), float(0));
              const dirtOf = (g: Node<'uint'>) =>
                select(isGreen(g).or(isLaid(g)), float(0), float(1));
              const blockGrass = mix(grassOf(second), grassOf(first), firstShare);
              const blockDirt = mix(dirtOf(second), dirtOf(first), firstShare);
              // The ground varies inside a settlement as it does around it (WP-2.271): patches of 25
              // to 60 m, broken by the bends. Where few feet go, grass creeps back over a yard, a
              // lawn is dry here and lush there, and the wild ground shows through the commons.
              const patchy = sin(x.mul(0.11).add(sin(y.mul(0.083)).mul(1.9)))
                .add(sin(y.mul(0.127).sub(sin(x.mul(0.071)).mul(2.1))))
                .mul(0.5)
                .toVar();
              const weeds = blockDirt
                .mul(
                  smoothstep(-0.34, 0.12, bend.mul(0.6).add(patchy.mul(0.4)).add(worn.mul(0.25))),
                )
                .mul(smoothstep(1.5, 5, d))
                .mul(PATCHES.weeds)
                .toVar();
              const lawn = blockGrass.add(weeds).toVar();
              block.assign(mix(block, lin(0x8a9a60), weeds));
              block.mulAssign(lawn.mul(patchy.mul(0.06).add(bend.mul(0.05))).add(1));
              block.assign(
                mix(
                  block,
                  block.mul(vec3(1.14, 1.0, 0.78)),
                  lawn.mul(smoothstep(0.1, 0.8, patchy.negate())).mul(PATCHES.dry),
                ),
              );
              const wild = smoothstep(0.0, 0.7, patchy.sub(bend.mul(0.35)).add(worn.mul(0.15)))
                .mul(smoothstep(5, 14, d))
                .toVar();
              const pathColor = select(
                kind.equal(uint(StreetKind.Stairs)),
                lin(0xb0a898),
                lin(0xa89880),
              );
              const street = select(
                kind.greaterThanEqual(uint(StreetKind.Path)),
                pathColor,
                lin(0x7a7062),
              );
              // A trodden path has no edge: it thins out, wider here and narrower there. A lane's
              // edge wanders and frays, where grass creeps in and feet cut the corner; a flight of
              // steps is laid to its line.
              const path = kind.equal(uint(StreetKind.Path));
              const stairs = kind.equal(uint(StreetKind.Stairs));
              const edge = d
                .add(
                  select(
                    path,
                    worn.mul(0.22),
                    select(stairs, float(0), bend.mul(0.42).add(worn.mul(0.2))),
                  ),
                )
                .toVar();
              const cover = clamp(
                float(0.5).sub(
                  edge.div(
                    max(fp, select(stairs, float(0.05), select(path, float(0.55), float(0.7)))),
                  ),
                ),
                0,
                1,
              ).toVar();
              // How much of the ground is the town's: a pasture gives way to the open ground
              // raggedly (WP-2.257), a verge within a few meters of the street, a yard at its edge.
              const share = (t: Node<'uint'>) => float(t.shiftRight(uint(24))).div(255);
              const croft = uint(Ground.Croft);
              const fade = float(1).toVar();
              If(first.equal(croft).or(second.equal(croft)), () => {
                const inside = mix(
                  mix(share(t00), share(t10), fx),
                  mix(share(t01), share(t11), fx),
                  fy,
                );
                const wave = (u: number, v: number, w: number) =>
                  sin(
                    x
                      .mul(u)
                      .add(y.mul(v))
                      .add(sin(x.mul(-v).add(y.mul(u)).mul(w)).mul(1.7)),
                  );
                const ragged = wave(0.23, 0.14, 1.7)
                  .add(wave(-0.53, 0.77, 1.3).mul(0.6))
                  .div(1.6);
                fade.assign(smoothstep(0.08, 0.96, inside.add(ragged.mul(0.16))));
              });
              const ownOf = (g: Node<'uint'>) =>
                select(
                  g.equal(uint(NO_BLOCK)),
                  float(0),
                  select(
                    g.equal(croft),
                    fade.mul(float(1).sub(wild.mul(PATCHES.wild.croft))),
                    float(1).sub(
                      wild.mul(
                        select(
                          g.equal(uint(Ground.Green)).or(g.equal(uint(Ground.Garden))),
                          float(PATCHES.wild.lawn),
                          float(0),
                        ),
                      ),
                    ),
                  ),
                ) as F;
              const by = smoothstep(6, 2.5, d.add(bend.mul(1.4)).add(worn.mul(0.5)));
              const own = max(mix(ownOf(second), ownOf(first), firstShare), by).toVar();
              out.assign(
                select(
                  own.lessThan(0.004),
                  vec4(0, 0, 0, 0.25),
                  vec4(mix(block, street, cover), own.add(2)),
                ),
              );
              if (surface?.open) surface.open.assign(wild);
              if (surface) {
                // The painted town (WP-2.44, D-246): streets, lanes and paths of beaten earth in
                // the soil's color, stairs of stone; trodden grass beside the streets and on the
                // greens, gardens, parks and graveyards; beaten earth in yards, courtyards and
                // gravel; squares and paving keep their flags, unpainted.
                const earth = select(stairs, float(0), float(1));
                const on = select(own.lessThan(0.004), float(0), float(1));
                // A yard is the place's own soil too, a little paler than a lane's.
                const yard = max(blockDirt.sub(weeds), 0).toVar();
                surface.soil.assign(mix(yard.mul(PATCHES.soil), earth, cover).mul(on));
                surface.dirt.assign(mix(yard, earth, cover).mul(on));
                surface.grass.assign(lawn.mul(float(1).sub(cover)).mul(on));
              }
              // An earthen settlement (WP-2.210): one dust over lanes, squares and yards, which
              // runs out raggedly into the open ground.
              const word = (i: number) =>
                uintBitsToFloat(this.data.element(pa.add(DUST_AT + i))) as unknown as F;
              If(word(3).greaterThan(0.5), () => {
                const damp = word(3).greaterThan(1.5);
                // Bare yards; the commons between them half bare; nothing beyond. In a wet land grass
                // holds all but the market and thins before the workshops.
                const bare = (t: Node<'uint'>) => {
                  const g = t.shiftRight(uint(16)).bitAnd(uint(255));
                  const croft = g.equal(uint(Ground.Croft));
                  const some = select(croft, float(0.6), float(1));
                  const grown = select(
                    g.equal(uint(Ground.Square)),
                    float(0.94),
                    select(croft.or(g.equal(uint(Ground.Green))), float(0.16), float(0.4)),
                  );
                  return select(g.equal(uint(NO_BLOCK)), float(0), select(damp, grown, some));
                };
                const plot = (t: Node<'uint'>) =>
                  select(t.shiftRight(uint(16)).bitAnd(uint(255)).equal(uint(NO_BLOCK)), 0, 1);
                const yard = mix(
                  mix(bare(t00), bare(t10), fx),
                  mix(bare(t01), bare(t11), fx),
                  fy,
                ).toVar();
                const wave = (u: number, v: number, w: number) =>
                  sin(
                    x
                      .mul(u)
                      .add(y.mul(v))
                      .add(sin(x.mul(-v).add(y.mul(u)).mul(w)).mul(1.7)),
                  );
                const ragged = wave(0.31, 0.19, 1.7)
                  .add(wave(-0.53, 0.77, 1.3).mul(0.6))
                  .add(wave(1.9, 1.3, 1.1).mul(0.35))
                  .div(1.95)
                  .toVar();
                const trod = smoothstep(
                  select(damp, float(2.6), float(12)),
                  select(damp, float(-0.5), float(0.5)),
                  d.add(ragged.mul(select(damp, float(1.1), float(3)))),
                );
                const patchy = ragged.mul(select(damp, float(0.42), float(0.24)));
                const share = smoothstep(0.05, 0.95, max(yard.add(patchy), trod)).toVar();
                // Packed and paler where feet go, loose and darker beside it.
                const worn = smoothstep(0.6, -0.9, d.add(ragged.mul(0.4)));
                const tone = worn.mul(0.1).add(ragged.mul(0.05)).add(0.95);
                const all = share.toVar();
                const laid = vec3(word(0), word(1), word(2)).mul(tone).toVar();
                If(damp, () => {
                  // What grows on the plots and by the ways is one, whatever lay there before, and
                  // goes over raggedly into the open ground.
                  const own = mix(
                    mix(float(plot(t00)), float(plot(t10)), fx),
                    mix(float(plot(t01)), float(plot(t11)), fx),
                    fy,
                  );
                  const by = smoothstep(17, 4, d.add(ragged.mul(4)));
                  const cover = max(own.mul(ragged.mul(0.12).add(0.8)), by.mul(0.8));
                  all.assign(max(share, cover));
                  const green = vec3(word(4), word(5), word(6)).mul(ragged.mul(0.05).add(1));
                  if (surface?.bare && surface.own) {
                    surface.bare.assign(laid);
                    surface.own.assign(all);
                  }
                  laid.assign(mix(green, laid, share.div(max(all, 1e-3))));
                });
                out.assign(vec4(laid, all.add(2)));
                if (surface) {
                  if (surface.open) surface.open.assign(0);
                  surface.soil.assign(0);
                  surface.dirt.assign(share);
                  surface.grass.assign(all.sub(share));
                  if (surface.street && surface.away) {
                    const r = length(from);
                    // Mains and streets; lanes, alleys and paths are for feet.
                    const through = select(
                      kind.lessThanEqual(uint(StreetKind.Minor)),
                      float(1),
                      float(0),
                    );
                    const square = select(ground.equal(uint(Ground.Square)), float(1), float(0));
                    surface.street.assign(vec4(d, r, through.mul(along), square));
                    surface.away.assign(east.mul(from.x).add(north.mul(from.y)).div(max(r, 1e-3)));
                  }
                }
              });
            });
          },
        );
      });
      return out;
    })() as V4;
  }
}
