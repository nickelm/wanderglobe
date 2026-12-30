/**
 * The decks of a village on piles in the world view (P-068), or of a port's harbor (WP-2.201), and
 * the boats at them.
 *
 * A village's timberwork (`src/world/structures/piles.ts`) is three meshes, each the whole of it:
 * near the eye every plank, rail and brace, farther off without the small timbers, and from
 * `PILE_RANGES.mid` on the decks, their slopes and the piles alone. Every level has every deck and
 * every pile, so nothing floats at any distance. They dissolve into each other by the distance of
 * each pixel, as the houses' levels do, and take the houses' material.
 *
 * The boats are one more mesh, which moves up and down with the tide that is drawn.
 *
 * A settlement's own bridges (WP-2.234, `grown/bridges.ts`) are drawn in the same three meshes;
 * earthen ones (`earthBridge.ts`) in three of their own, in the earthen houses' material.
 */
import { BufferGeometry, Mesh, Sphere, Vector3, Vector4 } from 'three/webgpu';
import type { Group, MeshBasicNodeMaterial } from 'three/webgpu';
import { Vec3d } from '../../../core/vec3d';
import type { SettlementFrame } from '../../../world/settlements/frame';
import { bridgeParts } from '../../../world/settlements/grown/bridges';
import type { TownBridge } from '../../../world/settlements/grown/bridges';
import type { PileVillage } from '../../../world/settlements/grown/types';
import { pileTimbers } from '../../../world/structures/piles';
import type { PileLevel, Timber } from '../../../world/structures/piles';
import { placeCameraRelative } from '../../common/cameraRelative';
import { dropMesh } from '../../common/dropMesh';
import { CellWriter, hash01, planBasis } from '../../common/kit/cellMesh';
import type { Dress } from '../../common/kit/cellMesh';
import { SLOT_INDEX } from '../../common/kit/kitGlb';
import type { KitMesh } from '../../common/kit/kitGlb';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { castShadows, SHADOW_REACH } from '../lighting/objectShadow';
import { SURFACE_LOOK } from '../water/surface/sheetMaterial';
import { earthBridge } from './earthBridge';
import type { BridgeStretch } from './earthBridge';
import type { KitMeshState } from './kitMaterial';
import { setPacked, slotColors } from './kitProps';
import type { KitLibrary } from './kitProps';

/** The share of their distance at which the boats are drawn, as the water's surface is. */
export const AFLOAT = 1 - SURFACE_LOOK.pull;

/** Where the levels give way to each other (m from the eye), over how much, and the end of all. */
export const PILE_RANGES = {
  near: 80,
  nearFade: 14,
  mid: 380,
  midFade: 50,
  far: 12_000,
  boats: 900,
  boatFade: 120,
};

/** Weathered timber over salt water: gray planks, darker frames, and cords of tarred hemp. */
const COLORS = slotColors({ board: '#9b8b76', post: '#77675a', cloth: '#6d6149' });
/** The same over a river, browner. */
const BRIDGES = slotColors({ board: '#8f7a5c', post: '#6b543c' });
/** An earthen town's: a tone of its houses' plaster, its lanes' earth. */
const EARTHEN = slotColors({ plaster: '#966c45', earth: '#a07e56', post: '#6b4f35' });
/** Timbers written at a time: well under a millisecond. */
const PIECE = 60;
/** The levels, in the order they are built: what is seen from afar first. */
const ORDER: readonly PileLevel[] = [2, 1, 0];

/** A timber as a mesh in its own frame: x along it, y up, z to its right. */
export function timberMesh(t: Timber, level: PileLevel): KitMesh {
  return t.look === 'pile' ? pileMesh(t.half, level === 0 ? 6 : 4) : plankBox(t, level);
}

interface Lists {
  p: number[];
  n: number[];
  c: number[];
  uv: number[];
  index: number[];
}
const finish = (o: Lists, slot: number): KitMesh => ({
  position: Float32Array.from(o.p),
  normal: Float32Array.from(o.n),
  color: Float32Array.from(o.c),
  uv: Float32Array.from(o.uv),
  slot: new Uint8Array(o.p.length / 3).fill(slot),
  index: Uint32Array.from(o.index),
});

/**
 * A box with its grain laid as a carpenter would: the painted timber's boards run along u and lie
 * over each other in v, so a deck's top has u across it and a beam's faces u along them.
 */
