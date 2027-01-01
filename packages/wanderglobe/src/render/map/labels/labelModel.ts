/**
 * Which labels the map has and in which zoom bands they show (visual-style Part II,
 * Camera and Zoom, Labels). Pure TypeScript.
 *
 * The band content table (`BAND_TABLE`) gives, per label class, the bands it shows
 * in and the least importance it needs there:
 *
 * | Class | Globe | Continent | Region |
 * |---|---|---|---|
 * | ocean, continent | all | all oceans | – |
 * | sea | ≥ 0.6 | all | all |
 * | archipelago, island | ≥ 0.65 | ≥ 0.45 | all |
 * | bay, strait, lake | – | ≥ 0.45 | all |
 * | range | – | all | all |
 * | desert, forest, plateau, plain | – | ≥ 0.55 | all |
 * | zone (replaces desert, forest, plateau, plain, wetland) | – | ≥ 50 km, 250 km apart | ≥ 25 km, 75 km apart |
 * | hills, wetland | – | – | all |
 * | river | – | ≥ 0.5 | all |
 * | peak (with its height) | – | ≥ 0.58 | all |
 * | city | – | all | all |
 * | town | – | all | all |
 * | village | – | – | all |
 * | hamlet | – | – | – |
 *
 * Settlement labels rank by kind, then population within it (`settlementImportance`):
 * every city above every town, every town above every village, every village above every
 * hamlet. The map names no hamlet: some hundreds lie in one view (Niklas, 2027-01-01).
 * | road (pass and coast road names) | – | – | all |
 */
import type { ZoneRecord } from '../../../world/zones';
import { PLACE_SIZE, TOWN_DOT } from '../overlays/placeMarks';
import type { GamePlace } from '../overlays/placeMarks';
import {
  FeatureKind,
  featureAnchor,
  featurePolyline,
  labelText,
  polylinePoint,
  RoadClass,
  roadPolyline,
  settlementKind,
} from '../../../world/graph/graph';
import type { Point, SettlementKind, WorldGraph } from '../../../world/graph/graph';
import { routeLabel } from '../../../world/graph/routes';
import { smoothPolyline } from '../infra/infraModel';
import { ZOOM_BANDS } from '../zoomBands';
import type { ZoomBand } from '../zoomBands';
import type { LabelStyleId } from './labelStyles';

export type LabelPlacement = 'point' | 'line' | 'area';

export interface MapLabel {
  id: number;
  text: string;
  style: LabelStyleId;
  /** 0..1: labels place in order of importance. */
  importance: number;
  placement: LabelPlacement;
  anchor: Point;
  /** Raw terrain height (m) under the anchor, for the exaggerated relief. */
  height: number;
  /** Polyline (unit directions, xyz) for line labels and the axis of area labels. */
  path: Float64Array | null;
  /** Gap (px) between a point label's anchor and its text, for a marker. */
  gap: number;
  bands: readonly ZoomBand[];
  /** Overlay layer the label belongs to, hidden with it. */
  layer?: string;
  /**
   * A budgeted group: at most LABEL_BUDGET[group] of its names show at once, the most
   * important and most central first. Land areas (zones, salt pans, hills, wetlands,
   * deserts, forests, plateaus, plains) and named peaks.
   */
  group?: LabelGroup;
  /** Size across (m) of a land area: its name shows only where it spans AREA_MIN_PX on screen. */
  extent?: number;
  /** Width (px) of the mark at the anchor, which the other labels leave free. */
  mark?: number;
  /** The settlement it names. */
  settlement?: number;
}

/** What a place's label leaves free for a shield `size` px high. */
const roomOf = (size: number) => ({ gap: size / 2 + 2, mark: size + 4 });

/** The labels of the same places as before, which end `labels`, with their shields' sizes as now. */
export function resizePlaces(labels: readonly MapLabel[], places: readonly GamePlace[]): void {
  places.forEach(({ size = PLACE_SIZE }, k) =>
    Object.assign(labels[labels.length - places.length + k]!, roomOf(size)),
  );
}

/** Whether two lists name the same places: their shields may differ. */
export const samePlaces = (a: readonly GamePlace[], b: readonly GamePlace[]): boolean =>
  a.length === b.length &&
  a.every(
    (p, k) =>
      p.name === b[k]!.name &&
      p.settlement === b[k]!.settlement &&
      p.at.every((v, i) => v === b[k]!.at[i]),
  );

/**
 * The world's labels with a game's places added, each in place of its settlement's own. A label's
 * `id` is its index.
 */
