/**
 * The bell tower on a large town's guild hall (WP-2.251, D-1434), which one sees over the roofs
 * from anywhere in the town: about twice as high as the hall, with an open top for the bell and
 * the hall's banners on its sides. It rises out of the roof at one end of the hall, so a plan
 * needs no more ground for it and the room under it stays as it is. Three ways to build it: boards
 * on a timber frame, stepped mud, and a lookout on tall posts. Boxes and faces by code, no parts.
 */
import * as exact from '../../../core/exact';
import { facing, OUT, type Draft } from './composeDraft';
import { spansOf } from './composeRoof';
import { BOTH, FAR, NEAR, type BoxPiece, type HouseTower, type V3 } from './composeTypes';
import { standing } from './composeWalls';
import { rectOf } from './grammarMasses';
import type { Slot } from './stylePack';
import { turn } from './warp';

/** Lengths (m), for look alone. */
const TOWER = {
  /** Its top over the hall's, both measured from the ground floor. */
  high: { timber: 2.05, mud: 2.4, posts: 1.8 },
  /** Half its width at the foot. */
  half: { timber: 2, mud: 2.1, posts: 1.9 },
  /** How far its middle lies from the hall's end: the first free of chimneys, masts and ladders. */
  from: [3.9, 4.5, 5.1, 3.3, 5.7, 6.5, 7.5],
  /** From the bell's floor to the roof over it, and that roof's height. */
  open: 2.7,
  roof: { timber: 3.8, mud: 0.5, posts: 2.6 },
} as const;
const ALL = BOTH | FAR;
const BRONZE = '#A87A38';

type BoxOptions = Partial<Omit<BoxPiece, 'what' | 'slot' | 'at' | 'half'>>;

/** Sets the tower on a hall that has one and stands; after its roofs, chimneys and ladders. */
export function composeTower(d: Draft): HouseTower | null {
  if (!d.house.tower || !standing(d)) return null;
  const { main, raised } = d.shape;
  const way = raised ? 'posts' : d.pack.massive ? 'mud' : 'timber';
  const half = TOWER.half[way];
  const top = main.top * TOWER.high[way];
  const at = placeOf(d, half, way === 'mud');
  if (!at) return null;
  const t = new Tower(d, at[0], at[1], top);
  const flat = main.pitch < 0.05;
  // Its foot is hidden under the roof's covering, and over the ceiling of a room under it.
  const foot = flat ? main.eaves - 0.1 : main.top - half * exact.tan(main.pitch) - 0.3;
  if (way === 'timber') timber(t, half, foot);
  else if (way === 'mud') mud(t, half, foot);
  else posts(t, half, foot);
  const eaves = top - TOWER.roof[way];
  return { x: at[0], z: at[1], half: half * (way === 'mud' ? 0.8 : 1), foot, eaves, top };
}

/** The middle of the tower: by the hall's end nearer its door, clear of all that stands on its roof. */
function placeOf(d: Draft, half: number, onFlat: boolean): [number, number] | null {
  const { main } = d.shape;
  const s = spansOf(main);
  const r = rectOf(main);
  const door = d.parts.find((p) => p.part.startsWith(d.rule.door));
  const along = main.ridge === 'x' ? (door?.at[0] ?? 0) : (door?.at[2] ?? 0);
  const near = along >= (s.a0 + s.a1) / 2 ? 1 : -1;
  const mass = 0;
  const up = d.parts.filter((p) => /chimney|vent|lantern-ridge|dome|horn/.test(p.part) && p.at[1] > main.eaves - 0.5); // prettier-ignore
  for (const end of [near, -near])
    for (const from of TOWER.from) {
      if (2 * from > s.a1 - s.a0 + 1) continue;
      const a = end > 0 ? s.a1 - from : s.a0 + from;
      // On a flat roof it stands by the back wall, off the terrace's middle.
      const c = onFlat ? r.z0 + half + 0.5 : s.mid;
      const [x, z] = main.ridge === 'x' ? [a, c] : [c, a];
      const clear = (px: number, pz: number, reach: number) =>
        Math.abs(px - x) > half + reach || Math.abs(pz - z) > half + reach;
      if (!up.every((p) => clear(p.at[0], p.at[2], 0.55))) continue;
      if (!d.onRoof.every((p) => p.mass !== mass || clear(p.x, p.z, p.r + 0.3))) continue;
      return [x, z];
    }
  return null;
}

