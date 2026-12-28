/**
 * What the flat roofs of a massive house carry and what its court holds (P-069, WP-2.209):
 * terraces with parapets and the stair up to one, domes, the ends of the roof's poles, the
 * court's wall, gate, floor and shade. Whatever a body meets of it leaves its collision boxes in
 * `Draft.outside`, at the sizes drawn; a terrace's floor is the top of its block (`solids.ts`).
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { FAR, skirtOf, type V3 } from './composeTypes';
import { baysOf, facing, onRun, OUT, runOf, type Draft, type Run } from './composeDraft';
import { partSolids, steps, type Features } from './composeFeatures';
import {
  clearOnRoof,
  covered,
  ladderGaps,
  ladderReach,
  mark,
  setLadder,
  upperLadders,
  yardLadder,
} from './composeLadders';
import {
  cornerTurn,
  free,
  hole,
  skirt,
  slotOf,
  standing,
  type MainDoor,
  type WallPiece,
  type Walls,
} from './composeWalls';
import {
  bareCorner,
  bareStretches,
  COURT_LINE,
  COURT_THICK,
  domeHeight,
  LADDER,
  STAIR,
  type Court,
} from './grammarCourts';
import { massesOf, rectOf, SIDES, type Mass, type Rect, type Side } from './grammarMasses';
import { UPRIGHT } from './warp';

/** How far under the wall heads the poles come through (m). */
const POLES = 0.42;

/** Everything over the walls and in the court. Returns the gate, the way in from the street. */
export function composeTerraces(d: Draft, w: Walls, f: Features): MainDoor | null {
  const { court } = d.shape;
  const used: Rect[] = [];
  if (w.door) used.push(before(w.door.piece.run, w.door.s, 0.8, 1.6));
  outsideStair(d, w, used);
  yardLadder(d, w, used);
  const gate = court ? courtOf(d, court, w, f, used) : null;
  const all = massesOf(d.shape);
  if (d.stair) mark(d, all, d.stair.terrace, 0.7);
  for (const q of d.shape.domes) d.onRoof.push({ mass: q.mass, x: q.x, z: q.z, r: q.radius });
  upperLadders(d, w);
  roofs(d);
  domes(d);
  poles(d, w);
  vents(d, f);
  roofGear(d);
  return gate;
}

/** The ground before a stretch of wall: `half` to each side of `s`, `deep` out (m). */
function before(run: Run, s: number, half: number, deep: number): Rect {
  const a = onRun(run, s - half, 0);
  const b = onRun(run, s + half, 0, deep);
  return {
    x0: Math.min(a[0], b[0]),
    x1: Math.max(a[0], b[0]),
    z0: Math.min(a[2], b[2]),
    z1: Math.max(a[2], b[2]),
  };
}

const meets = (a: Rect, b: Rect): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

// ---- The stair ----

