/**
 * The grass carpet's field as it was before the patch kept its nodes in place (the field of
 * `grassLayer.ts` up to 2027-01-01): `shiftField`, `requeue`, `mow`, `computeNodes` and `upload`
 * as they stood, with the part of `update` that drove them, and nothing of the meshes, the
 * materials or the roots' pass. Kept for the tests alone: `grassField.test.ts` and
 * `grassLayerField.test.ts` hold the field of today to what this one gives, node for node.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { MAX_TILE_LEVEL, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { dataTileFor, lakeSampler } from '../src/render/common/terrain/tileMesh';
import { TOWN_GREEN, TOWN_PARK } from '../src/render/world/city/cityLayer';
import { riverGap, riverStretches } from '../src/render/world/forest/forestLayer';
import type { RiverStretch } from '../src/render/world/forest/forestLayer';
import { carpetRiverMask, mowNext, uploadDue } from '../src/render/world/ground/grassLayer';
import { CARPET_WATER, groundFacts, ROOT_INPUTS } from '../src/render/world/ground/groundRoots';
import { coverClass } from '../src/render/world/infra/roadProfile';
import type { CoverClass } from '../src/render/world/infra/roadProfile';
import type { InfraScene } from '../src/render/world/infra/infraScene';
import { wrapWave } from '../src/render/world/terrain/snowDepth';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';

const RIVER_TILE_LEVEL = 9;
const FIELD_CELL = 1;
const FIELD_STEP = 4;
export const OLD_FIELD_BUDGET_MS = 2;
const FIELD_REFRESH = 6;
const FIELD_MAX = 2 * 62 + 1;
const NODES = FIELD_MAX * FIELD_MAX;

/** A node's state: not yet computed (no grass), computed, or waiting for its data tile. */
const DONE = 1;
const MISSING = 2;

/** The field's per-node inputs, four floats each, as the compute pass reads them. */
const INPUTS = ROOT_INPUTS;
type InputName = (typeof INPUTS)[number];

/** The field round the eye: nodes on the cube face's 1 m lattice. */
export interface OldField {
  face: CubeFace;
  /** Lattice index of node (0, 0) and nodes across. */
  i0: number;
  j0: number;
  n: number;
  /** Nodes per unit of the face's uv. */
  scale: number;
  /** The ground point the positions are relative to. */
  anchor: Vec3d;
  /**
   * Per node, four floats each: position relative to the anchor and raw height; up and the
   * grass the ground's look does not decide (0..1); the biome's color (linear) and the forest's
   * density; aridity, glaciation, farmable and habitability; the slope (m per m) and 1 on a
   * town's green, 2 on a park; the position modulo the wave period and the steepness's change per meter
   * there (for the covers' edges, as the terrain's derivatives give them).
   */
  data: Record<InputName, Float32Array>;
  /** Per node: PENDING, DONE or MISSING. */
  state: Uint8Array;
  /** Nodes to compute, nearest the center first, and the next to take. */
  queue: Int32Array;
  next: number;
  /** The next node to mow after a change (`mowNext`); n² when there is nothing to mow. */
  mown: number;
}

