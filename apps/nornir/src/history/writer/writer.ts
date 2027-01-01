/**
 * The historian's writer (P-047, P-059): a trace the history proposed, turned into operators of the
 * engine's one edit stack and the stones that stand on them. Pure: the same trace on the same
 * ground gives the same marks. It asks the ground where things fit and changes nothing itself;
 * whoever holds the world's edits passes `operators` on (`TerrainEdits.adoptSite`, P-079).
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import { bermOperator, corridorOperator, LAYER } from '@nickelm/wanderglobe/edits';
import type { EditOperator } from '@nickelm/wanderglobe/edits';
import { clamp, lerp, sine } from '../maths';
import type { HistoryRecord, Trace, TraceState } from '../record/types';
import { markOf, wildOf } from './marks';
import type { DeadTree, Mark, MarkLook } from './marks';
import { Mason } from './mason';
import { findSite, offsetBy, ringAt } from './site';
import type { Ground } from './site';

/** A block of worked stone or a boulder, standing on the edited ground. */
export interface Stone {
  dir: [number, number, number];
  /** Clockwise from north (rad), the way its length runs. */
  heading: number;
  /** Length, thickness and height above the ground (m); as much again of a third goes under it. */
  size: [number, number, number];
  /** How far it leans over (rad). */
  lean: number;
  shape:
    | 'wall'
    | 'standing'
    | 'headstone'
    | 'boulder'
    | 'gable'
    | 'pier'
    | 'tower'
    // of an aqueduct (`aqueducts.ts`)
    | 'arch'
    | 'arch-broken'
    | 'conduit'
    | 'block'
    // on the ground: a paved floor, and a pool's lining, whose height is counted from its bottom
    | 'floor'
    | 'basin';
  /** Where its top is and what ground lies under it (m), where it is built to a height of its own. */
  stands?: { top: number; ground: number };
  /** A wall that kept its height from end to end. */
  even?: boolean;
  /** The share of a floor that is left, 0 to 1. */
  kept?: number;
  what: 'wall' | 'kerb' | 'marker' | 'milestone' | 'aqueduct' | 'floor' | 'grave' | 'fence';
}

/** A dead tree, as the engine's site names it (`SiteTree`). */
export interface Tree {
  kind: DeadTree;
  dir: [number, number, number];
  heading: number;
  scale: number;
}

/** Where a town buried its dead: open ground in the middle of its graves, for the game to use. */
export interface Graveyard {
  dir: [number, number, number];
  /** How far its graves reach from there (m). */
  radius: number;
}

/** A strip of ground kept free of trees and grass: `reach` m on both sides of a line. */
export interface Clearing {
  a: [number, number, number];
  b: [number, number, number];
  reach: number;
}

export interface Written {
  trace: number;
  kind: Trace['kind'];
  /** Where it went, and how far that is from the place the history named (m). */
  dir: [number, number, number];
  moved: number;
  radius: number;
  operators: EditOperator[];
  stones: Stone[];
  /** Where ways lead in: a road to this place is laid after it, from its nearest gate. */
  gates: [number, number, number][];
  /** What its stones are and what the years have done to them, where they are a mark's. */
  look?: MarkLook;
  /** The ground its floors cover, where no grass grows. */
  clear?: Clearing[];
  /** The dead trees that stand there. */
  trees?: Tree[];
  /** Where its dead lie, of a town that had a temple. */
  graveyard?: Graveyard;
  /** How far round it nobody plows, and over what more the fields come back (m); nothing for a mound. */
  wild?: { reach: number; fade: number };
  /** What the writer could not do, or left out, in words. */
  notes: string[];
}

/** A road's line on the ground, as the engine's aligner gives it back. */
export interface RoadLine {
  /** Unit directions, xyz interleaved, and the height the road would have there (m). */
  points: ArrayLike<number>;
  design: ArrayLike<number>;
  /** 1 where the aligner carries it over water or a valley: no earth is moved there. */
  carried: ArrayLike<number>;
}

/** What the years leave: of a bank's height, of the walls' length and height, of a road's length. */
export const LEFT: Record<TraceState, { bank: number; walls: number; tall: number; road: number }> =
  {
    standing: { bank: 1, walls: 0.85, tall: 1, road: 1 },
    weathered: { bank: 0.8, walls: 0.6, tall: 0.65, road: 0.9 },
    broken: { bank: 0.6, walls: 0.35, tall: 0.4, road: 0.75 },
    overgrown: { bank: 0.45, walls: 0.2, tall: 0.25, road: 0.6 },
    buried: { bank: 0.3, walls: 0.05, tall: 0.12, road: 0.35 },
  };

