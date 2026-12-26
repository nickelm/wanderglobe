/**
 * Before anyone builds, the net is tidied (P-065): a lane's end that nobody lives on is given
 * back to the land, and a lane nobody lives on at all goes.
 */
import { arcs, cut } from './lines';
import { boxOf, Land } from './net';
import type { Way } from './net';
import type { Town } from './town';

/** Length kept past the last front on a dead end (m). */
const TAIL = 3;

/** Cuts back dead ends and drops unused lanes, until nothing more falls away. */
export function tidyStreets(t: Town): void {
  for (let pass = 0; pass < 4; pass++) if (!sweep(t)) return;
}

function sweep(t: Town): boolean {
  const { ways, joints } = t.net;
  const drop = new Set<number>();
  let moved = false;
  for (const w of ways) {
    if (w.kind === 'ring' || w.kind === 'road' || w.kind === 'quay' || w.kind === 'track') continue;
    let used = 0;
    let fronts = 0;
    for (const l of t.lots)
      if (!l.gone && l.way === w.index) {
        used = Math.max(used, l.a1);
        fronts++;
      }
    let meets = 0;
    for (const j of joints) {
      if (j.i === w.index) used = Math.max(used, j.a);
      if (j.j === w.index) used = Math.max(used, j.b);
      if (j.i === w.index || j.j === w.index) meets++;
    }
    if (!fronts && meets < 2) {
      drop.add(w.index);
      continue;
    }
    if (w.meets[1] || used + TAIL + 5 > w.length) continue;
    shorten(t, w, used + TAIL);
    moved = true;
  }
  if (drop.size) removeWays(t, drop);
  return moved || drop.size > 0;
}

/** Ends a way `length` m from its start. */
export function shorten(t: Town, w: Way, length: number): void {
  t.net.release(w);
  w.points = cut(w.points, w.arc, 0, length);
  w.arc = arcs(w.points);
  w.length = w.arc[w.arc.length - 1]!;
  w.box = boxOf(w.points);
  for (const s of w.sides) s.mouths = s.mouths.filter((m) => m.a < w.length);
  t.net.paintLine(w.points, w.halfWidth + 0.35 * t.net.cell, Land.Street, w.index);
}

/** Takes ways and their lots out of the net and numbers the rest anew. */
export function removeWays(t: Town, drop: ReadonlySet<number>): void {
  const net = t.net;
  for (const k of drop) net.release(net.ways[k]!);
  const to = new Map<number, number>();
  const kept = net.ways.filter((w) => !drop.has(w.index));
  kept.forEach((w, k) => to.set(w.index, k));
  for (const w of kept) w.index = to.get(w.index)!;
  net.ways.length = 0;
  net.ways.push(...kept);
  const joints = net.joints.filter((j) => to.has(j.i) && to.has(j.j));
  for (const j of joints) {
    j.i = to.get(j.i)!;
    j.j = to.get(j.j)!;
  }
  net.joints.length = 0;
  net.joints.push(...joints);
  for (const l of t.lots) {
    const k = to.get(l.way);
    if (k === undefined) l.gone = true;
    else l.way = k;
  }
  if (t.square) t.square.way = to.get(t.square.way)!;
  for (let k = 0; k < net.who.length; k++)
    if (net.land[k] === Land.Street) net.who[k] = to.get(net.who[k]!) ?? -1;
}
