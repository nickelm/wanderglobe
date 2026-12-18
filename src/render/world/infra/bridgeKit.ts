/**
 * The bridge kit's assembly (visual-style Part I, Bridge kit): a
 * bridge of the alignment tier, as a deck line with its elevations,
 * becomes kit parts (model specs `bridge-*`) placed along it, merged into one
 * flat-shaded geometry per structure. Each kind is a style in `BRIDGE_KIT`:
 *
 * - **Stone** (`placeStone`): round arches of dressed stone on stout piers, one
 *   arch per `archSpan` of the record's span (`archLayout`). Over a river the arcade
 *   spans the river's span in the middle of the line, its piers carry pointed
 *   cutwaters and a low deck flattens its arches; over a valley it spans the whole
 *   line, and wherever the deck stands more than `tierAt` arch spacings over the
 *   ground a second tier of arches, and further down a third, carries the piers
 *   like an aqueduct's, each tier stepping out a little thicker than the one over
 *   it. A stone deck with low parapets, abutments at the ends on the ground; the
 *   pieces of a long valley bridge meet at a pier the earlier piece places.
 * - **Timber** (`placeTimber`): a trestle of post bents every `bent` m or less,
 *   braced crosswise and stacked in stories, under a plank deck on stringers with
 *   simple rails; log cribs at the ends.
 * - **Rope** (`placeRope`): a plank deck about 2 m wide and two hand ropes that
 *   sag in a catenary (a twelfth of the span, less where the ground under it is
 *   close), vertical hangers between them, and a stone gate of two pylons at each
 *   end; no piers.
 * - **Ford** (`placeFord`, WP-2.6): a footpath's stepping stones across a waded
 *   stream — flat stones a stride apart on the bed, each turned and scaled by its
 *   index's own hash. Not a `BridgeKind` (the world names no ford); the paths'
 *   records carry it (`fordRecords`).
 *
 * A new kind is a style here (its deck width and its placer) with its specs in
 * `src/data/models/`, and a `BridgeKind` the world names. Parts are placed by an
 * affine frame each (`Placement`): a part spanning the deck is sheared so its x
 * axis follows the deck's grade while its y axis stays vertical, so arches,
 * decks and planks follow the road and piers and posts stand plumb.
 *
 * Every structure is unique in length, height and grade, so it is merged per
 * structure (one draw call) rather than instanced; a few dozen are within the
 * drawing range. Positions are float32 offsets (m) from the structure's origin (its
 * first deck point on the sphere), in the planet frame. Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { BRIDGE_TUNING } from '../../../world/graph/bridges';
import { buildModel } from '../../common/models/builder';
import { faceUv } from '../../common/models/materials';
import type { BuiltModel } from '../../common/models/builder';
import { modelSpec } from '../../common/models/library';

const kit = new Map<string, BuiltModel>();
/** A kit part's built model (cached). */
export function kitModel(id: string): BuiltModel {
  let m = kit.get(id);
  if (!m) kit.set(id, (m = buildModel(modelSpec(id))));
  return m;
}

/** Spacing (m) of the samples the deck line is interpolated from. */
export const DECK_STEP = 10;

/** The bridge kinds (`BRIDGE_KIND_NAMES`), each a style of the kit, and the paths' ford. */
export type BridgeStyle = 'stone' | 'timber' | 'rope' | 'ford';

export interface BridgeLine {
  /** Unit directions along the deck centerline, at least two. */
  points: readonly Vec3d[];
  /** Deck elevation (m) at each point. */
  deck: readonly number[];
  /** Ground elevation (m) at each point. */
  ground: readonly number[];
  /** The road's formation width (m); each style sets its deck's width from it. */
  width: number;
  style: BridgeStyle;
  /** Arches of a stone bridge's whole span (the record's); absent: one per `archSpan`. */
  arches?: number;
  /** The whole bridge's span (m): over a river the crossing's, else the line's length. */
  span?: number;
  /** Over a river: the arcade spans `span` in the middle, and piers carry cutwaters. */
  river?: boolean;
  /**
   * The drawn ground (m) under a unit direction, the one height function's at the finest level
   * (the bridge layer's, WP-2.98a), or null where it is not loaded. The record's points lie up
   * to hundreds of meters apart over a valley, so the line's own `ground` misses the ground
   * under a pier between them; with it each footing reaches under the lowest ground of its own
   * footprint (`FOOTING`). Absent: the line's samples, as before.
   */
  groundAt?: (d: Readonly<Vec3d>) => number | null;
  /**
   * The drawn water at a unit direction (a ford's, WP-2.135): `level` the water's surface (m) —
   * the drawn ground under a river, which the terrain paints as water, or a lake's level where
   * it stands over the ground — and `edge` the signed distance (m) to the drawn water's edge,
   * negative inside; null where the ground is not loaded. Absent: the line's own deck.
   */
  waterAt?: (d: Readonly<Vec3d>) => { level: number; edge: number } | null;
  /** The jitters of a ford's stones in [0, 1), a seeded stream per crossing (the bridge layer's). */
  random?: () => number;
  /**
   * The way a ford's stones cross (a unit tangent at the line's middle): square across the
   * drawn river there (the bridge layer's), so they wade the stream, not along it, where the
   * record's chord — the path's stored points either side, often far apart — runs with the bank.
   * Absent: the line's own direction.
   */
  across?: Vec3d;
}

/**
 * How far each footing reaches under the lowest drawn ground of its footprint (m; WP-2.98a,
 * D-639): enough to stay under the coarser levels' facets drawn round a bridge out to a kilometer
 * (level 9), the overlap that hides the join instead of matching it. The part under the ground is
 * never seen, so a deeper footing costs no triangles and shows nowhere the ground does not fall.
 */
export const FOOTING = {
  /** A stone pier's lowest tier and its cutwater (3 m before). */
  pier: 12,
  /** A stone abutment's foot (2 m before). */
  abutment: 5,
  /** A timber crib's and a bent's posts' feet (1.5 m before). */
  timber: 4,
  /** The masonry under a rope bridge's landing (none before: the landing stood on its own foot). */
  landing: 15,
};

