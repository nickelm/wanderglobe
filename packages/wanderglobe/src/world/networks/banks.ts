/**
 * Roads beside rivers (WP-2.296). The router keeps a road's line out of the channels but where it
 * crosses one, by its lattice alone: a move between two nodes may graze a bend, and the corners'
 * rounding and the wander move the line afterwards. So the finished line is held off the banks here
 * (`keepOffBanks`), and the water beside it is told to its profile (`waterBeside`).
 */
import { Vec3d } from '../../core/vec3d';
import type { gnomonic } from './pieces';
import { drawnSurface } from './riverCrossings';
import type { PlaneBank, PlaneRivers } from './riverCrossings';

export const BANK_TUNING = {
  /** From the water's edge to the edge of a road's bed (m). */
  clear: 8,
  /** The line moves sideways over at least this length (m) and no tighter than about this radius (m). */
  ease: 60,
  bend: 250,
  /** Where it moves, its corners are rounded by a running mean over this far to either side (m). */
  round: 40,
  /** The most it moves in a round (m), the rounds, and the least that is worth one (m). */
  most: 90,
  rounds: 4,
  least: 0.5,
  /** It is free to move from this far from its ends (m), fully at twice that. */
  ends: 50,
  /** Near a crossing it must meet the water: free from so many widths, at most `crossing[1]` m, fully `crossing[2]` m on. */
  crossing: [2, 120, 100] as const,
  /** A bridge's deck runs on past its span, each way at most this far (m), until the bed is on the bank. */
  deck: 220,
  /** Within this of the water's edge (m) a road's design stands `over` m above the water, on at most `rise` m of fill. */
  beside: 40,
  over: 0.8,
  rise: 3,
};

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** The rivers along a whole link: its pieces' planes, each asked for the points near it. */
export class Banks {
  private readonly planes: {
    rivers: PlaneRivers;
    frame: ReturnType<typeof gnomonic>;
    mid: Vec3d;
    reach: number;
  }[] = [];
  private last = 0;

  /** The rivers of a piece whose middle is `mid`, known `reach` (as a chord of the unit sphere) round it. */
  add(rivers: PlaneRivers, frame: ReturnType<typeof gnomonic>, mid: Vec3d, reach: number): void {
    if (!rivers.empty) this.planes.push({ rivers, frame, mid, reach });
  }

  get empty(): boolean {
    return this.planes.length === 0;
  }

  /** The river whose edge lies nearest `p`, or null with none near (`PlaneRivers.nearest`). */
  at(p: Readonly<Vec3d>): (PlaneBank & { away: () => Vec3d; level: () => number }) | null {
    const n = this.planes.length;
    for (let k = 0; k < n; k++) {
      // A link's points come in order: the piece of the last one first.
      const i = (this.last + k) % n;
      const { rivers, frame, mid, reach } = this.planes[i]!;
      if (mid.distanceTo(p) > reach) continue;
      this.last = i;
      const [x, y] = frame.toPlane(p);
      const b = rivers.nearest(x, y);
      if (!b) return null;
      return {
        ...b,
        away: () =>
          frame
            .toSphere(x + b.x, y + b.y)
            .sub(p)
            .normalize(),
        level: () => drawnSurface(rivers.rivers, b.river, b.u),
      };
    }
    return null;
  }
}

/**
 * Moves the line `points` (arc lengths `s`) sideways off the banks of the rivers it does not cross
 * there, until its bed, `bed(i)` m to either side, lies `BANK_TUNING.clear` m off the water's edge.
 * What a point needs, its neighbors within the ease share, and two running means over half of that
 * bring the shift in and out without a kink, and where it shifts the routed line's corners go too,
 * so the road takes the river's curve. `crossings` are where it crosses, with the widths.
 * Returns whether any point moved.
 */
