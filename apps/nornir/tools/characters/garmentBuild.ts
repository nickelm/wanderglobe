/**
 * Makes garments from their specs (P-051, section 7, source 2; `garmentSpec.ts`): grids of rings
 * and columns laid on a limb's surface (`garmentSurface.ts`), with rolled, cut or turned edges,
 * folds and overlapping plates. Each level is built anew with fewer rings and columns. The heavy
 * build is the same grid on the heavy body.
 */
import type { Rig } from '../../src/game/animation';
import { hashString64 } from '@nickelm/wanderglobe/core';
import { smoothstep } from '../../src/game/animation/math';
import type {
  BoneShares,
  End,
  GarmentPiece,
  GarmentSpec,
  Shoe,
  Studs,
  Weights,
  Wrap,
} from './garmentSpec';
import type { TriangleTree } from './fitGeometry';
import { copyWeights, growRegion } from './fitOver';
import { armsDown, evenWeights, hang, unhang } from './garmentHang';
import { buildShoe } from './garmentShoe';
import { between, isPaired, limbTree, Surface } from './garmentSurface';
import type { Side } from './garmentSurface';
import { levelsOf } from './simplify';
import { mergeMeshes, positionsAt, smoothNormals, vertexCount, weld } from './skinMesh';
import type { MeshData } from './skinMesh';
import type { Look } from './spec';
import type { DyeChannel } from '../../src/game/items';
import { BODY_REGIONS } from '../../src/game/items';
import { MAIL, stripOf, stripUv } from './specTexture';
import type { Strip } from './specTexture';

export type GarmentLevel = 0 | 1 | 2;

/** What the garments of one frame are laid on. */
export interface Wearer {
  rig: Rig;
  /** The fitted body with its regions (`cutRegions`). */
  body: MeshData;
  /** Every part made so far, by id: what a garment may be worn over. */
  worn: Pick<ReadonlyMap<string, MeshData>, 'get'>;
  /** Trees made once for all garments of the frame. */
  trees?: Map<string, TriangleTree>;
}

const RAD = Math.PI / 180;

/** A ring of the grid: where, how far out, how light; `scale` draws it in toward the middle. */
interface Row {
  /** Length along the limb (m). */
  t: number;
  /** Rise over the piece's own profile, and whether that profile is added at all. */
  off: number;
  tone: number | null;
  scale: number;
}
interface Col {
  /** Radians. */
  angle: number;
  /** Along the ring beyond the angle (m), and the rise there. */
  beyond: number;
  off: number;
  tone: number | null;
  /** The fold's phase: 0 in the valley, 1 on the ridge. */
  fold: number;
}
/** Rings, or columns, of one stuff; `set` tells apart what a hard edge divides. */
interface Run<T> {
  list: T[];
  set: number;
  look?: Look;
  dye?: DyeChannel;
  /** Whether this run is a band or an edge of its own. */
  rim?: boolean;
}

/** The lines of an edge beyond the surface's end: along, rise, tone, and where a hard edge is. */
function edgeLines(
  end: End,
  thick: number,
  roll: number,
  level: GarmentLevel,
): { along: number; off: number; tone: number; scale?: number; hard?: boolean }[] {
  if (end === 'none') return [];
  const inner = -thick;
  if (level === 2) return end === 'cap' ? [{ along: roll, off: 0, tone: 0.5, scale: 0 }] : [];
  if (end === 'roll') {
    const r = roll;
    if (level === 1)
      return [
        { along: 0, off: 1.5 * r, tone: 0.98, hard: true },
        { along: 1.6 * r, off: 0.5 * r, tone: 0.75 },
        { along: 0.4 * r, off: inner, tone: 0.05 },
      ];
    return [
      { along: 0, off: 1.0 * r, tone: 0.7, hard: true },
      { along: 0.5 * r, off: 1.75 * r, tone: 0.98 },
      { along: 1.45 * r, off: 1.55 * r, tone: 0.9 },
      { along: 1.9 * r, off: 0.6 * r, tone: 0.6 },
      { along: 1.3 * r, off: -0.3 * r, tone: 0.25 },
      { along: -1.5 * r, off: Math.min(inner, -0.5 * r), tone: 0.03 },
    ];
  }
  if (end === 'plate') {
    const b = Math.min(thick * 0.6, 0.002);
    const lines = [
      { along: b, off: -b, tone: 1, hard: true },
      { along: b, off: inner, tone: 0.55 },
      { along: -0.012, off: inner - 0.001, tone: 0.03, hard: true },
    ];
    return level === 1 ? [lines[0], { ...lines[2], hard: false }] : lines;
  }
  if (end === 'hem') {
    if (level === 1) return [{ along: -0.004, off: inner, tone: 0.05, hard: true }];
    return [
      { along: 0.0015, off: inner * 0.5, tone: 0.75 },
      { along: 0, off: inner, tone: 0.3 },
      // Short, for it is straight where the cloth over it is round.
      { along: -0.014, off: inner - 0.003, tone: 0.05, hard: true },
    ];
  }
  const d = roll;
  return level === 1
    ? [
        { along: 0.6 * d, off: 0, tone: 0.55, scale: 0.78 },
        { along: d, off: 0, tone: 0.4, scale: 0 },
      ]
    : [
        { along: 0.4 * d, off: 0, tone: 0.6, scale: 0.92 },
        { along: 0.75 * d, off: 0, tone: 0.55, scale: 0.66 },
        { along: 0.95 * d, off: 0, tone: 0.45, scale: 0.35 },
        { along: d, off: 0, tone: 0.4, scale: 0 },
      ];
}

