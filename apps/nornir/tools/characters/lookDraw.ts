/**
 * Draws characters from the committed assets and their manifest (P-051), as a page would build
 * them: the meshes an appearance and its gear name, the body without the regions the gear covers,
 * the dyes of the items, the held things in their sockets, and a pose of the game's pose core.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import ts from 'typescript';
import {
  buildClip,
  createModelPose,
  createPose,
  createProportions,
  createRig,
  forwardKinematics,
  modelMatrices,
  sampleClip,
  skinningPalette,
} from '../../src/game/animation';
import type { ClipSource, Rig } from '../../src/game/animation';
import {
  assembleItem,
  lipColor,
  rigProportions,
  socketFor,
} from '../../src/game/character/assembly';
import {
  buildShare,
  faceOf,
  lookParts,
  NONE,
  skinColor,
  toBoneProportions,
} from '../../src/game/character/appearance';
import type { Appearance } from '../../src/game/character/appearance';
import type {
  CharacterManifest,
  RigidMesh,
  SkinnedMesh,
  TextureSet,
} from '../../src/game/character/manifest';
import { FACE_LANDMARKS } from '../../src/game/character/face';
import type { Face } from '../../src/game/character/face';
import { bodyById } from '../../src/game/character/shapes';
import type { BodyFrame } from '../../src/game/character/peoples';
import {
  BODY_REGIONS,
  DYE_CHANNELS,
  itemPalette,
  partCatalog,
  socketedItems,
} from '../../src/game/items';
import type { DyeChannel, Equipment, Item, Part } from '../../src/game/items';
import { addPosture, layPosture } from '../../src/game/character/posture';
import { readAllClips } from './clipsRead';
import { readPacked } from './files';

export const ASSETS = join(import.meta.dirname, '../../assets/characters');
export const OUT = join(import.meta.dirname, '../out/characters');
/** What drafts there may be: the records' file and the meshes' name. */
const DRAFTS = [
  ['garments.json', 'garments'],
  ['drafts.json', 'draft'],
] as const;
const MODULES = join(import.meta.dirname, '../../../../node_modules');

interface Dye {
  color: string;
  roughness: number;
  metalness: number;
}

/** What a cell shows. Parts may be named outright, or worn as items. */
export interface Figure {
  frame: BodyFrame;
  /** The heavy build's share; the appearance's own where left out. */
  build?: number;
  /** A whole character: its proportions, parts, colors and face. What else is given overrides it. */
  appearance?: Appearance;
  face?: Face;
  skin?: string;
  eyes?: string;
  hair?: string | null;
  beard?: string | null;
  hairColor?: string;
  /** Parts by id, with their dyes by channel (sRGB hex); the author's own where left out. */
  parts?: Record<string, Partial<Record<DyeChannel, string>>>;
  equipment?: Equipment;
  /** Without its people's posture. */
  upright?: boolean;
  clip?: string;
  /** Share of the clip's length. */
  at?: number;
  lod?: number;
}
export interface Cell extends Figure {
  yaw?: number;
  pitch?: number;
  /** The middle of the picture: a point in the figure's space, or from `bone` where one is named. */
  center?: readonly [number, number, number];
  bone?: string;
  size?: number;
  /** Gray, for the shape alone. */
  plain?: boolean;
  /** Paints what is seen from its back green: a hole wherever the mesh draws one side only. */
  holes?: boolean;
}
export interface Sheet {
  width: number;
  height: number;
  columns: number;
  cells: readonly Cell[];
}

const FEEL: Record<'skin' | 'cloth' | 'metal' | 'hair' | 'eye', Omit<Dye, 'color'>> = {
  skin: { roughness: 0.65, metalness: 0 },
  cloth: { roughness: 0.85, metalness: 0 },
  metal: { roughness: 0.45, metalness: 0.8 },
  hair: { roughness: 0.7, metalness: 0 },
  eye: { roughness: 0.3, metalness: 0 },
};

export class Look {
  private readonly rigs: Record<BodyFrame, Rig>;
  readonly parts: ReadonlyMap<string, Part>;

  private constructor(
    readonly manifest: CharacterManifest,
    private readonly clipRig: Rig,
    private readonly clips: ReadonlyMap<string, ClipSource>,
    private readonly glbOf: (m: SkinnedMesh) => string,
    private readonly folderOf: (t: TextureSet) => string,
  ) {
    this.rigs = {
      masculine: createRig(manifest.rigs.masculine),
      feminine: createRig(manifest.rigs.feminine),
    };
    this.parts = new Map(manifest.parts.map((p) => [p.id, p]));
  }

