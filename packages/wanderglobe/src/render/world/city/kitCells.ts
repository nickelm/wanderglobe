/**
 * The cells of a grown settlement (P-065): which squares of a plan are drawn at which level, and
 * the building of one, a house or a handful of props at a time, so that the frame's build budget
 * can stop between them.
 *
 * | Level | Cell | Holds |
 * | --- | --- | --- |
 * | `Near` | 16 m | The full shells and masonry merged; doors, windows, signs and props instanced |
 * | `Mid` | 32 m | Lighter shells with their details and the props merged in |
 * | `Far` | 256 m | A house in about a hundred triangles, and what props the kit keeps so far; casts the shadows of every level |
 * | `Paving` | 128 m | Cobbles, flags and squares |
 * | `Plants` | 128 m | Trees and hedges, instanced |
 *
 * Cell sizes nest (Near in Mid in Far), so a coarser cell gives way to a finer level only when
 * every finer cell it needs is built. The distances are `GrownRanges`.
 */
import type { LitRoom, Shelter } from './roomLight';
import { driftMesh } from './drifts';
import { mudOf, wallMud } from './mud';
import { EARTH_GREEN } from './dustTone';
import { BufferGeometry, Mesh, Vector4 } from 'three/webgpu';
import { Sphere, Vector3 } from 'three/webgpu';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  basisTurn,
  CellWriter,
  hash01,
  partBasis,
  planBasis,
  planPoint,
} from '../../common/kit/cellMesh';
import type { Basis, Dress, SlotColors, TintedMesh } from '../../common/kit/cellMesh';
import type { KitMesh } from '../../common/kit/kitGlb';
import { KIT_SLOTS, SLOT_INDEX } from '../../common/kit/kitGlb';
import { glassOf, lampLight } from './festoon';
import { layArea, layRetaining, layStair, layStrip, PlanMesh } from '../../common/kit/paving';
import type { GroundHeight, PlanSpot } from '../../common/kit/paving';
import { MATERIAL } from '../../../workers/materialKit';
import type { RockKind } from '../../../world/geology/rocks';
import type { SettlementFrame } from '../../../world/settlements/frame';
import { pointInPoly, segDist } from '../../../world/settlements/geom';
import type { Slot, StylePack } from '../../../world/settlements/grown/stylePack';
import type { GrownPlan, House, Prop } from '../../../world/settlements/grown/types';
import type { Quat, V3 } from '../../../world/settlements/grown/warp';
import { BANNERS, isFlag, stepsOn } from './dyes';
import { turning } from './kitMaterial';
import type { KitMeshState } from './kitMaterial';
import {
  boxMesh,
  isPale,
  PALE_PANE,
  isColored,
  paleColors,
  paletteColors,
  plantModel,
  setPacked,
  slotColors,
  writeInstance,
} from './kitProps';
import type { Held, KitLibrary, KitPools } from './kitProps';

export const Level = { Near: 0, Mid: 1, Far: 2, Paving: 3, Plants: 4 } as const;
export type Level = (typeof Level)[keyof typeof Level];
export const LEVELS = [Level.Near, Level.Mid, Level.Far, Level.Paving, Level.Plants] as const;
/** Side of a cell by level (m). */
export const CELL = [16, 32, 256, 128, 128] as const;

/** Distances from the eye (m). A level fades over the stretch that ends at its range. */
export interface GrownRanges {
  /** Full detail, no shadow of its own. */
  near: number;
  nearFade: number;
  /** Merged with its details. */
  mid: number;
  midFade: number;
  /** The far shells; past them the city layer's boxes. */
  far: number;
  farFade: number;
  paving: number;
  /** Trees as meshes, then as impostors. */
  plants: number;
  plantFade: number;
  impostors: number;
}
export const GROWN_RANGES: Readonly<GrownRanges> = {
  near: 30,
  nearFade: 6,
  mid: 105,
  midFade: 16,
  far: 600,
  farFade: 60,
  paving: 320,
  plants: 110,
  plantFade: 24,
  impostors: 1400,
};

/** Where a level ends (m). */
export function levelReach(r: GrownRanges, level: Level): number {
  switch (level) {
    case Level.Near:
      return r.near;
    case Level.Mid:
      return r.mid;
    case Level.Far:
      return r.far;
    case Level.Paving:
      return r.paving;
    default:
      return r.plants + r.plantFade / 2;
  }
}

