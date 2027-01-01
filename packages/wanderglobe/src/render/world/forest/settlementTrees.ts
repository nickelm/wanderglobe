/**
 * The trees people planted, drawn as the forest's grown ones (WP-2.294): every `tree:<species>` of a
 * settlement's plan whose species the trees' file holds, and the crowns a plan gives as masses of
 * leaves. The plan is not touched: a tree stands where it stood, in the shape and size that
 * `plantedTree` finds for its scale (`src/world/placement/crowns.ts`).
 *
 * - **Near and middle** they join the forest's own trees (`GrownForest.planted`): the same meshes, sorted
 *   together, with the same hand-over and shadows. A shape the wood shows anyway costs no draw more.
 * - **Far** they are quads of the forest's impostors, every settlement's in one draw, filled again when
 *   the eye has moved `FAR.step` m, a plan came or went, or a day of the season passed.
 * - **Masses** have three forms of their own (`leafMass.ts`), a draw each, in one material a kind.
 * - **The year** is the forest's, by the same temperatures. Where midsummer is colder than a leafy tree
 *   bears, a planted one follows its own summer (`LandShading.plantedTemperature`), as the orchards
 *   and the older trees do; the shader is not asked, the tree's height over the sea says it (`warmed`).
 * - **Without the grown trees** (`?trees=simple`, a phone, a file that failed) `ready` is false and the
 *   settlement layer draws its older ones. Masses are drawn all the same: they have no older form, and
 *   need the painted leaves alone.
 *
 * Nothing here runs over the trees of a settlement each frame.
 */
import {
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  BufferAttribute,
  Mesh,
  Vector4,
} from 'three/webgpu';
import type { BufferGeometry, MeshBasicNodeMaterial, Node } from 'three/webgpu';
import { float, smoothstep, uniform } from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { earthElevation, heightAtEarthElevation, LAPSE_RATE } from '../../../world/climate';
import { grownKind, plantedTree } from '../../../world/placement/crowns';
import type { LeafKind, LeafMass } from '../../../world/placement/crowns';
import { INSTANCE_FLOATS } from '../../../world/placement/trees';
import type { TreeKind } from '../../../world/placement/trees';
import { TREE_HEIGHT } from '../../../world/placement/trees';
import type { SettlementFrame } from '../../../world/settlements/frame';
import type { Prop } from '../../../world/settlements/grown/types';
import { placeCameraRelative } from '../../common/cameraRelative';
import type { ClimateTexture } from '../../common/climateTexture';
import { dropMesh } from '../../common/dropMesh';
import { hash01, planPoint } from '../../common/kit/cellMesh';
import { WARMEST_PHASE } from '../../common/seasons';
import { castShadows } from '../lighting/objectShadow';
import type { PlanetLighting } from '../lighting/planetLighting';
import { PLANTED_SUMMER } from '../terrain/landShading';
import type { LandShading } from '../terrain/landShading';
import { LEAFLESS_JITTER, LEAFLESS_T } from './foliage';
import { GROWN_IMPOSTORS, GROWN_TIERS } from './grownForest';
import type { CloseTrees, GrownForest } from './grownForest';
import {
  GROWN_KINDS,
  grownGeometry,
  grownMesh,
  grownTreeMaterial,
  paintLeaves,
  treeWind,
} from './grownTree';
import type { GrownTreeMaterial } from './grownTree';
import { impostorMaterial } from './impostorMaterial';
import type { ImpostorStyle } from './impostorMaterial';
import { crownsOf, footOf, massForm } from './leafMass';

type F = Node<'float'>;

/** What is asked of the forest layer. */
export interface GrownWoods {
  readonly grown: GrownForest | null;
  readonly tiers: ImpostorStyle;
  readonly enabled: boolean;
}

/** When the far quads are filled again: the eye's way (m); and the lists' squares (m). */
const FAR = { step: 120, cell: 128 } as const;
/**
 * The masses' forms: where the near one gives way to the middle and that to the far one, each over its
 * `fade` (m). The far one goes where the forest's impostors do.
 */
export const MASS_TIERS = {
  near: GROWN_TIERS.near,
  nearFade: GROWN_TIERS.fade,
  middle: 130,
  middleFade: 24,
} as const;
/** The kind of `GROWN_KINDS` whose leaves, greens and fall a mass has. */
const LEAVES: Readonly<Record<LeafKind, string>> = {
  leafy: 'broadleaf',
  needle: 'fir',
  birch: 'birch',
};

