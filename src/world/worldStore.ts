/**
 * IndexedDB persistence of generated worlds and of the saves that walk them.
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
 * Saves live in a second object store of the same database (SaveStore): a
 * save names its world by seed, parameters, resolutions and generator
 * version, never by a stored world, so it survives a cleared world cache and
 * the world regenerates from its seed. Clearing the world cache leaves the
 * saves alone.
 */
import { hashString64 } from '../core/rng';
import type { GraphWorld } from './worldBuild';
import type { Alignments } from './networks/alignments';
import type { StoredSeams } from './networks/seamBake';
import type { FinishResult } from './finishWorld';
import type { PlanetParams } from './params';
import type { World } from './pipeline';
import type { WeatherPreset } from './weather/presets';

/**
 * Bump whenever generation output changes, so cached worlds are regenerated. 37: the terraces
 * step the data alone, without the render detail, and a flight's distance is its edges' lines
 * (WP-2.64b, D-766): the one height function changes round them and with it the settle pass's
 * residual stored with a world. 36: the terraces
 * (WP-2.64b, D-766): the terraced settlements' fields stepped along the contour, an operator of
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
export const GENERATOR_VERSION = 37;

/** The database, its version and its object stores (tools/browser/page.mjs opens the same). */
export const DB_NAME = 'wanderglobe-worlds';
export const DB_VERSION = 2;
const STORE = 'worlds';
const SAVES = 'saves';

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
}

/** Cache key for a world: parameters (sorted), resolutions and generator version. */
export function worldKey(params: PlanetParams, tectonicN: number, globalN: number): string {
  const p = params as unknown as Record<string, unknown>;
  const sorted = Object.keys(p)
    .sort()
    .map((k) => [k, typeof p[k] === 'bigint' ? String(p[k]) : p[k]]);
  const text = JSON.stringify({ v: GENERATOR_VERSION, p: sorted, t: tectonicN, g: globalN });
  return `${String(params.seed)}-${hashString64(text).toString(16).padStart(16, '0')}`;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** Opens the database, creating the object stores a version lacks (1 had the worlds only). */
function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = factory.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(SAVES)) db.createObjectStore(SAVES, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function complete(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class WorldStore {
  private db: Promise<IDBDatabase> | null = null;
  private closed = false;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= openDatabase(this.factory);
    return this.db;
  }

  async load(key: string): Promise<StoredWorld | null> {
    const db = await this.open();
    const rec = (await request(db.transaction(STORE).objectStore(STORE).get(key))) as
      StoredWorld | undefined;
    return rec && rec.version === GENERATOR_VERSION ? rec : null;
  }

  /**
   * Writes `world` (some 100 MB with its seams). Nothing once the store is closed: a write
   * begun as the page closes would only hold its shutdown up (D-642).
   */
  async save(world: StoredWorld): Promise<void> {
    if (this.closed) return;
    const db = await this.open();
    if (this.closed) return;
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(world);
    await complete(tx);
  }

  async keys(): Promise<string[]> {
    const db = await this.open();
    return (await request(db.transaction(STORE).objectStore(STORE).getAllKeys())) as string[];
  }

  async delete(key: string): Promise<void> {
    const db = await this.open();
    await request(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key));
  }

  /**
   * Closes the database for the page's end (D-642): no write starts after this, and the
   * connection closes once the transactions under way finish. Not awaited.
   */
  close(): void {
    this.closed = true;
    void this.db?.then((db) => db.close()).catch(() => undefined);
  }

  /** Empties the world cache; the saves stay. */
  async clear(): Promise<void> {
    const db = await this.open();
    await request(db.transaction(STORE, 'readwrite').objectStore(STORE).clear());
  }
}

// ---- Saves

/** Bump when the shape of SaveRecord changes; older saves are then migrated or refused. */
export const SAVE_FORMAT = 1;
/** The one profile until profiles arrive (D-047: a profile holds a world and its characters). */
export const DEFAULT_PROFILE = 'default';

/**
 * One saved game: which world, where the character stands and when. Everything else (the
 * calendar's epoch, the weather's state, the world's graph) follows from the world's seed.
 */
export interface SaveRecord {
  /** Unique; the store's key. */
  id: string;
  format: number;
  /** Shown in the list; the player's choice. */
  name: string;
  /** The profile that holds the world (D-047). */
  profile: string;
  /** The world: enough to find it in the cache or regenerate it from its seed. */
  world: {
    params: PlanetParams;
    /** The coarse (tectonic) and global grid resolutions the world was built at. */
    tectonicN: number;
    globalN: number;
    /** GENERATOR_VERSION when the save was written; another one may give another world. */
    generatorVersion: number;
  };
  /** The character's state; phase 5 adds class, level and gear. */
  character: {
    /** On the ground, planet-centered, float64 meters (CLAUDE.md, rule 3). */
    position: [number, number, number];
    /** Radians clockwise from north. */
    heading: number;
  };
  /** World time (s since the world's epoch). */
  worldTime: number;
  /** The weather preset the walk had. */
  weather: WeatherPreset;
  /** When the save was written: seconds since the Unix epoch. */
  savedAt: number;
}

/** The cache key of a save's world under the current generator. */
export function saveWorldKey(save: Pick<SaveRecord, 'world'>): string {
  return worldKey(save.world.params, save.world.tectonicN, save.world.globalN);
}

/** Whether a save was written by another generator, so its world may have changed under it. */
export function saveIsStale(save: Pick<SaveRecord, 'world'>): boolean {
  return save.world.generatorVersion !== GENERATOR_VERSION;
}

/** A new id: the time in base 36 and a counter, unique within a session and sorted by time. */
let saveCounter = 0;
export function newSaveId(nowSeconds: number): string {
  saveCounter = (saveCounter + 1) % 1296;
  return `${Math.floor(nowSeconds * 1000).toString(36)}-${saveCounter.toString(36).padStart(2, '0')}`;
}

export class SaveStore {
  private db: Promise<IDBDatabase> | null = null;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= openDatabase(this.factory);
    return this.db;
  }

  async put(save: SaveRecord): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(SAVES, 'readwrite');
    tx.objectStore(SAVES).put(save);
    await complete(tx);
  }

  async get(id: string): Promise<SaveRecord | null> {
    const db = await this.open();
    const rec = (await request(db.transaction(SAVES).objectStore(SAVES).get(id))) as
      SaveRecord | undefined;
    return rec && rec.format === SAVE_FORMAT ? rec : null;
  }

  /** The saves of a profile, newest first; records of another format are left out. */
  async list(profile = DEFAULT_PROFILE): Promise<SaveRecord[]> {
    const db = await this.open();
    const all = (await request(db.transaction(SAVES).objectStore(SAVES).getAll())) as SaveRecord[];
    return all
      .filter((s) => s.format === SAVE_FORMAT && s.profile === profile)
      .sort((a, b) => b.savedAt - a.savedAt);
  }

  async delete(id: string): Promise<void> {
    const db = await this.open();
    await request(db.transaction(SAVES, 'readwrite').objectStore(SAVES).delete(id));
  }
}