// ---- What a house is made of -------------------------------------------------------------------

/** A rigid kit part on a house, in its build frame, bent places already found. */
export interface PlacedPart {
  part: string;
  at: Readonly<V3>;
  turn: Readonly<Quat>;
  scale: Readonly<V3>;
  seed: number;
  tint?: Partial<Record<Slot, string>>;
  /** It turns about its own z (rad/s): a mill's wheel in running water. */
  spin?: number;
}

/**
 * One house as the renderer takes it, whoever composed it. The build frame is the grammar's: x
 * along the ridge, y up from the ground floor, z toward the front.
 */
export interface HouseShape {
  /**
   * The bent shell at a level, in pieces that take about a millisecond each to make, so that a
   * frame can stop between two: positions in the build frame, colors as factors on the tints.
   */
  shell(level: 0 | 1 | 2): Iterable<TintedMesh>;
  /** Doors, windows, chimneys, signs, lanterns; the far shell has them as flat quads. */
  details: readonly PlacedPart[];
  colors: Partial<Record<Slot, string>>;
  /** Share of its panes that light after dark. */
  lit: number;
  /** Under 1 its lit panes burn on into the night (`Dress.late`). */
  late?: number;
  /** 0..1. */
  soot: number;
  /** What its masonry stands under (build frame); absent, the record's rectangle; null, posts. */
  base?: { x0: number; x1: number; z0: number; z1: number; top?: number } | null;
  moss: number;
  /** An earthen house's hash and neglect, 0..1, for its own material. */
  earth?: { seed: number; neglect: number };
  /** The room one can enter, and what lights it. */
  room?: LitRoom | null;
  /** Where in it neither rain nor snow falls. */
  shelters?: readonly Shelter[];
}

/** What a house's composer is told besides its record. */
export interface HouseContext {
  pack: StylePack | null;
  /** The settlement's rock. */
  stone: RockKind;
  /** The present year of its past. */
  year: number;
  kit: KitLibrary;
  /** The finished ground at a plan's (x, y). */
  ground?: GroundHeight;
  /** The color of the settlement's banners (sRGB). */
  flag: string;
}

/** Composes a house: the grammar's (`grammarModeler`, grownLayer.ts), or a stand-in. */
export type HouseModeler = (house: House, context: HouseContext) => HouseShape;

// ---- A plan sorted into cells ------------------------------------------------------------------

/** Indices of what lies in each cell of one level. */
export interface CellContent {
  i: number;
  j: number;
  /** Mean height of what lies in it (m). */
  z: number;
  houses: number[];
  props: number[];
  walls: number[];
  stairs: number[];
  streets: number[];
  areas: number[];
}

const PAVED = new Set(['cobble', 'flags']);
/** Whether a prop is a tree, a hedge or another plant of the engine's own models. */
export const isPlant = (p: Prop) => plantModel(p.part) !== null;

/**
 * Sorts a plan into the cells of a level, by cell key: with `guests` its houses of a neighbor's pack
 * alone, else all the rest. Those come among the rest only for the dust that lies against them, where
 * the plan's own cells draw it (`dusty`).
 */
