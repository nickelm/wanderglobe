/**
 * What the weather and the people have done to an earthen house, where its shape knows it (P-069,
 * WP-2.209): how high a point lies over the floor before it, where rain runs down to it, which
 * edges are worn and which are handled, where bricks may show, where smoke has been. The renderer
 * draws it (`render/world/city/earthMaterial.ts`); a mesh without it is a clean one. Pure in the
 * house's record and build; it draws nothing at random but from the house's seed.
 */
import type { HouseBuild, MassBox, PartPlacement, V3 } from './composeTypes';
import { partOf } from './grammarParts';
import type { KitManifest } from './kitManifest';
import type { House } from './types';

/** Floats per vertex of `HouseMesh.wear`. */
export const WEAR = { stride: 6, runU: 0, runV: 1, over: 2, stain: 3, bare: 4, soot: 5 } as const;

/**
 * Where rain comes from, in a vertex's `runU`: under 8 m a single spout, that far to its side;
 * from `poles` on, a row of poles, counted in poles `pitch` m apart; from `sill` on, a window's
 * sill, in halves of its width. `runV` is how far under it the point lies (m); negative: none.
 */
export const RUN = { poles: 16, sill: 32, pitch: 0.6, none: -10 } as const;

export interface Weathering {
  /** 0 well kept, 1 given up. */
  neglect: number;
  /** The house's own number, 0..1. */
  seed: number;
  /** Writes `WEAR.stride` floats for a point `p` with normal `n` of a part, or of code's own faces. */
  at(
    part: PartPlacement | null,
    p: Readonly<V3>,
    n: Readonly<V3>,
    shade: number,
    out: Float32Array,
    o: number,
  ): void;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** How far a house has been let go, 0..1: its means, its own luck, and its state. */
export function neglectOf(house: Pick<House, 'state' | 'wealth' | 'seed'>): number {
  const luck = ((Math.imul(house.seed ^ 0x9e3779b9, 0x2c1b3c6d) >>> 16) & 1023) / 1023;
  const own = 0.78 - 0.6 * house.wealth + 0.42 * (luck - 0.5);
  switch (house.state) {
    case 'new':
      return 0.06;
    case 'patched':
      return clamp(own, 0.5, 0.75);
    case 'scorched':
      return clamp(own + 0.15, 0.3, 0.8);
    case 'abandoned':
      return 0.9;
    case 'burnt':
    case 'ruined':
      return 1;
    default:
      return clamp(own, 0.08, 0.85);
  }
}

/** Ground heights before the front's and the back's ends, left then right (m over the floor). */
export type Corners = readonly [number, number, number, number];

/** The ground between the corners of a house (m over its floor). */
function between(g: Corners, house: House, x: number, z: number): number {
  const u = clamp(x / house.halfLength / 2 + 0.5, 0, 1);
  const v = clamp(0.5 - z / house.halfWidth / 2, 0, 1);
  return (g[0] * (1 - u) + g[1] * u) * (1 - v) + (g[2] * (1 - u) + g[3] * u) * v;
}

/**
 * The same for a house on posts in a wet land (WP-2.212): how high a point is over the ground, up
 * to which mud splashes, and how near the eaves it lies on its roof (`stain`, 1 at the drip).
 */
export function dampWeatheringOf(b: HouseBuild, house: House, ground: Corners): Weathering {
  const { eaves, top } = b.warp;
  // The skirt over the verandas lies under the tall roof's own eave.
  const drip = eaves - 0.5;
  return {
    neglect: neglectOf(house),
    seed: ((house.seed >>> 7) & 255) / 255,
    at(_part, p, _n, _shade, out, o) {
      out[o + WEAR.runU] = 0;
      out[o + WEAR.runV] = RUN.none;
      out[o + WEAR.over] = p[1] - between(ground, house, p[0], p[2]);
      out[o + WEAR.stain] = p[1] < drip ? 0.8 : clamp((top - p[1]) / (top - drip), 0, 1);
      out[o + WEAR.bare] = 0;
      out[o + WEAR.soot] = 0;
    },
  };
}

export function weatheringOf(
  b: HouseBuild,
  house: House,
  kit: KitManifest | null,
  ground: Corners | null = null,
): Weathering {
  const neglect = neglectOf(house);
  const front = (house.frontZ ?? house.lowZ) - house.floorZ;
  const back = house.lowZ - house.floorZ;
  const g: Corners = ground ?? [front, front, back, back];
  const groundAt = (x: number, z: number): number => between(g, house, x, z);
  const inside = (m: MassBox, x: number, z: number, e = 0) =>
    x > m.x0 - e && x < m.x1 + e && z > m.z0 - e && z < m.z1 + e;
  const { court } = b;
  /** The highest floor under a point. */
  const floorAt = (x: number, z: number, y: number): number => {
    let best = groundAt(x, z);
    if (
      court &&
      x > court.x0 - 0.1 &&
      x < court.x1 + 0.1 &&
      z > court.z0 - 0.1 &&
      z < court.z1 + 0.1
    )
      best = Math.max(best, court.floor);
    for (const m of b.masses) if (m.y1 < y + 0.12 && inside(m, x, z)) best = Math.max(best, m.y1);
    return best;
  };
  const spouts = b.parts.filter((p) => p.part === 'spout-wood');
  const hoods = b.parts.filter((p) => p.part === 'forge-hood');
  const bareOf = (x: number, y: number, z: number): number => {
    const m = b.masses.find((q) => inside(q, x, z, 0.02) && y < q.y1 + 1.2 && y > q.y0 - 2);
    if (m?.brick) return 0.42 + 0.34 * neglect;
    return 0.05 + 0.36 * smooth(0.25, 1, neglect);
  };
  const last: {
    part: PartPlacement | null;
    run: ((s: number, y: number) => [number, number]) | null;
  } = { part: null, run: null };
  /** What rains on a part: from `s` m along it and the height `y`, `runU` and `runV`. */
  const runs = (p: PartPlacement): typeof last.run => {
    const { info } = partOf(kit, p.part);
    const foot = info.anchors.far?.[1] ?? 0;
    if (/window|vent/.test(p.part) && info.opening && foot > 0.3) {
      const half = (info.opening[0] / 2) * p.scale[0] + 0.05;
      const sill = p.at[1] + foot * p.scale[1];
      return (s, y) => [RUN.sill + clamp(s / half, -8, 8), sill - y];
    }
    if (!/^(wall|door|shop|arcade|court-wall)-/.test(p.part)) return null;
    const width = info.size[0] * p.scale[0];
    const top = p.at[1] + info.size[1] * p.scale[1];
    const [ax, out] = [axis(p, 0), axis(p, 2)];
    for (const q of spouts) {
      const [dx, dz] = [q.at[0] - p.at[0], q.at[2] - p.at[2]];
      const s = dx * ax[0] + dz * ax[2];
      if (Math.abs(q.at[1] - top) > 0.3 || Math.abs(dx * out[0] + dz * out[2]) > 0.5) continue;
      if (axis(q, 2)[0] * out[0] + axis(q, 2)[2] * out[2] < 0.9) continue;
      if (Math.abs(s) < width / 2 + 0.35) return (t, y) => [clamp(t - s, -7, 7), q.at[1] - y];
    }
    if (p.poles) {
      const k = p.poles / 2.4;
      const under = top - 0.32;
      return (s, y) => [RUN.poles + 4 + (s / k + 0.9) / RUN.pitch, under - y];
    }
    return null;
  };

  return {
    neglect,
    seed: ((house.seed >>> 7) & 255) / 255,
    at(part, p, n, shade, out, o) {
      if (part !== last.part) {
        last.part = part;
        last.run = part ? runs(part) : null;
      }
      const l = Math.sqrt(n[0] * n[0] + n[2] * n[2]);
      const step = n[1] > 0.7 || l < 0.2 ? 0 : 0.4 / l;
      const over = p[1] - floorAt(p[0] + n[0] * step, p[2] + n[2] * step, p[1]);
      let [runU, runV] = [0, RUN.none as number];
      let stain: number;
      let soot = 0;
      if (part) {
        const ax = axis(part, 0);
        const s = (p[0] - part.at[0]) * ax[0] + (p[2] - part.at[2]) * ax[2];
        const y = p[1] - part.at[1];
        if (last.run) [runU, runV] = last.run(s, p[1]);
        stain = handled(part, s / part.scale[0], y / part.scale[1], n, kit);
      } else {
        // Code's own faces: an arris is drawn lighter, a tread a little.
        stain = shade > 1.05 ? -1 : shade > 1.01 && n[1] > 0.7 ? -0.45 : 0;
        // Dust drifts to the foot of a court's walls.
        if (court && n[1] > 0.7 && Math.abs(p[1] - court.floor) < 0.02) {
          const e = Math.min(p[0] - court.x0, court.x1 - p[0], p[2] - court.z0, court.z1 - p[2]);
          stain = -0.9 * smooth(0.75, 0.1, e);
        }
      }
      for (const h of hoods) {
        const [dx, dy, dz] = [p[0] - h.at[0], p[1] - h.at[1] - 1.7, p[2] - h.at[2]];
        const d = Math.sqrt(dx * dx + 0.3 * dy * dy * (dy > 0 ? 1 : 4) + dz * dz);
        soot = Math.max(soot, 0.8 * smooth(2.1, 0.3, d));
      }
      out[o + WEAR.runU] = runU;
      out[o + WEAR.runV] = runV;
      out[o + WEAR.over] = over;
      out[o + WEAR.stain] = stain;
      out[o + WEAR.bare] = bareOf(p[0] - n[0] * 0.2, p[1], p[2] - n[2] * 0.2);
      out[o + WEAR.soot] = soot;
    },
  };
}

/** A part's own axis (0 along the wall, 2 out of it) in the build frame; parts stand upright. */
function axis(p: PartPlacement, k: 0 | 2): V3 {
  const [x, y, z, w] = p.turn;
  return k === 0
    ? [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)]
    : [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
}

/** Wear (under 0) and hands (over 0) at a point of a part, in the part's own meters. */
function handled(
  p: PartPlacement,
  x: number,
  y: number,
  n: Readonly<V3>,
  kit: KitManifest | null,
): number {
  const { info } = partOf(kit, p.part);
  const h = info.size[1];
  if (p.part.startsWith('parapet')) return -smooth(0.5 * h, 0.95 * h, y);
  if (p.part.startsWith('court-wall')) return -0.9 * smooth(h - 0.5, h, y);
  if (/^(corner|plinth-corner)/.test(p.part))
    return -0.75 * smooth(0.25, 0.7, Math.min(Math.abs(n[0]), Math.abs(n[2])));
  if (/^(door|gate|shop|arcade|court-open|court-arch)/.test(p.part) && info.opening) {
    const half = info.opening[0] / 2;
    const near = 1 - smooth(0.02, 0.42, Math.abs(Math.abs(x) - half));
    const tall = smooth(0.35, 0.8, y) * smooth(2.1, 1.55, y);
    if (p.part.startsWith('gate') && y > 2.3) return -0.7 * smooth(2.4, 2.8, y);
    return 0.85 * near * tall;
  }
  if (/window/.test(p.part) && info.opening) return 0;
  return 0;
}
