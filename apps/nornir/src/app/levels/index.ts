/**
 * The levels of the open world in the shell (P-089, WP-3.21): the realms to begin in on the start
 * screen, the areas' titles while the hero walks, and the bands and the three ways on the world map.
 */
import { KM, Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import type { WorldMapScene } from '@nickelm/wanderglobe/render';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';
import {
  AreaIndex,
  Arrivals,
  Country,
  Land,
  pointAt,
  SheetHaunts,
  sheetOf,
} from '../../game/director';
import type { Area, Landmarks, LevelMap } from '../../game/director';
import type { Realm, Start } from '../../game/hero';
import type { Remains } from '../worldMarks';
import { AreaTitle } from './areaTitle';
import { beginnings, BeginHere } from './beginHere';
import { levelWash, lineOf } from './levelWash';
import { MapGlide } from './mapGlide';
import type { GlobeFocus } from './mapGlide';
import { placesOf } from './shields';
import { levelsOf } from './worldLevels';

/** How often the hero's place is looked up (s). */
const LOOK = 0.5;
/** Farther than this between two looks (m) is no walk: the hero was put down somewhere else. */
const JUMP = 200;
/** How far along its way a hero looks as it begins (m). */
const AHEAD = 400;
/** The map's height (m) over a realm's way: all of it in view, with the land around. */
const SIGHT = 260 * KM;

const SHOWN_KEY = 'nornir.levelsOnMap';
const recall = (): boolean => {
  try {
    return window.localStorage.getItem(SHOWN_KEY) !== '0';
  } catch {
    return true;
  }
};

export interface LevelsHost {
  map: Pick<WorldMapScene, 'setWash' | 'setGameLines' | 'setGamePlaces'> & {
    readonly orbit: GlobeFocus;
  };
  /** The start screen's box for the realms. */
  offer: HTMLElement;
  radius: number;
  /** Walks from a village's middle, turned toward `ahead`: the beginning of a hero of `realm`. */
  begin(spot: Vec3d, ahead: Vec3d, realm: Realm): void;
  /** What stands in the land that somebody may live at. */
  marks: Landmarks;
  /** Who lives round the start that has a sheet, null where no world is open. */
  populate(haunts: Land | null): void;
}

export class WorldLevels {
  readonly title = new AreaTitle();
  readonly screen: BeginHere;
  private readonly arrivals = new Arrivals();
  private readonly at = new Vec3d();
  private now: {
    map: LevelMap;
    index: AreaIndex;
    cells: Uint16Array | null;
    /** Each way's. */
    starts: readonly (Start & { readonly settlement: number })[];
  } | null = null;
  /** Counts the worlds, so that an answer for one that is gone finds nobody. */
  private world = 0;
  private time = 0;
  private laying = true;
  private looked = -Infinity;
  private here = -1;
  private sheet: SheetHaunts | null = null;
  private readonly glide: MapGlide;
  private shown = recall();

  constructor(private readonly host: LevelsHost) {
    this.glide = new MapGlide(host.map.orbit);
    this.screen = new BeginHere(
      host.offer,
      {
        begin: (way) => this.begin(way),
        look: (way) => this.look(way),
        levels: (shown) => {
          this.shown = shown;
          try {
            window.localStorage.setItem(SHOWN_KEY, shown ? '1' : '0');
          } catch {
            // No storage: it holds for this visit.
          }
          this.draw();
        },
      },
      this.shown,
    );
  }

  /** Lays the levels of a world just opened; without a history it has no realms and none. */
  async open(world: OpenedWorld, left: Promise<Remains> | null): Promise<void> {
    this.close();
    const token = this.world;
    if (!left || !world.global.finish.zones) {
      this.laying = false;
      this.screen.say('Realms come with the world’s own history: tick its box and generate again.');
      return;
    }
    this.screen.say('Laying out the realms…');
    try {
      const remains = await left;
      if (token !== this.world) return;
      const levels = await levelsOf(world, remains);
      if (token !== this.world) return;
      const { seed, radius } = world.params;
      const { zones } = world.global.finish;
      const { map } = levels;
      const { graph } = world.graphWorld;
      const { names } = graph.settlements;
      const now = {
        map,
        index: new AreaIndex(map.areas, { seed, radius, zones }),
        cells: null,
        starts: map.ways.map((way) => ({
          realm: remains.homes.homes[way.home]!.base,
          dir: new Vec3d(...pointAt(way, 0)),
          village: names[way.start]!,
          settlement: way.start,
        })),
      };
      this.now = now;
      this.sheet = this.sheetIn(map, seed);
      const of = { seed, radius, graph, zones };
      this.host.populate(
        this.sheet && new Land(this.sheet, of, new Country(of, map, now.index), this.host.marks),
      );
      this.screen.show(beginnings(map, remains.homes, names));
      this.draw();
      const cells = await levels.cells;
      if (token !== this.world) return;
      this.now = { ...now, cells };
      this.draw();
    } catch (err) {
      if (token !== this.world) return;
      console.warn('The levels of this world are missing', err);
      if (!this.now)
        this.screen.say('The realms of this world could not be laid out (see the console).');
    } finally {
      if (token === this.world) this.laying = false;
    }
  }

  /** The world goes: nothing of it stays on the map or the screen. */
  close(): void {
    this.world++;
    this.now = null;
    this.laying = true;
    this.sheet = null;
    this.host.populate(null);
    this.arrivals.reset();
    this.here = -1;
    this.title.hide();
    this.screen.say('The realms of a world stand here once it is ready.');
    this.draw();
  }

  /** The village whose sheet's area this is in; null where nobody lives yet. */
  villageAt(spot: Readonly<Vec3d>): { name: string; dir: Vec3d } | null {
    const { sheet } = this;
    return sheet?.covers(spot) ? { name: sheet.sheet.village, dir: sheet.at([0, 0]) } : null;
  }

  /** The level one begins at who begins to walk at `spot` (D-1588), or null where nobody lives yet. */
  beginsAt(spot: Readonly<Vec3d>): number | null {
    return this.sheet?.covers(spot) ? this.sheet.sheet.begins : null;
  }

  /** The sheet of the first start that has one: one area is built to the end first (P-093). */
  private sheetIn(map: LevelMap, seed: WorldSeed): SheetHaunts | null {
    const { radius } = this.host;
    for (const way of map.ways) {
      const sheet = sheetOf(seed, new Vec3d(...pointAt(way, 0)), radius);
      if (sheet) return new SheetHaunts(sheet, radius);
    }
    return null;
  }

  /** The area the hero was told it is in, null out at sea or where nobody walks. */
  get area(): Area | null {
    return this.now?.map.areas[this.here] ?? null;
  }

  /** Each frame; `spot` is where the hero walks, null while nobody does. */
  frame(dt: number, spot: Readonly<Vec3d> | null): void {
    this.time += dt;
    if (!spot || !this.now) {
      if (!spot) {
        this.title.hide();
        this.glide.step(dt);
      }
      return;
    }
    const { radius } = this.host;
    if (this.at.distanceTo(spot) * radius > JUMP) {
      this.arrivals.reset();
      this.looked = -Infinity;
    }
    this.at.copy(spot);
    if (this.time - this.looked < LOOK) return;
    this.looked = this.time;
    const { index, map } = this.now;
    const at = index.at(spot.x, spot.y, spot.z);
    const told = this.arrivals.step(this.time, at);
    if (at < 0) this.here = -1;
    if (told < 0) return;
    this.here = told;
    this.title.show(map.areas[told]!);
  }

  /** Where the realms begin: null until they are laid out, none in a world without them. */
  get starts(): readonly Start[] | null {
    return this.now?.starts ?? (this.laying ? null : []);
  }

  /** Begins in a realm, by its way. */
  begin(k: number): void {
    const way = this.now?.map.ways[k];
    const start = this.starts?.[k];
    if (way && start)
      this.host.begin(start.dir.clone(), new Vec3d(...pointAt(way, AHEAD)), start.realm);
  }

  /** Shows a realm's way on the map: its middle in the middle. */
  private look(k: number): void {
    const way = this.now?.map.ways[k];
    if (!way) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.glide.to(new Vec3d(...pointAt(way, way.length / 2)), SIGHT, still);
  }

  private draw(): void {
    const on = this.shown ? this.now : null;
    this.host.map.setWash(on?.cells ? levelWash(on.map.areas, on.cells) : null);
    this.host.map.setGameLines(on ? on.map.ways.map(lineOf) : []);
    this.host.map.setGamePlaces(placesOf(this.now?.starts ?? []));
  }
}