function plankBox(t: Timber, level: PileLevel): KitMesh {
  const o: Lists = { p: [], n: [], c: [], uv: [], index: [] };
  const deck = t.look === 'deck';
  const h = t.half;
  // Not every piece begins at the same board.
  const slip = 7 * hash01(Math.round(t.x * 8), Math.round(t.y * 8), Math.round(t.z * 8));
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [1, -1]) {
      // No one sees a net's or a rail's ends, nor the underside of anything but a deck from afar.
      if (t.look === 'net' && axis === 0) continue;
      if (t.look === 'post' && axis === 1 && sign < 0) continue;
      if (level === 2 && t.look === 'post') continue;
      const u = axis === 0 ? 2 : 0;
      const v = axis === 1 ? 2 : 1;
      const base = o.p.length / 3;
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ] as const) {
        const q = [0, 0, 0];
        q[axis] = sign * h[axis]!;
        q[u] = a ? h[u]! : -h[u]!;
        q[v] = b ? h[v]! : -h[v]!;
        o.p.push(...q);
        const n = [0, 0, 0];
        n[axis] = sign;
        o.n.push(...n);
        const shade = axis === 1 && sign < 0 ? 0.5 : axis === 1 ? 1 : 0.82;
        o.c.push(shade, shade, shade);
        if (deck && axis === 1) o.uv.push(q[2]! + slip, q[0]!);
        else if (t.look === 'post' && axis !== 1) o.uv.push(q[1]!, q[u]! + slip);
        else o.uv.push(q[u]!, q[v]! + slip);
      }
      if ((axis === 2) === sign > 0)
        o.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else o.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  const slot = SLOT_INDEX[SLOTS[t.look]];
  return finish(o, slot);
}

/** A round pile of `sides`, dark at its foot; its head lies in the deck. */
function pileMesh(half: readonly [number, number, number], sides: number): KitMesh {
  const o: Lists = { p: [], n: [], c: [], uv: [], index: [] };
  const [r, h] = half;
  for (let k = 0; k <= sides; k++) {
    const a = (k / sides) * 2 * Math.PI;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (const end of [-1, 1]) {
      o.p.push(r * c, end * h, -r * s);
      o.n.push(c, 0, -s);
      const shade = end < 0 ? 0.35 : 0.9;
      o.c.push(shade, shade, shade);
      // The grain runs up it.
      o.uv.push(end * h, a * r);
    }
    if (k === sides) break;
    const b = 2 * k;
    o.index.push(b, b + 2, b + 3, b, b + 3, b + 1);
  }
  return finish(o, SLOT_INDEX.post);
}

const SLOTS = {
  deck: 'board',
  net: 'cloth',
  beam: 'post',
  post: 'post',
  pile: 'post',
} as const satisfies Record<Timber['look'], string>;

type Piece = { part: Timber; colors: Dress['colors'] } | { stretch: BridgeStretch };

interface Job {
  writer: CellWriter;
  left: Iterator<Piece>;
}

/** One settlement's decks, bridges and boats. */
export class PileWorks {
  private readonly meshes: (Mesh | null)[] = [null, null, null];
  private readonly bands = ORDER.map(() => new Vector4());
  private job: Job | null = null;
  private boats: Mesh | null = null;
  private readonly boatBand = new Vector4(
    -2,
    -1,
    PILE_RANGES.boats - PILE_RANGES.boatFade,
    PILE_RANGES.boats,
  );
  /** The kit the boats were made of. */
  private kitVersion = -1;
  private readonly up: Vec3d;

  constructor(
    private readonly work: PileVillage | null,
    private readonly frame: SettlementFrame,
    private readonly origin: Vec3d,
    private readonly material: MeshBasicNodeMaterial,
    private readonly group: Group,
    private readonly kit: KitLibrary,
    private readonly bridges: readonly TownBridge[] = [],
    /** The settlement's dust, where `material` is an earthen one: then all its bridges are. */
    private readonly dust: Vector3 | null = null,
  ) {
    this.up = origin.clone().normalize();
  }

  /** Whether everything the kit allows is built. */
  get built(): boolean {
    return this.meshes.every((m) => m !== null) && this.kitVersion === this.kit.version;
  }

  /** Whether the village's decks are drawn at any distance. */
  get stands(): boolean {
    return this.meshes[2] !== null;
  }

  private *parts(level: PileLevel): Generator<Piece> {
    if (this.work) for (const part of pileTimbers(this.work, level)) yield { part, colors: COLORS };
    for (const b of this.bridges)
      if (this.dust) for (const stretch of earthBridge(b, level)) yield { stretch };
      else for (const part of bridgeParts(b, level)) yield { part, colors: BRIDGES };
  }

