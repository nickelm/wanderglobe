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
 */
import { tileForDirection, tileKeyString } from '../../core/tiles';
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
import { terraceLod, terraceOperator, terraceTileError, terraceTiles } from './terrace';
import type { TerraceFlight, TerraceTile } from './terrace';
import { findRetainingWalls, RETAIN, wallCandidates, wallOperators } from './retaining';
import type { RetainingWall } from './retaining';
import { EDIT_MIN_LEVEL, EditStack, OP_HEAD, SPLINE_MAX_SEGMENT, TARGET_CODE } from './stack';

/** The tiles the walls' finder queries the stack through (level 11, about 400 m). */
const WALL_QUERY_LEVEL = 11;
import type { EditOperator, StackLists } from './stack';

/** A height function restricted to one tile's edits: (direction, unedited height) → height. */
/**
 * The edited height at `dir` over the unedited `h`, whose high band at the edits' cutoff is `hi`
 * (the render detail's share, WP-2.102; 0 or absent where the ground carries none).
 */
/**
 * The edited height at `dir` of the unedited height `h`, its high band `hi` and the render detail
 * in it `det` (the terraces step `h − det`, the data alone; WP-2.64b). Both default to 0.
 */
export type EditFn = (dir: Readonly<Vec3d>, h: number, hi?: number, det?: number) => number;

/** The edits that reach one tile (`TerrainEdits.tileLists`), for the GPU twin (gpuEdits.ts). */
export type TileEditLists = StackLists;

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
  /** Operators of no kind above (the director's nudges, later): added to the stack as given. */
  operators?: readonly EditOperator[];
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
  /** Layer 0: the deformation operators baked (deform.ts), or null where there are none. */
  readonly deform: DeformField | null;
  /** The flights' tiles, their rises and runs (terrace.ts's `terraceTiles`, WP-2.64b). */
  private readonly terraced: Map<string, TerraceTile>;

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
      ...(opts.operators ?? []),
    ];
    this.stack = new EditStack(opts.radius, ops, opts.channels ?? null);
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
      other: (opts.operators?.length ?? 0) + (this.deform?.count ?? 0) + walls.length,
    };
    this.terraced = terraceTiles(opts.terraces ?? [], opts.radius);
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
   * it, or where its mesh of `space` m between vertices already draws their steps whole), so
   * the steps are drawn at the level that holds them near the eye (terrace.ts's `TERRACE_LOD`).
   */
  terraceError(t: TileKey, space = 0): number {
    return terraceTileError(this.terraced, t, space);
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
  apply(dir: Readonly<Vec3d>, h: number, hi = 0, det = 0): number {
    if (h <= 0) return h;
    const pieces = this.stack.piecesAt(dir);
    if (pieces.length === 0) return h;
    const e = this.stack.evaluate(pieces, this.pointChannels(pieces, dir), dir, h, hi, det);
    return this.residualPages ? e + this.residualPages.sample(dir) : e;
  }

  /** How much of the ground at `dir` is bare formation: 1 on a pad or a corridor's formation. */
  cover(dir: Readonly<Vec3d>): number {
    const pieces = this.stack.piecesAt(dir);
    return pieces.length === 0 ? 0 : this.stack.cover(pieces, dir);
  }

  /**
   * The edits restricted to those that reach tile `t` (any level), or null
   * when none does, so unedited tiles pay nothing.
   */
  forTile(t: TileKey): EditFn | null {
    const lists = this.tileLists(t);
    return lists ? this.listsFn(lists) : null;
  }

  /** The edited height through one tile's lists, drawn by a mesh of vertex spacing `space` (m). */
  private listsFn(lists: TileEditLists, space = 0): EditFn {
    const { pieces, channels } = lists;
    const res = this.residualPages;
    if (res)
      return (dir, h, hi = 0, det = 0) =>
        h <= 0
          ? h
          : this.stack.evaluate(pieces, channels, dir, h, hi, det, space) + res.sample(dir);
    return (dir, h, hi = 0, det = 0) =>
      h <= 0 ? h : this.stack.evaluate(pieces, channels, dir, h, hi, det, space);
  }

  /**
   * What `forTile(t)` applies, as lists (null where it is null), for the GPU twin; with the
   * deformation records and pins that reach the tile (`warps`, `pins`), where any does.
   */
  tileLists(t: TileKey): TileEditLists | null {
    const pieces = this.stack.piecesForTile(t);
    const warps = this.deform?.forTile(t);
    if (pieces.length === 0 && !warps?.length) return null;
    const lists: TileEditLists = { pieces, channels: this.stack.channelLister(t) };
    if (warps?.length) {
      lists.warps = warps;
      lists.pins = this.deform!.pinsForTile(t);
    }
    return lists;
  }

  /**
   * The edits a mesh of tile `t`'s ground draws with `space` m between its vertices (its own
   * level's, or its parent's for the surface it morphs to): `tileLists` but the terraces whose
   * steps fade out entirely at that spacing (`terraceLod`, WP-2.64b, D-766), which add nothing.
   */
  drawnLists(t: TileKey, space: number): TileEditLists | null {
    const lists = this.tileLists(t);
    if (!lists || this.counts.terraces === 0) return lists;
    const st = this.stack;
    const kept = lists.pieces.filter((p) => {
      const o = st.opAt[st.pieceOp[p]!]!;
      if (st.ops[o + 8] !== TARGET_CODE.terrace) return true;
      const q = o + OP_HEAD;
      return terraceLod(st.ops[q + 5]!, st.ops[q + 2]!, space)[1] > 0;
    });
    if (kept.length === lists.pieces.length) return lists;
    if (kept.length === 0 && !lists.warps?.length) return null;
    return { ...lists, pieces: kept };
  }

  /**
   * The edited height a mesh of tile `t` with `space` m between its vertices draws (`drawnLists`),
   * the terraces as it can hold them (`terraceLod`); null where no edit reaches it.
   */
  drawnForTile(t: TileKey, space: number): EditFn | null {
    const lists = this.drawnLists(t, space);
    return lists ? this.listsFn(lists, space) : null;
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