const hash = (key: string): number => Number(hashString64(key) & 0xffffffffn) / 4294967296;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export async function buildGarment(
  spec: GarmentSpec,
  wearer: Wearer,
): Promise<{ levels: MeshData[] }> {
  const levels: MeshData[][] = [[], [], []];
  let hanging: ReturnType<typeof withArmsDown> | null = null;
  for (const [i, piece] of spec.pieces.entries()) {
    const key = `${spec.id}/${i}`;
    if (piece.type === 'skin') {
      (await skinPiece(piece, wearer)).forEach((m, l) => levels[l].push(m));
      continue;
    }
    if (piece.type === 'shoe') {
      for (const side of ['l', 'r'] as const)
        shoe(piece, side, wearer).forEach((m, l) => levels[l].push(m));
      continue;
    }
    if (piece.type === 'wrap' && piece.axis === 'cape') {
      const { palette, body, worn } = (hanging ??= withArmsDown(wearer));
      const own = levels[0].map((m) => hang(m, palette));
      wrapLevels(piece, 'l', { rig: wearer.rig, body, worn }, key, own).forEach((m, l) =>
        levels[l].push(unhang(evenWeights(m, wearer.rig.count), palette)),
      );
      continue;
    }
    for (const side of isPaired(piece.axis) ? (['l', 'r'] as const) : (['l'] as const))
      if (piece.type === 'studs') levels[0].push(studs(piece, side, wearer));
      else wrapLevels(piece, side, wearer, key, levels[0]).forEach((m, l) => levels[l].push(m));
  }
  const one = spec.bone ? wearer.rig.index(spec.bone) : -1;
  if (spec.bone && one < 0) throw new Error(`${spec.id}: no bone ${spec.bone}`);
  return {
    levels: levels.map((list) => {
      const m = mergeMeshes(list);
      if (one < 0) return m;
      // A rigid piece follows its bone alone, and the build does not change a head.
      const { buildPosition: _p, buildNormal: _n, ...rigid } = m;
      return {
        ...rigid,
        joints: m.joints.map((_, k) => (k % 4 === 0 ? one : 0)),
        weights: m.weights.map((_, k) => (k % 4 === 0 ? 1 : 0)),
      };
    }),
  };
}

/** The body and all that is worn with the arms hanging, each made when it is asked for. */
function withArmsDown({ rig, body, worn }: Wearer) {
  const palette = armsDown(rig);
  const made = new Map<string, MeshData>();
  const get = (id: string) => {
    const own = worn.get(id);
    const m = made.get(id) ?? (own && hang(own, palette));
    if (m) made.set(id, m);
    return m;
  };
  return { palette, body: hang(body, palette), worn: { get } };
}

/** A wrap at each level it has, laid on the body and on `own`, what the garment has so far. */
function wrapLevels(
  piece: Wrap,
  side: Side,
  wearer: Wearer,
  key: string,
  own: readonly MeshData[],
): MeshData[] {
  const line = Surface.line(wearer.rig, piece.axis, side);
  const [first, last] = [piece.profile[0], piece.profile[piece.profile.length - 1]];
  const pair = surfaces(
    piece,
    side,
    wearer,
    Surface.lengthOf(line, first[0]),
    Surface.lengthOf(line, last[0]),
    own,
  );
  return ([0, 1, 2] as const)
    .filter((level) => level <= (piece.until ?? 2))
    .map((level) => wrap(piece, side, level, wearer, key, pair));
}

/** A shoe at each level, over the foot and what is worn on the shin. */
function shoe(piece: Shoe, side: Side, wearer: Wearer): MeshData[] {
  const { rig, body, worn } = wearer;
  const leg = Surface.line(rig, 'leg', side);
  const top = -Surface.lengthOf(leg, piece.top);
  const under = [
    limbOnly(body, rig, 'foot', side),
    ...(piece.over ?? []).map((id) => limbOnly(worn.get(id)!, rig, 'foot', side)),
  ];
  const builds = [0, 1].map((build) => {
    const m = mergeMeshes(under.map(({ region: _, ...u }) => u));
    const position = positionsAt(m, build);
    const index: number[] = [];
    for (let t = 0; t < m.index.length; t += 3) {
      const own = Array.from(m.index.subarray(t, t + 3));
      // The shin above the shoe does not widen it.
      if (own.every((v) => position[v * 3 + 1] < top + 0.02)) index.push(...own);
    }
    return { position, index };
  });
  const ankle = leg.p[2];
  return ([0, 1, 2] as const).map((level) => {
    const raw = buildShoe(piece, level, builds, [ankle[0], ankle[2]], top);
    const n = raw.position.length / 3;
    const m: MeshData = {
      position: Float32Array.from(raw.position),
      normal: new Float32Array(n * 3),
      uv: Float32Array.from(raw.uv),
      joints: new Uint8Array(n * 4),
      weights: new Float32Array(n * 4),
      index: Uint32Array.from(raw.index),
    };
    finish(m, raw.heavy, raw.groups);
    return copyWeights(m, under[0]);
  });
}

