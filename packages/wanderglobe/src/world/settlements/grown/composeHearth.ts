/**
 * What a house of low walls under a great roof has of its own (WP-2.250): an entry that breaks the
 * eaves, openings in the ridge for the smoke, posts that lean on its long walls, boards that cross
 * over its gables, and a wide door in a gable end for the cattle.
 */
import * as exact from '../../../core/exact';
import { facing, onRun, runOf, UP, type Draft, type Run } from './composeDraft';
import { onSlope, spansOf, type Roofs } from './composeRoof';
import { partSolids, ramp, steps, type Features } from './composeFeatures';
import { free, standing, type MainDoor, type WallPiece, type Walls } from './composeWalls';
import { FAR, NEAR, type V3 } from './composeTypes';
import type { Mass, Side } from './grammarMasses';
import { smokePlaces } from './interiorHall';
import { cross, quatOfAxes } from './warp';

/** The gable ends of a mass, the low one first. */
const endsOf = (m: Mass): [Side, Side] => (m.ridge === 'x' ? ['left', 'right'] : ['back', 'front']);

/** The height (m) a door `width` m wide may take in a wall: under a gable up to its roof. */
export function headroom(d: Draft, p: WallPiece, width: number): number {
  const story = p.level.h - 0.02;
  // Walls as high as a man keep their doors under the wall head, as they always have.
  if (d.rule.ground >= 1.9 || !endsOf(p.mass).includes(p.run.side)) return story;
  return Math.max(
    story,
    p.mass.eaves + (p.run.length / 2 - width / 2) * exact.tan(p.mass.pitch) - 0.3,
  );
}

/** How far before the wall the main door stands (m): on its entry's face. */
export function entryDepth(d: Draft): number {
  if (!d.rule.entry || !standing(d)) return 0;
  const { info } = d.part(d.rule.entry);
  return info.anchors.door?.[2] ?? info.size[2] / 2;
}

/** The gabled box round the main door, on a stone foot, and the steps up to it. */
export function entry(d: Draft, door: MainDoor, f: Features): void {
  const id = d.rule.entry!;
  const { info } = d.part(id);
  const { run } = door.piece;
  const deep = entryDepth(d);
  const ground = door.anchor.ground;
  const r = d.rng.fork('entry');
  const k = d.onWall(id, run, door.s, 0, {}, r);
  partSolids(d, k, 'entry');
  farEntry(d, run, door.s, info);
  // A flagstone runs out under the gable's drip.
  const wide = info.size[0] * 0.8;
  const out = deep + 0.42;
  const base = ground - 0.5;
  const half = (along: number, up: number, off: number): V3 => [
    Math.abs(run.ax[0]) * along + Math.abs(run.out[0]) * off,
    up,
    Math.abs(run.ax[2]) * along + Math.abs(run.out[2]) * off,
  ];
  d.box(
    'deck',
    'stone',
    onRun(run, door.s, (base - 0.01) / 2, out / 2),
    half(wide / 2, (-0.01 - base) / 2, out / 2),
    { chamfer: 0.05 },
  );
  d.solid('deck', 'step', run, door.s - wide / 2, door.s + wide / 2, 0, out, base, 0);
  steps(d, run, door.s, Math.max(door.width + 0.5, 1.4), out, ground);
  for (const [name, at] of Object.entries(info.anchors))
    if (name.startsWith('lamp')) f.lamps.push({ part: k, at });
}