/**
 * A kit part in the planet frame: the model's origin at `at` and its x, y and z axes
 * (scale included) along `x`, `y` and `z`, which need not be orthogonal.
 */
export interface Placement {
  model: string;
  at: Vec3d;
  x: Vec3d;
  y: Vec3d;
  z: Vec3d;
}

export interface BridgeGeometry {
  /** The structure's origin: its first deck point on the sphere (m, planet frame). */
  origin: Vec3d;
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  ao: Float32Array;
  /**
   * The painted kit's texture coordinates (m, across each face and up it) and material per
   * vertex (WP-2.55a).
   */
  paint: Float32Array;
  /** The soft forms per vertex (WP-2.55b): the smooth normal and its occlusion (`BuiltModel.soft`). */
  soft: Float32Array;
  /** The soft forms' color per vertex (WP-2.55b, `BuiltModel.tint`). */
  tint: Float32Array;
  triangles: number;
  /** Bounding radius about the origin (m). */
  radius: number;
}

/** The deck line resampled every DECK_STEP m, interpolated by arc length. */
export class DeckPath {
  readonly s: number[] = [0];
  readonly dirs: Vec3d[] = [];
  readonly deck: number[] = [];
  readonly ground: number[] = [];
  readonly length: number;
  private readonly sampler: BridgeLine['groundAt'];

  constructor(
    line: BridgeLine,
    readonly R: number,
  ) {
    this.sampler = line.groundAt;
    for (let i = 0; i + 1 < line.points.length; i++) {
      const a = line.points[i]!;
      const b = line.points[i + 1]!;
      const n = Math.max(1, Math.ceil((a.distanceTo(b) * R) / DECK_STEP));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        this.dirs.push(
          a
            .clone()
            .scale(1 - t)
            .addScaled(b, t)
            .normalize(),
        );
        this.deck.push(line.deck[i]! + (line.deck[i + 1]! - line.deck[i]!) * t);
        this.ground.push(line.ground[i]! + (line.ground[i + 1]! - line.ground[i]!) * t);
      }
    }
    this.dirs.push(line.points[line.points.length - 1]!.clone());
    this.deck.push(line.deck[line.deck.length - 1]!);
    this.ground.push(line.ground[line.ground.length - 1]!);
    for (let i = 1; i < this.dirs.length; i++) {
      const a = this.dirs[i - 1]!.clone().scale(R + this.deck[i - 1]!);
      const b = this.dirs[i]!.clone().scale(R + this.deck[i]!);
      this.s.push(this.s[i - 1]! + a.distanceTo(b));
    }
    this.length = this.s[this.s.length - 1]!;
  }

  /** The sample interval holding arc length `s` and the fraction along it. */
  private locate(s: number): { i: number; t: number } {
    const n = this.s.length;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.s[m]! <= s) lo = m;
      else hi = m;
    }
    const i = Math.min(lo, n - 2);
    const len = this.s[i + 1]! - this.s[i]!;
    return { i, t: Math.min(1, Math.max(0, len > 0 ? (s - this.s[i]!) / len : 0)) };
  }

  private lerp(v: readonly number[], s: number): number {
    const { i, t } = this.locate(s);
    return v[i]! + (v[i + 1]! - v[i]!) * t;
  }

  /** Deck and ground elevation (m) at arc length `s`. */
  deckAt(s: number): number {
    return this.lerp(this.deck, s);
  }
  groundAt(s: number): number {
    return this.lerp(this.ground, s);
  }

  /**
   * The drawn ground (m) at arc length `s` where the line carries it (`groundAt`), else the
   * line's own sample (WP-2.135): the record's ground is the level-5 relief, which the drawn
   * surface can stand meters above.
   */
  drawnAt(s: number): number {
    return (this.sampler && this.sampler(this.dir(s))) ?? this.groundAt(s);
  }

  /** Lowest ground (m) between arc lengths s0 and s1, samples and both ends. */
  lowest(s0: number, s1: number): number {
    let g = Math.min(this.groundAt(s0), this.groundAt(s1));
    for (let i = 0; i < this.s.length; i++)
      if (this.s[i]! > s0 && this.s[i]! < s1) g = Math.min(g, this.ground[i]!);
    return g;
  }

  /**
   * The lowest ground (m) under a footprint at arc length `s`: `along` m either way along the
   * line and `across` m either side of `lateral` m to its right, at its corners, edges' middles
   * and center, from the drawn ground where the line carries it (`groundAt`), else the line's
   * samples at `s` (and its ends, as `lowest`, when `along` reaches past `s`).
   */
  under(s: number, along: number, across: number, lateral = 0): number {
    const fallback = along > 0 ? this.lowest(s - along, s + along) : this.groundAt(s);
    if (!this.sampler) return fallback;
    const { u, fh, r } = this.frame(s);
    const c = u.clone().scale(this.R);
    let lo = Infinity;
    for (const a of [-1, 0, 1])
      for (const b of [-1, 0, 1]) {
        const d = c
          .clone()
          .addScaled(fh, a * along)
          .addScaled(r, lateral + b * across)
          .normalize();
        const g = this.sampler(d);
        if (g === null) return Math.min(fallback, lo);
        lo = Math.min(lo, g);
      }
    return lo;
  }

  /** Unit direction at arc length `s`. */
  dir(s: number): Vec3d {
    const { i, t } = this.locate(s);
    return this.dirs[i]!.clone()
      .scale(1 - t)
      .addScaled(this.dirs[i + 1]!, t)
      .normalize();
  }

  /** The point `dz` m above the deck at arc length `s` (planet frame, m). */
  point(s: number, dz = 0): Vec3d {
    return this.dir(s).scale(this.R + this.deckAt(s) + dz);
  }

  /** Up (radial), horizontal forward and right (forward × up) at arc length `s`. */
  frame(s: number): { u: Vec3d; fh: Vec3d; r: Vec3d } {
    const { i } = this.locate(s);
    const u = this.dir(s);
    const f = this.dirs[i + 1]!.clone().sub(this.dirs[i]!);
    const fh = f.addScaled(u, -f.dot(u)).normalize();
    const r = fh.clone().cross(u).normalize();
    return { u, fh, r };
  }
}

