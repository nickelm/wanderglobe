/**
 * Walks a grown plan (P-065): a flood over its finished ground from the streets, stopped by the
 * boxes a body collides with, that knows nothing of the paths the planner laid. A door is reached
 * when the flood comes to the step before it, a stair or a ladder when it comes to its foot, and a
 * court when it comes to any of its ground.
 */
import { finishedGround } from '../src/world/settlements/grown';
import { bridgeAt, bridgeSolids } from '../src/world/settlements/grown/bridges';
import { patchWater } from '../src/world/settlements/grown/groundPatch';
import { buildHouse, kitOf } from '../src/world/settlements/grown/packs';
import { houseSolids } from '../src/world/settlements/grown/solids';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { Door, GroundPatch, GrownPlan } from '../src/world/settlements/grown/types';

const CELL = 0.2;
const BODY = 0.28;
/** A step a body takes without a stair (m), and the head room it needs. */
const STEP = 0.35;
const HEAD = 1.7;

/** The foot of a stair or a ladder outside, and the house it stands at. */
export interface Climb {
  what: 'stair' | 'ladder';
  house: number;
  x: number;
  y: number;
}

export interface Walked {
  /** Stairs and ladders to roofs, those whose foot no body can come to, and courts so shut. */
  climbs: number;
  lost: Climb[];
  courts: number;
  closed: number[];
  /** Doors no body can come to from a street. */
  shut: Door[];
  /** Links of the walk network that cross a box. */
  crossed: number;
  /** The share of the network's doorsteps joined to the first street, and the doors left out. */
  joined: number;
  apart: Door[];
}

