/**
 * The water's surface as a layer of its own over the terrain's painted water (docs/water/
 * water-surface.md), behind a flag: `?waterSurface=1` in the app, `WATER_SURFACE=1` in the render
 * preview. Nothing is built and nothing is drawn unless `attachWaterSurface` is called.
 *
 * The layer keeps a sheet (`sheetMesh.ts`) for each tile round the camera that holds water
 * (`sheetTiles.ts`), built from the water's cells over the drawn ground a few milliseconds per
 * frame, and draws the last sheets it has until the new ones are ready.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from 'three/webgpu';
import type { TileKey } from '../../../../core/tiles';
import { parentTile, tileKeyString } from '../../../../core/tiles';
import { Vec3d } from '../../../../core/vec3d';
import {
  cellDirection,
  WATER_DATA,
  waterCells,
  waterDataInput,
} from '../../../../world/water/waterData';
import type { WaterDataInput } from '../../../../world/water/waterData';
import { tidePhase } from '../../../../world/water/tides';
import { WaterIndex } from '../../../../world/water/waterIndex';
import { placeCameraRelative } from '../../../common/cameraRelative';
import type { WorldScene } from '../../worldScene';
import { coarseGround, dataTilesUnder, SheetGround, standingWaterUnder } from './sheetGround';
import { sheetMaterial } from './sheetMaterial';
import type { SheetMaterial } from './sheetMaterial';
import { channelsNear, openShore, sheetReach } from './sheetReach';
import { buildSheet, drapeFaces, SHEET_ATTRIBUTES } from './sheetMesh';
import type { SheetAttribute, SheetMesh } from './sheetMesh';
import { SHEET_LOD, sheetTiles } from './sheetTiles';
import type { SheetTile } from './sheetTiles';

export interface WaterSurfaceOptions {
  /** Milliseconds of building per frame; a tile's cells and mesh, about 20 ms, are one step. */
  budgetMs?: number;
  /** Tiles kept, drawn or not. */
  kept?: number;
}

export interface WaterSurfaceStats {
  /** Tiles wanted that are not built yet, the ones whose ground is still loading included. */
  pending: number;
  /** Sheets drawn, and their triangles. */
  drawn: number;
  triangles: number;
  /** Tiles built so far, with water or without, and the time they took (ms): ground, cells, mesh. */
  built: number;
  ms: { ground: number; cells: number; mesh: number };
}

interface Entry {
  key: TileKey;
  /** Null where the tile holds no water. */
  mesh: Mesh | null;
  origin: Vec3d | null;
  used: number;
}

/** Where the world's scene is watched from. */
type Scene = Pick<
  WorldScene,
  | 'scene'
  | 'terrain'
  | 'lighting'
  | 'climate'
  | 'camera'
  | 'gameTime'
  | 'planetOrbit'
  | 'calendar'
  | 'terrainReady'
  | 'useTiles'
  | 'paused'
>;

/**
 * The tide under an eye (m, planet-centered) as a share of half its range. `tidePhase` takes a
 * direction: near the poles the tide goes with the distance from the axis.
 */
export function tideUnder(
  eye: Readonly<Vec3d>,
  view: Pick<Scene, 'gameTime' | 'planetOrbit' | 'calendar'>,
): number {
  return tidePhase(under.copy(eye).normalize(), view.gameTime, view.planetOrbit, view.calendar);
}
const under = new Vec3d();

/** The highest tide anywhere (m): ground below it may flood. */
const HIGHEST_TIDE = 4.5;

export class WaterSurface {
  readonly group = new Group();
  readonly stats: WaterSurfaceStats = {
    pending: 0,
    drawn: 0,
    triangles: 0,
    built: 0,
    ms: { ground: 0, cells: 0, mesh: 0 },
  };
  /** The tide to draw as a share of half its range, instead of the time's (−1 to 1). */
  tide: number | null = null;
  budgetMs: number;
  private readonly kept: number;
  private readonly look: SheetMaterial;
  private readonly entries = new Map<string, Entry>();
  private input: WaterDataInput | null = null;
  private index: WaterIndex | null = null;
  private current: { id: string; ground: SheetGround } | null = null;
  private frame = 0;
  private last = Number.NaN;

  constructor(
    private readonly view: Scene,
    options: WaterSurfaceOptions = {},
  ) {
    this.budgetMs = options.budgetMs ?? 4;
    this.kept = options.kept ?? 160;
    this.look = sheetMaterial({
      lighting: view.lighting,
      water: view.terrain.water,
      land: view.terrain.land,
      climate: view.climate,
    });
    this.group.name = 'water surface';
    view.scene.add(this.group);
  }