function outsideStair(d: Draft, w: Walls, used: Rect[]): void {
  const s = d.shape.stair;
  if (!s) return;
  const all = massesOf(d.shape);
  const m = all[s.mass]!;
  // The wall behind it may be two blocks' in one line.
  const r = rectOf(m);
  const line: Rect = {
    ...r,
    ...(s.side === 'left' || s.side === 'right' ? { z0: -1e3, z1: 1e3 } : { x0: -1e3, x1: 1e3 }),
  };
  const run = runOf(line, s.side);
  const along = (c: number) =>
    run.ax[0] !== 0 ? (c - run.x) * run.ax[0] : (c - run.z) * run.ax[2];
  const foot = along(s.foot);
  const head = along(s.head);
  const way = Math.sign(head - foot);
  const rise = (s.y1 - s.y0) / s.risers;
  const low = s.y0 - skirtOf(d.house);
  const out = STAIR.width;
  // Bays behind it have no window: their middles would look into the steps.
  for (const p of w.pieces)
    if (p.run.side === s.side && p.story === 0 && Math.abs(faceOf(p.run) - faceOf(run)) < 0.02) {
      const a = alongOf(p.run, onRun(run, foot, 0));
      const b = alongOf(p.run, onRun(run, head, 0));
      p.taken.push([Math.min(a, b), Math.max(a, b)]);
    }
  used.push(before(run, (foot + head) / 2, Math.abs(head - foot) / 2, out + 0.1));
  used.push(before(run, foot - way * 0.6, 0.6, out + 0.3));
  const slot = 'plaster' as const;
  const quad = (q: V3[], shade: number, lods?: number) =>
    d.face((way > 0 ? q : [...q].reverse()).flat(), slot, {
      cut: 0,
      shade,
      ...(lods ? { lods } : {}),
    });
  // Its front as one plane, step by step, each arris a little worn.
  const e = 0.045;
  for (let i = 1; i <= s.risers; i++) {
    const top = s.y0 + i * rise;
    const a = foot + way * (i - 1) * STAIR.tread;
    const b = i === s.risers ? head : a + way * STAIR.tread;
    const p = (at: number, y: number, off: number) => onRun(run, at, y, off);
    quad([p(a, low, out), p(b, low, out), p(b, top, out), p(a, top - e, out)], 0.95);
    quad(
      [
        p(a, top - rise - 0.01, 0),
        p(a, top - rise - 0.01, out),
        p(a, top - e, out),
        p(a, top - e, 0),
      ],
      0.82,
    );
    quad(
      [p(a, top - e, 0), p(a, top - e, out), p(a + way * e, top, out), p(a + way * e, top, 0)],
      1.08,
    );
    quad([p(a + way * e, top, 0), p(a + way * e, top, out), p(b, top, out), p(b, top, 0)], 1.02);
    d.solid('stair', 'step', run, Math.min(a, b), Math.max(a, b), -0.02, out, low, top);
  }
  const p = (at: number, y: number, off: number) => onRun(run, at, y, off);
  // The landing's far end, and the whole of it from afar.
  quad([p(head, low, out), p(head, low, 0), p(head, s.y1, 0), p(head, s.y1, out)], 0.88);
  const flat = head - way * STAIR.landing;
  quad([p(foot, s.y0, 0), p(foot, s.y0, out), p(flat, s.y1, out), p(flat, s.y1, 0)], 0.95, FAR);
  quad([p(flat, s.y1, 0), p(flat, s.y1, out), p(head, s.y1, out), p(head, s.y1, 0)], 1, FAR);
  quad(
    [
      p(foot, low, out),
      p(head, low, out),
      p(head, s.y1, out),
      p(flat, s.y1, out),
      p(foot, s.y0, out),
    ],
    0.95,
    FAR,
  );
  quad([p(head, low, out), p(head, low, 0), p(head, s.y1, 0), p(head, s.y1, out)], 0.88, FAR);
  const mid = head - way * STAIR.landing * 0.5;
  d.stair = {
    foot: onRun(run, foot - way * 0.6, s.y0, out / 2),
    landing: onRun(run, mid, s.y1, out / 2),
    terrace: onRun(run, mid, s.y1, -0.95),
  };
}

/** Where along another run of the same line a point lies. */
const alongOf = (run: Run, p: V3): number =>
  run.ax[0] !== 0 ? (p[0] - run.x) * run.ax[0] : (p[2] - run.z) * run.ax[2];
/** A run's distance along its own outward axis. */
const faceOf = (run: Run): number => (run.out[0] !== 0 ? run.x * run.out[0] : run.z * run.out[2]);

// ---- The court ----

function courtOf(d: Draft, c: Court, w: Walls, f: Features, used: Rect[]): MainDoor {
  const r = d.rng.fork('court');
  const low = -d.shape.drop - skirtOf(d.house);
  // Its floor: beaten earth, level, held up by its own walls where the ground falls.
  const x0 = c.x0 + COURT_LINE + 0.1;
  const x1 = c.x1 - COURT_LINE - 0.1;
  const z1 = c.z1 - COURT_LINE - 0.1;
  d.face([x0, c.floor, z1, x1, c.floor, z1, x1, c.floor, c.z0, x0, c.floor, c.z0], 'earth', {
    cut: 0,
    lods: 7,
    shade: 1.15,
  });
  d.outside.push({
    what: 'court',
    cls: 'step',
    x: (x0 + x1) / 2,
    z: (c.z0 + z1) / 2,
    halfX: (x1 - x0) / 2,
    halfZ: (z1 - c.z0) / 2,
    base: low,
    top: c.floor,
  });
  const line: Rect = {
    x0: c.x0 + COURT_LINE,
    x1: c.x1 - COURT_LINE,
    z0: c.z0,
    z1: c.z1 - COURT_LINE,
  };
  let gate: MainDoor | null = null;
  for (const q of c.walls) {
    const run = runOf(
      line,
      q.side,
      q.from - (q.corner[0] ? 0 : 0.04),
      q.to + (q.corner[1] ? 0 : 0.04),
    );
    // Rounded piers stand at its corners, once for each two walls.
    const turnAt = q.side === 'front' ? q.corner : [false, false];
    ([0, 1] as const).forEach((i) => {
      if (!turnAt[i]) return;
      const x = i ? q.to - COURT_THICK / 2 : q.from + COURT_THICK / 2;
      const at: V3 = [x, c.floor, line.z1 - COURT_THICK / 2];
      const tall = (c.high + 0.2) / d.part('court-wall-post').info.size[1];
      const k = d.put('court-wall-post', at, UPRIGHT, [1, tall, 1], r);
      partSolids(d, k, 'court wall');
      d.box(
        'pier',
        'plaster',
        [x, (low + c.floor) / 2, at[2]],
        [0.3, (c.floor - low) / 2 + 0.01, 0.3],
        { shade: 0.8, chamfer: 0.12 },
      );
    });
    const trims = COURT_THICK * 0.55;
    let from = q.corner[0] ? trims : 0;
    let to = run.length - (q.corner[1] ? trims : 0);
    // Runs on the right and the left are read from outside: their corner may be at either end.
    if (q.side === 'right') [from, to] = [run.length - to, run.length - from];
    const spans: [number, number][] = [];
    if (q.side === 'front') {
      const s = c.gate - run.x;
      const half = halfOf(d, c);
      spans.push([from, s - half], [s + half, to]);
      gate = gateOf(d, run, s, c, f, r, used);
    } else spans.push([from, to]);
    for (const [a, b] of spans)
      for (const bay of baysOf(b - a, d.bay, false)) {
        const s = a + bay.at;
        d.onWall('court-wall-bay', run, s, c.floor, { width: bay.width, height: c.high }, r);
        const drop = c.floor + d.shape.drop;
        if (drop > 0.03)
          d.onWall('plinth-bay', run, s, -d.shape.drop, { width: bay.width, height: drop }, r);
      }
    for (const [a, b] of spans)
      if (b > a + 0.02)
        d.solid('court wall', 'block', run, a, b, -COURT_THICK, 0, low, c.floor + c.high);
    skirt(d, run, 0.17);
    farWall(d, run, low, c, q.side === 'front' ? c.gate - run.x : null);
  }
  sideDoors(d, c, w, f, used, r);
  courtLadders(d, c, w, used);
  shade(d, c, w, used, r);
  props(d, c, w, used, r);
  return gate!;
}

