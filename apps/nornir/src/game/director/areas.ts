/**
 * Cuts the zones into areas, each with one band of levels: small where the levels rise fast, a good part
 * of a zone where they do not. An area is known by its middle and its width; the ground belongs to the
 * middle nearest to it, the wide ones reaching farther, and a border keeps to a zone's where it can.
 */
import { NO_ZONE } from '@nickelm/wanderglobe/contract';
import { Noise3, rng } from '@nickelm/wanderglobe/core';
import { cellCenter } from './cells';
import { Danger } from './ground';
import { Near } from './near';
import { along, LEVELS, NO_AREA } from './numbers';
import type { Area, DirectorWorld, LevelMap, Way } from './types';
import { cellAt, pointAt, wayLevel } from './way';

/** How much of a full width apart two middles lie at least. */
const APART = 0.82;
/** What it costs to belong to an area of another zone, as a share of that area's half width squared. */
const ACROSS = 0.8;
/** The borders' waves: how far (m) and how long. */
const WAVE = { far: 350, long: 4_000 };

type Triple = readonly [number, number, number];
type Draft = Omit<Area, 'name' | 'by'>;

/** The band of an area whose levels run from `from` to `to`. */
export function bandOf(from: number, to: number): [low: number, high: number] {
  let low = Math.max(1, Math.floor(from));
  let high = Math.min(LEVELS.top, Math.ceil(to));
  while (high - low + 1 < LEVELS.band)
    if (high < LEVELS.top) high++;
    else low--;
  return [low, high];
}

/** Finds the area of a place. */
export class AreaIndex {
  private readonly near: Near;
  private readonly noise: Noise3;
  private readonly widest: number;
  private readonly n: number;

  constructor(
    private readonly areas: readonly Pick<Area, 'dir' | 'size' | 'zone'>[],
    private readonly world: Pick<DirectorWorld, 'seed' | 'radius' | 'zones'>,
  ) {
    let widest = 0;
    for (const a of areas) widest = Math.max(widest, a.size);
    this.near = new Near(widest, world.radius);
    for (const a of areas) this.near.add(...a.dir);
    this.widest = widest;
    this.noise = new Noise3(rng(world.seed, 'nornir-director').fork('borders'));
    this.n = Math.round(Math.sqrt(world.zones.zone.length / 6));
  }

  /** The area at a unit direction, −1 where none is near: the open sea. */
  at(x: number, y: number, z: number): number {
    const { radius, zones } = this.world;
    const f = radius / WAVE.long;
    const w = WAVE.far / radius;
    const { noise } = this;
    const px = x + w * noise.noise(x * f, y * f, z * f + 17.3);
    const py = y + w * noise.noise(x * f, y * f + 31.7, z * f);
    const pz = z + w * noise.noise(x * f + 11.9, y * f, z * f);
    const zone = zones.zone[cellAt(this.n, x, y, z)]!;
    let best = -1;
    let least = Infinity;
    this.near.each(px, py, pz, this.widest, (id, d) => {
      const a = this.areas[id]!;
      const half = a.size / 2;
      const over = (d * d) / (half * half) - 1 + (zone !== NO_ZONE && a.zone !== zone ? ACROSS : 0);
      // In lengths rather than shares, so that a wide area does not swallow a small one beside it.
      const cost = over * half * Math.min(half, 4_000);
      if (cost < least || (cost === least && id < best)) {
        least = cost;
        best = id;
      }
    });
    return best;
  }
}

/** Cells per face edge where the areas are told by cell, about 1.5 km each, and how many of them the land runs on over the sea. */
const CELLS = 1024;
const SHORE = 3;

/**
 * The area of each cell of a cube grid, for a map: `NO_AREA` at sea, but for a strip along the coast,
 * which the coarse zones draw otherwise than the ground.
 */
export function areaCells(
  world: Pick<DirectorWorld, 'seed' | 'radius' | 'zones'>,
  map: Pick<LevelMap, 'areas'>,
  n = CELLS,
): Uint16Array<ArrayBuffer> {
  const index = new AreaIndex(map.areas, world);
  const { zone } = world.zones;
  const coarse = Math.round(Math.sqrt(zone.length / 6));
  let cells = new Uint16Array(6 * n * n).fill(NO_AREA);
  for (let c = 0; c < cells.length; c++) {
    const d = cellCenter(n, c);
    if (zone[cellAt(coarse, ...d)] === NO_ZONE) continue;
    const at = index.at(...d);
    if (at >= 0) cells[c] = at;
  }
  for (let k = 0; k < SHORE; k++) {
    const wider = cells.slice();
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] !== NO_AREA) continue;
      const i = c % n;
      const j = Math.floor(c / n) % n;
      let land = NO_AREA;
      if (i > 0) land = cells[c - 1]!;
      if (land === NO_AREA && i + 1 < n) land = cells[c + 1]!;
      if (land === NO_AREA && j > 0) land = cells[c - n]!;
      if (land === NO_AREA && j + 1 < n) land = cells[c + n]!;
      wider[c] = land;
    }
    cells = wider;
  }
  return cells;
}

