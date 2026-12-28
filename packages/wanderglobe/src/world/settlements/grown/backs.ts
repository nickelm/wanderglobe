/**
 * Which houses can be walked round to their backs (WP-2.210). Where houses stand wall to wall, a
 * stair or a ladder behind one would be shut in: a flood from the streets between the houses'
 * rectangles, the walls of the levels and the town's wall finds the backs nobody can come to, and
 * the grammar then sets nothing there.
 */
import * as exact from '../../../core/exact';
import { arcs, onLine } from './lines';
import type { House } from './types';

const BACK = {
  cell: 0.5,
  /** Half a body and its elbows, kept clear of walls (m). */
  body: 0.42,
  /** Half the thickness of a wall between levels (m). */
  wall: 0.45,
};

export function markBacks(
  houses: readonly House[],
  streets: readonly { points: ArrayLike<number> }[],
  walls: readonly { points: ArrayLike<number>; half: number }[],
  wet: (x: number, y: number) => boolean,
): void {
  if (!houses.length) return;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const h of houses) {
    x0 = Math.min(x0, h.x - 25);
    x1 = Math.max(x1, h.x + 25);
    y0 = Math.min(y0, h.y - 25);
    y1 = Math.max(y1, h.y + 25);
  }
  const { cell, body } = BACK;
  const nx = Math.ceil((x1 - x0) / cell);
  const ny = Math.ceil((y1 - y0) / cell);
  /** 0 not yet come to, 1 shut, 2 come to. */
  const land = new Uint8Array(nx * ny);
  const shut = (x: number, y: number, ux: number, uy: number, hu: number, hv: number): void => {
    const ex = Math.abs(ux) * hu + Math.abs(uy) * hv;
    const ey = Math.abs(uy) * hu + Math.abs(ux) * hv;
    const j1 = Math.min(ny - 1, Math.floor((y + ey - y0) / cell));
    const i1 = Math.min(nx - 1, Math.floor((x + ex - x0) / cell));
    for (let j = Math.max(0, Math.ceil((y - ey - y0) / cell)); j <= j1; j++)
      for (let i = Math.max(0, Math.ceil((x - ex - x0) / cell)); i <= i1; i++) {
        const dx = x0 + i * cell - x;
        const dy = y0 + j * cell - y;
        if (Math.abs(dx * ux + dy * uy) <= hu && Math.abs(dy * ux - dx * uy) <= hv)
          land[j * nx + i] = 1;
      }
  };
  const frames = houses.map((h) => {
    const u = [exact.cos(h.angle), exact.sin(h.angle)] as const;
    shut(h.x, h.y, u[0], u[1], h.halfLength + body, h.halfWidth + body);
    return u;
  });
  for (const w of walls)
    for (let i = 0; i + 3 < w.points.length; i += 2) {
      const [ax, ay] = [w.points[i]!, w.points[i + 1]!];
      const [dx, dy] = [w.points[i + 2]! - ax, w.points[i + 3]! - ay];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1e-6) continue;
      shut(ax + dx / 2, ay + dy / 2, dx / d, dy / d, d / 2 + body, w.half + body);
    }
  const at = (x: number, y: number): number => {
    const i = Math.round((x - x0) / cell);
    const j = Math.round((y - y0) / cell);
    return i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1 ? -1 : j * nx + i;
  };
  const queue: number[] = [];
  const come = (k: number): void => {
    if (k < 0 || land[k] !== 0) return;
    land[k] = 2;
    queue.push(k);
  };
  for (const s of streets) {
    const arc = arcs(s.points as number[]);
    for (let a = 0; a <= arc[arc.length - 1]!; a += 1) {
      const o = onLine(s.points as number[], arc, a);
      come(at(o.x, o.y));
    }
  }
  while (queue.length) {
    const k = queue.pop()!;
    const i = k % nx;
    const j = (k - i) / nx;
    if (i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1) continue;
    for (const m of [k - 1, k + 1, k - nx, k + nx]) {
      if (land[m] !== 0) continue;
      if (wet(x0 + (m % nx) * cell, y0 + Math.floor(m / nx) * cell)) land[m] = 1;
      else come(m);
    }
  }
  houses.forEach((h, n) => {
    const [ux, uy] = frames[n]!;
    const v = h.halfWidth + body + 0.45;
    for (let u = 0.6 - h.halfLength; u <= h.halfLength - 0.5; u += 0.5) {
      const k = at(h.x + ux * u - uy * v, h.y + uy * u + ux * v);
      if (k >= 0 && land[k] === 2) return;
    }
    h.shutBack = true;
  });
}