/** Boxes about the tower's own axis. */
class Tower {
  constructor(
    readonly d: Draft,
    readonly x: number,
    readonly z: number,
    readonly top: number,
  ) {}

  /** A box centered `x`, `z` off the axis, from `y0` to `y1`. */
  box(
    what: string,
    slot: Slot,
    x: number,
    z: number,
    y0: number,
    y1: number,
    hx: number,
    hz: number,
    o: BoxOptions = {},
  ): void {
    // prettier-ignore
    this.d.box(what, slot, [this.x + x, (y0 + y1) / 2, this.z + z], [hx, (y1 - y0) / 2, hz], {
      lods: ALL,
      chamfer: 0.03,
      ...o,
    });
  }

  /** The same box on each of the four sides, `out` m off the axis: `across` and `deep` its halves. */
  sides(
    what: string,
    slot: Slot,
    out: number,
    y0: number,
    y1: number,
    across: number,
    deep: number,
    o: BoxOptions = {},
    along = 0,
  ): void {
    // prettier-ignore
    for (const k of [-1, 1]) {
      this.box(what, slot, along, k * out, y0, y1, across, deep, o);
      this.box(what, slot, k * out, along, y0, y1, deep, across, o);
    }
  }

  corners(
    what: string,
    slot: Slot,
    off: number,
    y0: number,
    y1: number,
    half: number,
    o: BoxOptions = {},
  ): void {
    // prettier-ignore
    for (const i of [-1, 1])
      for (const j of [-1, 1]) this.box(what, slot, i * off, j * off, y0, y1, half, half, o);
  }

  /** A slope of a four-sided roof on each side, from half width `a` at `y0` to `b` at `y1`. */
  slopes(slot: Slot, a: number, y0: number, b: number, y1: number, shade: number): void {
    const { x, z } = this;
    const p = (u: number, v: number, y: number): V3 => [x + u, y, z + v];
    for (const [ux, uz, vx, vz] of [
      [1, 0, 0, 1],
      [0, -1, 1, 0],
      [-1, 0, 0, -1],
      [0, 1, -1, 0],
    ] as const) {
      // `u` runs along the eave to the right as one looks at the face, `v` out of it.
      const q = (s: number, h: number, y: number) => p(ux * s * h + vx * h, uz * s * h + vz * h, y);
      const pts = b > 0.01 ? [q(-1, a, y0), q(1, a, y0), q(1, b, y1), q(-1, b, y1)] : [q(-1, a, y0), q(1, a, y0), q(0, 0, y1)]; // prettier-ignore
      this.d.face(pts.flat(), slot, { cut: 0, lods: ALL, shade });
    }
  }

  /** The bell under its beam, whose underside lies at `y`. */
  bell(y: number, reach: number): void {
    const b = { tint: BRONZE, lods: ALL };
    this.box('bell beam', 'post', 0, 0, y, y + 0.22, reach, 0.12);
    this.box('bell yoke', 'post', 0, 0, y - 0.24, y, 0.16, 0.1, { lods: BOTH });
    this.box('bell', 'iron', 0, 0, y - 0.62, y - 0.22, 0.27, 0.27, { ...b, chamfer: 0.12 });
    this.box('bell', 'iron', 0, 0, y - 1.02, y - 0.52, 0.36, 0.36, { ...b, chamfer: 0.13 });
    this.box('bell', 'iron', 0, 0, y - 1.16, y - 0.96, 0.47, 0.47, { ...b, chamfer: 0.1 });
    this.box('clapper', 'iron', 0, 0, y - 1.32, y - 1.1, 0.08, 0.08, { lods: NEAR, shade: 0.6 });
  }

  /** The hall's banner down each side, hung from `y1`; none on a hall nobody keeps. */
  banners(out: number, y0: number, y1: number): void {
    const { d, x, z } = this;
    if (d.house.state === 'abandoned') return;
    const { size } = d.part('guild-banner').info;
    const k = (y1 - y0) / size[1];
    const r = d.rng.fork('tower banners');
    for (const v of Object.values(OUT)) {
      const at: V3 = [x + v[0] * out, y0, z + v[2] * out];
      d.put('guild-banner', at, facing(v), [k, k, k], r);
    }
    this.sides('banner', 'leaf', out + 0.05, y0, y1, 0.5 * k, 0.03, { chamfer: 0, lods: FAR });
  }
}

