/**
 * The site as its founders saw it (P-065): slopes, water, shelter and dry level ground, read once
 * from the ground patch, and the reasons a place can be founded for with the point each one means.
 */
import * as exact from '../../../core/exact';
import { Noise3 } from '../../../core/noise';
import { rng } from '../../../core/rng';
import type { WorldSeed } from '../../../core/rng';
import { LineSet, pointInPoly, segIntersect } from '../geom';
import type { SettlementInput } from '../types';
import { patchHeight, patchWater } from './groundPatch';
import { arcs, nearestOn, onLine, sq } from './lines';
import type { FoundingKind, GroundPatch } from './types';

const SITE = {
  /** Ground is read as slope over about this length (m): one house and its yard. */
  smooth: 12,
  /** Ground steeper than this carries no plot. */
  steep: 0.42,
  /** Water smaller than this (m²) is a pond: no boats live off it. */
  pond: 60_000,
  /** Farthest from the graph's point that a place is founded (share of the outline's radius). */
  wander: 0.55,
};

/** The patch with its slopes and distances, on the patch's own lattice. */
export class SiteGround {
  readonly nx: number;
  readonly ny: number;
  readonly cell: number;
  /** Rise per meter east and north, over `SITE.smooth` m. */
  readonly gx: Float32Array;
  readonly gy: Float32Array;
  /** Distance to open water (m), capped at 500; 0 in it. */
  readonly wet: Float32Array;
  /** Distance to dry land (m), capped at 120; 0 on it. Broad water has a middle far from both banks. */
  readonly afloat: Float32Array;
  /** Area (m²) of the open water a node lies in. */
  private bodies: Float32Array | null = null;
  /** The largest built-up radius (m). */
  readonly radius: number;
  readonly noise: Noise3;
  private readonly brookLines: LineSet;
  private readonly brookWidth: number;

