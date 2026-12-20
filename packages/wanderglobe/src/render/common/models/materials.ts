/**
 * Which material texture of the objects' painted kit (WP-2.55a, `src/workers/materialKit.ts`) a
 * part takes, from the color it is given: a spec's group color names it (plaster, stone, timber,
 * thatch, roof tile), a patch scheme names its material (masonry is stone, rock is rock), and a
 * settlement's wall and roof colors name theirs by the culture's style (`cityMaterials`,
 * cityMesh.ts). Anything else (cloth, rope, glass, leaves, figures) takes none.
 */
import { MATERIAL } from '../../../workers/materialKit';

/** A group's color name (a MODEL_COLORS key, `patch` or a hex) and its scheme → a material. */
export function materialOfColor(color: string, scheme?: string): number {
  if (color === 'patch') {
    switch (scheme) {
      case 'masonry':
        return MATERIAL.stone;
      case 'timber':
        return MATERIAL.timber;
      case 'rock':
      case 'rock-lichen':
      case 'sandstone':
        return MATERIAL.rock;
      default:
        return MATERIAL.none;
    }
  }
  if (color === 'plaster' || color === 'wall' || color === 'wall-dark') return MATERIAL.plaster;
  if (color.startsWith('paint-') || color.startsWith('concrete')) return MATERIAL.plaster;
  if (color.startsWith('stone') || color === 'setts') return MATERIAL.stone;
  if (color.startsWith('timber')) return MATERIAL.timber;
  if (color === 'thatch') return MATERIAL.thatch;
  if (color.startsWith('roof-')) return MATERIAL.tile;
  return MATERIAL.none;
}

/**
 * Per-face texture coordinates (m) along a planar face, for corners a, b, c and the up
 * direction: u across the face and level, v up it (up the slope); on a level face u and v run
 * along `level0` and `level1` (the object's own axes). Writes six numbers into `out` at `o`.
 */
export function faceUv(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  c: ArrayLike<number>,
  up: readonly [number, number, number],
  level0: readonly [number, number, number],
  level1: readonly [number, number, number],
  out: Float32Array | number[],
  o: number,
): void {
  const ux = b[0]! - a[0]!;
  const uy = b[1]! - a[1]!;
  const uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!;
  const vy = c[1]! - a[1]!;
  const vz = c[2]! - a[2]!;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  // Across and level: up × n; on a level face, the object's own axis.
  let tx = up[1] * nz - up[2] * ny;
  let ty = up[2] * nx - up[0] * nz;
  let tz = up[0] * ny - up[1] * nx;
  const tl = Math.hypot(tx, ty, tz);
  let bx: number, by: number, bz: number;
  if (tl < 0.05) {
    [tx, ty, tz] = level0;
    [bx, by, bz] = level1;
  } else {
    tx /= tl;
    ty /= tl;
    tz /= tl;
    // Up the face: n × t.
    bx = ny * tz - nz * ty;
    by = nz * tx - nx * tz;
    bz = nx * ty - ny * tx;
  }
  for (let k = 0; k < 3; k++) {
    const p = k === 0 ? a : k === 1 ? b : c;
    out[o + k * 2] = p[0]! * tx + p[1]! * ty + p[2]! * tz;
    out[o + k * 2 + 1] = p[0]! * bx + p[1]! * by + p[2]! * bz;
  }
}
