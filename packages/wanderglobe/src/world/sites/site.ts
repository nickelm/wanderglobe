/**
 * Sites (P-079): what a host puts on the world by its own rules as the eye comes near — an old
 * bank, a mound, walls that have come down. The host names each place and lays it itself, on the
 * ground read here; the world view adds the earthworks to the one edit stack
 * (`TerrainEdits.adoptSite`), draws the stones and gives them to the obstacle records
 * (`render/world/sites/siteLayer.ts`).
 *
 * The ground a site is laid on has no settlement's and no other site's operators in it, and what
 * is `taken` comes from the world's own records, so a site is the same whatever was seen first.
 */
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { WorldSeed } from '../../core/rng';
import type { EditOperator, TerrainEdits } from '../edits';
import type { FineRelief } from '../fineRelief';
import type { BigForm } from '../forms/bigForms';
import type { TileData } from '../gpu/tileSynth';
import { SettlementFrame } from '../settlements/frame';
import { groundContext, GROUND } from '../settlements/grown/groundOps';
import type { Reach } from '../settlements/grown/groundOps';
import { PatchFiller, patchTiles } from '../settlements/grown/groundPatch';

/**
 * A stretch of a wall come down, a stone set upright, a headstone or a boulder; of the tall ones, a gable with an
 * empty window, a pier, or a tower's corner, whose two walls meet at the left of its near side. Of an
 * arcade, a bay with its arch, the stump of one at its left pier, a length of the channel on top,
 * and a block that still stands: a pier or a wall. Of what lies on the ground, a paved floor and a
 * pool's round lining, whose height is counted from its bottom.
 */
export type SiteShape =
  | 'wall'
  | 'standing'
  | 'headstone'
  | 'boulder'
  | 'gable'
  | 'pier'
  | 'tower'
  | 'arch'
  | 'arch-broken'
  | 'conduit'
  | 'block'
  | 'floor'
  | 'basin';

/** A stretch of old masonry or a single stone, standing on the edited ground. */
export interface SiteStone {
  /** Unit direction of its middle. */
  dir: readonly [number, number, number];
  /** The way its length runs (rad, clockwise from north). */
  heading: number;
  /** Length, thickness and height over the ground (m); a third as much again goes under it. */
  size: readonly [number, number, number];
  /** How far it leans over (rad). */
  lean: number;
  shape: SiteShape;
  /**
   * Where its top is, for what is built to a height of its own rather than on the ground (m over the
   * sea): `size` then reaches from there down to its foot, wherever the ground is. `ground` is what
   * lies under it, as the host read it.
   */
  stands?: { top: number; ground: number };
  /** A wall that kept its height from end to end. */
  even?: boolean;
  /** The share of a floor that is left, 0 to 1; all of it where the host does not say. */
  kept?: number;
  /** What it is, as a ray's hit and a body's contact name it. */
  what: string;
}

/** What its stones are and what the years have done to them. */
export interface SiteLook {
  /** The stone's color, `#rrggbb`; the kit's gray where the host names none. */
  color?: string;
  /** How much moss there is on them, and how much soot of a fire, 0 to 1. */
  moss?: number;
  soot?: number;
  /** How far dust and earth in the color of the land around have settled on them, 0 to 1. */
  dust?: number;
}

/** The ground a site is laid on. */
export interface SiteGround {
  /** The planet's radius (m). */
  radius: number;
  /**
   * Readies the ground within `size` m of a place, in steps. A host that does this before it reads
   * there keeps each of its own steps short; what it reads is the same without.
   */
  prepare(dir: Readonly<Vec3d>, size: number): Generator<void>;
  /** Height above the sea (m). */
  height(dir: Readonly<Vec3d>): number;
  /**
   * The land's height (m) and whether the sea or a lake covers it, without its small relief, its
   * roads and its rivers: a thousandth of what `height` costs, for a search over many kilometers.
   */
  land(dir: Readonly<Vec3d>): { height: number; wet: boolean };
  /** Whether water stands or flows there. */
  wet(dir: Readonly<Vec3d>): boolean;
  /** How densely trees stand there, 0 to 1. */
  forest(dir: Readonly<Vec3d>): number;
  /** Whether a settlement, a road, a tunnel's mouth or a big form comes within `size` m. */
  taken(dir: Readonly<Vec3d>, size: number): boolean;
  /** Whether a road or a tunnel's mouth itself comes within `size` m, with no room left beside it. */
  way(dir: Readonly<Vec3d>, size: number): boolean;
}