function gateOf(
  d: Draft,
  run: Run,
  s: number,
  c: Court,
  f: Features,
  r: Rng,
  used: Rect[],
): MainDoor {
  const low = -d.shape.drop - skirtOf(d.house);
  const mid = -COURT_THICK / 2;
  const half = halfOf(d, c);
  let k = -1;
  let [width, height] = [2 * GAP, c.high];
  if (c.way === 'gap') {
    // The wall just ends, twice, worn round; a low sill keeps the goats in.
    const { size } = d.part('court-wall-post').info;
    for (const way of [-1, 1]) {
      const scale: V3 = [0.8, (c.high + 0.05) / size[1], 0.8];
      const at = onRun(run, s + way * (GAP + 0.2), c.floor, mid);
      k = d.put('court-wall-post', at, UPRIGHT, scale, r);
      partSolids(d, k, 'court wall');
    }
    if (c.sill) {
      const at = onRun(run, s, c.floor + 0.05, mid);
      d.box('sill', 'plaster', at, [GAP + 0.1, 0.09, 0.2], { chamfer: 0.05 });
      d.solid('sill', 'step', run, s - GAP, s + GAP, mid - 0.2, mid + 0.2, low, c.floor + 0.14);
    }
  } else {
    const id = c.way === 'arch' ? 'gate-arch-mud' : d.rule.court!.gate;
    [width, height] = d.part(id).info.opening ?? [1.5, 2.3];
    k = d.onWall(id, run, s, c.floor, {}, r);
    partSolids(d, k, 'gate');
  }
  const under = onRun(run, s, (low + c.floor) / 2, mid);
  d.box('threshold', 'plaster', under, [half, (c.floor - low) / 2, 0.36], { shade: 0.85 });
  d.solid('threshold', 'step', run, s - half, s + half, mid - 0.36, mid + 0.36, low, c.floor);
  const ground = -d.shape.front;
  steps(d, run, s, 1.7, mid + 0.36, ground, c.floor);
  // Clear of the leaves, and room to turn in behind them.
  used.push(before({ ...run, out: [-run.out[0], 0, -run.out[2]] }, s, 1.25, 2.6));
  const anchor = {
    at: onRun(run, s, c.floor),
    out: run.out,
    width,
    height,
    main: true,
    ground,
    open: true,
    part: k,
  };
  f.doors.push(anchor);
  const main = d.shape.main;
  const level = { ...rectOf(main), y0: c.floor, h: c.high - 0.05, kind: main.levels[0]!.kind };
  const piece: WallPiece = {
    run,
    mass: main,
    level,
    story: 0,
    bays: [],
    taken: [],
    blank: false,
    holes: [],
    inner: false,
  };
  return { piece, s, width, height, anchor };
}

/** Half the width of a plain gap in a court's wall (m), and of all that a way in takes of it. */
const GAP = 0.85;
const halfOf = (d: Draft, c: Court): number =>
  c.way === 'gap' ? GAP + 0.2 : d.part(d.rule.court!.gate).info.size[0] / 2;

