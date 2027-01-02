/**
 * The forest floor's saplings and bushes (WP-2.159), its ferns and the open land's bushes (WP-2.160a) as
 * grown plants, with the grown trees alone (off with `?trees=simple`): the small ones of
 * `tools/treeKit/` (grow/under.py, grow/ferns.py) in place of the specs (`STANDS` says which). The
 * layer's kit still decides where each stands, its size, its turn and how far off it is drawn
 * (`coverKit.ts`, `placement/floor.ts`, `placement/cover.ts`).
 *
 * - **Species.** A place for a young leafy tree takes a broadleaf or a birch, by the plant's own turn
 *   and the climate: birches are the more, the colder it is.
 * - **One draw a species and form.** The shapes of a species have the same triangles in the same
 *   order, and their corners lie one shape after the other in a buffer; the vertex shader reads the
 *   corner of the shape its plant has. So a shape more costs no draw.
 * - **Near and far form** change at `GROWN_UNDER.from` m, each with a range of its own, as the bushes'
 *   specs do. The far form's sprays are the near one's, gathered by neighbors. Ferns and the open land's
 *   bushes, which are seen from farther and stood there with few triangles, have a third from `last` m.
 * - **Ferns.** A frond is a strip turned to the eye round its midrib. Which of the three shapes a fern
 *   has goes by its turn and its size: the tall ones are the tall shape. By the plants' temperature
 *   they go from green to gold and brown, and then lie down; most are gone by then, and under snow all.
 * - **Paint and light** are the grown trees' (`grownTreeMaterial`, its `plant`): the same colors, fall,
 *   bare twigs and snow as the trees overhead. The leaves are `sprayKit.ts`'s and `openKit.ts`'s.
 * - **They give way** to who passes among them (`passerBend.ts`), spray by spray and frond by frond,
 *   the stems hardly, and their shadows with them.
 * - **Nothing flashes.** A leaf's light comes from a normal that is the plant's and not the card's, and
 *   its shadow is looked up past the plant, toward the sun, with one steady direction.
 */
