/**
 * What a tile's sheet is made of, cut out of the world as plain data, so that a worker can build it
 * (`sheetJob.ts`). The planned rivers and streams are far too large to copy: each question the
 * building asks of them is asked here, and its answer goes along with the channels it names. A
 * question that was not foreseen throws (`CutSource`), and the tile is then built on this thread.
 */
import type { TileKey } from '../../../../core/tiles';
import { tileKeyString } from '../../../../core/tiles';
import type { ChannelSource } from '../../../../world/edits/channels';
import { CHANNEL_PROTECTION } from '../../../../world/edits/channels';
import type { BakedStack } from '../../../../world/edits/stack';
import type { TerrainEdits } from '../../../../world/edits/terrainEdits';
import type { FineScales, PlainFineRelief } from '../../../../world/fineRelief';
import type { TileData } from '../../../../world/gpu/tileSynth';
import { RIVER_SEGMENT_FIELDS } from '../../../../world/riverIndex';
import type { RiverSegments } from '../../../../world/riverIndex';
import { CHANNEL_SECTION } from '../../../../world/water/channelSection';
import type { SectionSource } from '../../../../world/water/channelSection';
import type { PoolFeature } from '../../../../world/water/poolSites';
import { EXTRA_FIELDS } from '../../../../world/water/types';
import {
  cellDirection,
  channelMargin,
  pondMargin,
  waterNodes,
} from '../../../../world/water/waterData';
import type { WaterDataInput, WaterNodes } from '../../../../world/water/waterData';
import { dataTileFor, RENDER_DETAIL } from '../../../common/terrain/tileMesh';
import type { MeshOptions } from '../../../common/terrain/tileMesh';
import { tilesUnder } from './sheetGround';
import type { SheetTerrain } from './sheetGround';
import { reachMargin, reachPonds, SHORE_MARGIN } from './sheetReach';
import { SHORE_FIELD } from './shoreField';
import type { WaveReach } from './shoreField';

/** What every tile of a world reads, told to a worker once. */
export interface PlainSheetWorld {
  radius: number;
  /** The permutation of the render detail's noise. */
  detail: Uint8Array;
  relief: PlainFineRelief | null;
  mouths: Float64Array | null;
  /** Whether the ground has edits, and channels carved under them. */
  edits: boolean;
  channels: boolean;
}

/** A tile of the terrain's data with the edits that reach it, told to a worker once. */
export interface PlainSheetData {
  id: string;
  data: TileData;
  baked: BakedStack | null;
}

/** The channels a tile's building asks for, renumbered from 0 in their own order. */
export interface PlainChannels {
  data: Float64Array;
  extra: Float32Array;
  /** Per segment `LINK`'s flags: whether it is a stream's, and its link's first or last. */
  links: Uint8Array;
  /** The answers by `question`. */
  answers: [string, Int32Array][];
}
const LINK = { stream: 1, first: 2, last: 4 } as const;

export interface SheetCut {
  key: TileKey;
  /** Cells per edge. */
  n: number;
  channels: PlainChannels;
  /** The ponds' lists by the distance they were asked for; null where the world has none. */
  ponds: [number, PoolFeature[]][] | null;
  nodes: WaterNodes;
  /** The render detail's finest level, and the fine relief's scales; null where it is not drawn. */
  finest: number;
  scales: FineScales | null;
  /** The sea's waves at the tile's corners (m, `WaveReach.tile`); null where none break. */
  waves: Float32Array | null;
}

const question = (kind: 'all' | 'rivers', k: TileKey, margin: number): string =>
  `${kind} ${tileKeyString(k)} ${margin}`;

/** The questions asked of a world's channels, for `PlainChannels`. */
class Asked {
  private readonly answers = new Map<string, readonly number[]>();
  private readonly ids = new Set<number>();

  add(kind: 'all' | 'rivers', k: TileKey, margin: number, ids: readonly number[]): void {
    const q = question(kind, k, margin);
    // Asked twice, the first answer is the whole one: a tile's sections are a part of it.
    if (this.answers.has(q)) return;
    this.answers.set(q, ids);
    for (const id of ids) this.ids.add(id);
  }

  /** The segments before and after `ids` go along: the cells read how a channel runs on. */
  withNeighbors(ids: readonly number[], count: number): void {
    for (const id of ids) {
      if (id > 0) this.ids.add(id - 1);
      if (id + 1 < count) this.ids.add(id + 1);
    }
  }

  plain(source: SectionSource): PlainChannels {
    const S = RIVER_SEGMENT_FIELDS;
    const X = EXTRA_FIELDS;
    // In their own order, so that segments that follow each other still do.
    const ids = Int32Array.from(this.ids).sort();
    const number = new Map<number, number>();
    const data = new Float64Array(ids.length * S);
    const extra = new Float32Array(ids.length * X);
    const links = new Uint8Array(ids.length);
    ids.forEach((id, i) => {
      number.set(id, i);
      data.set(source.segments.data.subarray(id * S, (id + 1) * S), i * S);
      extra.set(source.extra.subarray(id * X, (id + 1) * X), i * X);
      const run = source.run?.(id);
      if (run)
        links[i] =
          LINK.stream | (run[0] === id ? LINK.first : 0) | (run[1] - 1 === id ? LINK.last : 0);
    });
    const answers = [...this.answers].map(([q, l]): [string, Int32Array] => [
      q,
      Int32Array.from(l, (id) => number.get(id)!),
    ]);
    return { data, extra, links, answers };
  }
}

/** The channels of a cut: answers the questions it was made with, and throws at any other. */
export class CutSource implements SectionSource, ChannelSource {
  readonly segments: RiverSegments;
  readonly extra: Float32Array;
  readonly source: SectionSource;
  private readonly links: Uint8Array;
  private readonly answers: Map<string, Int32Array>;