/** A ladder in the court up to a room's terrace that has no stair. */
function courtLadders(d: Draft, c: Court, w: Walls, used: Rect[]): void {
  const r = d.rng.fork('ladders');
  massesOf(d.shape).forEach((m, i) => {
    const [u, place] = [r.nextFloat(), r.nextFloat()];
    const rise = m.eaves - c.floor;
    if (u >= (d.rule.ladder ?? 0) || rise > LADDER.most || d.shape.stair?.mass === i) return;
    if (d.shape.domes.some((q) => q.mass === i)) return;
    const spots: { p: WallPiece; s: number }[] = [];
    for (const p of w.pieces) {
      if (p.mass !== m || p.story > 0 || !p.inner) continue;
      for (let s = 0.7; s <= p.run.length - 0.7; s += 0.25)
        if (
          free(p, s - 0.45, s + 0.45) &&
          take(c, d, used, before(p.run, s, 0.55, ladderReach(rise) + 0.9), false)
        )
          spots.push({ p, s });
    }
    if (!spots.length) return;
    const { p, s } = spots[Math.floor(place * spots.length)]!;
    used.push(before(p.run, s, 0.55, ladderReach(rise) + 0.9));
    const at = onRun(p.run, s, 0);
    setLadder(d, w, i, p.run.side, p.run.ax[0] !== 0 ? at[0] : at[2], c.floor, r);
  });
}

/** What is left on a roof one can get to: washing on a line, a stack of dry brushwood. */
function roofGear(d: Draft): void {
  const r = d.rng.fork('roof gear');
  const all = massesOf(d.shape);
  const ways = [...d.ladders.map((l) => l.mass), ...(d.shape.stair ? [d.shape.stair.mass] : [])];
  if (d.house.state === 'abandoned') return;
  for (const i of [...new Set(ways)])
    for (const [id, chance] of [
      ['drying-line', 0.35],
      ['fuel-stack', 0.4],
    ] as const) {
      const [u, a, b] = [r.nextFloat(), r.nextFloat(), r.nextFloat()];
      const m = all[i]!;
      const q = rectOf(m);
      const { size } = d.part(id).info;
      const long = q.x1 - q.x0 >= q.z1 - q.z0;
      const [hx, hz] = long ? [size[0] / 2, size[2] / 2] : [size[2] / 2, size[0] / 2];
      const [mx, mz] = [q.x1 - q.x0 - 2 * hx - 1, q.z1 - q.z0 - 2 * hz - 1];
      if (u >= chance || mx < 0 || mz < 0) continue;
      const x = q.x0 + 0.5 + hx + mx * a;
      const z = q.z0 + 0.5 + hz + mz * (id === 'fuel-stack' ? Math.round(b) : b);
      const reach = Math.max(hx, hz);
      if (!clearOnRoof(d, i, x, z, reach)) continue;
      const k = d.put(id, [x, m.eaves, z], facing(long ? OUT.front : OUT.right), [1, 1, 1], r);
      partSolids(d, k, id);
      d.onRoof.push({ mass: i, x, z, r: reach });
    }
}

/** The court wall from afar: its two faces and its top. */
function farWall(
  d: Draft,
  run: Run,
  low: number,
  { floor, high: h, way }: Court,
  gate: number | null,
): void {
  const o = { cut: 0, lods: FAR };
  const half = 0.75;
  const spans =
    gate === null
      ? [[0, run.length]]
      : [
          [0, gate - half],
          [gate + half, run.length],
        ];
  for (const [a, b] of spans as [number, number][]) {
    if (b - a < 0.05) continue;
    const p = (s: number, y: number, off: number) => onRun(run, s, y, off);
    const t = -COURT_THICK;
    const y = floor + h;
    d.face([...p(a, low, 0), ...p(b, low, 0), ...p(b, y, 0), ...p(a, y, 0)], 'plaster', {
      ...o,
      shade: 0.96,
    });
    d.face([...p(b, floor, t), ...p(a, floor, t), ...p(a, y, t), ...p(b, y, t)], 'plaster', {
      ...o,
      shade: 0.96,
    });
    d.face([...p(a, y, 0), ...p(b, y, 0), ...p(b, y, t), ...p(a, y, t)], 'plaster', o);
  }
  if (gate === null || way === 'gap') return;
  // The gate's crown, a slab over the gap, and the piers' sides under it.
  const y = floor + 2.3;
  const q = (s: number, up: number, off: number) => onRun(run, gate + s, up, off);
  const [w, top, out, back] = [1.2, y + 0.5, 0.12, -COURT_THICK - 0.12];
  const put = (a: V3, b: V3, c: V3, e: V3) => d.face([...a, ...b, ...c, ...e], 'plaster', o);
  put(q(-w, y, out), q(w, y, out), q(w, top, out), q(-w, top, out));
  put(q(w, y, back), q(-w, y, back), q(-w, top, back), q(w, top, back));
  put(q(-w, top, out), q(w, top, out), q(w, top, back), q(-w, top, back));
  put(q(-half, floor, 0), q(-half, floor, -COURT_THICK), q(-half, y, -COURT_THICK), q(-half, y, 0));
  put(q(half, floor, -COURT_THICK), q(half, floor, 0), q(half, y, 0), q(half, y, -COURT_THICK));
}