/** A site as the host laid it. */
export interface LaidSite {
  dir: readonly [number, number, number];
  /** How far its stones and earth reach from there (m). */
  radius: number;
  /** Numbered operators of the kind `site` (`ref` the site's own number). */
  operators: readonly EditOperator[];
  stones: readonly SiteStone[];
  look?: SiteLook;
  /** Where no trees grow, and no grass unless it says so: lines of unit directions, and how far on both sides (m). */
  clear?: readonly SiteClearing[];
  /**
   * How far the land round it has gone wild: nobody plows within `reach` m of it, and all do again
   * `fade` m farther out. The fields do not read it yet (P-083).
   */
  wild?: { reach: number; fade: number };
  /** How full of daisies its radius is in their season, where the climate lets them grow: 0 to 1, none by itself. */
  flowers?: number;
  /** Trees that stand there by the host's will. The world view does not draw them yet (P-083). */
  trees?: readonly SiteTree[];
  /** Sites that only this one could name, such as the parts of a line it has found: held from now on. */
  more?: readonly Site[];
}

/** A tree of the kit, by its name there. */
export interface SiteTree {
  kind: 'oak-dead' | 'fir-dead';
  /** Unit direction of its foot, the way it faces (rad, clockwise from north), and its size as a share of its own. */
  dir: readonly [number, number, number];
  heading: number;
  scale: number;
}

export interface SiteClearing {
  a: readonly [number, number, number];
  b: readonly [number, number, number];
  reach: number;
  /** Only trees keep off: grass, flowers and bushes grow there as they would. */
  grown?: true;
}

/** A place of the host's. */
export interface Site {
  /** Its own among the host's sites. */
  key: string;
  /** Where it is looked for, a unit direction, and how far from there the host reads the ground (m). */
  at: readonly [number, number, number];
  reach: number;
  /** From how far its stones are drawn (m), where that is not the world view's own distance. */
  seen?: number;
  /** Sites by key that are laid, or refused, before this one, which may then ask where they stand. */
  after?: readonly string[];
  /**
   * Lays it, or says in words why nothing is laid. In steps: the world view goes on with them as
   * its frames have time.
   */
  lay(ground: SiteGround): Generator<void, LaidSite | string>;
}

/**
 * Sites without number, such as the farms of three thousand years: the world view asks only for
 * those near the eye, and forgets them once it is far away.
 */
export interface SiteField {
  /** How near the eye they are asked for and laid (m). */
  range: number;
  /** Those within `range` m of a place, each the same wherever it is asked from. */
  near(at: Readonly<Vec3d>, range: number): readonly Site[];
}

/** The settlements a site keeps clear of. */
export interface SiteTown {
  dir: Readonly<Vec3d>;
  /** Its built-up reach (m). */
  radius: number;
}

export const SITE = {
  /** How far a site keeps from a settlement's outline and from a road's edge (m). */
  town: 150,
  road: 12,
} as const;

/** What the ground is read from: the world, and the data tiles held for this site. */
export interface SiteHost {
  radius: number;
  seed: WorldSeed;
  edits: TerrainEdits | null;
  fineRelief: FineRelief | null;
  tile(key: TileKey): TileData | null | undefined;
  /** The settlements within `reach` m of a place. */
  towns(at: Readonly<Vec3d>, reach: number): readonly SiteTown[];
  /** The world's big forms: nothing is laid on one or on its skirt. */
  forms?: readonly BigForm[];
}