export function withPlaces(
  labels: readonly MapLabel[],
  places: readonly GamePlace[],
  heightAt: (p: Readonly<Point>) => number,
): MapLabel[] {
  const taken = new Set(places.map((p) => p.settlement ?? -1));
  const own = labels.filter((l) => l.settlement === undefined || !taken.has(l.settlement));
  const added = places.map(({ at, name, size = PLACE_SIZE }, k): MapLabel => ({
    id: 0,
    text: name,
    style: 'place',
    importance: 2 - k / (places.length + 1),
    placement: 'point',
    anchor: [...at],
    height: Math.max(0, heightAt(at)),
    path: null,
    ...roomOf(size),
    bands: ZOOM_BANDS,
  }));
  return [...own, ...added].map((l, id) => ({ ...l, id }));
}

export type LabelGroup = 'area' | 'peak';

/** Feature kinds whose names share the land-area budget. */
const AREA_GROUP: ReadonlySet<FeatureKind> = new Set([
  FeatureKind.Hills,
  FeatureKind.Plain,
  FeatureKind.Plateau,
  FeatureKind.Desert,
  FeatureKind.Forest,
  FeatureKind.Wetland,
  FeatureKind.SaltFlat,
]);

type Row = Partial<Record<ZoomBand, number>>;
/** Least importance per band; a band missing from a row does not show the class. */
export const BAND_TABLE: Record<string, Row> = {
  ocean: { globe: 0, continent: 0 },
  continent: { globe: 0 },
  sea: { globe: 0.6, continent: 0, region: 0 },
  archipelago: { globe: 0.65, continent: 0.45, region: 0 },
  island: { globe: 0.65, continent: 0.45, region: 0 },
  bay: { continent: 0.45, region: 0 },
  strait: { continent: 0.45, region: 0 },
  lake: { continent: 0.45, region: 0 },
  range: { continent: 0, region: 0 },
  desert: { continent: 0.55, region: 0 },
  forest: { continent: 0.55, region: 0 },
  plateau: { continent: 0.55, region: 0 },
  plain: { continent: 0.55, region: 0 },
  hills: { region: 0 },
  wetland: { region: 0 },
  saltflat: { continent: 0.5, region: 0 },
  // The world's chosen natural wonders, from the Continent band.
  wonder: { continent: 0, region: 0 },
  // Zones: importance from size (zoneImportance), thinned by ZONE_SPACING.
  zone: { continent: 0.54, region: 0.33 },
  river: { continent: 0.5, region: 0 },
  peak: { continent: 0.58, region: 0 },
  city: { continent: 0, region: 0 },
  town: { continent: 0, region: 0 },
  village: { region: 0 },
  road: { region: 0 },
};
/** Importance range of each kind's labels and the populations it spans (log scale). */
const KIND_IMPORTANCE: Record<SettlementKind, { lo: number; hi: number; pop: [number, number] }> = {
  city: { lo: 0.7, hi: 0.95, pop: [10_000, 100_000] },
  town: { lo: 0.5, hi: 0.68, pop: [1_000, 10_000] },
  village: { lo: 0.3, hi: 0.45, pop: [100, 1_000] },
  hamlet: { lo: 0.1, hi: 0.2, pop: [10, 100] },
};

/** A settlement label's importance: by kind, then by population within the kind. */
export function settlementImportance(population: number): number {
  const k = KIND_IMPORTANCE[settlementKind(population)];
  const t = Math.log(Math.max(population, 1) / k.pop[0]) / Math.log(k.pop[1] / k.pop[0]);
  return k.lo + (k.hi - k.lo) * Math.min(1, Math.max(0, t));
}

const BANDS: readonly ZoomBand[] = ['globe', 'continent', 'region'];

export function bandsFor(cls: string, importance: number): ZoomBand[] {
  const row = BAND_TABLE[cls] ?? {};
  return BANDS.filter((b) => row[b] !== undefined && importance >= row[b]!);
}

/**
 * A zone's label importance from its size: 0.25 at 16 km to 0.65 at
 * 63 km and above, below cities, ranges and named peaks of the same rank, so area
 * names give way to the places travellers navigate by. The band rows above admit zones
 * of about 50 km to the Continent band and 25 km to the Region band.
 */
export function zoneImportance(diameter: number): number {
  return 0.25 + 0.4 * Math.min(1, Math.max(0, (diameter - 16_000) / 47_000));
}

/**
 * Least distance (m) between the anchors of two zone labels in a band:
 * the larger zone keeps the name, so a band shows at most one zone name per such
 * stretch however finely the land is divided.
 */
export const ZONE_SPACING: Partial<Record<ZoomBand, number>> = {
  continent: 250_000,
  region: 75_000,
};