/** Boards on a timber frame, a shingled spire over the open bell loft. */
function timber(t: Tower, h: number, foot: number): void {
  const spire = t.top - TOWER.roof.timber;
  const loft = spire - TOWER.open;
  const slot = t.d.shape.roof.rule.slot ?? 'shingle';
  t.box('tower', 'board', 0, 0, foot, loft, h, h, { shade: 0.9, chamfer: 0 });
  t.corners('tower post', 'post', h, foot, spire, 0.15);
  // Girts, a pair of braces on each side of the upper stage, and small windows on the stair.
  const stage = loft - 3.4;
  for (const y of [stage, loft - 0.12])
    t.sides('tower girt', 'post', h, y, y + 0.24, h + 0.18, 0.12);
  const rise = loft - stage;
  const long = exact.hypot(h, rise) / 2;
  const lean = exact.atan2(rise, h);
  for (const k of [-1, 1])
    for (const m of [-1, 1]) {
      const y = stage + rise / 2;
      const o = { lods: BOTH, chamfer: 0.02 };
      const half: V3 = [long, 0.08, 0.05];
      const { d, x, z } = t;
      d.box('tower brace', 'post', [x + (m * h) / 2, y, z + k * h], half, {
        ...o,
        turn: turn(2, m * lean),
      });
      d.box('tower brace', 'post', [x + k * h, y, z + (m * h) / 2], [0.05, 0.08, long], {
        ...o,
        turn: turn(0, -m * lean),
      });
    }
  t.banners(h + 0.12, Math.max(loft - 4.4, t.d.shape.main.top + 0.25), loft - 0.35);
  // The loft: a rail, arched heads between the posts, and the bell.
  t.sides('loft rail', 'post', h, loft + 0.85, loft + 0.98, h, 0.07);
  for (let i = -3; i <= 3; i++)
    t.sides('baluster', 'post', h, loft + 0.1, loft + 0.86, 0.045, 0.045, { lods: BOTH }, (i * h) / 4); // prettier-ignore
  for (const m of [-1, 1])
    t.sides('loft head', 'post', h, spire - 0.62, spire, 0.34, 0.09, { chamfer: 0.08 }, m * (h - 0.4)); // prettier-ignore
  t.sides('loft plate', 'post', h, spire - 0.24, spire + 0.02, h + 0.2, 0.14);
  t.bell(spire - 0.42, h);
  // The spire breaks: shallow at its eaves, then steep to its point.
  const over = h + 0.62;
  t.slopes(slot, over, spire - 0.14, h * 0.78, spire + 0.95, 1);
  t.slopes(slot, h * 0.78, spire + 0.95, 0, t.top, 0.96);
  t.box('spire foot', 'post', 0, 0, spire - 0.26, spire - 0.13, over, over, { shade: 0.7, chamfer: 0 }); // prettier-ignore
  t.box('spire tip', 'iron', 0, 0, t.top - 0.2, t.top + 0.9, 0.05, 0.05, { chamfer: 0 });
  t.box('spire ball', 'iron', 0, 0, t.top + 0.1, t.top + 0.42, 0.16, 0.16, { tint: BRONZE, chamfer: 0.08 }); // prettier-ignore
}