/** Whether a stretch of ground in the court is free, and takes it. */
function take(c: Court, d: Draft, used: Rect[], at: Rect, keep = true): boolean {
  const inside =
    at.x0 > c.x0 + COURT_LINE + COURT_THICK - 0.02 &&
    at.x1 < c.x1 - COURT_LINE - COURT_THICK + 0.02 &&
    at.z0 > c.z0 - 0.02 &&
    at.z1 < c.z1 - COURT_LINE - COURT_THICK + 0.02;
  if (!inside || used.some((u) => meets(u, at))) return false;
  if (d.shape.ranges.some((m) => meets(shrunk(rectOf(m)), at))) return false;
  if (keep) used.push(at);
  return true;
}
const shrunk = (r: Rect): Rect => ({
  x0: r.x0 + 0.02,
  x1: r.x1 - 0.02,
  z0: r.z0 + 0.02,
  z1: r.z1 - 0.02,
});

/** Each side room has a door of its own on the court. */
function sideDoors(d: Draft, c: Court, w: Walls, f: Features, used: Rect[], r: Rng): void {
  const id = 'door-mud-bay';
  const { size, opening } = d.part(id).info;
  for (const m of d.shape.ranges) {
    const p = w.pieces
      .filter((q) => q.mass === m && q.story === 0 && q.inner)
      .sort((a, b) => b.run.length - a.run.length)[0];
    if (!p) continue;
    const half = size[0] / 2;
    for (let s = half + 0.05; s <= p.run.length - half - 0.05; s += 0.2) {
      if (!free(p, s - half, s + half) || !take(c, d, used, before(p.run, s, 0.7, 1.3))) continue;
      const part = hole(d, p, s, id, r);
      const [ow, oh] = opening ?? [1, 2];
      f.doors.push({
        at: onRun(p.run, s, 0),
        out: p.run.out,
        width: ow,
        height: (oh * p.level.h) / size[1],
        main: false,
        ground: c.floor,
        open: false,
        part,
      });
      break;
    }
  }
}

/** A mat of reeds on posts before the house's door. */
function shade(d: Draft, c: Court, w: Walls, used: Rect[], r: Rng): void {
  if (!w.door || r.nextFloat() >= d.rule.court!.shade) return;
  const { info } = d.part('lean-to-bay');
  const { run } = w.door.piece;
  // Its posts must stand clear of the stair and the gate; the door's own ground is under it.
  const post = before(run, w.door.s, info.size[0] / 2, info.size[2]);
  const others = used.slice(1);
  if (!take(c, d, others, post, false)) return;
  const k = d.onWall(
    'lean-to-bay',
    run,
    w.door.s,
    c.floor,
    { height: d.rule.ground - 0.28 - c.floor },
    r,
  );
  partSolids(d, k, 'post');
  used.push(post);
  // The mat from afar, which also casts its shade.
  const high = d.rule.ground - 0.28;
  const half = info.size[0] / 2;
  const at = (v: number, y: number, off: number) => onRun(run, w.door!.s + v, y, off);
  d.face(
    [
      ...at(-half, high - 0.09, 2.6),
      ...at(half, high - 0.09, 2.6),
      ...at(half, high, 0),
      ...at(-half, high, 0),
    ],
    'thatch',
    { cut: 0, lods: FAR },
  );
}

/** Jars, an oven, a bench: against the walls, out of everybody's way. */
function props(d: Draft, c: Court, w: Walls, used: Rect[], r: Rng): void {
  const inner: Run[] = w.pieces.filter((p) => p.inner && p.story === 0).map((p) => p.run);
  for (const q of c.walls) {
    // The court wall's inner face, read from inside.
    const line: Rect = { x0: c.x0 + 0.66, x1: c.x1 - 0.66, z0: c.z0, z1: c.z1 - 0.66 };
    const o = runOf(line, q.side, q.from, q.to);
    const end = onRun(o, o.length, 0);
    inner.push({
      ...o,
      out: [-o.out[0], 0, -o.out[2]],
      ax: [-o.ax[0], 0, -o.ax[2]],
      x: end[0],
      z: end[2],
    });
  }
  for (const id of d.rule.court!.gear) {
    const { info } = d.part(id);
    const back = -info.min[2];
    const half = Math.max(-info.min[0], info.max[0]) + 0.06;
    const spots: { run: Run; s: number }[] = [];
    for (const run of inner)
      for (let s = half + 0.4; s <= run.length - half - 0.1; s += 0.4)
        if (take(c, d, used, before(run, s, half, back + info.max[2] + 0.1), false))
          spots.push({ run, s });
    const pick = r.nextFloat();
    if (!spots.length || r.nextFloat() < 0.2) continue;
    const { run, s } = spots[Math.floor(pick * spots.length)]!;
    take(c, d, used, before(run, s, half, back + info.max[2] + 0.1));
    partSolids(d, d.onWall(id, run, s, c.floor, { off: back + 0.12 }, r), id);
    for (const p of w.pieces) if (p.run === run) p.taken.push([s - half, s + half]);
  }
}

