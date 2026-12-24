/**
 * The texture sets of the character assets (P-051): from the packs' painted images to the mask
 * and surface images of `manifest.ts`, one function per kind of set.
 */
import { DYE_CHANNELS } from '../../src/game/items';
import type { DyeChannel } from '../../src/game/items';
import type { TextureSet } from '../../src/game/character/manifest';
import { packFile } from './rig';
import { splitMaterials } from './dye';
import { BODY_MATERIALS, LIPS, PEASANT, PROPS, RANGER } from './dyeRules';
import type { OutfitRules } from './dyeRules';
import { PROPS_ROWS, propsAtlas, rowInner, SIZE } from './texturesAtlas';
import { bake, meanColors, soften, WORK } from './texturesBake';
import type { Baked, Palette } from './texturesBake';
import { greenUp, hex, loadColor, loadData, oklab, plane, resample } from './texturesImage';
import type { Plane, Rgb } from './texturesImage';
import { cellInner, HEAD_CELLS, HEAD_SET, HEAD_SHEETS, headUvMesh } from './texturesHead';
import type { HeadCell } from './texturesHead';
import { islands, nearestUsed, readUvs } from './texturesMesh';
import type { Islands, UvMesh } from './texturesMesh';

export interface MadeSet {
  set: Omit<TextureSet, 'mask' | 'surface'>;
  baked: Baked;
  /** The palettes the baked texels name. */
  palettes: readonly Palette[];
}

export const SET_IDS = [
  'body.masculine',
  'body.feminine',
  'peasant',
  'ranger',
  HEAD_SET,
  'props',
] as const;
export type SetId = (typeof SET_IDS)[number];

/** How far an island continues past its edge (texels of WORK). */
const BLEED = 24;

export async function makeSet(packs: string, id: SetId): Promise<MadeSet> {
  switch (id) {
    case 'body.masculine':
      return body(packs, id, 'Male', 'T_Superhero_Male_Dark.png');
    case 'body.feminine':
      return body(packs, id, 'Female', 'T_Superhero_Female_Dark_BaseColor.png');
    case 'peasant':
      return outfit(packs, id, 'Peasant', PEASANT);
    case 'ranger':
      return outfit(packs, id, 'Ranger', RANGER);
    case HEAD_SET:
      return head(packs, id);
    case 'props':
      return props(packs, id);
  }
}

const square = async (p: Promise<Plane>): Promise<Plane> => resample(await p, WORK, WORK);

/** A normal map, checked to have +y up. */
async function normals(file: string): Promise<Plane> {
  const p = await loadData(file);
  const up = greenUp(p);
  if (up < 0.1) throw new Error(`${file}: the green channel points down (${up.toFixed(2)})`);
  return p;
}

const band = (p: Plane, k: number): Float32Array =>
  Float32Array.from({ length: p.width * p.height }, (_, i) => p.data[3 * i + k]);

const hexes = (p: Palette): Partial<Record<DyeChannel, string>> =>
  Object.fromEntries(DYE_CHANNELS.flatMap((c) => (p[c] ? [[c, hex(p[c])]] : [])));

const channelIndex = (c: DyeChannel): number => DYE_CHANNELS.indexOf(c);