/** Three steps of mud, each narrower, and a flat roof on four piers over the bell. */
function mud(t: Tower, h: number, foot: number): void {
  const head = t.top - TOWER.roof.mud;
  const loft = head - TOWER.open + 0.3;
  const wide = [h, h * 0.86, h * 0.72] as const;
  const rise = (loft - foot) / wide.length;
  wide.forEach((w, i) => {
    const y0 = foot + i * rise;
    t.box('tower', 'plaster', 0, 0, y0 - 0.3, y0 + rise, w, w, { chamfer: 0.14 });
    // A rounded lip where it steps in, and a slit on each side.
    t.box('tower lip', 'plaster', 0, 0, y0 + rise - 0.3, y0 + rise + 0.06, w + 0.09, w + 0.09, { chamfer: 0.12, shade: 1.04 }); // prettier-ignore
    if (i < 2)
      t.sides('slit', 'pane', w, y0 + rise * 0.55, y0 + rise * 0.55 + 0.62, 0.13, 0.02, { lods: BOTH, chamfer: 0 }, w * 0.55); // prettier-ignore
  });
  const w = wide[2];
  t.banners(wide[1] + 0.02, foot + rise + 0.12, foot + 2 * rise - 0.32);
  t.sides('loft wall', 'plaster', w - 0.18, loft, loft + 0.6, w, 0.18, { chamfer: 0.08 });
  t.corners('pier', 'plaster', w - 0.28, loft, head, 0.28, { chamfer: 0.1 });
  t.bell(head - 0.24, w - 0.2);
  t.box('tower head', 'plaster', 0, 0, head - 0.02, head + 0.36, w + 0.14, w + 0.14, { chamfer: 0.12 }); // prettier-ignore
  t.box('tower head', 'plaster', 0, 0, head + 0.3, t.top, w * 0.72, w * 0.72, { chamfer: 0.12 });
  // One walks on this roof: the tower stops a body.
  t.d.outside.push({ what: 'tower', cls: 'block', x: t.x, z: t.z, halfX: h, halfZ: h, base: foot, top: t.top }); // prettier-ignore
}

/** A lookout on four tall posts that lean together, thatched, with a rail round the bell. */
function posts(t: Tower, h: number, foot: number): void {
  const roof = t.top - TOWER.roof.posts;
  const loft = roof - TOWER.open;
  const base = foot - 0.4;
  const in0 = h;
  const in1 = h * 0.8;
  const { d, x, z } = t;
  const lean = exact.atan2(in0 - in1, roof - base);
  const mid = (in0 + in1) / 2;
  for (const i of [-1, 1])
    for (const j of [-1, 1])
      d.box('tower post', 'post', [x + i * mid, (base + roof) / 2, z + j * mid], [0.13, (roof - base) / 2, 0.13], { lods: ALL, chamfer: 0.05, turn: turn(2, i * lean) }); // prettier-ignore
  const wideAt = (y: number) => in0 + ((in1 - in0) * (y - base)) / (roof - base);
  // Rails lashed round the posts, and crossed poles between them.
  const n = Math.max(2, Math.round((loft - foot) / 2.6));
  for (let k = 1; k <= n; k++) {
    const y = foot + ((loft - foot) * k) / n;
    t.sides('tower rail', 'post', wideAt(y), y - 0.09, y + 0.09, wideAt(y) + 0.3, 0.08);
    const y0 = foot + ((loft - foot) * (k - 1)) / n;
    const w = wideAt((y + y0) / 2);
    const long = exact.hypot(2 * w, y - y0) / 2;
    const slant = exact.atan2(y - y0, 2 * w) * (k % 2 ? 1 : -1);
    for (const s of [-1, 1]) {
      const o = { lods: ALL, chamfer: 0.02 };
      d.box('tower cross', 'post', [x, (y + y0) / 2, z + s * w], [long, 0.06, 0.06], { ...o, turn: turn(2, s * slant) }); // prettier-ignore
      d.box('tower cross', 'post', [x + s * w, (y + y0) / 2, z], [0.06, 0.06, long], { ...o, turn: turn(0, s * slant) }); // prettier-ignore
    }
  }
  const w = wideAt(loft) + 0.35;
  t.box('loft floor', 'board', 0, 0, loft, loft + 0.12, w, w, { shade: 0.85 });
  t.sides('loft rail', 'post', w - 0.06, loft + 0.9, loft + 1, w, 0.05);
  t.sides('loft mat', 'board', w - 0.08, loft + 0.12, loft + 0.8, w - 0.1, 0.03, { shade: 1.1, chamfer: 0 }); // prettier-ignore
  t.banners(w - 0.02, Math.max(loft - 3.6, t.d.shape.main.top + 0.45), loft - 0.05);
  t.bell(roof - 0.3, in1);
  const over = in1 + 0.95;
  t.slopes('thatch', over, roof - 0.45, 0, t.top, 1);
  t.slopes('thatch', over, roof - 0.62, over, roof - 0.45, 0.8);
  t.box('roof mat', 'board', 0, 0, roof - 0.66, roof - 0.6, over - 0.04, over - 0.04, { shade: 0.55, chamfer: 0 }); // prettier-ignore
  t.box('roof tip', 'post', 0, 0, t.top - 0.35, t.top + 0.5, 0.09, 0.09);
}
