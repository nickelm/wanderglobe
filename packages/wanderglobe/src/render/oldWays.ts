/**
 * The old ways as the view takes them (P-079, WP-3.8b): each piece's line, rounded as a track's is, goes
 * to the host, which says how much of the road is left along it and what stands beside it.
 */
import type { Vec3d } from '../core/vec3d';
import { alignedPoint } from '../world/networks/alignments';
import type { Alignments } from '../world/networks/alignments';
import type { EndAt, OldWayPiece } from '../world/networks/oldWays';
import type { Site } from '../world/sites/site';
import { roundedTrack } from './world/infra/infraScene';
import type { OldLine } from './world/infra/infraScene';

export interface OldWayHost {
  endAt: EndAt;
  /** What is left of a piece whose line runs through `points` (unit directions), and beside it. */
  dress(piece: OldWayPiece, points: readonly Vec3d[]): { line: OldLine; sites?: readonly Site[] };
}

/** The lines of a part the view takes; its sites go to `addSites`. */
export function dressOldWays(
  part: Alignments,
  pieces: readonly OldWayPiece[],
  host: OldWayHost,
  addSites: (sites: readonly Site[]) => void,
): OldLine[] {
  const sites: Site[] = [];
  const lines = Array.from({ length: part.count }, (_, k) => {
    const [o, e] = [part.offsets[k]!, part.offsets[k + 1]!];
    const points = Array.from({ length: e - o }, (_, i) => alignedPoint(part, k, o + i));
    const dressed = host.dress(pieces[part.line[k]!]!, roundedTrack(points));
    if (dressed.sites) sites.push(...dressed.sites);
    return dressed.line;
  });
  if (sites.length > 0) addSites(sites);
  return lines;
}