// ---- The roofs ----

/** Floors and parapets of every block. */
function roofs(d: Draft): void {
  const r = d.rng.fork('parapets');
  const all = massesOf(d.shape);
  const { parapet, corner, height } = d.shape.roof.rule.terrace!;
  const c = d.pack.massive!.corner;
  const thick = d.part(parapet).info.size[2];
  const kh = height / d.part(parapet).info.size[1];
  for (const m of all) {
    const q = rectOf(m);
    const y = m.eaves;
    // Cut short at the rounded corners, which it would stick out of.
    const at = (sx: number, sz: number): V3[] => {
      const [x, z] = [sx > 0 ? q.x1 : q.x0, sz > 0 ? q.z1 : q.z0];
      if (!bareCorner(all, m, sx, sz, y - 0.1)) return [[x, y, z]];
      const ends: V3[] = [
        [x, y, z - sz * c],
        [x - sx * c, y, z],
      ];
      return sx * sz > 0 ? ends.reverse() : ends;
    };
    const round = [...at(-1, 1), ...at(1, 1), ...at(1, -1), ...at(-1, -1)];
    d.face(round.flat(), slotOf(m.levels[0]!.kind), { cut: 2.4, shade: 0.9 });
    // Blocks as high as this one share its roof; higher ones are walls to it.
    const under = y - 0.1;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        if (!bareCorner(all, m, sx, sz, under)) continue;
        const [x, z] = [sx > 0 ? q.x1 : q.x0, sz > 0 ? q.z1 : q.z0];
        d.put(corner, [x, y, z], cornerTurn(sx, sz), [1, kh, 1], r);
        const h = c / 2 - 0.03;
        d.outside.push({
          what: 'parapet',
          cls: 'block',
          x: x - sx * (h + 0.05),
          z: z - sz * (h + 0.05),
          halfX: h,
          halfZ: h,
          base: y,
          top: y + height,
        });
      }
    for (const [run, a, b] of parapets(d, all, m, thick))
      for (const bay of baysOf(b - a, d.bay, false)) {
        d.onWall(parapet, run, a + bay.at, y, { width: bay.width, height }, r);
        d.solid(
          'parapet',
          'block',
          run,
          a + bay.at - bay.width / 2,
          a + bay.at + bay.width / 2,
          -thick,
          0,
          y,
          y + height,
        );
      }
  }
}

/** The stretches of parapet along a block's edges: a run over its whole side, from where to where. */
function parapets(d: Draft, all: Mass[], m: Mass, thick: number): [Run, number, number][] {
  const out: [Run, number, number][] = [];
  const c = d.pack.massive!.corner;
  const under = m.eaves - 0.1;
  const { stair } = d.shape;
  const q = rectOf(m);
  for (const side of SIDES) {
    const run = runOf(q, side);
    const alongX = side === 'front' || side === 'back';
    const other = side === 'front' || side === 'right' ? 1 : -1;
    const [lo, hi] = alongX ? [q.x0, q.x1] : [q.z0, q.z1];
    for (const [a, b] of bareStretches(all, m, side, under)) {
      const round = (end: number) =>
        alongX ? bareCorner(all, m, end, other, under) : bareCorner(all, m, other, end, under);
      // Where an equal block leans on this side, one of the two closes the inner corner.
      const inner = (at: number) => (alongX && levelAt(all, m, side, at) ? thick : 0);
      let from = a < lo + 0.01 ? a + (round(-1) ? c : 0) : a - inner(a - 0.1);
      let to = b > hi - 0.01 ? b - (round(1) ? c : 0) : b + inner(b + 0.1);
      const parts: [number, number][] = [];
      if (stair && all[stair.mass] === m && stair.side === side) {
        const way = Math.sign(stair.head - stair.foot);
        const e = [stair.head - way * 0.04, stair.head - way * (STAIR.landing - 0.04)];
        parts.push([from, Math.min(...e)], [Math.max(...e), to]);
      } else parts.push([from, to]);
      for ([from, to] of ladderGaps(d, all.indexOf(m), side, parts)) {
        if (to - from < 0.12) continue;
        const at = (v: number) => (alongX ? (v - run.x) * run.ax[0] : (v - run.z) * run.ax[2]);
        const [s0, s1] = [at(from), at(to)];
        out.push([run, Math.min(s0, s1), Math.max(s0, s1)]);
      }
    }
  }
  return out;
}