  constructor(
    readonly patch: GroundPatch,
    readonly input: SettlementInput,
    readonly seed: WorldSeed,
    /** Ground steeper than this carries no plot. */
    private readonly steep: number = SITE.steep,
  ) {
    const { nx, ny, cell } = patch;
    this.nx = nx;
    this.ny = ny;
    this.cell = cell;
    this.noise = new Noise3(rng(seed, 'settlements/grown/lay').fork(input.key));
    let h = patch.height;
    for (let k = 0; k < Math.max(1, Math.round(SITE.smooth / cell / 1.5)); k++)
      h = blurred(h, nx, ny);
    this.gx = new Float32Array(nx * ny);
    this.gy = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(nx - 1, i + 1);
        const j0 = Math.max(0, j - 1);
        const j1 = Math.min(ny - 1, j + 1);
        const k = j * nx + i;
        this.gx[k] = (h[j * nx + i1]! - h[j * nx + i0]!) / ((i1 - i0) * cell);
        this.gy[k] = (h[j1 * nx + i]! - h[j0 * nx + i]!) / ((j1 - j0) * cell);
      }
    this.wet = distances(patch.water, nx, ny, cell, 500);
    this.afloat = distances(
      patch.water.map((v) => 1 - v),
      nx,
      ny,
      cell,
      120,
    );
    let r = 0;
    for (let i = 0; i < input.outline.length; i++) r = Math.max(r, input.outline[i]!);
    this.radius = r;
    const brooks = input.brooks ?? [];
    this.brookWidth = brooks.reduce((m, b) => Math.max(m, b.halfWidth), 0);
    this.brookLines = new LineSet(
      brooks.map((b) => ({ points: b.points, weight: b.halfWidth })),
      40,
    );
  }

  /** The lattice node nearest a point, clamped to the patch. */
  node(x: number, y: number): number {
    const p = this.patch;
    const i = Math.min(this.nx - 1, Math.max(0, Math.round((x - p.x0) / this.cell)));
    const j = Math.min(this.ny - 1, Math.max(0, Math.round((y - p.y0) / this.cell)));
    return j * this.nx + i;
  }

  height(x: number, y: number): number {
    return patchHeight(this.patch, x, y);
  }

  water(x: number, y: number): boolean {
    return patchWater(this.patch, x, y);
  }

  /** Steepness (rise over run) at the scale of a house. */
  slope(x: number, y: number): number {
    const k = this.node(x, y);
    return exact.hypot(this.gx[k]!, this.gy[k]!);
  }

  /** Distance to open water (m). */
  shore(x: number, y: number): number {
    return this.wet[this.node(x, y)]!;
  }

  /** Area (m²) of the water a point lies in, as far as the patch shows it; 0 on land. */
  waterArea(x: number, y: number): number {
    this.bodies ??= bodies(this.patch);
    return this.bodies[this.node(x, y)]!;
  }

  /** Distance to the nearest brook's edge (m), 1e9 when none lies within 60 m. */
  brook(x: number, y: number): number {
    if (this.brookLines.empty) return 1e9;
    const n = this.brookLines.nearest(x, y, 60 + this.brookWidth);
    return n.d === Infinity ? 1e9 : n.d - n.weight;
  }

  /** The built-up radius (m) toward a point, and whether the point lies within `share` of it. */
  reach(x: number, y: number): number {
    const o = this.input.outline;
    const n = o.length;
    if (!n) return this.radius;
    const t = (((exact.atan2(y, x) / (2 * Math.PI)) % 1) + 1) % 1;
    const f = t * n;
    const i = Math.floor(f) % n;
    return o[i]! + (o[(i + 1) % n]! - o[i]!) * (f - Math.floor(f));
  }

  inside(x: number, y: number, share = 1): boolean {
    return x * x + y * y < sq(share * this.reach(x, y));
  }

  /** Whether a house could stand here: dry, not steep, clear of brooks. */
  buildable(x: number, y: number): boolean {
    return this.shore(x, y) > 4 && this.slope(x, y) < this.steep && this.brook(x, y) > 2;
  }

  /** The share of buildable ground within `r` m. */
  room(x: number, y: number, r: number): number {
    let n = 0;
    let all = 0;
    const step = Math.max(this.cell, r / 6);
    for (let dy = -r; dy <= r; dy += step)
      for (let dx = -r; dx <= r; dx += step) {
        if (dx * dx + dy * dy > r * r) continue;
        all++;
        const px = x + dx;
        const py = y + dy;
        if (this.inside(px, py) && this.buildable(px, py)) n += 1 - 1.4 * this.slope(px, py);
      }
    return all ? n / all : 0;
  }
}

/** The area (m²) of every node's connected water. */
function bodies(p: GroundPatch): Float32Array {
  const out = new Float32Array(p.nx * p.ny);
  const seen = new Uint8Array(p.nx * p.ny);
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || !p.water[s]) continue;
    const list = [s];
    seen[s] = 1;
    for (let q = 0; q < list.length; q++) {
      const k = list[q]!;
      const i = k % p.nx;
      for (const n of [i > 0 ? k - 1 : -1, i + 1 < p.nx ? k + 1 : -1, k - p.nx, k + p.nx]) {
        if (n < 0 || n >= seen.length || seen[n] || !p.water[n]) continue;
        seen[n] = 1;
        list.push(n);
      }
    }
    for (const k of list) out[k] = list.length * p.cell * p.cell;
  }
  return out;
}

/** One pass of a 3 × 3 tent. */
function blurred(h: Float32Array, nx: number, ny: number): Float32Array {
  const a = new Float32Array(h.length);
  const b = new Float32Array(h.length);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const o = j * nx;
      a[o + i] =
        0.5 * h[o + i]! + 0.25 * (h[o + Math.max(0, i - 1)]! + h[o + Math.min(nx - 1, i + 1)]!);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      b[j * nx + i] =
        0.5 * a[j * nx + i]! +
        0.25 * (a[Math.max(0, j - 1) * nx + i]! + a[Math.min(ny - 1, j + 1) * nx + i]!);
  return b;
}

