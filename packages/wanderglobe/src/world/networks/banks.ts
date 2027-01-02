/**
 * Roads beside rivers (WP-2.296). The router keeps a road's line out of the channels but where it
 * crosses one, by its lattice alone: a move between two nodes may graze a bend, and the corners'
 * rounding and the wander move the line afterwards. So the finished line is held off the banks here
 * (`keepOffBanks`), and the water beside it is told to its profile (`waterBeside`).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { CHANNEL_PROTECTION } from '../edits/channels';
import type { gnomonic } from './pieces';
import { drawnSurface } from './riverCrossings';
import type { PlaneBank, PlaneRivers } from './riverCrossings';

export const BANK_TUNING = {
  /** The most that a road's bed is kept off the water's edge (m; `bankClear`). */
  clear: 25,
  /** The line moves over at least this length (m) and no tighter than about this radius (m). */
  ease: 60,
  bend: 250,
  /** Where it moves, its corners are rounded by a running mean over this far to either side (m). */
  round: 25,
  /** The most it moves in a round (m), the rounds, and the least that is worth one (m). */
  most: 90,
  rounds: 4,
  /** |cos| of its angle to the way off the water past which it runs at the river, not along it. */
  along: 0.87,
  least: 0.5,
  /** It is free to move from this far from its ends (m), fully at twice that. */
  ends: 50,
  /** Near a crossing it must meet the water: free from so many widths, at most `crossing[1]` m, fully `crossing[2]` m on. */
  crossing: [2, 120, 100] as const,
  /** A bridge's deck runs on past its span, each way at most this far (m), until the bed is on the bank. */
  deck: 220,
  /** Within this of the water's edge (m) a road's design stands `over` m above the water, on at most `rise` m of fill (`fillOver`). */
  beside: 40,
  over: 0.8,
  rise: 3,
};

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * How far off the edge of a river `width` m wide a road's bed is kept (m): past the bank where no
 * edit may raise the ground (`CHANNEL_PROTECTION`), and so none of the road's fill is built.
 */
export const bankClear = (width: number): number =>
  Math.min(
    BANK_TUNING.clear,
    Math.max(CHANNEL_PROTECTION.minBank, CHANNEL_PROTECTION.bankShare * width),
  );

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
 * Moves the line `points` (arc lengths `s`) off the banks of the rivers it does not cross there,
 * until its bed, `bed(i)` m to either side, lies `bankClear` m off the water's edge, and
 * past the protection's fade too where the ground (`height`) is so low that it takes a fill. A point
 * moves straight away from the water; its dry neighbors within the ease go as far the same way, and two
 * running means over half of that bring the shift in and out without a kink. So a hairpin moves as a
 * whole, where a shift along its normals would fold it. Where the line has moved, the routed line's
 * corners are rounded too, so the road takes the river's curve. `crossings` are where it crosses,
 * with the widths. Returns whether any point moved.
 */
export function keepOffBanks(
  points: Vec3d[],
  s: readonly number[],
  bed: (i: number) => number,
  crossings: readonly { at: Vec3d; width: number }[],
  banks: Banks,
  height: (d: Readonly<Vec3d>) => number,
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
  /** Adds `share(i)` of the field `by`, in units of the sphere's radius over `per`, to the inner points. */
  const add = (by: Field, per: number, share: (i: number) => number): void => {
    for (let i = 1; i + 1 < n; i++) {
      const w = share(i) / per;
      if (w === 0) continue;
      const v = new Vec3d(by[0][i]!, by[1][i]!, by[2][i]!);
      points[i] = points[i]!.clone().addScaled(v, w).normalize();
    }
  };
  for (let round = 0; round < T.rounds; round++) {
    const need = new Map<number, Vec3d>();
    let most = 0;
    for (let i = 1; i + 1 < n; i++) {
      const b = banks.at(points[i]!);
      if (!b) continue;
      const fade = CHANNEL_PROTECTION.fade;
      let short = bed(i) + bankClear(b.width) - b.edge;
      // On ground that needs a fill, on past where the bank's protection fades out.
      if (short > -fade && height(points[i]!) < b.level() + T.over) short += fade;
      short = Math.min(short, T.most);
      if (short <= T.least || free(i) <= 0) continue;
      // Where the line runs at the river rather than along it, moving it back is no help.
      const away = b.away();
      const [p, q] = [points[i - 1]!, points[i + 1]!];
      const along = new Vec3d(q.x - p.x, q.y - p.y, q.z - p.z).normalize();
      if (Math.abs(along.dot(away)) > T.along) continue;
      need.set(i, new Vec3d(short * away.x, short * away.y, short * away.z));
      most = Math.max(most, short);
    }
    if (most === 0) return round > 0;
    const half = Math.ceil(Math.max(T.ease, Math.sqrt(most * T.bend)) / (2 * step));
    const by = widest(need, n, 2 * half).map((v) => mean(mean(v, half), half)) as Field;
    const moved = Float64Array.from(by[0], (x, i) => exact.hypot(x, by[1][i]!, by[2][i]!));
    add(by, radius, (i) => (moved[i]! < 1e-3 ? 0 : free(i)));
    if (round + 1 === T.rounds) break;
    const k = Math.ceil(T.round / step);
    const share = mean(
      moved.map((m) => Math.min(1, m)),
      k,
    );
    const pull = (['x', 'y', 'z'] as const).map((a) => {
      const at = Float64Array.from(points, (p) => p[a]);
      return mean(at, k).map((m, i) => m - at[i]!);
    }) as Field;
    add(pull, 1, (i) => (share[i]! < 1e-3 ? 0 : share[i]! * free(i)));
  }
  return true;
}

/** A vector at each point, by its parts. */
type Field = [Float64Array, Float64Array, Float64Array];

/** At each of `n` points its own vector of `v`, or the longest within `k` of it where it has none. */
function widest(v: ReadonlyMap<number, Vec3d>, n: number, k: number): Field {
  const out: Field = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  const longest = new Float64Array(n);
  for (const [i, d] of v) {
    const length = d.length();
    for (let j = Math.max(0, i - k); j <= Math.min(n - 1, i + k); j++) {
      if (j !== i && (v.has(j) || length <= longest[j]!)) continue;
      longest[j] = length;
      [out[0][j], out[1][j], out[2][j]] = [d.x, d.y, d.z];
    }
  }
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

/**
 * How far over the ground (m) a road's design stands beside water `deep` m over that ground: clear of
 * it up to `BANK_TUNING.rise`, and less the deeper it is past that, down to none. Water on dry land
 * so deep is the river index's surface standing over the drawn valley (D-660), and no water there.
 */
export function fillOver(deep: number): number {
  const fill = deep + BANK_TUNING.over;
  return Math.min(fill, Math.max(0, 2 * BANK_TUNING.rise - fill));
}

/** The level of the water within `BANK_TUNING.beside` m of each point's edge (m), −Infinity where there is none. */
export function waterBeside(points: readonly Vec3d[], banks: Banks): Float64Array {
  return Float64Array.from(points, (p) => {
    const b = banks.at(p);
    return b && b.edge < BANK_TUNING.beside ? b.level() : -Infinity;
  });
}
