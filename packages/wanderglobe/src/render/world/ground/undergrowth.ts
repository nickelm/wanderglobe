/**
 * The forest floor's saplings and bushes as grown plants (WP-2.159), with the grown trees alone
 * (off with `?trees=simple`): the small ones of `tools/treeKit/` (grow/under.py) in place of the specs
 * `floor-sapling-fir`, `floor-sapling-leaf` and `floor-bush`. The floor still decides where each
 * stands, its size, its turn and how far off it is drawn (`coverKit.ts`, `placement/floor.ts`).
 *
 * - **Species.** A place for a young leafy tree takes a broadleaf or a birch, by the plant's own turn
 *   and the climate: birches are the more, the colder it is.
 * - **One draw a species and form.** The shapes of a species have the same triangles in the same
 *   order, and their corners lie one shape after the other in a buffer; the vertex shader reads the
 *   corner of the shape its plant has. So a shape more costs no draw.
 * - **Near and far form** change at `GROWN_UNDER.from` m, each with a range of its own, as the bushes'
 *   specs do. The far form's sprays are the near one's, gathered by neighbors.
 * - **Paint and light** are the grown trees' (`grownTreeMaterial`, its `plant`): the same colors, fall,
 *   bare twigs and snow as the trees overhead. The leaves are `sprayKit.ts`'s.
 * - **Nothing flashes.** A leaf's light comes from a normal that is the plant's and not the card's, and
 *   its shadow is looked up past the plant, toward the sun, with one steady direction.
 */
import { BufferAttribute, StorageBufferAttribute } from 'three/webgpu';
import type { DataTexture, Mesh, Node, StorageBufferNode } from 'three/webgpu';
import { float, floor, fract, int, storage, uniform, vec2, vertexIndex } from 'three/tsl';
import type { FloorKind } from '../../../world/forestFloor';
import type { LeafAtlas } from '../../../workers/leafKit';
import { BARE_SPRAY, sprayAtlas } from '../../../workers/sprayKit';
import type { ClimateTexture } from '../../common/climateTexture';
import type { GrownTree, TreeMesh } from '../../common/models/treeKit';
import { atlasOf, GROWN_KINDS, grownTreeMaterial } from '../forest/grownTree';
import type { GrownKind, GrownTreeMaterial, TreeWind } from '../forest/grownTree';
import { leavesFromWorker } from '../forest/leafWorker';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { ItemKind } from './coverKit';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const GROWN_UNDER = {
  /** Where the far form takes over (m), as the specs' (`FLOOR_KIT.far`). */
  from: 22,
  /** The light a plant's shaded side keeps: it stands in the trees' shade, lit from all over. */
  fill: 0.35,
  /** How far toward the sun its light is looked up, times its height. */
  past: 1.2,
  /** How the sprays turn toward the eye, and where one that is seen on its edge drops out. */
  ease: 3,
  fade: [0.08, 0.36],
  /** The share of birches among the young leafy trees at 2 °C and at 12 °C of yearly mean. */
  birch: [0.75, 0.25],
} as const;

/** What each species of the kit is painted with; its bark and its greens are a tree's of the kit. */
export const GROWN_PLANTS: Readonly<Record<string, GrownKind>> = {
  'sapling-fir': GROWN_KINDS.fir!,
  'sapling-broad': GROWN_KINDS.broadleaf!,
  'sapling-birch': GROWN_KINDS.birch!,
  bush: { ...GROWN_KINDS.broadleaf!, fall: [0.35, 0.7] },
};

/** The species that stand for a kind of the floor. */
const SPECIES: Partial<Record<FloorKind, readonly string[]>> = {
  'floor-sapling-fir': ['sapling-fir'],
  'floor-sapling-leaf': ['sapling-broad', 'sapling-birch'],
  'floor-bush': ['bush'],
};

/** Of a layer's item: its turn (rad) and the yearly mean (°C) where it stands. */
export type PlantTaste = (turn: number, meanT: number) => boolean;

/** Whether a young leafy tree is a birch. */
export function isBirch(turn: number, meanT: number): boolean {
  const warm = Math.min(1, Math.max(0, (meanT - 2) / 10));
  const share = GROWN_UNDER.birch[0] + (GROWN_UNDER.birch[1] - GROWN_UNDER.birch[0]) * warm;
  const h = turn * 41.37;
  return h - Math.floor(h) < share;
}

/** What is drawn of a kind between two distances (m) under a model's name. */
export interface PlantRange {
  kind: ItemKind;
  model: string;
  from: number;
  to: number;
  takes?: PlantTaste;
}