  /** Builds and places the sheets for a frame seen from `eye` (m, planet-centered). */
  update(eye: Readonly<Vec3d>, now = performance.now()): void {
    const { view } = this;
    const world = view.terrain.currentWorld;
    const rivers = world?.rivers;
    const index = rivers instanceof WaterIndex ? rivers : null;
    if (index !== this.index) {
      this.clear();
      this.index = index;
      this.input = index && world ? waterDataInput(index, world.radius, () => 0) : null;
    }
    const shown =
      this.input !== null &&
      view.terrainReady &&
      view.useTiles &&
      view.terrain.exaggerationUniform.value === 1;
    this.group.visible = shown;
    this.stats.drawn = this.stats.triangles = this.stats.pending = 0;
    if (!shown || !world) return;
    this.frame++;

    const u = this.look.uniforms;
    u.tide.value = this.tide ?? tideUnder(eye, view);
    if (!view.paused && Number.isFinite(this.last))
      u.clock.value += Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    const ground = view.terrain.displayHeightAt(eye) ?? 0;
    // Where the terrain is drawn as a cut through its quadtree, the sheets take its tiles.
    const cut = view.terrain.drawsCut ? view.terrain.lodCut : null;
    const wanted = sheetTiles(eye, world.radius, ground, cut && ((k) => cut.node(k)?.split));
    this.build(this.inTurn(wanted, eye, world.radius), now);
    this.place(wanted, eye);
    this.evict();
  }

  /** The tiles in the order they are built: near ones first, those behind the camera last. */
  private inTurn(
    wanted: readonly SheetTile[],
    eye: Readonly<Vec3d>,
    radius: number,
  ): readonly SheetTile[] {
    const missing = wanted.filter((t) => !this.entries.has(t.id));
    if (missing.length < 2) return missing;
    // The camera looks along −Z of its world matrix.
    const m = this.view.camera.matrixWorld.elements;
    const c = new Vec3d();
    const turn = new Map<SheetTile, number>();
    for (const t of missing) {
      cellDirection(t.key, 1, 0, 0, c).scale(radius).sub(eye);
      const ahead = -(c.x * m[8]! + c.y * m[9]! + c.z * m[10]!);
      const edge = ((Math.PI / 2) * radius) / 2 ** t.key.level;
      turn.set(t, t.distance + (ahead < -0.8 * edge ? 1e6 : 0));
    }
    return missing.sort((a, b) => turn.get(a)! - turn.get(b)!);
  }

  /** Works on the next tile that is missing until the frame's time is spent. */
  private build(wanted: readonly SheetTile[], now: number): void {
    const { stats, view } = this;
    const input = this.input!;
    const until = now + this.budgetMs;
    let left = true;
    for (const t of wanted) {
      const loaded = this.load(t);
      if (!loaded || !left) {
        stats.pending++;
        continue;
      }
      if (!this.mayHoldWater(t.key, input)) {
        this.keep(t, null);
        continue;
      }
      const opts = view.terrain.meshOptions();
      if (!opts) return;
      const t0 = performance.now();
      if (this.current?.id !== t.id) {
        const n = SHEET_LOD.size;
        const reach = sheetReach(t.key, n, input, coarseGround(t.key, view.terrain));
        this.current = { id: t.id, ground: new SheetGround(t.key, n, view.terrain, opts, reach) };
      }
      const g = this.current.ground;
      const whole = g.read(until);
      stats.ms.ground += performance.now() - t0;
      if (!whole || !g.done) {
        stats.pending++;
        left = false;
        continue;
      }
      this.keep(t, this.sheet(g, input));
      this.current = null;
      left = performance.now() < until;
    }
  }

  /** The tile's sheet over the ground read. */
  private sheet(g: SheetGround, input: WaterDataInput): SheetMesh | null {
    const { ms } = this.stats;
    const t0 = performance.now();
    let a = 0;
    let b = 0;
    const cells = waterCells(g.key, g.n, {
      ...input,
      ground: () => g.ground[a++]!,
      lake: () => g.lake[b++]!,
    });
    const t1 = performance.now();
    const off = WATER_DATA.pad - cells.border;
    const shown = new Float64Array(cells.stride ** 2);
    const painted = new Float64Array(cells.stride ** 2);
    for (let j = 0, q = 0; j < cells.stride; j++)
      for (let i = 0; i < cells.stride; i++, q++) {
        const o = (j + off) * g.width + i + off;
        shown[q] = g.shown[o]!;
        painted[q] = g.painted[o]!;
      }
    drapeFaces(cells, input.radius, shown, painted);
    const sheet = buildSheet(
      cells,
      input.radius,
      shown,
      openShore(g.key, g.n, cells.border, input),
    );
    ms.cells += t1 - t0;
    ms.mesh += performance.now() - t1;
    return sheet;
  }

  /** Whether the ground's data under a tile is there; asks for what is missing. */
  private load(t: SheetTile): boolean {
    let all = true;
    for (const k of dataTilesUnder(t.key, SHEET_LOD.size))
      if (!this.view.terrain.dataTile(k)) {
        this.view.terrain.requestDataTile(k, 100 / (1 + t.distance / 1000));
        all = false;
      }
    return all;
  }

