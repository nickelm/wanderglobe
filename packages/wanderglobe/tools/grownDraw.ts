/**
 * Draws a grown settlement plan (P-065) from above on the CPU: the ground's shade and contours,
 * water, streets by surface, plots, benches and walls, and every house with its ridge, its front
 * and its state. `tools/grownPlans.preview.ts` writes the pictures.
 */
import { polyArea } from '../src/world/settlements/geom';
import type {
  GroundPatch,
  GrownPlan,
  House,
  Prop,
  PlaceKind,
} from '../src/world/settlements/grown/types';
import { footprint, footprintCorners } from '../src/world/settlements/grown/lines';
import { patchHeight, patchWater } from '../src/world/settlements/grown/groundPatch';
import { Canvas } from './cityDraw';
import { encodePng } from './png';

/** The window drawn: its middle and half width (m). */
export interface View {
  x: number;
  y: number;
  half: number;
}

/** A canvas over the plane, drawn at twice the size and halved, so that thin lines read. */
export class PlanSheet {
  private readonly c: Canvas;
  readonly s: number;
  constructor(
    readonly view: View,
    readonly size: number,
  ) {
    this.c = new Canvas(size * 2, size * 2);
    this.s = size / view.half;
  }
  px(x: number): number {
    return (x - this.view.x + this.view.half) * this.s;
  }
  py(y: number): number {
    return (this.view.half - (y - this.view.y)) * this.s;
  }
  private map(p: readonly number[]): number[] {
    return p.map((v, i) => (i % 2 ? this.py(v) : this.px(v)));
  }
  fill(p: readonly number[], color: number, alpha = 1): void {
    this.c.fill(this.map(p), color, alpha);
  }
  /** `width` in meters, at least `least` pixels. */
  line(p: readonly number[], width: number, color: number, least = 1): void {
    const q = this.map(p);
    const w = Math.max(least * 2, width * this.s);
    for (let i = 0; i + 3 < q.length; i += 2) {
      this.c.line(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!, w, color);
      if (i && w > 4) this.c.disk(q[i]!, q[i + 1]!, w / 2, color);
    }
  }
  outline(p: readonly number[], width: number, color: number, least = 1): void {
    this.line([...p, p[0]!, p[1]!], width, color, least);
  }
  disk(x: number, y: number, r: number, color: number): void {
    this.c.disk(this.px(x), this.py(y), Math.max(2, r * this.s), color);
  }

  ring(x: number, y: number, r: number, color: number): void {
    const p = Array.from({ length: 26 }, (_, i) =>
      i % 2 ? y + r * Math.sin((i >> 1) * 0.5236) : x + r * Math.cos((i >> 1) * 0.5236),
    );
    this.fill(p.slice(0, 24), color, 0.45);
    this.line(p, 0.2, color, 0.5);
  }

  /** The ground: tinted by shade, contours every `step` m, water blue. */
  ground(p: GroundPatch, step: number): void {
    const n = this.size * 2;
    const rgb = this.c.rgb;
    const m = 1 / this.s;
    let before = new Float32Array(n + 1);
    for (let j = 0; j < n; j++) {
      const y = this.view.y + this.view.half - (j + 0.5) * m;
      const row = new Float32Array(n + 1);
      for (let i = 0; i <= n; i++) {
        const x = this.view.x - this.view.half + (i + 0.5) * m;
        row[i] = patchHeight(p, x, y);
      }
      for (let i = 0; i < n; i++) {
        const x = this.view.x - this.view.half + (i + 0.5) * m;
        const o = (j * n + i) * 3;
        if (patchWater(p, x, y)) {
          rgb[o] = 106;
          rgb[o + 1] = 146;
          rgb[o + 2] = 176;
          continue;
        }
        const e = 5;
        const gx = (patchHeight(p, x + e, y) - patchHeight(p, x - e, y)) / (2 * e);
        const gy = (patchHeight(p, x, y + e) - patchHeight(p, x, y - e)) / (2 * e);
        const f = Math.max(
          0.55,
          Math.min(1.2, (1 + 1.1 * gx - 1.1 * gy) / Math.sqrt(1 + gx * gx + gy * gy)),
        );
        const k = Math.floor(row[i]! / step);
        const line =
          j > 0 && (Math.floor(row[i + 1]! / step) !== k || Math.floor(before[i]! / step) !== k);
        const d = line ? (k % 5 === 0 ? 0.74 : 0.88) : 1;
        rgb[o] = Math.min(255, 190 * f * d);
        rgb[o + 1] = Math.min(255, 201 * f * d);
        rgb[o + 2] = Math.min(255, 158 * f * d);
      }
      before = row;
    }
  }

  png(): Buffer {
    const n = this.size;
    const out = new Uint8Array(n * n * 3);
    const src = this.c.rgb;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 3; k++) {
          const a = (2 * j * 2 * n + 2 * i) * 3 + k;
          const b = a + 2 * n * 3;
          out[(j * n + i) * 3 + k] = (src[a]! + src[a + 3]! + src[b]! + src[b + 3]!) / 4;
        }
    return encodePng(n, n, out);
  }
}