// ---- Placement helpers ----

/**
 * A part from world point `a` to `b` along its x axis (model x ∈ [−0.5, 0.5]), its y
 * axis vertical (`sy` m per model unit) and its z axis level and square to the line
 * (`sz` m), `lateral` m to the right: sheared to follow a grade with plumb sides.
 */
function between(
  model: string,
  a: Vec3d,
  b: Vec3d,
  sy: number,
  sz: number,
  lateral = 0,
): Placement {
  const x = b.clone().sub(a);
  const at = a.clone().add(b).scale(0.5);
  const u = at.clone().normalize();
  const r = x.clone().cross(u).normalize();
  return {
    model,
    at: at.addScaled(r, lateral),
    x,
    y: u.scale(sy),
    z: r.scale(sz),
  };
}

/**
 * A part spanning the deck from arc length s0 to s1, its model y = 0 at `drop` m below
 * the deck line (see `between`).
 */
function along(
  path: DeckPath,
  model: string,
  s0: number,
  s1: number,
  drop: number,
  sy: number,
  sz: number,
  lateral = 0,
): Placement {
  return between(model, path.point(s0, -drop), path.point(s1, -drop), sy, sz, lateral);
}

/**
 * An upright part at arc length `s`, from elevation `bottom` to `top` (m) along its y
 * axis, `sx` m along the line and `sz` m across it, `lateral` m to the right.
 */
function upright(
  path: DeckPath,
  model: string,
  s: number,
  bottom: number,
  top: number,
  sx: number,
  sz: number,
  lateral = 0,
): Placement {
  const { u, fh, r } = path.frame(s);
  return {
    model,
    at: path
      .dir(s)
      .scale(path.R + bottom)
      .addScaled(r, lateral),
    x: fh.scale(sx),
    y: u.clone().scale(top - bottom),
    z: r.scale(sz),
  };
}

/**
 * A beam (a unit part along x, centered) from world point `a` to `b`, `thick` m
 * square, its z axis toward `side`.
 */
function beam(model: string, a: Vec3d, b: Vec3d, thick: number, side: Vec3d): Placement {
  const x = b.clone().sub(a);
  const xn = x.clone().normalize();
  const z = side.clone().addScaled(xn, -side.dot(xn)).normalize();
  const y = z.clone().cross(xn).normalize();
  return {
    model,
    at: a.clone().add(b).scale(0.5),
    x,
    y: y.scale(thick),
    z: z.scale(thick),
  };
}

/** Whether the line's end at arc length `s` rests on the ground (else it joins another piece). */
function grounded(path: DeckPath, s: number): boolean {
  return path.deckAt(s) - path.groundAt(s) < 4;
}

// ---- Stone arches ----

/** The stone style's proportions (`archLayout`, `placeStone`). */
export const STONE = {
  /** Deck width between parapets' outer faces (m) for a formation `w` m wide. */
  width: (w: number) => Math.min(11, Math.max(6, 0.75 * w)),
  /** Depth of the deck slab (m): the arches' tops lie this far below the road. */
  slab: 0.6,
  /** Pier thickness as a share of the arch spacing. */
  pier: 0.2,
  /** Piers stand this much wider than the deck (m), pilasters on the spandrels. */
  pierProud: 0.6,
  /** Each lower tier is this share of the deck's width thicker than the one over it. */
  setOff: 0.12,
  /** Each lower tier's piers are this much thicker along the line (the pier spec's taper). */
  batter: 1.14,
  /** Bay height (springing to slab) per meter of clear span: round arches (the crown at 0.8 of it). */
  round: 0.625,
  /** The flattest bay a low river bridge takes, per meter of clear span. */
  flat: 0.35,
  /** A lower tier of arches springs this many spacings below the deck, the next as far again. */
  tierAt: 1.5,
  maxTiers: 3,
  /** River piers' cutwaters end this share of the top tier's bay below the slab: over the springing. */
  cutwater: 0.55,
  /** Shortest abutment (m) at an end on the ground. */
  abutment: 5,
};

export interface ArchLayout {
  /** Pier center to pier center (m), and pier thickness (m). */
  spacing: number;
  pier: number;
  /** The arcade along the deck (m): its first and last pier centers. */
  start: number;
  end: number;
  /** Height (m) of a bay from its springing to the slab: the top tier's, and the lower tiers'. */
  rise: number;
  lowerRise: number;
  /** Depth below the deck (m) of the top of each tier's bays: tier 1 first. */
  tierTop: number[];
  /** The bays between consecutive piers, with the tiers of arches each holds (1–3). */
  bays: { s0: number; s1: number; tiers: number }[];
}

/**
 * Where a stone bridge's arches stand: `arches` arches over the span (one per
 * `archSpan`), their spacing `span / arches`. A valley bridge's piece takes as many
 * bays of that spacing as fit its own length. A bay holds a lower tier of arches
 * where the deck over the ground at its middle stands deeper than that tier's
 * springing: `tierAt` spacings for the second tier, about 2.5 for the third.
 */