/** Distance (m) from each node to the nearest set one, by two chamfer passes. */
export function distances(
  set: ArrayLike<number>,
  nx: number,
  ny: number,
  cell: number,
  cap: number,
): Float32Array {
  const d = new Float32Array(nx * ny);
  for (let k = 0; k < d.length; k++) d[k] = set[k] ? 0 : cap;
  const a = cell;
  const b = 1.414 * cell;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let v = d[k]!;
      if (v === 0) continue;
      if (i > 0) v = Math.min(v, d[k - 1]! + a);
      if (j > 0) {
        v = Math.min(v, d[k - nx]! + a);
        if (i > 0) v = Math.min(v, d[k - nx - 1]! + b);
        if (i < nx - 1) v = Math.min(v, d[k - nx + 1]! + b);
      }
      d[k] = v;
    }
  for (let j = ny - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      let v = d[k]!;
      if (v === 0) continue;
      if (i < nx - 1) v = Math.min(v, d[k + 1]! + a);
      if (j < ny - 1) {
        v = Math.min(v, d[k + nx]! + a);
        if (i > 0) v = Math.min(v, d[k + nx - 1]! + b);
        if (i < nx - 1) v = Math.min(v, d[k + nx + 1]! + b);
      }
      d[k] = v;
    }
  return d;
}

/** A reason to settle here, the point it means and how well the site bears it out. */
export interface FoundingSite {
  kind: FoundingKind;
  x: number;
  y: number;
  score: number;
  because: string;
}

/** A word for a compass bearing (rad, counterclockwise from east). */
export function compass(angle: number): string {
  const names = [
    'east',
    'northeast',
    'north',
    'northwest',
    'west',
    'southwest',
    'south',
    'southeast',
  ];
  return names[(((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8) as 0]!;
}

/** Every reason this site offers, best first; open ground is always among them. */
export function foundingSites(g: SiteGround): FoundingSite[] {
  const out: FoundingSite[] = [];
  const limit = SITE.wander * g.radius;
  const step = Math.max(8, g.radius / 24);
  const add = (kind: FoundingKind, x: number, y: number, score: number, because: string) => {
    if (score > 0.05) out.push({ kind, x, y, score, because });
  };
  fords(g, limit, add);
  crossroads(g, limit, add);
  // A lattice of dry points about the center for the reasons that lie in the ground.
  const best = new Map<FoundingKind, FoundingSite>();
  const keep = (kind: FoundingKind, x: number, y: number, score: number, because: string) => {
    const b = best.get(kind);
    if (score > 0.05 && (!b || score > b.score)) best.set(kind, { kind, x, y, score, because });
  };
  const n = Math.ceil(limit / step);
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const x = i * step;
      const y = j * step;
      const away = exact.hypot(x, y) / Math.max(1, limit);
      if (away > 1 || !g.buildable(x, y)) continue;
      const room = g.room(x, y, Math.min(90, g.radius * 0.4));
      // People settle by a road where there is one.
      const road = Math.min(
        ...g.input.arterials.map((r) => nearestOn(r.points, arcs(r.points), x, y).d),
      );
      const near = (1 - 0.55 * away) * (road < 45 ? 1.25 : 1);
      const slope = g.slope(x, y);
      const level = Math.max(0, 1 - slope * 6);
      keep(
        'open ground',
        x,
        y,
        0.34 * room * near * (0.4 + 0.6 * level),
        slope < 0.04
          ? 'level, dry ground with room for fields on every side'
          : 'the gentlest ground for a good way round',
      );
      const shore = g.shore(x, y);
      if (shore > 14 && shore < 40) {
        const sea = seaShare(g, x, y);
        const shelter = 1 - Math.abs(sea - 0.4) * 1.6;
        if (salt(g, x, y))
          keep(
            g.input.port ? 'harbor' : 'cove',
            x,
            y,
            (g.input.port ? 1.75 : 1.05) * room * near * Math.max(0.3, shelter),
            g.input.port
              ? 'deep water close in, where ships can lie out of the swell'
              : 'a shore where boats can be drawn up out of the wind',
          );
        else
          keep(
            'river bank',
            x,
            y,
            (g.input.port ? 1.1 : 0.68) * room * near,
            'dry ground beside fresh water, above the floods',
          );
      }
      if (slope > 0.05) {
        const top = prominence(g, x, y);
        if (top > 0)
          keep(
            'hilltop',
            x,
            y,
            0.085 * Math.min(12, top) * near * Math.min(1, room + 0.4) * level,
            'high ground, easy to hold and to see from',
          );
        if (top < 0 && slope > 0.07 && slope < 0.3)
          keep(
            'spring',
            x,
            y,
            0.62 * near * Math.min(1, slope * 7) * room * Math.min(1, -top / 5),
            'a spring that comes out where the slope eases',
          );
      }
    }
  for (const s of best.values()) out.push(s);
  if (!best.has('open ground')) out.push(leastBad(g));
  return out.sort((a, b) => b.score - a.score);
}

/** Distance (m) from a point to the nearest river, lake or brook. */
const dryAt = (g: SiteGround, o: { x: number; y: number }): number =>
  Math.min(g.shore(o.x, o.y), g.brook(o.x, o.y) + 8);

/** Where a road meets a river: the foot of the crossing, on the bank with more room. */
function fords(
  g: SiteGround,
  limit: number,
  add: (k: FoundingKind, x: number, y: number, s: number, b: string) => void,
): void {
  for (const road of g.input.arterials) {
    const p = road.points;
    const s = arcs(p);
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (exact.hypot(p[i]!, p[i + 1]!) > limit + 400) continue;
      const brooks = (g.input.brooks ?? []).map((r) => ({ points: r.points, small: true }));
      for (const r of [
        ...g.input.rivers.map((r) => ({ points: r.points, small: false })),
        ...brooks,
      ]) {
        const q = r.points;
        for (let k = 0; k + 3 < q.length; k += 2) {
          const hit = segIntersect(
            p[i]!,
            p[i + 1]!,
            p[i + 2]!,
            p[i + 3]!,
            q[k]!,
            q[k + 1]!,
            q[k + 2]!,
            q[k + 3]!,
          );
          if (!hit) continue;
          const at = s[i / 2]! + (s[i / 2 + 1]! - s[i / 2]!) * hit[0];
          for (const way of [1, -1]) {
            // Off the water along the road, and a square's half beyond the bank.
            let a = at;
            while (Math.abs(a - at) < 160 && dryAt(g, onLine(p, s, a)) < 32) a += 4 * way;
            const o = onLine(p, s, a);
            const away = exact.hypot(o.x, o.y) / Math.max(1, limit);
            if (away > 1 || !g.buildable(o.x, o.y)) continue;
            const room = g.room(o.x, o.y, Math.min(90, g.radius * 0.4));
            add(
              'ford',
              o.x,
              o.y,
              (r.small ? 0.66 : 1.25) * room * (1 - 0.6 * away),
              r.small
                ? 'the road crosses the brook here, and beasts are watered'
                : 'the road crosses the river here, where the banks come down low',
            );
          }
        }
      }
    }
  }
}