/** The body's own surface moved outward, thinned out by the simplifier. */
async function skinPiece(
  piece: Extract<GarmentPiece, { type: 'skin' }>,
  { body, rig }: Wearer,
): Promise<MeshData[]> {
  const wanted = new Set(piece.regions.map((r) => BODY_REGIONS.indexOf(r)));
  const grown = growRegion(
    body,
    (t) => wanted.has(body.region![body.index[t * 3]]),
    () => piece.height,
  );
  const strip = stripOf(piece.look, piece.dye);
  const [dark, light] = piece.tone ?? [0.25, 0.75];
  const uv = new Float32Array(grown.uv.length);
  const armY = rig.restModelT[rig.index('upperarm_l') * 3 + 1] - 0.13;
  const waist = rig.restModelT[rig.index('spine_01') * 3 + 1];
  for (let i = 0; i < uv.length / 2; i++) {
    const p = grown.position.subarray(i * 3, i * 3 + 3);
    const n = grown.normal.subarray(i * 3, i * 3 + 3);
    // Along the limb; round it from the shaded side to the lit one.
    const arm = p[1] > armY && Math.abs(p[0]) > 0.12;
    const along = arm ? Math.abs(p[0]) : waist - p[1];
    const lit = arm ? 0.5 + 0.5 * n[1] : 0.5 + 0.35 * n[2] + 0.15 * Math.abs(n[0]);
    uv.set(stripUv(strip, along, dark + (light - dark) * lit), i * 2);
  }
  // The simplifier weighs uvs by the sheet's scale; the strip's are small, so they do not hold it.
  const levels = await levelsOf(
    { ...grown, uv },
    piece.triangles.map((triangles, i) => ({ triangles, rough: i === 2 })),
  );
  return levels.map((l) => l.mesh);
}

function surfaces(
  piece: Wrap | Studs,
  side: Side,
  { rig, body, worn, trees }: Wearer,
  from: number,
  to: number,
  own: readonly MeshData[] = [],
): [Surface, Surface] {
  const { axis } = piece;
  const options = {
    taut: piece.type === 'studs' || (piece.taut ?? true),
    smooth: piece.smooth ?? 0.02,
    hang:
      piece.type === 'wrap' && piece.hang !== undefined
        ? Surface.lengthOf(Surface.line(rig, axis, side), piece.hang)
        : undefined,
  };
  const made = piece.over?.includes('this')
    ? mergeMeshes(own.map(({ region: _, ...m }) => m))
    : null;
  return [0, 1].map((build) => {
    const under = ['body', ...(piece.over ?? [])].map((id) => {
      if (id === 'this') return limbTree(made!, rig, axis, side, build);
      const key = [id, axis, side, build].join('/');
      const ready = trees?.get(key);
      if (ready) return ready;
      const m = id === 'body' ? body : worn.get(id);
      if (!m) throw new Error(`garment: ${id} is not made yet, nothing can lie over it`);
      const tree = limbTree(m, rig, axis, side, build);
      trees?.set(key, tree);
      return tree;
    });
    return new Surface(rig, axis, side, under, from, to, options);
  }) as [Surface, Surface];
}

