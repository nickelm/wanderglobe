/**
 * The building of a tile's sheet from the ground read under it (`sheetOver`), and the whole of it
 * from a cut of the world (`SheetWorkshop`), which the worker runs (`sheet.worker.ts`). No
 * DOM and no three.js.
 */
import { Noise3 } from '../../../../core/noise';
import { tileKeyString } from '../../../../core/tiles';
import type { TileKey } from '../../../../core/tiles';
import { TerrainEdits } from '../../../../world/edits/terrainEdits';
import { fineReliefFrom } from '../../../../world/fineRelief';
import type { FineRelief } from '../../../../world/fineRelief';
import { WATER_DATA, waterCells } from '../../../../world/water/waterData';
import type { WaterDataInput } from '../../../../world/water/waterData';
import { RENDER_DETAIL } from '../../../common/terrain/tileMesh';
import type { MeshOptions } from '../../../common/terrain/tileMesh';
import { CutSource } from './sheetCut';
import type { PlainSheetData, PlainSheetWorld, SheetCut } from './sheetCut';
import { coarseGround, SheetGround } from './sheetGround';
import { buildSheet, drapeFaces, steepCells } from './sheetMesh';
import type { SheetMesh } from './sheetMesh';
import { fallWater, openShore, sheetReach } from './sheetReach';
import type { CoarseGround } from './sheetReach';
import { shoreFields } from './shoreField';

/** What the parts of a tile's building took (ms). */
export interface SheetTimes {
  ground: number;
  cells: number;
  mesh: number;
}

/** What a tile's waves are made from: the terrain's data, and the sea's strength over it. */
export interface SheetSea {
  coarse: CoarseGround;
  /** `WaveReach.tile`'s; null where there is no sea. */
  strength: ArrayLike<number> | null;
}

/** The sheet over ground read in full; null where no water stands. Adds its time to `ms`. */
export function sheetOver(
  g: SheetGround,
  input: WaterDataInput,
  ms: SheetTimes,
  sea?: SheetSea,
): SheetMesh | null {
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
  for (let j = 0, q = 0; j < cells.stride; j++)
    for (let i = 0; i < cells.stride; i++, q++) shown[q] = g.shown[(j + off) * g.width + i + off]!;
  const drawn = { shown: g.shown, painted: g.painted, width: g.width, off };
  const steep = steepCells(cells, input.radius, drawn);
  const falls = fallWater(g.key, g.n, cells.border, input, steep);
  drapeFaces(cells, input.radius, drawn, steep, falls);
  const open = openShore(g.key, g.n, cells.border, input);
  const strength = sea?.strength;
  const fields =
    strength && shoreFields(g.key, g.n, cells.border, input.radius, sea.coarse, cells.range);
  const waves = strength && { distance: fields?.distance ?? null, strength };
  const sheet = buildSheet(cells, input.radius, shown, open, falls.half, g.mesh(off), waves);
  ms.cells += t1 - t0;
  ms.mesh += performance.now() - t1;
  return sheet;
}

/** The buffers of a sheet, to hand over without a copy. */
export const sheetBuffers = (s: SheetMesh): ArrayBuffer[] =>
  [...Object.values(s.attributes), s.index].map((v) => v.buffer as ArrayBuffer);

/** Builds sheets from cuts, over what it was told of the world and holds of its data tiles. */
export class SheetWorkshop {
  private world: PlainSheetWorld | null = null;
  private detail: Noise3 | null = null;
  private relief: FineRelief | null = null;
  private readonly tiles = new Map<string, PlainSheetData>();

  /** A new world: the data tiles held are the old one's. */
  setWorld(world: PlainSheetWorld): void {
    this.tiles.clear();
    this.world = world;
    this.detail = Noise3.of(world.detail);
    this.relief = world.relief && fineReliefFrom(world.relief);
  }

  hold(tile: PlainSheetData): void {
    this.tiles.set(tile.id, tile);
  }

  drop(id: string): void {
    this.tiles.delete(id);
  }

  build(cut: SheetCut): { sheet: SheetMesh | null; ms: SheetTimes } {
    const { world, detail } = this;
    if (!world || !detail) throw new Error('No world to build a sheet of');
    const t0 = performance.now();
    const { radius } = world;
    const channels = new CutSource(cut.channels);
    if (cut.scales) this.relief?.setScales(cut.scales);
    RENDER_DETAIL.finestLevel = cut.finest;
    const held = (k: TileKey) => {
      const tile = this.tiles.get(tileKeyString(k));
      if (!tile) throw new Error(`No data for tile ${tileKeyString(k)}`);
      return tile;
    };
    const terrain = { dataTile: (k: TileKey) => held(k).data };
    const opts = (k: TileKey): MeshOptions => ({
      radius,
      reliefScale: 1,
      mode: 'biome',
      detail,
      fineRelief: cut.scales ? this.relief : null,
      edits: world.edits
        ? new TerrainEdits({
            radius,
            channels: world.channels ? channels : null,
            baked: held(k).baked!,
          })
        : null,
    });
    const { ponds } = cut;
    const input: WaterDataInput = {
      radius,
      source: channels.source,
      ground: () => 0,
      pools: ponds
        ? (_, r) => {
            const list = ponds.find(([far]) => far === r);
            if (!list) throw new Error(`The cut has no ponds within ${r} m`);
            return list[1];
          }
        : undefined,
      mouths: world.mouths ?? undefined,
      nodes: cut.nodes,
    };
    const { key, n } = cut;
    const coarse = coarseGround(key, terrain);
    const reach = sheetReach(key, n, input, coarse);
    const ground = new SheetGround(key, n, terrain, opts, reach);
    ground.read(Infinity);
    const ms = { ground: performance.now() - t0, cells: 0, mesh: 0 };
    return { sheet: sheetOver(ground, input, ms, { coarse, strength: cut.waves }), ms };
  }
}