export function archLayout(path: DeckPath, line: BridgeLine): ArchLayout {
  const L = path.length;
  const span = Math.min(L, line.span ?? L);
  const arches = line.arches ?? Math.max(1, Math.round(span / BRIDGE_TUNING.archSpan));
  // The spacing of the whole bridge's arches: a valley piece is shorter than its site.
  const want = (line.span ?? L) / Math.max(1, arches);
  const river = line.river ?? false;
  const n = river ? Math.max(1, arches) : Math.max(1, Math.round(L / want));
  const length = river ? span : L;
  const start = (L - length) / 2;
  const spacing = length / n;
  const pier = STONE.pier * spacing;
  const clear = spacing - pier;
  // The deck's height over the lowest ground: a low river bridge flattens its arches.
  let high = 0;
  for (let i = 0; i < path.s.length; i++)
    if (path.s[i]! >= start - 1 && path.s[i]! <= start + length + 1)
      high = Math.max(high, path.deck[i]! - path.ground[i]!);
  const lowerRise = STONE.round * clear;
  const rise = Math.max(STONE.flat * clear, Math.min(lowerRise, high - STONE.slab + 1));
  // The tiers' tops: the second tier springs tierAt spacings below the deck, each further
  // one a tier's pitch lower, and never above the tier over it.
  const tierTop = [STONE.slab];
  const pitch = Math.max(STONE.tierAt * spacing - STONE.slab - lowerRise, rise + 0.15 * spacing);
  for (let t = 1; t < STONE.maxTiers; t++) tierTop.push(STONE.slab + t * pitch);
  const bays: ArchLayout['bays'] = [];
  for (let k = 0; k < n; k++) {
    const s0 = start + k * spacing;
    const s1 = s0 + spacing;
    const mid = (s0 + s1) / 2;
    const h = path.deckAt(mid) - path.groundAt(mid);
    let tiers = 1;
    while (tiers < STONE.maxTiers && h >= tierTop[tiers]! + lowerRise) tiers++;
    bays.push({ s0, s1, tiers });
  }
  return { spacing, pier, start, end: start + length, rise, lowerRise, tierTop, bays };
}

/** The stone style: arcades, piers (with cutwaters over a river), deck, parapets, abutments. */
export function placeStone(path: DeckPath, line: BridgeLine): Placement[] {
  const out: Placement[] = [];
  const W = STONE.width(line.width);
  const lay = archLayout(path, line);
  const river = line.river ?? false;
  const L = path.length;
  const floor = path.lowest(0, L) - 4;
  // Each lower tier stands a little thicker than the one over it, its piers too (set-offs).
  const depth = (t: number) => W * (1 + STONE.setOff * t);
  const thick = (t: number) => lay.pier * STONE.batter ** t;
  // Arches: each bay's tiers, sheared along the deck between the pier faces.
  for (const bay of lay.bays) {
    for (let t = 0; t < bay.tiers; t++) {
      const Y = t === 0 ? lay.rise : lay.lowerRise;
      const top = lay.tierTop[t]!;
      const a = bay.s0 + thick(t) / 2;
      const b = bay.s1 - thick(t) / 2;
      out.push(along(path, 'bridge-arch', a, b, top + Y, Y, depth(t)));
    }
  }
  // Piers between bays, and at the arcade's ends where they are not on the ground (a
  // valley bridge's pieces join at a pier, placed once by the piece it ends): a segment
  // per tier of the bays beside it, the last down to the ground.
  const piers: { s: number; tiers: number }[] = [];
  const bays = lay.bays;
  for (let k = 1; k < bays.length; k++)
    piers.push({ s: bays[k]!.s0, tiers: Math.max(bays[k - 1]!.tiers, bays[k]!.tiers) });
  if (!river && !grounded(path, lay.end))
    piers.push({ s: lay.end, tiers: bays[bays.length - 1]!.tiers });
  for (const { s, tiers } of piers) {
    // The lowest ground under the pier's lowest tier, its cutwaters' reach included.
    const g = path.under(s, thick(tiers - 1) * 0.57, (depth(tiers - 1) + STONE.pierProud) * 0.57);
    const bottom = river ? Math.min(g - FOOTING.pier, floor) : g - FOOTING.pier;
    const deck = path.deckAt(s);
    const top = deck - STONE.slab;
    if (top - bottom < 0.5) continue;
    for (let t = 0; t < tiers; t++) {
      const hi = deck - lay.tierTop[t]!;
      const lo = t + 1 < tiers ? deck - lay.tierTop[t + 1]! : bottom;
      if (hi - Math.max(lo, bottom) > 0.2)
        out.push(
          upright(
            path,
            'bridge-pier',
            s,
            Math.max(lo, bottom),
            hi,
            thick(t),
            depth(t) + STONE.pierProud,
          ),
        );
    }
    if (river) {
      // Cutwaters up to the haunches of the top tier's arches, above the water.
      const crest = top - lay.rise * STONE.cutwater;
      if (crest - bottom > 0.5)
        out.push(upright(path, 'bridge-cutwater', s, bottom, crest, lay.pier, W + STONE.pierProud));
    }
  }
  // Abutments: from each end on the ground into the arcade's first pier.
  const ends: [number, number][] = [];
  if (river || grounded(path, 0))
    ends.push([0, Math.max(lay.start + lay.pier / 2, Math.min(STONE.abutment, L / 4))]);
  if (river || grounded(path, L))
    ends.push([Math.min(lay.end - lay.pier / 2, L - Math.min(STONE.abutment, L / 4)), L]);
  for (const [s0, s1] of ends) {
    if (s1 - s0 < 0.5) continue;
    const bottom =
      path.under((s0 + s1) / 2, (s1 - s0) / 2, (W + STONE.pierProud) / 2) - FOOTING.abutment;
    const drop = (path.deckAt(s0) + path.deckAt(s1)) / 2 - bottom;
    if (drop <= STONE.slab) continue;
    out.push(along(path, 'bridge-abutment', s0, s1, drop, drop - STONE.slab, W + STONE.pierProud));
  }
  // Deck and parapets, bay by bay so they meet the arches' tops, and over the approaches.
  const stations = [0, ...lay.bays.map((b) => b.s0), lay.end, L].filter(
    (s, i, all) => i === 0 || s - all[i - 1]! > 0.5,
  );
  if (L - stations[stations.length - 1]! > 1e-6) stations.push(L);
  for (let i = 0; i + 1 < stations.length; i++) {
    const s0 = stations[i]!;
    const s1 = stations[i + 1]!;
    out.push(along(path, 'bridge-deck-stone', s0, s1, 0, 1, W));
    for (const side of [-1, 1])
      out.push(along(path, 'bridge-parapet-stone', s0, s1, 0, 1, 1, side * (W / 2 - 0.225)));
  }
  return out;
}

// ---- Timber trestles ----