/** Whether a block of the same height leans on `side` at the coordinate `v` along it. */
function levelAt(all: Mass[], m: Mass, side: Side, v: number): boolean {
  const q = rectOf(m);
  return all.some((o) => {
    if (o === m || Math.abs(o.eaves - m.eaves) > 0.1) return false;
    const p = rectOf(o);
    const near =
      side === 'front'
        ? p.z0 - q.z1
        : side === 'back'
          ? q.z0 - p.z1
          : side === 'right'
            ? p.x0 - q.x1
            : q.x0 - p.x1;
    if (Math.abs(near) > 0.02) return false;
    return side === 'front' || side === 'back' ? v > p.x0 && v < p.x1 : v > p.z0 && v < p.z1;
  });
}

function domes(d: Draft): void {
  const r = d.rng.fork('domes');
  const all = massesOf(d.shape);
  const [w, h] = d.part('dome-mud').info.size;
  for (const q of d.shape.domes) {
    const y = all[q.mass]!.eaves;
    const up = domeHeight(q);
    const k = q.radius / (w / 2);
    d.put('dome-mud', [q.x, y - 0.02, q.z], UPRIGHT, [k, (up + 0.02) / h, k], r);
    // Three crossed boxes at its foot and a smaller one over them follow the round.
    const R = q.radius;
    for (const [hx, hz, top] of [
      [R * 0.97, R * 0.4, up * 0.3],
      [R * 0.4, R * 0.97, up * 0.3],
      [R * 0.7, R * 0.7, up * 0.45],
      [R * 0.42, R * 0.42, up * 0.92],
    ] as const)
      d.outside.push({
        what: 'dome',
        cls: 'block',
        x: q.x,
        z: q.z,
        halfX: hx,
        halfZ: hz,
        base: y,
        top: y + top,
      });
    const n = 8;
    const p = (i: number, rad: number, up1: number): V3 => {
      const a = (2 * Math.PI * i) / n;
      return [q.x + exact.sin(a) * rad, y + up1, q.z + exact.cos(a) * rad];
    };
    const slot = 'plaster' as const;
    for (let i = 0; i < n; i++) {
      const o = { cut: 0, lods: FAR };
      d.face(
        [
          ...p(i, R * 0.97, 0),
          ...p(i + 1, R * 0.97, 0),
          ...p(i + 1, R * 0.7, up * 0.66),
          ...p(i, R * 0.7, up * 0.66),
        ],
        slot,
        { ...o, shade: 0.98 },
      );
      d.face(
        [...p(i, R * 0.7, up * 0.66), ...p(i + 1, R * 0.7, up * 0.66), q.x, y + up * 0.97, q.z],
        slot,
        { ...o, shade: 1.05 },
      );
    }
  }
}

/** The poles lie across a block's short way, so their ends show on its two long walls. */
function poles(d: Draft, w: Walls): void {
  const r = d.rng.fork('poles');
  const show = r.chance(d.rule.beams ?? 0);
  const spouts = d.part('spout-wood').info.size;
  for (const p of w.pieces) {
    const { mass: m, level, run } = p;
    const q = rectOf(m);
    const long = q.x1 - q.x0 >= q.z1 - q.z0 ? ['front', 'back'] : ['left', 'right'];
    const top = level.y0 + level.h;
    // None over a stair: a climber's head would meet them.
    const up = d.shape.stair;
    const mass = massesOf(d.shape).indexOf(m);
    const climbed = (at: number) => {
      const c = run.ax[0] !== 0 ? run.x + run.ax[0] * at : run.z + run.ax[2] * at;
      if (d.ladders.some((l) => l.mass === mass && l.side === run.side && Math.abs(l.at - c) < 1.5))
        return true;
      if (!up || p.story > 0 || up.side !== run.side) return false;
      const v = run.ax[0] !== 0 ? run.x + run.ax[0] * at : run.z + run.ax[2] * at;
      const [a, b] = [Math.min(up.foot, up.head), Math.max(up.foot, up.head)];
      return v > a - 0.9 && v < b + 0.9;
    };
    if (show && !p.blank && long.includes(run.side))
      for (const b of p.laid ?? [])
        if (b.width > 0.9 && !climbed(b.at)) {
          d.onWall('beam-ends-bay', run, b.at, top - POLES, { width: b.width }, r);
          // The wall under them knows where they drip.
          d.parts[b.index]!.poles = b.width;
        }
    // The roof's water leaves over a side that no door is on.
    if (top < m.eaves - 0.1 || p.blank || p.inner || run.side === 'front' || run.length < 2.6)
      continue;
    const s = run.length * r.range(0.3, 0.7);
    if (climbed(s)) continue;
    const stair = d.shape.stair;
    if (stair && massesOf(d.shape)[stair.mass] === m && stair.side === run.side) continue;
    d.put(
      'spout-wood',
      onRun(run, s, m.eaves + 0.02, -spouts[2] * 0.3),
      facing(run.out),
      [1, 1, 1],
      r,
    );
  }
}

