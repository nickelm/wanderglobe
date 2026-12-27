/**
 * A port's harbor (WP-2.201): the wharf along its quay, the jetties with the boats moored at them,
 * steps down into the water and the cranes, laid with the decks that villages on piles stand on
 * (`structures/piles.ts`). The bed is read and never changed (D-124).
 */
import * as exact from '../../../../core/exact';
import { rng } from '../../../../core/rng';
import type { Rng } from '../../../../core/rng';
import { Decking, PILES } from '../../../structures/piles';
import type { Deck } from '../../../structures/piles';
import { footprint, footprintsMeet } from '../lines';
import type { Footprint } from '../lines';
import type { Town } from '../town';
import type { GroundPatch, Harbor, Jetty, Prop } from '../types';
import { depthsOf, jettiesFor, longestFor, onQuay } from './site';
import type { HarborPlace, QuayPiece } from './site';

const WORKS = {
  /** A rowing boat's draught, half its length and half its beam (m), as the kit has it. */
  draught: 0.22,
  boat: [2, 0.76],
  /** Boats lie this far from the deck they are moored at (m). */
  moor: 0.35,
  /** Decks and boats of two jetties keep this far apart (m). */
  apart: 9,
  /** Steps reach this far under low water, so that a swimmer gets a foot on them (m). */
  under: 1.35,
  /** A crane's jib from its post, and its room on the wharf (m). */
  crane: { reach: 4.6, room: 1.5 },
};

/** How large a boat is against the kit's: a rowing boat, or a fishing boat with a mast. */
const SMACK = 1.9;

type Height = (x: number, y: number) => number;

/** The works of a grown town's harbor, over the ground as it is once the streets are laid. */
export function harborOf(t: Town, at: HarborPlace, ground: Height): Harbor | null {
  const patch: GroundPatch = t.ground.patch;
  const w = (patch.nx - 1) * patch.cell;
  const h = (patch.ny - 1) * patch.cell;
  const held = (x: number, y: number): boolean =>
    x > patch.x0 && y > patch.y0 && x < patch.x0 + w && y < patch.y0 + h;
  const r = rng(t.ground.seed, 'settlements/grown/harbor').fork(t.input.key);
  return layHarborWorks(at, t.peak, ground, held, r);
}

