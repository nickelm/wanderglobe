/**
 * IndexedDB persistence of generated worlds, and the object stores a game keeps beside them.
 *
 * A record holds everything needed to show a world again without
 * regenerating it: the tectonic world, the eroded global height and uplift
 * (re-uploaded to the GPU for tile synthesis), the CPU results (drainage,
 * rivers, biomes, display maps), and the world graph. Tiles are not stored:
 * they synthesize faster than they load.
 *
 * Records are keyed by a hash of the planet parameters, both grid
 * resolutions and GENERATOR_VERSION, so any change to generation code that
 * alters output must bump the version.
 *
 * A game keeps its own records (Nornir's saves) in object stores it names in the same database
 * (`GameStore`, WP-2.116, D-685): the engine creates them beside the world cache and knows
 * nothing of what they hold. Clearing the world cache leaves them alone.
 */
import { hashString64 } from '../core/rng';
import type { GraphWorld } from './worldBuild';
import type { Alignments } from './networks/alignments';
import type { StoredSeams } from './networks/seamBake';
import type { FinishResult } from './finishWorld';
import type { PlanetParams } from './params';
import type { World } from './pipeline';
import type { StoredTrail } from './walk/trailRecord';
import type { StoredLinks } from './open/linkShelf';
import type { StoredSights } from './geology/storedSights';
import type {
  StoredChecks,
  StoredGround,
  StoredRoads,
  StoredShores,
  StoredTerraces,
} from './open/storedParts';