  /** Builds the next piece; false once nothing is left to build. */
  step(): boolean {
    const level = ORDER.find((l) => !this.meshes[l]);
    if (level === undefined) {
      if (this.kitVersion === this.kit.version) return false;
      this.moorBoats();
      return true;
    }
    const job = (this.job ??= {
      writer: new CellWriter(this.dust !== null),
      left: this.parts(level),
    });
    const at = [this.origin.x, this.origin.y, this.origin.z] as const;
    for (let k = 0; k < PIECE; k++) {
      const next = job.left.next();
      if (!next.done) {
        if ('stretch' in next.value) {
          const { mesh, x, y, z, angle } = next.value.stretch;
          const house = planBasis(this.frame, x, y, z, angle, at);
          const own = hash01(Math.round(this.bridges[0]!.x0 * 4));
          const earth = { house, seed: own, neglect: 0.5 };
          job.writer.add(mesh, house, { colors: EARTHEN, lit: 0, seed: 0, earth });
          // A stretch is worth a good many timbers.
          return true;
        }
        const { part: t, colors } = next.value;
        const seed = Math.floor(256 * hash01(Math.round(t.x * 4), Math.round(t.y * 4)));
        const dress: Dress = { colors, lit: 0, seed, moss: t.look === 'pile' ? 0.5 : 0.12 };
        const basis = planBasis(this.frame, t.x, t.y, t.z, t.angle, at);
        job.writer.add(timberMesh(t, level), basis, dress, [1, 1, 1], t.grade);
        continue;
      }
      this.job = null;
      const mesh = this.mesh(job.writer, `grown:decks:${level}`, this.bands[level]!);
      // As the houses' levels: the finer first, so that its depth hides what the coarser discards.
      mesh.renderOrder = level;
      // The middle level casts for the near one: its rails, without the small timbers.
      if (level === 1) castShadows(mesh, 'buildings');
      this.meshes[level] = mesh;
      return true;
    }
    return true;
  }

