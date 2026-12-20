/**
 * Where the observer camera can stand: viewpoints a world offers of itself.
 *
 * - **Switchbacks** (`roadStations`): the aligned roads' most winding stretches,
 *   700 m to the side and 350 m up, looking at them.
 * - **Wonders** (`wonderStations`): the world's chosen natural wonders, from
 *   WONDER_VIEW_DISTANCE out on the side with the lowest ground, 600 m up,
 *   looking at the wonder's anchor.
 */
import { Vec3d } from '../../../core/vec3d';
import { localFrame, offsetPoint } from '../../../world/edits/frame';
import { FeatureKind, WONDER_KIND_NAMES } from '../../../world/graph/graph';
import type { FeatureList } from '../../../world/graph/graph';
import { alignedPoint } from '../../../world/networks/alignments';
import type { Alignments } from '../../../world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../../../world/networks/link';

export type StationKind = 'road' | 'wonder';

export interface ObserverStation {
  /** Stable identifier, e.g. "wonder-3". */
  key: string;
  /** For pickers: "Wonders · Name (caldera)". */
  label: string;
  kind: StationKind;
  /** Unit direction of the spot the observer stands over. */
  point: Vec3d;
  /** Compass heading the observer faces at first (rad, clockwise from north). */
  facing: number;
  /** Eye height above the ground (m). */
  height: number;
  /** Pitch at first (rad, negative looks down). */
  pitch: number;
}

/** Compass heading (rad, clockwise from north) from unit direction a toward b. */
export function headingTo(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  const { east, north } = localFrame(a);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return Math.atan2(
    dx * east.x + dy * east.y + dz * east.z,
    dx * north.x + dy * north.y + dz * north.z,
  );
}

/**
 * Stations over the `count` most winding stretches of the aligned roads: the
 * 2 km of line with the most stored points (they
 * gather on curves and grade breaks), mountain classes counting double, at
 * least 30 km apart.
 */
export function roadStations(al: Alignments, radius: number, count = 8): ObserverStation[] {
  const WINDOW = 2000;
  const mountain = new Set([CLASS_KEYS.indexOf('mountainRoad'), CLASS_KEYS.indexOf('track')]);
  const found: { score: number; k: number; i: number; j: number }[] = [];
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    // The roads' stations: a path's stored points crowd far denser than a road's
    // (WP-2.6), and would crowd the picks out of every winding road.
    if (al.network[k] === NETWORK.Path) continue;
    const o = al.offsets[k]!;
    const e = al.offsets[k + 1]!;
    let j = o;
    let score = 0;
    for (let i = o; i < e; i++) {
      alignedPoint(al, k, i, a);
      while (j < e && alignedPoint(al, k, j, b).distanceTo(a) * radius < WINDOW) {
        score += mountain.has(al.cls[j]!) ? 2 : 1;
        j++;
      }
      found.push({ score, k, i, j });
      score -= mountain.has(al.cls[i]!) ? 2 : 1;
    }
  }
  found.sort((x, y) => y.score - x.score || x.k - y.k || x.i - y.i);
  const out: ObserverStation[] = [];
  const picked: Vec3d[] = [];
  for (const f of found) {
    if (out.length >= count) break;
    const mid = alignedPoint(al, f.k, (f.i + f.j - 1) >> 1);
    if (picked.some((p) => p.distanceTo(mid) * radius < 30_000)) continue;
    picked.push(mid);
    const ahead = alignedPoint(al, f.k, Math.min(f.j - 1, ((f.i + f.j - 1) >> 1) + 1));
    const heading = ahead.distanceTo(mid) > 0 ? headingTo(mid, ahead) : 0;
    const eye = offsetPoint(mid, heading, 0, -700, radius);
    const lat = (Math.asin(mid.y) * 180) / Math.PI;
    const lon = (Math.atan2(mid.x, mid.z) * 180) / Math.PI;
    out.push({
      key: `road-${f.k}-${f.i}`,
      label:
        `Roads · switchbacks ${out.length + 1} (${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ` +
        `${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'})`,
      kind: 'road',
      point: eye,
      facing: headingTo(eye, mid),
      height: 350,
      pitch: -25 * (Math.PI / 180),
    });
  }
  return out;
}