/** Where arriving roads meet, or the middle of the one that passes. */
function crossroads(
  g: SiteGround,
  limit: number,
  add: (k: FoundingKind, x: number, y: number, s: number, b: string) => void,
): void {
  const roads = g.input.arterials;
  if (!roads.length) return;
  const near = roads.map((r) => nearestOn(r.points, arcs(r.points), 0, 0));
  for (let i = 0; i < roads.length; i++) {
    const n = near[i]!;
    const away = exact.hypot(n.x, n.y) / Math.max(1, limit);
    if (away > 1) continue;
    // The nearest dry place along the road.
    const s = arcs(roads[i]!.points);
    let at: { x: number; y: number } | null = null;
    for (let k = 0; k <= 40 && !at; k++)
      for (const w of k ? [1, -1] : [1]) {
        const o = onLine(roads[i]!.points, s, n.a + w * k * 6);
        if (g.buildable(o.x, o.y) && g.room(o.x, o.y, 40) > 0.4) {
          at = o;
          break;
        }
      }
    if (!at) continue;
    const arms = leaving(g, n.x, n.y);
    const room = g.room(at.x, at.y, Math.min(90, g.radius * 0.4));
    add(
      'crossroads',
      at.x,
      at.y,
      [0.3, 0.42, 0.52, 0.8, 0.95][Math.min(4, arms)]! * room * (1 - 0.5 * away),
      arms > 2
        ? `${arms === 3 ? 'three' : 'four'} roads meet here, and carts stop where roads meet`
        : 'the road passes here with level ground on both sides',
    );
  }
}

