/**
 * The map: three canvases over each other. The lowest holds the ground and the fills (raster.ts),
 * the middle the coasts and rivers, which change with the view alone, and the top what changes
 * with the year: borders, marks and names.
 */
import { CubeGrid } from '@nickelm/wanderglobe/core';
import { splitRef } from '../../history/chronicle/prose';
import {
  aliveAt,
  lastAt,
  settlementPeopleAt,
  settlementStateAt,
  sizeOf,
} from '../../history/record/timeline';
import type { EntityKind, EntityRef, HallHolder } from '../../history/record/types';
import {
  drawCapital,
  drawFight,
  drawHeld,
  drawPlace,
  drawRuin,
  drawShard,
  drawTrace,
} from './glyphs';
import type { Place } from './glyphs';
import { placeLabels, splitName } from './labels';
import type { Box, LabelRequest } from './labels';
import { buildMesh } from './mesh';
import type { Mesh } from './mesh';
import { FIGHT_YEARS } from './model';
import type { Layer, Model, YearState } from './model';
import {
  corruptionRamp,
  css,
  factionFill,
  familyFills,
  lighten,
  peopleRamp,
  raceFills,
  schoolFill,
  realmFill,
  tribeFill,
} from './palette';
import type { Rgb, Theme } from './palette';
import { bestCenter, latLonOf, Projection } from './projection';
import type { Dir } from './projection';
import {
  buildRaster,
  FILL_GROUND,
  FILL_WILD,
  Ground,
  MARK_NONE,
  MARK_SICK,
  MARK_WAR,
  paint,
  projectMesh,
  rgbFill,
} from './raster';
import type { Raster } from './raster';
import { buildRivers } from './rivers';
import type { Rivers } from './rivers';

export const SERIF =
  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', 'Bitstream Charter', Georgia, serif";
export const SANS = "system-ui, -apple-system, 'Segoe UI', Inter, Roboto, sans-serif";

export const MARKS = ['names', 'places', 'ruins', 'shards', 'wars', 'sickness', 'traces'] as const;
export type MarkKind = (typeof MARKS)[number];
export type Shown = Record<MarkKind, boolean>;

/** What is shown by a ring round its place. */
const RINGED: readonly EntityKind[] = [
  'settlement',
  'shard',
  'trace',
  'work',
  'cave',
  'event',
  'deed',
  'person',
  'dynasty',
  'tribe',
];

/** People per square kilometer at which the ramp is full. */
export const DENSITY_TOP = 20;

interface Hit {
  x: number;
  y: number;
  r: number;
  ref: EntityRef;
}
/** What lies under the pointer. */
export interface Under {
  ref: EntityRef | null;
  region: number;
  x: number;
  y: number;
}

export interface MapHooks {
  /** A click or a tap. */
  pick(under: Under): void;
  hover(under: Under | null): void;
  moved(): void;
}

/** A name to write in a group's land. */
interface GroupName {
  group: number;
  ref: EntityRef;
  name: string;
  size: number;
}

export class MapView {
  readonly element: HTMLElement;
  view: Projection;
  /** Milliseconds the last year took to draw, and the last view. */
  readonly cost = { year: 0, view: 0 };
  private readonly pixels: HTMLCanvasElement;
  private readonly lines: HTMLCanvasElement;
  private readonly marks: HTMLCanvasElement;
  private readonly grid: CubeGrid;
  private readonly mesh: Mesh;
  private readonly rivers: Rivers;
  private readonly home: Dir;
  private ground: Ground;
  private raster: Raster | null = null;
  /** The mesh's arcs on the screen, points closer than a pixel left out. */
  private arcXy = new Float32Array(0);
  private arcAt = new Uint32Array(0);
  /** Screen place of each region's seat; NaN off the globe. */
  private readonly seats: Float32Array;
  private readonly fills: Int32Array;
  private readonly over: Uint8Array;
  private readonly last: Int32Array;
  private readonly group: Int16Array;
  private readonly depth: Float32Array;
  private readonly anchors = new Map<string, number>();
  private readonly widths = new Map<string, number>();
  private hits: Hit[] = [];
  private written: { box: Box; ref: EntityRef }[] = [];
  private year = 0;
  private layer: Layer = 'realms';
  private selection: EntityRef | null = null;
  private hovered: EntityRef | null = null;
  private shown: Shown;
  /** What stands over the map, where no name should go. */
  private covered: Box[] = [];
  private rough = false;
  private familyCache: { key: string; fills: Rgb[] } = { key: '', fills: [] };

  constructor(
    host: HTMLElement,
    private readonly model: Model,
    private theme: Theme,
    shown: Shown,
    private readonly hooks: MapHooks,
  ) {
    this.element = host;
    this.shown = shown;
    const canvas = (name: string): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.className = `map-${name}`;
      host.prepend(c);
      return c;
    };
    this.marks = canvas('marks');
    this.lines = canvas('lines');
    this.pixels = canvas('pixels');
    this.marks.setAttribute('role', 'img');
    this.marks.setAttribute('aria-label', 'Map of the world in the chosen year');

