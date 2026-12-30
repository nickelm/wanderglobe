/**
 * The kit's models as plain shapes (WP-2.119): each part of a spec (`src/data/models/`) that a
 * body would meet, as an upright disc or box in the model's frame (+x forward, +y up, +z right),
 * so the records follow the drawn models from the one source. Parts that only dress a model
 * (a loft, a wing, a soft crown) and slivers give nothing.
 */
import * as exact from '../../core/exact';
import { MODEL_FILES } from '../../data/models/index.generated';

/**
 * An upright shape in a model's frame (m): a disc where `r` > 0, else a box whose length runs
 * `yaw` rad from +x toward +z.
 */
export interface ModelShape {
  group: string;
  x: number;
  z: number;
  /** Its bottom and top. */
  y0: number;
  y1: number;
  r: number;
  halfLength: number;
  halfWidth: number;
  yaw: number;
}

type V = readonly [number, number, number];
/** The parts the shapes read, as `src/render/common/models/spec.ts` types them. */
interface Part {
  type: string;
  group: string;
  mirror?: boolean;
  soft?: boolean;
  center?: V;
  size?: V;
  base?: readonly [number, number];
  top?: readonly [number, number] | number;
  height?: number;
  yaw?: number;
  from?: V;
  to?: V;
  radius?: number | V;
  radius2?: number;
  points?: readonly (readonly [number, number, number, number])[];
  thickness?: number;
  dress?: boolean;
  flare?: number;
  segments?: number;
  roof?: number;
}

/** Thinner parts (m, half their least width) are left out. */
const SLIVER = 0.05;

const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** A part's shapes; `floor` for the forest floor's models (WP-2.231a), whose logs taper far. */
function shapesOfPart(p: Part, floor = false): ModelShape[] {
  const disc = (x: number, z: number, y0: number, y1: number, r: number): ModelShape => ({
    group: p.group,
    x,
    z,
    y0,
    y1,
    r,
    halfLength: 0,
    halfWidth: 0,
    yaw: 0,
  });
  const block = (
    x: number,
    z: number,
    y0: number,
    y1: number,
    halfLength: number,
    halfWidth: number,
    yaw = 0,
  ): ModelShape => ({ group: p.group, x, z, y0, y1, r: 0, halfLength, halfWidth, yaw });
  // A spec's yaw turns +x toward −z.
  const yaw = (-(p.yaw ?? 0) * Math.PI) / 180;
  switch (p.type) {
    case 'box': {
      const [x, y, z] = p.center!;
      const [l, h, w] = p.size!;
      return [block(x, z, y - h / 2, y + h / 2, l / 2, w / 2, yaw)];
    }
    case 'frustum': {
      // As wide as at half its height.
      const [x, y, z] = p.center!;
      const top = p.top as readonly [number, number];
      const l = (p.base![0] + top[0]) / 4;
      const w = (p.base![1] + top[1]) / 4;
      return [block(x, z, y, y + p.height!, l, w, yaw)];
    }
    case 'house': {
      const [x, y, z] = p.center!;
      const [l, h, w] = p.size!;
      return [block(x, z, y, y + h + (p.roof ?? 0) / 2, l / 2, w / 2, yaw)];
    }
    case 'blob': {
      if (p.soft) return [];
      const [x, y, z] = p.center!;
      const [a, b, c] = p.radius as V;
      // One much longer than wide (a root plate on edge) is a box, not the disc of its mean.
      if (floor && Math.max(a, c) > 2.4 * Math.min(a, c)) return [block(x, z, y - b, y + b, a, c)];
      return [disc(x, z, y - b, y + b, Math.sqrt(a * c))];
    }
    case 'cylinder':
    case 'trunk': {
      const [ax, ay, az] = p.from!;
      const [bx, by, bz] = p.to!;
      const r0 = p.radius as number;
      const r1 = p.radius2 ?? r0;
      const run = exact.hypot(bx - ax, bz - az);
      const rise = Math.abs(by - ay);
      if (floor && run > rise && p.type === 'trunk' && (p.segments ?? 1) >= 3) {
        // A long trunk lying, thinner toward its top: a few boxes, each as thick as it is there.
        const n = Math.min(4, p.segments!);
        return Array.from({ length: n }, (_, i) => {
          const t = (i + 0.5) / n;
          const r = r0 + (r1 - r0) * t;
          const y = ay + (by - ay) * t;
          return block(
            ax + (bx - ax) * t,
            az + (bz - az) * t,
            y - r,
            y + r,
            run / 2 / n,
            r,
            exact.atan2(bz - az, bx - ax),
          );
        });
      }
      if (run > rise) {
        // Lying: a log, as long as it is and as wide.
        const r = (r0 + r1) / 2;
        const y = (ay + by) / 2;
        return [
          block(
            (ax + bx) / 2,
            (az + bz) / 2,
            y - r,
            y + r,
            run / 2,
            r,
            exact.atan2(bz - az, bx - ax),
          ),
        ];
      }
      // Standing: as thick as a meter up, a trunk's flare included, or at its middle if lower.
      const lo = Math.min(ay, by);
      const hi = Math.max(ay, by);
      const y = Math.min(Math.max(1, lo), (Math.max(0, lo) + hi) / 2);
      const t = (y - ay) / (by - ay);
      const flare = p.flare ? 1 + p.flare * (1 - smooth01((Math.abs(t) * rise) / 2.6)) : 1;
      return [disc(ax + (bx - ax) * t, az + (bz - az) * t, lo, hi, (r0 + (r1 - r0) * t) * flare)];
    }
    case 'plate': {
      // On edge, square to x; its rim is ragged and its lower part in the ground.
      const [x, y, z] = p.center!;
      const r = 0.94 * (p.radius as number);
      return [block(x, z, y - r, y + r, p.thickness! / 2, r)];
    }
    case 'limb': {
      if (p.dress) return [];
      // Between each two of its points: a box lying, as thick as it is there, or a standing disc.
      return p.points!.slice(1).map(([bx, by, bz, r1], i) => {
        const [ax, ay, az, r0] = p.points![i]!;
        const run = exact.hypot(bx - ax, bz - az);
        const r = (r0 + r1) / 2;
        const x = (ax + bx) / 2;
        const z = (az + bz) / 2;
        if (run <= Math.abs(by - ay)) return disc(x, z, Math.min(ay, by), Math.max(ay, by), r);
        const y = (ay + by) / 2;
        return block(x, z, y - r, y + r, run / 2, r, exact.atan2(bz - az, bx - ax));
      });
    }
    default:
      return [];
  }
}