/** One kind's trees in one square of one plan, as the forest's lists are. */
interface PlantedList extends CloseTrees {
  /** How far from `origin` its trees stand (m). */
  reach: number;
}

interface Crown {
  crown: LeafMass[];
  origin: Vec3d;
  up: [number, number, number];
  raw: number;
  turn: number;
  reach: number;
  meshes: (Mesh | null)[];
}

interface PlantedPlan {
  frame: SettlementFrame;
  trees: readonly Prop[];
  /** Made when the shapes are known. */
  lists: PlantedList[] | null;
  crowns: Crown[];
}

/**
 * The height over the sea at which a planted tree at `height` is given to the shaders, so that the
 * temperature there is the one its leaves follow: its own where midsummer is warm enough, a lower one
 * in a colder land. `climate` is a texel: sea-level mean (°C), half-range (K), moisture, valley floor.
 */
export function warmed(height: number, climate: ArrayLike<number>, reliefScale: number): number {
  const [sea, half, , floor] = [climate[0]!, climate[1]!, climate[2]!, climate[3]!];
  const own = earthElevation(height, floor, reliefScale);
  const lacks = PLANTED_SUMMER - (sea - own * LAPSE_RATE + half);
  if (lacks <= 0) return Math.max(0, height);
  return heightAtEarthElevation(Math.max(0, own - lacks / LAPSE_RATE), floor, reliefScale);
}

export class SettlementTrees {
  readonly group = new Group();
  readonly stats = { trees: 0, far: 0, draws: 0, triangles: 0, shadowDraws: 0, shadowTriangles: 0 };
  private readonly plans = new Map<number, PlantedPlan>();
  private grown: GrownForest | null = null;
  private visible = false;
  private material: MeshBasicNodeMaterial | null = null;
  private far: Mesh<InstancedBufferGeometry> | null = null;
  private filledAt: Vec3d | null = null;
  private readonly origin = new Vec3d();
  private season: [number, number] = [NaN, NaN];
  private readonly leaves = new Map<LeafKind, GrownTreeMaterial>();
  private readonly wind = treeWind();
  /** Whether the leaves are painted, which the first mass asks for. */
  private painted: 'no' | 'asked' | 'yes' = 'no';

  constructor(
    private readonly woods: GrownWoods,
    private readonly lighting: PlanetLighting,
    private readonly climate: ClimateTexture,
    private readonly land: LandShading,
    private readonly multisampled: () => boolean,
  ) {
    this.group.name = 'settlement trees';
  }

  /** Whether planted trees are drawn here: the grown ones are made, their impostors too, and shown. */
  get ready(): boolean {
    const g = this.woods.grown;
    return this.woods.enabled && g !== null && !g.baker.failed && g.baker.left === 0;
  }

  /** Whether a part of a plan is drawn here. */
  draws(part: string): boolean {
    const kind = this.ready ? grownKind(part) : null;
    return kind !== null && this.woods.grown!.has(kind);
  }

  setPlan(
    index: number,
    frame: SettlementFrame,
    trees: readonly Prop[],
    masses: readonly LeafMass[] = [],
  ): void {
    this.removePlan(index);
    if (trees.length + masses.length === 0) return;
    const crowns = crownsOf(masses).map((crown): Crown => {
      const foot = footOf(crown);
      const [x, y, z] = planPoint(frame, foot.x, foot.y, foot.z);
      return {
        crown,
        origin: new Vec3d(x, y, z),
        up: frame.toSphere(foot.x, foot.y) as [number, number, number],
        raw: foot.z,
        turn: hash01(crown[0]!.seed, 17) * 2 * Math.PI,
        reach: foot.reach,
        meshes: [null, null, null],
      };
    });
    this.plans.set(index, { frame, trees, lists: null, crowns });
    this.changed();
  }

  removePlan(index: number): void {
    const p = this.plans.get(index);
    if (!p) return;
    for (const c of p.crowns) for (const m of c.meshes) if (m) dropMesh(m);
    this.plans.delete(index);
    this.changed();
  }

  private changed(): void {
    this.filledAt = null;
    this.grown?.changed();
  }