/** The timber style's proportions (`placeTimber`). */
export const TIMBER = {
  width: (w: number) => Math.min(8.5, Math.max(4, 0.6 * w)),
  /** Longest distance between bents (m). */
  bent: 6,
  /** Tallest story of a bent between girts (m). */
  story: 5,
  /** Planks and stringers: the bents' caps lie this far below the deck (m). */
  slab: 0.64,
  /** Sections (m) of the bents' posts and braces. */
  post: 0.35,
  brace: 0.16,
  /** Rail posts: height over the deck (m) and section. */
  rail: 1.1,
  railPost: 0.18,
};

/** The timber style: post bents with cross braces under a plank deck with rails. */
export function placeTimber(path: DeckPath, line: BridgeLine): Placement[] {
  const out: Placement[] = [];
  const W = TIMBER.width(line.width);
  const L = path.length;
  const n = Math.max(1, Math.ceil(L / TIMBER.bent - 0.01));
  const river = line.river ?? false;
  const floor = path.lowest(0, L) - 1.5;
  const half = W / 2 - 0.3;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * L;
    const { fh, r } = path.frame(s);
    const dir = path.dir(s);
    const at = (z: number, e: number) =>
      dir
        .clone()
        .scale(path.R + e)
        .addScaled(r, z);
    const deck = path.deckAt(s);
    if ((k === 0 || k === n) && grounded(path, s)) {
      // A log crib under the deck's end.
      const s0 = k === 0 ? 0 : L - 3;
      const s1 = k === 0 ? 3 : L;
      const bottom = path.under((s0 + s1) / 2, (s1 - s0) / 2, (W + 0.6) / 2) - FOOTING.timber;
      const drop = (path.deckAt(s0) + path.deckAt(s1)) / 2 - bottom;
      if (drop > TIMBER.slab)
        out.push(along(path, 'bridge-crib', s0, s1, drop, drop - TIMBER.slab, W + 0.6));
    } else {
      const top = deck - TIMBER.slab;
      // The lower of the ground under the two posts.
      const g = Math.min(path.under(s, 0, 0.3, -half), path.under(s, 0, 0.3, half));
      const bottom = river ? Math.min(g - FOOTING.timber, floor) : g - FOOTING.timber;
      const h = top - bottom;
      if (h > 0.5) {
        // Two posts under a cap; per story an X of braces, and a girt between stories.
        for (const z of [-half, half])
          out.push(beam('bridge-post-timber', at(z, bottom), at(z, top), TIMBER.post, fh));
        out.push(
          beam(
            'bridge-beam-timber',
            at(-half - 0.4, top - 0.2),
            at(half + 0.4, top - 0.2),
            0.4,
            fh,
          ),
        );
        const stories = Math.max(1, Math.ceil(h / TIMBER.story));
        for (let j = 0; j < stories; j++) {
          const e1 = j === 0 ? top - 0.4 : top - (j * h) / stories;
          const e0 = top - ((j + 1) * h) / stories;
          if (j > 0) out.push(beam('bridge-beam-timber', at(-half, e1), at(half, e1), 0.24, fh));
          if (e1 - e0 > 1.2) {
            out.push(beam('bridge-beam-timber', at(-half, e0), at(half, e1), TIMBER.brace, fh));
            out.push(beam('bridge-beam-timber', at(half, e0), at(-half, e1), TIMBER.brace, fh));
          }
        }
      }
    }
    // Rail posts at both edges.
    for (const side of [-1, 1]) {
      const z = side * (W / 2 - 0.1);
      out.push(
        beam(
          'bridge-post-timber',
          at(z, deck - 0.1),
          at(z, deck + TIMBER.rail),
          TIMBER.railPost,
          fh,
        ),
      );
    }
  }
  for (let k = 0; k < n; k++) {
    const s0 = (k / n) * L;
    const s1 = ((k + 1) / n) * L;
    out.push(along(path, 'bridge-deck-timber', s0, s1, 0, 1, W));
    for (const side of [-1, 1])
      out.push(along(path, 'bridge-rail-timber', s0, s1, 0, 1, 1, side * (W / 2 - 0.1)));
  }
  return out;
}

// ---- Rope suspension ----

/** The rope style's proportions (`placeRope`). */
export const ROPE = {
  width: () => 2.2,
  /** The gates stand this far in from the line's ends (m). */
  gate: 2.5,
  /** Sag of the deck and hand ropes as a share of the span between the gates. */
  sag: 1 / 12,
  /** Least sag where the ground under the deck is close, as a share of the span. */
  minSag: 1 / 24,
  /** Least clearance (m) kept over the ground under the deck where the sag allows. */
  clearance: 1.5,
  /** Hand ropes over the deck (m), and their and the hangers' radii (m). */
  handrail: 1.1,
  handRadius: 0.06,
  hangerRadius: 0.03,
  /** The landing's foot under the deck (m) and its half-sizes along and across the line, the spec's. */
  landing: 3.2,
  landingHalf: [2.25, 2.6] as const,
  /** Longest deck segment (m); a hanger stands at every joint. */
  segment: 3,
  /**
   * The least the deck stands over the drawn ground anywhere between the gates (m), and over
   * the highest drawn ground under a gate's landing (m): where the line's deck would come
   * closer, the whole rope is raised (WP-2.135, D-754). A path's footbridge holds its deck at
   * the record's banks plus `FOOTBRIDGE_LIFT`, the level-5 relief the drawn surface can stand
   * meters above, and its least sag then hung the planks under the ground.
   */
  floor: 0.5,
  step: 0.4,
  /** Spacing of the drawn ground's samples under the deck (m). */
  probe: 2,
};

/**
 * Depth (m) below the chord, at `x` m from one end, of a catenary hung across `span` m
 * with `sag` m at its middle: c (cosh(span / 2c) − 1) = sag.
 */
export function catenaryDrop(x: number, span: number, sag: number): number {
  if (!(sag > 0) || !(span > 0)) return 0;
  const h = span / 2;
  let lo = h / 60;
  let hi = 1e4 * h;
  for (let i = 0; i < 80; i++) {
    const c = Math.sqrt(lo * hi);
    if (c * (Math.cosh(h / c) - 1) > sag) lo = c;
    else hi = c;
  }
  const c = Math.sqrt(lo * hi);
  return sag - c * (Math.cosh((x - h) / c) - 1);
}