export function keepOffBanks(
  points: Vec3d[],
  s: readonly number[],
  bed: (i: number) => number,
  crossings: readonly { at: Vec3d; width: number }[],
  banks: Banks,
  radius: number,
): boolean {
  const n = points.length;
  if (n < 3 || banks.empty) return false;
  const T = BANK_TUNING;
  const step = Math.max(1, s[1]! - s[0]!);
  const total = s[n - 1]!;
  const free = (i: number): number => {
    let m = smooth(T.ends, 2 * T.ends, Math.min(s[i]!, total - s[i]!));
    for (const c of crossings) {
      const from = Math.min(T.crossing[0] * c.width, T.crossing[1]);
      m = Math.min(m, smooth(from, from + T.crossing[2], c.at.distanceTo(points[i]!) * radius));
    }
    return m;
  };
  const across = (i: number): Vec3d => {
    const [a, b] = [points[i - 1]!, points[i + 1]!];
    return new Vec3d(b.x - a.x, b.y - a.y, b.z - a.z).cross(points[i]!).normalize();
  };
  for (let round = 0; round < T.rounds; round++) {
    const need = new Float64Array(n);
    let most = 0;
    for (let i = 1; i + 1 < n; i++) {
      const b = banks.at(points[i]!);
      const short = b ? bed(i) + T.clear - b.edge : 0;
      if (!b || short <= T.least || free(i) <= 0) continue;
      // Where the line runs at the river rather than along it, a shift sideways is no help.
      const cos = b.away().dot(across(i));
      if (Math.abs(cos) < 0.5) continue;
      need[i] = Math.sign(cos) * Math.min(short, T.most);
      most = Math.max(most, Math.abs(need[i]!));
    }
    if (most === 0) return round > 0;
    const half = Math.ceil(Math.max(T.ease, Math.sqrt(most * T.bend)) / (2 * step));
    const off = mean(mean(widest(need, 2 * half), half), half);
    const shifted = points.map((p, i) => {
      if (i === 0 || i === n - 1 || Math.abs(off[i]!) < 1e-3) return p;
      return p
        .clone()
        .addScaled(across(i), (off[i]! * free(i)) / radius)
        .normalize();
    });
    shifted.forEach((p, i) => (points[i] = p));
    if (round + 1 < T.rounds) soften(points, off, free, Math.ceil(T.round / step));
  }
  return true;
}

/** Draws the line toward its running mean over `k` points to either side, where it has moved. */
function soften(
  points: Vec3d[],
  off: Float64Array,
  free: (i: number) => number,
  k: number,
): void {
  const share = mean(
    off.map((o) => Math.min(1, Math.abs(o))),
    k,
  );
  const [x, y, z] = (['x', 'y', 'z'] as const).map((a) =>
    mean(
      Float64Array.from(points, (p) => p[a]),
      k,
    ),
  ) as [Float64Array, Float64Array, Float64Array];
  for (let i = 1; i + 1 < points.length; i++) {
    const w = share[i]! < 1e-3 ? 0 : share[i]! * free(i);
    if (w === 0) continue;
    const p = points[i]!;
    points[i] = p
      .clone()
      .addScaled(new Vec3d(x[i]! - p.x, y[i]! - p.y, z[i]! - p.z), w)
      .normalize();
  }
}

/** At each index the value farthest from 0 within `k` of it. */
function widest(v: Float64Array, k: number): Float64Array {
  const out = new Float64Array(v.length);
  v.forEach((x, i) => {
    if (x === 0) return;
    for (let j = Math.max(0, i - k); j <= Math.min(v.length - 1, i + k); j++)
      if (Math.abs(x) > Math.abs(out[j]!)) out[j] = x;
  });
  return out;
}

/** The running mean over `k` values to either side, the ends' repeated past them. */
function mean(v: Float64Array, k: number): Float64Array {
  const n = v.length;
  const at = (i: number) => v[Math.min(n - 1, Math.max(0, i))]!;
  const out = new Float64Array(n);
  let sum = 0;
  for (let j = -k; j <= k; j++) sum += at(j);
  for (let i = 0; i < n; i++) {
    out[i] = sum / (2 * k + 1);
    sum += at(i + k + 1) - at(i - k);
  }
  return out;
}

/** The level of the water within `BANK_TUNING.beside` m of each point's edge (m), −Infinity where there is none. */
export function waterBeside(points: readonly Vec3d[], banks: Banks): Float64Array {
  return Float64Array.from(points, (p) => {
    const b = banks.at(p);
    return b && b.edge < BANK_TUNING.beside ? b.level() : -Infinity;
  });
}