/** One form of a species: what its mesh is made of. */
export interface PlantForm {
  species: string;
  /** Its first corner in the species' buffer, and a shape's corners. */
  first: number;
  stride: number;
  index: BufferAttribute;
  /** The first shape's corners: three asks every geometry for them, the shader does not use them. */
  position: BufferAttribute;
  triangles: number;
  /** Meters: its tallest shape, and how far the widest reaches from the foot. */
  height: number;
  size: number;
}

/** Floats a corner in the buffer: seven times four. */
const CORNER = 7;

/** The corners of shapes one after the other, four floats at a time (`corner` reads them). */
export function plantCorners(shapes: readonly { mesh: TreeMesh; reach: number }[]): Float32Array {
  const count = shapes.reduce((n, s) => n + s.mesh.position.length / 3, 0);
  const out = new Float32Array(count * CORNER * 4);
  let w = 0;
  const put = (x: number, y: number, z: number, a: number) => {
    out[w++] = x;
    out[w++] = y;
    out[w++] = z;
    out[w++] = a;
  };
  for (const { mesh: m, reach } of shapes) {
    const axes = axesOf(m);
    for (let i = 0; i < m.position.length / 3; i++) {
      const [p, q] = [i * 3, i * 4];
      const arm = reach / 127;
      put(m.position[p]!, m.position[p + 1]!, m.position[p + 2]!, m.uv[i * 2]!);
      put(m.normal[q]! / 127, m.normal[q + 1]! / 127, m.normal[q + 2]! / 127, m.uv[i * 2 + 1]!);
      put(m.card[q]! / 127, m.card[q + 1]! / 127, m.card[q + 2]! / 127, m.card[q + 3]! / 127);
      const o = m.offset;
      put(o[q]! * arm, o[q + 1]! * arm, o[q + 2]! * arm, o[q + 3]! > 0 ? 1 : 0);
      put(m.color[q]! / 255, m.color[q + 1]! / 255, m.color[q + 2]! / 255, m.color[q + 3]! / 255);
      put(m.wind[q]! / 255, m.wind[q + 1]! / 255, m.wind[q + 2]! / 255, m.wind[q + 3]! / 255);
      put(axes[p]!, axes[p + 1]!, axes[p + 2]!, 0);
    }
  }
  return out;
}

/** Each corner's axis across its card: a card's four corners follow each other, the first two below. */
function axesOf(m: TreeMesh): Float32Array {
  const out = new Float32Array(m.position.length);
  for (let i = 0; i < out.length / 3;) {
    if (m.offset[i * 4 + 3]! <= 0) {
      i++;
      continue;
    }
    const d = [0, 1, 2].map((c) => m.position[(i + 1) * 3 + c]! - m.position[i * 3 + c]!);
    const l = Math.hypot(...d);
    for (let k = 0; k < 4; k++)
      for (let c = 0; c < 3; c++) out[(i + k) * 3 + c] = l > 1e-6 ? d[c]! / l : +(c === 0);
    i += 4;
  }
  return out;
}

/** How the layer's shader stands a plant: what `grownTreeMaterial` needs of an instance. */
export interface PlantStand {
  ground: V3;
  up: V3;
  raw: F;
  /** Its size as it is drawn, and as it was placed. */
  size: F;
  full: F;
  turn: F;
}

export interface UndergrowthDeps {
  lighting: PlanetLighting;
  climate: ClimateTexture;
  land: LandShading;
  exaggeration: F;
  wind: TreeWind;
  multisampled: boolean;
  stand: PlantStand;
}

let sprays: LeafAtlas | null = null;
let spraysTexture: DataTexture | null = null;

/** Has the sprays painted beside the page; where there is no worker, they are painted here. */
export async function paintSprays(): Promise<void> {
  if (!spraysTexture) sprays ??= (await leavesFromWorker({ sprays: true })) ?? sprayAtlas();
}

/** The sprays' texture, and how long they took to paint (ms). */
export function spraysAtlas(): { texture: DataTexture; ms: number; bytes: number } {
  const a = (sprays ??= sprayAtlas());
  spraysTexture ??= atlasOf(a, 'undergrowth sprays');
  return { texture: spraysTexture, ms: a.ms, bytes: a.mips.reduce((s, m) => s + m.length, 0) };
}

export class Undergrowth {
  /** What is drawn in place of the kit's own models, and the kinds it stands for. */
  readonly drawn: PlantRange[] = [];
  readonly kinds = new Set<ItemKind>();
  private readonly forms = new Map<string, PlantForm>();
  private readonly materials = new Map<string, GrownTreeMaterial>();