/**
 * The rope deck's sag (m) between arc lengths sA and sB: `sag` of the span, less where
 * the ground would come within `clearance` of it, never under `minSag`.
 */
export function ropeSag(
  path: DeckPath,
  sA: number,
  sB: number,
  dA = path.deckAt(sA),
  dB = path.deckAt(sB),
): number {
  const span = sB - sA;
  let sag = ROPE.sag * span;
  for (let i = 0; i < path.s.length; i++) {
    const s = path.s[i]!;
    if (s <= sA || s >= sB) continue;
    const shape = catenaryDrop(s - sA, span, 1);
    if (shape < 0.05) continue;
    const chord = dA + ((dB - dA) * (s - sA)) / span;
    sag = Math.min(sag, (chord - path.ground[i]! - ROPE.clearance) / shape);
  }
  return Math.max(ROPE.minSag * span, sag);
}

/** A rope deck's hang: the gates' arc lengths, their deck heights (m) and the sag (m). */
export interface RopeHang {
  sA: number;
  sB: number;
  dA: number;
  dB: number;
  sag: number;
}

/**
 * Where the rope style hangs its deck (WP-2.135, D-754): the gates `ROPE.gate` m in from the
 * line's ends at the line's deck, raised to stand `ROPE.step` over the highest drawn ground under
 * each landing; the sag of `ropeSag`; then the whole rope raised by what the catenary would lack
 * of `ROPE.floor` over the drawn ground under it, probed every `ROPE.probe` m. Without a drawn
 * ground (`groundAt`) the line's samples stand in for it, so a deck the line already holds clear
 * keeps its old hang.
 */
export function ropeHang(path: DeckPath): RopeHang {
  const L = path.length;
  const sA = Math.min(ROPE.gate, L * 0.1);
  const sB = L - sA;
  const span = sB - sA;
  const landing = (s: number) => {
    const h = ROPE.landingHalf[0];
    return Math.max(path.drawnAt(Math.max(0, s - h)), path.drawnAt(s), path.drawnAt(Math.min(L, s + h)));
  };
  let dA = Math.max(path.deckAt(sA), landing(sA) + ROPE.step);
  let dB = Math.max(path.deckAt(sB), landing(sB) + ROPE.step);
  const sag = ropeSag(path, sA, sB, dA, dB);
  let lift = 0;
  const n = Math.max(4, Math.ceil(span / ROPE.probe));
  for (let i = 1; i < n; i++) {
    const x = (span * i) / n;
    const e = dA + ((dB - dA) * i) / n - catenaryDrop(x, span, sag);
    lift = Math.max(lift, path.drawnAt(sA + x) + ROPE.floor - e);
  }
  dA += lift;
  dB += lift;
  return { sA, sB, dA, dB, sag };
}

/** The rope style: stone gates, a sagging plank deck, hand ropes and hangers. */
export function placeRope(path: DeckPath): Placement[] {
  const out: Placement[] = [];
  const W = ROPE.width();
  const { sA, sB, dA, dB, sag } = ropeHang(path);
  const span = sB - sA;
  const n = Math.max(4, Math.ceil(span / ROPE.segment));
  const deck: Vec3d[] = [];
  for (let i = 0; i <= n; i++) {
    const s = sA + (span * i) / n;
    const chord = dA + ((dB - dA) * i) / n;
    const e = chord - catenaryDrop((span * i) / n, span, sag);
    deck.push(path.dir(s).scale(path.R + e));
  }
  const rightAt = (i: number) => {
    const a = deck[Math.max(0, i - 1)]!;
    const b = deck[Math.min(n, i + 1)]!;
    const u = deck[i]!.clone().normalize();
    return b.clone().sub(a).cross(u).normalize();
  };
  const hand = (i: number, side: number) =>
    deck[i]!.clone()
      .addScaled(deck[i]!.clone().normalize(), ROPE.handrail)
      .addScaled(rightAt(i), side * (W / 2 + 0.05));
  for (let i = 0; i < n; i++) {
    out.push(between('bridge-deck-rope', deck[i]!, deck[i + 1]!, 1, 1));
    for (const side of [-1, 1]) {
      const a = hand(i, side);
      const b = hand(i + 1, side);
      out.push(beam('bridge-rope', a, b, 2 * ROPE.handRadius, a.clone().normalize()));
      if (i > 0) {
        const foot = deck[i]!.clone().addScaled(rightAt(i), side * (W / 2));
        out.push(beam('bridge-rope', foot, a, 2 * ROPE.hangerRadius, rightAt(i)));
      }
    }
  }
  // The gates: a stone landing and two pylons at each end, square to the line; where the ground
  // under a landing falls below its foot (a gate at a gorge's lip, or where the rope bridge meets
  // a trestle or arches in the air), a stone pier under it to the ground (WP-2.98a, D-639).
  for (const [s, d] of [
    [sA, dA],
    [sB, dB],
  ] as const) {
    const { u, fh, r } = path.frame(s);
    out.push({ model: 'bridge-rope-gate', at: path.dir(s).scale(path.R + d), x: fh, y: u, z: r });
    const foot = d - ROPE.landing;
    const g = path.under(s, ROPE.landingHalf[0], ROPE.landingHalf[1]) - FOOTING.landing;
    if (foot - g > 0.05) {
      const [a, b] = ROPE.landingHalf;
      out.push({
        model: 'bridge-abutment',
        at: path.dir(s).scale(path.R + g),
        x: fh.clone().scale(2 * a - 0.1),
        y: u.clone().scale(foot - g + 0.1),
        z: r.clone().scale(2 * b - 0.1),
      });
    }
  }
  return out;
}

/** A kind of the kit: its deck width for a formation `w` m wide, and its parts. */
export interface BridgeKitStyle {
  width: (w: number) => number;
  place: (path: DeckPath, line: BridgeLine) => Placement[];
}