  /** A quick look before the ground is read: channels near, a pond, a lake or the sea. */
  private mayHoldWater(k: TileKey, input: WaterDataInput): boolean {
    const edge = ((Math.PI / 2) * input.radius) / 2 ** k.level;
    if (channelsNear(k, input, (WATER_DATA.shoreCells * edge) / SHEET_LOD.size).length > 0)
      return true;
    const c = cellDirection(k, 1, 0, 0);
    if ((input.pools?.(c, 0.8 * edge + 100) ?? []).length > 0) return true;
    return dataTilesUnder(k, SHEET_LOD.size).some((d) => {
      const data = this.view.terrain.dataTile(d);
      if (!data) return false;
      let own: TileKey | null = k;
      while (own && own.level > d.level) own = parentTile(own);
      return (
        own !== null &&
        tileKeyString(own) === tileKeyString(d) &&
        standingWaterUnder(k, data, HIGHEST_TIDE)
      );
    });
  }

  private keep(t: SheetTile, sheet: SheetMesh | null): void {
    this.stats.built++;
    let mesh: Mesh | null = null;
    if (sheet) {
      const g = new BufferGeometry();
      for (const name of Object.keys(SHEET_ATTRIBUTES) as SheetAttribute[])
        g.setAttribute(name, new BufferAttribute(sheet.attributes[name], SHEET_ATTRIBUTES[name]));
      g.setIndex(new BufferAttribute(sheet.index, 1));
      g.boundingSphere = new Sphere(new Vector3(), sheet.reach);
      mesh = new Mesh(g, this.look.material);
      mesh.userData.dualS = new Vector3(sheet.dualS.x, sheet.dualS.y, sheet.dualS.z);
      mesh.userData.dualT = new Vector3(sheet.dualT.x, sheet.dualT.y, sheet.dualT.z);
      mesh.userData.cell = sheet.cell;
      mesh.visible = false;
      this.group.add(mesh);
    }
    this.entries.set(t.id, { key: t.key, mesh, origin: sheet?.origin ?? null, used: this.frame });
  }

  /**
   * Shows the wanted sheets. Where one is missing, what is kept of its place stands in: a coarser
   * tile's sheet instead of all that lie in it, or finer ones.
   */
  private place(wanted: readonly SheetTile[], eye: Readonly<Vec3d>): void {
    const shown = new Map<string, Entry>();
    const above = (k: TileKey): string | null => {
      for (let p = parentTile(k); p && p.level >= SHEET_LOD.coarsest; p = parentTile(p)) {
        const id = tileKeyString(p);
        if (this.entries.has(id)) return id;
      }
      return null;
    };
    const inside = (k: TileKey, t: TileKey) =>
      k.level > t.level &&
      k.face === t.face &&
      k.x >> (k.level - t.level) === t.x &&
      k.y >> (k.level - t.level) === t.y;
    for (const t of wanted) {
      const e = this.entries.get(t.id);
      if (e) {
        shown.set(t.id, e);
        continue;
      }
      const coarser = above(t.key);
      if (coarser) shown.set(coarser, this.entries.get(coarser)!);
      else
        for (const [id, o] of this.entries)
          if (o.used >= this.frame - 1 && inside(o.key, t.key)) shown.set(id, o);
    }
    for (const e of this.entries.values()) if (e.mesh) e.mesh.visible = false;
    for (const e of shown.values()) {
      e.used = this.frame;
      if (!e.mesh || !e.origin) continue;
      const over = above(e.key);
      if (over && shown.has(over)) continue;
      placeCameraRelative(e.mesh, e.origin, eye);
      e.mesh.visible = true;
      this.stats.drawn++;
      this.stats.triangles += (e.mesh.geometry.index?.count ?? 0) / 3;
    }
  }

  /** Drops the tiles unused longest, over the number kept. */
  private evict(): void {
    if (this.entries.size <= this.kept) return;
    const old = [...this.entries].filter(([, e]) => e.used !== this.frame);
    old.sort((a, b) => a[1].used - b[1].used);
    for (const [id, e] of old.slice(0, this.entries.size - this.kept)) {
      this.drop(e);
      this.entries.delete(id);
    }
  }

  private drop(e: Entry): void {
    if (!e.mesh) return;
    this.group.remove(e.mesh);
    e.mesh.geometry.dispose();
  }

  /** Drops every sheet. */
  clear(): void {
    for (const e of this.entries.values()) this.drop(e);
    this.entries.clear();
    this.current = null;
  }

  dispose(): void {
    this.clear();
    this.view.scene.remove(this.group);
    this.look.dispose();
  }
}

/**
 * Puts the water's surface over `view`'s painted water (the flag is the caller's). Call `update`
 * each frame before the draw (`WorldScene.beforeDraw`) and `dispose` before the scene's.
 */
export function attachWaterSurface(view: WorldScene, options?: WaterSurfaceOptions): WaterSurface {
  return new WaterSurface(view, options);
}