/** The areas along a way, from its start on, each as wide as its level asks. */
export function areasOn(way: Way, index: number, zoneOf: ZoneOf, first: number): Draft[] {
  const ends = borders(way);
  return ends.map((to, step) => {
    // The start's village lies in the middle of the first area.
    const from = step === 0 ? 0 : ends[step - 1]!;
    const dir = pointAt(way, step === 0 ? 0 : (from + to) / 2);
    const [low, high] = bandOf(wayLevel(way, from), wayLevel(way, to));
    const size = step === 0 ? 2 * to : to - from;
    return { id: first + step, dir, size, low, high, zone: zoneOf(dir), way: index, step };
  });
}

/** Where the areas of a way end (m along it), stretched or pressed a little so that the last ends with it. */
function borders(way: Way): number[] {
  const ends: number[] = [];
  let at = 0;
  while (at < way.length) {
    const size = along(LEVELS.size, wayLevel(way, at)) / way.scale;
    at += ends.length === 0 ? size / 2 : size;
    ends.push(at);
  }
  const over = at - way.length;
  if (ends.length > 1 && over > way.length - ends[ends.length - 2]!) ends.pop();
  const fit = way.length / ends[ends.length - 1]!;
  return ends.map((e, i) => (i === ends.length - 1 ? way.length : e * fit));
}

/** Two unit directions square to `d` and to each other. */
function across(d: Triple): [Triple, Triple] {
  const [x, y, z] = d;
  const flat = Math.abs(y) < 0.9;
  const l = flat ? Math.sqrt(x * x + z * z) : Math.sqrt(y * y + z * z);
  const e: Triple = flat ? [z / l, 0, -x / l] : [0, z / l, -y / l];
  return [e, [y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]]];
}

export type ZoneOf = (d: Triple) => number;

/** Fills the land beside the ways: first round what has a name, then wherever there is room. */
export function areasBeside(
  world: DirectorWorld,
  danger: Danger,
  zoneOf: ZoneOf,
  done: readonly Draft[],
  named: readonly Triple[],
): Draft[] {
  const { zones, radius } = world;
  const out: Draft[] = [];
  const taken = new Near(20_000, radius);
  const half: number[] = [];
  let widest = 0;
  const put = (d: Triple, size: number): void => {
    taken.add(...d);
    half.push(size / 2);
    widest = Math.max(widest, size / 2);
  };
  for (const a of done) put(a.dir, a.size);
  const offer = (d: Triple, share: number): void => {
    let free = true;
    const zone = zoneOf(d);
    if (zone === NO_ZONE) return;
    const level = danger.level(...d);
    const size = along(LEVELS.size, level);
    taken.each(...d, share * (size / 2 + widest), (id, far) => {
      if (far < share * (size / 2 + half[id]!)) free = false;
    });
    if (!free) return;
    const [low, high] = bandOf(level - 2, level + 2);
    out.push({
      id: done.length + out.length,
      dir: [...d],
      size,
      low,
      high,
      zone,
      way: -1,
      step: -1,
    });
    put(d, size);
  };
  for (const d of named) offer(d, 1);
  // Then the grid of the zones, in a drawn order, so that the areas do not stand in rows.
  const n = Math.round(Math.sqrt(zones.zone.length / 6));
  const cells: number[] = [];
  for (let c = 0; c < zones.zone.length; c++) if (zones.zone[c] !== NO_ZONE) cells.push(c);
  const r = rng(world.seed, 'nornir-director').fork('areas');
  for (let i = cells.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
  }
  // Most cells lie too near an area of about their own width: struck out, so as not to be asked.
  const inside = new Uint8Array(zones.zone.length);
  const pace = ((Math.PI / 2) * radius) / n / 1.4;
  const strike = (d: Triple, size: number): void => {
    const reach = APART * 0.92 * size - pace;
    const [e, f] = across(d);
    const k = Math.floor(reach / pace);
    for (let i = -k; i <= k; i++)
      for (let j = -k; j <= k; j++) {
        if (i * i + j * j > k * k) continue;
        const [a, b] = [(i * pace) / radius, (j * pace) / radius];
        inside[
          cellAt(
            n,
            d[0] + a * e[0] + b * f[0],
            d[1] + a * e[1] + b * f[1],
            d[2] + a * e[2] + b * f[2],
          )
        ] = 1;
      }
  };
  for (const a of done) strike(a.dir, a.size);
  for (const a of out) strike(a.dir, a.size);
  for (const c of cells) {
    if (inside[c]) continue;
    const before = out.length;
    offer(cellCenter(n, c), APART);
    if (out.length > before) strike(out[before]!.dir, out[before]!.size);
  }
  return out;
}