async function outfit(
  packs: string,
  id: string,
  name: string,
  rules: OutfitRules,
): Promise<MadeSet> {
  const at = (end: string) => packFile(packs, 'outfits', end);
  const files = ['Male', 'Female'].flatMap((frame) =>
    name === 'Peasant'
      ? ['Arms', 'Body', 'Feet', 'Legs'].map((p) => `${frame}_Peasant_${p}`)
      : [
          'Arms',
          'Arms_Bracer',
          'Body',
          'Body_Belts',
          'Feet_Boots',
          frame === 'Male' ? 'Feet_KneePads' : 'Feet_Kneepads',
          'Head_Hood',
          'Legs',
          frame === 'Male' ? 'Acc_Pauldron' : 'Acc_Pauldrons',
        ].map((p) => `${frame}_Ranger_${p}`),
  );
  const meshes = files.map((f) => readUvs(at(`Modular Parts/${f}.gltf`), `MI_${name}`));
  const regions = islands(meshes, WORK);
  // The Peasant's glTF comes with the Unreal normal map; the one in Textures/ is right.
  const texture = (end: string) => at(`Textures/${name}/T_${name}${end}.png`);
  const colors: Plane[] = [];
  for (const way of ['', '_2', '_3'])
    colors.push(await square(loadColor(texture(`${way}_BaseColor`))));
  const orm = await square(loadData(texture('_ORM')));

  const ruleOf = (part: string) => {
    const name = `_${part.toLowerCase().replace(/pauldrons$/, 'pauldron')}`;
    const r = rules.parts.find((q) => name.endsWith(`_${q.part.toLowerCase()}`));
    if (!r) throw new Error(`No dye rule for ${part}`);
    return r;
  };
  const owners = regions.parts.map((parts) => [...new Set([...parts].map(ruleOf))]);
  const material = splitMaterials(
    colors,
    band(orm, 2),
    regions,
    rules.materials,
    (parts) => {
      const names = new Set([...parts].flatMap((p) => Object.keys(ruleOf(p).channels)));
      return (m) => names.has(m);
    },
    { whole: rules.whole, speck: 160 },
  );
  // An island of one part is dyed by that part's rule; one that several share by most of them.
  const shared = rules.parts.length;
  const channel = new Int8Array(WORK * WORK).fill(-1);
  const palette = new Int16Array(WORK * WORK).fill(-1);
  const choice = new Map<number, number>();
  for (let i = 0; i < material.length; i++) {
    if (material[i] < 0) continue;
    const island = regions.id[i];
    const key = island * rules.materials.length + material[i];
    let c = choice.get(key);
    if (c === undefined) {
      const votes = [0, 0, 0, 0];
      for (const r of owners[island]) {
        const to = r.channels[rules.materials[material[i]].name];
        if (to) votes[channelIndex(to)]++;
      }
      // A strap that one part has as its second stuff is a strap for all.
      const strap = votes[channelIndex('secondary')] > 0;
      c = strap ? channelIndex('secondary') : votes.indexOf(Math.max(...votes));
      choice.set(key, c);
    }
    channel[i] = c;
    palette[i] = owners[island].length === 1 ? rules.parts.indexOf(owners[island][0]) : shared;
  }
  const palettes = meanColors(colors[0], channel, palette, shared + 1);
  const partColors: Record<string, Partial<Record<DyeChannel, string>>> = {};
  for (const f of [...files].sort()) {
    const rule = ruleOf(f);
    const own = palettes[rules.parts.indexOf(rule)];
    const uses = new Set(Object.values(rule.channels));
    const all: Palette = {};
    for (const c of uses) {
      const color = own[c] ?? palettes[shared][c];
      if (color) all[c] = color;
    }
    partColors[f] = hexes(all);
  }
  const main = palettes[rules.parts.indexOf(ruleOf(rules.main))];
  const accent = main.accent ?? palettes.find((p) => p.accent)?.accent;
  const set: Palette = { ...palettes[shared], ...main, ...(accent ? { accent } : {}) };
  return {
    set: {
      id,
      colors: hexes(set),
      partColors,
      source: { pack: 'outfits', file: `Textures/${name}/T_${name}_BaseColor.png` },
    },
    palettes,
    baked: bake({
      color: colors[0],
      channel,
      palette,
      palettes,
      from: nearestUsed(regions.id, WORK, BLEED),
      normal: await square(normals(texture('_Normal'))),
      occlusion: openIslands(band(orm, 0), regions),
    }),
  };
}

/**
 * The occlusion without the islands the author baked black: pieces that lay inside another when
 * it was made, the shins of the boots among them.
 */