  /** The lists with trees within `range` m of the eye, for `GrownForest.gather`. */
  *close(eye: Readonly<Vec3d>, range: number): Generator<CloseTrees> {
    if (!this.visible) return;
    for (const p of this.plans.values())
      for (const list of this.listsOf(p))
        if (list.origin.distanceTo(eye) - list.reach < range) yield list;
  }

  private listsOf(p: PlantedPlan): PlantedList[] {
    return (p.lists ??= this.makeLists(p));
  }

  private makeLists(p: PlantedPlan): PlantedList[] {
    const { frame } = p;
    const shapes = this.grown!.shapes;
    const squares = new Map<string, { kind: TreeKind; of: Prop[] }>();
    for (const t of p.trees) {
      const kind = grownKind(t.part);
      if (!kind || !shapes[kind]) continue;
      const key = `${kind} ${Math.floor(t.x / FAR.cell)}:${Math.floor(t.y / FAR.cell)}`;
      let s = squares.get(key);
      if (!s) squares.set(key, (s = { kind, of: [] }));
      s.of.push(t);
    }
    const climate = new Float32Array(4);
    return [...squares.values()].map(({ kind, of }) => {
      const at = planPoint(frame, of[0]!.x, of[0]!.y, of[0]!.z);
      const origin = new Vec3d(at[0], at[1], at[2]);
      const data = new Float32Array(of.length * INSTANCE_FLOATS);
      const own = new Uint8Array(of.length);
      let reach = 0;
      of.forEach((t, i) => {
        const up = frame.toSphere(t.x, t.y);
        this.climate.sampleAt(new Vec3d(up[0], up[1], up[2]), climate);
        const scale = this.land.reliefScale.value;
        const raw = warmed(t.z, climate, scale);
        const r = frame.radius + t.z - raw;
        const tree = plantedTree(kind, t.seed, t.scale);
        const k = Math.max(
          0,
          shapes[kind]!.findIndex((s) => s.id === tree.id),
        );
        own[i] = k;
        const o = i * INSTANCE_FLOATS;
        data[o] = up[0] * r - origin.x;
        data[o + 1] = up[1] * r - origin.y;
        data[o + 2] = up[2] * r - origin.z;
        data.set(up, o + 3);
        data[o + 6] = raw;
        // The placement's scale: of the kind's older model, whose top the shape's is laid to.
        data[o + 7] = (tree.size * shapes[kind]![k]!.height) / TREE_HEIGHT[kind];
        // The forest's axes at angle 0 point west and south.
        data[o + 8] = t.angle + Math.PI;
        data[o + 9] = 0.86 + 0.14 * hash01(t.seed, 3);
        data[o + 10] = climate[0]! - earthElevation(raw, climate[3]!, scale) * LAPSE_RATE;
        data[o + 11] = climate[1]!;
        reach = Math.max(reach, Math.hypot(t.x - of[0]!.x, t.y - of[0]!.y, t.z - of[0]!.z));
      });
      const which = Int32Array.from({ length: of.length }, (_, i) => i);
      return { data, origin, kind, own, which, count: of.length, reach };
    });
  }

  /** Once a frame, after the forest. `visible` is whether the settlements are drawn. */
  update(eye: Readonly<Vec3d>, visible: boolean): void {
    const g = this.ready ? this.woods.grown : null;
    if (g !== this.grown) this.take(g);
    const shown = visible && g !== null;
    if (shown !== this.visible) {
      this.visible = shown;
      this.changed();
    }
    this.group.visible = visible;
    const st = this.stats;
    st.draws = st.triangles = st.shadowDraws = st.shadowTriangles = 0;
    if (!visible) return;
    for (const p of this.plans.values()) for (const c of p.crowns) this.placeCrown(c, eye);
    if (!shown) return;
    const phase = this.land.seasonPhase.value;
    const offset = this.land.temperatureOffset.value;
    if (!(Math.abs(phase - this.season[0]) < 1 / 365) || offset !== this.season[1]) {
      this.season = [phase, offset];
      this.filledAt = null;
    }
    if (!this.filledAt || this.filledAt.distanceTo(eye) > FAR.step) this.fill(eye);
    if (this.far?.visible) {
      placeCameraRelative(this.far, this.origin, eye);
      st.draws++;
      st.triangles += 2 * this.far.geometry.instanceCount;
    }
  }