/** What the years leave of the height of gables and towers: the best masonry a town had. */
const TALL: Record<TraceState, number> = {
  standing: 1,
  weathered: 0.92,
  broken: 0.8,
  overgrown: 0.68,
  buried: 0.5,
};

export const WRITER_TUNING = {
  /** The town bank: its height new, half its top's width, its flanks' fall (m, m, m per m). */
  bank: { height: 3.4, top: 3, tan: 0.55 },
  /** A gate's width in the bank (m), and the ground a house and its yard took (m²). */
  gate: 16,
  plot: 420,
  houses: 120,
  /** The house's low platform, raised by its own rubble (m). */
  platform: 0.7,
  /** The ditch round a mound: its share of the mound's radius and of its height. */
  ditch: { wide: 0.35, deep: 0.12 },
  /** The old road's bank over the ground (m), and the length of its stretches kept or lost (m). */
  agger: 0.7,
  /**
   * The deepest cut and the highest fill of an old road (m). The aligner grades for carts of today
   * and digs tens of meters in rough land; these builders went over the hill.
   */
  cut: 2,
  fill: 1.2,
  stretch: 220,
  /** The height of walls that still hide who stands behind them (m), and how many houses in a hundred keep theirs. */
  cover: 2.3,
  sound: 7,
  /** The share of a hall's floor that is left by the state of its walls; houses keep half of it, and only some. */
  floor: { standing: 0.95, weathered: 0.85, broken: 0.7, overgrown: 0.5, buried: 0.3 },
  floored: 0.35,
  /** A graveyard: a grave's own ground (m), the most graves, and the open middle's radius (m). */
  grave: { wide: 2.1, long: 3.2, most: 46, open: 3 },
  /** How many graves still have their stone, and how many of those stones lie. */
  graves: { standing: [0.95, 0.05], weathered: [0.85, 0.15], broken: [0.7, 0.3], overgrown: [0.55, 0.4], buried: [0.35, 0.6] }, // prettier-ignore
  /** The wall round the graves: how far outside them, its height and thickness, a piece's length and the ways in (m). */
  yard: { out: 1.7, tall: 1.15, thick: 0.55, piece: 3.4, gate: 2.4 },
  /**
   * Trees that a town's end killed fall within so many years; until then one stands for so many
   * houses. Later, a tree dies among its graves now and then.
   */
  dead: { years: 120, houses: 9, most: 9, later: 0.6 },
} as const;

const PI = Math.PI;
const cosine = (x: number): number => sine(x + PI / 2);
const plain = (d: Readonly<Vec3d>): [number, number, number] => [d.x, d.y, d.z];

/** A shape that raises (or, with less than 0, lowers) the ground so far by `delta`. */
const raise = (
  center: Vec3d,
  shape: { radius: number } | { along: number; across: number; heading: number },
  delta: number,
  fade: number,
  ref: number,
): EditOperator => ({
  layer: LAYER.landform,
  priority: 0,
  source: { kind: 'terraform', ref },
  footprint:
    'radius' in shape
      ? { kind: 'disc', center, radius: shape.radius }
      : {
          kind: 'polygon',
          center,
          heading: shape.heading,
          ring: Float64Array.from([
            ...[-shape.along, -shape.across, shape.along, -shape.across],
            ...[shape.along, shape.across, -shape.along, shape.across],
          ]),
          cornerRadius: 0,
        },
  target: { kind: 'offset', delta },
  blend: 'add',
  falloff: { inner: 0, outer: fade, curve: 'smoother' },
});

/** The marks of `trace` on `ground`, or in words why none can be made. */
export function writeTrace(
  record: HistoryRecord,
  trace: Trace,
  ground: Ground,
  line?: RoadLine,
): Written | string {
  const { edit } = trace;
  if (edit.call === 'addRoad') {
    if (edit.legs.length === 0) return 'an older road runs the whole way: nothing to lay';
    if (!line) return 'a road needs its line from the aligner';
    const r = rng(record.seed, 'writer').fork(String(trace.id));
    const marks = road(line, edit, ground, trace.id, r);
    const { id, kind, dir } = trace;
    return numbered({ trace: id, kind, dir, moved: 0, radius: edit.width / 2, ...marks });
  }
  const mark = markOf(record, trace);
  if (typeof mark === 'string') return mark;
  return finish(writeMark(record.seed, mark, ground));
}