/** The kitchen's smoke hole, by a back corner of a roof that has room for it. */
function vents(d: Draft, f: Features): void {
  const r = d.rng.fork('vents');
  const [lo, hi] = d.rule.chimneys;
  const want = lo + Math.round((hi - lo) * r.nextFloat());
  const all = massesOf(d.shape);
  const { info } = d.part('roof-vent');
  let n = 0;
  for (const i of [...all.keys()].sort((a, b) => all[a]!.eaves - all[b]!.eaves || b - a)) {
    if (n >= want) return;
    const q = rectOf(all[i]!);
    const x = r.chance(0.5) ? q.x0 + 0.85 : q.x1 - 0.85;
    const z = q.z0 + 0.85;
    const y = all[i]!.eaves;
    const t = d.stair?.terrace;
    if (t && Math.abs(t[0] - x) < 1.2 && Math.abs(t[2] - z) < 1.2) continue;
    if (!clearOnRoof(d, i, x, z, 0.5)) continue;
    d.onRoof.push({ mass: i, x, z, r: 0.5 });
    if (
      d.shape.domes.some(
        (o) =>
          o.mass === i && Math.abs(o.x - x) < o.radius + 0.3 && Math.abs(o.z - z) < o.radius + 0.3,
      )
    )
      continue;
    const k = d.put('roof-vent', [x, y, z], facing(OUT.front), [1, 1, 1], r);
    partSolids(d, k, 'vent');
    if (d.house.state !== 'abandoned')
      f.smokes.push({ part: k, at: info.anchors.smoke ?? [0, 0.95, 0] });
    n++;
  }
}

// ---- From afar ----

/** Walls to the parapets' crests, the terraces between them and nothing hidden behind a neighbor. */
export function farTerraces(d: Draft): void {
  // A fallen house's stumps bring their own far shell.
  if (!standing(d)) return;
  const all = massesOf(d.shape);
  const up = standing(d);
  const low = -d.shape.drop - skirtOf(d.house);
  const { height } = d.shape.roof.rule.terrace!;
  const thick = 0.3;
  const IN = -0.06;
  for (const m of all) {
    const slot = slotOf(m.levels[0]!.kind);
    const y1 = up ? m.eaves : m.levels[0]!.h * 0.4;
    for (const side of SIDES) {
      const inner = innerSide(d, m, side);
      const run = runOf(rectOf(m), side);
      // A wall over a lower block starts at its roof.
      const spans = bareStretches(all, m, side, 0.1).map(
        (s) => [...s, inner ? d.shape.court!.floor : low] as const,
      );
      for (const o of all)
        if (up && o !== m && o.eaves < y1 - 0.1)
          for (const [a, b] of covered(o, m, side)) spans.push([a, b, o.eaves]);
      const alongX = side === 'front' || side === 'back';
      const at = (v: number) => (alongX ? (v - run.x) * run.ax[0] : (v - run.z) * run.ax[2]);
      const p = (v: number, y: number, off: number) => onRun(run, at(v), y, off);
      const put = (
        a: number,
        b: number,
        y0: number,
        y2: number,
        off: number,
        shade: number,
        flip = false,
      ) => {
        const [s, t] = at(a) < at(b) !== flip ? [a, b] : [b, a];
        d.face([...p(s, y0, off), ...p(t, y0, off), ...p(t, y2, off), ...p(s, y2, off)], slot, {
          cut: 0,
          lods: FAR,
          shade,
        });
      };
      // A little inside the near walls, whose corners are round: they stay out of its shadow.
      for (const [a, b, y0] of spans) put(a, b, y0, y1, IN, 0.95);
      if (!up) continue;
      for (const [a, b] of bareStretches(all, m, side, m.eaves - 0.1)) {
        put(a, b, y1, y1 + height, IN, 1);
        put(a, b, y1, y1 + height, -thick, 0.95, true);
        const [s, t] = at(a) < at(b) ? [a, b] : [b, a];
        d.face(
          [
            ...p(s, y1 + height, 0),
            ...p(t, y1 + height, 0),
            ...p(t, y1 + height, -thick),
            ...p(s, y1 + height, -thick),
          ],
          slot,
          { cut: 0, lods: FAR, shade: 1.05 },
        );
      }
    }
    if (!up) continue;
    const q = rectOf(m);
    d.face([q.x0, y1, q.z1, q.x1, y1, q.z1, q.x1, y1, q.z0, q.x0, y1, q.z0], slot, {
      cut: 0,
      lods: FAR,
      shade: 0.9,
    });
  }
}

function innerSide(d: Draft, m: Mass, side: Side): boolean {
  const c = d.shape.court;
  if (!c) return false;
  if (m.role === 'main') return side === 'front';
  const r = rectOf(m);
  return (
    side === 'back' ||
    (side === 'right' && r.x0 <= c.x0 + 0.01) ||
    (side === 'left' && r.x1 >= c.x1 - 0.01)
  );
}
