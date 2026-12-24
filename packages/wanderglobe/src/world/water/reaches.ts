/**
 * The reaches: each point of the global river network with its channel's type and size, from the
 * water, the slope, the sediment and the climate there. One record per point of `Rivers`, smoothed
 * along each river so a form fades into the next.
 */
import { Biome } from '../biomes';
import type { Drainage } from '../drainage';
import type { Rivers } from '../rivers';
import type { WaterFields } from './fields';
import {
  bankfullDepth,
  bankfullDischarge,
  bankHeight,
  braidingSlope,
  channelWidth,
  flowSpeed,
  HYDRAULICS,
  smoothstep,
} from './hydraulics';
import { ChannelType } from './types';

/** Shares of each form at a place, 0 to 1. */
export interface ChannelForm {
  steep: number;
  meander: number;
  braid: number;
  multi: number;
}

/** The form of a channel of bankfull discharge `qbf` on slope `s`. */
export function channelForm(
  qbf: number,
  s: number,
  gravel: number,
  wetland: number,
  out: ChannelForm = { steep: 0, meander: 0, braid: 0, multi: 0 },
): ChannelForm {
  const h = HYDRAULICS;
  const limit = braidingSlope(qbf);
  out.steep = smoothstep(h.steep[0], h.steep[1], s);
  out.braid =
    smoothstep(0.22, 0.5, gravel) *
    smoothstep(0.35 * limit, 0.9 * limit, s) *
    (1 - smoothstep(0.018, 0.034, s)) *
    smoothstep(25, 90, qbf);
  out.multi =
    wetland * (1 - smoothstep(0.0012, 0.003, s)) * smoothstep(60, 200, qbf) * (1 - out.braid);
  out.meander = (1 - smoothstep(0.9 * limit, 2 * limit, s)) * (1 - out.braid) * (1 - out.multi);
  return out;
}

/** The type that rules a form. */
export function typeOfForm(f: ChannelForm): ChannelType {
  if (f.braid > 0.5) return ChannelType.Braided;
  if (f.multi > 0.5) return ChannelType.Anastomosing;
  if (f.steep > 0.5) return ChannelType.Cascade;
  return f.meander > 0.5 ? ChannelType.Meandering : ChannelType.Straight;
}

/** A channel's width (m) from its bankfull discharge and form. */
export function formWidth(qbf: number, s: number, f: ChannelForm): number {
  const h = HYDRAULICS;
  const lowland = 1 - smoothstep(0.0015, 0.006, s);
  const single = (1 - (1 - h.steepWidth) * f.steep) * (1 + (h.lowlandWidth - 1) * lowland);
  const k =
    single * (1 - f.braid - f.multi) + h.braidedWidth * f.braid + h.anastomosingWidth * f.multi;
  return channelWidth(qbf) * k;
}

/** Per point of `Rivers`, in the order of its `cells`. */
export interface Reaches {
  /** Bankfull discharge (m³/s). */
  qbf: Float32Array;
  /** Valley slope (m/m), measured over about three cells either way. */
  slope: Float32Array;
  width: Float32Array;
  depth: Float32Array;
  bank: Float32Array;
  steep: Float32Array;
  meander: Float32Array;
  braid: Float32Array;
  multi: Float32Array;
  /** Suspended sediment (mg/l). */
  silt: Float32Array;
  speed: Float32Array;
  ice: Float32Array;
  arid: Float32Array;
  gravel: Float32Array;
}

/** The water's surface over the global grid at a cell: its lake's level, or its ground. */
export function cellSurface(height: Float32Array, lakeDepth: Float32Array, c: number): number {
  const h = height[c]!;
  const lake = lakeDepth[c]!;
  return lake > 0 ? h + lake : Math.max(h, 0);
}

export function planReaches(
  rivers: Rivers,
  height: Float32Array,
  drainage: Drainage,
  biome: Uint8Array,
  fields: WaterFields,
  cell: number,
): Reaches {
  const n = rivers.cells.length;
  const make = () => new Float32Array(n);
  const r: Reaches = {
    qbf: make(),
    slope: make(),
    width: make(),
    depth: make(),
    bank: make(),
    steep: make(),
    meander: make(),
    braid: make(),
    multi: make(),
    silt: make(),
    speed: make(),
    ice: make(),
    arid: make(),
    gravel: make(),
  };
  const { receiver, discharge, lakeDepth } = drainage;
  const surf = (c: number) => cellSurface(height, lakeDepth, c);
  const wetland = new Float32Array(n);
  const f: ChannelForm = { steep: 0, meander: 0, braid: 0, multi: 0 };
  const smooth = (v: Float32Array, a: number, b: number, passes: number) => {
    for (let p = 0; p < passes; p++) {
      let prev = v[a]!;
      for (let i = a; i < b; i++) {
        const next = v[Math.min(b - 1, i + 1)]!;
        const here = v[i]!;
        v[i] = 0.25 * prev + 0.5 * here + 0.25 * next;
        prev = here;
      }
    }
  };
  for (let k = 0; k < rivers.count; k++) {
    const a = rivers.offsets[k]!;
    const b = rivers.offsets[k + 1]!;
    for (let i = a; i < b; i++) {
      // The last point stands on the river joined or the sea: it takes the reach's own water.
      const c = rivers.cells[i === b - 1 && b - a > 1 ? i - 1 : i]!;
      const q = Math.max(discharge[c]!, 0.05);
      // The slope over three cells down the drainage and up to three back up this river.
      let down = c;
      let steps = 0;
      while (steps < 3 && receiver[down]! >= 0 && height[down]! > 0) {
        down = receiver[down]!;
        steps++;
      }
      const up = Math.max(a, i - 3);
      const run = (steps + (i - up)) * cell * 1.15;
      r.slope[i] = Math.max(0, surf(rivers.cells[up]!) - surf(down)) / Math.max(run, cell);
      r.arid[i] = fields.arid[c]!;
      r.ice[i] = fields.ice[c]!;
      r.gravel[i] = fields.gravel[c]!;
      wetland[i] = biome[c] === Biome.Wetland || biome[c] === Biome.Mangrove ? 1 : 0;
      r.qbf[i] = bankfullDischarge(q, r.arid[i]);
      r.silt[i] = Math.min(4000, fields.sediment[c]! / (31.5 * q));
    }
    for (const v of [r.slope, r.arid, r.ice, r.gravel, wetland, r.silt]) smooth(v, a, b, 2);
    smooth(r.qbf, a, b, 1);
    for (let i = a; i < b; i++) {
      channelForm(r.qbf[i]!, r.slope[i]!, r.gravel[i]!, wetland[i]!, f);
      r.steep[i] = f.steep;
      r.meander[i] = f.meander;
      r.braid[i] = f.braid;
      r.multi[i] = f.multi;
    }
    for (const v of [r.steep, r.meander, r.braid, r.multi]) smooth(v, a, b, 2);
    for (let i = a; i < b; i++) {
      f.steep = r.steep[i]!;
      f.meander = r.meander[i]!;
      f.braid = r.braid[i]!;
      f.multi = r.multi[i]!;
      const q = r.qbf[i]!;
      r.width[i] = formWidth(q, r.slope[i]!, f);
      // Water spread over a wide bed runs shallow.
      r.depth[i] = bankfullDepth(q) * (1 - 0.45 * f.braid - 0.2 * f.multi);
      r.bank[i] = bankHeight(q) * (1 - 0.35 * f.braid);
      r.speed[i] = flowSpeed(r.depth[i]!, r.slope[i]!);
    }
  }
  return r;
}