/**
 * A ruin or a mound laid on `ground`, looked for round `seat`, or in words why none can be. In
 * steps, so that a page may spread the search over its frames.
 */
export function* writeMark(
  seed: string,
  mark: Mark,
  ground: Ground,
  seat = new Vec3d(...mark.dir),
): Generator<void, Written | string> {
  const { edit } = mark;
  const r = rng(seed, 'writer').fork(String(mark.id));
  const size = edit.call === 'addMound' ? edit.radius * 1.4 : edit.radius;
  const site = yield* findSite(ground, seat, size, mark.place, sine);
  if (!site) return `no dry, even ground of ${Math.round(2 * size)} m within reach`;
  yield;
  const marks =
    edit.call === 'addRuin'
      ? ruin(site.dir, edit, ground.radius, mark, r)
      : edit.call === 'addVilla'
        ? villa(site.dir, edit, ground.radius, mark.id, r)
        : mound(site.dir, edit, ground.radius, mark.id, r);
  const at = { dir: plain(site.dir), moved: site.moved, radius: edit.radius };
  const wild = edit.call === 'addMound' ? undefined : wildOf(edit.radius, mark.years);
  return numbered({ trace: mark.id, kind: mark.kind, ...at, ...marks, look: mark.look, wild });
}

/** Runs steps to their end. */
export function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

/** Its operators as a site's, numbered: the stack takes them whenever they come (`adoptSite`). */
const numbered = (w: Written): Written => ({
  ...w,
  operators: w.operators.map((op, part) => ({
    ...op,
    source: { kind: 'site', ref: w.trace, part },
  })),
});

type Marks = Pick<
  Written,
  'operators' | 'stones' | 'gates' | 'notes' | 'clear' | 'trees' | 'graveyard'
>;