import { BufferAttribute, StorageBufferAttribute } from 'three/webgpu';
import type { DataTexture, Mesh, Node, StorageBufferNode, UniformNode } from 'three/webgpu';
import {
  clamp,
  float,
  floor,
  Fn,
  fract,
  int,
  max,
  mix,
  modelWorldMatrix,
  select,
  sin,
  smoothstep,
  step,
  storage,
  uniform,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import type { ForestKitRequest } from '../../../workers/forestKit';
import type { LeafAtlas } from '../../../workers/leafKit';
import { BARE_OPEN, openAtlas } from '../../../workers/openKit';
import { BARE_SPRAY, sprayAtlas } from '../../../workers/sprayKit';
import type { ClimateTexture } from '../../common/climateTexture';
import type { GrownTree, TreeMesh } from '../../common/models/treeKit';
import { WARMEST_PHASE } from '../../common/seasons';
import { atlasOf, GROWN_KINDS, grownTreeMaterial } from '../forest/grownTree';
import type { GrownKind, GrownTreeMaterial, TreeWind } from '../forest/grownTree';
import { leavesFromWorker } from '../forest/leafWorker';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { ItemKind } from './coverKit';
import { bentNode } from './passerBend';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const GROWN_UNDER = {
  /** Where the far form takes over (m), as the specs' (`FLOOR_KIT.far`), and the farthest, if any. */
  from: 22,
  last: 60,
  /** The light a plant's shaded side keeps: it stands in the trees' shade, lit from all over. */
  fill: 0.35,
  /** How far toward the sun its light is looked up, times its height. */
  past: 1.2,
  /** How the sprays turn toward the eye, and where one that is seen on its edge drops out. */
  ease: 3,
  fade: [0.08, 0.36],
  /** The share of birches among the young leafy trees at 2 °C and at 12 °C of yearly mean. */
  birch: [0.75, 0.25],
  /**
   * How readily a plant gives way to who passes (`passerBend.ts`), by how far out on a limb a point
   * hangs: times this, and a stem's. A frond does at once.
   */
  flex: [5, 0.12],
  /** The size (scale 1 a fern of the floor) from which a fern is of the tall shape. */
  tallFern: 1.4,
} as const;

/** How a fern goes through the cold half of the year. */
export const FERN_YEAR = {
  /** °C of its leaves' temperature between which it lies down, the later the colder. */
  down: [3, -1],
  /** How much of its height is left then, and the share of the ferns of which nothing is left. */
  left: 0.3,
  gone: 0.7,
  /** The color of a young frond over the kind's, while the year warms, and of a grown one after that. */
  fresh: [1.2, 1.14, 0.84],
  deep: [0.8, 0.94, 0.88],
} as const;

/** The atlases the species are painted from. */
type Sheet = 'sprays' | 'open';
const SHEETS: Readonly<
  Record<Sheet, { ask: ForestKitRequest; paint: () => LeafAtlas; bare: number }>
> = {
  sprays: { ask: { sprays: true }, paint: () => sprayAtlas(), bare: BARE_SPRAY },
  open: { ask: { open: true }, paint: () => openAtlas(), bare: BARE_OPEN },
};

/** What a species of the kit is drawn with; its bark and its greens are mostly a tree's of the kit. */
export interface GrownPlantKind extends GrownKind {
  sheet: Sheet;
  /** A fern: its fronds wither and lie down where a bush shows bare twigs, and it casts no shadow. */
  fern?: boolean;
}
export const GROWN_PLANTS: Readonly<Record<string, GrownPlantKind>> = {
  'sapling-fir': { ...GROWN_KINDS.fir!, sheet: 'sprays' },
  'sapling-broad': { ...GROWN_KINDS.broadleaf!, sheet: 'sprays' },
  'sapling-birch': { ...GROWN_KINDS.birch!, sheet: 'sprays' },
  bush: { ...GROWN_KINDS.broadleaf!, fall: [0.35, 0.7], sheet: 'sprays' },
  shrub: { ...GROWN_KINDS.broadleaf!, fall: [0.35, 0.7], sheet: 'open' },
  'shrub-dry': {
    ...GROWN_KINDS.broadleaf!,
    colors: {
      bark: 'bark-dead',
      twig: 'bark-dead',
      dark: 'leaf-gray-dark',
      mid: 'leaf-gray',
      light: 'leaf-gray-light',
    },
    // Small gray leaves that outlast the winter.
    evergreen: true,
    sheet: 'open',
  },
  fern: {
    ...GROWN_KINDS.broadleaf!,
    colors: {
      bark: 'fern-dead',
      twig: 'fern-dead',
      dark: 'fern-dark',
      mid: 'fern',
      light: 'fern-light',
    },
    fall: [0.08, 0.3],
    sheet: 'open',
    fern: true,
  },
};

/** A species that stands for a kind of a layer's kit. */
interface PlantedAs {
  species: string;
  /** Its size over the kind's, where the kit's model is smaller than the species. */
  fit?: number;
  /** The shapes it has there, the first and how many (all), by the species' order in the file. */
  shapes?: readonly [number, number];
  /** The size from which it has the species' last shape instead (`GROWN_UNDER.tallFern`). */
  tall?: number;
}
/** The ferns' shapes, in the order of the file's names. */
const FERN = { loose: 0, shuttle: 1, tall: 2 } as const;
const STANDS: Partial<Record<ItemKind, readonly PlantedAs[]>> = {
  'floor-sapling-fir': [{ species: 'sapling-fir' }],
  'floor-sapling-leaf': [{ species: 'sapling-broad' }, { species: 'sapling-birch' }],
  'floor-bush': [{ species: 'bush' }],
  'floor-fern': [
    { species: 'fern', fit: 1.15, shapes: [FERN.loose, 2], tall: GROWN_UNDER.tallFern },
  ],
  'cover-fern': [{ species: 'fern', fit: 0.8, shapes: [FERN.loose, 1] }],
  'cover-fern-tall': [{ species: 'fern', shapes: [FERN.tall, 1] }],
  'cover-bush': [{ species: 'shrub' }],
  'cover-bush-dry': [{ species: 'shrub-dry' }],
};

/** Those of a layer's kinds that grown plants stand for. */
export function grownKinds(kinds: readonly ItemKind[]): ReadonlySet<ItemKind> {
  return new Set(kinds.filter((k) => STANDS[k]));
}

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

/** One form of a species as it stands for a kind: what its mesh is made of. */
export interface PlantForm {
  species: string;
  /** Its first corner in the species' buffer, and a shape's corners. */
  first: number;
  stride: number;
  /** The shapes it has there, its size over the kind's, and the size from which it has the last. */
  from: number;
  count: number;
  fit: number;
  tall: number;
  /** Whether it casts a shadow. */
  shadow: boolean;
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

/**
 * Each corner's axis across its card: a card's four corners follow each other, the first two below; a
 * strip's lie right and left of its midrib, and `offset` runs from there.
 */
function axesOf(m: TreeMesh): Float32Array {
  const out = new Float32Array(m.position.length);
  for (let i = 0; i < out.length / 3;) {
    if (m.offset[i * 4 + 3]! <= 0) {
      i++;
      continue;
    }
    const edge = m.card[i * 4 + 3]! / 127;
    if (Math.abs(edge) < 0.3) {
      const arm = [0, 1, 2].map((c) => m.offset[i * 4 + c]! * Math.sign(edge));
      for (let c = 0; c < 3; c++) out[i * 3 + c] = arm[c]! / (Math.hypot(...arm) || 1);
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
  /** The layer's kinds to stand for (`grownKinds`). */
  kinds: ReadonlySet<ItemKind>;
}

const painted = new Map<Sheet, { atlas: LeafAtlas; texture?: DataTexture }>();

/** Has the sprays of `kinds` painted beside the page; where there is no worker, they are painted here. */
export async function paintSprays(kinds: ReadonlySet<ItemKind>): Promise<void> {
  const sheets = new Set([...kinds].flatMap((k) => STANDS[k]!.map((s) => sheetOf(s.species))));
  await Promise.all(
    [...sheets].map(async (sheet) => {
      const { ask, paint } = SHEETS[sheet];
      if (!painted.has(sheet))
        painted.set(sheet, { atlas: (await leavesFromWorker(ask)) ?? paint() });
    }),
  );
}
const sheetOf = (species: string) => GROWN_PLANTS[species]!.sheet;

/** An atlas of sprays as a texture, and how long it took to paint (ms). */
export function spraysAtlas(sheet: Sheet): { texture: DataTexture; ms: number; bytes: number } {
  let p = painted.get(sheet);
  if (!p) painted.set(sheet, (p = { atlas: SHEETS[sheet].paint() }));
  if (!p.texture) {
    p.texture = atlasOf(p.atlas, sheet === 'sprays' ? 'undergrowth sprays' : 'fronds and sprays');
    // A frond is looked at along its length.
    if (sheet === 'open') p.texture.anisotropy = 4;
  }
  const { ms, mips } = p.atlas;
  return { texture: p.texture, ms, bytes: mips.reduce((s, m) => s + m.length, 0) };
}

/** How high a fern stands this day (1 upright, x) and how large it is (0 gone, y); in the vertex stage. */
function fernYear({ land, climate, stand }: UndergrowthDeps): Node<'vec2'> {
  return Fn(() => {
    const up = stand.up;
    const here = climate.sample(up) as V4;
    const own = fract(stand.turn.mul(3.17));
    const leaves = land.plantedTemperature(here, stand.raw, up).sub(own.mul(2));
    const down = smoothstep(...FERN_YEAR.down, leaves).toVar();
    const gone = down.mul(step(fract(stand.turn.mul(13.7)), FERN_YEAR.gone));
    // The first snow covers what lies there.
    const cold = land.surfaceTemperature(here, stand.raw, up).add(land.snowLineShift({ up }));
    const snow = smoothstep(1, -1, cold);
    return vec2(mix(float(1), FERN_YEAR.left, down), gone.oneMinus().mul(snow.oneMinus()));
  })() as unknown as Node<'vec2'>;
}

/** The color of the fronds: young ones' while the year warms, where it has seasons at all. */
function freshGreen(climate: V4, { land, stand }: UndergrowthDeps): V3 {
  const warming = sin(land.seasonPhase.sub(WARMEST_PHASE).mul(2 * Math.PI))
    .negate()
    .mul(clamp(stand.up.y.mul(20), -1, 1));
  const fresh = smoothstep(0.1, 0.75, warming).mul(smoothstep(2, 6, max(climate.y, 0)));
  return mix(vec3(...FERN_YEAR.deep), vec3(...FERN_YEAR.fresh), fresh) as V3;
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
    const made = new Map<string, PlantForm[]>();
    for (const kind of deps.kinds) {
      const here = (STANDS[kind] ?? []).filter((s) => of.has(s.species));
      if (here.length === 0) continue;
      this.kinds.add(kind);
      for (const { species, fit = 1, shapes, tall = Infinity } of here) {
        const forms = made.get(species) ?? this.make(species, of.get(species)!, deps);
        made.set(species, forms);
        const birch = species === 'sapling-birch';
        const takes: PlantTaste | undefined =
          here.length > 1 ? (turn, meanT) => isBirch(turn, meanT) === birch : undefined;
        const [from, count] = shapes ?? [0, of.get(species)!.length];
        const ways = [0, GROWN_UNDER.from, GROWN_UNDER.last].slice(0, forms.length);
        forms.forEach((form, k) => {
          const model = `${species}/${['near', 'far', 'last'][k]} (${kind})`;
          const size = form.size * fit;
          this.forms.set(model, { ...form, from, count, fit, tall, size });
          this.drawn.push({ kind, model, from: ways[k]!, to: ways[k + 1] ?? Infinity, takes });
        });
      }
    }
  }

  /** A species' buffer, its forms and its material. */
  private make(species: string, shapes: readonly GrownTree[], deps: UndergrowthDeps): PlantForm[] {
    const look = GROWN_PLANTS[species]!;
    const all = shapes.map((t) => (t.last ? [...t.forms, t.last] : t.forms));
    const levels = all[0]!.map((_, k) => all.map((forms) => forms[k]!));
    const corners = plantCorners(
      levels.flatMap((level) => level.map((mesh, i) => ({ mesh, reach: shapes[i]!.about.reach! }))),
    );
    const count = corners.length / 4;
    const forms: PlantForm[] = [];
    let first = 0;
    for (const level of levels) {
      const { index, position } = level[0]!;
      for (const m of level)
        if (m.index.some((v, i) => v !== index[i]))
          throw new Error(`undergrowth: the shapes of ${species} have unlike triangles`);
      const stride = position.length / 3;
      forms.push({
        species,
        first,
        stride,
        from: 0,
        count: shapes.length,
        fit: 1,
        tall: Infinity,
        shadow: !look.fern,
        index: new BufferAttribute(Uint16Array.from(index), 1),
        position: new BufferAttribute(Float32Array.from(position), 3),
        triangles: index.length / 3,
        height: Math.max(...shapes.map((t) => t.about.height)),
        size: Math.max(...shapes.map((t) => Math.hypot(t.about.height, t.about.spread))),
      });
      first += stride * shapes.length;
    }
    const own = storage(new StorageBufferAttribute(corners, 4), 'vec4', count).toReadOnly();
    type Own = 'first' | 'stride' | 'from' | 'count' | 'fit' | 'tall';
    const perMesh = (key: Own, type: 'int' | 'float') =>
      (uniform as (value: number, type: string) => UniformNode<'float', number>)(
        1,
        type,
      ).onObjectUpdate(({ object }) => {
        const form = (object as Mesh | null)?.userData.form as PlantForm | undefined;
        return Math.min(form?.[key] ?? 1, 1e9);
      });
    const { turn } = deps.stand;
    const fit = perMesh('fit', 'float') as unknown as F;
    // The shape is drawn by the plant's turn, as its birch is (`isBirch`), by another factor.
    const drawn = int(
      floor(fract(turn.mul(17.31)).mul((perMesh('count', 'float') as unknown as F).mul(0.99999))),
    ).add(perMesh('from', 'int') as unknown as Node<'int'>);
    const shape = look.fern
      ? select(
          deps.stand.full
            .mul(fract(turn.mul(9.7)).mul(0.24).add(0.88))
            .greaterThan(perMesh('tall', 'float') as unknown as F),
          int(shapes.length - 1),
          drawn,
        )
      : drawn;
    const year = look.fern ? fernYear(deps) : null;
    const stand: PlantStand = {
      ...deps.stand,
      size: deps.stand.size.mul(year ? year.y.mul(fit) : fit) as F,
      full: deps.stand.full.mul(fit) as F,
    };
    const at = int(vertexIndex)
      .add(perMesh('first', 'int') as unknown as Node<'int'>)
      .add(shape.mul(perMesh('stride', 'int') as unknown as Node<'int'>));
    const read = (k: number) =>
      (own as unknown as StorageBufferNode<'vec4'>).element(at.mul(CORNER).add(k)) as unknown as V4;
    const [a, b] = [read(0), read(1)];
    // A fern that lies down sinks: its midribs and what lies across them alike.
    const low = year ? (vec3(1, year.x, 1) as unknown as V3) : null;
    const offset = read(3);
    const tall = Math.max(...shapes.map((t) => t.about.height));
    const material = grownTreeMaterial({
      ...deps,
      ...look,
      plant: {
        ...stand,
        shade: fract(stand.turn.mul(5.77)).mul(0.24).add(0.88) as F,
        corner: {
          position: (low ? a.xyz.mul(low) : a.xyz) as V3,
          normal: b.xyz as V3,
          card: read(2),
          offset: (low ? vec4(offset.xyz.mul(low), offset.w) : offset) as V4,
          color: read(4),
          uv: vec2(a.w, b.w) as Node<'vec2'>,
          wind: read(5),
        },
        axis: read(6).xyz as V3,
        atlas: spraysAtlas(look.sheet).texture,
        bare: look.fern ? null : SHEETS[look.sheet].bare,
        tint: look.fern ? (climate) => freshGreen(climate, deps) : undefined,
        past: stand.full.mul(float(GROWN_UNDER.past * tall)) as F,
        fill: GROWN_UNDER.fill,
        ease: GROWN_UNDER.ease,
        bent: (at, limb) => {
          const rel = (p: V3) => modelWorldMatrix.mul(vec4(p, 1)).xyz as V3;
          const give = limb.mul(GROWN_UNDER.flex[0] * (look.fern ? 2 : 1));
          return bentNode(rel(at), {
            foot: rel(stand.ground),
            up: stand.up,
            height: stand.size.mul(tall) as F,
            flex: clamp(give, GROWN_UNDER.flex[1], 1) as F,
          });
        },
        // A strip has no edge to hide: it goes over from one side to the other along its arch.
        fade: look.fern ? [-2, -1] : GROWN_UNDER.fade,
      },
    });
    material.name = `undergrowth (${species})`;
    this.materials.set(species, material);
    return forms;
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
