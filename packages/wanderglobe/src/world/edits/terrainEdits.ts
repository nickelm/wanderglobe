/**
 * Terrain edits and the one height function (D-111), on the edit stack (stack.ts, P-042,
 * WP-2.92).
 *
 * `TerrainEdits.apply(dir, h)` takes the unedited height `h` at unit direction `dir` (the
 * finest tile data with its render detail, or the global grid where no tile is loaded) and
 * returns the edited height: the stack's operators in their five layers —
 *
 * 1. landform: the roads' berms (WP-2.103) and the terraces round the terraced settlements
 *    (`terrace.ts`, WP-2.64b), added to the ground; later the director's nudges (D-045);
 * 2. formations, painted by priority: the road corridors (`corridor.ts`), the tunnel mouths'
 *    cones (priority 8) and pads (priority 16, `pad.ts`);
 * 3. grading: the mouths' terraform (`mouth.ts`, D-475), a pure cut;
 * 4. holds: the bores' rock hold (`boreHold.ts`, D-476), a pure raise;
 * 5. protection: the carved river channels (`channels.ts`), last, so no edit raises one.
 *
 * Before them, layer 0 (P-043, WP-2.101a): the deformation operators (`deform.ts`), which move
 * the ground sideways. Where they act, the unedited height is read at the moved direction
 * (`source`): `h′(x) = strict(x, h(φ(x)))`. A reader of the unedited ground asks `source(dir)`
 * first (the height service does; the tiles' twins read their data at the moved position).
 *
 * Then the settle pass's residual (`residual.ts`, WP-2.94b), where it is set (`setResidual`):
 * added to the edited height wherever the stack lists an operator, bilinearly between the 1 m
 * raster's nodes, by every reader alike.
 *
 * Only land is edited: a height at or below sea level is returned unchanged. Every function
 * here is pure in (dir, h), so every tile level, the geomorph target, trees, buildings, the
 * camera and the ground anything moving reads agree without exchanging data. The operators
 * are baked once (`EditStack`) and listed per level-6 tile (D-500); `forTile` keeps only the
 * pieces that reach a tile, so other tiles cost nothing and build byte-identical meshes.
 *
 * A settlement's ground joins when its plan arrives (`adoptSettlement`, P-065, D-1172): the
 * stack then is what it would have been with those operators from the start, whatever the order
 * they came in. `applyBase` and `forTileBase` give the ground without any settlement's, which
 * is what a plan is made on, so no plan depends on which others came before it.
 */