function ruin(
  center: Vec3d,
  edit: Extract<Mark['edit'], { call: 'addRuin' }>,
  R: number,
  { id: ref, roads, years, base, tree }: Mark,
  r: Rng,
): Marks {
  const T = WRITER_TUNING;
  const left = LEFT[edit.state];
  const operators: EditOperator[] = [];
  const stones: Stone[] = [];
  const clear: Clearing[] = [];
  // Dice of their own, so that what was thrown before they came falls as it did.
  const sound = r.fork('sound');
  const at = (a: number, far: number): Vec3d => offsetBy(center, far * sine(a), far * cosine(a), R);
  /** A wall that has kept its height. */
  const whole = (dir: Vec3d, heading: number, long: number, thick: number, tall: number): void => {
    const height = Math.max(T.cover, tall * left.tall) * sound.range(1, 1.2);
    stones.push({ dir: plain(dir), heading, size: [long, thick, height], lean: 0, shape: 'wall', even: true, what: 'wall' }); // prettier-ignore
  };
  /** Paving on ground `along` by `across` m to both sides of `dir`, clear of grass. */
  const pave = (dir: Vec3d, heading: number, along: number, across: number, kept: number): void => {
    stones.push({ dir: plain(dir), heading, size: [2 * along, 2 * across, 0.1], lean: 0, shape: 'floor', kept, what: 'floor' }); // prettier-ignore
    const [e, n] = [sine(heading), cosine(heading)];
    const far = Math.max(0, along - across);
    const end = (k: number): [number, number, number] => plain(offsetBy(dir, k * far * e, k * far * n, R)); // prettier-ignore
    clear.push({ a: end(-1), b: end(1), reach: across });
  };
  const wall = (dir: Vec3d, heading: number, long: number, thick: number, tall: number): void => {
    // A wall comes down stretch by stretch: what stands is lower the more of it has gone.
    if (r.nextFloat() > left.walls) return;
    const height = tall * left.tall * r.range(0.45, 1);
    if (height < 0.25) return;
    const lean = r.range(-0.06, 0.06) * (1.4 - left.tall);
    stones.push({
      dir: plain(dir),
      heading,
      size: [long, thick, height],
      lean,
      shape: 'wall',
      what: 'wall',
    });
  };

  // The first gate looks down the first road; the others stand where the ring has room for them.
  const gates = edit.walls > 0 ? 2 + r.int(3) : 3;
  const first = roads.length > 0 ? roads[0] : r.range(0, 2 * PI);
  const gateAt = (k: number): number => first + (k * 2 * PI) / gates;
  const wave = r.range(0, 2 * PI);
  const rings = [edit.radius, edit.radius * 0.38].slice(0, edit.walls);
  for (const [i, ring] of rings.entries()) {
    const far = (a: number): number =>
      ring * (1 + 0.06 * sine(3 * a + wave) + 0.035 * sine(5 * a - wave));
    const open = T.gate / 2 / ring;
    // The inner ring has one gate only, on the side of the town's first.
    const count = i === 0 ? gates : 1;
    for (let k = 0; k < count; k++) {
      const from = gateAt(k) + open;
      const to = gateAt(k + 1) - open + (i === 0 ? 0 : 2 * PI * (1 - 1 / gates));
      const n = Math.max(6, Math.ceil(((to - from) * ring) / 9));
      const angle = (q: number): number => lerp(from, to, q / (n - 1));
      const points = new Float64Array(n * 3);
      const height = new Float64Array(n);
      for (let q = 0; q < n; q++) {
        points.set(plain(at(angle(q), far(angle(q)))), q * 3);
        // Its ends run out at the gates, and it has slumped more in some places than in others.
        const end = Math.min(1, q / 1.5, (n - 1 - q) / 1.5);
        height[q] = Math.max(0.05, T.bank.height * left.bank * end * r.range(0.75, 1.1));
      }
      operators.push(
        bermOperator(
          {
            points,
            height,
            top: new Float64Array(n).fill(T.bank.top),
            tan: new Float64Array(n).fill(T.bank.tan),
            reach: (1.4 * T.bank.height) / T.bank.tan,
          },
          ref,
        ),
      );
      // Somewhere between two gates a stretch of three still stands as it was built.
      const kept = sound.chance(0.8) ? 1 + sound.int(Math.max(1, n - 4)) : n;
      for (let q = 1; q < n - 1; q++) {
        const dir = at(angle(q), far(angle(q)));
        if (q < kept || q > kept + 2) wall(dir, angle(q) + PI / 2, r.range(5, 9), 1.8, 4.2);
        else whole(dir, angle(q) + PI / 2, ((to - from) * ring) / (n - 1) + 0.6, 1.8, 3.8);
      }
    }
  }

  // Houses in rings round the middle, their doors to it, with the ways to the gates left open.
  const most = Math.min(T.houses, Math.floor((PI * edit.radius * edit.radius) / T.plot));
  let built = 0;
  // The temple stands in the middle, its gable to the first gate; the guild hall between two ways.
  const temple = hallOf(edit.temple, edit.radius * (edit.walls > 1 ? 0.3 : 0.4));
  // The dead of the town lie beside it, `rows` of graves; its tower stands on the other side.
  const yard = {
    rows: 5,
    cols: Math.max(6, Math.floor((1.7 * temple.along) / T.grave.wide)),
    from: temple.across + 4,
  };
  const inYard = (a: number, far: number): boolean => {
    const [x, q] = [far * cosine(a - first), far * sine(a - first)];
    const half = (yard.cols * T.grave.wide) / 2 + 11;
    return edit.temple > 0 && Math.abs(x) < half && q < 0 && -q < yard.from + yard.rows * T.grave.long + 11; // prettier-ignore
  };
  const guild = hallOf(edit.guild, edit.radius * 0.24);
  const guildAt = gateAt(0) + PI / gates;
  const guildFar = edit.radius * 0.6;
  const rows = edit.radius * (edit.walls > 1 ? 0.56 : 0.25);
  for (
    let far = edit.temple > 0 ? Math.max(rows, temple.along + 11) : rows;
    far < edit.radius * 0.86;
    far += 21
  ) {
    const n = Math.floor((2 * PI * far) / 19);
    for (let k = 0; k < n && built < most; k++) {
      const a = first + ((k + 0.5) * 2 * PI) / n;
      const onStreet = Array.from({ length: gates }, (_, g) =>
        Math.abs(sine((a - gateAt(g)) / 2)),
      ).some((s) => 2 * s * far < 9);
      const byGuild =
        edit.guild > 0 &&
        Math.abs(far - guildFar) < guild.across + 10 &&
        2 * Math.abs(sine((a - guildAt) / 2)) * far < guild.along + 11;
      if (onStreet || byGuild || inYard(a, far) || r.nextFloat() < 0.25) continue;
      built++;
      const sturdy = built % Math.round(100 / T.sound) === 4;
      const [dir, turn] = [at(a, far + r.range(-2, 2)), a + r.range(-0.12, 0.12)];
      house(dir, turn, r.range(4, 6.5), r.range(3, 4), sturdy);
    }
  }
  const tall = r.fork('tall');
  if (edit.temple > 0) hall(center, first, temple, edit.temple >= 14 && tall.chance(0.6));
  if (edit.guild > 0) hall(at(guildAt, guildFar), guildAt + PI / 2, guild, false);

  const late = r.fork('graves');
  const trees: Tree[] = [];
  const die = (dir: Vec3d): void => {
    if (tree) trees.push({ kind: tree, dir: plain(dir), heading: late.range(0, 2 * PI), scale: late.range(0.7, 1.1) }); // prettier-ignore
  };
  const graveyard = edit.temple > 0 ? graves() : undefined;
  if (years < T.dead.years)
    for (let k = Math.min(T.dead.most, Math.ceil(built / T.dead.houses)); k > 0; k--) {
      // Beside the ways to the gates, where no house stood.
      const a = gateAt(late.int(gates));
      const far = edit.radius * late.range(edit.temple > 0 ? 0.55 : 0.2, 0.9);
      die(at(a + (late.chance(0.5) ? 1 : -1) * (6 / far), far));
    }

  /** Graves in rows that look the way the temple does, round an open middle. */
  function graves(): Graveyard {
    const G = T.grave;
    const [s, c] = [sine(first), cosine(first)];
    const { rows, cols, from } = yard;
    const y = -(from + (rows * G.long) / 2);
    const place = (x: number, q: number): Vec3d =>
      offsetBy(center, x * s + q * c, x * c - q * s, R);
    const [share, lying] = T.graves[edit.state];
    let dug = 0;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const x = (i - (cols - 1) / 2) * G.wide + late.range(-0.2, 0.2);
        const q = y + (j - (rows - 1) / 2) * G.long + late.range(-0.3, 0.3);
        const [there, falls] = [late.chance(0.85 * share), late.chance(lying)];
        const [turn, lean, wide, tall] = [late.range(-0.1, 0.1), late.range(-0.3, 0.3), late.range(0.6, 0.85), late.range(0.75, 1.2)]; // prettier-ignore
        const open = x * x + (q - y) * (q - y) < G.open * G.open;
        if (!there || open || dug >= G.most) continue;
        dug++;
        // Headstones among the English; elsewhere rough stones, as those peoples set for their dead.
        const shape = base === 'norse' || base === 'celtic' ? 'standing' : 'headstone';
        const thick = falls ? 0.36 : shape === 'headstone' ? 0.17 : 0.32;
        stones.push({ dir: plain(place(x, q)), heading: first + PI / 2 + turn, size: [wide, thick, tall], lean: falls ? (lean < 0 ? -1 : 1) * 1.5 : lean, shape, what: 'grave' }); // prettier-ignore
      }
    if (late.chance(T.dead.later))
      die(place((late.chance(0.5) ? 0.5 : -0.5) * (cols + 4) * G.wide, y + late.range(-4, 4)));
    // A low wall all round, with a way in from the temple and one across from it.
    const Y = T.yard;
    const half = [(cols * G.wide) / 2 + Y.out, (rows * G.long) / 2 + Y.out];
    const fence = (x: number, q: number, turn: number, long: number): void => {
      const [stands, low] = [late.chance(share), late.range(0.35, 0.75)];
      if (!stands && late.chance(0.4)) return;
      const height = Y.tall * (stands ? late.range(0.92, 1.05) : low);
      stones.push({ dir: plain(place(x, y + q)), heading: first + turn, size: [long, Y.thick, height], lean: 0, shape: 'wall', even: stands, what: 'fence' }); // prettier-ignore
    };
    for (const e of [-1, 1]) {
      const run = half[0] - Y.gate / 2;
      const n = Math.round(run / Y.piece);
      for (let k = 0; k < n; k++)
        for (const o of [-1, 1])
          fence(o * (Y.gate / 2 + ((k + 0.5) * run) / n), e * half[1], 0, run / n + 0.05);
      const m = Math.round((2 * half[1]) / Y.piece);
      for (let k = 0; k < m; k++)
        fence(e * half[0], -half[1] + ((k + 0.5) * 2 * half[1]) / m, PI / 2, (2 * half[1]) / m + 0.05); // prettier-ignore
    }
    const reach = Math.sqrt(cols * G.wide * cols * G.wide + rows * G.long * rows * G.long) / 2;
    return { dir: plain(place(0, y)), radius: reach };
  }

  /** A hall of the best masonry the town had: its gable, or its tower too, outlasts all the rest. */
  function hall(dir: Vec3d, heading: number, h: Hall, tower: boolean): void {
    const { along, across, height } = h;
    operators.push(raise(dir, { along, across, heading }, 1.1 * left.bank, 4, ref));
    const s = [sine(heading), cosine(heading)];
    const side = (x: number, y: number): Vec3d =>
      offsetBy(dir, x * s[0] + y * s[1], x * s[1] - y * s[0], R);
    const put = (
      x: number,
      y: number,
      turn: number,
      shape: Stone['shape'],
      size: Stone['size'],
    ): void => {
      stones.push({ dir: plain(side(x, y)), heading: heading + turn, size, lean: 0, shape, what: 'wall' }); // prettier-ignore
    };
    const top = height * TALL[edit.state] * tall.range(0.9, 1);
    put(along, 0, PI / 2, 'gable', [2 * across, 1.4, top]);
    // The far end has lost its gable more often than not.
    if (tall.chance(0.3))
      put(-along, 0, -PI / 2, 'gable', [2 * across, 1.3, top * tall.range(0.55, 0.8)]);
    else wall(side(-along, 0), heading + PI / 2, 2 * across, 1.2, 0.3 * height);
    pave(dir, heading, along - 0.8, across - 0.7, T.floor[edit.state]);
    const n = Math.max(3, Math.round((2 * along) / 6));
    const step = (2 * along) / n;
    for (let k = 0; k < n; k++)
      for (const e of [-1, 1])
        wall(side(-along + (k + 0.5) * step, e * across), heading, step + 0.2, 1.1, 0.45 * height);
    // Two rows of piers; the roof they held is gone, and some of them went with it.
    if (across > 5)
      for (let k = 1; k < n; k++)
        for (const e of [-1, 1])
          if (tall.nextFloat() < 0.35 + 0.6 * left.walls)
            put(-along + k * step, 0.48 * e * across, 0, 'pier', [
              1.5,
              1.5,
              0.42 * top * tall.range(0.35, 1),
            ]);
    if (tower) {
      const wide = clamp(0.3 * height, 4.5, 8);
      put(along - wide / 2 + 0.5, across + wide / 2 + 0.7, PI / 2, 'tower', [
        wide,
        wide,
        1.2 * top,
      ]);
    }
  }

  function house(
    dir: Vec3d,
    heading: number,
    along: number,
    across: number,
    sturdy: boolean,
  ): void {
    const delta = T.platform * (0.5 + 0.5 * left.bank);
    operators.push(raise(dir, { along, across, heading }, delta, 3.5, ref));
    const s = [sine(heading), cosine(heading)];
    const side = (x: number, y: number): Vec3d =>
      offsetBy(dir, x * s[0] + y * s[1], x * s[1] - y * s[0], R);
    if (sound.chance(T.floored)) pave(dir, heading, along - 0.6, across - 0.6, 0.5 * T.floor[edit.state]); // prettier-ignore
    const tall = along > 8 ? 7 : 3;
    // One in so many has kept its back wall and a side.
    if (sturdy) {
      whole(side(-along, 0), heading + PI / 2, 2 * across, 0.8, tall);
      whole(side(-0.2 * along, across), heading, 1.6 * along, 0.8, tall);
    }
    for (const e of [-1, 1]) {
      if (sturdy && e < 0) {
        for (const half of [-1, 1])
          wall(side((half * along) / 2, -across), heading, along, 0.8, tall);
        continue;
      }
      wall(side(e * along, 0), heading + PI / 2, 2 * across, 0.8, tall);
      // The long sides in two pieces each, so that a corner may be all that is left.
      for (const half of [-1, 1])
        if (!sturdy) wall(side((half * along) / 2, e * across), heading, along, 0.8, tall);
    }
  }
  const ways = Array.from({ length: gates }, (_, k) =>
    plain(at(gateAt(k), edit.radius + T.bank.top + T.bank.height / T.bank.tan)),
  );
  return { operators, stones, gates: ways, notes: [], clear, trees, graveyard };
}