/** The entry from afar: a front, two sides and two slopes, on which its door is drawn flat. */
function farEntry(d: Draft, run: Run, s: number, info: { size: readonly number[] }): void {
  const [w, h, l] = info.size as [number, number, number];
  const half = w * 0.39;
  const out = entryDepth(d) - 0.02;
  const back = out - l * 0.75;
  const [eave, top] = [h * 0.6, h * 0.86];
  const p = (a: number, y: number, off: number) => onRun(run, s + a, y, off);
  const o = { cut: 0, lods: FAR };
  d.face(
    [...p(-half, 0, out), ...p(half, 0, out), ...p(half, eave, out), ...p(-half, eave, out)],
    'board',
    o,
  );
  d.face([...p(-half, eave, out), ...p(half, eave, out), ...p(0, top, out)], 'board', o);
  d.face(
    [...p(half, 0, out), ...p(half, 0, 0), ...p(half, eave, 0), ...p(half, eave, out)],
    'board',
    o,
  );
  d.face(
    [...p(-half, 0, 0), ...p(-half, 0, out), ...p(-half, eave, out), ...p(-half, eave, 0)],
    'board',
    o,
  );
  const [e, y, f] = [half * 1.3, eave - (top - eave) * 0.3, out + 0.3];
  d.face([...p(e, y, f), ...p(e, y, back), ...p(0, top, back), ...p(0, top, f)], 'shingle', {
    ...o,
    both: true,
  });
  d.face([...p(-e, y, back), ...p(-e, y, f), ...p(0, top, f), ...p(0, top, back)], 'shingle', {
    ...o,
    both: true,
  });
}

/** Openings in the ridge where the smoke of the hearths goes out, over the middle of the house. */
export function vents(d: Draft, f: Features, door: MainDoor | null = null): void {
  const { main } = d.shape;
  if (!d.rule.vents || !standing(d) || main.pitch < 0.05) return;
  const r = d.rng.fork('vents');
  const [lo, hi] = d.rule.vents;
  const n = lo + r.int(hi - lo + 1);
  const { info } = d.part('smoke-hood');
  const { a0, a1, mid, half } = spansOf(main);
  const along: V3 = main.ridge === 'x' ? [1, 0, 0] : [0, 0, 1];
  const turned = quatOfAxes(along, UP, cross(along, UP));
  // A small house has a small one.
  const size = Math.max(0.7, Math.min(1.15, half / 3.2));
  const lit = d.house.state !== 'abandoned';
  // Over a room's hearth, where one sees both.
  const over = door ? smokePlaces(d, door.anchor.at[0], n) : null;
  for (let i = 0; i < n; i++) {
    const share = n === 1 ? 0.5 + r.range(-0.08, 0.08) : (i + 1) / (n + 1) + r.range(-0.04, 0.04);
    const a = over?.[i] ?? a0 + (a1 - a0) * share;
    const y = main.top + 0.16;
    const at: V3 = main.ridge === 'x' ? [a, y, mid] : [mid, y, a];
    const k = d.put('smoke-hood', at, turned, [size, size, size], r);
    const far = main.ridge === 'x' ? [0.8, 0.35, 0.5] : [0.5, 0.35, 0.8];
    d.box(
      'smoke hood',
      'board',
      [at[0], at[1] + 0.55 * size, at[2]],
      far.map((v) => v * size) as V3,
      {
        lods: FAR,
      },
    );
    if (lit) f.smokes.push({ part: k, at: info.anchors.smoke ?? [0, info.size[1] / 2, 0] });
  }
}

/** Posts outside the long walls, one at each joint of the wall, that lean in under the eaves. */
export function rakingPosts(d: Draft, w: Walls): void {
  if (!d.rule.extras.includes('raking posts') || !standing(d)) return;
  const r = d.rng.fork('raking posts');
  const { main, drop, front } = d.shape;
  const { info } = d.part('post-raking');
  for (const p of w.pieces) {
    if (p.story > 0 || p.mass !== main || p.blank || endsOf(main).includes(p.run.side)) continue;
    const foot = p.run.side === 'front' ? front : drop;
    // Over falling ground they would stand on stilts.
    if (foot > 1.1) continue;
    const high = main.levels[0]!.h + foot;
    const deep = Math.min(1.35, 0.55 + 0.25 * high);
    // Along a tall front they would stand before windows and banners: there, at its corners alone.
    const joints = high > 3 && p.run.side === 'front' ? [] : p.bays.slice(1);
    const spots = [0.35, ...joints.map((b) => b.at - b.width / 2), p.run.length - 0.35];
    for (const s of spots) {
      if (!free(p, s - 0.2, s + 0.2)) continue;
      const k = d.onWall(
        'post-raking',
        p.run,
        s,
        -foot,
        { height: high - 0.1, depth: deep * (info.size[2] / 0.95) },
        r,
        { lods: NEAR | 2 },
      );
      partSolids(d, k, 'post');
    }
  }
}