const cache = new Map<string, readonly ModelShape[]>();

/** The shapes of model `id`, mirrored parts twice; empty for a model the kit does not have. */
export function modelShapes(id: string): readonly ModelShape[] {
  let out = cache.get(id);
  if (out) return out;
  const list: ModelShape[] = [];
  const spec = MODEL_FILES[id] as { class?: string; parts: readonly Part[] } | undefined;
  for (const p of spec?.parts ?? [])
    for (const s of shapesOfPart(p, spec?.class === 'floor')) {
      if (s.r > 0 ? s.r < SLIVER : Math.min(s.halfLength, s.halfWidth) < SLIVER) continue;
      list.push(s);
      if (p.mirror) list.push({ ...s, z: -s.z, yaw: -s.yaw });
    }
  cache.set(id, (out = list));
  return out;
}

/** The box round a model's shapes, for parts of the bridge kit stretched as one. */
export function modelBox(id: string): ModelShape {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const s of modelShapes(id)) {
    const hx = s.r || s.halfLength;
    const hz = s.r || s.halfWidth;
    x0 = Math.min(x0, s.x - hx);
    x1 = Math.max(x1, s.x + hx);
    y0 = Math.min(y0, s.y0);
    y1 = Math.max(y1, s.y1);
    z0 = Math.min(z0, s.z - hz);
    z1 = Math.max(z1, s.z + hz);
  }
  return {
    group: id,
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    y0,
    y1,
    r: 0,
    halfLength: (x1 - x0) / 2,
    halfWidth: (z1 - z0) / 2,
    yaw: 0,
  };
}