  /** The forest's trees came or went. */
  private take(g: GrownForest | null): void {
    if (this.grown) this.grown.planted = null;
    this.grown?.changed();
    this.grown = g;
    if (this.far) dropMesh(this.far);
    this.far = null;
    this.material?.dispose();
    this.material = null;
    for (const p of this.plans.values()) p.lists = null;
    if (!g) return;
    g.planted = (eye, range) => this.close(eye, range);
    // The forest's own text, so the two share one pipeline.
    this.material = impostorMaterial({
      style: this.woods.tiers,
      atlas: g.atlas,
      layers: g.layers,
      lighting: this.lighting,
      climate: this.climate,
      land: this.land,
      exaggeration: g.exaggeration,
      grown: GROWN_IMPOSTORS,
    });
    this.changed();
  }

  /** Writes the quads of the trees that may be seen as impostors until the next filling. */
  private fill(eye: Readonly<Vec3d>): void {
    const g = this.grown!;
    this.filledAt = (this.filledAt ?? new Vec3d()).copy(eye);
    this.origin.copy(eye);
    const { tiers } = this.woods;
    const near = tiers.meshRange.value - tiers.meshFade.value / 2 - FAR.step;
    const range = tiers.range.value + FAR.step;
    const seasonal = Math.cos((this.season[0] - WARMEST_PHASE) * 2 * Math.PI);
    const rows = {
      iBase: [] as number[],
      iUp: [] as number[],
      iParams: [] as number[],
      iImpostor: [] as number[],
    };
    let trees = 0;
    for (const p of this.plans.values())
      for (const list of this.listsOf(p)) {
        trees += list.count;
        const { data, origin } = list;
        const away = origin.distanceTo(eye);
        if (away - list.reach > range || away + list.reach < near) continue;
        const [ox, oy, oz] = [origin.x - eye.x, origin.y - eye.y, origin.z - eye.z];
        for (let i = 0; i < list.count; i++) {
          const o = i * INSTANCE_FLOATS;
          const as = g.impostorOf(
            list.kind,
            list.own[i]!,
            data[o + 7]!,
            leaflessAt(data, o, seasonal, this.season[1]),
          );
          rows.iBase.push(data[o]! + ox, data[o + 1]! + oy, data[o + 2]! + oz);
          rows.iUp.push(data[o + 3]!, data[o + 4]!, data[o + 5]!);
          rows.iParams.push(data[o + 6]!, as.scale, data[o + 8]!, data[o + 9]!);
          rows.iImpostor.push(as.layer, 0);
        }
      }
    const n = rows.iBase.length / 3;
    this.stats.trees = trees;
    this.stats.far = n;
    const room = (this.far?.userData.room as number | undefined) ?? 0;
    if (n > room) {
      if (this.far) dropMesh(this.far);
      this.far = this.quads(Math.max(256, 2 ** Math.ceil(Math.log2(n))));
    }
    if (!this.far) return;
    const geometry = this.far.geometry;
    geometry.instanceCount = n;
    this.far.visible = n > 0;
    if (n === 0) return;
    for (const [name, list] of Object.entries(rows)) {
      const a = geometry.getAttribute(name) as InstancedBufferAttribute;
      (a.array as Float32Array).set(list);
      a.clearUpdateRanges();
      a.addUpdateRange(0, list.length);
      a.needsUpdate = true;
    }
  }

  private quads(room: number): Mesh<InstancedBufferGeometry> {
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(Float32Array.from([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, size] of [
      ['iBase', 3],
      ['iUp', 3],
      ['iParams', 4],
      ['iImpostor', 2],
    ] as const)
      g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(room * size), size));
    g.instanceCount = 0;
    const mesh = new Mesh(g, this.material!);
    mesh.name = 'planted trees far';
    mesh.userData.room = room;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Shows the forms of a crown of masses that its distance asks for, and makes them on the way. */
  private placeCrown(c: Crown, eye: Readonly<Vec3d>): void {
    if (this.painted !== 'yes') {
      if (this.painted === 'asked') return;
      this.painted = 'asked';
      void paintLeaves().then(() => (this.painted = 'yes'));
      return;
    }
    const d = c.origin.distanceTo(eye);
    const { near, nearFade, middle, middleFade } = MASS_TIERS;
    const end = this.woods.tiers.range.value;
    const spans = [
      [-1, near + nearFade / 2],
      [near - nearFade / 2, middle + middleFade / 2],
      [middle - middleFade / 2, end],
    ] as const;
    const st = this.stats;
    spans.forEach(([from, to], form) => {
      const show = d >= from && d <= to;
      let mesh = c.meshes[form]!;
      if (!mesh && show) mesh = c.meshes[form] = this.makeCrown(c, form as 0 | 1 | 2);
      if (!mesh) return;
      mesh.visible = show;
      if (!show) return;
      placeCameraRelative(mesh, c.origin, eye);
      const triangles = mesh.userData.triangles as number;
      st.draws++;
      st.triangles += triangles;
      if (form === 2) return;
      st.shadowDraws++;
      st.shadowTriangles += triangles;
    });
  }