function openIslands(occlusion: Float32Array, regions: Islands): Float32Array {
  const sum = new Float64Array(regions.count);
  const n = new Float64Array(regions.count);
  regions.id.forEach((r, i) => {
    if (r < 0) return;
    sum[r] += occlusion[i];
    n[r]++;
  });
  return occlusion.map((v, i) => {
    const r = regions.id[i];
    return r >= 0 && sum[r] < 0.2 * n[r] ? 1 : v;
  });
}

/** Colors by their hue against their lightness, which shading leaves alone. */
function cast(c: Rgb): [number, number] {
  const [L, a, b] = oklab(c[0], c[1], c[2]);
  return [a / Math.max(L, 0.05), b / Math.max(L, 0.05)];
}

/**
 * How far each texel's hue has gone from one color to another, 0 to 1, by a table: the mix is
 * made in linear light, as the page makes it.
 */
function toward(color: Plane, from: Rgb, to: Rgb, dead: number): Float32Array {
  const STEPS = 64;
  const steps = Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = i / STEPS;
    return cast([0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * t) as unknown as Rgb);
  });
  const share = Float32Array.from({ length: WORK * WORK }, (_, i) => {
    const d = color.data;
    const [a, b] = cast([d[3 * i], d[3 * i + 1], d[3 * i + 2]]);
    let best = Infinity;
    let at = 0;
    steps.forEach(([x, y], n) => {
      const e = (a - x) ** 2 + (b - y) ** 2;
      if (e < best) {
        best = e;
        at = n / STEPS;
      }
    });
    return at;
  });
  // The paint's grain is in the detail; a grain of hue would only sparkle.
  return soften(share, 2).map((t) => Math.max(0, (t - dead) / (1 - dead)));
}

/** Skin in the primary, underwear in the secondary; blush and lips lead from skin to accent. */
async function body(
  packs: string,
  id: string,
  frame: 'Male' | 'Female',
  base: string,
): Promise<MadeSet> {
  const at = (end: string) => packFile(packs, 'bodies', `Base Characters/Godot - UE/${end}`);
  const color = await square(loadColor(at(base)));
  const regions = islands(
    [readUvs(at(`Superhero_${frame}_FullBody.gltf`), `MI_Superhero_${frame}`)],
    WORK,
  );
  const material = splitMaterials([color], null, regions, BODY_MATERIALS[frame], () => () => true, {
    whole: 0.97,
    speck: 400,
  });
  const channel = Int8Array.from(material, (m) => m);
  const palette = Int16Array.from(material, (m) => (m < 0 ? -1 : 0));
  const palettes = meanColors(color, channel, palette, 1);
  const skin = palettes[0].primary!;
  // The lips' own color, over a disc in the middle of the mouth.
  const [u, v, r] = LIPS;
  const mouth = meanColors(
    color,
    channel,
    palette,
    1,
    (i) => Math.hypot((i % WORK) / WORK - u, ((i / WORK) | 0) / WORK - v) < r,
  )[0].primary!;
  palettes[0].accent = mouth;
  return {
    set: {
      id,
      colors: hexes(palettes[0]),
      source: { pack: 'bodies', file: `Base Characters/Godot - UE/${base}` },
    },
    palettes,
    baked: bake({
      color,
      channel,
      palette,
      palettes,
      toAccent: toward(color, skin, mouth, 0.06).map((t, i) => (channel[i] === 0 ? t : 0)),
      from: nearestUsed(regions.id, WORK, BLEED),
      normal: await square(normals(at(`T_Superhero_${frame}_Normal.png`))),
      occlusion: null,
    }),
  };
}

/** One of the packs' two hair sheets as it comes, and where its meshes lie on it. */
interface HairSheet {
  color: Plane;
  normal: Plane;
  meshes: UvMesh[];
  /** The files of its heads of hair and its beard; the brows are the bodies' own. */
  styles: string[];
}