export function sortCells(
  plan: GrownPlan,
  level: Level,
  guests = false,
  dusty = true,
): Map<string, CellContent> {
  const size = CELL[level];
  const cells = new Map<string, CellContent & { n: number }>();
  const cell = (i: number, j: number) => {
    const key = `${i}:${j}`;
    let c = cells.get(key);
    if (!c) {
      c = {
        i,
        j,
        z: 0,
        houses: [],
        props: [],
        walls: [],
        stairs: [],
        streets: [],
        areas: [],
        n: 0,
      };
      cells.set(key, c);
    }
    return c;
  };
  type List = 'houses' | 'props' | 'walls' | 'stairs' | 'streets' | 'areas';
  const put = (list: List, index: number, x: number, y: number, z: number) => {
    const c = cell(Math.floor(x / size), Math.floor(y / size));
    if (c[list][c[list].length - 1] !== index) c[list].push(index);
    c.z += z;
    c.n++;
  };
  /** Every cell a line passes, its bays' middles included. */
  const trace = (list: List, index: number, points: number[], z: number[]) => {
    for (let s = 0; s + 3 < points.length; s += 2) {
      const dx = points[s + 2]! - points[s]!;
      const dy = points[s + 3]! - points[s + 1]!;
      const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy)));
      for (let k = 0; k <= steps; k++)
        put(
          list,
          index,
          points[s]! + (dx * k) / steps,
          points[s + 1]! + (dy * k) / steps,
          z[s / 2] ?? 0,
        );
    }
  };
  const g = plan.grown;
  const drifted = dusty && !!g.dressing?.drifts.length && level !== Level.Far;
  const mine = (h: House) => (guests ? !!h.pack : !h.pack || drifted);
  if (guests) {
    if (level !== Level.Paving && level !== Level.Plants)
      g.houses.forEach((h, k) => mine(h) && put('houses', k, h.x, h.y, h.floorZ));
  } else if (level === Level.Paving) {
    g.streets.forEach((s, k) => {
      if (!s.bridge && PAVED.has(s.surface)) trace('streets', k, plan.streets[k]!.points, s.z);
    });
    g.walk.areas.forEach((a, k) => {
      if (g.piles || (a.kind !== 'square' && a.kind !== 'quay')) return;
      const xs = a.outline.filter((_, i) => i % 2 === 0);
      const ys = a.outline.filter((_, i) => i % 2 === 1);
      for (let i = Math.floor(Math.min(...xs) / size); i * size <= Math.max(...xs); i++)
        for (let j = Math.floor(Math.min(...ys) / size); j * size <= Math.max(...ys); j++) {
          const c = cell(i, j);
          c.areas.push(k);
          c.z += a.z;
          c.n++;
        }
    });
  } else {
    const plants = level === Level.Plants;
    g.props.forEach((p, k) => {
      if (isPlant(p) === plants) put('props', k, p.x, p.y, p.z);
    });
    if (!plants) {
      g.houses.forEach((h, k) => mine(h) && put('houses', k, h.x, h.y, h.floorZ));
      g.walls.forEach((w, k) => trace('walls', k, w.points, w.top));
      g.stairs.forEach((s, k) => put('stairs', k, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.z0));
    }
  }
  for (const c of cells.values()) c.z /= Math.max(1, c.n);
  return cells;
}

// ---- A cell and its building -------------------------------------------------------------------

/** What the building of cells needs of the plan and the layer. */
export interface CellSource {
  plan: GrownPlan;
  pack: StylePack | null;
  /** The settlement's rock (sRGB hex), for walls, steps and props. */
  stone: string;
  frame: SettlementFrame;
  ground: GroundHeight;
  kit: KitLibrary;
  ranges: GrownRanges;
  shape(house: number): HouseShape;
  /** The dust drifts these cells draw, by house (`driftsByHouse`): only an earthen skin can. */
  drifts?: ReadonlyMap<number, readonly number[]>;
  /** It draws the plan's houses of a neighbor's pack and nothing else (WP-2.211). */
  guests?: true;
}

/** The materials and pools finished cells go to. */
export interface CellSinks {
  shell: MeshBasicNodeMaterial;
  paving: MeshBasicNodeMaterial;
  parts: KitPools;
  /** The wheels that turn, drawn as far as the middle level. */
  wheels: KitPools;
  plants: KitPools;
}

export interface Cell {
  level: Level;
  content: CellContent;
  /** Its frame's origin, planet-centered (m), and the reach of what it holds. */
  origin: V3;
  radius: number;
  mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial> | null;
  band: Vector4;
  held: Held;
  slot: number;
  /** Built at least once, and what of: a cell of an older version is drawn until its successor is. */
  built: boolean;
  version: number;
  job: CellJob | null;
}

/** An empty cell for some content of a plan. */
export function makeCell(src: CellSource, level: Level, content: CellContent): Cell {
  const size = CELL[level];
  return {
    level,
    content,
    origin: planPoint(src.frame, (content.i + 0.5) * size, (content.j + 0.5) * size, content.z),
    radius: size * 0.75 + 12,
    mesh: null,
    band: new Vector4(-2, -1, 1e8, 2e8),
    held: [],
    slot: -1,
    built: false,
    version: -1,
    job: null,
  };
}

/** Props written per step. */
const PROP_BATCH = 12;
/** How deep a house's foundation goes under the lowest ground at its walls, by level (m). */
const FOUNDATION = [2, 5, 16] as const;
/** A footing under a prop's foot where it is merged or instanced (m). */
const PROP_SINK = [0.12, 0.3, 1.2] as const;