/**
 * A ford's stones (WP-2.6, P-016; WP-2.135, D-755): across the drawn water from bank to bank on
 * a meandering line, their tops `rise` m over the water. Tuning values.
 */
export const FORD = {
  /** The mean step between stones (m); each step is drawn between `step` times it. */
  stride: 0.8,
  step: [0.7, 1.35] as const,
  /** The stones' tops over the water (m): the record bakes it into the stones' deck, `fordRecords`. */
  rise: 0.05,
  /**
   * The highest water a ford's stones are trusted to break over the walked line (m):
   * past this the record's surface has lost the channel (D-583) and the stones lie
   * on the walked line itself, a wade's depth under whatever water is there.
   */
  wade: 0.6,
  /** Each stone's scale between these, its plan's aspect within `aspect`, its height within `tall`. */
  scale: [0.75, 1.2] as const,
  aspect: [0.8, 1.2] as const,
  tall: [1, 1.5] as const,
  /** The model's top over its origin (m, `bridge-step-stone`'s spec). */
  top: 0.12,
  /** The line's meander across the chord: amplitude (m) and wavelength (m), each drawn between. */
  meander: [0.45, 0.95] as const,
  wavelength: [3.5, 8] as const,
  /** Each stone's own scatter off the meander (m, either way). */
  scatter: 0.15,
  /** How far along the chord the drawn water is looked for (m), and the probe's step (m). */
  reach: 60,
  probe: 0.5,
  /** Dry gaps shorter than this (m) inside the water do not end it (a bar, a ragged bank). */
  gap: 1.5,
  /** The stones reach this far past each edge of the drawn water (m): onto the bank's lip. */
  margin: 0.3,
};

/** A small hash of `i` and `salt` in [0, 1): the stand-in jitter where a line has no `random`. */
const fordHash = (i: number, salt: number): number => {
  let x = Math.imul(i + 1, 0x9e3779b1) ^ salt;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  return ((x >>> 0) % 4096) / 4096;
};

/**
 * Where the drawn water crosses a ford's chord: the run of wet probes (`waterAt`'s edge below 0)
 * nearest the chord's middle, out to `FORD.reach` either way, dry gaps under `FORD.gap` bridged;
 * in m along the chord from its middle, or null where the chord meets no drawn water.
 */
export function fordWater(
  wetAt: (x: number) => boolean,
  reach = FORD.reach,
): { from: number; to: number } | null {
  const step = FORD.probe;
  let seed: number | null = null;
  for (let k = 0; k * step <= reach && seed === null; k++)
    for (const x of k === 0 ? [0] : [-k * step, k * step])
      if (wetAt(x)) {
        seed = x;
        break;
      }
  if (seed === null) return null;
  const grow = (dir: number) => {
    let edge = seed!;
    let dry = 0;
    for (let x = seed! + dir * step; Math.abs(x) <= reach; x += dir * step) {
      if (wetAt(x)) {
        edge = x;
        dry = 0;
      } else if ((dry += step) > FORD.gap) break;
    }
    return edge;
  };
  return { from: grow(-1), to: grow(1) };
}

/**
 * A footpath's ford: flat stones from the drawn water's edge on one bank to the other's, on a
 * line that meanders across the chord — a seeded swing of its own amplitude and wavelength, each
 * stone scattered off it, a varied stride, each stone turned, scaled and stretched — so no two
 * fords lay the same line. Each stone's top stands `FORD.rise` over the water the world draws
 * under it (`waterAt`'s level: the river drawn on its carved bed, a lake or a pool at its level)
 * and its base sinks into the bed. Without the drawn water (tests, tools) the stones keep to the
 * line's length and its deck (the record's water plus `rise`). The jitters come from the line's
 * `random` (the bridge layer's `rng(seed, 'ford-stones')` per crossing), else an index hash, so
 * the same ford stands whatever rebuilds it. A trail fords with nothing (P-016).
 */
function placeFord(path: DeckPath, line: BridgeLine): Placement[] {
  const out: Placement[] = [];
  const R = path.R;
  const L = path.length;
  let k = 0;
  const random = line.random ?? (() => fordHash(k++, 0x51a7));
  const between = (r: readonly [number, number] | readonly number[]) =>
    r[0]! + (r[1]! - r[0]!) * random();
  const mid = path.dir(L / 2);
  const frame = path.frame(L / 2);
  let fh = frame.fh;
  if (line.across) {
    const a = line.across.clone().addScaled(mid, -line.across.dot(mid));
    if (a.length() > 1e-9) fh = a.normalize().scale(a.dot(frame.fh) < 0 ? -1 : 1);
  }
  const r = fh.clone().cross(mid).normalize();
  const along = (x: number, side = 0) =>
    mid
      .clone()
      .scale(R)
      .addScaled(fh, x)
      .addScaled(r, side)
      .normalize();
  const water = line.waterAt;
  let from = -L / 2;
  let to = L / 2;
  if (water) {
    const run = fordWater((x) => (water(along(x))?.edge ?? 1) < 0, Math.max(FORD.reach, L));
    if (run) {
      from = run.from - FORD.margin;
      to = run.to + FORD.margin;
    }
  }
  const amp = between(FORD.meander);
  const lambda = between(FORD.wavelength);
  const phase = 2 * Math.PI * random();
  const span = Math.max(to - from, 1e-6);
  let x = from + 0.25 * FORD.stride * random();
  for (;;) {
    // The swing eases toward the chord at both banks, where the stones meet the path.
    const t = Math.min(1, Math.max(0, (x - from) / span));
    const ease = 0.35 + 0.65 * Math.sin(Math.PI * t);
    const side =
      amp * ease * Math.sin((2 * Math.PI * (x - from)) / lambda + phase) +
      FORD.scatter * (2 * random() - 1);
    const d = along(x, side);
    const u = d.clone();
    const level = water?.(d)?.level ?? path.deckAt(Math.min(L, Math.max(0, x + L / 2))) - FORD.rise;
    const scale = between(FORD.scale);
    const aspect = between(FORD.aspect);
    const tall = between(FORD.tall);
    const turn = 2 * Math.PI * random();
    const fx = fh.clone().addScaled(u, -fh.dot(u)).normalize();
    const rx = fx.clone().cross(u).normalize();
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    out.push({
      model: 'bridge-step-stone',
      at: d.clone().scale(R + level + FORD.rise - FORD.top * scale * tall),
      x: fx
        .clone()
        .scale(cos)
        .addScaled(rx, sin)
        .scale(scale * aspect),
      y: u.clone().scale(scale * tall),
      z: rx
        .clone()
        .scale(cos)
        .addScaled(fx, -sin)
        .scale(scale / aspect),
    });
    if (x >= to) break;
    x = Math.min(to, x + FORD.stride * between(FORD.step));
  }
  return out;
}