function wrap(
  piece: Wrap,
  side: Side,
  level: GarmentLevel,
  wearer: Wearer,
  key: string,
  pair: [Surface, Surface],
): MeshData {
  const line = Surface.line(wearer.rig, piece.axis, side);
  const profile = piece.profile.map(([at, off]) => [Surface.lengthOf(line, at), off] as const);
  const first = profile[0][0];
  const last = profile[profile.length - 1][0];
  const way = last > first ? 1 : -1;
  const base = pair[0];
  const [ends, thick, roll] = [
    piece.ends ?? (['none', 'none'] as const),
    piece.thick ?? 0.003,
    piece.roll ?? 0.005,
  ];
  const strip = stripOf(piece.look, piece.dye);
  const lamesNow = piece.lames && level < 2 ? piece.lames : null;
  const [dark, light] = piece.tone ?? [0.2, 0.8];

  // ---- Rings ----
  let set = 0;
  const rows: Run<Row>[] = [];
  const row = (t: number, off = 0, tone: number | null = null, scale = 1): Row => ({
    t,
    off,
    tone,
    scale,
  });
  const steps = (a: number, b: number): number[] => {
    // Every place of the profile between, and more where they lie far apart.
    const knots = [
      a,
      ...profile.map(([t]) => t).filter((t) => (t - a) * way > 1e-4 && (b - t) * way > 1e-4),
      b,
    ];
    if (level === 2) return knots;
    const step = (piece.step ?? 0.05) * (level === 1 ? 1.8 : 1);
    return knots.flatMap((t, i) => {
      if (i === 0) return [t];
      const n = Math.max(1, Math.round(Math.abs(t - knots[i - 1]) / step));
      return Array.from({ length: n }, (_, k) => knots[i - 1] + ((k + 1) / n) * (t - knots[i - 1]));
    });
  };
  const bandAt = (on: 'start' | 'end') => piece.bands?.find((b) => b.on.includes(on));
  const bandWidth = (on: 'start' | 'end') => (level < 2 ? (bandAt(on)?.width ?? 0) : 0);
  const edge = (at: number, dir: number, end: End, lift: number, of: Partial<Run<Row>>) => {
    let run: Run<Row> | null = null;
    let before: Row | null = null;
    for (const l of edgeLines(end, thick, roll, level)) {
      const next = row(at + dir * l.along, lift + l.off, l.tone, l.scale ?? 1);
      if (!run || l.hard) {
        const start: Row = before ?? row(at, lift, 1);
        run = { list: [start], set: end === 'cap' ? 0 : ++set, rim: true, ...of };
        rows.push(run);
      }
      run.list.push(next);
      before = next;
    }
  };
  const bandRun = (on: 'start' | 'end', a: number, b: number): Partial<Run<Row>> => {
    const band = bandAt(on);
    if (!band || level === 2) return {};
    const lift = band.lift ?? 0.0015;
    const [lo, hi] = on === 'start' ? [0.92, 0.12] : [0.12, 0.92];
    const of = { look: band.look, dye: band.dye };
    rows.push({ list: [row(a, lift, lo), row(b, lift, hi)], set: ++set, rim: true, ...of });
    return of;
  };
  const mainFrom = first + way * bandWidth('start');
  const mainTo = last - way * bandWidth('end');
  if (ends[0] !== 'none') {
    const lift = bandAt('start') && level < 2 ? (bandAt('start')!.lift ?? 0.0015) : 0;
    const of =
      bandAt('start') && level < 2
        ? { look: bandAt('start')!.look, dye: bandAt('start')!.dye }
        : {};
    const at = rows.length;
    edge(first, -way, ends[0], lift, of);
    // From the inside out, so that all rings run one way.
    const own = rows.splice(at).reverse();
    for (const r of own) r.list.reverse();
    rows.push(...own);
  }
  if (bandWidth('start') > 0) bandRun('start', first, mainFrom);
  const rings = piece.look === 'mail';
  if (rings) {
    // Each run of rings is one height of the strip.
    const rowLength = (strip.length / MAIL.around) * MAIL.rows;
    const n = Math.max(1, Math.round(pathLength(base, mainFrom, mainTo) / rowLength));
    const all = level === 2 ? steps(mainFrom, mainTo) : evenPath(base, mainFrom, mainTo, n);
    const parts = level === 2 ? 1 : Math.max(1, Math.round(rowLength / (piece.step ?? rowLength)));
    for (let i = 0; i + 1 < all.length; i++)
      rows.push({
        list: Array.from({ length: parts + 1 }, (_, k) =>
          row(
            all[i] + (k / parts) * (all[i + 1] - all[i]),
            0,
            level === 2 ? 0.5 + 0.05 * k : k / parts,
          ),
        ),
        set: 0,
      });
  } else if (lamesNow) {
    const { count, rise } = lamesNow;
    for (let i = 0; i < count; i++) {
      const at = (k: number) => mainFrom + (k / count) * (mainTo - mainFrom);
      const [a, b] = [at(i), at(i + 1)];
      const lip = Math.min(0.006, Math.abs(b - a) * 0.2);
      const own = ++set;
      const list = [row(a, 0, 0.12)];
      if (level === 0)
        list.push(row((a + b) / 2, rise * 0.55, 0.42), row(b - way * lip, rise, 0.72));
      list.push(row(b, rise * (level === 0 ? 0.8 : 1), 0.99));
      rows.push({ list, set: own });
      if (i + 1 < count)
        rows.push({
          list: [row(b, rise * 0.8, 0.4), row(b - way * 0.001, 0, 0)],
          set: ++set,
          rim: true,
        });
    }
  } else {
    const all = steps(mainFrom, mainTo);
    const whole = Math.abs(mainTo - mainFrom);
    rows.push({
      list: all.map((t) => row(t, 0, dark + (light - dark) * (Math.abs(t - mainFrom) / whole))),
      set: 0,
    });
  }
  const lastLift = lamesNow ? lamesNow.rise * 0.8 : 0;
  if (bandWidth('end') > 0) {
    const of = bandRun('end', mainTo, last);
    edge(last, way, ends[1], bandAt('end')!.lift ?? 0.0015, of);
  } else edge(last, way, ends[1], lastLift, {});

  // ---- Columns ----
  const span = (t: number): [number, number] => {
    const a = piece.around;
    if (!a) return [0, 2 * Math.PI];
    if (typeof a[0] === 'number') return [(a[0] as number) * RAD, (a[1] as number) * RAD];
    const list = (a as readonly (readonly [number, number, number])[]).map(
      ([at, from, to]) => [Surface.lengthOf(line, at), from, to] as const,
    );
    return [
      between(
        list.map(([q, f]) => [q, f]),
        t,
      ) * RAD,
      between(
        list.map(([q, , g]) => [q, g]),
        t,
      ) * RAD,
    ];
  };
  const open = piece.around !== undefined;
  const around = meanAround(base, mainFrom, mainTo, open ? span : null);
  const folds = piece.folds && level < 2 ? piece.folds : null;
  // Fractions of the span; folds make their own.
  const shares: { s: number; fold: number }[] = [];
  if (folds) {
    const per = level === 0 ? 4 : 2;
    const widths = Array.from({ length: folds.count }, (_, i) => 0.7 + 0.6 * hash(`${key}/w${i}`));
    const total = widths.reduce((a, b) => a + b, 0);
    let s = 0;
    widths.forEach((w, i) => {
      const deep = 0.6 + 0.4 * hash(`${key}/d${i}`);
      const shape = per === 4 ? [0, 0.62 * deep, deep, 0.5 * deep] : [0, deep];
      shape.forEach((fold, k) => shares.push({ s: s + ((k / per) * w) / total, fold }));
      s += w / total;
    });
    shares.push({ s: 1, fold: 0 });
  } else {
    const n = Math.max(6, Math.round(piece.sides * [1, 0.6, 0.4][level]));
    const waves = Math.max(1, Math.min(n / 4, Math.round(around / WAVE)));
    for (let i = 0; i <= n; i++)
      shares.push({ s: i / n, fold: 0.5 - 0.5 * Math.cos((i / n) * 2 * Math.PI * waves) });
  }
  const cols: Run<Col>[] = [];
  let colSet = 0;
  const col = (s: number, beyond = 0, off = 0, tone: number | null = null, fold = 0.5): Col => ({
    angle: s,
    beyond,
    off,
    tone,
    fold,
  });
  const sideBand = piece.bands?.find((b) => b.on.includes('sides'));
  const lift = sideBand && level < 2 ? (sideBand.lift ?? 0.0015) : 0;
  const bandLook = sideBand && level < 2 ? { look: sideBand.look, dye: sideBand.dye } : {};
  const side0 = (s: number, dir: number): Run<Col>[] => {
    const out: Run<Col>[] = [];
    let run: Run<Col> | null = null;
    let before: Col | null = null;
    for (const l of edgeLines(piece.edge ?? 'none', thick, roll, level)) {
      const next = col(s, dir * l.along, lift + l.off, l.tone);
      if (!run || l.hard) {
        run = { list: [before ?? col(s, 0, lift, 1)], set: ++colSet, rim: true, ...bandLook };
        out.push(run);
      }
      run.list.push(next);
      before = next;
    }
    return out;
  };
  if (open) {
    const own = side0(0, -1).reverse();
    for (const r of own) r.list.reverse();
    cols.push(...own);
  }
  if (sideBand && level < 2)
    cols.push({
      list: [col(0, 0, lift, 0.92), col(0, sideBand.width, lift, 0.12)],
      set: ++colSet,
      rim: true,
      ...bandLook,
    });
  const main = shares.map(({ s, fold }) => col(s, 0, 0, null, fold));
  if (sideBand && level < 2) {
    main[0].beyond = sideBand.width;
    main[main.length - 1].beyond = -sideBand.width;
  }
  cols.push({ list: main, set: 0 });
  if (sideBand && level < 2)
    cols.push({
      list: [col(1, -sideBand.width, lift, 0.12), col(1, 0, lift, 0.92)],
      set: ++colSet,
      rim: true,
      ...bandLook,
    });
  if (open) cols.push(...side0(1, 1));

  // ---- Vertices ----
  const foldDepth = (piece.folds?.depth ?? []).map(
    ([at, d]) => [Surface.lengthOf(line, at), d] as const,
  );
  const fold = folds ? foldDepth : null;
  const bumps = (piece.bumps ?? []).map((b) => ({ ...b, t: Surface.lengthOf(line, b.at) }));
  type More = (t: number, share: number) => number;
  const place = (s: Surface, r: Row, c: Col, more?: More): [number, number, number] => {
    const [from, to] = span(r.t);
    const flat = s.angleAt(r.t, from, to, c.angle);
    const angle = flat + c.beyond / Math.max(s.radiusAt(r.t, flat), 0.01);
    let off = between(profile, r.t) + r.off + c.off + (more?.(r.t, c.angle) ?? 0);
    if (fold) off += c.fold * between(fold, r.t);
    // Far off a skirt has no folds, but it is no thinner.
    else if (piece.folds) off += 0.7 * between(foldDepth, r.t);
    for (const b of bumps) {
      const turn = Math.abs(((angle / RAD - b.angle + 540) % 360) - 180) / b.wide;
      const along = (r.t - b.t) / b.long;
      off += b.rise * Math.exp(-(turn * turn + along * along));
    }
    const p = s.on(r.t, angle);
    const n = s.normal(r.t, angle);
    const o = s.middle(r.t);
    const out = [0, 1, 2].map((k) => {
      const q = p[k] + off * n[k];
      return r.scale === 1 ? q : o[k] + r.scale * (q - o[k]);
    }) as [number, number, number];
    // A sole is flat, and no lower than the packs' boots have it.
    if (piece.axis === 'foot') out[1] = Math.max(out[1], SOLE - 0.4 * Math.max(0, SOLE - out[1]));
    return out;
  };
  const lines = [...new Set(rows.filter((r) => !r.rim).flatMap((r) => r.list.map((q) => q.t)))];
  const mores = pair.map((s) => clearance(s, lines, main, !open, (t, c) => place(s, row(t), c)));
  const repeats = Math.max(1, Math.round((around / strip.length) * MAIL.around));
  const position: number[] = [];
  const heavy: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const groups: number[] = [];
  const plates: number[] = [];
  const along: number[] = [];
  let plate = 0;
  for (const rr of rows) {
    if (!rr.rim) plate++;
    for (const cc of cols) {
      const paint = cc.look ? cc : rr;
      const st = paint.look ? stripOf(paint.look, paint.dye!) : strip;
      const start = position.length / 3;
      for (const r of rr.list)
        for (const c of cc.list) {
          position.push(...place(pair[0], r, c, mores[0]));
          heavy.push(...place(pair[1], r, c, mores[1]));
          uv.push(...paintAt(st, r, c, rr, cc));
          groups.push(rr.set * 64 + cc.set);
          plates.push(plate);
          along.push(r.t);
        }
      const wide = cc.list.length;
      for (let i = 0; i + 1 < rr.list.length; i++)
        for (let k = 0; k + 1 < wide; k++) {
          const a = start + i * wide + k;
          const quad = [a, a + 1, a + wide, a + 1, a + wide + 1, a + wide];
          for (let q = 0; q < 6; q += 3) {
            const [x, y, z] = quad.slice(q, q + 3);
            if (areaOf(position, x, y, z) > 1e-9) index.push(x, y, z);
          }
        }
    }
  }
  function paintAt(st: Strip, r: Row, c: Col, rr: Run<Row>, cc: Run<Col>): [number, number] {
    const [from, to] = span(r.t);
    const share = clamp01(c.angle + c.beyond / Math.max(around, 0.01));
    const grain =
      st.look === 'cloth' || st.look === 'leather' || (st.look === 'steel' && !lamesNow);
    if (st.look === 'mail') {
      // Whole rings round the limb, whole rows in the strip.
      return stripUv(st, ((share * repeats) / MAIL.around) * st.length, r.tone ?? 0.5);
    }
    if (cc.rim && cc.look) return stripUv(st, Math.abs(r.t - first), c.tone ?? 0.5);
    if (rr.rim || cc.rim || !grain)
      return stripUv(
        st,
        rr.rim || !cc.rim ? (share * (to - from) * around) / (2 * Math.PI) : Math.abs(r.t - first),
        Math.min(r.tone ?? 1, cc.rim ? (c.tone ?? 1) : 1),
      );
    // Cloth hangs along its grain: dark in the folds, light on their ridges.
    // The grain slants over the folds, else all would have the same marks at the same height.
    const slant = piece.folds
      ? share * st.length * Math.max(1, Math.round((0.35 * around) / st.length))
      : 0;
    return stripUv(st, Math.abs(r.t - first) + slant, dark + (light - dark) * c.fold);
  }
  const m: MeshData = {
    position: Float32Array.from(position),
    normal: new Float32Array(position.length),
    uv: Float32Array.from(uv),
    joints: new Uint8Array((position.length / 3) * 4),
    weights: new Float32Array((position.length / 3) * 4),
    index: facingOut(pair[0], position, index, along),
  };
  finish(m, heavy, groups);
  return weigh(m, piece.weights ?? 'skin', piece, side, wearer, along, plates);
}