/** Everything is one dye. The images have no alpha: the strands are modeled. */
async function hairSheet(packs: string, n: 1 | 2): Promise<HairSheet> {
  const at = (end: string) =>
    packFile(packs, 'bodies', `Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)/${end}`);
  const styles =
    n === 1
      ? ['Hair_Beard', 'Hair_Buzzed', 'Hair_BuzzedFemale', 'Hair_SimpleParted']
      : ['Hair_Buns', 'Hair_Long'];
  const brows = n === 1 ? 'Eyebrows_Regular' : 'Eyebrows_Female';
  return {
    color: await loadColor(at(`T_Hair_${n}_BaseColor.png`)),
    normal: await normals(at(`T_Hair_${n}_Normal.png`)),
    meshes: [brows, ...styles].map((s) => readUvs(at(`${s}.gltf`), `MI_Hair_${n}`)),
    styles,
  };
}

/** The iris in the texture: its middle and radius, and the pupil's radius. */
const IRIS = { u: 0.4936, v: 0.4975, r: 0.104 };

/** The eye's image as it comes, and what each texel of it is dyed as, WORK square. */
interface EyePaint {
  color: Plane;
  normal: Plane;
  channel: Int8Array;
  toAccent: Float32Array;
  palette: Palette;
}

/** The iris in the primary, the white in the secondary; the flesh leads to the accent. */
async function eyePaint(packs: string): Promise<EyePaint> {
  const at = (end: string) => packFile(packs, 'bodies', `Base Characters/Godot - UE/${end}`);
  const source = await loadColor(at('T_Eye_Brown.png'));
  const color = resample(source, WORK, WORK);
  const channel = new Int8Array(WORK * WORK);
  for (let i = 0; i < channel.length; i++) {
    const x = (i % WORK) / WORK;
    const y = ((i / WORK) | 0) / WORK;
    const d = Math.hypot(x - IRIS.u, y - IRIS.v);
    const [r, g, b] = color.data.subarray(3 * i, 3 * i + 3);
    const [L, a, c] = oklab(r, g, b);
    const spark = L > 0.52 && Math.hypot(a, c) < 0.05;
    channel[i] = channelIndex(d < IRIS.r && !spark ? 'primary' : 'secondary');
  }
  const palette = new Int16Array(channel.length);
  // The iris's color without the pupil and the rim; the white's from the open part of the eye.
  const middle = (i: number) => {
    const x = (i % WORK) / WORK - IRIS.u;
    const y = ((i / WORK) | 0) / WORK - IRIS.v;
    return Math.hypot(x, y) / IRIS.r;
  };
  const red = (i: number) => {
    const [r, g, b] = color.data.subarray(3 * i, 3 * i + 3);
    return oklab(r, g, b)[1];
  };
  const [own] = meanColors(color, channel, palette, 1, (i) => {
    const d = middle(i);
    return d < 1 ? channel[i] === 0 && d > 0.42 && d < 0.88 : d < 1.8 && red(i) < 0.01;
  });
  const flesh = meanColors(color, channel, palette, 1, (i) => middle(i) > 1.8 && red(i) > 0.07)[0];
  own.accent = flesh.secondary!;
  const toAccent = toward(color, own.secondary!, own.accent, 0.05).map((t, i) =>
    channel[i] === 0 ? 0 : t,
  );
  return {
    color: source,
    normal: await normals(at('T_Eye_Normal.png')),
    channel,
    toAccent,
    palette: own,
  };
}

/** Texels of WORK to one of the final size. */
const FINE = WORK / SIZE;

/** A cell's part of its sheet, laid into the atlas at the working size. */
function lay(out: Plane, c: HeadCell, sheet: Plane): void {
  const inner = cellInner(c);
  const [w, h] = [FINE * inner.width, FINE * inner.height];
  const part = resample(sheet, w, h, c.v, c.u);
  const n = out.channels;
  for (let y = 0; y < h; y++)
    out.data.set(
      part.data.subarray(y * w * n, (y + 1) * w * n),
      ((FINE * inner.y + y) * WORK + FINE * inner.x) * n,
    );
}

/**
 * Eyes, brows, hair and beard on one set (`texturesHead.ts`): the two hair sheets and the eye's
 * image, each cell with its sheet's own colors. The gutters continue what lies beside them.
 */