const STREET: Record<string, number> = {
  cobble: 0x8d8a86,
  flags: 0xa39f98,
  dirt: 0xa88b63,
  grass: 0x9fae72,
  steps: 0xd9a441,
};
const PLOT: Record<string, number> = {
  house: 0xb9c28a,
  garden: 0x9dba6c,
  orchard: 0x7fa85a,
  yard: 0xcdb98f,
  burnt: 0x4a4038,
  green: 0x93bb62,
  market: 0xd3c7ab,
  quay: 0xbdb5a4,
};
const WALLS: Record<string, number> = {
  cottage: 0x9b5f3c,
  farmhouse: 0x86522f,
  barn: 0x6e4f34,
  shed: 0x7c6248,
  townhouse: 0xb06a45,
  workshop: 0x8a6f8f,
  shop: 0xc9853f,
  inn: 0xc23b2e,
  smithy: 0x3f4650,
  mill: 0x2f6f8f,
  shrine: 0xf3e7b0,
  hall: 0xd9a520,
  storehouse: 0x5f7f76,
  gatehouse: 0x555555,
};
const ERAS = [0x6b2f1f, 0xa8502c, 0xd08a3a, 0xc9b94c, 0x7fa650, 0x3f8f86, 0x4a6bb0, 0x7f4fa0];

/** The corners of a house's main mass and of its wing. */
export function houseCorners(h: House): number[][] {
  const c = Math.cos(h.angle);
  const s = Math.sin(h.angle);
  const rect = (u: number, v: number, hu: number, hv: number): number[] =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].flatMap(([i, j]) => {
      const a = u + i! * hu;
      const b = v + j! * hv;
      return [h.x + a * c - b * s, h.y + a * s + b * c];
    });
  const out = [rect(0, 0, h.halfLength, h.halfWidth)];
  if (h.wing) out.push(rect(h.wing.u, h.wing.v, h.wing.halfWidth, h.wing.halfLength));
  return out;
}

/** The window that holds the plan's houses, or a part of it round (x, y). */
export function viewOf(plan: GrownPlan, margin = 25): View {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const h of plan.grown.houses) {
    x0 = Math.min(x0, h.x);
    x1 = Math.max(x1, h.x);
    y0 = Math.min(y0, h.y);
    y1 = Math.max(y1, h.y);
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, half: Math.max(x1 - x0, y1 - y0) / 2 + margin };
}

/** What a prop covers, and its color, by the start of its part's name. */
const PROPS: [string, number, number, number][] = [
  ['fence-board', 2.4, 0.2, 0x5f3d20],
  ['fence', 2.4, 0.15, 0x9a7340],
  ['yard-wall', 2.4, 0.5, 0x777777],
  ['hedge', 2.4, 0.8, 0x2f6a25],
  ['garden-gate', 1.3, 0.3, 0xe04040],
  ['garden-bed', 2.4, 1.2, 0x7a5a30],
  ['market-stall', 3, 2.1, 0xd050a0],
  ['pier-bay', 2.4, 2.5, 0x8a6a40],
  ['rowboat', 1.4, 4, 0x503010],
  ['laundry', 4, 0.4, 0xffffff],
  ['well', 2.6, 2.2, 0x3050d0],
  ['lantern', 0.6, 0.6, 0xffe060],
  ['bench', 1.8, 0.45, 0xb08040],
  ['', 1.8, 1, 0x9a5a20],
];

function drawProp(d: PlanSheet, p: Prop): void {
  if (p.part.startsWith('tree:')) return d.ring(p.x, p.y, 5 * p.scale, 0x3f7a2c);
  if (p.part.startsWith('plant:')) return d.disk(p.x, p.y, 0.4 * p.scale, 0x6fae3a);
  const [, w, h, color] = PROPS.find(([id]) => p.part.startsWith(id))!;
  const u = 0.5 * w * p.stretch * p.scale;
  const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)];
  d.line([p.x - c * u, p.y - s * u, p.x + c * u, p.y + s * u], h, color, 0.6);
}

/** Draws a plan; `eras` colors plots and houses by when they came. */
/** What a settlement offers, a color to each kind of place (`PLACES=1` in grownPlans.preview.ts). */
export const PLACE_COLORS: Partial<Record<PlaceKind, number>> = {
  'notice board': 0xffffff,
  forge: 0xe03020,
  stall: 0xffa020,
  'practice yard': 0x2050e0,
  gate: 0x202020,
  shrine: 0xb040d0,
  bar: 0xffe030,
  'high seat': 0x20c0c0,
};