interface Hall {
  /** Half its length and half its width (m). */
  along: number;
  across: number;
  height: number;
}
/** The plan of a hall so tall, no longer than there is room for. */
function hallOf(height: number, room: number): Hall {
  const along = Math.min(room, clamp(0.85 * height, 8, 21));
  return { along, across: clamp(0.36 * height, 4, 0.55 * along), height };
}

/** A house in the country: a yard with a gate, a range of rooms behind a row of piers, a wing and a bath. */
function villa(
  center: Vec3d,
  edit: { width: number; depth: number; state: TraceState },
  R: number,
  ref: number,
  r: Rng,
): Marks {
  const m = new Mason(center, r.range(0, 2 * PI), edit.state, R, ref, r);
  const [w, d] = [edit.width / 2, edit.depth / 2];
  // The yard's wall, open ahead.
  const run = (x0: number, y0: number, x1: number, y1: number): void => {
    const [dx, dy] = [x1 - x0, y1 - y0];
    const long = Math.sqrt(dx * dx + dy * dy);
    const n = Math.max(1, Math.round(long / 6));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      m.wall(x0 + t * dx, y0 + t * dy, dy === 0 ? PI / 2 : 0, long / n + 0.2, 0.7, 2.2);
    }
  };
  run(-w, -d, -w, d);
  run(w, -d, w, d);
  run(-w, -d, w, -d);
  run(-w, d, -3, d);
  run(3, d, w, d);
  for (const e of [-1, 1])
    m.put(3 * e, d, 0, { size: [1, 1, 3.4 * m.tall], lean: 0, shape: 'pier', what: 'wall' });
  // The range at the back: rooms side by side, the hall in the middle higher than the rest.
  const back = -d + 6.5;
  const room = (1.5 * w) / 5;
  const heading = m.heading;
  const platform = (x: number, y: number, across: number, along: number, delta: number): void => {
    m.operators.push(raise(m.at(x, y), { along, across, heading }, delta, 1.6, ref));
  };
  platform(0, back, 2.5 * room, 4.4, 0.6);
  for (let k = -2; k <= 2; k++) m.room(k * room, back, 3.8, room / 2, k === 0 ? 5 : 2.8, 0.6);
  const tall = 8 * TALL[edit.state];
  m.put(0, back - 3.8, PI / 2, {
    size: [room + 1.5, 0.9, tall],
    lean: 0,
    shape: 'gable',
    what: 'wall',
  });
  for (let x = -2.4 * room; x <= 2.4 * room; x += 3.1)
    if (r.nextFloat() < 0.3 + 0.6 * m.tall)
      m.put(x, back + 7, 0, {
        size: [0.6, 0.6, 3 * r.range(0.3, 1)],
        lean: 0,
        shape: 'pier',
        what: 'wall',
      });
  // A wing on one side of the court, and on the other the bath: a warm room and a round pool.
  const e = r.chance(0.5) ? 1 : -1;
  const long = Math.min(6, d - 9);
  m.room(e * (w - 5), 2, long, 2.8, 2.6, 0.6);
  const pool = m.at(-e * (w - 6), 1);
  // Dug deeper than its bottom lies: the ground's facets of 3 m would else come through the lining.
  const deep = 1.85;
  m.operators.push(raise(pool, { radius: 2.9 }, -deep, 1.2, ref));
  m.put(-e * (w - 6), 1, 0, { size: [6.4, 6.4, deep + 0.35], lean: 0, shape: 'basin', kept: 0.5 + 0.5 * m.tall, what: 'floor' }); // prettier-ignore
  const clear: Clearing[] = [{ a: plain(pool), b: plain(pool), reach: 3.6 }];
  // The hall in the middle is paved, and what is left of it in two rooms beside it.
  const pave = (x: number, y: number, along: number, across: number, kept: number): void => {
    m.put(x, y, 0, { size: [2 * along, 2 * across, 0.1], lean: 0, shape: 'floor', kept, what: 'floor' }); // prettier-ignore
    const far = Math.max(0, along - across);
    clear.push({ a: plain(m.at(x, y - far)), b: plain(m.at(x, y + far)), reach: across });
  };
  const floor = WRITER_TUNING.floor[edit.state];
  pave(0, back, 3.2, room / 2 - 0.5, floor);
  for (const k of [-1, 1]) pave(k * room, back, 3.2, room / 2 - 0.5, 0.6 * floor);
  m.room(-e * (w - 5), 1 + 3.3 + 3.6, 2.6, 2.6, 2.6, 0.6);
  m.rubble(0, back, 1.6 * room, 7);
  m.rubble(0, 0, 0.6 * w, 4);
  const gates = [plain(m.at(0, d + 4))];
  return { operators: m.operators, stones: m.stones, gates, notes: [], clear };
}