async function head(packs: string, id: string): Promise<MadeSet> {
  const hair = { 'hair.1': await hairSheet(packs, 1), 'hair.2': await hairSheet(packs, 2) };
  const eye = await eyePaint(packs);
  const color = plane(WORK, WORK, 3);
  const normal = plane(WORK, WORK, 3);
  const channel = new Int8Array(WORK * WORK).fill(-1);
  const palette = new Int16Array(WORK * WORK).fill(-1);
  const toAccent = new Float32Array(WORK * WORK);
  const regions = islands(
    (['hair.1', 'hair.2'] as const).flatMap((s) => hair[s].meshes.map((m) => headUvMesh(s, m))),
    WORK,
  );
  const used = regions.id;
  for (const c of HEAD_CELLS) {
    const sheet = c.sheet === 'eyes' ? eye : hair[c.sheet];
    lay(color, c, sheet.color);
    lay(normal, c, sheet.normal);
    for (let y = FINE * c.y; y < FINE * (c.y + c.height); y++)
      for (let x = FINE * c.x; x < FINE * (c.x + c.width); x++) {
        const i = y * WORK + x;
        palette[i] = HEAD_SHEETS.indexOf(c.sheet);
        if (c.sheet !== 'eyes') channel[i] = used[i] < 0 ? -1 : 0;
      }
    if (c.sheet !== 'eyes') continue;
    // All of the eye's cell is painted; what each texel is dyed as is read off the whole image.
    const inner = cellInner(c);
    const [w, h] = [FINE * inner.width, FINE * inner.height];
    const share = resample(
      { width: WORK, height: WORK, channels: 1, data: eye.toAccent },
      w,
      h,
      c.v,
      c.u,
    );
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (FINE * inner.y + y) * WORK + FINE * inner.x + x;
        const u = c.u[0] + ((x + 0.5) / w) * (c.u[1] - c.u[0]);
        const v = c.v[0] + ((y + 0.5) / h) * (c.v[1] - c.v[0]);
        const from = Math.floor(v * WORK) * WORK + Math.floor(u * WORK);
        used[i] = regions.count;
        channel[i] = eye.channel[from];
        toAccent[i] = channel[i] === 0 ? 0 : share.data[y * w + x];
      }
  }
  const eyes = HEAD_SHEETS.indexOf('eyes');
  const palettes = meanColors(color, channel, palette, HEAD_SHEETS.length, (i) => used[i] >= 0);
  palettes[eyes] = eye.palette;
  const partColors: Record<string, Partial<Record<DyeChannel, string>>> = {};
  for (const s of ['hair.1', 'hair.2'] as const)
    for (const style of hair[s].styles) partColors[style] = hexes(palettes[HEAD_SHEETS.indexOf(s)]);
  return {
    set: {
      id,
      // The eye's: brows and eyes come from one file, and hair is known by its own.
      colors: hexes(eye.palette),
      partColors: Object.fromEntries(
        Object.entries(partColors).sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
      source: { pack: 'bodies', file: 'Base Characters/Godot - UE/T_Eye_Brown.png' },
    },
    palettes,
    baked: bake({
      color,
      channel,
      palette,
      palettes,
      toAccent,
      from: nearestUsed(used, WORK, BLEED),
      normal,
      occlusion: null,
    }),
  };
}