/** Bands per zone after the size rows and the spacing, largest zones first. */
export function zoneBands(zones: readonly ZoneRecord[], radius: number): ZoomBand[][] {
  const out: ZoomBand[][] = zones.map((z) => bandsFor('zone', zoneImportance(z.diameter)));
  const order = zones
    .map((_, i) => i)
    .sort((a, b) => zones[b]!.diameter - zones[a]!.diameter || a - b);
  for (const band of BANDS) {
    const gap = ZONE_SPACING[band];
    if (gap === undefined) continue;
    const minDot = Math.cos(gap / radius);
    const kept: number[] = [];
    for (const i of order) {
      if (!out[i]!.includes(band)) continue;
      const a = zones[i]!.anchor;
      const close = kept.some((k) => {
        const b = zones[k]!.anchor;
        return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > minDot;
      });
      if (close) out[i] = out[i]!.filter((x) => x !== band);
      else kept.push(i);
    }
  }
  return out;
}

const ZONE_REPLACES: ReadonlySet<FeatureKind> = new Set([
  FeatureKind.Desert,
  FeatureKind.Forest,
  FeatureKind.Plain,
  FeatureKind.Plateau,
  FeatureKind.Wetland,
]);

const CLASS: Record<FeatureKind, string> = {
  [FeatureKind.Continent]: 'continent',
  [FeatureKind.Island]: 'island',
  [FeatureKind.Archipelago]: 'archipelago',
  [FeatureKind.Ocean]: 'ocean',
  [FeatureKind.Sea]: 'sea',
  [FeatureKind.Bay]: 'bay',
  [FeatureKind.Strait]: 'strait',
  [FeatureKind.Lake]: 'lake',
  [FeatureKind.Range]: 'range',
  [FeatureKind.Peak]: 'peak',
  [FeatureKind.Hills]: 'hills',
  [FeatureKind.Plain]: 'plain',
  [FeatureKind.Plateau]: 'plateau',
  [FeatureKind.Desert]: 'desert',
  [FeatureKind.Forest]: 'forest',
  [FeatureKind.Wetland]: 'wetland',
  [FeatureKind.River]: 'river',
  [FeatureKind.SaltFlat]: 'saltflat',
  [FeatureKind.Wonder]: 'wonder',
};

const STYLE: Record<FeatureKind, LabelStyleId> = {
  [FeatureKind.Continent]: 'continent',
  [FeatureKind.Island]: 'island',
  [FeatureKind.Archipelago]: 'island',
  [FeatureKind.Ocean]: 'ocean',
  [FeatureKind.Sea]: 'sea',
  [FeatureKind.Bay]: 'water',
  [FeatureKind.Strait]: 'water',
  [FeatureKind.Lake]: 'water',
  [FeatureKind.Range]: 'landform',
  [FeatureKind.Peak]: 'peak',
  [FeatureKind.Hills]: 'landformSmall',
  [FeatureKind.Plain]: 'landformSmall',
  [FeatureKind.Plateau]: 'landform',
  [FeatureKind.Desert]: 'landform',
  [FeatureKind.Forest]: 'landform',
  [FeatureKind.Wetland]: 'landformSmall',
  [FeatureKind.River]: 'river',
  [FeatureKind.SaltFlat]: 'landformSmall',
  [FeatureKind.Wonder]: 'landform',
};

/** "Mount Seir 1,036 m": peaks carry their height (physical meters). */
export function peakText(name: string, height: number): string {
  return `${labelText(name)} ${Math.round(height).toLocaleString('en-US')} m`;
}

function placementOf(kind: FeatureKind): LabelPlacement {
  if (kind === FeatureKind.River || kind === FeatureKind.Range) return 'line';
  if (
    kind === FeatureKind.Peak ||
    kind === FeatureKind.Strait ||
    kind === FeatureKind.SaltFlat ||
    kind === FeatureKind.Wonder
  )
    return 'point';
  return 'area';
}

/**
 * Every label of a world. `heightAt` gives the raw terrain height (m) under a unit
 * direction (0 at sea).
 */