  constructor(kit: ReadonlyMap<string, GrownTree>, deps: UndergrowthDeps) {
    const of = new Map<string, GrownTree[]>();
    for (const t of kit.values())
      if (t.about.plant && GROWN_PLANTS[t.about.kind])
        of.set(t.about.kind, [...(of.get(t.about.kind) ?? []), t]);
    for (const [kind, all] of Object.entries(SPECIES) as [FloorKind, readonly string[]][]) {
      const here = all.filter((s) => of.has(s));
      if (here.length === 0) continue;
      this.kinds.add(kind);
      for (const species of here) {
        this.make(species, of.get(species)!, deps);
        const birch = species === 'sapling-birch';
        const takes: PlantTaste | undefined =
          here.length > 1 ? (turn, meanT) => isBirch(turn, meanT) === birch : undefined;
        const { from } = GROWN_UNDER;
        this.drawn.push({ kind, model: `${species}/near`, from: 0, to: from, takes });
        this.drawn.push({ kind, model: `${species}/far`, from, to: Infinity, takes });
      }
    }
  }

  /** A species' buffer, its two forms and its material. */
  private make(species: string, shapes: readonly GrownTree[], deps: UndergrowthDeps): void {
    const corners = plantCorners(
      ([0, 1] as const).flatMap((k) =>
        shapes.map((t) => ({ mesh: t.forms[k], reach: t.about.reach! })),
      ),
    );
    const count = corners.length / 4;
    let first = 0;
    for (const [k, name] of (['near', 'far'] as const).entries()) {
      const { index, position } = shapes[0]!.forms[k]!;
      for (const t of shapes)
        if (t.forms[k]!.index.some((v, i) => v !== index[i]))
          throw new Error(`undergrowth: ${t.id} has other triangles than ${shapes[0]!.id}`);
      const stride = position.length / 3;
      this.forms.set(`${species}/${name}`, {
        species,
        first,
        stride,
        index: new BufferAttribute(Uint16Array.from(index), 1),
        position: new BufferAttribute(Float32Array.from(position), 3),
        triangles: index.length / 3,
        height: Math.max(...shapes.map((t) => t.about.height)),
        size: Math.max(...shapes.map((t) => Math.hypot(t.about.height, t.about.spread))),
      });
      first += stride * shapes.length;
    }
    const { stand } = deps;
    const own = storage(new StorageBufferAttribute(corners, 4), 'vec4', count).toReadOnly();
    const perMesh = (key: 'first' | 'stride') =>
      uniform(0, 'int').onObjectUpdate(
        ({ object }) =>
          ((object as Mesh | null)?.userData.form as PlantForm | undefined)?.[key] ?? 0,
      );
    // The shape is drawn by the plant's turn, as its birch is (`isBirch`), by another factor.
    const shape = int(floor(fract(stand.turn.mul(17.31)).mul(shapes.length * 0.99999)));
    const at = int(vertexIndex)
      .add(perMesh('first'))
      .add(shape.mul(perMesh('stride')));
    const read = (k: number) =>
      (own as unknown as StorageBufferNode<'vec4'>).element(at.mul(CORNER).add(k)) as unknown as V4;
    const [a, b] = [read(0), read(1)];
    const look = GROWN_PLANTS[species]!;
    const tall = Math.max(...shapes.map((t) => t.about.height));
    const material = grownTreeMaterial({
      ...deps,
      ...look,
      plant: {
        ...stand,
        shade: fract(stand.turn.mul(5.77)).mul(0.24).add(0.88) as F,
        corner: {
          position: a.xyz as V3,
          normal: b.xyz as V3,
          card: read(2),
          offset: read(3),
          color: read(4),
          uv: vec2(a.w, b.w) as Node<'vec2'>,
          wind: read(5),
        },
        axis: read(6).xyz as V3,
        atlas: spraysAtlas().texture,
        bare: BARE_SPRAY,
        past: stand.full.mul(float(GROWN_UNDER.past * tall)) as F,
        fill: GROWN_UNDER.fill,
        ease: GROWN_UNDER.ease,
        fade: GROWN_UNDER.fade,
      },
    });
    material.name = `undergrowth (${species})`;
    this.materials.set(species, material);
  }

  form(model: string): PlantForm | undefined {
    return this.forms.get(model);
  }

  material(model: string): GrownTreeMaterial {
    return this.materials.get(this.forms.get(model)!.species)!;
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
  }
}