/** One cell being built: `step` does a little and says whether more is left. */
export class CellJob {
  readonly writer: CellWriter;
  /** Instances by pool key: the part, its level and their floats. */
  readonly instances = new Map<string, { part: string; lod: number; floats: number[] }>();
  private house = 0;
  /** The pieces of the house under way. */
  private pieces: Iterator<void> | null = null;
  private prop = 0;
  private laid = false;

  constructor(
    readonly src: CellSource,
    readonly cell: Cell,
    readonly version: number,
  ) {
    const { level } = cell;
    const worn = level !== Level.Paving && level !== Level.Plants && !!src.pack;
    this.writer = new CellWriter(
      worn && !!(src.pack!.massive || src.pack!.damp),
      worn && !!src.pack!.massive,
    );
  }

  /** Builds the next piece of a house, masonry, paving or batch of props. False once all is built. */
  step(): boolean {
    const { content: c, level } = this.cell;
    if (this.pieces) {
      if (!this.pieces.next().done) return true;
      this.pieces = null;
    }
    if (this.house < c.houses.length) {
      // Composing it is the first piece.
      this.pieces = this.addHouse(c.houses[this.house++]!, level as 0 | 1 | 2);
      if (this.pieces.next().done) this.pieces = null;
      return true;
    }
    if (!this.laid) {
      this.laid = true;
      if (level === Level.Paving) this.addPaving();
      else if (c.walls.length + c.stairs.length) this.addMasonry();
      return true;
    }
    if (this.prop < c.props.length) {
      const end = Math.min(c.props.length, this.prop + PROP_BATCH);
      while (this.prop < end) this.addProp(this.src.plan.grown.props[c.props[this.prop++]!]!);
      return true;
    }
    return false;
  }

  private *addHouse(index: number, level: 0 | 1 | 2): Generator<void> {
    const { src, cell, writer } = this;
    const house = src.plan.grown.houses[index]!;
    const basis = planBasis(src.frame, house.x, house.y, house.floorZ, house.angle, cell.origin);
    if (house.pack && !src.guests) {
      // The guests' own cells have it; the ground's dust is the settlement's.
      const dress: Dress = { colors: DRIFT_COLORS, lit: 0, seed: house.seed, moss: 0 };
      if (level !== Level.Far) this.addDrifts(index, level, basis, dress, hash01(house.seed, 41));
      return;
    }
    const shape = src.shape(index);
    const colors = slotColors(shape.colors);
    const dress: Dress = {
      colors,
      lit: shape.lit,
      late: shape.late ?? 1,
      seed: house.seed,
      soot: shape.soot,
      moss: shape.earth ? shape.earth.neglect : shape.moss,
      ...(shape.earth ? { earth: { house: basis, ...shape.earth } } : {}),
    };
    yield;
    for (const piece of shape.shell(level)) {
      writer.add(piece, basis, dress);
      yield;
    }
    if (shape.base !== null)
      for (const m of foundation(house, FOUNDATION[level], shape.base)) writer.add(m, basis, dress);
    if (level === Level.Far) return;
    if (shape.earth && this.addDrifts(index, level, basis, dress, shape.earth.seed)) yield;
    for (const d of shape.details) {
      const own = d.tint ? { ...dress, colors: slotColors({ ...shape.colors, ...d.tint }) } : dress;
      const stand = partBasis(basis, d.at, d.turn);
      if (d.spin) {
        // No merged mesh turns: the middle level's cell has the wheel for the near one's too.
        const reach = src.ranges.mid + 1;
        if (level === Level.Mid)
          this.instance(d.part, stand, d.scale, d.seed, own, turning(d.spin), 0, reach);
      } else if (level === Level.Near) this.instance(d.part, stand, d.scale, d.seed, own, 0, 0);
      else this.merge(d.part, 1, stand, d.scale, d.seed, own, 0, 0);
    }
  }