/**
 * Bump whenever generation output changes, so cached worlds are regenerated. 46: the mesas, buttes
 * and fins stand in every world (WP-2.155, D-969): the world graph names them (`WorldGraph.forms`),
 * the level-6 tiles carry them, and the roads, tracks, seams and terraces are laid round them; the
 * global maps, the water plan and the graph of the coarse pass are unchanged. 45: the roads
 * are numbered before the footpaths in the alignment record (WP-2.174a, D-1122), so the small variation
 * of their banks and surface, and a ford's stones, come from other draws; the physical world, the graph
 * and every link's line, profile and structures are unchanged. 44: settlements in
 * the water stand on dry land or on piles, and ports at their water (WP-2.202). 43: the world graph
 * says which village's trail leads to which named peak (WP-2.124, `graph/peakTrails.ts`), its links
 * at the end of the paths; the physical world, the rest of the graph and the roads' record are
 * unchanged. 42: the
 * banks of a stream run on past their nodes down a wall, where a row of bumps stood beside it
 * (D-1055), and a settlement's shore is held over high water, hamlets' too (`SHORE_HOLD`,
 * `gpu/tileSynth.ts`), where the ragged coast had put houses in the sea: the drawn ground changes
 * there, and with it the water plan, the roads and the seams; the global maps and the graph of the
 * coarse pass are unchanged. 41: the
 * tiles read the global grid by a spline that is continuous with its slope (WP-2.167, D-1051), where
 * a clamp had left straight cuts on the grid's lines beside great steps, and a diagonal lake's share
 * of the ground is continuous on them too: the drawn ground changes between the cells' centers, and
 * with it the water plan, the roads, the terraces and the seams; the global maps and the graph of
 * the coarse pass are unchanged. 40: from the seed to
 * the rivers every machine rounds alike (D-1010, `core/exact.ts`, `gpu/exact/`): the global pass and
 * the ground the plan reads come from exact kernels, so heights move, most by millimeters, and
 * with them rivers and roads. 39: the world graph
 * carries the water's places, and its bridges and crossing sites the planned rivers' widths
 * (D-1003, `water/onGraph.ts`); the physical world and the rest of the graph are unchanged. 38: the terraces
 * of 36 again, the fix pass's 37 reverted (Niklas, 2026-12-19). 36: the terraces (WP-2.64b, D-766): the terraced settlements' fields stepped along the contour, an operator of
 * the edit stack's landform layer planned at load on the level-6 data tiles; the one height
 * function changes round them, so the seams stored with a world are traced anew. The physical
 * world, the graph and the roads' record are unchanged. The retaining walls
 * over the tunnel mouths (WP-2.134, D-742) are off by default (D-745) and leave 35's output as it
 * was; `?retainingWalls=1` traces the seams anew. 35: a bore's grade
 * bound held under TUNNEL_GRADE by GRADE_HOLD (WP-2.133, D-731), and a corridor's catch hold
 * let go over the gap it keeps at the catch's edge and only by a free end that is the spline's
 * nearest point (D-736), and the bores' roof, the crown and 2 m held over a passage's first
 * meters (D-737): the bores' profiles, the banks beside them and the seams change. 34: a road piece
 * whose routed line holds more than 25 m of deficit at its class's grade is routed again,
 * stricter or by its fallback class, and a bore's change designs the profile again over the
 * whole stretch the last design held at its bound or off the ground (WP-2.112b, D-670): the
 * roads' plans, profiles and structures and the seams change. 33: the roads
 * route over the drawn ground, the level-6 data tiles under their search bands without the
 * render detail (WP-2.112, D-669): every road's plan, profile and structures and the seams
 * change; the paths, the physical world and the graph are unchanged. 32: a road's
 * river crossing sets its deck over the drawn ground with the water held to the drawn bed
 * under the span (WP-2.111, D-660, D-666): the decks, the arches and embankments they lifted
 * and the seams change; the physical world and the graph are unchanged. 31: the
 * portals' seams traced in the world's build after the alignment and stored with the world
 * (WP-2.96b, D-615 (a)): the record gains `seams`; the physical world, the graph and the
 * roads are unchanged. 30: the
 * world graph grows footpaths and game trails and the mill sites their spurs
 * end at (WP-2.6, D-066, D-581): the stored graph record changes; the physical
 * maps and every other stage's output are unchanged. 29: the
 * riverside groves' corridor gate generalizes into a grove-likelihood gradient in
 * every marginal biome — the dry country and the arid lands, wetland, moorland,
 * tundra and alpine — the woods rising with nourishment from the bank out to the
 * green belt's edge (WP-2.109, D-568, amending D-303); no stored map changes, the
 * tiles synthesize the woods on demand, and a saved world keeps its record. 28: the
 * valley rule reads the valley floor's own warmth (WP-2.108, D-559), so the floors of
 * line-straddling mountain cells carry forest — the stored forest map changes; the
 * tree line's flank shift gains the prevailing wind's lee shelter, which the tiles
 * synthesize on demand and no stored map carries. Also 28 (WP-2.93a, D-554): the
 * profile and the structures read the drawn ground at the plan's points, the level-6 data
 * tiles with the render detail's default octaves, not the router's level-5 relief, so
 * roads are aligned anew; the router's plan and the physical world are unchanged. 27: the roads'
 * vertical profile optimized per class, no short tunnels and gorges below them (WP-2.93,
 * D-503, D-504), so roads are aligned anew; the router's plan and the physical world are
 * unchanged. 26: the merge
 * of WP-2.63's landform stamps and WP-2.60's forest — the stamps took 24 on main, the
 * tunnel sooner 25 (WP-2.91, D-511), the forest 24 and then the gate 25 on the branch — so
 * worlds cached at 24 or 25 from either line regenerate. 25 on main: tunnel sooner
 * reads the ground's climb in both directions along a link (WP-2.91, D-511), so roads are
 * aligned anew; the physical world is unchanged. 24 on main: the landform
 * stamps (drumlins, knolls, kames, kettle ponds; WP-2.63), so roads are aligned anew; 22 on
 * their branch, which WP-2.89's 22 and the merge's 23 took first. 24 on the branch: the
 * forest raised — the open biomes' base, a mountain cell's valley forest under the treeline
 * and the wider treeline band (WP-2.60, D-301, D-302), so the world graph's movement and
 * line of sight read the new map. 23: the merged
 * generator passes both WP-2.62's relief at 50 to 500 m and WP-2.89's tunnel sooner, which
 * each took 21 on their own lines (the relief on main, the easing and its floor 21 and 22 on
 * the branch); worlds cached at 21 from either line, or at 22, regenerate. 22: the
 * tunnel-sooner floor raised to keep 3 m of rock over a bore's crown on the sampled
 * line (WP-2.89, D-474). 21: the tiles' relief at 50 to 500 m, the band-pass gain and the
 * hollows (WP-2.62), so roads are aligned anew on the level-5 tiles that see it; on the
 * tunnel branch, a forced piece keeps its class's grade in the open and its cut threshold
 * eases where the ground's climb ahead passes it (WP-2.89, D-474). 20: the mouths' re-cut,
 * the throat, the short bores and the ramps' tree clearings (WP-2.83a). 19 was claimed by
 * both a branch (D-457) and WP-2.87 on main (the named relief), so worlds cached at either
 * 19 regenerate.
 */