/** The width of a light and a dark stripe round a piece without folds (m). */
const WAVE = 0.24;

/** The lowest a sole reaches (m). */
const SOLE = -0.002;

/**
 * How much further out the grid's points must stand so that the flat faces between them clear the
 * round surface they span.
 */
function clearance(
  s: Surface,
  ts: readonly number[],
  cols: readonly Col[],
  closed: boolean,
  place: (t: number, c: Col) => [number, number, number],
): (t: number, share: number) => number {
  const wide = cols.length;
  const grid = ts.map((t) => cols.map((c) => place(t, c)));
  const more = new Float64Array(ts.length * wide);
  for (let i = 0; i + 1 < ts.length; i++)
    for (let k = 0; k + 1 < wide; k++) {
      const corner = [i * wide + k, i * wide + k + 1, (i + 1) * wide + k, (i + 1) * wide + k + 1];
      const p = [grid[i][k], grid[i][k + 1], grid[i + 1][k], grid[i + 1][k + 1]];
      for (const f of [0, 0.25, 0.5, 0.75, 1])
        for (const g of [0, 0.25, 0.5, 0.75, 1]) {
          const mix = (a: number, b: number) => a + g * (b - a);
          const [a, b] = [cols[k], cols[k + 1]];
          const t = ts[i] + f * (ts[i + 1] - ts[i]);
          const c = {
            ...a,
            angle: mix(a.angle, b.angle),
            beyond: mix(a.beyond, b.beyond),
            fold: mix(a.fold, b.fold),
          };
          const q = place(t, c);
          const w = [(1 - f) * (1 - g), (1 - f) * g, f * (1 - g), f * g];
          const o = s.middle(t);
          const d = q.map((v, x) => v - o[x]);
          const l = Math.hypot(...d) || 1;
          let short = 0;
          for (let x = 0; x < 3; x++)
            short += ((q[x] - w.reduce((sum, v, y) => sum + v * p[y][x], 0)) * d[x]) / l;
          for (let y = 0; y < 4; y++)
            if (w[y] > 0) more[corner[y]] = Math.max(more[corner[y]], short);
        }
    }
  if (closed)
    for (let i = 0; i < more.length; i += wide)
      more[i] = more[i + wide - 1] = Math.max(more[i], more[i + wide - 1]);
  const up = ts.length < 2 || ts[1] > ts[0];
  return (t, share) => {
    let i = 0;
    while (i < ts.length - 2 && (up ? t > ts[i + 1] : t < ts[i + 1])) i++;
    let k = 0;
    while (k < wide - 2 && share > cols[k + 1].angle) k++;
    const f = ts.length < 2 ? 0 : clamp01((t - ts[i]) / (ts[i + 1] - ts[i]));
    const g = clamp01((share - cols[k].angle) / (cols[k + 1].angle - cols[k].angle));
    const at = (a: number, b: number) => more[Math.min(a, ts.length - 1) * wide + b];
    return (
      (1 - f) * ((1 - g) * at(i, k) + g * at(i, k + 1)) +
      f * ((1 - g) * at(i + 1, k) + g * at(i + 1, k + 1))
    );
  };
}