export function buildLabels(
  graph: WorldGraph,
  heightAt: (p: Readonly<Point>) => number,
  zones: readonly ZoneRecord[] | null = null,
): MapLabel[] {
  const out: MapLabel[] = [];
  const f = graph.features;
  for (let i = 0; i < f.count; i++) {
    const kind = f.kind[i] as FeatureKind;
    // Zone names replace the area labels of the cover and plains inside them.
    if (zones && ZONE_REPLACES.has(kind)) continue;
    // Only the world's chosen wonders.
    if (kind === FeatureKind.Wonder && !graph.wonders.includes(i)) continue;
    const bands = bandsFor(CLASS[kind], f.importance[i]!);
    if (bands.length === 0 || !f.names[i]) continue;
    const anchor = featureAnchor(f, i);
    const path = featurePolyline(f, i);
    out.push({
      id: out.length,
      text:
        kind === FeatureKind.Peak ? peakText(f.names[i]!, f.height[i]!) : labelText(f.names[i]!),
      style: STYLE[kind],
      importance: f.importance[i]!,
      placement: placementOf(kind),
      anchor,
      height: kind === FeatureKind.Peak ? f.height[i]! : Math.max(0, heightAt(anchor)),
      path: path.length >= 6 ? Float64Array.from(path) : null,
      gap: kind === FeatureKind.Peak ? 5 : 0,
      bands,
      ...(AREA_GROUP.has(kind)
        ? { group: 'area' as const, extent: 2 * f.extent[i]! }
        : kind === FeatureKind.Peak
          ? { group: 'peak' as const }
          : {}),
    });
  }
  const zoneBandList = zones ? zoneBands(zones, graph.radius) : [];
  for (let zi = 0; zi < (zones?.length ?? 0); zi++) {
    const z = zones![zi]!;
    const importance = zoneImportance(z.diameter);
    const bands = zoneBandList[zi]!;
    if (bands.length === 0) continue;
    const anchor: Point = [z.anchor[0], z.anchor[1], z.anchor[2]];
    out.push({
      id: out.length,
      text: z.name,
      style: 'landformSmall',
      importance,
      placement: 'area',
      anchor,
      height: Math.max(0, heightAt(anchor)),
      path: null,
      gap: 0,
      bands,
      group: 'area',
      extent: z.diameter,
    });
  }
  const s = graph.settlements;
  for (let i = 0; i < s.cells.length; i++) {
    const pop = s.population[i]!;
    const cls = settlementKind(pop);
    if (cls === 'hamlet') continue;
    const importance = settlementImportance(pop);
    const bands = bandsFor(cls, importance);
    if (bands.length === 0) continue;
    const anchor: Point = [s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!];
    out.push({
      id: out.length,
      text: s.names[i]!,
      style: cls,
      importance,
      placement: 'point',
      anchor,
      height: Math.max(0, heightAt(anchor)),
      path: null,
      // Beside the settlement's dot.
      gap: SETTLEMENT_GAP[cls],
      bands,
      settlement: i,
      ...(TOWN_DOT[cls] ? { mark: TOWN_DOT[cls].size + 3 } : {}),
    });
  }
  // The names of pass and coast roads, along the road; roads carry no numbers.
  const rt = graph.routes;
  for (let i = 0; i < rt.count; i++) {
    const text = routeLabel(rt, i);
    if (!text) continue;
    const path = routePath(graph, i);
    if (path.length < 6) continue;
    const mid = polylinePoint(path, Math.floor(path.length / 6));
    out.push({
      id: out.length,
      text,
      style: 'road',
      importance: rt.roadClass[i] === RoadClass.Main ? 0.62 : 0.58,
      placement: 'line',
      anchor: mid,
      height: Math.max(0, heightAt(mid)),
      path,
      gap: 0,
      bands: bandsFor('road', 1),
      layer: 'roads',
    });
  }
  return out;
}

/** Gap (px) between a settlement's anchor and its label, clearing its dot. */
const SETTLEMENT_GAP: Record<string, number> = { city: 9, town: 7, village: 5 };

/** A route's polylines joined end to end into one smoothed path. */
function routePath(graph: WorldGraph, i: number): Float64Array {
  const rt = graph.routes;
  const r = graph.roads;
  const pts: number[] = [];
  let lastCell = -1;
  for (let o = rt.offsets[i]!; o < rt.offsets[i + 1]!; o++) {
    const k = rt.roads[o]!;
    const first = r.cells[r.offsets[k]!]!;
    const line = roadPolyline(r, k);
    const n = line.length / 3;
    // Orient each polyline to continue from the previous one.
    const forward = lastCell < 0 ? !isEndOf(graph, rt, i, o, first) : first === lastCell;
    for (let p = 0; p < n; p++) {
      const q = forward ? p : n - 1 - p;
      if (pts.length > 0 && p === 0) continue;
      pts.push(line[q * 3]!, line[q * 3 + 1]!, line[q * 3 + 2]!);
    }
    lastCell = forward ? r.cells[r.offsets[k + 1]! - 1]! : first;
  }
  return smoothPolyline(Float64Array.from(pts));
}

/** True if `cell` (an end of the route's polyline at `o`) joins the next polyline. */
function isEndOf(
  graph: WorldGraph,
  rt: WorldGraph['routes'],
  i: number,
  o: number,
  cell: number,
): boolean {
  if (o + 1 >= rt.offsets[i + 1]!) return false;
  const r = graph.roads;
  const next = rt.roads[o + 1]!;
  return cell === r.cells[r.offsets[next]!] || cell === r.cells[r.offsets[next + 1]! - 1];
}