export const GENERATOR_VERSION = 46;

/**
 * The database and its version (tools/browser/page.mjs opens the same). Version 1 had the
 * worlds only; version 2 added the saves, which Nornir names since WP-2.116 (D-685), so a
 * database written before keeps its layout.
 */
export const DB_NAME = 'wanderglobe-worlds';
export const DB_VERSION = 2;
/** The world cache's object store; a game may not name it. */
const STORE = 'worlds';
/**
 * The trails up the peaks (WP-2.124a), one record each, beside the worlds they are of: they are laid
 * after the world is stored. The store is made when the first trail is asked for.
 */
const TRAILS: GameStoreSpec = { name: 'trails', keyPath: 'key' };
/**
 * The roads and paths of a world still being laid (WP-2.174a), a batch of links a record
 * (`open/linkShelf.ts`), so a visit that ends among them does not begin them anew. No world is
 * opened from them: `load` never looks here, and writing the world with its roads deletes them.
 */
const LINKS: GameStoreSpec = { name: 'links', keyPath: 'key' };
/**
 * What takes a world long to make and is no part of its record (WP-2.175, `open/storedParts.ts`): its
 * drawn ground and water plan, and the roads, seams and terraces without the big forms.
 */
const GROUNDS: GameStoreSpec = { name: 'grounds', keyPath: 'key' };
const ROADS: GameStoreSpec = { name: 'roads', keyPath: 'key' };
/** The summit and the landforms checked on a world's tiles (`geology/storedSights.ts`). */
const SIGHTS: GameStoreSpec = { name: 'sights', keyPath: 'key' };
/** The shore round the settlements laid out in wards (`settlements/storedShore.ts`). */
const SHORES: GameStoreSpec = { name: 'shores', keyPath: 'key' };
/** What the checks of a world's roads and edits found (`openWorld`). */
const CHECKS: GameStoreSpec = { name: 'checks', keyPath: 'key' };
/** The cache's own stores beside the worlds. */
const BESIDE = [TRAILS, LINKS, GROUNDS, ROADS, SIGHTS, SHORES, CHECKS];

/** An object store a game names in the world database: its name and its records' key path. */
export interface GameStoreSpec {
  readonly name: string;
  readonly keyPath: string;
}

export interface StoredWorld {
  key: string;
  version: number;
  savedAt: number;
  tectonic: World;
  /** The world graph from the coarse pass. Absent in offline tool caches (tools/previewWorld.ts). */
  map?: GraphWorld;
  global: {
    n: number;
    height: Float32Array;
    uplift: Float32Array;
    finish: FinishResult;
  };
  /** Roads aligned on the eroded world; absent if skipped (?align=0). */
  alignments?: Alignments;
  /**
   * The tunnel portals' seams traced on the aligned roads' final surface (WP-2.96b,
   * `encodeSeams`); absent with no alignments, or until traced.
   */
  seams?: StoredSeams;
  /** The terraces planned beside these roads (WP-2.175); absent until planned. */
  terraces?: StoredTerraces;
}