const areaOf = (p: readonly number[], a: number, b: number, c: number): number => {
  const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]);
  const v = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
  return Math.hypot(
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  );
};

/** The triangles turned so that the piece as a whole faces away from the limb. */
function facingOut(
  s: Surface,
  p: readonly number[],
  index: readonly number[],
  along: readonly number[],
): Uint32Array {
  let sum = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]);
    const v = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
    const o = s.middle(along[a]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let k = 0; k < 3; k++) sum += n[k] * (p[a * 3 + k] - o[k]);
  }
  const out = Uint32Array.from(index);
  if (sum < 0)
    for (let i = 0; i < out.length; i += 3) [out[i + 1], out[i + 2]] = [out[i + 2], out[i + 1]];
  return out;
}

/** Normals at both builds, smooth within a group of rings and columns and hard between them. */
function finish(m: MeshData, heavy: readonly number[], groups: readonly number[]): void {
  const at = new Map<string, number>();
  const { id } = weld(m.position);
  const of = id.map((p, i) => {
    const key = `${p}/${groups[i]}`;
    let v = at.get(key);
    if (v === undefined) at.set(key, (v = at.size));
    return v;
  });
  m.normal = smoothNormals(m.position, m.index, of);
  const other = Float32Array.from(heavy);
  const n = smoothNormals(other, m.index, of);
  m.buildPosition = other.map((v, i) => v - m.position[i]);
  m.buildNormal = n.map((v, i) => v - m.normal[i]);
}