export class OldGrassField {
  field: OldField | null = null;
  infra: InfraScene | null = null;
  townGrass:
    ((center: Readonly<Vec3d>, reach: number) => ((d: Readonly<Vec3d>) => number) | null) | null =
    null;
  /** Whether the periodic refresh of the whole patch runs (every 6 s of `dt`). */
  periodic = true;
  readonly stats = { pending: 0, uploads: 0, shifts: 0, cells: 0, bytes: 0 };
  /** The inputs as the GPU's buffers held them, and the patch's size there. */
  readonly gpu = {
    inputs: Object.fromEntries(INPUTS.map((k) => [k, new Float32Array(NODES * 4)])) as Record<
      InputName,
      Float32Array
    >,
    n: 0,
    anchor: null as Vec3d | null,
  };
  private testers: {
    clear: ((d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean) | null;
    town: ((d: Readonly<Vec3d>) => number) | null;
  } | null = null;
  private refreshIn = FIELD_REFRESH;
  private startOver = false;
  private missingIn = 0;
  private dirty = false;
  private sinceUpload = 0;

  constructor(private readonly terrain: TerrainRenderer) {}

  /** The field's part of the layer's `update`, round `ground` with the treatment's `reach`. */
  update(ground: Vec3d, reach: number, R: number, dt: number): void {
    const f0 = performance.now();

    // The field: shift it when the eye has moved, then compute its nodes within the budget.
    // The water rules switched (D-357, D-358): the field afresh.
    const fresh = !this.field;
    const shifted = fresh || this.field!.anchor.distanceTo(ground) > FIELD_STEP;
    if (shifted) {
      this.field = this.shiftField(fresh ? null : this.field, ground, reach, R);
      this.dirty = true;
      this.stats.shifts++;
    }
    const f = this.field!;
    this.refreshIn -= dt;
    this.missingIn -= dt;
    if (!this.periodic && !this.startOver) this.refreshIn = FIELD_REFRESH;
    if (this.refreshIn <= 0) {
      // Towns planned and data tiles arrived since: the whole patch again, in the background.
      this.refreshIn = FIELD_REFRESH;
      const changed = this.startOver;
      if (changed) f.next = f.queue.length;
      this.startOver = false;
      this.requeue(f, () => true);
      if (changed) f.mown = 0;
    } else if (this.missingIn <= 0 && f.next >= f.queue.length) {
      this.missingIn = 0.5;
      this.requeue(f, (k) => f.state[k] === MISSING);
    }
    // A field with nothing computed yet (the first frame, a jump) is computed whole: it would
    // otherwise grow from the center over a few frames.
    const all = fresh;
    this.mow(f, f0);
    this.computeNodes(f, R, all ? Infinity : OLD_FIELD_BUDGET_MS, f0);
    this.stats.pending = f.queue.length - f.next;
    this.sinceUpload++;
    if (
      uploadDue({
        dirty: this.dirty,
        shifted,
        done: f.next >= f.queue.length,
        sinceUpload: this.sinceUpload,
      })
    ) {
      this.upload(f);
    }
  }

  /** The ground or what stands on it has changed: the patch is computed again, in the background. */
  refresh(): void {
    this.refreshIn = 0;
    this.startOver = true;
  }

  /**
   * The field round `ground`: a new patch whose nodes take what `old` holds at the same lattice
   * points (positions moved to the new anchor) and queue the rest, nearest the center first.
   */
  private shiftField(old: OldField | null, ground: Vec3d, reach: number, R: number): OldField {
    const up0 = ground.clone().normalize();
    const uv = directionToCubeFace(up0);
    const scale = ((Math.PI / 2) * R) / FIELD_CELL;
    const n = Math.min(FIELD_MAX, 2 * Math.ceil(reach / FIELD_CELL) + 1);
    const i0 = Math.floor(uv.u * scale) - (n >> 1);
    const j0 = Math.floor(uv.v * scale) - (n >> 1);
    const data = Object.fromEntries(INPUTS.map((k) => [k, new Float32Array(n * n * 4)])) as Record<
      InputName,
      Float32Array
    >;
    const state = new Uint8Array(n * n);
    const anchor = ground.clone();
    const keep = old && old.face === uv.face && old.n === n ? old : null;
    const dx = keep ? keep.anchor.x - anchor.x : 0;
    const dy = keep ? keep.anchor.y - anchor.y : 0;
    const dz = keep ? keep.anchor.z - anchor.z : 0;
    const todo: number[] = [];
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const k = b * n + a;
        const oa = keep ? a + i0 - keep.i0 : -1;
        const ob = keep ? b + j0 - keep.j0 : -1;
        if (keep && oa >= 0 && ob >= 0 && oa < n && ob < n && keep.state[ob * n + oa] === DONE) {
          const o = ob * n + oa;
          for (const name of INPUTS)
            data[name].set(keep.data[name].subarray(o * 4, o * 4 + 4), k * 4);
          data.pos[k * 4] = data.pos[k * 4]! + dx;
          data.pos[k * 4 + 1] = data.pos[k * 4 + 1]! + dy;
          data.pos[k * 4 + 2] = data.pos[k * 4 + 2]! + dz;
          state[k] = DONE;
        } else todo.push(k);
      }
    const c = n >> 1;
    todo.sort((p, q) => {
      const ax = (p % n) - c;
      const ay = Math.floor(p / n) - c;
      const bx = (q % n) - c;
      const by = Math.floor(q / n) - c;
      return ax * ax + ay * ay - (bx * bx + by * by);
    });
    // The testers for the patch: roads and paving, a town's plan.
    this.testers = {
      clear: this.infra?.clearTester(up0, reach, true) ?? null,
      town: this.townGrass?.(up0, reach) ?? null,
    };
    return {
      face: uv.face,
      i0,
      j0,
      n,
      scale,
      anchor,
      data,
      state,
      queue: Int32Array.from(todo),
      next: 0,
      // A shift while mowing: the rows not reached yet are somewhere else in the new patch.
      mown: keep && keep.mown < n * n ? 0 : n * n,
    };
  }