/** The kit's kinds: a new kind is an entry here and its specs in `src/data/models/`. */
export const BRIDGE_KIT: Record<BridgeStyle, BridgeKitStyle> = {
  stone: { width: STONE.width, place: placeStone },
  timber: { width: TIMBER.width, place: placeTimber },
  rope: { width: ROPE.width, place: placeRope },
  ford: { width: () => 1, place: placeFord },
};

/** The kit parts of a structure, in the planet frame (m from the planet's center). */
export function placeBridge(line: BridgeLine, R: number): Placement[] {
  return BRIDGE_KIT[line.style].place(new DeckPath(line, R), line);
}

/** Merges the placed parts into one geometry about the structure's origin. */
export function assembleBridge(line: BridgeLine, R: number): BridgeGeometry {
  return mergeParts(placeBridge(line, R), line.points[0]!.clone().scale(R));
}

/** Merges placed parts into one geometry about `origin`. */
export function mergeParts(parts: readonly Placement[], origin: Vec3d): BridgeGeometry {
  let tris = 0;
  for (const p of parts) tris += kitModel(p.model).triangles;
  const position = new Float32Array(tris * 9);
  const normal = new Float32Array(tris * 9);
  const color = new Float32Array(tris * 9);
  const ao = new Float32Array(tris * 3);
  const paint = new Float32Array(tris * 9);
  const soft = new Float32Array(tris * 12);
  const tint = new Float32Array(tris * 9);
  // The faces' level axes: east and north at the origin, its radial up.
  const up = origin.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  const U = [up.x, up.y, up.z] as const;
  const E = [east.x, east.y, east.z] as const;
  const N = [north.x, north.y, north.z] as const;
  const uv = new Float32Array(6);
  let v = 0;
  let radius = 0;
  for (const p of parts) {
    const m = kitModel(p.model);
    const { x: X, y: Y, z: Z } = p;
    // Normals under a general linear map: its cofactor matrix (the inverse transpose × det).
    const yz = Y.clone().cross(Z);
    const zx = Z.clone().cross(X);
    const xy = X.clone().cross(Y);
    const sign = X.dot(yz) < 0 ? -1 : 1;
    const ox = p.at.x - origin.x;
    const oy = p.at.y - origin.y;
    const oz = p.at.z - origin.z;
    for (let k = 0; k < m.triangles * 3; k++, v++) {
      const x = m.position[k * 3]!;
      const y = m.position[k * 3 + 1]!;
      const z = m.position[k * 3 + 2]!;
      const px = ox + X.x * x + Y.x * y + Z.x * z;
      const py = oy + X.y * x + Y.y * y + Z.y * z;
      const pz = oz + X.z * x + Y.z * y + Z.z * z;
      position[v * 3] = px;
      position[v * 3 + 1] = py;
      position[v * 3 + 2] = pz;
      radius = Math.max(radius, Math.hypot(px, py, pz));
      const nx = m.normal[k * 3]!;
      const ny = m.normal[k * 3 + 1]!;
      const nz = m.normal[k * 3 + 2]!;
      const wx = yz.x * nx + zx.x * ny + xy.x * nz;
      const wy = yz.y * nx + zx.y * ny + xy.y * nz;
      const wz = yz.z * nx + zx.z * ny + xy.z * nz;
      const nl = (Math.hypot(wx, wy, wz) || 1) * sign;
      normal[v * 3] = wx / nl;
      normal[v * 3 + 1] = wy / nl;
      normal[v * 3 + 2] = wz / nl;
      // The soft forms (WP-2.55b): the smooth normal under the same map, its occlusion, its color.
      const sx = m.soft[k * 4]!;
      const sy = m.soft[k * 4 + 1]!;
      const sz = m.soft[k * 4 + 2]!;
      const qx = yz.x * sx + zx.x * sy + xy.x * sz;
      const qy = yz.y * sx + zx.y * sy + xy.y * sz;
      const qz = yz.z * sx + zx.z * sy + xy.z * sz;
      const ql = (Math.hypot(qx, qy, qz) || 1) * sign;
      soft[v * 4] = qx / ql;
      soft[v * 4 + 1] = qy / ql;
      soft[v * 4 + 2] = qz / ql;
      soft[v * 4 + 3] = m.soft[k * 4 + 3]!;
      tint[v * 3] = m.tint[k * 3]!;
      tint[v * 3 + 1] = m.tint[k * 3 + 1]!;
      tint[v * 3 + 2] = m.tint[k * 3 + 2]!;
      color[v * 3] = m.color[k * 3]!;
      color[v * 3 + 1] = m.color[k * 3 + 1]!;
      color[v * 3 + 2] = m.color[k * 3 + 2]!;
      ao[v] = m.ao[k]!;
      if (k % 3 === 2) {
        const o = (v - 2) * 3;
        faceUv(
          position.subarray(o, o + 3),
          position.subarray(o + 3, o + 6),
          position.subarray(o + 6, o + 9),
          U,
          E,
          N,
          uv,
          0,
        );
        for (let c = 0; c < 3; c++) {
          paint[o + c * 3] = uv[c * 2]!;
          paint[o + c * 3 + 1] = uv[c * 2 + 1]!;
          paint[o + c * 3 + 2] = m.material[(k - 2) / 3]!;
        }
      }
    }
  }
  return { origin, position, normal, color, ao, paint, soft, tint, triangles: tris, radius };
}