/** The level-6 data tiles a site's ground needs. */
export const siteTiles = (site: Pick<Site, 'at' | 'reach'>, radius: number): TileKey[] => {
  const cell = 50;
  const n = Math.ceil(site.reach / cell);
  return patchTiles(
    site.at as [number, number, number],
    { x0: -n * cell, y0: -n * cell, cell, nx: 2 * n + 1, ny: 2 * n + 1 },
    radius,
  );
};

const far = (r: Reach, x: number, y: number): number => {
  const [dx, dy] = [r.bx - r.ax, r.by - r.ay];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - r.ax) * dx + (y - r.ay) * dy) / l2)) : 0;
  const [ex, ey] = [x - r.ax - t * dx, y - r.ay - t * dy];
  return Math.sqrt(ex * ex + ey * ey) - r.half;
};

/** The ground of a site; every tile of `siteTiles` must be held. Outside them all is sea. */
export function siteGround(host: SiteHost, site: Pick<Site, 'at' | 'reach'>): SiteGround {
  const { radius, edits } = host;
  const at = new Vec3d(...site.at);
  const center = site.at as [number, number, number];
  const reader = new PatchFiller(host, center, { x0: 0, y0: 0, cell: 1, nx: 1, ny: 1 });
  const frame = new SettlementFrame(center, radius);
  const context = edits ? groundContext(edits, frame, site.reach) : { roads: [], mouths: [] };
  const towns = host.towns(at, site.reach).map((t) => {
    const [x, y] = frame.toPlane(t.dir.x, t.dir.y, t.dir.z);
    return { ax: x, ay: y, bx: x, by: y, half: t.radius };
  });
  const forms = (host.forms ?? [])
    .filter((f) => at.distanceTo(f.at) * radius < 2 * site.reach + f.shape.reach)
    .map((f) => {
      const [x, y] = frame.toPlane(f.at.x, f.at.y, f.at.z);
      return { ax: x, ay: y, bx: x, by: y, half: f.shape.reach };
    });
  const lasts = new Vec3d(2, 0, 0);
  let last = { height: -1, wet: true, forest: 0 };
  // The height, the water and the trees of a place are asked one after another.
  const read = (d: Readonly<Vec3d>): typeof last => {
    if (d.x === lasts.x && d.y === lasts.y && d.z === lasts.z) return last;
    lasts.set(d.x, d.y, d.z);
    return (last = reader.read(d) ?? { height: -1, wet: true, forest: 0 });
  };
  return {
    radius,
    *prepare(d, size) {
      const [x, y] = frame.toPlane(d.x, d.y, d.z);
      // The tiles read are about 400 m wide.
      const n = Math.max(1, Math.ceil(size / 150));
      for (let j = -n; j <= n; j++)
        for (let i = -n; i <= n; i++)
          yield* reader.prepare(
            new Vec3d(...frame.toSphere(x + (i * size) / n, y + (j * size) / n)),
          );
    },
    height: (d) => read(d).height,
    land: (d) => reader.land(d) ?? { height: -1, wet: true },
    wet: (d) => read(d).wet,
    forest: (d) => read(d).forest,
    taken: (d, size) => {
      const [x, y] = frame.toPlane(d.x, d.y, d.z);
      return (
        towns.some((t) => far(t, x, y) < size + SITE.town) ||
        forms.some((f) => far(f, x, y) < size) ||
        context.roads.some((r) => far(r, x, y) < size + SITE.road) ||
        context.mouths.some((r) => far(r, x, y) < size + GROUND.mouthClear)
      );
    },
    way: (d, size) => {
      const [x, y] = frame.toPlane(d.x, d.y, d.z);
      const near = (r: Reach) => far(r, x, y) < size;
      return context.roads.some(near) || context.mouths.some(near);
    },
  };
}