  constructor(c: PlainChannels) {
    this.segments = { count: c.links.length, data: c.data };
    this.extra = c.extra;
    this.links = c.links;
    this.answers = new Map(c.answers);
    this.source = {
      segments: this.segments,
      extra: this.extra,
      forTile: (k, margin) => this.answer('all', k, margin),
      run: (id) => this.run(id),
    };
  }

  /** The rivers alone, as `WaterIndex.forTile` gives them. */
  forTile(k: TileKey, margin: number): number[] {
    return this.answer('rivers', k, margin);
  }

  /** A stream's link, as far as the segments beside `id`. */
  run(id: number): readonly [number, number] | null {
    const link = this.links[id]!;
    if (!(link & LINK.stream)) return null;
    return [link & LINK.first ? id : id - 1, link & LINK.last ? id + 1 : id + 2];
  }

  private answer(kind: 'all' | 'rivers', k: TileKey, margin: number): number[] {
    const q = question(kind, k, margin);
    const ids = this.answers.get(q);
    if (!ids) throw new Error(`The cut has no answer to "${q}"`);
    return Array.from(ids);
  }
}

/** Whether a world's tiles can be cut: its ground is the data's and the edit stack's alone. */
export function canCut(edits: TerrainEdits | null | undefined, rivers: ChannelSource): boolean {
  if (!edits) return true;
  const { channels } = edits.stack;
  return !edits.deform && !edits.residual && (channels === null || channels === rivers);
}

/** The world's part of the cuts, from the terrain's options with its fine relief. */
export function plainSheetWorld(opts: MeshOptions, input: WaterDataInput): PlainSheetWorld {
  return {
    radius: opts.radius,
    detail: opts.detail.permutation as Uint8Array,
    relief: opts.fineRelief?.plain() ?? null,
    mouths: input.mouths ?? null,
    edits: !!opts.edits,
    channels: !!opts.edits?.stack.sections,
  };
}

/** Whether waves may break in tile `k`, on data tiles `under` it: by the sea, and near enough. */
export function mayHaveWaves(k: TileKey, under: Iterable<TileData>): boolean {
  if (k.level < SHORE_FIELD.coarsest) return false;
  for (const t of under) if (t.minHeight < 0) return true;
  return false;
}

/** Data as low as this (m) may be drawn low enough for `waterCells` to ask for the sea. */
const LOW = 60;

/**
 * The cut of tile `k`, and the data tiles it lies on; null where one is not resident, which is
 * then asked for.
 */
export function cutSheet(
  k: TileKey,
  n: number,
  input: WaterDataInput,
  opts: MeshOptions,
  terrain: Pick<SheetTerrain, 'dataTile' | 'requestDataTile'>,
  priority = 1,
  waves: WaveReach | null = null,
): { cut: SheetCut; tiles: Map<string, TileData> } | null {
  const { source, radius, pools } = input;
  const edits = opts.edits ?? null;
  const under = tilesUnder(k, n);
  const tiles = new Map<string, TileData>();
  let whole = true;
  for (const t of under) {
    const at = dataTileFor(t);
    const id = tileKeyString(at);
    if (tiles.has(id)) continue;
    const data = terrain.dataTile(at);
    if (data) tiles.set(id, data);
    else {
      terrain.requestDataTile(at, priority);
      whole = false;
    }
  }
  if (!whole) return null;

  const cell = ((Math.PI / 2) * radius) / (n * 2 ** k.level);
  const asked = new Asked();
  const all = (margin: number) => {
    const ids = source.forTile(k, margin, radius);
    asked.add('all', k, margin, ids);
    return ids;
  };
  all(CHANNEL_SECTION.widest + reachMargin(cell));
  all(CHANNEL_SECTION.widest + SHORE_MARGIN);
  const read = all(channelMargin(cell));
  if (edits)
    for (const t of under) {
      const lists = edits.tileLists(t);
      if (edits.stack.sections)
        asked.add('all', t, CHANNEL_SECTION.widest + CHANNEL_SECTION.margin, lists?.sections ?? []);
      if (edits.stack.channels && lists && lists.pieces.length > 0)
        asked.add('rivers', t, CHANNEL_PROTECTION.listMargin, lists.channels());
    }
  // Read after the last question: one may build streams, and the records then move.
  asked.withNeighbors(read, source.segments.count);
  const channels = asked.plain(source);

  let ponds: SheetCut['ponds'] = null;
  if (pools) {
    const [near, far] = [reachPonds(n, cell), pondMargin(n, cell)];
    ponds = [
      [near, [...pools(cellDirection(k, n, n / 2, n / 2), near)]],
      [far, [...pools(cellDirection(k, 1, 0, 0), far)]],
    ];
  }
  const low = [...tiles.values()].some((t) => t.minHeight < LOW);
  const cut: SheetCut = {
    key: { face: k.face, level: k.level, x: k.x, y: k.y },
    n,
    channels,
    ponds,
    nodes: waterNodes(k, n, input, low),
    finest: RENDER_DETAIL.finestLevel,
    scales: opts.fineRelief ? { ...opts.fineRelief.scales } : null,
    waves: waves && mayHaveWaves(k, tiles.values()) ? waves.tile(k) : null,
  };
  return { cut, tiles };
}

/** A data tile for a worker, with the edits that reach it. */
export function plainSheetData(
  id: string,
  data: TileData,
  edits: TerrainEdits | null,
): PlainSheetData {
  return { id, data, baked: edits ? edits.stack.bakedFor([data.key]) : null };
}