  /** Queues the nodes `which` picks again, nearest the center first (their values stay). */
  private requeue(f: OldField, which: (k: number) => boolean): void {
    const rest = Array.from(f.queue.subarray(f.next));
    const c = f.n >> 1;
    const more: number[] = [];
    for (let k = 0; k < f.n * f.n; k++) if (which(k)) more.push(k);
    more.sort((p, q) => {
      const ax = (p % f.n) - c;
      const ay = Math.floor(p / f.n) - c;
      const bx = (q % f.n) - c;
      const by = Math.floor(q / f.n) - c;
      return ax * ax + ay * ay - (bx * bx + by * by);
    });
    const set = new Set(rest);
    f.queue = Int32Array.from([...rest, ...more.filter((k) => !set.has(k))]);
    f.next = 0;
    // Fresh testers: towns planned since the patch was made.
    const up0 = f.anchor.clone().normalize();
    const reach = (f.n >> 1) * FIELD_CELL;
    this.testers = {
      clear: this.infra?.clearTester(up0, reach, true) ?? null,
      town: this.townGrass?.(up0, reach) ?? null,
    };
  }

  /** Takes the grass off streets, houses and paving planned since the patch was made. */
  private mow(f: OldField, start: number): void {
    const nodes = f.n * f.n;
    if (f.mown >= nodes) return;
    const town = this.testers?.town;
    const clear = this.testers?.clear;
    const { up } = f.data;
    const d = new Vec3d();
    const tuft = coverClass('cover-tuft');
    f.mown = mowNext(
      f.mown,
      nodes,
      (k) => f.state[k] === DONE && up[k * 4 + 3]! > 0,
      (k) => {
        d.set(up[k * 4]!, up[k * 4 + 1]!, up[k * 4 + 2]!);
        return town?.(d) === 0 || (clear?.(d, 0.5, tuft) ?? false);
      },
      (k) => {
        up[k * 4 + 3] = 0;
        this.dirty = true;
      },
      () => performance.now() - start > OLD_FIELD_BUDGET_MS,
    );
  }

