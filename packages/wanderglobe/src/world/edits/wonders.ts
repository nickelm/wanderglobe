/**
 * Natural wonders sited on the eroded world.
 *
 * A wonder's anchor is a coarse cell's center, and the eroded world can put a
 * mountainside, a valley or the sea there: a dome raised from the anchor's height
 * over the plain beside it drew a flat cylinder. The shaped kinds move, within
 * WONDER_SITING_RADIUS, to where the ground on a ring round the shape and under it
 * is most even. Pure and deterministic: a function of the heights given.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { offsetPoint } from './frame';

const offset = offsetPoint;

/** A natural wonder sited on the eroded world. */
export interface SitedWonder {
  /** Feature index in the graph. */
  feature: number;
  /** `WonderKind`. */
  kind: number;
  /** Unit direction of the shape's center. */
  dir: [number, number, number];
  /** The ground it stands on (m): the mean height on a ring round it. */
  base: number;
  /** How far it moved from the feature's anchor (m). */
  moved: number;
  /**
   * The ground's RMS deviation (m) round and under the sited shape; above
   * WONDER_MAX_UNEVEN the tiles leave the wonder unshaped: on rough ground a shape
   * drew walls, not a landmark. NaN where no dry (or shallow-sea) site was found.
   */
  uneven: number;
}

/** Ground rougher than this (RMS, m) under a wonder's site leaves it unshaped. */
export const WONDER_MAX_UNEVEN = 60;

/** Radius (m) of each shaped kind (tile kernel, `WONDER_SHAPES`); others are not moved. */
export const WONDER_SITE_RADIUS: Readonly<Record<number, number>> = {
  0: 3200, // tepui
  6: 3500, // caldera
  9: 1600, // monolith
  10: 280, // blue hole
};
/** Farthest a wonder moves from its coarse anchor (m). */
export const WONDER_SITING_RADIUS = 8000;

/**
 * Sites each wonder on the eroded ground. The shaped kinds move, within
 * WONDER_SITING_RADIUS, to where the ground on a ring round the shape (1.3 radii out)
 * and under it is most even: dry land for a tepui, caldera or monolith, sea 2–40 m
 * deep for a blue hole. The shape stands on the ring's mean height. Kinds the tiles
 * do not shape stay at their anchors.
 */
export function siteWonders(
  ids: readonly number[],
  kindOf: (feature: number) => number,
  anchorOf: (feature: number) => Vec3d,
  radius: number,
  heightAt: (d: Readonly<Vec3d>) => number,
  /** Lakes, salt lakes and playas: no land wonder stands in one. */
  wetAt: ((d: Readonly<Vec3d>) => boolean) | null = null,
): SitedWonder[] {
  return ids.map((id) => {
    const kind = kindOf(id);
    const a = anchorOf(id).normalize();
    const shapeR = WONDER_SITE_RADIUS[kind];
    const ringMean = (p: Vec3d, r: number) => {
      let s = 0;
      for (let k = 0; k < 16; k++) s += heightAt(offset(p, (k / 16) * 2 * Math.PI, r, 0, radius));
      return s / 16;
    };
    if (shapeR === undefined) {
      return { feature: id, kind, dir: [a.x, a.y, a.z], base: heightAt(a), moved: 0, uneven: 0 };
    }
    const sea = kind === 10;
    const ringR = sea ? 3 * shapeR : 1.3 * shapeR;
    let best = { cost: Infinity, p: a, base: ringMean(a, ringR), dist: 0, sd: NaN };
    const step = 1000;
    for (let ring = 0; ring * step <= WONDER_SITING_RADIUS; ring++) {
      const dist = ring * step;
      const around = ring === 0 ? 1 : 8 * ring;
      for (let k = 0; k < around; k++) {
        const p = ring === 0 ? a : offset(a, (2 * Math.PI * k) / around, dist, 0, radius);
        const hs: number[] = [];
        for (let j = 0; j < 16; j++)
          hs.push(heightAt(offset(p, (j / 16) * 2 * Math.PI, ringR, 0, radius)));
        for (let j = 0; j < 8; j++)
          hs.push(heightAt(offset(p, (j / 8) * 2 * Math.PI, 0.6 * ringR, 0, radius)));
        hs.push(heightAt(p));
        const ok = sea
          ? hs.every((h) => h < -2 && h > -40)
          : hs.every((h) => h > 5) &&
            !(
              wetAt &&
              (wetAt(p) ||
                wetAt(offset(p, 0, ringR, 0, radius)) ||
                wetAt(offset(p, Math.PI, ringR, 0, radius)) ||
                wetAt(offset(p, Math.PI / 2, ringR, 0, radius)) ||
                wetAt(offset(p, -Math.PI / 2, ringR, 0, radius)))
            );
        if (!ok) continue;
        const mean = hs.reduce((x, y) => x + y, 0) / hs.length;
        const sd = Math.sqrt(hs.reduce((x, y) => x + exact.pow(y - mean, 2), 0) / hs.length);
        // Lower ground counts a little: a monolith or tepui rises from a plain.
        const cost = sd + 0.002 * dist + (sea ? Math.abs(mean + 15) : 0.01 * mean);
        if (cost < best.cost) best = { cost, p, base: ringMean(p, ringR), dist, sd };
      }
    }
    return {
      feature: id,
      kind,
      dir: [best.p.x, best.p.y, best.p.z],
      base: best.base,
      moved: best.dist,
      uneven: best.sd,
    };
  });
}
