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
import { toBoneProportions } from '../../src/game/character/appearance';
import type { Appearance } from '../../src/game/character/appearance';
import type { CharacterManifest, RigidMesh, SkinnedMesh } from '../../src/game/character/manifest';
import { peopleById } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import {
  BODY_REGIONS,
  DYE_CHANNELS,
  itemPalette,
  partCatalog,
  socketedItems,
} from '../../src/game/items';
import type { DyeChannel, Equipment, Item, Part } from '../../src/game/items';
import { readClipFile } from './clipsRead';

export const ASSETS = join(import.meta.dirname, '../../assets/characters');
export const OUT = join(import.meta.dirname, '../out/characters');
const MODULES = join(import.meta.dirname, '../../../../node_modules');

interface Dye {
  color: string;
  roughness: number;
  metalness: number;
}

/** What a cell shows. Parts may be named outright, or worn as items. */
export interface Figure {
  frame: BodyFrame;
  /** The heavy build's share. */
  build?: number;
  /** For the bones' proportions. */
  appearance?: Appearance;
  skin?: string;
  eyes?: string;
  hair?: string | null;
  beard?: string | null;
  hairColor?: string;
  /** Parts by id, with their dyes by channel (sRGB hex); the author's own where left out. */
  parts?: Record<string, Partial<Record<DyeChannel, string>>>;
  equipment?: Equipment;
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
  ) {
    this.rigs = {
      masculine: createRig(manifest.rigs.masculine),
      feminine: createRig(manifest.rigs.feminine),
    };
    this.parts = new Map(manifest.parts.map((p) => [p.id, p]));
  }

  /** `draft` puts the garments of `garments.preview.ts` in the place of the committed ones. */
  static async open(draft = false): Promise<Look> {
    const manifest = JSON.parse(
      readFileSync(join(ASSETS, 'manifest.json'), 'utf8'),
    ) as CharacterManifest;
    const file = await readClipFile(join(ASSETS, manifest.files.clips), manifest.clips);
    const drafts = new Set<string>();
    if (draft) {
      const made = JSON.parse(readFileSync(join(OUT, 'garments.json'), 'utf8')) as {
        skinned: SkinnedMesh[];
        parts: Part[];
      };
      const add = <T extends { id: string }>(list: readonly T[], more: readonly T[]) => [
        ...list.filter((x) => !more.some((y) => y.id === x.id)),
        ...more,
      ];
      manifest.skinned = add(manifest.skinned, made.skinned);
      manifest.parts = add(manifest.parts, made.parts);
      for (const m of made.skinned) drafts.add(m.id);
    }
    return new Look(manifest, file.rig, file.clips, (m) =>
      drafts.has(m.id)
        ? `out/garments-${m.frame}.glb`
        : `assets/${manifest.files.skinned[m.frame]}`,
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
    const paths = { mask: `assets/${set.mask}`, surface: `assets/${set.surface}` };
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
    const people = c.appearance && peopleById(c.appearance.people);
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

    const pieces: object[] = [];
    const skinned = (
      part: string,
      dyes: Partial<Record<DyeChannel, Dye>>,
      feel: Omit<Dye, 'color'>,
    ): boolean => {
      const mesh = m.skinned.find((s) => s.part === part && s.frame === c.frame);
      if (!mesh) return false;
      pieces.push({
        glb: this.glbOf(mesh),
        node: mesh.id + level,
        ...this.dyes(mesh, dyes, feel),
        hide: part === 'body' ? hide : [],
        build: mesh.build ? (c.build ?? 0) : 0,
        double: mesh.doubleSided,
      });
      return true;
    };
    const a = c.appearance;
    const painted = m.textures.find((t) => t.id === `body.${c.frame}`)!.colors;
    const skin = c.skin ?? painted.primary!;
    skinned(
      'body',
      {
        primary: { color: skin, ...FEEL.skin },
        accent: { color: lipColor(skin, painted), ...FEEL.skin },
      },
      FEEL.cloth,
    );
    const hairColor = {
      primary: { color: c.hairColor ?? a?.hair.color ?? '#46301f', ...FEEL.hair },
    };
    for (const id of [c.hair, c.beard])
      if (id && !m.skinned.some((s) => s.part === id)) throw new Error(`look: no hair ${id}`);
    skinned('eyes', { primary: { color: c.eyes ?? a?.eyes ?? '#5a3a1f', ...FEEL.eye } }, FEEL.eye);
    skinned('brows', hairColor, FEEL.hair);
    if (c.hair && !covered.has('hair')) skinned(c.hair, hairColor, FEEL.hair);
    if (c.beard) skinned(c.beard, hairColor, FEEL.hair);

    const rigid = (
      parts: readonly Part[],
      dyes: Partial<Record<DyeChannel, Dye>>,
      socket: string,
      type?: string,
    ) => {
      const frame = socketFor(m.sockets[c.frame], socket, type);
      if (!frame) throw new Error(`look: no socket ${socket}`);
      const at = rig.index(frame.bone) * 16;
      const place = times(matrices.subarray(at, at + 16), ofPose(frame.position, frame.rotation));
      for (const { mesh, offset } of assembleItem(parts, m.rigid)) {
        const own = Object.fromEntries(
          DYE_CHANNELS.map((ch) => [ch, dyes[mesh.dyes?.[ch] ?? ch]] as const).filter((d) => d[1]),
        ) as Partial<Record<DyeChannel, Dye>>;
        pieces.push({
          glb: `assets/${m.files.rigid}`,
          node: mesh.id + (c.lod ? '.lod1' : ''),
          ...this.dyes(mesh, own, FEEL.cloth),
          matrix: times(place, ofPose(offset, [0, 0, 0, 1])),
          double: false,
        });
      }
    };
    for (const { part, dyes } of worn)
      if (!skinned(part.id, dyes, FEEL.cloth)) rigid([part], dyes, part.slot);
    for (const { item, socket } of held)
      rigid(partsOf(item, this.parts), itemPalette(item).channels, socket, item.type);
    const from = c.bone ? rig.index(c.bone) * 16 + 12 : -1;
    const center = c.center ?? (c.bone ? [0, 0, 0] : [0, 0.95, 0]);
    return {
      pieces,
      palette: Array.from(palette),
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
    if (!existsSync(path)) {
      a.writeHead(404).end();
      return;
    }
    a.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    a.end(readFileSync(path));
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