/** How far out the wonder observer stands (m): a coarse cell and a half, so the anchor's cell is in view. */
export const WONDER_VIEW_DISTANCE = 7000;
export const WONDER_EYE_HEIGHT = 600;
/** The height (m) above the ground at the wonder that the sight line aims at: about a shape's top. */
export const WONDER_TARGET_RISE = 400;

/**
 * Stations at the world's natural wonders, `ids` being the chosen features
 * (`graph.wonders`). The wonder's anchor is a coarse
 * cell's center, so the observer stands back far enough to frame the cell: on
 * the bearing whose ground is lowest (open view, usually across a valley or the
 * sea), looking down at the anchor's ground.
 */
export function wonderStations(
  f: FeatureList,
  ids: readonly number[],
  radius: number,
  heightAt?: (d: Readonly<Vec3d>) => number,
  /** Where the tiles shape each wonder, by feature; else its anchor. */
  sited?: ReadonlyMap<number, readonly [number, number, number]>,
): ObserverStation[] {
  const out: ObserverStation[] = [];
  for (const i of ids) {
    if (f.kind[i] !== FeatureKind.Wonder) continue;
    const at = sited?.get(i) ?? [f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!];
    const anchor = new Vec3d(at[0], at[1], at[2]);
    // Closer for small shapes: a blue hole is a few hundred meters across, a monolith 3 km.
    const kindId = f.measure[i]!;
    const viewDistance = kindId === 10 ? 1500 : kindId === 9 ? 5000 : WONDER_VIEW_DISTANCE;
    const eyeHeight = kindId === 10 ? 400 : WONDER_EYE_HEIGHT;
    // The bearing (of 16) whose sight line to the wonder clears the ground best, the
    // lower eye breaking ties; where the best is still blocked, the eye rises over it.
    let from = 0;
    let height = eyeHeight;
    if (heightAt) {
      const target = Math.max(0, heightAt(anchor)) + WONDER_TARGET_RISE;
      let best = Infinity;
      for (let k = 0; k < 16; k++) {
        const b = (k / 16) * 2 * Math.PI;
        const eyeGround = Math.max(0, heightAt(offsetPoint(anchor, b, viewDistance, 0, radius)));
        const eyeAlt = eyeGround + eyeHeight;
        let blocked = 0;
        for (let t = 0.15; t < 0.9; t += 0.075) {
          const g = heightAt(offsetPoint(anchor, b, viewDistance * (1 - t), 0, radius));
          blocked = Math.max(blocked, g - (eyeAlt + (target - eyeAlt) * t));
        }
        const cost = 1000 * blocked + eyeGround;
        if (cost < best) {
          best = cost;
          from = b;
          // And at least 200 m above the wonder's top (900 m for a caldera, whose lake is seen
          // from above).
          height = Math.min(
            3000,
            Math.max(
              eyeHeight + (blocked > 0 ? 2 * blocked + 100 : 0),
              target + (kindId === 6 ? 900 : 200) - eyeGround,
            ),
          );
        }
      }
    }
    const eye = offsetPoint(anchor, from, viewDistance, 0, radius);
    const drop = heightAt
      ? Math.max(0, heightAt(eye)) + height - Math.max(0, heightAt(anchor)) - WONDER_TARGET_RISE
      : height;
    const kind = WONDER_KIND_NAMES[f.measure[i]!] ?? 'wonder';
    out.push({
      key: `wonder-${i}`,
      label: `Wonders · ${f.names[i] ?? 'unnamed'} (${kind})`,
      kind: 'wonder',
      point: eye,
      facing: headingTo(eye, anchor),
      height,
      pitch: -Math.max(2 * (Math.PI / 180), Math.min(0.6, Math.atan2(drop, WONDER_VIEW_DISTANCE))),
    });
  }
  return out;
}