  /** Computes queued nodes until `budget` ms have passed since `start`. */
  private computeNodes(f: OldField, R: number, budget: number, start: number): void {
    const opts = this.terrain.meshOptions()!;
    const exaggeration = this.terrain.exaggerationUniform.value || 1;
    const tiles = new Map<
      number,
      {
        t: TileKey;
        data: TileData;
        lake: (sx: number, sy: number) => number;
        grade: ((d: Readonly<Vec3d>, h: number) => number) | null;
      }
    >();
    // River stretches by level-9 tile, to keep the carpet out of their water (D-357).
    const world = this.terrain.currentWorld;
    const rivers = new Map<number, readonly RiverStretch[]>();
    const riversAt = (dir: Readonly<Vec3d>): readonly RiverStretch[] => {
      if (!world?.rivers) return [];
      const rk = tileForDirection(dir, RIVER_TILE_LEVEL);
      const rid = (rk.face * 1024 + rk.x) * 1024 + rk.y;
      let list = rivers.get(rid);
      if (!list) rivers.set(rid, (list = riverStretches(world.rivers, rk, R)));
      return list;
    };
    const d = new Vec3d();
    const tuft = coverClass('cover-tuft');
    let count = 0;
    while (f.next < f.queue.length) {
      // The clock every 16 nodes.
      if ((count++ & 15) === 0 && performance.now() - start > budget) break;
      const k = f.queue[f.next++]!;
      const a = k % f.n;
      const b = Math.floor(k / f.n);
      cubeFaceUvToDirection(f.face as CubeFace, (f.i0 + a) / f.scale, (f.j0 + b) / f.scale, d);
      this.dirty = true;
      const { pos, up, slope, wrapped } = f.data;
      const h = this.terrain.displaySurfaceAt(d, true, true) ?? 0;
      const r = R + h;
      const px = d.x * r;
      const py = d.y * r;
      const pz = d.z * r;
      pos.set([px - f.anchor.x, py - f.anchor.y, pz - f.anchor.z, h / exaggeration], k * 4);
      up.set([d.x, d.y, d.z, 0], k * 4);
      wrapped.set([wrapWave(px), wrapWave(py), wrapWave(pz), 0], k * 4);
      slope.set([0, 0, 0, 0], k * 4);
      // The ground's facts at the node, as the finest tiles' vertices take them.
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const dk = dataTileFor(t);
      const id = ((dk.face * 32 + dk.level) * 4096 + dk.x) * 4096 + dk.y;
      let tile = tiles.get(id);
      if (!tile) {
        const data = this.terrain.dataTile(dk);
        if (data)
          tiles.set(
            id,
            (tile = {
              t: dk,
              data,
              lake: lakeSampler(dk, data),
              grade: opts.edits?.forTile(t) ?? null,
            }),
          );
        else this.terrain.requestDataTile(dk, 1);
      }
      if (!tile) {
        f.state[k] = MISSING;
        continue;
      }
      f.state[k] = DONE;
      if (h <= 0.05) continue;
      const hab = this.infra
        ? habitabilityAt(this.infra.habitability, this.infra.habitabilityResolution, d)
        : 0;
      const { fx, fy, fan } = groundFacts(
        d,
        h,
        { t, dk: tile.t, data: tile.data, grade: tile.grade },
        opts,
        R,
        hab,
        f.data,
        k,
      );
      // What keeps grass off whatever the ground's look: water, roads and paving, a town's
      // streets and buildings; a town's greens and parks grow it whatever the cell's forest or
      // fields, in the green the ground draws there (cityGround.ts).
      // Bare rubble grows none either (a talus fan).
      let g = 1 - fan;
      const tw = this.testers?.town ? this.testers.town(d) : 1;
      if (tw >= TOWN_GREEN) slope[k * 4 + 3] = tw >= TOWN_PARK ? 2 : 1;
      else g *= tw;
      const level = tile.lake(fx, fy);
      if (level > NO_LAKE / 2 && level > h - 0.1) g = 0;
      // A river's water and a short bank (D-357): none in the channel, thin at its edge.
      if (g > 0 && CARPET_WATER.rivers)
        g *= carpetRiverMask(riverGap(riversAt(d), d, R, h / exaggeration));
      if (g > 0 && this.testers?.clear?.(d, 0.5, tuft)) g = 0;
      up[k * 4 + 3] = g;
    }
  }

  /** The steepness's change, then every input to the GPU. */
  private upload(f: OldField): void {
    const n = f.n;
    const { pos, up, slope } = f.data;
    // The steepness's change per meter, over two nodes each way, for the rock's and the snow's
    // ring of scree and thin snow (the terrain's fragments take it from their derivatives).
    const { wrapped } = f.data;
    const steep = (k: number) => Math.hypot(slope[k * 4]!, slope[k * 4 + 1]!, slope[k * 4 + 2]!);
    const dist = (p: number, q: number) =>
      Math.max(
        Math.hypot(
          pos[p * 4]! - pos[q * 4]!,
          pos[p * 4 + 1]! - pos[q * 4 + 1]!,
          pos[p * 4 + 2]! - pos[q * 4 + 2]!,
        ),
        1e-3,
      );
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const k = b * n + a;
        const a0 = Math.max(0, a - 2);
        const a1 = Math.min(n - 1, a + 2);
        const b0 = Math.max(0, b - 2);
        const b1 = Math.min(n - 1, b + 2);
        const p0 = b * n + a0;
        const p1 = b * n + a1;
        const q0 = b0 * n + a;
        const q1 = b1 * n + a;
        const cu = a1 > a0 ? Math.abs(steep(p1) - steep(p0)) / dist(p1, p0) : 0;
        const cv = b1 > b0 ? Math.abs(steep(q1) - steep(q0)) / dist(q1, q0) : 0;
        wrapped[k * 4 + 3] = Math.hypot(cu, cv);
      }
    // Nodes not computed yet grow nothing.
    for (let k = 0; k < n * n; k++) if (f.state[k] !== DONE) up[k * 4 + 3] = 0;
    for (const name of INPUTS) this.gpu.inputs[name].set(f.data[name]);
    this.gpu.n = n;
    this.gpu.anchor = f.anchor.clone();
    this.stats.uploads++;
    this.stats.cells = INPUTS.length * n * n;
    this.stats.bytes = this.stats.cells * 16;
    this.dirty = false;
    this.sinceUpload = 0;
  }
}