import * as exact from '../../core/exact';
import { tileNumber, tileNumberOf } from '../../core/tileNumber';
import { parseTileKey, tileForDirection, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { DeformField } from './deform';
import type { DeformOperator, DeformPin } from './deform';
import type { ChannelSource } from './channels';
import { validateCorridor } from './corridor';
import type { CorridorEdit } from './corridor';
import { GroundLayers, NO_INTERIORS } from './ground';
import type { GroundInteriors } from './ground';
import type { MouthEdit } from './mouth';
import { validateMouth } from './mouth';
import type { PadEdit } from './pad';
import type { ResidualPages } from './residual';
import { validateBoreHold } from './boreHold';
import type { BoreHoldEdit } from './boreHold';
import {
  bermOperator,
  boreHoldOperator,
  boreRoofOperator,
  corridorOperator,
  mouthOperator,
  padOperator,
} from './operators';
import type { BermShape } from './operators';
import { TERRACE_LOD, terraceOperator, terraceTiles } from './terrace';
import type { TerraceFlight } from './terrace';
import { findRetainingWalls, RETAIN, wallCandidates, wallOperators } from './retaining';
import type { RetainingWall } from './retaining';
import {
  EDIT_MIN_LEVEL,
  EditStack,
  headingFrame,
  SPLINE_MAX_SEGMENT,
  STACK_INDEX_LEVEL,
} from './stack';
import type { BakedStack, EditOperator, StackLists } from './stack';

/**
 * The settlements' level of detail (P-065), as the terraces' (`TERRACE_LOD`): a tile with a
 * settlement's level ground reports `error` m of its data's error, a 3 m step's worth, so the
 * steps are drawn at the finest level out to about 500 m. `level` is the finest level marked.
 */
export const SETTLEMENT_LOD = { error: 36, level: 10 };

/** The tiles the walls' finder queries the stack through (level 11, about 400 m). */
const WALL_QUERY_LEVEL = 11;

/** A height function restricted to one tile's edits: (direction, unedited height) → height. */
/**
 * The edited height at `dir` over the unedited `h`, whose high band at the edits' cutoff is `hi`
 * (the render detail's share, WP-2.102; 0 or absent where the ground carries none).
 */
export interface EditFn {
  (dir: Readonly<Vec3d>, h: number, hi?: number): number;
  /** The river's level (m) at the point last asked at; −Infinity where no channel holds water. */
  water?: number;
}

/** The edits that reach one tile (`TerrainEdits.tileLists`), for the GPU twin (gpuEdits.ts). */
export type TileEditLists = StackLists;

const NO_SECTIONS: readonly number[] = [];
/** The level whose tiles' sections a point query reads: 1.5 km across, a few dozen each. */
const SECTION_QUERY_LEVEL = 9;

/** Coarsest mesh level that draws the edits: level-5 vertices are about 380 m apart. */
export const CORRIDOR_MIN_LEVEL = EDIT_MIN_LEVEL;
/** Longest corridor segment (m): longer ones are split, so a chord sags at most L² / 8R (6 cm). */
export const CORRIDOR_MAX_SEGMENT = SPLINE_MAX_SEGMENT;

export interface TerrainEditsOptions {
  radius: number;
  pads?: readonly PadEdit[];
  corridors?: readonly CorridorEdit[];
  /** The tunnel mouths' terraform (D-475). */
  mouths?: readonly MouthEdit[];
  /** The bores' rock holds (WP-2.89): rock held over every tunnel's tube. */
  bores?: readonly BoreHoldEdit[];
  /**
   * The roads' berms (WP-2.103, networks/berms.ts's `corridorBerms`): the spoil of their cuts,
   * cast beside them as mounds in the landform layer.
   */
  berms?: readonly BermShape[];
  /**
   * The retaining walls over the tunnel mouths (WP-2.134, retaining.ts): their holds join the
   * stack. Absent, they are found from the corridors and bores given (while `RETAIN.enabled`); an
   * excerpt passes its own (the seams' tasks), and `[]` builds none.
   */
  walls?: readonly RetainingWall[];
  /**
   * The terraces' flights (WP-2.64b, farmland/terraces.ts's `planTerraces`): steps along the
   * contour in the landform layer, under the roads and the channels.
   */
  terraces?: readonly TerraceFlight[];
  /**
   * Operators of no kind above (the built dams' walls, `damWalls`; the director's nudges, later):
   * added to the stack as given.
   */
  operators?: readonly EditOperator[];
  /** A stack baked elsewhere (`EditStack.bakedFor`), in place of every list above. */
  baked?: BakedStack;
  /** Layer 0: the deformation operators (P-043, WP-2.101a) and the pins where none moves the ground. */
  deform?: readonly DeformOperator[];
  pins?: readonly DeformPin[];
  /** The river index whose carved channels stay last; none protects nothing. */
  channels?: ChannelSource | null;
  /**
   * The tunnels' interiors and the terrain's openings (D-262): the layered ground's (`layers`,
   * ground.ts). They change no height: the terrain under an opening is discarded, not edited.
   */
  interiors?: GroundInteriors;
}

export class TerrainEdits {
  readonly radius: number;
  /** The layered ground's interiors and openings (ground.ts, D-111); `setInteriors` replaces them. */
  get layers(): GroundLayers {
    return this.groundLayers;
  }
  private groundLayers: GroundLayers;
  readonly pads: readonly PadEdit[];
  /** The baked operators (stack.ts). */
  readonly stack: EditStack;
  private residualPages: ResidualPages | null = null;
  /** Bumped by every `setResidual`, so a GPU twin knows when to upload the pages again. */
  residualVersion = 0;
  private readonly counts: {
    pads: number;
    corridors: number;
    mouths: number;
    bores: number;
    berms: number;
    terraces: number;
    other: number;
  };

  /** The road corridors the stack was built from (the banks' exposure reads them, WP-2.95b). */
  readonly corridors: readonly CorridorEdit[];
  /** The retaining walls over the tunnel mouths (WP-2.134): their holds are in the stack. */
  readonly walls: readonly RetainingWall[];
  /** The further operators in the stack, as given: the seams' excerpt finds the dams' walls here. */
  readonly operators: readonly EditOperator[];
  /** The terraces' flights in the stack (WP-2.64b): the stone faces read them (WP-2.64c). */
  readonly terraces: readonly TerraceFlight[];
  /** Layer 0: the deformation operators baked (deform.ts), or null where there are none. */
  readonly deform: DeformField | null;
  /**
   * The flights' tiles and their rises (terrace.ts's `terraceTiles`, WP-2.64b), by the tile's
   * number: the renderer's selection asks for every node of its cut in every frame.
   */
  private readonly terraced = new Map<number, number>();
  /** The settlements adopted, by key (`adoptSettlement`). */
  private readonly adopted = new Set<string>();
  /**
   * The tiles whose settlements' ground asks for the finest level, and its error there (m), by
   * the tile's number: the renderer's selection asks for every node of its cut in every frame.
   */
  private readonly steps = new Map<number, number>();
  /** Bumped by every adoption: what keeps heights compares it, beside the edits' identity. */
  version = 0;

  constructor(opts: TerrainEditsOptions) {
    this.radius = opts.radius;
    this.groundLayers = new GroundLayers(opts.radius, opts.interiors ?? NO_INTERIORS);
    this.pads = opts.pads ?? [];
    const corridors = opts.corridors ?? [];
    this.corridors = corridors;
    const mouths = opts.mouths ?? [];
    const bores = opts.bores ?? [];
    corridors.forEach((c, i) => validateCorridor(c, i));
    mouths.forEach((m) => validateMouth(m));
    bores.forEach((b, i) => validateBoreHold(b, i));
    const walls =
      opts.walls ??
      (RETAIN.enabled && corridors.length > 0 && bores.length > 0
        ? TerrainEdits.findWalls(opts, corridors, mouths, bores)
        : []);
    this.walls = walls;
    this.operators = opts.operators ?? [];
    const ops: EditOperator[] = [
      ...corridors.map((c, i) => corridorOperator(c, i)),
      ...this.pads.map((p, i) => padOperator(p, i)),
      ...mouths.map((m, i) => mouthOperator(m, i)),
      ...bores.map((b, i) => boreHoldOperator(b, i)),
      // The bores' roofs (WP-2.133, D-737): the passage held under rock from a few meters in.
      ...bores.map((b, i) => boreRoofOperator(b, i)),
      ...(opts.berms ?? []).map((b, i) => bermOperator(b, i)),
      ...(opts.terraces ?? []).map((f, i) => terraceOperator(f, i)),
      // The retaining walls' holds (WP-2.134): the road's level and the cut's under each wall.
      ...walls.flatMap((w, i) => wallOperators(w, i, opts.radius)),
      ...this.operators,
    ];
    this.stack = new EditStack(opts.radius, opts.baked ?? ops, opts.channels ?? null);
    this.deform =
      opts.deform && opts.deform.length > 0
        ? new DeformField(opts.radius, opts.deform, opts.pins ?? [])
        : null;
    this.counts = {
      pads: this.pads.length,
      corridors: corridors.length,
      mouths: mouths.length,
      bores: bores.length,
      berms: opts.berms?.length ?? 0,
      terraces: opts.terraces?.length ?? 0,
      other: this.operators.length + (this.deform?.count ?? 0) + walls.length,
    };
    this.terraces = opts.terraces ?? [];
    for (const [key, rise] of terraceTiles(this.terraces, opts.radius))
      this.terraced.set(tileNumber(parseTileKey(key)), rise);
  }

  /**
   * The retaining walls of these records (WP-2.134, retaining.ts): read off a stack of the roads
   * near the faces, the mouths and the bores, without walls, over the ground under the roads.
   */
  private static findWalls(
    opts: TerrainEditsOptions,
    corridors: readonly CorridorEdit[],
    mouths: readonly MouthEdit[],
    bores: readonly BoreHoldEdit[],
  ): RetainingWall[] {
    const { roads, stack } = wallCandidates(corridors, bores, opts.radius);
    if (roads.length === 0) return [];
    const local = stack.map((i) => corridors[i]!);
    const edits = new TerrainEdits({
      radius: opts.radius,
      corridors: local,
      mouths,
      bores,
      channels: opts.channels ?? null,
      walls: [],
    });
    // Point queries through the pieces of a small tile round them (a level-6 tile's list is long).
    const tiles = new Map<string, EditFn | null>();
    const height = (d: Readonly<Vec3d>, h: number): number => {
      const t = tileForDirection(d, WALL_QUERY_LEVEL);
      const key = tileKeyString(t);
      let fn = tiles.get(key);
      if (fn === undefined) tiles.set(key, (fn = edits.forTile(t)));
      return fn ? fn(d, h) : h;
    };
    const at = new Map(stack.map((ci, li) => [ci, li]));
    const found = findRetainingWalls(
      local,
      bores,
      height,
      opts.radius,
      roads.map((ci) => at.get(ci)!),
    );
    // The walls name the corridors in the whole list.
    return found.map((w) => ({ ...w, corridor: stack[w.corridor]! }));
  }

  /**
   * The layered ground's interiors and openings replaced (WP-2.96b: the mouths' openings cut to
   * their seams, which are traced from these edits' heights); no height changes.
   */
  setInteriors(interiors: GroundInteriors): void {
    this.groundLayers = new GroundLayers(this.radius, interiors);
  }

  /**
   * Adds a settlement's ground (`groundOperators`, settlements/grown/groundOps.ts) to the stack,
   * once per `key`: null where it is there already, else the level-6 tiles it reaches, whose
   * meshes the renderer builds anew (`TerrainRenderer.refreshGround`). `version` goes up.
   */
  adoptSettlement(key: string, ops: readonly EditOperator[]): TileKey[] | null {
    const tiles = this.adoptLate(key, ops);
    if (tiles) this.markSteps(ops);
    return tiles;
  }

  /**
   * Adds the earthworks a host puts on the world (P-079: old banks, mounds), numbered operators of
   * the kind `site`, as `adoptSettlement` adds a settlement's ground.
   */
  adoptSite(key: string, ops: readonly EditOperator[]): TileKey[] | null {
    return this.adoptLate(`site:${key}`, ops);
  }

  private adoptLate(key: string, ops: readonly EditOperator[]): TileKey[] | null {
    if (this.adopted.has(key)) return null;
    const tiles = this.stack.adopt(ops);
    this.adopted.add(key);
    this.counts.other += ops.length;
    this.version++;
    return tiles;
  }

  /** Whether a settlement's ground is in the stack. */
  hasSettlement(key: string): boolean {
    return this.adopted.has(key);
  }

  /** Number of edit records (pads, corridors, mouths, bores and other operators). */
  get count(): number {
    const c = this.counts;
    return c.pads + c.corridors + c.mouths + c.bores + c.berms + c.terraces + c.other;
  }

  get padCount(): number {
    return this.counts.pads;
  }

  get corridorCount(): number {
    return this.counts.corridors;
  }

  /** The terraces' flights in the stack (WP-2.64b). */
  get terraceCount(): number {
    return this.counts.terraces;
  }

  /**
   * The error a tile under terraces reports to the renderer's selection (m; 0 where none reaches
   * it), so the steps are drawn at the finest level near the eye (terrace.ts's `TERRACE_LOD`).
   */
  terraceError(t: TileKey): number {
    return Math.max(this.flightError(t), this.settlementError(t));
  }

  /** `terraceTileError` of the flights' tiles, without a tile or a string made to ask. */
  private flightError(t: TileKey): number {
    if (TERRACE_LOD.gain <= 0 || this.terraced.size === 0 || t.level < 6) return 0;
    const up = Math.max(0, t.level - TERRACE_LOD.level);
    const rise = this.terraced.get(tileNumberOf(t.face, t.level - up, t.x >> up, t.y >> up));
    return (rise ?? 0) * TERRACE_LOD.gain;
  }

  private settlementError(t: TileKey): number {
    if (this.steps.size === 0 || t.level < STACK_INDEX_LEVEL) return 0;
    const up = Math.max(0, t.level - SETTLEMENT_LOD.level);
    return this.steps.get(tileNumberOf(t.face, t.level - up, t.x >> up, t.y >> up)) ?? 0;
  }

  /**
   * The tiles under a settlement's level operators, at levels 6 to `SETTLEMENT_LOD.level`, and
   * the error they report: the steps between levels need the finest level's 3 m vertices near
   * the eye, which the tile's own data never asks for. Each operator's footprint every 100 m.
   */
  private markSteps(ops: readonly EditOperator[]): void {
    const top = SETTLEMENT_LOD.level;
    for (const op of ops) {
      if (op.footprint.kind !== 'polygon') continue;
      const { center, heading, ring } = op.footprint;
      const { u, v } = headingFrame(center, heading);
      const d = new Vec3d();
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const [a0, b0] = [ring[2 * i]!, ring[2 * i + 1]!];
        const [a1, b1] = [ring[2 * ((i + 1) % n)]!, ring[2 * ((i + 1) % n) + 1]!];
        const k = Math.max(1, Math.ceil(exact.hypot(a1 - a0, b1 - b0) / 100));
        for (let s = 0; s < k; s++) {
          const y = (a0 + ((a1 - a0) * s) / k) / this.radius;
          const x = (b0 + ((b1 - b0) * s) / k) / this.radius;
          d.set(center.x, center.y, center.z).addScaled(u, y).addScaled(v, x).normalize();
          const t = tileForDirection(d, top);
          for (let l = top; l >= STACK_INDEX_LEVEL; l--)
            this.steps.set(
              tileNumberOf(t.face, l, t.x >> (top - l), t.y >> (top - l)),
              SETTLEMENT_LOD.error,
            );
        }
      }
    }
  }

  get mouthCount(): number {
    return this.counts.mouths;
  }

  /** The settle pass's residual pages, or null (WP-2.94b). */
  get residual(): ResidualPages | null {
    return this.residualPages;
  }

  /** Sets the settle pass's residual (null: none); every reader adds it from now on. */
  setResidual(pages: ResidualPages | null): void {
    this.residualPages = pages && pages.count > 0 ? pages : null;
    this.residualVersion++;
  }

  /**
   * Layer 0's map `φ` (P-043): the unit direction whose unedited ground is drawn at `dir` (`dir`
   * itself where no deformation reaches). Readers of the unedited ground read it there.
   */
  source(dir: Readonly<Vec3d>, out = new Vec3d()): Vec3d {
    return this.deform ? this.deform.source(dir, out) : out.copy(dir);
  }

  /**
   * The edited height at unit direction `dir`, given the unedited height `h` there and its high
   * band `hi` (the render detail's share at the edits' cutoff, which the roads keep `κ` of,
   * WP-2.102; 0 for a ground without render detail, as the height service's).
   */
  apply(dir: Readonly<Vec3d>, h: number, hi = 0): number {
    return this.at(dir, h, hi, this.stack.piecesAt(dir));
  }

  /** `apply` without the settlements' and sites' operators: the ground they were planned on. */
  applyBase(dir: Readonly<Vec3d>, h: number, hi = 0): number {
    return this.at(dir, h, hi, this.stack.baseOf(this.stack.piecesAt(dir)));
  }

  private at(dir: Readonly<Vec3d>, h: number, hi: number, pieces: Int32Array): number {
    this.stack.water = -Infinity;
    if (h <= 0) return h;
    const ground = this.stack.carve(this.pointSections(dir), dir, h);
    if (pieces.length === 0) return ground;
    const e = this.stack.evaluate(pieces, this.pointChannels(pieces, dir), dir, ground, hi);
    return this.residualPages ? e + this.residualPages.sample(dir) : e;
  }

  /** The unedited height `h` at `dir` with the plan's channel in it, before any other edit. */
  carved(dir: Readonly<Vec3d>, h: number): number {
    return h <= 0 ? h : this.stack.carve(this.pointSections(dir), dir, h);
  }

  /** The river's level (m) where `apply` was last asked; −Infinity where no channel holds water. */
  get water(): number {
    return this.stack.water;
  }

  /** The channels' sections near a point, by its level-9 tile's list (cached per tile). */
  private pointSections(dir: Readonly<Vec3d>): readonly number[] {
    if (!this.stack.sections) return NO_SECTIONS;
    return this.sectionsOf(tileForDirection(dir, SECTION_QUERY_LEVEL));
  }

  /** The channels' sections of a tile, the last few thousand tiles' kept. */
  private sectionsOf(t: TileKey): readonly number[] {
    if (!this.stack.sections) return NO_SECTIONS;
    const { era } = this.stack.sections;
    if (era !== this.sectionEra) {
      this.sectionCache.clear();
      this.sectionEra = era;
    }
    const key = tileKeyString(t);
    let ids = this.sectionCache.get(key);
    if (!ids) {
      if (this.sectionCache.size >= 4096) this.sectionCache.clear();
      this.sectionCache.set(key, (ids = this.stack.sectionsFor(t)));
    }
    return ids;
  }

  private readonly sectionCache = new Map<string, readonly number[]>();
  /** The `SectionSource.era` the cached lists were made in. */
  private sectionEra: number | undefined;

  /** How much of the ground at `dir` is bare formation: 1 on a pad or a corridor's formation. */
  cover(dir: Readonly<Vec3d>): number {
    const pieces = this.stack.piecesAt(dir);
    return pieces.length === 0 ? 0 : this.stack.cover(pieces, dir);
  }

  /**
   * The edits restricted to those that reach tile `t` (any level), or null
   * when none does, so unedited tiles pay nothing. `level` is the level whose surface is asked
   * for, `t`'s or its parent's: an operator finer than it (`minLevel`) is left out.
   */
  forTile(t: TileKey, carved = true, level = t.level): EditFn | null {
    const lists = this.tileLists(t, carved);
    if (!lists) return null;
    if (level < t.level) lists.pieces = this.stack.drawnAt(level, lists.pieces);
    return this.editFn(lists);
  }

  /** `forTile` at the finest level's detail without the settlements' and sites' operators (`applyBase`). */
  forTileBase(t: TileKey): EditFn | null {
    const lists = this.tileLists(t);
    if (!lists) return null;
    lists.pieces = this.stack.baseOf(lists.pieces);
    return this.editFn(lists);
  }

  private editFn(lists: TileEditLists): EditFn {
    const { pieces, channels } = lists;
    const res = this.residualPages;
    const sections = lists.sections ?? NO_SECTIONS;
    if (sections.length > 0) {
      const fn: EditFn = (dir, h, hi = 0) => {
        fn.water = -Infinity;
        if (h <= 0) return h;
        const ground = this.stack.carve(sections, dir, h);
        fn.water = this.stack.water;
        const e = this.stack.evaluate(pieces, channels, dir, ground, hi);
        return res ? e + res.sample(dir) : e;
      };
      return fn;
    }
    if (res)
      return (dir, h, hi = 0) =>
        h <= 0 ? h : this.stack.evaluate(pieces, channels, dir, h, hi) + res.sample(dir);
    return (dir, h, hi = 0) => (h <= 0 ? h : this.stack.evaluate(pieces, channels, dir, h, hi));
  }

  /**
   * What `forTile(t)` applies, as lists (null where it is null), for the GPU twin; with the
   * deformation records and pins that reach the tile (`warps`, `pins`), where any does.
   */
  tileLists(t: TileKey, carved = true): TileEditLists | null {
    const pieces = this.stack.piecesForTile(t);
    const warps = this.deform?.forTile(t);
    const sections = carved ? this.sectionsOf(t) : NO_SECTIONS;
    if (pieces.length === 0 && !warps?.length && sections.length === 0) return null;
    const lists: TileEditLists = { pieces, channels: this.stack.channelLister(t) };
    if (sections.length > 0) lists.sections = sections;
    if (warps?.length) {
      lists.warps = warps;
      lists.pins = this.deform!.pinsForTile(t);
    }
    return lists;
  }

  /**
   * The move (m, planet frame) at planet point `X` (m) through the records and pins listed for a
   * tile (`tileLists`), or null where none reaches it: the tiles' CPU twin of the GPU's `dWarp`.
   */
  warpFor(t: TileKey): ((X: Readonly<Vec3d>, out: Vec3d) => Vec3d) | null {
    const field = this.deform;
    if (!field) return null;
    const warps = field.forTile(t);
    if (warps.length === 0) return null;
    const pins = field.pinsForTile(t);
    return (X, out) => field.move(X, out, warps, pins);
  }

  /** The channels near a point query, by its level-6 tile's lister (cached per tile). */
  private pointChannels(pieces: Int32Array, dir: Readonly<Vec3d>): () => readonly number[] {
    let entry = this.channelCache.get(pieces);
    if (!entry) {
      if (this.channelCache.size >= 512) this.channelCache.clear();
      entry = this.stack.channelLister(this.stack.tileAt(dir));
      this.channelCache.set(pieces, entry);
    }
    return entry;
  }

  private readonly channelCache = new Map<Int32Array, () => readonly number[]>();
}