/** The length of the piece's front, side and back from one place to another, averaged (m). */
function pathLength(s: Surface, from: number, to: number): number {
  let sum = 0;
  const n = 40;
  for (const a of [0, 0.5 * Math.PI, Math.PI, 1.5 * Math.PI])
    for (let i = 0; i < n; i++) {
      const [p, q] = [i, i + 1].map((k) => s.on(from + (k / n) * (to - from), a));
      sum += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 4;
    }
  return sum;
}

/** Places with equal lengths of surface between them. */
function evenPath(s: Surface, from: number, to: number, count: number): number[] {
  const n = 200;
  const at = [0];
  for (let i = 0; i < n; i++)
    at.push(
      at[i] + pathLength(s, from + (i / n) * (to - from), from + ((i + 1) / n) * (to - from)),
    );
  return Array.from({ length: count + 1 }, (_, k) => {
    const want = (k / count) * at[n];
    let i = 0;
    while (i < n - 1 && at[i + 1] < want) i++;
    const f = (want - at[i]) / (at[i + 1] - at[i] || 1);
    return from + ((i + clamp01(f)) / n) * (to - from);
  });
}

/** The mean length round the piece (m). */
function meanAround(
  s: Surface,
  from: number,
  to: number,
  span: ((t: number) => [number, number]) | null,
): number {
  let sum = 0;
  for (let r = 0; r <= 8; r++) {
    const t = from + (r / 8) * (to - from);
    const [a, b] = span ? span(t) : [0, 2 * Math.PI];
    for (let i = 0; i < 48; i++) {
      const [p, q] = [i, i + 1].map((k) => s.on(t, a + (k / 48) * (b - a)));
      sum += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 9;
    }
  }
  return sum;
}

// ---- Weights ----

type Shares = Map<number, number>;

function putShares(m: MeshData, v: number, shares: Shares): void {
  const top = [...shares]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 4)
    .filter(([, w]) => w > 1e-3);
  const total = top.reduce((s, [, w]) => s + w, 0);
  for (let k = 0; k < 4; k++) {
    m.joints[v * 4 + k] = top[k]?.[0] ?? 0;
    m.weights[v * 4 + k] = top[k] ? top[k][1] / total : 0;
  }
}