/** In how many directions roads and tracks leave a point, at most four. */
function leaving(g: SiteGround, x: number, y: number): number {
  const seen: number[] = [];
  const put = (a: number): void => {
    const near = seen.some((b) => {
      const d = Math.abs(a - b) % (2 * Math.PI);
      return Math.min(d, 2 * Math.PI - d) < 0.5;
    });
    if (!near) seen.push(a);
  };
  for (const r of g.input.arterials) {
    const s = arcs(r.points);
    const n = nearestOn(r.points, s, x, y);
    if (n.d > 60) continue;
    for (const w of [90, -90]) {
      if (n.a + w < 0 || n.a + w > s[s.length - 1]!) continue;
      const o = onLine(r.points, s, n.a + w);
      put(exact.atan2(o.y - y, o.x - x));
    }
  }
  for (const a of g.input.ways ?? []) put(a);
  return Math.min(4, seen.length);
}

/** The share of the ground within 180 m that is open water: shelter lies near two fifths. */
function seaShare(g: SiteGround, x: number, y: number): number {
  let n = 0;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI;
    const r = k % 2 ? 180 : 100;
    if (g.water(x + r * exact.cos(a), y + r * exact.sin(a))) n++;
  }
  return n / 24;
}

/** Whether the water near a point is a sea or a lake with room for boats, not a river's channel. */
function salt(g: SiteGround, x: number, y: number): boolean {
  const reach = [60, 110, 160];
  let broad = false;
  for (let k = 0; k < 24 && !broad; k++) {
    const a = (k / 24) * 2 * Math.PI;
    broad = reach.some((r) => {
      const px = x + r * exact.cos(a);
      const py = y + r * exact.sin(a);
      return g.afloat[g.node(px, py)]! >= 42 && g.waterArea(px, py) >= SITE.pond;
    });
  }
  if (!broad) return false;
  for (const r of g.input.rivers) {
    const n = nearestOn(r.points, arcs(r.points), x, y);
    if (n.d < r.halfWidth + 60) return false;
  }
  return true;
}

/** Height (m) over the mean of a ring 120 m out: above 0 on a hill, below 0 at a slope's foot. */
function prominence(g: SiteGround, x: number, y: number): number {
  let m = 0;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * 2 * Math.PI;
    m += g.height(x + 120 * exact.cos(a), y + 120 * exact.sin(a));
  }
  return g.height(x, y) - m / 12;
}

/** On ground with no good place at all: the least bad dry point. */
function leastBad(g: SiteGround): FoundingSite {
  let best = { x: 0, y: 0, s: -Infinity };
  const step = Math.max(8, g.radius / 24);
  const n = Math.ceil(g.radius / step);
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const x = i * step;
      const y = j * step;
      if (g.shore(x, y) < 6 || !g.inside(x, y)) continue;
      const s = g.room(x, y, 60) - g.slope(x, y) - (0.3 * exact.hypot(x, y)) / g.radius;
      if (s > best.s) best = { x, y, s };
    }
  return {
    kind: 'open ground',
    x: best.x,
    y: best.y,
    score: 0.05,
    because: 'the only dry ground to be had',
  };
}

/** The founding site for a reason the past names, or the best there is if the ground lacks it. */
export function siteFor(g: SiteGround, kind: FoundingKind): FoundingSite {
  const all = foundingSites(g);
  const same: Partial<Record<FoundingKind, FoundingKind[]>> = {
    harbor: ['harbor', 'cove', 'river bank'],
    cove: ['cove', 'harbor', 'river bank'],
    ford: ['ford', 'river bank'],
    mill: ['river bank', 'ford'],
    mine: ['spring', 'hilltop'],
    shrine: ['hilltop', 'spring'],
  };
  for (const k of same[kind] ?? [kind]) {
    const s = all.find((q) => q.kind === k);
    if (s) return s;
  }
  return all[0]!;
}

/** Whether a point lies inside a flat polygon; a closed line's own edge counts either way. */
export const within = pointInPoly;