  /** `draft` puts what the last trial runs made in the place of the committed parts. */
  static async open(draft = false): Promise<Look> {
    const manifest = JSON.parse(
      readFileSync(join(ASSETS, 'manifest.json'), 'utf8'),
    ) as CharacterManifest;
    const file = await readAllClips(manifest);
    const drafts = new Map<string, string>();
    const add = <T extends { id: string }>(list: readonly T[], more: readonly T[] = []) => [
      ...list.filter((x) => !more.some((y) => y.id === x.id)),
      ...more,
    ];
    // Our own garments of `garments.preview.ts`, the troll of `troll.preview.ts`.
    for (const [name, glb] of draft ? DRAFTS : []) {
      if (!existsSync(join(OUT, name))) continue;
      const made = JSON.parse(readFileSync(join(OUT, name), 'utf8')) as {
        skinned: SkinnedMesh[];
        parts: Part[];
        textures?: TextureSet[];
      };
      manifest.skinned = add(manifest.skinned, made.skinned);
      manifest.parts = add(manifest.parts, made.parts);
      manifest.textures = add(manifest.textures, made.textures);
      for (const m of made.skinned) drafts.set(m.id, `out/${glb}-${m.frame}.glb`);
      for (const t of made.textures ?? []) drafts.set(t.id, 'out/');
    }
    return new Look(
      manifest,
      file.rig,
      file.clips,
      (m) => drafts.get(m.id) ?? `assets/${manifest.files[m.file]}`,
      (t) => drafts.get(t.id) ?? 'assets/',
    );
  }

  catalog() {
    return partCatalog(this.manifest.parts);
  }

  private dyes(
    { texture, source }: SkinnedMesh | RigidMesh,
    own: Partial<Record<DyeChannel, Dye>>,
    feel: Omit<Dye, 'color'>,
  ) {
    const set = this.manifest.textures.find((t) => t.id === texture)!;
    const file = basename(source.file, extname(source.file));
    const colors = { ...set.colors, ...set.partColors?.[file] };
    const paths = {
      mask: this.folderOf(set) + set.mask,
      surface: this.folderOf(set) + set.surface,
    };
    const dyes = DYE_CHANNELS.map(
      (c) =>
        own[c] ?? {
          color: colors[c] ?? colors.primary!,
          ...(c === 'metal' ? FEEL.metal : feel),
        },
    );
    return { ...paths, dyes };
  }