  /** The dust against a house of an earthen plan; whether there is any. */
  private addDrifts(
    index: number,
    level: 0 | 1,
    basis: Basis,
    dress: Dress,
    seed: number,
  ): boolean {
    const { src, writer } = this;
    const { dressing, houses } = src.plan.grown;
    const lies = dressing && src.drifts?.get(index);
    if (!dressing || !lies) return false;
    // Dust is no part of the house: its neglect is none, its shade its own.
    const earth = { house: basis, seed, neglect: 0 };
    const mesh = driftMesh(dressing.drifts, lies, houses[index]!, src.ground, level);
    writer.add(mesh, basis, { ...dress, colors: DRIFT_COLORS, soot: 0, earth });
    return true;
  }

  private merge(
    part: string,
    level: 1 | 2,
    b: Basis,
    scale: Readonly<V3>,
    seed: number,
    dress: Dress,
    grade: number,
    sink: number,
  ): void {
    const m = this.src.kit.mesh(part, level);
    if (!m) return;
    this.writer.add(
      m,
      b,
      {
        ...dress,
        ...(isPale(part) && !isColored(part) ? { colors: paleColors(dress.colors) } : {}),
        seed,
        lantern: this.src.kit.lantern(part),
      },
      scale,
      grade,
      sink,
    );
  }

  private instance(
    part: string,
    b: Basis,
    scale: Readonly<V3>,
    seed: number,
    dress: Dress,
    grade: number,
    sink: number,
    reach = this.src.ranges.near + 1,
    shade?: number,
  ): void {
    const g = this.src.kit.packed(part, 0);
    if (!g) return;
    const key = this.src.kit.poolKey(part, 0);
    let list = this.instances.get(key);
    if (!list) this.instances.set(key, (list = { part, lod: 0, floats: [] }));
    writeInstance(list.floats, g, b.o, basisTurn(b), scale, {
      colors: dress.colors,
      seed,
      soot: dress.soot ?? 0,
      moss: dress.moss ?? 0,
      lit: dress.lit,
      late: dress.late ?? 1,
      grade,
      sink,
      reach,
      ...(shade === undefined ? {} : { shade }),
    });
  }

  private addProp(p: Prop): void {
    const { src, cell } = this;
    const { level } = cell;
    const b = planBasis(src.frame, p.x, p.y, p.z, p.angle, cell.origin);
    const scale: V3 = [p.stretch * p.scale, p.scale, p.scale];
    if (level === Level.Plants) {
      const evergreen = /fir|pine|spruce|juniper/.test(p.part) ? 1 : 0;
      const dress: Dress = { colors: PLANT_COLORS, lit: 0, seed: p.seed, soot: evergreen, moss: 0 };
      this.instance(
        p.part,
        b,
        scale,
        p.seed,
        dress,
        p.grade,
        0.1,
        levelReach(src.ranges, Level.Plants) + 1,
        0.86 + 0.14 * hash01(p.seed, 3),
      );
      return;
    }
    const dress: Dress = {
      colors: paletteColors(
        src.pack,
        p.seed,
        src.stone,
        (p.part === 'earth-wall-bay' ? wallMud : mudOf)(src.plan, src.pack),
        isFlag(p.part) ? stepsOn(src.pack?.palette.leaf?.[0] ?? BANNERS.red) : undefined,
        isPale(p.part) ? PALE_PANE : undefined,
      ),
      lit: 1,
      seed: p.seed,
      moss: 0.35 * hash01(p.seed, 9),
    };
    const light = lampLight(src.pack, p);
    if (light) dress.colors.set(glassOf(light), 3 * SLOT_INDEX.pane);
    if (level === Level.Near) this.instance(p.part, b, scale, p.seed, dress, p.grade, PROP_SINK[0]);
    else
      this.merge(
        p.part,
        level as 1 | 2,
        b,
        scale,
        p.seed,
        dress,
        p.grade,
        PROP_SINK[level as 1 | 2],
      );
  }

  /** The cell's own flat frame, which masonry and paving are laid in. */
  private spot(): { spot: PlanSpot; basis: Basis } {
    const { src, cell } = this;
    const half = CELL[cell.level] / 2;
    const x = (cell.content.i + 0.5) * half * 2;
    const y = (cell.content.j + 0.5) * half * 2;
    const spot = { x, y, half, z: cell.content.z, frame: src.frame };
    return { spot, basis: planBasis(src.frame, x, y, spot.z, 0, cell.origin) };
  }