/** The gable end the cattle live at: the one farther from the main door. */
export function byreSide(d: Draft, door: MainDoor | null): Side | null {
  const { main, drop, leanTo } = d.shape;
  if (!d.rule.extras.includes('byre door') || drop > 1.1 || !standing(d)) return null;
  const [lo, hi] = endsOf(main);
  const at = door ? door.anchor.at[main.ridge === 'x' ? 0 : 2] : 0;
  const far = at > spansOf(main).a0 + (spansOf(main).a1 - spansOf(main).a0) / 2 ? lo : hi;
  const near = far === lo ? hi : lo;
  for (const side of [far, near])
    if (main.sides[side] === 'free' && leanTo?.side !== side && side !== door?.piece.run.side)
      return side;
  return null;
}

/** The byre's wide door in the middle of its gable, with a ramp for the cattle. */
export function byreDoor(d: Draft, w: Walls, f: Features): void {
  const side = byreSide(d, w.door);
  if (!side) return;
  const r = d.rng.fork('byre');
  const run = runOf(d.shape.main.levels[0]!, side);
  const p = w.pieces.find((q) => q.story === 0 && q.mass === d.shape.main && q.run.side === side)!;
  const { info } = d.part('door-barn');
  const s = run.length / 2;
  const k = Math.min(1, headroom(d, p, info.size[0]) / info.size[1]);
  p.taken.push([s - info.size[0] / 2 - 0.1, s + info.size[0] / 2 + 0.1]);
  const part = d.put('door-barn', onRun(run, s, 0, 0.02), facing(run.out), [1, k, 1], r, {
    about: [0, info.size[1] / 2, 0],
  });
  const [ow, oh] = info.opening ?? [info.size[0] * 0.8, info.size[1] * 0.9];
  const front = Math.min(d.shape.drop, Math.max(d.shape.front, d.shape.drop * 0.6));
  f.doors.push({
    at: onRun(run, s, 0),
    out: run.out,
    width: ow,
    height: oh * k,
    main: false,
    ground: -front,
    open: false,
    part,
  });
  ramp(d, run, s, info.size[0], front);
}

/** Boards up the free gables' edges that pass each other over the ridge. */
export function gableBoards(d: Draft, roofs: Roofs): void {
  const { barge } = d.shape.roof.rule;
  if (!barge || !standing(d)) return;
  const r = d.rng.fork('gable boards');
  const board = d.part(barge.board).info.size;
  const { rule } = d.shape.roof;
  const roll = d.part(rule.parts?.verge ?? 'thatch-verge').info.max[0];
  for (const s of roofs.slopes) {
    const m = s.mass;
    // The one slope's boards stand before the other's, so that they cross.
    const second = s.out[0] + s.out[2] < 0 ? board[0] + 0.015 : 0;
    const grow = Math.max(0.55, Math.min(1.45, spansOf(m).half / 2.8));
    const foot = -(rule.eaves / exact.cos(s.pitch)) * 0.92;
    endsOf(m).forEach((side, i) => {
      if (m.sides[side] !== 'free' || m.hips[i as 0 | 1] !== null) return;
      const way = i === 0 ? -1 : 1;
      const a = (i === 0 ? s.from : s.to) + way * (roll + board[0] / 2 + 0.01 + second);
      const n = Math.max(1, Math.round((s.length - foot) / 1.5));
      const step = (s.length - foot) / n;
      for (let k = 0; k < n; k++)
        d.put(barge.board, onSlope(s, a, foot + k * step), s.turn, [1, 1, step / board[2]], r);
      d.put(barge.horn, onSlope(s, a, s.length), s.turn, [1, 1, grow], r);
    });
  }
}