function weigh(
  m: MeshData,
  way: Weights,
  piece: Wrap | Studs,
  side: Side,
  { rig, body }: Wearer,
  along: readonly number[],
  plates: readonly number[],
): MeshData {
  const n = vertexCount(m);
  const bone = (name: string): number => {
    const i = rig.index(name.replace(/_s$/, `_${side}`));
    if (i < 0) throw new Error(`garment: no bone ${name}`);
    return i;
  };
  const add = (s: Shares, b: number, w: number) => s.set(b, (s.get(b) ?? 0) + w);
  if (way === 'skin' || way === 'ring' || way === 'plate') {
    const out = copyWeights(m, limbOnly(body, rig, piece.axis, side));
    if (way === 'skin') return out;
    const sums = new Map<string, Shares>();
    const key = (i: number) => (way === 'plate' ? `${plates[i]}` : along[i].toFixed(3));
    for (let i = 0; i < n; i++) {
      const s = sums.get(key(i)) ?? new Map<number, number>();
      sums.set(key(i), s);
      for (let k = 0; k < 4; k++) add(s, out.joints[i * 4 + k], out.weights[i * 4 + k]);
    }
    for (let i = 0; i < n; i++) putShares(out, i, sums.get(key(i))!);
    return out;
  }
  const line = Surface.line(rig, piece.axis, side);
  const HALF = 0.11;
  const leftOf = (x: number, half = HALF) => smoothstep(-half, half, x);
  const mix = (list: readonly (readonly [number, BoneShares])[], t: number, x: number): Shares => {
    const at = list.map(([q]) => Surface.lengthOf(line, q));
    const s: Shares = new Map();
    list.forEach((_, i) => {
      const tent = between(
        at.map((q, k) => [q, k === i ? 1 : 0] as const).sort((a, b) => a[0] - b[0]),
        t,
      );
      if (tent > 0)
        for (const [name, w] of Object.entries(list[i][1]))
          if (name.endsWith('_*')) {
            add(s, bone(name.replace('*', 'l')), tent * w * leftOf(x));
            add(s, bone(name.replace('*', 'r')), tent * w * (1 - leftOf(x)));
          } else add(s, bone(name), tent * w);
    });
    return s;
  };
  if (!('skirt' in way)) {
    for (let i = 0; i < n; i++) putShares(m, i, mix(way, along[i], m.position[i * 3]));
    return m;
  }
  const {
    from,
    leg,
    calf,
    within = 0.3,
    split = HALF,
    knee: [over, under] = [0.12, -0.25],
  } = way.skirt;
  const [wide, narrow] = typeof split === 'number' ? [split, split] : split;
  const near = copyWeights(m, body);
  const start = Surface.lengthOf(line, from);
  const knee = Surface.lengthOf(line, 2);
  for (let i = 0; i < n; i++) {
    const [x, y] = [m.position[i * 3], along[i]];
    const down = leg * smoothstep(0, within, start - y);
    const below = smoothstep(over, under, y - knee);
    const low = calf * below;
    const left = leftOf(x, wide + (narrow - wide) * below);
    const s: Shares = new Map();
    const own = smoothstep(-0.1, 0, y - start) * (1 - down);
    for (let k = 0; k < 4; k++) add(s, near.joints[i * 4 + k], near.weights[i * 4 + k] * own);
    add(s, bone('pelvis'), 1 - down - own);
    for (const [w, e] of [
      [left, 'l'],
      [1 - left, 'r'],
    ] as const) {
      add(s, bone(`thigh_${e}`), down * w * (1 - low));
      add(s, bone(`calf_${e}`), down * w * low);
    }
    putShares(m, i, s);
  }
  return m;
}

/** The part of the body whose weights a piece may take: a sleeve's never come from the chest. */
function limbOnly(body: MeshData, rig: Rig, axis: Wrap['axis'], side: Side): MeshData {
  if (!isPaired(axis)) return body;
  const s = `_${side}`;
  const index: number[] = [];
  for (let t = 0; t < body.index.length; t += 3) {
    let w = 0;
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < 4; k++) {
        const v = body.index[t + c] * 4 + k;
        if (rig.names[body.joints[v]].endsWith(s)) w += body.weights[v] / 3;
      }
    if (w > 0.3) index.push(body.index[t], body.index[t + 1], body.index[t + 2]);
  }
  return { ...body, index: Uint32Array.from(index) };
}

/** Rivets as four-sided pyramids, their base a little under the surface. */
function studs(piece: Studs, side: Side, wearer: Wearer): MeshData {
  const line = Surface.line(wearer.rig, piece.axis, side);
  const ts = piece.places.map(([at]) => Surface.lengthOf(line, at));
  const pair = surfaces(piece, side, wearer, Math.min(...ts) - 0.02, Math.max(...ts) + 0.02);
  const strip = stripOf(piece.look, piece.dye);
  const position: number[] = [];
  const heavy: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const along: number[] = [];
  const plates: number[] = [];
  const groups: number[] = [];
  piece.places.forEach(([, angle, off], q) => {
    const start = position.length / 3;
    const a = angle * RAD;
    for (const [list, s] of [
      [position, pair[0]],
      [heavy, pair[1]],
    ] as const) {
      const p = s.on(ts[q], a);
      const n = s.normal(ts[q], a);
      const across = [0, 1, 2].map((k) => s.on(ts[q], a + 0.05)[k] - p[k]);
      const l = Math.hypot(...across) || 1;
      const u = across.map((v) => v / l);
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const at = (x: number, y: number, h: number) =>
        list.push(
          ...[0, 1, 2].map((k) => p[k] + (off + h) * n[k] + piece.size * (x * u[k] + y * v[k])),
        );
      for (let f = 0; f < 4; f++) {
        const c = [
          [1, 1],
          [-1, 1],
          [-1, -1],
          [1, -1],
        ];
        at(c[f][0] / 2, c[f][1] / 2, -0.001);
        at(c[(f + 1) % 4][0] / 2, c[(f + 1) % 4][1] / 2, -0.001);
        at(0, 0, piece.size * 0.42);
      }
    }
    for (let i = 0; i < 12; i++) {
      const [f, corner] = [(i / 3) | 0, i % 3];
      uv.push(
        ...stripUv(strip, (q * 0.037 + corner * 0.01) % 1, corner === 2 ? 0.95 : 0.25 + 0.15 * f),
      );
      index.push(start + i);
      along.push(ts[q]);
      plates.push(q);
      groups.push(q * 4 + f);
    }
  });
  const m: MeshData = {
    position: Float32Array.from(position),
    normal: new Float32Array(position.length),
    uv: Float32Array.from(uv),
    joints: new Uint8Array((position.length / 3) * 4),
    weights: new Float32Array((position.length / 3) * 4),
    index: facingOut(pair[0], position, index, along),
  };
  finish(m, heavy, groups);
  return weigh(m, piece.weights ?? 'plate', piece, side, wearer, along, plates);
}