export function mound(
  center: Vec3d,
  edit: { height: number; radius: number; state: TraceState; kerb: boolean },
  R: number,
  ref: number,
  r: Rng,
): Marks {
  const { ditch } = WRITER_TUNING;
  const left = LEFT[edit.state];
  // Earth keeps its height better than walls do; most of what it loses fills the ditch.
  const height = edit.height * lerp(1, left.bank, 0.4);
  const deep = edit.height * ditch.deep * left.bank;
  const wide = edit.radius * ditch.wide;
  const flat = edit.radius * 0.16;
  const operators = [
    // The ditch is what the earth came from: a dished ring, by lowering a disc and filling it again.
    raise(center, { radius: edit.radius + wide * 0.5 }, -deep, wide * 0.5, ref),
    raise(center, { radius: edit.radius - wide * 0.2 }, deep, wide * 0.7, ref),
    raise(center, { radius: flat }, height, edit.radius - flat, ref),
  ];
  const stones: Stone[] = [];
  if (edit.kerb) {
    const n = Math.round((2 * PI * edit.radius) / 3.2);
    ringAt(center, edit.radius * 0.97, n, R, sine).forEach((d, k) => {
      if (r.nextFloat() > 0.35 + 0.65 * left.walls) return;
      stones.push({
        dir: plain(d),
        heading: (k / n) * 2 * PI + PI / 2,
        size: [r.range(1.4, 2.6), r.range(0.6, 1), r.range(0.7, 1.4)],
        lean: r.range(-0.2, 0.2),
        shape: 'boulder',
        what: 'kerb',
      });
    });
  }
  stones.push({
    dir: plain(center),
    heading: r.range(0, 2 * PI),
    size: [1.1, 0.55, 1.2 + 0.22 * edit.height],
    lean: r.range(0.04, 0.22) * (1.3 - left.tall),
    shape: 'standing',
    what: 'marker',
  });
  return { operators, stones, gates: [], notes: [] };
}