export function walkPlan(plan: GrownPlan, patch: GroundPatch, pack: StylePack): Walked {
  const g = plan.grown;
  const kit = pack.kit ? kitOf(pack) : null;
  const builds = g.houses.map((h) => buildHouse(h, pack, g.past.stone));
  const land = finishedGround(plan, patch);
  const bridges = g.bridges ?? [];
  /** What feet stand on: the ground, or a bridge's deck over it (WP-2.234). */
  const ground = (x: number, y: number): number => {
    let z = land(x, y);
    for (const b of bridges) z = Math.max(z, bridgeAt(b, x, y) ?? -Infinity);
    return z;
  };
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const h of g.houses) {
    x0 = Math.min(x0, h.x - 30);
    x1 = Math.max(x1, h.x + 30);
    y0 = Math.min(y0, h.y - 30);
    y1 = Math.max(y1, h.y + 30);
  }
  const nx = Math.ceil((x1 - x0) / CELL);
  const ny = Math.ceil((y1 - y0) / CELL);
  const blocked = new Uint8Array(nx * ny);
  /** Marks the cells an upright box shuts, for a body of `grow` m about its middle. */
  const box = (
    x: number,
    y: number,
    a: number,
    hu: number,
    hv: number,
    base: number,
    top: number,
  ) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const r = Math.hypot(hu, hv) + BODY;
    for (
      let j = Math.max(0, Math.floor((y - r - y0) / CELL));
      j * CELL + y0 <= y + r && j < ny;
      j++
    )
      for (
        let i = Math.max(0, Math.floor((x - r - x0) / CELL));
        i * CELL + x0 <= x + r && i < nx;
        i++
      ) {
        const dx = x0 + i * CELL - x;
        const dy = y0 + j * CELL - y;
        if (Math.abs(dx * c + dy * s) > hu + BODY || Math.abs(-dx * s + dy * c) > hv + BODY)
          continue;
        const z = ground(x0 + i * CELL, y0 + j * CELL);
        if (base < z + HEAD && top > z + STEP) blocked[j * nx + i] = 1;
      }
  };
  for (const [k, h] of g.houses.entries())
    for (const q of houseSolids(h, builds[k]!))
      if (q.cls === 'block') box(q.x, q.y, q.angle, q.halfLength, q.halfWidth, q.base, q.top);
  for (const p of g.props) {
    if (!p.solid) continue;
    if (p.part.includes(':')) {
      box(p.x, p.y, 0, 0.25 * p.scale, 0.25 * p.scale, p.z - 1, p.z + 3);
      continue;
    }
    const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)];
    for (const q of kit!.parts[p.part]!.solids ?? []) {
      if (q.kind !== 'block') continue;
      const u = q.at[0] * p.stretch * p.scale;
      const v = q.at[2] * p.scale;
      const z = p.z + p.grade * u + q.at[1] * p.scale;
      const top = q.half[1] * p.scale;
      const [hu, hv] = [q.half[0] * p.stretch * p.scale, q.half[2] * p.scale];
      box(p.x + c * u + s * v, p.y + s * u - c * v, p.angle, hu, hv, z - top, z + top);
    }
  }
  for (const b of bridges)
    for (const q of bridgeSolids(b))
      if (q.cls === 'block' && !q.radius)
        box(q.x, q.y, q.angle, q.halfLength, q.halfWidth, q.base, q.top);
  // A street carries over water: a bridge, a ford, a quay. A bridge does by its deck alone.
  const paved = new Uint8Array(nx * ny);
  const onDeck = (x: number, y: number): boolean => bridges.some((b) => bridgeAt(b, x, y) !== null);
  plan.streets.forEach((s, k) => {
    const deck = g.streets[k]!.bridge;
    const r = g.streets[k]!.halfWidth + 1;
    for (let i = 0; i < s.points.length; i += 2) {
      const [x, y] = [s.points[i]!, s.points[i + 1]!];
      for (let v = -r; v <= r; v += CELL)
        for (let u = -r; u <= r; u += CELL) {
          const a = Math.round((x + u - x0) / CELL);
          const b = Math.round((y + v - y0) / CELL);
          if (deck && !onDeck(x + u, y + v)) continue;
          if (a >= 0 && b >= 0 && a < nx && b < ny) paved[b * nx + a] = 1;
        }
    }
  });
  const height = new Float32Array(nx * ny).fill(NaN);
  const zAt = (k: number): number => {
    if (Number.isNaN(height[k]!))
      height[k] = ground(x0 + (k % nx) * CELL, y0 + Math.floor(k / nx) * CELL);
    return height[k]!;
  };
  const seen = new Uint8Array(nx * ny);
  const queue: number[] = [];
  const cell = (x: number, y: number): number => {
    const [i, j] = [Math.round((x - x0) / CELL), Math.round((y - y0) / CELL)];
    return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i;
  };
  const enter = (k: number): void => {
    if (k < 0 || seen[k] || blocked[k]) return;
    seen[k] = 1;
    queue.push(k);
  };
  const first = plan.streets[0]!.points;
  for (let i = 0; i < first.length; i += 2) enter(cell(first[i]!, first[i + 1]!));
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q]!;
    const i = k % nx;
    const j = Math.floor(k / nx);
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      if (i + di < 0 || i + di >= nx || j + dj < 0 || j + dj >= ny) continue;
      const m = k + di + dj * nx;
      if (seen[m] || blocked[m] || Math.abs(zAt(m) - zAt(k)) > STEP) continue;
      if (!paved[m] && patchWater(patch, x0 + (i + di) * CELL, y0 + (j + dj) * CELL)) continue;
      enter(m);
    }
  }
  /** Doors on a floor on posts, come to by the stair, whose foot is judged below. */
  const over = (d: Door): boolean => {
    const b = builds[d.house]!;
    const q = b.stair ?? b.ladders?.[0];
    return !!q && q.foot[1] < -1.2 && q.landing[1] > -0.5;
  };
  const shut = g.doors.filter((d) => {
    if (over(d)) return false;
    for (const out of [0.6, 0.9, 1.2, 1.5, 1.8, 2.2])
      for (const side of [0, 0.35, -0.35]) {
        const k = cell(d.x + d.outX * out - d.outY * side, d.y + d.outY * out + d.outX * side);
        if (k >= 0 && seen[k]) return false;
      }
    return true;
  });

  let climbs = 0;
  let courts = 0;
  const lost: Climb[] = [];
  const closed: number[] = [];
  g.houses.forEach((h, k) => {
    const b = builds[k]!;
    const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
    /** Whether the flood came within `r` m of a place in the build frame. */
    const come = (u: number, v: number, r: number): boolean => {
      const [x, y] = [h.x + c * u + s * v, h.y + s * u - c * v];
      for (let dy = -r; dy <= r; dy += CELL)
        for (let dx = -r; dx <= r; dx += CELL) {
          const q = cell(x + dx, y + dy);
          if (q >= 0 && seen[q]) return true;
        }
      return false;
    };
    for (const [what, q] of [
      ...(b.stair ? [['stair', b.stair] as const] : []),
      ...(b.ladders ?? []).map((l) => ['ladder', l] as const),
    ]) {
      climbs++;
      // One that stands on a lower terrace is come to by the first.
      if (q.foot[1] > 1.6) continue;
      if (!come(q.foot[0], q.foot[2], 0.5))
        lost.push({
          what,
          house: k,
          x: h.x + c * q.foot[0] + s * q.foot[2],
          y: h.y + s * q.foot[0] - c * q.foot[2],
        });
    }
    if (!b.court) return;
    courts++;
    const m = Math.min(b.court.x1 - b.court.x0, b.court.z1 - b.court.z0) / 2;
    if (!come((b.court.x0 + b.court.x1) / 2, (b.court.z0 + b.court.z1) / 2, m)) closed.push(k);
  });

  // MAP=1 draws the ground round each shut door: # a box, . walked, a digit the height over the door.
  if (process.env.MAP)
    for (const d of shut) {
      const rows: string[] = [];
      for (let j = 10; j >= -10; j--) {
        let row = '';
        for (let i = -16; i <= 16; i++) {
          const k = cell(d.x + i * CELL, d.y + j * CELL);
          row +=
            !i && !j ? 'D' : blocked[k] ? '#' : seen[k] ? '.' : `${Math.round((zAt(k) - d.z) * 4)}`;
        }
        rows.push(row);
      }
      console.log(
        `door ${d.x.toFixed(1)}, ${d.y.toFixed(1)} out ${d.outX.toFixed(2)}, ${d.outY.toFixed(2)}\n${rows.join('\n')}`,
      );
    }

  const { nodes, links } = g.walk;
  const n = nodes.length / 3;
  let crossed = 0;
  const next: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < links.length; i += 2) {
    const [a, b] = [links[i]!, links[i + 1]!];
    next[a]!.push(b);
    next[b]!.push(a);
    const [ax, ay] = [nodes[3 * a]!, nodes[3 * a + 1]!];
    const [dx, dy] = [nodes[3 * b]! - ax, nodes[3 * b + 1]! - ay];
    // Up a stair to a floor on posts, over what stands on the ground.
    if (nodes[3 * a + 2]! - ground(ax, ay) > 1 || nodes[3 * b + 2]! - ground(ax + dx, ay + dy) > 1)
      continue;
    const m = Math.ceil(Math.hypot(dx, dy) / 0.3);
    // The body's middle; its breadth is the flood's to judge.
    let hit = 0;
    for (let q = 1; q < m; q++) {
      const k = cell(ax + (dx * q) / m, ay + (dy * q) / m);
      if (k >= 0 && blocked[k]) hit++;
    }
    if (hit > 1) {
      crossed++;
      if (process.env.LINKS)
        console.log(
          `  link ${ax.toFixed(1)}, ${ay.toFixed(1)} + ${dx.toFixed(1)}, ${dy.toFixed(1)}`,
        );
    }
  }
  const met = new Uint8Array(n);
  const stack = [0];
  met[0] = 1;
  while (stack.length)
    for (const k of next[stack.pop()!]!)
      if (!met[k]) {
        met[k] = 1;
        stack.push(k);
      }
  const apart: Door[] = [];
  for (const d of g.doors) {
    const [x, y] = [Math.fround(d.x + d.outX * 0.75), Math.fround(d.y + d.outY * 0.75)];
    for (let k = 0; k < n; k++)
      if (nodes[3 * k] === x && nodes[3 * k + 1] === y) {
        if (!met[k]) apart.push(d);
        break;
      }
  }
  return {
    climbs,
    lost,
    courts,
    closed,
    shut,
    crossed,
    joined: 1 - apart.length / Math.max(1, g.doors.length),
    apart,
  };
}