  private mesh(w: CellWriter, name: string, band: Vector4): Mesh {
    const packed = w.finish();
    const geometry = new BufferGeometry();
    setPacked(geometry, {
      attributes: [
        { name: 'position', array: packed.position },
        { name: 'kitNormal', array: packed.kitNormal },
        { name: 'kitColor', array: packed.kitColor },
        { name: 'kitUv', array: packed.kitUv },
        { name: 'kitId', array: packed.kitId },
        ...(packed.kitEarth && packed.kitWear
          ? [
              { name: 'kitEarth', array: packed.kitEarth },
              { name: 'kitWear', array: packed.kitWear },
            ]
          : []),
      ],
      index: packed.index,
    });
    const b = w.bounds;
    const c = new Vector3((b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2);
    geometry.boundingSphere = new Sphere(c, c.distanceTo(new Vector3(b[3], b[4], b[5])));
    const mesh = new Mesh(geometry, this.material);
    mesh.name = name;
    mesh.visible = false;
    mesh.userData.kit = {
      band,
      level: 0,
      ...(this.dust && { dust: this.dust }),
    } satisfies KitMeshState;
    this.group.add(mesh);
    return mesh;
  }

  /** The boats at mean water, of the kit's part where it is loaded. */
  private moorBoats(): void {
    this.kitVersion = this.kit.version;
    if (this.boats) dropMesh(this.boats);
    this.boats = null;
    const w = new CellWriter();
    const at = [this.origin.x, this.origin.y, this.origin.z] as const;
    for (const p of this.work?.boats ?? []) {
      const part = this.kit.mesh(p.part, 0);
      if (!part) continue;
      const dress: Dress = { colors: BOATS[p.seed % BOATS.length]!, lit: 0, seed: p.seed };
      const basis = planBasis(this.frame, p.x, p.y, p.z, p.angle, at);
      const size = [p.scale, p.scale, p.scale] as const;
      w.add(part, basis, dress, size);
      w.add(BOTTOM_BOARDS, basis, dress, size);
      if (p.scale >= RIG.from) for (const m of RIG.parts) w.add(m, basis, dress);
    }
    if (w.indices > 0) this.boats = this.mesh(w, 'grown:boats', this.boatBand);
  }

  /**
   * Places what is built for a frame seen from `eye`, `d` m from the village at its nearest, with
   * the tide at `tide` (−1 to 1); a coarse level stays until the finer one stands.
   */
  place(eye: Readonly<Vec3d>, d: number, tide: number): void {
    const { near, nearFade, mid, midFade, far, boats } = PILE_RANGES;
    const n = this.meshes[0] ? near : -1;
    const m = this.meshes[1] ? mid : -1;
    this.bands[0]!.set(-2, -1, near - nearFade, near);
    this.bands[1]!.set(n < 0 ? -2 : n - nearFade, n, mid - midFade, mid);
    this.bands[2]!.set(m < 0 ? -2 : m - midFade, m, far * 0.9, far);
    this.meshes.forEach((mesh, level) => {
      if (!mesh) return;
      placeCameraRelative(mesh, this.origin, eye);
      mesh.visible = d < this.bands[level]!.w;
    });
    if (!this.boats || !this.work) return;
    const { highWater, lowWater, rest = lowWater } = this.work;
    const mean = (highWater + lowWater) / 2;
    const water = Math.max(rest, mean + tide * (highWater - mean));
    const afloat = this.origin.clone().addScaled(this.up, water);
    placeCameraRelative(this.boats, afloat, eye);
    // The water's surface is drawn a share of its distance nearer to the eye, which from high up
    // would put it over the bottom boards. The boats come as much nearer, and so much smaller: they
    // keep their place in the picture.
    this.boats.position.multiplyScalar(AFLOAT);
    this.boats.scale.setScalar(AFLOAT);
    this.boats.visible = d < boats;
  }

  /** What the last frame drew of it, in view and in the shadow pass. */
  count(
    eye: Readonly<Vec3d>,
    view: CullView | null,
  ): { draws: number; triangles: number; shadow: number } {
    const out = { draws: 0, triangles: 0, shadow: 0 };
    const c = new Vec3d();
    for (const mesh of [...this.meshes, this.boats]) {
      const sphere = mesh?.geometry.boundingSphere;
      if (!mesh || !sphere) continue;
      c.set(
        this.origin.x + sphere.center.x,
        this.origin.y + sphere.center.y,
        this.origin.z + sphere.center.z,
      );
      const triangles = mesh.geometry.index!.count / 3;
      if (mesh.castShadow && c.distanceTo(eye) - sphere.radius < SHADOW_REACH * 1.4)
        out.shadow += triangles;
      if (!mesh.visible || (view && sphereOutsideView(c, sphere.radius, view))) continue;
      out.draws++;
      out.triangles += triangles;
    }
    return out;
  }

  dispose(): void {
    for (const m of [...this.meshes, this.boats]) if (m) dropMesh(m);
    this.meshes.fill(null);
    this.boats = null;
    this.job = null;
    this.kitVersion = -1;
  }
}

/**
 * A rowing boat's bottom boards, a hand over the water it draws: the sea is one surface that runs on
 * through the hull, and these keep it out of sight. Half widths along the kit's `rowboat` (m).
 */
const BOTTOM_BOARDS: KitMesh = (() => {
  const outline = [
    [-1.92, 0.26],
    [-1.4, 0.41],
    [-0.5, 0.55],
    [0.05, 0.6],
    [0.7, 0.46],
    [1.3, 0.3],
    [1.9, 0.05],
  ] as const;
  const o: Lists = { p: [], n: [], c: [], uv: [], index: [] };
  outline.forEach(([z, half], k) => {
    for (const side of [-1, 1]) {
      o.p.push(side * half, 0.32, z);
      o.n.push(0, 1, 0);
      o.c.push(0.72, 0.72, 0.72);
      o.uv.push(z, side * half);
    }
    const b = 2 * k;
    if (k + 1 < outline.length) o.index.push(b, b + 2, b + 3, b, b + 3, b + 1);
  });
  return finish(o, SLOT_INDEX.board);
})();

/** A mesh moved in its own frame. */
function moved(m: KitMesh, x: number, y: number, z: number, along = false): KitMesh {
  const position = m.position.slice();
  const normal = m.normal.slice();
  for (let i = 0; i < position.length; i += 3) {
    // A boom's timber runs along x; the boat lies along z.
    if (along) for (const a of [position, normal]) [a[i], a[i + 2]] = [-a[i + 2]!, a[i]!];
    position[i]! += x;
    position[i + 1]! += y;
    position[i + 2]! += z;
  }
  return { ...m, position, normal };
}

/** A fishing boat's mast, its yard lowered along it with the sail furled on it (m, at full size). */
const RIG = (() => {
  const timber = { x: 0, y: 0, z: 0, angle: 0, grade: 0 };
  const spar = plankBox({ ...timber, look: 'post', half: [2, 0.05, 0.05] }, 0);
  const sail = plankBox({ ...timber, look: 'net', half: [1.75, 0.13, 0.14] }, 0);
  return {
    /** Boats of this scale and more carry it. */
    from: 1.6,
    parts: [
      moved(pileMesh([0.075, 2.3, 0.075], 6), 0, 2.6, 0.9),
      moved(spar, 0, 1.75, -0.4, true),
      moved(sail, 0, 1.9, -0.4, true),
    ],
  };
})();

/** The boats' paint: tarred, and one or two the owner was proud of. */
const BOATS = ['#5b4a3a', '#6e5a45', '#4f5d57', '#7a4a3a'].map((board) =>
  slotColors({ board, post: '#4a3d31', paint: board, cloth: '#a59a80' }),
);