/**
 * Cache key for a world: parameters (sorted), resolutions and generator version, this build's
 * unless named. `history` names what settled the land in the engine's place (P-059), known before
 * it runs, such as a simulation's version and seed; without it the key is the world's own as before.
 */
export function worldKey(
  params: PlanetParams,
  tectonicN: number,
  globalN: number,
  version = GENERATOR_VERSION,
  history?: string,
): string {
  const p = params as unknown as Record<string, unknown>;
  const sorted = Object.keys(p)
    .sort()
    .map((k) => [k, typeof p[k] === 'bigint' ? String(p[k]) : p[k]]);
  const text = JSON.stringify({ v: version, p: sorted, t: tectonicN, g: globalN, h: history });
  return `${String(params.seed)}-${hashString64(text).toString(16).padStart(16, '0')}`;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Opens the database at `version` (the one it has when undefined), creating the world cache and
 * the game's stores a version lacks.
 */
function openAt(
  factory: IDBFactory,
  version: number | undefined,
  stores: readonly GameStoreSpec[],
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = version === undefined ? factory.open(DB_NAME) : factory.open(DB_NAME, version);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      for (const s of stores) {
        if (!db.objectStoreNames.contains(s.name))
          db.createObjectStore(s.name, { keyPath: s.keyPath });
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Opens the database with the world cache and `stores`. A database of DB_VERSION or older
 * gains what it lacks at DB_VERSION, as before; one that still lacks a store a game names
 * (opened first by a page that did not name it) gains it at the next version, and a database
 * past DB_VERSION opens at its own.
 */
async function openDatabase(
  factory: IDBFactory,
  stores: readonly GameStoreSpec[],
): Promise<IDBDatabase> {
  const at = (version: number | undefined) =>
    openAt(factory, version, stores).catch((err: unknown) => {
      if ((err as { name?: unknown } | null)?.name === 'VersionError')
        return openAt(factory, undefined, stores);
      throw err;
    });
  let db = await at(DB_VERSION);
  // Another connection may raise the version in the same moment, for stores of its own: looked at
  // again until this one's are there.
  while (stores.some((s) => !db.objectStoreNames.contains(s.name))) {
    const next = db.version + 1;
    db.close();
    db = await at(next);
  }
  return db;
}

/**
 * One lazily opened connection. It closes when another page raises the version, so that
 * upgrade is not blocked, and opens again at the next use.
 */
class Connection {
  private db: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly factory: IDBFactory,
    private readonly stores: readonly GameStoreSpec[],
  ) {}

  open(): Promise<IDBDatabase> {
    if (!this.db) {
      const opening = openDatabase(this.factory, this.stores).then((db) => {
        db.onversionchange = () => {
          db.close();
          if (this.db === opening) this.db = null;
        };
        return db;
      });
      opening.catch(() => {
        if (this.db === opening) this.db = null;
      });
      this.db = opening;
    }
    return this.db;
  }

  /** Closes once the transactions under way finish. */
  close(): void {
    void this.db?.then((db) => db.close()).catch(() => undefined);
    this.db = null;
  }
}

function complete(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** The world cache's object stores a database has. */
const cacheStores = (db: IDBDatabase): string[] =>
  [STORE, ...BESIDE.map((s) => s.name)].filter((name) => db.objectStoreNames.contains(name));

/** Deletes a store's records whose keys pass `gone`, within `tx`; nothing where the store is not in it. */
async function drop(
  tx: IDBTransaction,
  name: string,
  gone: (key: string) => boolean,
): Promise<void> {
  if (!tx.objectStoreNames.contains(name)) return;
  const store = tx.objectStore(name);
  for (const k of (await request(store.getAllKeys())) as string[]) if (gone(k)) store.delete(k);
}

/** The batches of links laid for the roads of `key` that begin before link `from`. */
const linksOf =
  (key: string, from: number) =>
  (k: string): boolean =>
    k.startsWith(`${key}/`) && Number(k.slice(k.lastIndexOf('/') + 1)) < from;

export class WorldStore {
  private readonly connection: Connection;
  /** The connection that has the cache's stores beside the worlds, made when one is first asked for. */
  private readonly beside: Connection;
  private closed = false;

  /**
   * `factory` defaults to the global indexedDB; tests pass fake-indexeddb. `gameStores` are the
   * stores a game names (`GameStore`), created with the world cache whichever opens the
   * database first, so a new database has the same layout as one an older build wrote.
   */
  constructor(factory: IDBFactory = indexedDB, gameStores: readonly GameStoreSpec[] = []) {
    this.connection = new Connection(factory, gameStores);
    this.beside = new Connection(factory, [...BESIDE, ...gameStores]);
  }

  private open(): Promise<IDBDatabase> {
    return this.connection.open();
  }

  async load(key: string): Promise<StoredWorld | null> {
    const db = await this.open();
    const rec = (await request(db.transaction(STORE).objectStore(STORE).get(key))) as
      StoredWorld | undefined;
    return rec && rec.version === GENERATOR_VERSION ? rec : null;
  }

  /**
   * Writes `world` (some 100 MB with its seams). Nothing once the store is closed: a write
   * begun as the page closes would only hold its shutdown up (D-642). A world with its roads
   * takes the place of the links stored while they were laid: they go in the same transaction.
   * Where it holds the roads alone, its paths still to be laid (WP-2.174b), `pathsFrom` is the
   * first path's id, and the batches that begin with a path stay.
   */
  async save(world: StoredWorld, pathsFrom = Infinity): Promise<void> {
    if (this.closed) return;
    const db = await this.open();
    if (this.closed) return;
    const tx = db.transaction(world.alignments ? cacheStores(db) : STORE, 'readwrite');
    const written = complete(tx);
    tx.objectStore(STORE).put(world);
    // What stops the writing is the transaction's to say.
    if (world.alignments)
      drop(tx, LINKS.name, linksOf(world.key, pathsFrom)).catch(() => undefined);
    await written;
  }

  /**
   * Writes `world` over the record it has here, now that its paths are laid (WP-2.174b), and
   * deletes the links; nothing, and false, where it has none: a cache cleared meanwhile, by this
   * page or another, stays clear.
   */
  async complete(world: StoredWorld): Promise<boolean> {
    if (this.closed) return false;
    const db = await this.open();
    if (this.closed) return false;
    const tx = db.transaction(cacheStores(db), 'readwrite');
    const written = complete(tx);
    // Should the transaction fail while the key is read, that is said below.
    written.catch(() => undefined);
    const there = (await request(tx.objectStore(STORE).count(world.key))) > 0;
    if (there) {
      tx.objectStore(STORE).put(world);
      drop(tx, LINKS.name, (k) => k.startsWith(`${world.key}/`)).catch(() => undefined);
    }
    await written;
    return there;
  }

  async keys(): Promise<string[]> {
    const db = await this.open();
    return (await request(db.transaction(STORE).objectStore(STORE).getAllKeys())) as string[];
  }

  /** Deletes a world, its trails and the links it was being laid with. */
  async delete(key: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(cacheStores(db), 'readwrite');
    const done = complete(tx);
    tx.objectStore(STORE).delete(key);
    for (const s of BESIDE) drop(tx, s.name, (k) => k.startsWith(`${key}/`)).catch(() => undefined);
    await done;
  }

  /** The keys of the batches of links stored, of every world. */
  async linkKeys(): Promise<string[]> {
    if (this.closed) return [];
    const db = await this.beside.open();
    const store = db.transaction(LINKS.name).objectStore(LINKS.name);
    return (await request(store.getAllKeys())) as string[];
  }

  /** A batch of links; null where there is none under `key`. */
  async loadLinks(key: string): Promise<StoredLinks | null> {
    if (this.closed) return null;
    const db = await this.beside.open();
    const store = db.transaction(LINKS.name).objectStore(LINKS.name);
    return ((await request(store.get(key))) as StoredLinks | undefined) ?? null;
  }

  /**
   * Writes a batch of links whole, or not at all. Nothing once the store is closed. With `of` only
   * while the world of that key is stored; false where it is not.
   */
  async saveLinks(batch: StoredLinks, of?: string): Promise<boolean> {
    if (this.closed) return true;
    const db = await this.beside.open();
    if (this.closed) return true;
    const tx = db.transaction(of === undefined ? LINKS.name : [STORE, LINKS.name], 'readwrite');
    const written = complete(tx);
    written.catch(() => undefined);
    const wanted = of === undefined || (await request(tx.objectStore(STORE).count(of))) > 0;
    if (wanted) tx.objectStore(LINKS.name).put(batch);
    await written;
    return wanted;
  }

  /** Deletes the batches of links whose keys pass `gone`. */
  async dropLinks(gone: (key: string) => boolean): Promise<void> {
    if (this.closed) return;
    const db = await this.beside.open();
    const tx = db.transaction(LINKS.name, 'readwrite');
    const done = complete(tx);
    drop(tx, LINKS.name, gone).catch(() => undefined);
    await done;
  }

  /** The ground stored under `key`; null where there is none. */
  async loadGround(key: string): Promise<StoredGround | null> {
    return this.loadBeside<StoredGround>(GROUNDS.name, key);
  }

  /** Writes a world's ground in place of any other it had; false where its world is not stored. */
  async saveGround(ground: StoredGround): Promise<boolean> {
    return this.saveBeside(GROUNDS.name, ground);
  }

  /** Deletes the ground of world `key`, to make room. */
  async dropGround(key: string): Promise<void> {
    if (this.closed) return;
    const db = await this.beside.open();
    const tx = db.transaction(GROUNDS.name, 'readwrite');
    const done = complete(tx);
    drop(tx, GROUNDS.name, (k) => k.startsWith(`${key}/`)).catch(() => undefined);
    await done;
  }

  /** The roads stored under `key` beside a world's own; null where there are none. */
  async loadRoads(key: string): Promise<StoredRoads | null> {
    return this.loadBeside<StoredRoads>(ROADS.name, key);
  }

  /**
   * Writes such roads in place of any others of their world, and deletes the links stored while they
   * were laid, but for the batches that begin with a path (`save`); false where the world is not
   * stored.
   */
  async saveRoads(roads: StoredRoads, pathsFrom = Infinity): Promise<boolean> {
    return this.saveBeside(ROADS.name, roads, linksOf(roads.key, pathsFrom));
  }

  /** The sights stored under `key`; null where there are none. */
  async loadSights(key: string): Promise<StoredSights | null> {
    return this.loadBeside<StoredSights>(SIGHTS.name, key);
  }

  /** Writes a world's checked sights in place of any it had; false where the world is not stored. */
  async saveSights(sights: StoredSights): Promise<boolean> {
    return this.saveBeside(SIGHTS.name, sights);
  }

  /** The shores stored under `key`; null where there are none. */
  async loadShores(key: string): Promise<StoredShores | null> {
    return this.loadBeside<StoredShores>(SHORES.name, key);
  }

  /** Writes a world's shores in place of any it had; false where the world is not stored. */
  async saveShores(shores: StoredShores): Promise<boolean> {
    return this.saveBeside(SHORES.name, shores);
  }

  /** The checks' report stored under `key`; null where there is none. */
  async loadChecks(key: string): Promise<StoredChecks | null> {
    return this.loadBeside<StoredChecks>(CHECKS.name, key);
  }

  /** Writes a world's checks in place of any it had; false where the world is not stored. */
  async saveChecks(checks: StoredChecks): Promise<boolean> {
    return this.saveBeside(CHECKS.name, checks);
  }

  private async loadBeside<T>(name: string, key: string): Promise<T | null> {
    if (this.closed) return null;
    const db = await this.beside.open();
    const store = db.transaction(name).objectStore(name);
    return ((await request(store.get(key))) as T | undefined) ?? null;
  }

  /** Writes a part of a world, while that world is stored. */
  private async saveBeside(
    name: string,
    record: { key: string; world: string },
    links?: (key: string) => boolean,
  ): Promise<boolean> {
    if (this.closed) return false;
    const db = await this.beside.open();
    if (this.closed) return false;
    const tx = db.transaction([STORE, name, LINKS.name], 'readwrite');
    const written = complete(tx);
    // Should the transaction fail while the keys are read, that is said below.
    written.catch(() => undefined);
    const there = (await request(tx.objectStore(STORE).count(record.world))) > 0;
    if (there) {
      await drop(tx, name, (k) => k.startsWith(`${record.world}/`) && k !== record.key);
      tx.objectStore(name).put(record);
      if (links) await drop(tx, LINKS.name, links);
    }
    await written;
    return there;
  }

  /** Writes a trail's record (`trailRecord.ts`). Nothing once the store is closed. */
  async saveTrail(trail: StoredTrail): Promise<void> {
    if (this.closed) return;
    const db = await this.beside.open();
    if (this.closed) return;
    const tx = db.transaction(TRAILS.name, 'readwrite');
    tx.objectStore(TRAILS.name).put(trail);
    await complete(tx);
  }

  /** The trails' records under `keys`, in their order; null for one there is none of. */
  async loadTrails(keys: readonly string[]): Promise<(StoredTrail | null)[]> {
    if (this.closed || keys.length === 0) return keys.map(() => null);
    const db = await this.beside.open();
    const from = db.transaction(TRAILS.name).objectStore(TRAILS.name);
    const got = await Promise.all(keys.map((k) => request(from.get(k))));
    return got.map((r) => (r as StoredTrail | undefined) ?? null);
  }

  /**
   * Closes the database for the page's end (D-642): no write starts after this, and the
   * connection closes once the transactions under way finish. Not awaited.
   */
  close(): void {
    this.closed = true;
    this.connection.close();
    this.beside.close();
  }

  /** Empties the world cache, its trails and links with it; a game's stores stay. */
  async clear(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(cacheStores(db), 'readwrite');
    for (const name of cacheStores(db)) tx.objectStore(name).clear();
    await complete(tx);
  }
}

/**
 * An object store a game names in the world database (WP-2.116, D-685): plain records the
 * engine neither reads nor clears, keyed by `spec.keyPath`. The store is created with the world
 * cache, and a database that lacks it gains it at its next version, so a name once used keeps
 * its records across builds. A game that wants its stores in a new database at DB_VERSION
 * passes the same specs to its `WorldStore`.
 */
export class GameStore<T> {
  private readonly connection: Connection;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(
    readonly spec: GameStoreSpec,
    factory: IDBFactory = indexedDB,
  ) {
    if ([STORE, ...BESIDE.map((s) => s.name)].includes(spec.name))
      throw new Error(`The object store "${spec.name}" is the world cache's.`);
    this.connection = new Connection(factory, [spec]);
  }

  /** Writes `record`, replacing one of the same key. */
  async put(record: T): Promise<void> {
    const db = await this.connection.open();
    const tx = db.transaction(this.spec.name, 'readwrite');
    tx.objectStore(this.spec.name).put(record);
    await complete(tx);
  }

  /** The record under `key`, or null. */
  async get(key: IDBValidKey): Promise<T | null> {
    const db = await this.connection.open();
    const store = db.transaction(this.spec.name).objectStore(this.spec.name);
    return ((await request(store.get(key))) as T | undefined) ?? null;
  }

  /** Every record, in key order. */
  async getAll(): Promise<T[]> {
    const db = await this.connection.open();
    const store = db.transaction(this.spec.name).objectStore(this.spec.name);
    return (await request(store.getAll())) as T[];
  }

  async delete(key: IDBValidKey): Promise<void> {
    const db = await this.connection.open();
    const store = db.transaction(this.spec.name, 'readwrite').objectStore(this.spec.name);
    await request(store.delete(key));
  }

  /** Closes the connection once the transactions under way finish; a later call opens it again. */
  close(): void {
    this.connection.close();
  }
}
