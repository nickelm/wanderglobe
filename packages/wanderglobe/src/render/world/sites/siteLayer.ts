/**
 * The host's sites near the eye (P-079, `world/sites/site.ts`): laid one at a time as the frames
 * have time, their earthworks added to the edit stack, their stones drawn as one merged mesh a
 * site and handed to the obstacle records.
 *
 * A site is laid when the eye comes within `range`, long before its stones are drawn (`stones`),
 * so that its ground is there before anybody stands on it. What is laid stays laid until another
 * world is opened; the same place gives the same site whatever came before it. The sites of a
 * host's field (`setField`) are asked for near the eye and forgotten far from it; their earth stays.
 */
import { Group } from 'three/webgpu';
import type { Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { placeCameraRelative } from '../../common/cameraRelative';
import { dropMesh } from '../../common/dropMesh';
import { MAX_TILE_LEVEL, TILE_TEXELS, tileForDirection, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { TileData } from '../../../world/gpu/tileSynth';
import type { StructureItem } from '../../../world/obstacles';
import { siteGround, siteTiles } from '../../../world/sites/site';
import type {
  LaidSite,
  Site,
  SiteClearing,
  SiteField,
  SiteStone,
  SiteTown,
} from '../../../world/sites/site';
import { frameOf, stoneSolids } from '../../../world/sites/stones';
import { colorFor, dataTileFor, mapSample, materialAt } from '../../common/terrain/tileMesh';
import { kitStoneMaterial } from '../infra/bridgeLayer';
import type { PlanetLighting } from '../lighting/planetLighting';
import { agedStone } from './siteLook';
import { siteGeometrySteps, siteMesh } from './siteMesh';
import type { SiteGeometry } from './siteMesh';
import { finestGround } from '../terrain/finestGround';
import type { TerrainRenderer } from '../terrain/terrainRenderer';

interface Held {
  site: Site;
  at: Vec3d;
  laid: LaidSite | null;
  /** Why the host laid nothing. */
  refused: string | null;
  mesh: Mesh | null;
  origin: Vec3d;
  /** The version of the edits its stones were set down on: other ground, other feet. */
  version: number;
  item: StructureItem | null;
  /** The ground under its stones as they were set down (m). */
  feet: readonly number[];
  /** Of the host's field: forgotten once the eye is far. */
  passing: boolean;
}

interface Job {
  held: Held;
  tiles: TileKey[];
  data: Map<string, TileData>;
  steps: Generator<void, LaidSite | string> | null;
}

/** A site whose stones are being set down, on the ground of a version of the edits. */
interface Making {
  held: Held;
  version: number;
  feet: readonly number[];
  origin: Vec3d;
  steps: Generator<void, SiteGeometry>;
}

/** The priority of a site's data tiles (screen-space errors' pixels), under the settlements'. */
const PRIORITY = 0.5;
/** How often the nearest sites are looked for (frames). */
const LOOK = 20;
/** An eye that is this far from where it last looked round looks again at once (m). */
const JUMP = 200;
/** The ground under a floor is read so far apart (m). */
const LATTICE = 1.5;
/** Brown earth, linear, as the roads' (`terrainRenderer.ts`). */
const EARTH: [number, number, number] = [0.254, 0.175, 0.098];
/** A field's sites are forgotten this many times farther off than they are asked for. */
const FORGET = 1.6;

export class SiteLayer {
  readonly group = new Group();
  enabled = true;
  /** Sites this near are laid, and their stones drawn, m from the eye. */
  range = 11_000;
  stones = 2_500;
  /** Stones are drawn while the eye is no higher over the ground than this (m). */
  maxAltitude = 4_000;
  /** What a frame may spend on laying, and as much again on setting stones down (ms). */
  budgetMs = 1.5;
  readonly stats = { sites: 0, laid: 0, refused: 0, drawn: 0, triangles: 0, pending: 0 };

  /** Told of a site the host refused to lay, with its reason. */
  onRefused: ((site: Site, why: string) => void) | null = null;

  /** Told of the ground a laid site keeps free of trees. */
  onClear: ((lines: readonly SiteClearing[]) => void) | null = null;
  /** Told of a laid site that flowers (`LaidSite.flowers`). */
  onFlowers: ((key: string, site: LaidSite) => void) | null = null;

  private held: Held[] = [];
  private field: SiteField | null = null;
  /** Where the eye was when the layer last looked round. */
  private readonly looked = new Vec3d();
  private towns: readonly SiteTown[] = [];
  private world: unknown = null;
  private job: Job | null = null;
  private making: Making | null = null;
  private near: Held[] = [];
  private frame = 0;
  private items: StructureItem[] = [];
  /** Sites somebody waits for, wherever the eye is: laid before the near ones. */
  private readonly wanted = new Map<Held, ((got: LaidSite | string | null) => void)[]>();
  private readonly material: MeshBasicNodeMaterial;

  constructor(
    private readonly terrain: TerrainRenderer,
    lighting: PlanetLighting,
  ) {
    this.material = kitStoneMaterial(lighting, { bounce: true, aged: agedStone });
  }

  /** The settlements of the world shown, which every site keeps clear of (`showWorld`). */
  setTowns(towns: readonly SiteTown[]): void {
    this.clear();
    this.towns = towns;
  }

  /** Those settlements: where they are and how far their houses reach. */
  get settlements(): readonly SiteTown[] {
    return this.towns;
  }

  /** The host's sites on the world shown; a new list takes the place of the old, whose ground stays. */
  setSites(sites: readonly Site[]): void {
    this.clear();
    this.world = this.terrain.currentWorld;
    this.addSites(sites);
  }

  /** More of the host's sites, beside those there are. */
  addSites(sites: readonly Site[]): void {
    for (const site of sites) this.hold(site, false);
    this.stats.sites = this.held.length;
    // The next frame looks round again, wherever the eye is.
    this.near = [];
    this.looked.set(0, 0, 0);
  }

  /** The host's sites without number on the world shown, beside those in its list; null for none. */
  setField(field: SiteField | null): void {
    this.world = this.terrain.currentWorld;
    this.field = field;
    this.passOn(new Vec3d(), 0);
    this.near = [];
  }

  private hold(site: Site, passing: boolean): void {
    this.held.push({
      site,
      at: new Vec3d(...site.at).normalize(),
      laid: null,
      refused: null,
      mesh: null,
      origin: new Vec3d(),
      version: -1,
      item: null,
      feet: [],
      passing,
    });
  }

  /** Takes up the field's sites round a place, and forgets those farther off than `keep` m. */
  private passOn(radial: Readonly<Vec3d>, keep: number): void {
    const R = this.terrain.currentWorld?.radius ?? 0;
    const gone = this.held.filter(
      (h) => h.passing && h !== this.job?.held && h.at.distanceTo(radial) * R >= keep,
    );
    if (gone.length > 0) {
      const items = new Set(gone.map((h) => h.item));
      for (const h of gone) this.drop(h);
      this.held = this.held.filter((h) => !gone.includes(h));
      if (this.items.some((x) => items.has(x)))
        this.items = this.items.filter((x) => !items.has(x));
    }
    if (this.field && keep > 0) {
      const known = new Set(this.held.map((h) => h.site.key));
      for (const site of this.field.near(radial, this.field.range))
        if (!known.has(site.key)) this.hold(site, true);
    }
    this.stats.sites = this.held.length;
  }

  /**
   * Lays a site before all others, however far it is, and says what became of it, as `answer` does;
   * null where the host has no such site, its world went or the layer is switched off.
   */
  want(key: string): Promise<LaidSite | string | null> {
    const h = this.held.find((x) => x.site.key === key);
    const got = h && (h.laid ?? h.refused);
    if (!h || got !== null) return Promise.resolve(got ?? null);
    return new Promise((done) => {
      this.wanted.set(h, [...(this.wanted.get(h) ?? []), done]);
    });
  }

  /** Nobody waits for a site any longer: it stands nowhere, as far as they know. */
  private leaveWanted(): void {
    const waited = [...this.wanted.values()].flat();
    this.wanted.clear();
    for (const done of waited) done(null);
  }

  /** What became of a site: laid, refused with the host's reason, or null while the eye was never near. */
  answer(key: string): LaidSite | string | null {
    const h = this.held.find((x) => x.site.key === key);
    return h ? (h.laid ?? h.refused) : null;
  }

  /** The laid sites' stones for the obstacle records; a new list where one was laid since. */
  obstacles(): readonly StructureItem[] {
    return this.items;
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number): void {
    this.frame++;
    const world = this.terrain.currentWorld;
    this.group.visible = false;
    this.stats.drawn = this.stats.triangles = 0;
    if (!this.enabled) this.leaveWanted();
    if (!this.enabled || !world || world !== this.world) return;
    if (this.held.length === 0 && !this.field) return;
    const R = world.radius;
    const radial = eye.clone().normalize();
    const away = (h: Held): number =>
      (h.laid ? new Vec3d(...h.laid.dir) : h.at).distanceTo(radial) * R;
    const jumped = this.looked.distanceTo(radial) * R > JUMP;
    if (this.frame % LOOK === 1 || jumped || (!this.near.length && !this.field)) {
      this.looked.set(radial.x, radial.y, radial.z);
      if (this.field) this.passOn(radial, FORGET * this.field.range);
      this.near = this.held
        .filter((h) => away(h) < this.range + (h.laid ? 0 : h.site.reach))
        .sort((a, b) => away(a) - away(b));
    }
    this.lay();
    if (heightAboveGround > this.maxAltitude || this.terrain.exaggerationUniform.value !== 1)
      return;
    this.group.visible = true;
    this.draw(eye, away, R);
  }

  /** Goes on with the site being laid, or takes up the nearest that waits. */
  private lay(): void {
    const world = this.terrain.currentWorld!;
    const open = (h: Held) => !h.laid && h.refused === null;
    const waiting = [...this.wanted.keys(), ...this.near].filter(open);
    this.stats.pending = waiting.length;
    if (!this.job && waiting.length > 0) {
      const { after } = waiting[0]!.site;
      const first = after && this.held.find((h) => open(h) && after.includes(h.site.key));
      const held = first ?? waiting[0]!;
      this.job = { held, tiles: siteTiles(held.site, world.radius), data: new Map(), steps: null };
    }
    const { job } = this;
    if (!job) return;
    for (const t of job.tiles) {
      const key = tileKeyString(t);
      if (job.data.has(key)) continue;
      const data = this.terrain.dataTile(t);
      if (data) job.data.set(key, data);
      else this.terrain.requestDataTile(t, PRIORITY);
    }
    if (job.data.size < job.tiles.length) return;
    const until = performance.now() + this.budgetMs;
    job.steps ??= job.held.site.lay(
      siteGround(
        {
          radius: world.radius,
          seed: world.seed,
          edits: world.edits ?? null,
          fineRelief: world.fineRelief ?? null,
          tile: (k) => job.data.get(tileKeyString(k)),
          towns: (at, reach) =>
            this.towns.filter((t) => at.distanceTo(t.dir) * world.radius < reach + t.radius),
          forms: world.synth.bigForms?.forms,
        },
        job.held.site,
      ),
    );
    do {
      const s = job.steps.next();
      if (!s.done) continue;
      this.job = null;
      this.take(job.held, s.value);
      return;
    } while (performance.now() < until);
  }

  private take(h: Held, got: LaidSite | string): void {
    const waited = this.wanted.get(h) ?? [];
    this.wanted.delete(h);
    this.put(h, got);
    for (const done of waited) done(got);
  }

  private put(h: Held, got: LaidSite | string): void {
    if (typeof got === 'string') {
      h.refused = got;
      this.stats.refused++;
      this.onRefused?.(h.site, got);
      return;
    }
    h.laid = got;
    this.stats.laid++;
    const edits = this.terrain.currentWorld?.edits;
    if (edits && got.operators.length > 0)
      this.terrain.refreshGround(edits.adoptSite(h.site.key, got.operators) ?? []);
    if (got.clear?.length) this.onClear?.(got.clear);
    if (got.flowers) this.onFlowers?.(h.site.key, got);
    if (got.more?.length) this.addSites(got.more);
    if (got.stones.length === 0) return;
    h.item = {
      center: new Vec3d(...got.dir),
      reach: got.radius + 20,
      solids: (put) => {
        const at = this.groundUnder(got);
        if (!at) return false;
        stoneSolids(got.stones, at, this.terrain.currentWorld!.radius, put);
        return true;
      },
    };
    this.items = [...this.items, h.item];
  }

  /** The drawn ground under a site's stones, null while any of it is loading (which is asked for). */
  private groundUnder(s: LaidSite): ((d: Readonly<Vec3d>) => number) | null {
    const onGround = s.stones.filter((x) => !x.stands);
    const ground = onGround.length > 0 ? finestGround(this.terrain)?.ground : () => 0;
    if (!ground) return null;
    const known = new Map<string, number>();
    const name = (d: Readonly<Vec3d>): string => `${d.x},${d.y},${d.z}`;
    for (const { dir } of onGround) {
      const d = new Vec3d(...dir);
      const h = ground(d);
      if (h === null) return null;
      known.set(name(d), h);
    }
    return (d) => known.get(name(d))!;
  }

  private draw(eye: Readonly<Vec3d>, away: (h: Held) => number, R: number): void {
    const version = this.terrain.currentWorld?.edits?.version ?? 0;
    this.goOn();
    for (const h of this.held) {
      if (!h.laid || h.laid.stones.length === 0) continue;
      const far = h.site.seen ?? this.stones;
      const seen = away(h) < far + h.laid.radius;
      if (!seen) {
        if (h.mesh && away(h) > 1.2 * far + h.laid.radius) this.drop(h);
        if (h.mesh) h.mesh.visible = false;
        continue;
      }
      // One site at a time is set down, and again where the ground under it is another's.
      if (!this.making && (!h.mesh || h.version !== version)) this.build(h, version, R);
      if (!h.mesh || h.version !== version) this.stats.pending++;
      if (!h.mesh) continue;
      placeCameraRelative(h.mesh, h.origin, eye);
      h.mesh.visible = true;
      this.stats.drawn++;
      this.stats.triangles += h.mesh.geometry.getAttribute('position').count / 3;
    }
  }

  private build(h: Held, version: number, R: number): void {
    const { stones, dir } = h.laid!;
    const ground = this.groundUnder(h.laid!);
    if (!ground) return;
    const feet = stones.map((s) => s.stands?.ground ?? ground(new Vec3d(...s.dir)));
    // Another site's earth moved other ground than this.
    if (h.mesh && feet.every((y, i) => Math.abs(y - h.feet[i]!) < 0.01)) {
      h.version = version;
      return;
    }
    const origin = new Vec3d(...dir).scale(R + feet[0]!);
    const { look } = h.laid!;
    const [dust, falls] = [this.dustAt(dir), this.falls(R)];
    const steps = siteGeometrySteps(stones, feet, origin, R, look, dust, falls);
    this.making = { held: h, version, feet, origin, steps };
  }

  /** Goes on with the stones being set down; the old ones stand until the new are ready. */
  private goOn(): void {
    const { making } = this;
    if (!making) return;
    const until = performance.now() + this.budgetMs;
    do {
      const s = making.steps.next();
      if (!s.done) continue;
      const { held: h, version, feet, origin } = making;
      this.drop(h);
      h.mesh = siteMesh(s.value, this.material);
      Object.assign(h, { version, feet, origin });
      this.group.add(h.mesh);
      return;
    } while (performance.now() < until);
  }

  /** How the ground lies round a stone: read for a floor every few meters, for a wall as one slope. */
  private falls(R: number): (s: SiteStone, foot: number) => (x: number, z: number) => number {
    const ground = finestGround(this.terrain)?.ground;
    return (s, foot) => {
      const f = frameOf({ ...s, lean: 0 }, foot, R);
      const read = (x: number, z: number): number => {
        const h = ground?.(f.at.clone().addScaled(f.x, x).addScaled(f.z, z).normalize()) ?? foot;
        // Where a bank or a pit begins close by, the wall's earth does not follow it down.
        return Math.min(3, Math.max(-3, h - foot));
      };
      if (s.shape !== 'floor' && s.shape !== 'basin') {
        const [a, b] = [0.45 * s.size[0], 0.5 * s.size[1] + 1];
        const along = (read(a, 0) - read(-a, 0)) / (2 * a);
        const across = (read(0, b) - read(0, -b)) / (2 * b);
        return (x, z) => along * x + across * z;
      }
      const known = new Map<number, number>();
      const at = (i: number, j: number): number => {
        const key = i * 4096 + j;
        let h = known.get(key);
        if (h === undefined) known.set(key, (h = read(i * LATTICE, j * LATTICE)));
        return h;
      };
      return (x, z) => {
        const [i, j] = [Math.floor(x / LATTICE), Math.floor(z / LATTICE)];
        const [u, v] = [x / LATTICE - i, z / LATTICE - j];
        return (
          (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
          (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
        );
      };
    };
  }

  /** What the wind carries onto a site's stones, linear: the sand of a bare land, earth under a green one. */
  private dustAt(dir: readonly [number, number, number]): [number, number, number] {
    const t = tileForDirection(new Vec3d(...dir), MAX_TILE_LEVEL);
    const data = this.terrain.dataTile(dataTileFor(t));
    if (!data) return EARTH;
    const [fx, fy] = mapSample(t, data.key, TILE_TEXELS / 2, TILE_TEXELS / 2);
    const [r, g, b] = colorFor('biome', 100, materialAt(data, fx, fy), t.level, false, 1).map(
      (c) => c ** 2.2,
    ) as [number, number, number];
    const share = r > 1.15 * g ? 0.15 : 0.6;
    return [0, 1, 2].map((c) => [r, g, b][c]! * (1 - share) + EARTH[c]! * share) as [
      number,
      number,
      number,
    ];
  }

  private drop(h: Held): void {
    if (this.making?.held === h) this.making = null;
    if (h.mesh) dropMesh(h.mesh);
    h.mesh = null;
  }

  /** Lets the stones' meshes go; what is laid stays laid. */
  dropStones(): void {
    for (const h of this.held) this.drop(h);
  }

  clear(): void {
    this.dropStones();
    this.held = [];
    this.field = null;
    this.near = [];
    this.items = [];
    this.job = null;
    this.leaveWanted();
    Object.assign(this.stats, {
      sites: 0,
      laid: 0,
      refused: 0,
      drawn: 0,
      triangles: 0,
      pending: 0,
    });
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}