  private addMasonry(): void {
    const { src, cell, writer } = this;
    const { spot, basis } = this.spot();
    const mesh = new PlanMesh(spot);
    for (const k of cell.content.stairs) layStair(mesh, src.plan.grown.stairs[k]!);
    // A dry land banks its levels with the mud of its walls, not with dressed stone.
    const mud = mudOf(src.plan, src.pack);
    const slot = SLOT_INDEX[mud ? 'plaster' : 'stone'];
    for (const k of cell.content.walls) layRetaining(mesh, src.plan.grown.walls[k]!, k, slot);
    if (mesh.empty) return;
    writer.add(mesh.finish(), basis, {
      colors: mud ? paletteColors(src.pack, 1, src.stone, mud) : stoneColors(src.stone, 0.94),
      lit: 0,
      seed: 1,
      moss: mud ? 0 : 0.4,
      ...(mud ? { earth: { house: basis, seed: 0.37, neglect: 0.6 } } : {}),
    });
  }

  private addPaving(): void {
    const { src, cell, writer } = this;
    const { spot, basis } = this.spot();
    const cobbles = new PlanMesh(spot);
    const flags = new PlanMesh(spot);
    const { grown, streets } = src.plan;
    // A dry land's squares and lanes are trodden earth, the terrain's own; a quay is stone. In a
    // wet land the bank is earth too.
    const damp = !!src.pack?.damp;
    const bare = damp || !!src.pack?.massive;
    const lain = bare ? [] : cell.content.streets;
    const areas = cell.content.areas.map((k) => grown.walk.areas[k]!);
    // Where paving meets paving no stone is missing; where it meets earth it frays (WP-2.270).
    const paved =
      (own: number) =>
      (x: number, y: number): boolean =>
        areas.some((a, n) => own !== -1 - n && pointInPoly(x, y, a.outline)) ||
        lain.some(
          (k) => k !== own && onStrip(streets[k]!.points, grown.streets[k]!.halfWidth, x, y),
        );
    const joined = (own: number, x: number, y: number): boolean =>
      areas.some((a) => nearOutline(a.outline, x, y)) ||
      lain.some((k) => k !== own && onStrip(streets[k]!.points, 0.5, x, y));
    for (const k of lain) {
      const s = grown.streets[k]!;
      const p = streets[k]!.points;
      const strip = {
        points: p,
        z: s.z,
        halfWidth: s.halfWidth,
        key: k,
        ends: [!joined(k, p[0]!, p[1]!), !joined(k, p[p.length - 2]!, p[p.length - 1]!)] as const,
        paved: paved(k),
      };
      layStrip(s.surface === 'flags' ? flags : cobbles, strip, src.ground, SLOT_INDEX.stone);
    }
    for (const [n, a] of areas.entries()) {
      if (damp || (bare && a.kind !== 'quay')) continue;
      const quay = a.kind === 'quay';
      const beside = quay ? undefined : paved(-1 - n);
      layArea(quay ? flags : cobbles, a.outline, a.z, src.ground, SLOT_INDEX.stone, beside);
    }
    const dress = { colors: stoneColors(src.stone, 0.92), lit: 0, seed: 2, moss: 0.18 };
    if (!cobbles.empty) writer.add(cobbles.finish(), basis, { ...dress, material: MATERIAL.sett });
    if (!flags.empty) writer.add(flags.finish(), basis, { ...dress, material: MATERIAL.stone });
  }

  /** Hands what was built to the cell in place of what it had; true if it draws anything. */
  finish(sinks: CellSinks, slot: number, level: number): boolean {
    const { cell, writer } = this;
    dropCell(cell, sinks);
    cell.slot = slot;
    if (writer.indices > 0) {
      const packed = writer.finish();
      const geometry = new BufferGeometry();
      setPacked(geometry, {
        attributes: [
          { name: 'position', array: packed.position },
          { name: 'kitNormal', array: packed.kitNormal },
          { name: 'kitColor', array: packed.kitColor },
          { name: 'kitUv', array: packed.kitUv },
          { name: 'kitId', array: packed.kitId },
          ...(packed.kitEarth && packed.kitWear
            ? [
                { name: 'kitEarth', array: packed.kitEarth },
                { name: 'kitWear', array: packed.kitWear },
              ]
            : []),
        ],
        index: packed.index,
      });
      geometry.boundingSphere = sphereOf(writer.bounds);
      const paving = cell.level === Level.Paving;
      const mesh = new Mesh(geometry, paving ? sinks.paving : sinks.shell);
      mesh.name = `grown:${cell.level}:${cell.content.i}:${cell.content.j}`;
      mesh.userData.kit = { band: cell.band, level } satisfies KitMeshState;
      // Fine before coarse, so that a finer level's depth hides what the coarser would discard.
      // Paving comes after the terrain, where depth is all but equal.
      mesh.renderOrder = cell.level === Level.Near ? 0 : paving ? 1 : cell.level;
      cell.mesh = mesh;
    }
    const pools = poolsOf(cell.level, sinks);
    for (const [key, { part, lod, floats }] of this.instances) {
      const g = this.src.kit.packed(part, lod);
      if (g) cell.held.push(pools.add(key, g, floats, slot));
    }
    cell.built = true;
    cell.version = this.version;
    return cell.mesh !== null || cell.held.length > 0;
  }
}

