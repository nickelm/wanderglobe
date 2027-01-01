/**
 * The old ways as the view takes them (P-079, WP-3.8b): each piece's line, rounded as a track's is, goes
 * to the host, which says how much of the road is left along it and what stands beside it. Beside a road
 * or a track of today it bends onto that one, and nothing of it is drawn there (`joinToday`).
 */
import { Vec3d } from '../core/vec3d';
import { alignedPoint } from '../world/networks/alignments';
import type { Alignments } from '../world/networks/alignments';
import { joinToday, leftBeside } from '../world/networks/oldJoins';
import type { EndAt, OldWayPiece } from '../world/networks/oldWays';
import type { Site } from '../world/sites/site';
import { roundedTrack } from './world/infra/infraScene';
import type { OldLine } from './world/infra/infraScene';

export interface OldWayHost {
  endAt: EndAt;
  /** What is left of a piece whose line runs through `points` (unit directions), and beside it. */
  dress(piece: OldWayPiece, points: readonly Vec3d[]): { line: OldLine; sites?: readonly Site[] };
}

/** The lines of a part the view takes, by the roads and tracks of `today` there; its sites go to `addSites`. */
export function dressOldWays(
  part: Alignments,
  pieces: readonly OldWayPiece[],
  host: OldWayHost,
  addSites: (sites: readonly Site[]) => void,
  today: readonly Alignments[] = [],
): OldLine[] {
  const sites: Site[] = [];
  const lines = Array.from({ length: part.count }, (_, k) => {
    const [o, e] = [part.offsets[k]!, part.offsets[k + 1]!];
    const points = Array.from({ length: e - o }, (_, i) => alignedPoint(part, k, o + i));
    const piece = pieces[part.line[k]!]!;
    const own = roundedTrack(points);
    const held = [piece.ends[0] !== null, piece.ends[1] !== null] as const;
    const joined = joinToday(own, today, part.radius, held);
    const { line, sites: beside } = host.dress(piece, joined?.points ?? own);
    if (beside) sites.push(...beside);
    if (!joined) return line;
    const at = new Vec3d();
    const left = line.left.map((share, i) => {
      at.set(line.points[i * 3]!, line.points[i * 3 + 1]!, line.points[i * 3 + 2]!);
      return leftBeside(joined, at) ? share : 0;
    });
    return { points: line.points, left };
  });
  if (sites.length > 0) addSites(sites);
  return lines;
}
