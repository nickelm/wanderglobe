/**
 * The CDLOD appearance factor (P-039, section 4; WP-2.61): the distance at which the terrain's
 * selection draws a form of a given wavelength. On frames near the ground the runner records
 * the finest drawn level at points along the view's heading (`APPEAR_DISTANCES`); a level's
 * mesh has its vertices `meshSpacing(level)` apart, and a form of wavelength λ is drawn where
 * the spacing is at most λ/2 (two vertices across it; three to four read as round). The
 * appearance distance D(λ) is the farthest distance at which the median frame still draws λ,
 * interpolated between the measured distances in log space; the factor is D(λ)/λ.
 */
import { TILE_TEXELS, texelSizeAtLevel } from '../../core/tiles';
import { TILE_SEGMENTS } from '../../render/common/terrain/quadtree';

/** Distances ahead of the eye (m) the drawn level is read at. */
export const APPEAR_DISTANCES = [5, 10, 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240];
/** Wavelengths (m) the factor is reported for. */
export const APPEAR_WAVELENGTHS = [6, 12, 25, 50, 100, 200, 400];

/** Vertex spacing (m) of a level's mesh. */
export function meshSpacing(level: number, radius: number): number {
  return (texelSizeAtLevel(level, radius) * TILE_TEXELS) / TILE_SEGMENTS;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1]! : NaN;
};

/**
 * From per-frame levels (one array per frame, by `APPEAR_DISTANCES`, null where nothing is
 * drawn): the median spacing at each distance and D(λ) with its factor per wavelength.
 */
export function appearance(frames: readonly (readonly (number | null)[])[], radius: number) {
  const spacing = APPEAR_DISTANCES.map((_, k) =>
    median(
      frames.flatMap((f) =>
        f[k] === null || f[k] === undefined ? [] : [meshSpacing(f[k]!, radius)],
      ),
    ),
  );
  const levels = APPEAR_DISTANCES.map((_, k) =>
    median(frames.flatMap((f) => (f[k] === null || f[k] === undefined ? [] : [f[k]!]))),
  );
  const factors = APPEAR_WAVELENGTHS.map((lambda) => {
    const need = lambda / 2;
    // The last distance drawn finely enough, and the first beyond it that is not.
    let k = -1;
    for (let i = 0; i < spacing.length; i++) if (spacing[i]! <= need) k = i;
    let distance: number | null;
    if (k < 0) distance = null;
    else if (k === spacing.length - 1) distance = APPEAR_DISTANCES[k]!;
    else {
      // Interpolate log distance against log spacing between k and k + 1.
      const s0 = Math.log(spacing[k]!);
      const s1 = Math.log(spacing[k + 1]!);
      const f = s1 > s0 ? Math.min(1, Math.max(0, (Math.log(need) - s0) / (s1 - s0))) : 0;
      distance = Math.exp(
        Math.log(APPEAR_DISTANCES[k]!) +
          f * (Math.log(APPEAR_DISTANCES[k + 1]!) - Math.log(APPEAR_DISTANCES[k]!)),
      );
    }
    return {
      wavelength: lambda,
      distance: distance === null ? null : Math.round(distance),
      factor: distance === null ? null : Math.round((distance / lambda) * 10) / 10,
    };
  });
  return {
    frames: frames.length,
    distances: APPEAR_DISTANCES,
    levels,
    spacing: spacing.map((s) => Math.round(s * 100) / 100),
    factors,
  };
}