  private makeCrown(c: Crown, form: 0 | 1 | 2): Mesh {
    const foot = footOf(c.crown);
    const m = massForm(c.crown, foot, c.turn, form);
    const geometry: BufferGeometry = grownGeometry(m);
    const mesh = grownMesh(geometry, this.leafMaterial(c.crown[0]!.kind), 1);
    mesh.name = 'leaf masses';
    if (form === 2) mesh.castShadow = false;
    else castShadows(mesh, 'trees');
    const climate = this.climate.sampleAt(new Vec3d(...c.up));
    const raw = warmed(c.raw, climate, this.land.reliefScale.value);
    const g = mesh.geometry as InstancedBufferGeometry;
    // Its foot is the mesh's place, less the height the shader adds.
    (g.getAttribute('iBase').array as Float32Array).set(c.up.map((v) => -v * raw));
    (g.getAttribute('iUp').array as Float32Array).set(c.up);
    (g.getAttribute('iParams').array as Float32Array).set([raw, 1, c.turn + Math.PI, 1]);
    const { near, nearFade, middle, middleFade } = MASS_TIERS;
    const { range, fade } = this.woods.tiers;
    mesh.userData.triangles = m.index.length / 3;
    mesh.userData.band = [
      new Vector4(-2, -1, near, near + nearFade / 2),
      new Vector4(near - nearFade / 2, near, middle, middle + middleFade / 2),
      new Vector4(middle - middleFade / 2, middle, range.value - fade.value, range.value),
    ][form];
    this.group.add(mesh);
    return mesh;
  }

  private leafMaterial(kind: LeafKind): GrownTreeMaterial {
    let m = this.leaves.get(kind);
    if (m) return m;
    const look = GROWN_KINDS[LEAVES[kind]]!;
    m = grownTreeMaterial({
      lighting: this.lighting,
      climate: this.climate,
      land: this.land,
      exaggeration: float(1) as F,
      wind: this.wind,
      colors: look.colors,
      bark: look.bark,
      fall: look.fall,
      evergreen: look.evergreen,
      multisampled: this.multisampled(),
      // First the next form comes in over this one, then this one goes.
      band: (d) => {
        const b = uniform(new Vector4(-2, -1, 1e8, 2e8)).onObjectUpdate(
          ({ object }) =>
            ((object as Mesh | null)?.userData.band as Vector4 | undefined) ??
            new Vector4(-2, -1, 1e8, 2e8),
        ) as unknown as Node<'vec4'>;
        return {
          from: smoothstep(b.z, b.w, d) as F,
          to: smoothstep(b.x, b.y, d) as F,
        };
      },
    });
    m.name = 'leaf masses';
    this.leaves.set(kind, m);
    return m;
  }

  dispose(): void {
    for (const i of [...this.plans.keys()]) this.removePlan(i);
    this.take(null);
    for (const m of this.leaves.values()) m.dispose();
    this.leaves.clear();
  }
}

/** Whether a tree of a list stands bare (`forestLayer.ts`, the same draw): the temperature the shaders
 * compute under its own threshold. */
export function leaflessAt(
  d: ArrayLike<number>,
  o: number,
  seasonal: number,
  offset: number,
): boolean {
  const hemisphere = Math.max(-1, Math.min(1, d[o + 4]! * 20));
  const t = d[o + 10]! + d[o + 11]! * seasonal * hemisphere + offset;
  return t < LEAFLESS_T + 2 * LEAFLESS_JITTER * (((d[o + 8]! * 3.17) % 1) - 0.5);
}