    const { snapshot } = model;
    this.grid = new CubeGrid(snapshot.grid.n);
    this.mesh = buildMesh(this.grid, snapshot.grid.region);
    this.rivers = buildRivers(this.grid, snapshot.grid, 30);
    this.ground = new Ground(this.grid, snapshot, theme);
    this.home = bestCenter(snapshot.regions.dir, snapshot.regions.area);
    const n = model.regions;
    this.seats = new Float32Array(2 * n);
    this.fills = new Int32Array(n);
    this.over = new Uint8Array(n);
    this.last = new Int32Array(n).fill(-99);
    this.group = new Int16Array(n);
    this.depth = new Float32Array(n);
    this.view = Projection.at(this.home, 200, 800, 600);
    this.listen();
  }

  // ---- What to show ----

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.ground = new Ground(this.grid, this.model.snapshot, theme);
    this.drawView();
  }
  setLayer(layer: Layer): void {
    this.layer = layer;
    this.anchors.clear();
    this.drawYear();
  }
  setShown(shown: Shown): void {
    this.shown = shown;
    this.drawYear();
  }
  setCovered(boxes: Box[]): void {
    this.covered = boxes;
    this.drawYear();
  }
  setSelection(ref: EntityRef | null): void {
    this.selection = ref;
    this.drawYear();
  }
  setYear(year: number): void {
    this.year = year;
    this.drawYear();
  }
  setHover(ref: EntityRef | null): void {
    if (ref === this.hovered) return;
    this.hovered = ref;
    this.drawYear();
  }

  // ---- The view ----

  /** Pixels per planet radius at which the land fills the window. */
  private homeScale(width: number, height: number): number {
    const probe = Projection.at(this.home, 1, 0, 0);
    const at: [number, number] = [0, 0];
    let [x, y] = [0.1, 0.1];
    const { dir, count } = this.model.snapshot.regions;
    for (let r = 0; r < count; r++) {
      if (!probe.project(dir[3 * r], dir[3 * r + 1], dir[3 * r + 2], at)) continue;
      x = Math.max(x, Math.abs(at[0]));
      y = Math.max(y, Math.abs(at[1]));
    }
    return Math.min(width / 2 / (x + 0.06), height / 2 / (y + 0.06));
  }

  resize(): void {
    const width = this.element.clientWidth;
    const height = this.element.clientHeight;
    if (width < 2 || height < 2) return;
    const was = this.view;
    if (width === was.width && height === was.height && this.raster) return;
    const zoom = this.raster ? was.scale / this.homeScale(was.width, was.height) : 1;
    this.view = Projection.at(was.c, zoom * this.homeScale(width, height), width, height);
    this.drawView();
  }

  /** Zoom against the whole world, for the page's address. */
  get zoom(): number {
    return this.view.scale / this.homeScale(this.view.width, this.view.height);
  }
  get isHome(): boolean {
    const c = this.view.c;
    const near = c[0] * this.home[0] + c[1] * this.home[1] + c[2] * this.home[2];
    return Math.abs(this.zoom - 1) < 0.02 && near > 0.9998;
  }

  private clampScale(scale: number): number {
    const home = this.homeScale(this.view.width, this.view.height);
    return Math.max(home * 0.8, Math.min(home * 30, scale));
  }

  goHome(): void {
    const { width, height } = this.view;
    this.moveTo(Projection.at(this.home, this.homeScale(width, height), width, height));
  }
  look(lat: number, lon: number, zoom: number): void {
    const { width, height } = this.view;
    this.moveTo(new Projection(lat, lon, zoom * this.homeScale(width, height), width, height));
  }
  /**
   * Turns the globe to a place, no nearer than it was unless asked. `covered` pixels at the foot of
   * the map stand under something: the place is put in the middle of the rest.
   */
  center(dir: ArrayLike<number>, zoom = this.zoom, covered = 0): void {
    const [lat, lon] = latLonOf(dir);
    const { width, height } = this.view;
    const view = new Projection(lat, lon, zoom * this.homeScale(width, height), width, height);
    this.moveTo(
      covered > 0
        ? view.holding([dir[0], dir[1], dir[2]], width / 2, (height - covered) / 2, view.scale)
        : view,
    );
  }
  zoomBy(factor: number, px = this.view.width / 2, py = this.view.height / 2): void {
    const { width, height } = this.view;
    const scale = this.clampScale(this.view.scale * factor);
    const d: Dir = [0, 0, 0];
    this.moveTo(
      this.view.invert(px, py, d)
        ? this.view.holding(d, px, py, scale)
        : Projection.at(this.view.c, scale, width, height),
    );
  }

  private frame = 0;
  private settle = 0;
  private wanted: Projection | null = null;
  /** Moves the view: rough while it moves, sharp once it rests. */
  private moveTo(view: Projection, moving = false): void {
    this.wanted = view;
    this.rough = moving;
    window.clearTimeout(this.settle);
    if (moving)
      this.settle = window.setTimeout(() => {
        this.rough = false;
        this.drawView();
        this.hooks.moved();
      }, 140);
    if (!moving) {
      this.view = view;
      this.wanted = null;
      this.drawView();
      this.hooks.moved();
      return;
    }
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      if (this.wanted) this.view = this.wanted;
      this.wanted = null;
      this.drawView();
    });
  }

  private drawView(): void {
    const t0 = performance.now();
    const { view, model, theme } = this;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const points = projectMesh(this.mesh, view);
    const most = this.rough ? 260_000 : 1_700_000;
    const area = view.width * view.height;
    const ratio = Math.min(dpr, Math.sqrt(most / area));
    this.raster = buildRaster(this.mesh, points, view, this.ground, model.regions, theme, ratio);
    this.pixels.width = this.raster.width;
    this.pixels.height = this.raster.height;
    this.last.fill(-99);

    // The arcs' points, thinned to what the eye can tell apart.
    const arcs = this.mesh.left.length;
    const xy = new Float32Array(this.mesh.points.length);
    this.arcAt = new Uint32Array(arcs + 1);
    let n = 0;
    for (let a = 0; a < arcs; a++) {
      const to = this.mesh.offsets[a + 1];
      let [px, py] = [NaN, NaN];
      for (let k = this.mesh.offsets[a]; k < to; k++) {
        const [x, y] = [points.x[k], points.y[k]];
        if (k < to - 1 && Math.abs(x - px) + Math.abs(y - py) < 1.1) continue;
        xy[n++] = x;
        xy[n++] = y;
        [px, py] = [x, y];
      }
      this.arcAt[a + 1] = n;
    }
    this.arcXy = xy.subarray(0, n);

    const at: [number, number] = [0, 0];
    const { dir } = model.snapshot.regions;
    for (let r = 0; r < model.regions; r++) {
      const ok = view.project(dir[3 * r], dir[3 * r + 1], dir[3 * r + 2], at);
      this.seats[2 * r] = ok ? at[0] : NaN;
      this.seats[2 * r + 1] = ok ? at[1] : NaN;
    }
    this.drawLines(dpr);
    this.drawYear();
    this.cost.view = performance.now() - t0;
  }

  /** Clears a canvas to the window's size and gives its pen, in CSS pixels. */
  private pen(canvas: HTMLCanvasElement, dpr: number): CanvasRenderingContext2D {
    const w = Math.round(this.view.width * dpr);
    const h = Math.round(this.view.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.view.width, this.view.height);
    return g;
  }

  /** Adds the arcs that `want` says to the pen's path. */
  private trace(g: CanvasRenderingContext2D, want: (left: number, right: number) => boolean): void {
    const { left, right } = this.mesh;
    const { width, height, scale } = this.view;
    const xy = this.arcXy;
    g.beginPath();
    for (let a = 0; a < left.length; a++) {
      if (!want(left[a], right[a])) continue;
      const from = this.arcAt[a];
      const to = this.arcAt[a + 1];
      let up = true;
      for (let k = from; k < to; k += 2) {
        const [x, y] = [xy[k], xy[k + 1]];
        const out = !(x > -80 && y > -80 && x < width + 80 && y < height + 80);
        const far = !up && Math.abs(x - xy[k - 2]) + Math.abs(y - xy[k - 1]) > scale * 0.5;
        if (out || far) {
          up = true;
          if (out) continue;
        }
        if (up) g.moveTo(x, y);
        else g.lineTo(x, y);
        up = false;
      }
    }
  }

  private drawLines(dpr: number): void {
    const { view, theme } = this;
    const g = this.pen(this.lines, dpr);
    const at: [number, number] = [0, 0];

    // Rivers, wider the more water they carry and the nearer the map.
    const { points, size, count } = this.rivers;
    const near = Math.sqrt(view.scale / 200);
    const least = view.scale < 260 ? 38 : view.scale < 500 ? 32 : 30;
    g.lineCap = 'round';
    g.strokeStyle = css(theme.river, 0.85);
    for (const [lo, hi, width] of [
      [least, 40, 0.5],
      [40, 48, 0.8],
      [48, 58, 1.2],
      [58, 256, 1.7],
    ]) {
      if (lo >= hi) continue;
      g.beginPath();
      for (let k = 0; k < count; k++) {
        if (size[k] < lo || size[k] >= hi) continue;
        const p = 9 * k;
        if (!view.project(points[p], points[p + 1], points[p + 2], at)) continue;
        const [x0, y0] = at;
        if (x0 < -20 || y0 < -20 || x0 > view.width + 20 || y0 > view.height + 20) continue;
        view.project(points[p + 3], points[p + 4], points[p + 5], at);
        const [x1, y1] = at;
        view.project(points[p + 6], points[p + 7], points[p + 8], at);
        if (Math.abs(at[0] - x0) + Math.abs(at[1] - y0) > view.scale * 0.2) continue;
        g.moveTo(x0, y0);
        g.quadraticCurveTo(x1, y1, at[0], at[1]);
      }
      g.lineWidth = width * Math.min(2.4, near);
      g.stroke();
    }

    // The coast, with the faint line old maps draw outside it.
    this.trace(g, (l, r) => l < 0 || r < 0);
    g.lineJoin = 'round';
    g.strokeStyle = css(theme.coast, 0.16);
    g.lineWidth = 4.5;
    g.stroke();
    g.strokeStyle = css(theme.coast);
    g.lineWidth = 0.9;
    g.stroke();

    // Every thirty degrees, on the sea alone.
    g.save();
    g.beginPath();
    for (let lon = -180; lon < 180; lon += 30) this.meridian(g, lon);
    for (let lat = -60; lat <= 60; lat += 30) this.parallel(g, lat);
    g.strokeStyle = css(theme.coast, 0.2);
    g.lineWidth = 0.7;
    g.stroke();
    g.restore();

    // The rim of the globe.
    g.beginPath();
    g.arc(view.width / 2, view.height / 2, 2 * view.scale, 0, 7);
    g.strokeStyle = css(theme.coast, 0.55);
    g.lineWidth = 1;
    g.stroke();
  }

  private curve(g: CanvasRenderingContext2D, steps: number, dir: (t: number) => Dir): void {
    const at: [number, number] = [0, 0];
    let up = true;
    let [px, py] = [0, 0];
    for (let k = 0; k <= steps; k++) {
      const d = dir(k / steps);
      if (!this.view.project(d[0], d[1], d[2], at)) {
        up = true;
        continue;
      }
      const onLand = this.regionAt(at[0], at[1]) >= 0;
      if (onLand || Math.abs(at[0] - px) + Math.abs(at[1] - py) > this.view.scale * 0.5) up = true;
      [px, py] = at;
      if (onLand) continue;
      if (up) g.moveTo(px, py);
      else g.lineTo(px, py);
      up = false;
    }
  }
  private meridian(g: CanvasRenderingContext2D, lon: number): void {
    const a = (lon * Math.PI) / 180;
    this.curve(g, 160, (t) => {
      const lat = (t - 0.5) * Math.PI * 0.94;
      return [Math.cos(lat) * Math.sin(a), Math.sin(lat), Math.cos(lat) * Math.cos(a)];
    });
  }
  private parallel(g: CanvasRenderingContext2D, latDeg: number): void {
    const lat = (latDeg * Math.PI) / 180;
    this.curve(g, 360, (t) => {
      const a = 2 * Math.PI * t;
      return [Math.cos(lat) * Math.sin(a), Math.sin(lat), Math.cos(lat) * Math.cos(a)];
    });
  }

  // ---- The year ----

  /** Fill and group of every region in the layer; groups of −1 have neither border nor name. */
  private color(s: YearState): void {
    const { model, fills, group, theme } = this;
    const dark = theme.dark;
    const { area } = model.snapshot.regions;
    const n = model.regions;
    switch (this.layer) {
      case 'realms': {
        const fill = this.realmFills(s);
        for (let r = 0; r < n; r++) {
          group[r] = s.owner[r];
          fills[r] = group[r] < 0 ? FILL_WILD : fill[group[r]];
        }
        break;
      }
      case 'races': {
        const fill = raceFills(dark);
        for (let r = 0; r < n; r++) {
          group[r] = s.owner[r];
          fills[r] =
            s.people[r] < 1 || s.culture[r] < 0
              ? FILL_WILD
              : rgbFill(fill[model.record.cultures[s.culture[r]].people]);
        }
        break;
      }
      case 'cultures':
      case 'faiths': {
        const of = this.layer === 'cultures' ? s.culture : s.faith;
        const fill = this.families(this.layer).map(rgbFill);
        for (let r = 0; r < n; r++) {
          // Land where next to nobody lives has no custom to show.
          group[r] = s.people[r] < 1 ? -1 : of[r];
          fills[r] = group[r] < 0 ? FILL_WILD : fill[group[r]];
        }
        break;
      }
      case 'factions': {
        // The tribes stand in the groups after the factions.
        const first = model.record.factions.length;
        for (let r = 0; r < n; r++) {
          const [faction, tribe] = [model.factionOf[r], model.tribeOf[r]];
          group[r] = faction < 0 && tribe >= 0 ? first + tribe : faction;
          fills[r] =
            group[r] < 0
              ? FILL_WILD
              : rgbFill(group[r] < first ? factionFill(group[r], dark) : tribeFill(dark));
        }
        break;
      }
      case 'people':
        for (let r = 0; r < n; r++) {
          group[r] = s.owner[r];
          const t = Math.sqrt(s.people[r] / area[r] / DENSITY_TOP);
          fills[r] = rgbFill(peopleRamp(Math.round(t * 40) / 40, dark));
        }
        break;
      case 'corruption':
        for (let r = 0; r < n; r++) {
          group[r] = s.owner[r];
          fills[r] = rgbFill(corruptionRamp(Math.round(s.corruption[r] * 40) / 40, dark));
        }
        break;
      case 'schools': {
        // The present's, whatever the year; the borders part the lands by their strongest school.
        for (let r = 0; r < n; r++) {
          const [a, b] = model.magicOf(r);
          group[r] = a && a.strength > 0.5 ? a.shard : -1;
          fills[r] = a
            ? rgbFill(
                schoolFill(
                  [a.aspect, Math.round(a.strength * 20) / 20],
                  b ? [b.aspect, Math.round(b.strength * 20) / 20] : null,
                  dark,
                ),
              )
            : FILL_WILD;
        }
        break;
      }
      case 'land':
        group.fill(-1);
        fills.fill(FILL_GROUND);
        break;
    }
  }

  /** A realm's color as the map shows it in a year: a vassal wears its overlord's, a step lighter. */
  realmColor(s: YearState, realm: number): Rgb {
    const { realms } = this.model.record;
    const top = this.model.sovereign(s, realm);
    const c = realmFill(realms[top].color, this.theme.dark);
    return top === realm ? c : lighten(c, 0.055);
  }
  private realmFills(s: YearState): number[] {
    return this.model.record.realms.map((realm) =>
      s.held[realm.id] > 0 ? rgbFill(this.realmColor(s, realm.id)) : 0,
    );
  }
  families(layer: 'cultures' | 'faiths'): Rgb[] {
    const key = `${layer}/${this.theme.dark}`;
    if (this.familyCache.key !== key)
      this.familyCache = {
        key,
        fills: familyFills(
          this.model.record[layer].map((x) => x.parent),
          this.theme.dark,
        ),
      };
    return this.familyCache.fills;
  }

  drawYear(): void {
    if (!this.raster) return;
    const t0 = performance.now();
    const { model, theme, shown, year } = this;
    const s = model.at(year);
    this.color(s);

    this.over.fill(MARK_NONE);
    if (shown.sickness) for (const r of model.sickAt(year)) this.over[r] = MARK_SICK;
    if (shown.wars)
      for (const w of model.warsAt(year))
        for (const r of model.warRegions[w.id]) this.over[r] = MARK_WAR;
    if (
      paint(this.raster, this.fills, this.over, { war: theme.war, sick: theme.plague }, this.last)
    )
      this.pixels.getContext('2d', { alpha: true })!.putImageData(this.raster.image, 0, 0);

    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const g = this.pen(this.marks, dpr);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    this.drawBorders(g, s);
    this.hits = [];
    this.written = [];
    const taken: Box[] = [...this.covered];
    const names: LabelRequest<Written>[] = [];
    if (shown.traces || this.isMarked('trace')) this.drawTraces(g);
    this.drawOutline(g, this.hovered, theme.ink, 1.4);
    this.drawOutline(g, this.selection, theme.accent, 2.4);
    if (shown.places || shown.ruins || this.selection?.startsWith('settlement/'))
      this.drawPlaces(g, s, taken, names);
    if (shown.wars) this.drawFights(g, taken);
    if (shown.shards) this.drawShards(g, taken, names);
    if (shown.names) {
      this.nameGroups(s, names);
      this.write(g, names, taken);
    }
    this.drawPicked(g);
    this.cost.year = performance.now() - t0;
  }

  private drawBorders(g: CanvasRenderingContext2D, s: YearState): void {
    const { group, theme, layer } = this;
    if (layer === 'land') return;
    const quiet = layer === 'people' || layer === 'corruption';
    const top = (r: number): number =>
      layer === 'realms' && group[r] >= 0 ? this.model.sovereign(s, group[r]) : group[r];
    // Within a realm and its vassals: a thin broken line.
    if (layer === 'realms') {
      this.trace(g, (l, r) => l >= 0 && r >= 0 && group[l] !== group[r] && top(l) === top(r));
      g.setLineDash([3, 2.5]);
      g.strokeStyle = css(theme.border, 0.65);
      g.lineWidth = 0.8;
      g.stroke();
      g.setLineDash([]);
    }
    this.trace(g, (l, r) => l >= 0 && r >= 0 && top(l) !== top(r));
    if (!quiet) {
      g.strokeStyle = css(theme.border, 0.14);
      g.lineWidth = 4;
      g.stroke();
    }
    g.strokeStyle = css(theme.border, quiet ? 0.45 : 0.85);
    g.lineWidth = quiet ? 0.7 : 1.1;
    g.stroke();
  }

  /** The bounds of what an entity holds, in halo and ink. */
  private drawOutline(
    g: CanvasRenderingContext2D,
    ref: EntityRef | null,
    ink: Rgb,
    width: number,
  ): void {
    if (!ref) return;
    const regions = this.model.regionsOf(ref, this.year);
    if (regions.length === 0) return;
    const inside = new Uint8Array(this.model.regions);
    for (const r of regions) inside[r] = 1;
    const has = (r: number): boolean => r >= 0 && inside[r] === 1;
    this.trace(g, (l, r) => has(l) !== has(r));
    g.strokeStyle = css(this.theme.halo, 0.9);
    g.lineWidth = width + 2.6;
    g.stroke();
    g.strokeStyle = css(ink);
    g.lineWidth = width;
    g.stroke();
  }

  private readonly at: [number, number] = [0, 0];
  /** Puts `at` to a direction's pixel; false where it is not on the screen. */
  private place(d: ArrayLike<number>): boolean {
    const { view, at } = this;
    return (
      view.project(d[0], d[1], d[2], at) &&
      at[0] > -10 &&
      at[1] > -10 &&
      at[0] < view.width + 10 &&
      at[1] < view.height + 10
    );
  }

  private width(font: string, text: string): number {
    const key = `${font}|${text}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      const g = this.marks.getContext('2d')!;
      g.save();
      g.font = font.replace('#', '100px');
      w = g.measureText(text).width / 100;
      g.restore();
      this.widths.set(key, w);
    }
    return w;
  }

  /** Least people of a place that is marked at this zoom, and of one that is named. */
  private floors(): [mark: number, name: number] {
    const z = this.view.scale;
    return z < 300
      ? [1200, 6000]
      : z < 600
        ? [500, 3000]
        : z < 1200
          ? [200, 1200]
          : z < 2600
            ? [50, 400]
            : [0, 100];
  }

  private drawPlaces(
    g: CanvasRenderingContext2D,
    s: YearState,
    taken: Box[],
    names: LabelRequest<Written>[],
  ): void {
    const { model, theme, year, shown } = this;
    const { record } = model;
    const [least, named] = this.floors();
    const seats = new Map<number, number>();
    for (const realm of record.realms) {
      if (s.held[realm.id] === 0) continue;
      const c = lastAt(realm.capitals, year)?.settlement ?? -1;
      if (c >= 0) seats.set(c, Math.max(seats.get(c) ?? 0, s.held[realm.id]));
    }
    const near = this.view.scale;
    for (const p of record.settlements) {
      if (p.founded > year) continue;
      const picked = this.selection === `settlement/${p.id}`;
      const seat = seats.get(p.id) ?? 0;
      const state = settlementStateAt(p, year);
      const people = settlementPeopleAt(p, year);
      if (state === 'ruined') {
        // Ruins of note from afar, every one from near by.
        if (
          !picked &&
          (!shown.ruins || p.peak < (near < 300 ? 900 : near < 600 ? 400 : near < 1200 ? 120 : 0))
        )
          continue;
        if (!this.place(p.dir)) continue;
        const [x, y] = this.at;
        drawRuin(g, x, y, theme);
        if (p.under && this.isHeld(p.id, year)) drawHeld(g, x, y, theme);
        this.hits.push({ x, y, r: 6, ref: `settlement/${p.id}` });
        if (near > 1500) this.nameBeside(names, x, y, 5, p.id, 'ruin', 10, 1);
        continue;
      }
      if (!picked && (!shown.places || (seat === 0 && people < least))) continue;
      if (!this.place(p.dir)) continue;
      const [x, y] = this.at;
      if (seat > 0 && (seat > 3 || near > 500)) {
        drawCapital(g, x, y, theme, seat > 25 ? 4.6 : 3.8);
        taken.push({ x: x - 5, y: y - 5, w: 10, h: 10 });
        if (seat > 25 || near > 380)
          this.nameBeside(names, x, y, 6, p.id, 'place', 11.5, 40 + Math.min(40, seat / 5));
      } else {
        const size: Place = sizeOf(people);
        drawPlace(g, x, y, size, theme);
        if (people >= named) {
          taken.push({ x: x - 3, y: y - 3, w: 6, h: 6 });
          this.nameBeside(names, x, y, 5, p.id, 'place', 11, Math.min(39, people / 2000));
        }
      }
      this.hits.push({ x, y, r: 7, ref: `settlement/${p.id}` });
    }
  }

  /** Whether something lived in a fallen hall in a year. */
  private isHeld(id: number, year: number): boolean {
    this.holders ??= new Map(
      this.model.record.halls
        .map((x) => [x.settlement, x.falls.flatMap((f) => f.holders)] as const)
        .filter(([, list]) => list.length > 0),
    );
    return this.holders.get(id)?.some((x) => x.from <= year && (x.to < 0 || x.to > year)) ?? false;
  }
  private holders?: ReadonlyMap<number, readonly HallHolder[]>;

  private nameBeside(
    names: LabelRequest<Written>[],
    x: number,
    y: number,
    gap: number,
    id: number,
    style: Written['style'],
    size: number,
    rank: number,
    ref: EntityRef = `settlement/${id}`,
  ): void {
    const text = this.model.name(ref, this.year);
    const w = this.width(FONT[style], text) * size;
    const h = size * 1.1;
    names.push({
      item: { ref, before: '', core: text, after: '', size, small: 0, style },
      rank,
      places: [
        { x: x + gap, y: y - h / 2, w, h },
        { x: x - gap - w, y: y - h / 2, w, h },
        { x: x - w / 2, y: y - gap - h, w, h },
        { x: x - w / 2, y: y + gap, w, h },
      ],
    });
  }

  private drawFights(g: CanvasRenderingContext2D, taken: Box[]): void {
    const { model, year, theme, selection } = this;
    const [kind, id] = selection ? splitRef(selection) : ['', -1];
    const war = kind === 'war' ? id : -1;
    const seen: [number, number][] = [];
    // The latest on top, and of several on one spot only that.
    for (let k = model.fights.length - 1; k >= 0; k--) {
      const f = model.fights[k];
      const old = year - f.year;
      if (f.war !== war && (old < 0 || old >= FIGHT_YEARS)) continue;
      if (!this.place(f.dir)) continue;
      const [x, y] = this.at;
      if (seen.some(([u, v]) => Math.abs(u - x) + Math.abs(v - y) < 9)) continue;
      seen.push([x, y]);
      drawFight(g, x, y, f.siege, theme, f.war === war ? 1 : 1 - (0.8 * old) / FIGHT_YEARS);
      taken.push({ x: x - 6, y: y - 6, w: 12, h: 12 });
      this.hits.push({ x, y, r: 9, ref: `event/${f.event}` });
    }
  }

  private drawShards(
    g: CanvasRenderingContext2D,
    taken: Box[],
    names: LabelRequest<Written>[],
  ): void {
    for (const s of this.model.record.shards) {
      if (s.fell > this.year || !this.place(s.dir)) continue;
      const [x, y] = this.at;
      drawShard(g, x, y, s.aspect, this.theme);
      taken.push({ x: x - 9, y: y - 10, w: 18, h: 20 });
      this.hits.push({ x, y, r: 13, ref: `shard/${s.id}` });
      this.nameBeside(names, x, y, 11, s.id, 'shard', 13, 1000, `shard/${s.id}`);
    }
  }

  /** Whether the reader has picked, or points at, something of a kind. */
  private isMarked(kind: EntityKind): boolean {
    return [this.selection, this.hovered].some((ref) => ref?.startsWith(`${kind}/`));
  }

  /** The traces of the past, or, where they are not shown, those picked or pointed at alone. */
  private drawTraces(g: CanvasRenderingContext2D): void {
    const { model, year, view, theme, shown } = this;
    // Old roads first, under the marks.
    for (const t of model.record.traces) {
      if (t.edit.call !== 'addRoad') continue;
      const picked = this.selection === `trace/${t.id}`;
      const marked = picked || this.hovered === `trace/${t.id}`;
      if (!marked && (!shown.traces || t.made > year)) continue;
      const lines = [...t.edit.legs, ...t.edit.kept];
      const at: [number, number] = [0, 0];
      const draw = (): void => {
        g.beginPath();
        for (const line of lines) {
          let up = true;
          let [px, py] = [0, 0];
          for (let k = 0; k + 2 < line.length; k += 3) {
            if (!view.project(line[k], line[k + 1], line[k + 2], at)) continue;
            if (!up && Math.abs(at[0] - px) + Math.abs(at[1] - py) > view.scale * 0.5) up = true;
            [px, py] = at;
            if (up) g.moveTo(px, py);
            else g.lineTo(px, py);
            up = false;
          }
        }
      };
      draw();
      g.strokeStyle = css(theme.halo, 0.7);
      g.lineWidth = marked ? 5 : 3;
      g.stroke();
      const left = t.left >= 0 && t.left <= year;
      g.setLineDash(left ? [4, 3] : []);
      g.strokeStyle = css(picked ? theme.accent : theme.ink, marked ? 1 : 0.7);
      g.lineWidth = marked ? 2.2 : 1.1;
      g.stroke();
      g.setLineDash([]);
      if (this.place(t.dir))
        this.hits.push({ x: this.at[0], y: this.at[1], r: 9, ref: `trace/${t.id}` });
    }
    // One mark a spot: the rest show as the map comes nearer.
    const free = new Set<number>();
    for (const t of model.record.traces) {
      if (t.kind === 'road') continue;
      const marked = [this.selection, this.hovered].includes(`trace/${t.id}`);
      if (!marked) {
        if (!shown.traces || t.made > year) continue;
        if (t.kind === 'ruin' && (t.left > year || (shown.ruins && t.settlement >= 0))) continue;
      }
      if (!this.place(t.dir)) continue;
      const [x, y] = this.at;
      const key = Math.floor(y / 9) * 8192 + Math.floor(x / 9);
      if (free.has(key) && !marked) continue;
      free.add(key);
      drawTrace(g, x, y, t.kind, theme);
      this.hits.push({ x, y, r: 7, ref: `trace/${t.id}` });
    }
  }

  /** A ring round the selected or hovered place. */
  private drawPicked(g: CanvasRenderingContext2D): void {
    for (const [ref, ink] of [
      [this.hovered, this.theme.ink],
      [this.selection, this.theme.accent],
    ] as const) {
      if (!ref) continue;
      const [kind, id] = splitRef(ref);
      if (!RINGED.includes(kind)) continue;
      // A road is drawn from end to end, and a ring halfway would mark nothing.
      if (kind === 'trace' && this.model.record.traces[id].kind === 'road') continue;
      const d = this.model.placeOf(ref, this.year);
      if (!d || !this.place(d)) continue;
      const [x, y] = this.at;
      for (const [w, c] of [
        [4.5, css(this.theme.halo, 0.9)],
        [2, css(ink)],
      ] as const) {
        g.beginPath();
        g.arc(x, y, kind === 'shard' ? 17 : 10, 0, 7);
        g.strokeStyle = c;
        g.lineWidth = w;
        g.stroke();
      }
    }
  }

  // ---- Names of lands ----

  private groupNames(s: YearState): GroupName[] {
    const { model, layer, year } = this;
    const { record } = model;
    const out: GroupName[] = [];
    const count = new Map<number, number>();
    for (let r = 0; r < model.regions; r++)
      if (this.group[r] >= 0) count.set(this.group[r], (count.get(this.group[r]) ?? 0) + 1);
    const kind =
      layer === 'realms' || layer === 'races' || layer === 'people' || layer === 'corruption'
        ? 'realm'
        : layer === 'cultures'
          ? 'culture'
          : layer === 'faiths'
            ? 'faith'
            : 'faction';
    const factions = record.factions.length;
    for (const [group, size] of count) {
      if (kind === 'realm' && !aliveAt(record.realms[group], year) && s.held[group] === 0) continue;
      const ref: EntityRef =
        kind === 'faction' && group >= factions ? `tribe/${group - factions}` : `${kind}/${group}`;
      out.push({ group, ref, name: model.name(ref, year), size });
    }
    return out;
  }

  /** How many regions deep each lies within its group; the coast counts as an edge. */
  private measureDepth(): void {
    const { model, group, depth } = this;
    const { nearStarts, near } = model;
    const { coast } = model.snapshot.regions;
    const queue: number[] = [];
    depth.fill(-1);
    for (let r = 0; r < model.regions; r++) {
      let edge = coast[r] > 0.25;
      for (let k = nearStarts[r]; k < nearStarts[r + 1] && !edge; k++)
        edge = group[near[k]] !== group[r];
      if (edge) {
        depth[r] = 0;
        queue.push(r);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const r = queue[q];
      for (let k = nearStarts[r]; k < nearStarts[r + 1]; k++)
        if (depth[near[k]] < 0) {
          depth[near[k]] = depth[r] + 1;
          queue.push(near[k]);
        }
    }
  }

  private nameGroups(s: YearState, names: LabelRequest<Written>[]): void {
    const { group, depth, seats, raster, view } = this;
    // A school's land is named by its shard's mark.
    if (this.layer === 'land' || this.layer === 'schools' || !raster) return;
    const groups = this.groupNames(s);
    this.measureDepth();
    const mean = new Map<number, [x: number, y: number, n: number]>();
    for (let r = 0; r < group.length; r++) {
      if (group[r] < 0 || !(Math.abs(seats[2 * r] - view.width / 2) < view.width / 2)) continue;
      if (!(Math.abs(seats[2 * r + 1] - view.height / 2) < view.height / 2)) continue;
      const m = mean.get(group[r]);
      if (!m) mean.set(group[r], [seats[2 * r], seats[2 * r + 1], 1]);
      else {
        m[0] += seats[2 * r];
        m[1] += seats[2 * r + 1];
        m[2]++;
      }
    }
    // The regions to write in: deep inside, and near the middle; the few best of each.
    const best = new Map<number, [region: number, score: number][]>();
    const cell = view.scale * 0.05;
    for (let r = 0; r < group.length; r++) {
      const m = mean.get(group[r]);
      if (!m) continue;
      const away = Math.hypot(seats[2 * r] - m[0] / m[2], seats[2 * r + 1] - m[1] / m[2]) / cell;
      const score = Math.min(depth[r], 5) - 0.25 * away;
      const list = best.get(group[r]);
      if (!list) best.set(group[r], [[r, score]]);
      else if (list.length < 7 || score > list[6][1]) {
        let k = list.length;
        while (k > 0 && list[k - 1][1] < score) k--;
        list.splice(k, 0, [r, score]);
        if (list.length > 7) list.pop();
      }
    }
    const quiet = this.layer === 'people' || this.layer === 'corruption';
    const style: Written['style'] = this.layer === 'realms' || quiet ? 'realm' : 'people';
    for (const n of groups) {
      const { before, core: said, after } = splitName(n.name);
      const core = style === 'realm' ? said.toUpperCase() : said;
      const wide = this.width(FONT[style], core) * (style === 'realm' ? 1.09 : 1);
      // Of those, the one with the most room; last year's place is kept while it is nearly as good.
      const key = `${this.layer}/${n.group}`;
      let place: [x: number, y: number, room: number] | null = null;
      let at = -1;
      let most = -Infinity;
      for (const [r, score] of best.get(n.group) ?? []) {
        const span = this.span(seats[2 * r], seats[2 * r + 1], n.group);
        if (!span) continue;
        const worth =
          Math.min(span[2], wide * 26) * (this.anchors.get(key) === r ? 1.25 : 1) + 2 * score;
        if (worth > most) [place, at, most] = [span, r, worth];
      }
      if (!place) continue;
      this.anchors.set(key, at);
      const [x, y, room] = place;
      // A great land is named large even where no one row of it holds the name.
      const least = 9.5 + Math.min(6, Math.sqrt(n.size) / 3.4);
      const size = Math.max(least, Math.min(24, (room * 0.86) / wide));
      const picked = this.selection === n.ref;
      // Too small a land for its name: the pointer or the list tells it.
      if (!picked && wide * size > room * 2 + 14 && n.size < 60) continue;
      if (!picked && n.size < 2 && view.scale < 900) continue;
      // The rest of the name only where there is height for it.
      const full = (before || after) !== '' && size > 12.5;
      const small = full ? Math.max(9, size * 0.58) : 0;
      const w = Math.max(wide * size, full ? this.width(FONT[style], before || after) * small : 0);
      const h = size * 1.05 + small * 1.15;
      const box = (dx: number, dy: number): Box => ({ x: x - w / 2 + dx, y: y - h / 2 + dy, w, h });
      names.push({
        item: {
          ref: n.ref,
          core,
          before: full ? before : '',
          after: full ? after : '',
          size,
          small,
          style,
        },
        rank: picked ? 2000 : 100 + n.size,
        places: [
          box(0, 0),
          box(0, -h * 0.8),
          box(0, h * 0.8),
          box(-w * 0.3, -h * 0.4),
          box(w * 0.3, h * 0.4),
          box(0, -h * 1.5),
          box(0, h * 1.5),
        ],
      });
    }
  }

  /** The middle and width of the free run of a group's land about a point, over three rows. */
  private span(x: number, y: number, group: number): [x: number, y: number, room: number] | null {
    const raster = this.raster!;
    const { width, height, ratio, region } = raster;
    let [lo, hi] = [-Infinity, Infinity];
    let found = false;
    for (const dy of [-6, 0, 6]) {
      const row = Math.round((y + dy) * ratio);
      const start = Math.round(x * ratio);
      if (row < 0 || row >= height || start < 0 || start >= width) continue;
      const own = (c: number): boolean => {
        const r = region[row * width + c];
        return r >= 0 && this.group[r] === group;
      };
      if (!own(start)) continue;
      let [a, b] = [start, start];
      while (a > 0 && own(a - 1)) a--;
      while (b < width - 1 && own(b + 1)) b++;
      if (dy !== 0 && b - a < 8) continue;
      lo = Math.max(lo, a);
      hi = Math.min(hi, b);
      found = true;
    }
    if (!found || hi <= lo) return null;
    return [(lo + hi) / 2 / ratio, y, (hi - lo) / ratio];
  }

  private write(
    g: CanvasRenderingContext2D,
    names: readonly LabelRequest<Written>[],
    taken: readonly Box[],
  ): void {
    const { theme, view } = this;
    const placed = placeLabels(names, taken, { x: 4, y: 4, w: view.width - 8, h: view.height - 8 });
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const { item, box } of placed) {
      const ink = item.style === 'shard' ? theme.shard : theme.ink;
      let y = box.y;
      const x = box.x + box.w / 2;
      for (const [text, size] of [
        [item.before, item.small],
        [item.core, item.size],
        [item.after, item.small],
      ] as const) {
        if (!text) continue;
        const main = text === item.core;
        g.font = FONT[item.style].replace('#', `${size.toFixed(1)}px`);
        g.letterSpacing = item.style === 'realm' && main ? `${(size * 0.09).toFixed(1)}px` : '0px';
        const h = size * (main ? 1.05 : 1.15);
        g.strokeStyle = css(theme.halo, 0.72);
        g.lineWidth = Math.min(4, 2 + size * 0.09);
        g.strokeText(text, x, y + h / 2);
        g.fillStyle = css(ink, item.style === 'ruin' ? 0.85 : 1);
        g.fillText(text, x, y + h / 2);
        y += h;
      }
      this.written.push({ box, ref: item.ref });
    }
    g.letterSpacing = '0px';
  }

  // ---- The pointer ----

  /** Region at a pixel: −1 sea, −2 off the globe. */
  regionAt(x: number, y: number): number {
    const r = this.raster;
    if (!r) return -2;
    const col = Math.floor(x * r.ratio);
    const row = Math.floor(y * r.ratio);
    return col < 0 || row < 0 || col >= r.width || row >= r.height
      ? -2
      : r.region[row * r.width + col];
  }

  /** What the pointer is on: a mark within `reach` of it, or a written name, or the land. */
  under(x: number, y: number, reach = 0): Under {
    let ref: EntityRef | null = null;
    let least = Infinity;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d <= h.r + reach && d < least) [ref, least] = [h.ref, d];
    }
    ref ??=
      this.written.find(({ box: b }) => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h)
        ?.ref ?? null;
    return { ref, region: this.regionAt(x, y), x, y };
  }

  private listen(): void {
    const canvas = this.marks;
    const down = new Map<number, [x: number, y: number]>();
    const held: Dir = [0, 0, 0];
    let holding = false;
    let moved = false;
    let apart = 0;
    const middle = (): [x: number, y: number] => {
      let [x, y] = [0, 0];
      for (const [u, v] of down.values()) [x, y] = [x + u / down.size, y + v / down.size];
      return [x, y];
    };
    const spread = (): number => {
      const [a, b] = [...down.values()];
      return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
    };
    const grab = (): void => {
      const [x, y] = middle();
      holding = (this.wanted ?? this.view).invert(x, y, held);
      apart = spread();
    };
    const at = (e: MouseEvent): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      down.set(e.pointerId, at(e));
      if (down.size === 1) moved = false;
      grab();
      this.hooks.hover(null);
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = at(e);
      const from = down.get(e.pointerId);
      if (!from) {
        if (e.pointerType === 'mouse') this.hooks.hover(this.under(p[0], p[1], 2));
        return;
      }
      if (!moved && down.size === 1 && Math.hypot(p[0] - from[0], p[1] - from[1]) < 4) return;
      moved = true;
      down.set(e.pointerId, p);
      if (!holding) return;
      const view = this.wanted ?? this.view;
      const now = spread();
      let scale = view.scale;
      if (down.size === 2 && apart > 0) {
        scale = this.clampScale(scale * (now / apart));
        apart = now;
      }
      const [x, y] = middle();
      this.moveTo(view.holding(held, x, y, scale), true);
    });
    const release = (e: PointerEvent): void => {
      if (!down.delete(e.pointerId)) return;
      if (down.size > 0) grab();
      else if (!moved && e.type === 'pointerup') {
        const [x, y] = at(e);
        this.hooks.pick(this.under(x, y, e.pointerType === 'mouse' ? 2 : 10));
      }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => this.hooks.hover(null));
    canvas.addEventListener('dblclick', (e) => {
      const [x, y] = at(e);
      const d: Dir = [0, 0, 0];
      if (this.view.invert(x, y, d)) this.center(d, Math.min(20, this.zoom * 1.8));
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const [x, y] = at(e);
        const notch = e.deltaMode === 1 ? 18 : 1;
        const view = this.wanted ?? this.view;
        const scale = this.clampScale(
          view.scale * Math.exp((-e.deltaY * notch * (e.ctrlKey ? 4 : 1)) / 420),
        );
        const d: Dir = [0, 0, 0];
        this.moveTo(
          view.invert(x, y, d)
            ? view.holding(d, x, y, scale)
            : Projection.at(view.c, scale, view.width, view.height),
          true,
        );
      },
      { passive: false },
    );
  }
}

/** A name as it is written: its telling word, and in small what stands before and after. */
interface Written {
  ref: EntityRef;
  before: string;
  core: string;
  after: string;
  size: number;
  small: number;
  style: 'realm' | 'people' | 'shard' | 'place' | 'ruin';
}
const FONT: Record<Written['style'], string> = {
  realm: `600 # ${SERIF}`,
  people: `italic 600 # ${SERIF}`,
  shard: `italic 700 # ${SERIF}`,
  place: `500 # ${SERIF}`,
  ruin: `italic 400 # ${SERIF}`,
};