/** The four trim sheets, stacked (`texturesAtlas.ts`), each region with its own colors. */
async function props(packs: string, id: string): Promise<MadeSet> {
  const at = (end: string) => packFile(packs, 'props', `Exports/glTF/${end}`);
  const stack = async (ending: string, load: (f: string) => Promise<Plane>) => {
    const out = plane(WORK, WORK, 3);
    for (const row of PROPS_ROWS) {
      const inner = rowInner(row);
      const part = resample(
        await load(at(`${row.sheet}_${ending}.png`)),
        WORK,
        2 * inner.height,
        row.v,
      );
      for (let y = 2 * row.y; y < 2 * (row.y + row.height); y++) {
        const from = Math.min(2 * inner.height - 1, Math.max(0, y - 2 * inner.y));
        out.data.set(part.data.subarray(from * WORK * 3, (from + 1) * WORK * 3), y * WORK * 3);
      }
    }
    return out;
  };
  const color = await stack('BaseColor', loadColor);
  const orm = await stack('ORM', loadData);
  const cells = propsAtlas();
  const vOf = (sheet: string, v: number) => {
    const c = cells[`${sheet}_BaseColor.png`];
    return c.v0 + v * c.scaleV;
  };
  // Each region of the table is an island; the gutters belong to the region beside them.
  const ids = new Int32Array(WORK * WORK).fill(-1);
  for (const row of PROPS_ROWS)
    PROPS.regions.forEach((r, n) => {
      if (r.sheet !== row.sheet) return;
      const inner = rowInner(row);
      for (let y = 2 * row.y; y < 2 * (row.y + row.height); y++) {
        const t = Math.min(1, Math.max(0, (y + 0.5 - 2 * inner.y) / (2 * inner.height)));
        const v = row.v[0] + t * (row.v[1] - row.v[0]);
        if (v < r.v[0] || v > r.v[1]) continue;
        for (let x = 0; x < WORK; x++)
          if (x + 0.5 >= r.u[0] * WORK && x + 0.5 < r.u[1] * WORK) ids[y * WORK + x] = n;
      }
    });
  const regions: Islands = {
    id: ids,
    count: PROPS.regions.length,
    parts: PROPS.regions.map((r) => new Set([r.name])),
  };
  if (ids.includes(-1)) throw new Error('The props regions leave a hole in the atlas');
  const byName = new Map(PROPS.regions.map((r) => [r.name, r]));
  const material = splitMaterials(
    [color],
    band(orm, 2),
    regions,
    PROPS.materials.map((m) => ({ ...m, at: m.at.map(([s, u, v]) => [u, vOf(s, v)] as const) })),
    (parts) => {
      const names = new Set([...parts].flatMap((p) => Object.keys(byName.get(p)!.channels)));
      return (m) => names.has(m);
    },
    { whole: 0.93, speck: 60 },
  );
  const channel = Int8Array.from(material, (m, i) =>
    channelIndex(PROPS.regions[ids[i]].channels[PROPS.materials[m].name]),
  );
  const palette = Int16Array.from(ids);
  const empty = PROPS.materials.findIndex((m) => m.name === 'empty');
  const palettes = meanColors(
    color,
    channel,
    palette,
    PROPS.regions.length,
    (i) => material[i] !== empty,
  );
  const partColors: Record<string, Partial<Record<DyeChannel, string>>> = {};
  for (const [part, use] of Object.entries(PROPS.parts)) {
    const own: Palette = {};
    for (const [region, channels] of Object.entries(use.regions))
      for (const c of channels) {
        const found = palettes[PROPS.regions.findIndex((r) => r.name === region)][c];
        if (!found) throw new Error(`props: ${region} has no ${c}`);
        const tint = use.tint?.[c] ?? [1, 1, 1];
        own[c] = [found[0] * tint[0], found[1] * tint[1], found[2] * tint[2]];
      }
    partColors[part] = hexes(own);
  }
  const of = (name: string) => palettes[PROPS.regions.findIndex((r) => r.name === name)];
  return {
    set: {
      id,
      colors: hexes({
        primary: of('haft').primary,
        secondary: of('strap').secondary,
        metal: of('metal').metal,
        accent: of('gold').accent,
      }),
      partColors,
      source: { pack: 'props', file: 'Exports/glTF/T_Trim_Props_BaseColor.png' },
    },
    palettes,
    baked: bake({
      color,
      channel,
      palette,
      palettes,
      from: Int32Array.from(material, (m, i) => (m === empty ? -1 : i)),
      normal: await stack('Normal', normals),
      occlusion: band(orm, 0),
    }),
  };
}