/** Where a cell's instances are. */
const poolsOf = (level: Level, sinks: CellSinks): KitPools =>
  level === Level.Plants ? sinks.plants : level === Level.Mid ? sinks.wheels : sinks.parts;

/** Frees what a cell draws (its slot is the caller's). */
export function dropCell(cell: Cell, sinks: CellSinks): void {
  if (cell.mesh) {
    cell.mesh.removeFromParent();
    cell.mesh.geometry.dispose();
    (cell.mesh as unknown as { dispatchEvent(e: { type: string }): void }).dispatchEvent({
      type: 'dispose',
    });
  }
  cell.mesh = null;
  poolsOf(cell.level, sinks).free(cell.held);
  cell.held = [];
  cell.built = false;
}

/** Whether a point lies within `reach` m of a street's line. */
function onStrip(p: ArrayLike<number>, reach: number, x: number, y: number): boolean {
  for (let i = 0; i + 3 < p.length; i += 2)
    if (segDist(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).d < reach) return true;
  return false;
}

/** Whether a point lies in a paved area or a step from it. */
const nearOutline = (p: number[], x: number, y: number): boolean =>
  pointInPoly(x, y, p) || onStrip([...p, p[0]!, p[1]!], 1.5, x, y);

function sphereOf(b: Float32Array): Sphere {
  const c = new Vector3((b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2);
  return new Sphere(c, c.distanceTo(new Vector3(b[3], b[4], b[5])));
}

/** White in every slot: a plant's colors are its own. */
const PLANT_COLORS: SlotColors = new Float32Array(KIT_SLOTS.length * 3).fill(1);

/** A drift is of the plain dust, whatever the house's floors are. */
const DRIFT_COLORS: SlotColors = PLANT_COLORS.map(() => EARTH_GREEN);

const stones = new Map<string, SlotColors>();
function stoneColors(hex: string, value: number): SlotColors {
  const key = `${hex}/${value}`;
  let c = stones.get(key);
  if (!c) {
    c = slotColors({ stone: hex }).map((v) => v * value);
    stones.set(key, c);
  }
  return c;
}

/**
 * The masonry under a house, down past the lowest ground at its walls: boxes a little inside the
 * walls, so that they show only where the ground falls away or a coarser terrain mesh lies lower.
 */
export function foundation(
  house: House,
  depth: number,
  base?: HouseShape['base'] | undefined,
): KitMesh[] {
  const inset = 0.08;
  // Under a court it ends below the open ground.
  const top = base?.top ?? -0.06;
  const low = Math.min(0, house.lowZ - house.floorZ) - (house.footing ?? depth);
  const under = (u: number, v: number, hu: number, hv: number) =>
    boxMesh(
      [u - hu + inset, low, -v - hv + inset],
      [u + hu - inset, top, -v + hv - inset],
      'stone',
    );
  const b = base ?? {
    x0: -house.halfLength,
    x1: house.halfLength,
    z0: -house.halfWidth,
    z1: house.halfWidth,
  };
  const out = [under((b.x0 + b.x1) / 2, -(b.z0 + b.z1) / 2, (b.x1 - b.x0) / 2, (b.z1 - b.z0) / 2)];
  // The wing's ridge stands at right angles to the house's.
  const w = house.wing;
  if (w)
    out.push(
      house.gableFront
        ? under(w.u, w.v, w.halfLength, w.halfWidth)
        : under(w.u, w.v, w.halfWidth, w.halfLength),
    );
  return out;
}
