/**
 * A port's harbor in its street net (WP-2.201): the quay's street is laid with the first ways, the
 * street that joins it to the heart after it, and people settle along it from then on.
 */
import * as exact from '../../../../core/exact';
import { arcs, nearestOn, resample } from '../lines';
import { Land } from '../net';
import type { Way } from '../net';
import { leastWay, ROAD_SHIFT, cartWay, worn } from '../paths';
import { apart, footOn, layWay, pathRule } from '../streets';
import type { Town } from '../town';
import { harborPlace } from './site';
import { harborOf } from './works';

/** As if a quay's middle lay this many meters from the heart, whatever the way there. */
const EARLY = 70;
/** Plots behind a quay may stand this far from its street beyond the town's outline (m). */
const BEHIND = 40;

/** Lays the quay and the street to it; says whether the port has a harbor now. */
export function layHarbor(t: Town): boolean {
  const { net, ground: g } = t;
  const bed = (x: number, y: number): number => g.height(x, y);
  const place = harborPlace(t, (h) => harborOf(t, h, bed) !== null);
  if (!place) return false;
  const line = place.line;
  const s = arcs(line);
  const L = s[s.length - 1]!;
  const half = t.pack.layout.streets.street.halfWidth;
  // The way there first, over the ground as it is: a port without one has no use for a quay.
  const [x, y] = [t.site.x, t.site.y];
  const near = (px: number, py: number): boolean => nearestOn(line, s, px, py).d < half + g.cell;
  const p =
    cartWay(g, net, [x, y], near, pathRule(t), ROAD_SHIFT) ??
    ((q) => q && worn(q, g.cell))(leastWay(g, net, [x, y], near, pathRule(t)));
  if (!p) return false;
  const end = nearestOn(line, s, p[p.length - 2]!, p[p.length - 1]!);
  // It meets the quay away from its corners' ends.
  const a = L < 24 ? L / 2 : Math.max(8, Math.min(L - 8, end.a));
  const foot = nearestOn(line, s, ...pointAt(line, s, a));
  const parted = apart(t, [...p, foot.x, foot.y]);
  const from = parted?.from ?? footOn(t, foot.x, foot.y, 80);
  if (!from) return false;

  // The wharf's ground is nobody's plot.
  const quay = net.add({
    points: line,
    role: 'street',
    kind: 'quay',
    halfWidth: half,
    era: t.era,
    closed: seaside(place.line, place.pieces[0]!.nx, place.pieces[0]!.ny),
  });
  quay.level = place.top;
  t.harbor = place;
  net.settleBy(line, BEHIND);
  for (const q of place.pieces) {
    const w = q.outer - half;
    const m = half + w / 2;
    net.paintLine(
      [q.x0 + q.nx * m, q.y0 + q.ny * m, q.x1 + q.nx * m, q.y1 + q.ny * m],
      w / 2,
      Land.Open,
      -1,
    );
  }
  const way = parted
    ? layStreet(t, [...parted.points], parted.from, quay, foot.a)
    : layStreet(t, [...on(from), foot.x, foot.y], from, quay, foot.a);
  way.tip.open = false;
  net.heart(quay, foot.a, EARLY + 0.1 * exact.hypot(foot.x - x, foot.y - y));
  return true;
}

const on = (f: { way: Way; a: number }): [number, number] => pointAt(f.way.points, f.way.arc, f.a);

function pointAt(p: readonly number[], s: readonly number[], a: number): [number, number] {
  for (let k = 0; k + 1 < s.length; k++)
    if (a <= s[k + 1]!) {
      const f = (a - s[k]!) / Math.max(1e-6, s[k + 1]! - s[k]!);
      return [
        p[2 * k]! + (p[2 * k + 2]! - p[2 * k]!) * f,
        p[2 * k + 1]! + (p[2 * k + 3]! - p[2 * k + 1]!) * f,
      ];
    }
  return [p[p.length - 2]!, p[p.length - 1]!];
}

/** The street from the town to the quay: a road to the wall, which keeps a gate for it. */
function layStreet(
  t: Town,
  points: number[],
  from: { way: Way; a: number },
  quay: Way,
  a: number,
): Way {
  return layWay(t, resample(points, 6), 'street', 'road', {
    joinTo: from,
    endTo: { way: quay, a },
  });
}

/** Which side of a line the water lies on: 1 its left, −1 its right. */
function seaside(p: readonly number[], nx: number, ny: number): 1 | -1 {
  const [dx, dy] = [p[2]! - p[0]!, p[3]! - p[1]!];
  return dx * ny - dy * nx > 0 ? 1 : -1;
}