function road(
  line: RoadLine,
  edit: { width: number; state: TraceState },
  ground: Ground,
  ref: number,
  r: Rng,
): Marks {
  const T = WRITER_TUNING;
  const R = ground.radius;
  const left = LEFT[edit.state];
  const count = line.design.length;
  const point = (q: number): Vec3d =>
    new Vec3d(line.points[q * 3], line.points[q * 3 + 1], line.points[q * 3 + 2]);
  const operators: EditOperator[] = [];
  const stones: Stone[] = [];
  let kept = 0;
  let gone = 0;
  let crossings = 0;
  let q = 0;
  while (q < count - 1) {
    if (line.carried[q]) {
      if (q === 0 || !line.carried[q - 1]) crossings++;
      q++;
      continue;
    }
    // A stretch at a time: the plow, the forest and the slope took some of them whole.
    const want = T.stretch * r.range(0.5, 2);
    const here = r.nextFloat() < left.road;
    let end = q;
    let long = 0;
    while (end < count - 1 && !line.carried[end + 1] && long < want) {
      long +=
        Math.sqrt(
          point(end)
            .sub(point(end + 1))
            .lengthSq(),
        ) * R;
      end++;
    }
    if (end === q) {
      q++;
      continue;
    }
    if (here) kept += long;
    else gone += long;
    if (here) {
      const n = end - q + 1;
      const points = new Float64Array(n * 3);
      const elevation = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        points.set(plain(point(q + k)), k * 3);
        const h = ground.height(point(q + k));
        elevation[k] = clamp(line.design[q + k], h - T.cut, h + T.fill) + T.agger * left.bank;
      }
      operators.push(
        corridorOperator(
          {
            points,
            elevation,
            halfWidth: edit.width / 2 + 0.8,
            fillRun: 2.6,
            cutRun: 1.8,
            reach: edit.width / 2 + 16,
            fade: 6,
            priority: 0,
          },
          ref,
        ),
      );
      const [a, b] = [point(q), point(q + 1)];
      const [e, north] = [offsetBy(a, 1, 0, R), offsetBy(a, 0, 1, R)];
      const x = (b.dot(e) - b.dot(a)) * R;
      const y = (b.dot(north) - b.dot(a)) * R;
      const len = Math.sqrt(x * x + y * y) || 1;
      const off = edit.width / 2 + 2.2;
      stones.push({
        dir: plain(offsetBy(a, (off * y) / len, (-off * x) / len, R)),
        heading: r.range(0, 2 * PI),
        size: [0.6, 0.45, r.range(0.8, 1.6)],
        lean: r.range(0, 0.35),
        shape: 'standing',
        what: 'milestone',
      });
    }
    q = end;
  }
  const notes = [
    `${(kept / 1000).toFixed(1)} km of it can still be followed, ${(gone / 1000).toFixed(1)} km are gone`,
  ];
  if (crossings > 0)
    notes.push(
      `${crossings} crossings left open: the trace does not say what carried the road there`,
    );
  return { operators, stones, gates: [], notes };
}
