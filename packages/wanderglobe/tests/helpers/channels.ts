/** A small sample of planned channels: a meandering river, a braided one, a stream and a gorge. */
import { Vec3d } from '../../src/core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../../src/world/riverIndex';
import type { SectionSource } from '../../src/world/water/channelSection';
import { SegmentPool } from '../../src/world/water/pool';
import { ChannelType, EX, EX_FLAGS, EXTRA_FIELDS } from '../../src/world/water/types';

export const SAMPLE_RADIUS = 500_000;

/** The direction `x` m east and `y` m north of latitude 20°, longitude 30°. */
export function samplePoint(x: number, y: number): Vec3d {
  const la = (20 * Math.PI) / 180 + y / SAMPLE_RADIUS;
  const lo = (30 * Math.PI) / 180 + x / (SAMPLE_RADIUS * Math.cos((20 * Math.PI) / 180));
  return new Vec3d(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
}

interface SampleRiver {
  at: (s: number) => [number, number];
  length: number;
  step: number;
  width: number;
  depth: number;
  bank: number;
  level: (s: number) => number;
  type: ChannelType;
  braid?: number;
  canyon?: number;
  cut?: number;
  skew?: (s: number) => number;
  /** White water, and a fall: the step whose segment is its face. */
  white?: number;
  fall?: number;
  /** Mean speed (m/s), suspended sediment (mg/l), and flags beside the type's. */
  speed?: number;
  silt?: number;
  flags?: number;
}

export const SAMPLE_RIVERS: SampleRiver[] = [
  {
    at: (s) => [s - 2000, 300 * Math.sin(s / 260)],
    length: 4000,
    step: 60,
    width: 90,
    depth: 3,
    bank: 2.4,
    level: (s) => 300 - s * 2e-4,
    type: ChannelType.Meandering,
    skew: (s) => -Math.sin(s / 260),
  },
  {
    at: (s) => [s - 2000, 1300 + 60 * Math.sin(s / 500)],
    length: 4000,
    step: 120,
    width: 260,
    depth: 1.6,
    bank: 1.1,
    level: (s) => 306 - s * 2e-3,
    type: ChannelType.Braided,
    braid: 0.9,
  },
  {
    at: (s) => [-300 + 40 * Math.sin(s / 90), -1700 + s],
    length: 1500,
    step: 40,
    width: 4,
    depth: 0.5,
    bank: 0.6,
    level: (s) => 330 - s * 0.02,
    type: ChannelType.Straight,
  },
  {
    at: (s) => [900, -2300 + s],
    length: 1800,
    step: 90,
    width: 24,
    depth: 1.5,
    bank: 1.4,
    level: (s) => 310 - s * 0.01,
    type: ChannelType.Cascade,
    canyon: 0.8,
    cut: 60,
  },
  {
    // Rapids, a fall of 24 m over 6 m and its plunge pool.
    at: (s) => [-1300, -2300 + s],
    length: 1800,
    step: 6,
    width: 30,
    depth: 1.5,
    bank: 1.4,
    level: (s) => 310 - s * 0.004 - (s > 900 ? 24 : 0),
    type: ChannelType.Cascade,
    cut: 24,
    white: 0.9,
    fall: 150,
  },
];

export function sampleChannels(rivers = SAMPLE_RIVERS): {
  source: SectionSource & { readonly source: SectionSource };
  points: Vec3d[];
  ground: number[];
} {
  const pool = new SegmentPool(256);
  rivers.forEach((r, line) => {
    const phase = (line * 0.37 + 0.11) % 1;
    for (let s = 0; s + r.step <= r.length; s += r.step) {
      const id = pool.push();
      const o = id * RIVER_SEGMENT_FIELDS;
      const x = id * EXTRA_FIELDS;
      const d = pool.all.data;
      const e = pool.extra;
      const a = samplePoint(...r.at(s));
      const b = samplePoint(...r.at(s + r.step));
      d.set([a.x, a.y, a.z, b.x, b.y, b.z, r.width, r.width], o);
      d.set([0, 0, r.level(s), r.level(s + r.step)], o + 8);
      e[x + EX.depthA] = e[x + EX.depthB] = r.depth;
      for (const k of [EX.leftA, EX.leftB, EX.rightA, EX.rightB]) e[x + k] = r.bank;
      e[x + EX.skewA] = r.skew?.(s) ?? 0;
      e[x + EX.skewB] = r.skew?.(s + r.step) ?? 0;
      for (const k of [EX.floorA, EX.floorB, EX.rightFloorA, EX.rightFloorB])
        e[x + k] = r.canyon ? 10 : 400;
      e[x + EX.wallA] = e[x + EX.wallB] = r.canyon ? 0.8 : 0.3;
      e[x + EX.canyon] = r.canyon ?? 0;
      e[x + EX.cut] = r.cut ?? 0;
      e[x + EX.braid] = r.braid ?? 0;
      e[x + EX.bar] = 0.4 * r.bank;
      e[x + EX.levee] = 0.5;
      e[x + EX.turnsA] = s / r.width;
      e[x + EX.turnsB] = (s + r.step) / r.width;
      e[x + EX.phase] = phase;
      const q = Math.round(s / r.step);
      e[x + EX.whiteA] = e[x + EX.whiteB] = r.white ?? 0;
      e[x + EX.speed] = r.speed ?? 1.2;
      e[x + EX.silt] = r.silt ?? 200;
      e[x + EX.flood] = 150;
      e[x + EX.type] =
        r.type +
        (r.flags ?? 0) +
        (q === r.fall ? EX_FLAGS.fall : q - 1 === r.fall ? EX_FLAGS.foot : 0);
    }
  });
  const ids = Array.from({ length: pool.all.count }, (_, i) => i);
  const base = { segments: pool.all, extra: pool.extra, forTile: () => ids };
  const points: Vec3d[] = [];
  const ground: number[] = [];
  for (let y = -2400; y <= 1800; y += 37)
    for (let x = -2100; x <= 2100; x += 23) {
      points.push(samplePoint(x, y));
      ground.push(306 + 6 * Math.sin(x / 311) * Math.cos(y / 173) + (y < -400 ? 40 : 0));
    }
  return { source: { ...base, source: base }, points, ground };
}