export function drawPlan(
  plan: GrownPlan,
  patch: GroundPatch,
  o: { view?: View; size?: number; eras?: boolean; places?: boolean } = {},
): Buffer {
  const d = new PlanSheet(o.view ?? viewOf(plan), o.size ?? 1200);
  const g = plan.grown;
  d.ground(patch, 2);
  for (const p of g.plots) {
    if (o.eras && !['green', 'market', 'quay'].includes(p.use))
      d.fill(p.polygon, ERAS[p.era % ERAS.length]!, 0.4);
    else d.fill(p.polygon, PLOT[p.use]!, 0.6);
    d.outline(p.polygon, 0.25, 0x7d7a55, 0.5);
  }
  if (!o.eras)
    for (const b of g.benches) {
      d.fill(b.ring, 0xe8d9a0, 0.45);
      d.outline(b.ring, 0.2, 0xa08a50, 0.5);
    }
  plan.streets.forEach((s, i) => {
    const q = g.streets[i]!;
    d.line(s.points, 2 * q.halfWidth, o.eras ? ERAS[q.era % ERAS.length]! : STREET[q.surface]!, 1);
  });
  for (const f of g.stairs) d.line([f.x0, f.y0, f.x1, f.y1], 0.5, 0x5a3010);
  for (const w of g.walls) d.line(w.points, 0.9, 0x5b4a6b, 1);
  for (const w of g.oldWalls ?? []) if (o.eras) d.outline(w.ring, 0.6, 0x903030);
  if (plan.wall) {
    const color = g.palisade ? 0x6a4a2a : 0x2e2c2a;
    for (const s of plan.wall.sections) d.line(s.points, plan.wall.thickness, color, 1);
    for (const t of plan.wall.towers) d.disk(t.x, t.y, t.size, color);
    for (const q of plan.wall.gates) {
      const c = Math.cos(q.angle);
      const s = Math.sin(q.angle);
      const at = (u: number, v: number): number[] => [q.x + u * c - v * s, q.y + u * s + v * c];
      const [a, b] = [q.halfLength, q.halfDepth];
      d.outline([...at(-a, -b), ...at(a, -b), ...at(a, b), ...at(-a, b)], 0.8, 0xc02020);
    }
  }
  for (const h of g.houses) {
    const color = o.eras ? ERAS[h.era % ERAS.length]! : WALLS[h.type]!;
    const boxes = houseCorners(h);
    for (const c of boxes) {
      d.fill(polyArea(c) > 0 ? c : c.slice().reverse(), color, h.state === 'ruined' ? 0.35 : 1);
      d.outline(c, 0.15, 0x3a2a1c, 0.5);
    }
    const c = boxes[0]!;
    // The ridge, and the front with its door.
    const mid = (i: number, j: number): number[] => [
      (c[i * 2]! + c[j * 2]!) / 2,
      (c[i * 2 + 1]! + c[j * 2 + 1]!) / 2,
    ];
    d.line(
      h.gableFront ? [...mid(0, 1), ...mid(2, 3)] : [...mid(1, 2), ...mid(3, 0)],
      0.2,
      0x2a1a10,
      0.5,
    );
    d.line(c.slice(0, 4), 0.5, 0xfff6d8, 0.7);
    if (h.pack) d.outline(c, 0.7, 0x1030c0, 1);
    if (h.state === 'scorched' || h.state === 'burnt') d.disk(h.x, h.y, 1.4, 0x101010);
    if (h.state === 'abandoned' || h.state === 'ruined') d.disk(h.x, h.y, 1.2, 0xe8e8e8);
    if (h.state === 'new') d.disk(h.x, h.y, 0.9, 0x60e060);
  }
  const works = g.harbor ?? g.piles;
  if (works) {
    for (const k of works.decks)
      d.fill(
        footprintCorners(footprint(k.x, k.y, k.angle, k.halfLength, k.halfWidth)),
        0x9b7b52,
        1,
      );
    for (const q of works.slopes) d.line([q.x0, q.y0, q.x1, q.y1], 2 * q.halfWidth, 0x5a3010);
    for (const b of works.boats) d.disk(b.x, b.y, 1.2 * b.scale, 0x3a2a1c);
    for (const c of works.cranes ?? []) d.disk(c.x, c.y, 1.4, 0xc02020);
  }
  for (const b of g.bridges ?? []) {
    d.line([b.x0, b.y0, b.x1, b.y1], 2 * b.halfWidth + 0.8, 0x3a2410);
    d.line([b.x0, b.y0, b.x1, b.y1], 2 * b.halfWidth, 0xc89a5e);
  }
  if (!o.eras) for (const p of g.props) drawProp(d, p);
  for (let i = 0; i < g.lanterns.length; i += 3)
    if (!o.eras) d.disk(g.lanterns[i]!, g.lanterns[i + 1]!, 0.3, 0xffd040);
  for (const l of plan.landmarks) if (l.building < 0) d.disk(l.x, l.y, 1.4, 0x2050c0);
  d.disk(g.founded.x, g.founded.y, 1.2, 0xd02020);
  if (o.places) {
    const r = 8 / d.s;
    // The shops and workshops of what the city is known for.
    for (const h of g.houses)
      if (g.specialty && h.trade === g.specialty) {
        d.disk(h.x, h.y, 1.25 * r, 0x101010);
        d.disk(h.x, h.y, 0.95 * r, 0x30c040);
      }
    for (const p of g.places) {
      const color = PLACE_COLORS[p.kind];
      if (color === undefined) continue;
      const small = p.kind === 'stall' ? 0.6 : 1;
      d.disk(p.x, p.y, 1.25 * small * r, 0x101010);
      d.disk(p.x, p.y, 0.95 * small * r, color);
    }
  }
  return d.png();
}