  /** A cell in the numbers the page draws. */
  figure(c: Cell) {
    const m = this.manifest;
    const rig = this.rigs[c.frame];
    const level = c.lod ? `.lod${c.lod}` : '';
    // ---- The pose ----
    const people = c.appearance && bodyById(c.appearance.people);
    const bones =
      c.appearance && people ? rigProportions(toBoneProportions(c.appearance, people)) : {};
    const body = createProportions(rig, { bones });
    const pose = createPose(rig);
    if (c.clip) {
      const source = this.clips.get(c.clip);
      if (!source) throw new Error(`look: no clip ${c.clip}`);
      const clip = buildClip(rig, source, { from: this.clipRig });
      sampleClip(clip, rig, (c.at ?? 0) * clip.duration * (1 - 1e-6), pose);
    }
    if (people) addPosture(rig, layPosture(rig, people.posture), pose, c.upright ? 0 : 1);
    const model = createModelPose(rig);
    forwardKinematics(rig, pose, body, model);
    const matrices = new Float32Array(rig.count * 16);
    modelMatrices(model, body, matrices);
    const palette = new Float32Array(rig.count * 16);
    skinningPalette(rig, matrices, palette);
    modelMatrices(model, body, matrices, false);

    // ---- What is worn ----
    const worn: { part: Part; dyes: Partial<Record<DyeChannel, Dye>> }[] = [];
    const plainDyes = (own: Partial<Record<DyeChannel, string>>) =>
      Object.fromEntries(
        Object.entries(own).map(([k, color]) => [
          k,
          { color, ...(k === 'metal' ? FEEL.metal : FEEL.cloth) },
        ]),
      );
    for (const [id, own] of Object.entries(c.parts ?? {})) {
      const part = this.parts.get(id);
      if (!part) throw new Error(`look: no part ${id}`);
      worn.push({ part, dyes: plainDyes(own) });
    }
    const held = c.equipment ? socketedItems(c.equipment) : [];
    for (const item of Object.values(c.equipment?.items ?? {})) {
      if (held.some((h) => h.item === item)) continue;
      const dyes = itemPalette(item).channels;
      for (const id of item.parts) worn.push({ part: this.parts.get(id)!, dyes });
    }
    const covered = new Set(worn.flatMap((w) => w.part.covers));
    const hide = [...covered].map((r) => BODY_REGIONS.indexOf(r));

    const a = c.appearance;
    const fur = a && people?.surface.furs?.[a.skin.index];
    const face = c.face ?? (a && people && !fur ? faceOf(a, people) : {});
    const build = c.build ?? (a && people ? buildShare(a, people) : 0);
    const pieces: object[] = [];
    const skinned = (
      part: string,
      dyes: Partial<Record<DyeChannel, Dye>>,
      feel: Omit<Dye, 'color'>,
      body = false,
    ): boolean => {
      const mesh = m.skinned.find((s) => s.part === part && s.frame === c.frame);
      if (!mesh) return false;
      pieces.push({
        glb: this.glbOf(mesh),
        node: mesh.id + level,
        ...this.dyes(mesh, dyes, feel),
        hide: body ? hide : [],
        build: mesh.build ? build : 0,
        double: mesh.doubleSided,
      });
      return true;
    };
    const painted = m.textures.find((t) => t.id === `body.${c.frame}`)!.colors;
    const skin = c.skin ?? (a && people ? skinColor(a, people) : painted.primary!);
    for (const id of [c.hair, c.beard])
      if (id && !m.skinned.some((s) => s.part === id)) throw new Error(`look: no hair ${id}`);
    const primary = {
      skin: { color: skin, ...FEEL.skin },
      hair: { color: c.hairColor ?? a?.hair.color ?? '#46301f', ...FEEL.hair },
      eyes: { color: c.eyes ?? a?.eyes ?? '#5a3a1f', ...FEEL.eye },
    };
    const accent = { color: lipColor(skin, painted), ...FEEL.skin };
    const feel = {
      skin: FEEL.cloth,
      hair: FEEL.hair,
      eyes: FEEL.eye,
      own: FEEL.cloth,
      hide: FEEL.cloth,
    };
    const shown =
      a && people
        ? lookParts(
            {
              ...a,
              hair: { ...a.hair, style: c.hair === undefined ? a.hair.style : (c.hair ?? NONE) },
              facialHair: c.beard === undefined ? a.facialHair : (c.beard ?? NONE),
            },
            people,
          )
        : [
            { part: 'body', dye: 'skin' as const, body: true },
            { part: 'eyes', dye: 'eyes' as const, body: false },
            ...['brows', c.hair, c.beard].flatMap((part) =>
              part ? [{ part, dye: 'hair' as const, body: false }] : [],
            ),
          ];
    for (const { part, dye, body } of shown) {
      const hairy =
        part === (c.hair ?? a?.hair.style) ||
        people?.extras.some((e) => e.id === part && e.replaces.includes('hair'));
      if (hairy && covered.has('hair')) continue;
      const own: Partial<Record<DyeChannel, Dye>> =
        fur && dye === 'hair'
          ? {
              ...plainDyes({ primary: fur.coat, secondary: fur.pale, accent: fur.bare }),
              metal: { color: fur.horn, ...FEEL.cloth },
            }
          : dye === 'skin'
            ? { primary: primary.skin, accent }
            : dye === 'own' || dye === 'hide'
              ? {}
              : { primary: primary[dye] };
      if (!skinned(part, own, feel[dye], body) && part !== NONE)
        console.warn(`look: no ${part}, ${c.frame}`);
    }

    const rigid = (
      parts: readonly Part[],
      dyes: Partial<Record<DyeChannel, Dye>>,
      socket: string,
      type?: string,
      held = { size: 1, reach: 1 },
    ) => {
      const frame = socketFor(m.sockets[c.frame], socket, type);
      if (!frame) throw new Error(`look: no socket ${socket}`);
      const at = rig.index(frame.bone) * 16;
      const place = times(
        matrices.subarray(at, at + 16),
        ofPose(
          frame.position.map((v) => v * held.reach),
          frame.rotation,
        ),
      );
      for (const { mesh, offset } of assembleItem(parts, m.rigid)) {
        const own = Object.fromEntries(
          DYE_CHANNELS.map((ch) => [ch, dyes[mesh.dyes?.[ch] ?? ch]] as const).filter((d) => d[1]),
        ) as Partial<Record<DyeChannel, Dye>>;
        pieces.push({
          glb: `assets/${m.files[mesh.file]}`,
          node: mesh.id + (c.lod ? '.lod1' : ''),
          ...this.dyes(mesh, own, FEEL.cloth),
          matrix: times(
            place,
            ofPose(
              offset.map((v) => v * held.size),
              [0, 0, 0, 1],
            ).map((v, i) => (i % 5 === 0 && i < 15 ? v * held.size : v)),
          ),
          double: false,
        });
      }
    };
    for (const { part, dyes } of worn)
      if (!skinned(part.id, dyes, FEEL.cloth)) rigid([part], dyes, part.slot);
    for (const { item, socket } of held) {
      const { size, hand, trunk } = people?.held ?? { size: 1, hand: 1, trunk: 1 };
      const reach = socket.startsWith('hand') ? hand : trunk;
      rigid(partsOf(item, this.parts), itemPalette(item).channels, socket, item.type, {
        size,
        reach,
      });
    }
    const from = c.bone ? rig.index(c.bone) * 16 + 12 : -1;
    const center = c.center ?? (c.bone ? [0, 0, 0] : [0, 0.95, 0]);
    return {
      pieces,
      palette: Array.from(palette),
      face: { marks: FACE_LANDMARKS[face.head ?? c.frame], features: face },
      yaw: c.yaw ?? 0.4,
      pitch: c.pitch ?? 0,
      center: center.map((v, k) => v + (from < 0 ? 0 : matrices[from + k])),
      size: c.size ?? 2.1,
      plain: c.plain ?? false,
      holes: c.holes ?? false,
    };
  }
}