/** Lays a harbor's works; `null` where not one jetty finds water. */
export function layHarborWorks(
  at: HarborPlace,
  people: number,
  bed: Height,
  held: (x: number, y: number) => boolean,
  r: Rng,
): Harbor | null {
  const { water, top } = at;
  const d = new Decking(bed, top);
  const wharf = (p: QuayPiece, a0: number, a1: number): Deck => {
    const l = exact.hypot(p.x1 - p.x0, p.y1 - p.y0);
    const [tx, ty] = [(p.x1 - p.x0) / l, (p.y1 - p.y0) / l];
    const m = 0.5 * (p.inner + p.outer);
    return d.between(
      'walk',
      p.x0 + tx * a0 + p.nx * m,
      p.y0 + ty * a0 + p.ny * m,
      p.x0 + tx * a1 + p.nx * m,
      p.y0 + ty * a1 + p.ny * m,
      0.5 * (p.outer - p.inner),
    );
  };
  at.pieces.forEach((p, i) => {
    wharf(p, 0, exact.hypot(p.x1 - p.x0, p.y1 - p.y0));
    const q = at.pieces[i + 1];
    if (!q) return;
    // The wedge that a bend leaves open on the water's side.
    const [mx, my] = [p.nx + q.nx, p.ny + q.ny];
    const l = exact.hypot(mx, my);
    const [nx, ny] = [mx / l, my / l];
    const half = Math.sqrt(Math.max(0, 0.5 * (1 - (p.nx * q.nx + p.ny * q.ny))));
    const outer = Math.min(p.outer, q.outer) - 0.1;
    const inner = Math.max(p.inner, q.inner) + 0.3;
    if (half < 0.01 || outer - inner < 1) return;
    const m = 0.5 * (inner + outer);
    d.deck(
      'bend',
      p.x1 + nx * m,
      p.y1 + ny * m,
      exact.atan2(ny, nx) - Math.PI / 2,
      half * outer + 0.5,
      0.5 * (outer - inner),
      false,
    );
  });

  // ---- Jetties, evenly along the quay ----
  const longest = longestFor(people);
  const half = people < 500 ? 1.1 : people < 3000 ? 1.4 : 1.7;
  const jetties: Jetty[] = [];
  const taken: Footprint[] = [];
  const reach = half + 2 * WORKS.boat[1]! * SMACK + WORKS.moor;
  const jettyAt = (a: number, want: number): boolean => {
    const o = onQuay(at, a);
    const p = o.piece;
    if (o.along < half + 0.6 || o.left < half + 0.6) return false;
    const point = (e: number): [number, number] => [o.x + p.nx * e, o.y + p.ny * e];
    let deep = 0;
    let far = 0;
    for (let e = p.outer + 1; e <= p.outer + longest; e += 1) {
      const [x, y] = point(e);
      if (!held(x, y)) break;
      const h = bed(x, y);
      // Land again: a jetty never crosses a spit.
      if (h > water.high - 0.05 && e > p.outer + 3) break;
      far = e;
      if (h <= want) {
        deep = e;
        break;
      }
    }
    if (!deep) return false;
    const end = Math.max(p.outer + 9, Math.min(deep + (people < 500 ? 5 : 9), far + 14));
    const e = Math.min(end, p.outer + longest);
    for (let k = p.outer + 1; k <= e + 2; k += 1.5)
      if (!held(...point(k)) || (k > p.outer + 4 && bed(...point(k)) > water.high)) return false;
    const [x0, y0] = point(p.outer - 0.6);
    const [x1, y1] = point(e);
    const f = footprint(
      0.5 * (x0 + x1),
      0.5 * (y0 + y1),
      exact.atan2(p.ny, p.nx),
      0.5 * (e - p.outer) + 2,
      reach,
    );
    if (taken.some((q) => footprintsMeet(f, q, WORKS.apart - 6))) return false;
    // No jetty runs back over the wharf round a bend.
    if (d.work.decks.some((w) => w.kind !== 'gangway' && meetsAway(w, f, p))) return false;
    taken.push(f);
    d.between('gangway', x0, y0, x1, y1, half);
    jetties.push({ x0, y0, x1, y1, halfWidth: half });
    return true;
  };
  const n = Math.min(jettiesFor(people), Math.max(1, Math.floor(at.length / 21)));
  for (const want of depthsOf(water)) {
    if (jetties.length) break;
    for (let k = 0; k < n; k++) {
      const mid = ((k + 0.5) * at.length) / n;
      const slack = (0.42 * at.length) / n;
      const first = n > 1 || people >= 500 ? r.range(-0.12, 0.12) * slack : 0;
      for (const off of [first, 4, -4, 8, -8, 12, -12, 17, -17, 22, -22])
        if (Math.abs(off) <= Math.max(1, slack) && jettyAt(mid + off, want)) break;
    }
  }
  if (!jetties.length) return null;

  // ---- Heads, steps and boats ----
  // Where the flats fall dry the boats lie on them, all from about the same tide on.
  let bottom = Infinity;
  for (const j of jetties)
    for (const u of [0.7, 0.85, 1])
      bottom = Math.min(bottom, bed(j.x0 + (j.x1 - j.x0) * u, j.y0 + (j.y1 - j.y0) * u));
  const rest = Math.max(water.low, bottom + WORKS.draught + 0.25);
  const boats: Prop[] = [];
  const berths: Footprint[] = [];
  jetties.forEach((j, k) => {
    const l = exact.hypot(j.x1 - j.x0, j.y1 - j.y0);
    const [nx, ny] = [(j.x1 - j.x0) / l, (j.y1 - j.y0) / l];
    const [sx, sy] = [-ny, nx];
    const angle = exact.atan2(ny, nx);
    const side = k % 2 ? 1 : -1;
    const lowest = water.low - WORKS.under;
    const at2 = (u: number, v: number): [number, number] => [
      j.x0 + nx * u + sx * v,
      j.y0 + ny * u + sy * v,
    ];
    let clear: number;
    if (people >= 900) {
      // A head across the end, its steps down at one side.
      const [hu, hv] = [1.6, half + 2.2];
      const head = d.deck('landing', ...at2(l - 0.3, 0), angle, hu, hv);
      d.steps(head, ...at2(l - 0.3, side * hv), sx * side, sy * side, lowest);
      clear = l - 4.4;
    } else {
      const deck = d.work.decks.find((q) => q.kind === 'gangway' && onDeck(q, ...at2(l / 2, 0)))!;
      d.steps(deck, ...at2(l - 1.4, side * half), sx * side, sy * side, lowest);
      clear = l - 2.6;
    }
    // Boats alongside, where they float at the lowest water.
    for (const v of [side, -side]) {
      let u = clear - (v === side || people >= 900 ? 0 : -2);
      while (u > 5) {
        const big = people >= 900 && rest <= water.low && r.nextFloat() < 0.3;
        const scale = big ? SMACK : r.range(0.95, 1.12);
        const [bl, bw] = [WORKS.boat[0]! * scale, WORKS.boat[1]! * scale];
        const mid = u - bl;
        const [x, y] = at2(mid, v * (half + WORKS.moor + bw));
        const draught = WORKS.draught * scale;
        const f = footprint(x, y, angle, bl + 0.2, bw + 0.1);
        const floats = [-1, 0, 1].every((q) =>
          [-1, 1].every(
            (w) =>
              held(...at2(mid + q * bl, v * (half + WORKS.moor + bw * (1 + w)))) &&
              bed(...at2(mid + q * bl, v * (half + WORKS.moor + bw * (1 + w)))) <
                rest - draught - (rest > water.low ? 0 : 0.12),
          ),
        );
        u -= 2 * bl + r.range(0.8, 2.4);
        if (mid - bl < 1.5 || !floats) continue;
        if (berths.some((q) => footprintsMeet(f, q, 0.4))) continue;
        // Some berths are empty, once every jetty can have a few boats.
        if (r.nextFloat() < 0.32 && boats.length >= 2 * jetties.length) continue;
        berths.push(f);
        // The kit's boat lies along its z: south at angle 0.
        const turn = r.nextFloat() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
        boats.push({
          part: 'rowboat',
          x,
          y,
          z: -draught,
          angle: angle + turn + r.range(-0.04, 0.04),
          stretch: 1,
          scale,
          grade: 0,
          seed: r.nextUint32(),
          solid: true,
        });
      }
    }
  });

  // One tide moves them all, so they settle at the height of the bed under them: a hand deep in it
  // here and there, and none over it.
  const dries = rest > water.low && boats.length > 0;
  const lie = dries
    ? Math.max(
        water.low,
        boats.reduce((n, b) => n + bed(b.x, b.y), 0) / boats.length + WORKS.draught - 0.04,
      )
    : water.low;

  // ---- The wharf's own steps and cranes ----
  const onWharf = (a: number, hw: number): ReturnType<typeof onQuay> | null => {
    const o = onQuay(at, a);
    if (o.along < hw + 0.6 || o.left < hw + 0.6) return null;
    const [x, y] = [o.x + o.piece.nx * o.piece.outer, o.y + o.piece.ny * o.piece.outer];
    if (jetties.some((j) => exact.hypot(j.x0 - x, j.y0 - y) < hw + j.halfWidth + 1.2)) return null;
    return o;
  };
  const used: number[] = [];
  const free = (hw: number, from: number): ReturnType<typeof onQuay> | null => {
    for (let q = 0; q < at.length; q += 1.5)
      for (const a of [from + q, from - q]) {
        if (a < 0 || a > at.length || used.some((b) => Math.abs(a - b) < 2 + 2 * hw)) continue;
        const o = onWharf(a, hw);
        if (!o) continue;
        used.push(a);
        return o;
      }
    return null;
  };
  for (let k = 0; k < Math.max(1, Math.round(at.length / 70)); k++) {
    if (at.length < 18) break;
    const o = free(1.1, at.length * ((k + 0.25) / Math.max(1, Math.round(at.length / 70))));
    if (!o) break;
    const p = o.piece;
    const [x, y] = [o.x + p.nx * p.outer, o.y + p.ny * p.outer];
    const deck = d.work.decks.find((q) => q.kind === 'walk' && onDeck(q, x - p.nx, y - p.ny));
    if (deck) d.steps(deck, x, y, p.nx, p.ny, water.low - WORKS.under);
  }
  const cranes: NonNullable<Harbor['cranes']> = [];
  const hoists = people < 1000 ? 0 : people < 9000 ? 1 : people < 30_000 ? 2 : 3;
  for (let k = 0; k < hoists; k++) {
    const o = free(WORKS.crane.room + 0.4, at.length * ((k + 0.5) / hoists));
    if (!o) break;
    const p = o.piece;
    const e = p.outer - WORKS.crane.room - 0.5;
    if (e - p.inner < WORKS.crane.room + 0.8) continue;
    cranes.push({
      x: o.x + p.nx * e,
      y: o.y + p.ny * e,
      z: top,
      angle: exact.atan2(p.ny, p.nx),
    });
  }
  return {
    ...d.work,
    ...(cranes.length ? { cranes } : {}),
    level: water.level,
    highWater: water.high,
    lowWater: water.low,
    top,
    ...(lie > water.low ? { rest: lie } : {}),
    boats,
    quay: at.line,
    wharf: at.pieces.flatMap((p) => [
      p.x0 + p.nx * (p.inner + 1),
      p.y0 + p.ny * (p.inner + 1),
      p.x1 + p.nx * (p.inner + 1),
      p.y1 + p.ny * (p.inner + 1),
    ]),
    jetties,
  };
}

function onDeck(d: Deck, x: number, y: number): boolean {
  const [c, s] = [exact.cos(d.angle), exact.sin(d.angle)];
  const u = (x - d.x) * c + (y - d.y) * s;
  const v = -(x - d.x) * s + (y - d.y) * c;
  return Math.abs(u) <= d.halfLength && Math.abs(v) <= d.halfWidth;
}

/** Whether a deck of the wharf other than the jetty's own lies in its water. */
function meetsAway(w: Deck, f: Footprint, p: QuayPiece): boolean {
  const out = 3 + PILES.inset;
  const g: Footprint = { ...f, x: f.x + p.nx * out, y: f.y + p.ny * out, hu: f.hu - out };
  return footprintsMeet(footprint(w.x, w.y, w.angle, w.halfLength, w.halfWidth), g, 0);
}