const partsOf = (item: Item, parts: ReadonlyMap<string, Part>): Part[] =>
  item.parts.map((id) => parts.get(id)!);

function ofPose(t: readonly number[], [x, y, z, w]: readonly number[]): number[] {
  return [
    ...[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0],
    ...[2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0],
    ...[2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0],
    ...[t[0], t[1], t[2], 1],
  ];
}

function times(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  return Array.from({ length: 16 }, (_, i) =>
    [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0),
  );
}

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.webp': 'image/webp',
};

/** Serves the page, the assets, the drafts and three.js to this machine only. */
function serve(): Promise<Server> {
  const roots: Record<string, string> = { assets: ASSETS, out: OUT, nm: MODULES };
  const server = createServer((q, a) => {
    const [, root, ...rest] = decodeURIComponent((q.url ?? '/').split('?')[0]).split('/');
    const path = root
      ? join(roots[root] ?? '/none', normalize('/' + rest.join('/')))
      : join(import.meta.dirname, 'lookPage.html');
    if (root === 'face.js') {
      const source = readFileSync(join(import.meta.dirname, '../../src/game/character/face.ts'));
      const { outputText } = ts.transpileModule(source.toString(), {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
      });
      a.writeHead(200, { 'content-type': 'text/javascript' }).end(outputText);
      return;
    }
    if (!existsSync(path)) {
      a.writeHead(404).end();
      return;
    }
    a.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    a.end(readPacked(path));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

/** Draws each sheet to a PNG with Chromium's software WebGL. */
export async function drawSheets(
  look: Look,
  sheets: Record<string, Sheet>,
  folder: string,
): Promise<void> {
  const server = await serve();
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await page.waitForFunction('window.ready');
    for (const [name, sheet] of Object.entries(sheets)) {
      await page.setViewportSize({ width: sheet.width, height: sheet.height });
      const data = { ...sheet, cells: sheet.cells.map((c) => look.figure(c)) };
      await page.evaluate(
        (d) => (window as unknown as { draw: (d: unknown) => Promise<void> }).draw(d),
        data,
      );
      await page.locator('canvas').screenshot({ path: join(folder, `${name}.png`) });
      if (errors.length > 0) throw new Error(`${name}: ${errors.join('\n')}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}
