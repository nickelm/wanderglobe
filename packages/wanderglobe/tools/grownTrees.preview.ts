/**
 * The grown trees (P-078, WP-2.248), headless on a plain under the engine's own light: no world,
 * nothing placed. A shot is drawn once for each tree named, or once for all of them where it is a row
 * or a stand.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grownTrees.preview.ts
 *   env: TREES (ids, kinds or `all`: `oak,birch-old`; `today` adds today's tree of the same kind),
 *        SHOTS (names below, comma separated), W × H (960 × 544; W a multiple of 64),
 *        SHEET=n (the frames of the run on one sheet, n across, instead of a file each), TAG (its name),
 *        KIT=<glb>[,<glb>…] (other builds of the trees), OUT (tools/out/trees), POST=0,
 *        FORM=0|1 (one form at every distance; else near to 40 m and middle beyond), TURN=degrees,
 *        SCALE=n (the camera's distance and height over the tree's own frame), AT=x,y,up,x,y,up[,fov]
 *        (a shot `at`), SUN=elevation,azimuth, WARM=°C (the season: 18 summer, 8.5 fall, -5 winter),
 *        WALK=x,y,x,y,speed (a figure that walks from one point to the other, whom the low boughs give
 *        way to, WP-2.228c; at speed 0 it stands at the second) with FILM=n[,from,to] (frames on the way, and the shares of it between which they are) and
 *        BEND=0 (they do not), WIND=m/s and TIME=s (its clock), HOUSES=1 (a cottage beside it, for SHOTS=house),
 *        COUNT=1 (overdraw: layers a pixel of the trees is drawn, run and lit), TIMES=n
 *        (a frame's time on this adapter, the trees' share of it)
 *
 * Files: `<shot>-<tree>.png`. On a software adapter the times only compare the trees.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { Matrix4, Mesh, Vector3 } from 'three/webgpu';
import type { InstancedBufferGeometry, Node, Object3D } from 'three/webgpu';
import { float } from 'three/tsl';
import { Vec3d } from '../src/core/vec3d';
import { parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import type { GrownTree } from '../src/render/common/models/treeKit';
import { ForestLayer } from '../src/render/world/forest/forestLayer';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import {
  GROWN_KINDS,
  grownGeometry,
  grownLeafAtlas,
  grownMesh,
  grownTreeMaterial,
  treeWind,
} from '../src/render/world/forest/grownTree';
import type { GrownTreeMaterial } from '../src/render/world/forest/grownTree';
import {
  libraryModel,
  litModelMaterial,
  modelGeometry,
} from '../src/render/common/models/threeModel';
import { showPassers } from '../src/render/world/ground/passerBend';
import { Passers } from '../src/render/world/ground/passers';
import { WARMEST_PHASE } from '../src/render/common/seasons';
import { hash01 } from '../src/render/common/kit/cellMesh';
import { INSTANCE_FLOATS } from '../src/world/placement/trees';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { KitStage, planOfParts, record, roll } from './grownKit.scene';
import { readKit } from './kitDisk';
import { crownLayers } from './grownOakCount';
import { encodePng } from './png';

const env = process.env;
const W = Number(env.W ?? 960);
const H = Number(env.H ?? 544);
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'trees');
/** Where the near form gives way to the middle one (m). */
const NEAR = 40;

type P3 = [number, number, number];
interface Shot {
  /** Where the eye stands and looks, in the frame of a tree of 14 m; a tree's own size scales it. */
  from: P3;
  to: P3;
  fov?: number;
  sun?: [number, number];
  /** °C at the tree: the season. */
  warm?: number;
  /** Not one tree but all that are named: side by side, or as a wood. */
  many?: 'row' | 'stand';
  /** Meters as they are, whatever the tree's size. */
  fixed?: boolean;
}
const NOON: [number, number] = [50, 215];
const LOW: [number, number] = [9, 262];
const AGAINST: [number, number] = [8, 12];
const FALL = 8.4;
const WINTER = -5;
const ROW: Shot = { from: [0, -30, 1.7], to: [0, 0, 7.4], fov: 40, many: 'row' };
const STAND: Shot = { from: [3, -58, 1.7], to: [0, 0, 6.5], fov: 55, many: 'stand' };
const SHOTS: Record<string, Shot> = {
  d5: { from: [1.2, -5, 1.7], to: [0, 0, 3.1], fov: 60, fixed: true },
  whole: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 46 },
  wholelow: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 46, sun: LOW },
  d20: { from: [0, -20, 1.7], to: [0, 0, 7], fov: 50, fixed: true },
  d40: { from: [0, -40.5, 1.7], to: [0, 0, 7], fov: 30, fixed: true },
  d150: { from: [0, -150, 1.7], to: [0, 0, 7], fov: 12, fixed: true },
  low: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, sun: LOW },
  against: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, sun: AGAINST },
  fall: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, warm: FALL },
  falllow: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, sun: LOW, warm: FALL },
  winter: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, warm: WINTER },
  below: { from: [2.4, -2.2, 1.7], to: [0.2, 1.4, 8.5], fov: 75, fixed: true },
  belowlow: { from: [2.4, -2.2, 1.7], to: [0.2, 1.4, 8.5], fov: 75, sun: LOW, fixed: true },
  under: { from: [6.5, -6, 1.7], to: [-1, 1, 5.5], fov: 70, fixed: true },
  leaves: { from: [7, -9.5, 1.7], to: [4.5, -4.5, 6], fov: 45 },
  house: { from: [-5, -23, 1.7], to: [4.5, 0, 6.2], fov: 52, sun: [24, 245], fixed: true },
  row: ROW,
  rowlow: { ...ROW, sun: LOW },
  rowagainst: { ...ROW, sun: AGAINST },
  rowfall: { ...ROW, warm: FALL },
  rowwinter: { ...ROW, warm: WINTER },
  stand: STAND,
  standin: { from: [5.5, -20, 1.7], to: [2, 0, 4.5], fov: 65, many: 'stand' },
  standfar: { from: [0, -190, 14], to: [0, 0, 8], fov: 24, many: 'stand' },
  standlow: { ...STAND, sun: LOW },
  standfall: { ...STAND, warm: FALL },
  standwinter: { ...STAND, warm: WINTER },
};

/** A tree on the plain: x, y, scale, angle, shade, and which of the trees it is. */
type Spot = [number, number, number, number, number, number];
const TURN = (Number(env.TURN ?? 0) * Math.PI) / 180;

/** The trees side by side, each with room for its crown; also how wide the row is (m). */
function row(trees: readonly GrownTree[]): { spots: Spot[]; wide: number } {
  const spots: Spot[] = [];
  let x = 0;
  trees.forEach((t, i) => {
    const half = Math.max(t.about.spread, 2.6) + 0.5;
    spots.push([x + half, 0, 1, TURN, 1, i]);
    x += 2 * half;
  });
  for (const s of spots) s[0] -= x / 2;
  return { spots, wide: x };
}

/** About sixty trees on the forest's jittered lattice of 11 m, turned, scaled and shaded. */
function stand(kinds: number): Spot[] {
  const out: Spot[] = [];
  for (let j = -4; j <= 4; j++)
    for (let i = -4; i <= 4; i++) {
      const k = (j + 4) * 9 + i + 4;
      const [x, y] = [(i + (hash01(k, 1) - 0.5) * 0.5) * 11, (j + (hash01(k, 2) - 0.5) * 0.5) * 11];
      if (x * x + y * y > 48 * 48) continue;
      const scale = 0.85 + 0.3 * hash01(k, 3);
      const which = Math.min(kinds - 1, Math.floor(hash01(k, 6) * kinds));
      out.push([x, y, scale, hash01(k, 4) * 6.283, 0.88 + 0.24 * hash01(k, 5), which]);
    }
  return out;
}

it('draws the grown trees', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  mkdirSync(OUT, { recursive: true });
  const head = await headlessRenderer(gpu.device, W, H, 4);
  const stage = new KitStage(head.renderer, env.POST !== '0');
  stage.camera.aspect = W / H;
  if (env.HOUSES === '1') {
    const kit = readKit('medieval-north');
    if (kit) stage.layer.setKit(kit.kit, kit.manifest);
    const house = record(3, 'cottage', 14.5, 5, 0.25);
    stage.layer.setPlan(0, stage.frame, planOfParts({ houses: [house] }), roll);
  }

  const trees = new Map<string, GrownTree>();
  for (const file of env.KIT?.split(',') ?? [fileURLToPath(treeKitUrl())]) {
    const bytes = readFileSync(file);
    const at = [bytes.byteOffset, bytes.byteOffset + bytes.byteLength] as const;
    for (const [id, t] of parseTrees(bytes.buffer.slice(...at) as ArrayBuffer)) trees.set(id, t);
  }
  const asked = (env.TREES ?? 'oak-grown').split(',');
  const withToday = asked.includes('today');
  const order = ['young', 'grown', 'broad', 'old'];
  const shown = asked
    .filter((a) => a !== 'today')
    .flatMap((a) =>
      [...trees.values()]
        .filter((t) => a === 'all' || t.id === a || t.about.kind === a)
        .sort((p, q) => order.indexOf(p.id.split('-')[1]!) - order.indexOf(q.id.split('-')[1]!)),
    );
  if (!shown.length) throw new Error(`no tree "${env.TREES}"; known: ${[...trees.keys()]}`);
  const wind = treeWind();
  const { east, north } = stage.frame;
  wind.velocity.value
    .set(east[0] + 0.4 * north[0], east[1] + 0.4 * north[1], east[2] + 0.4 * north[2])
    .setLength(Number(env.WIND ?? 0));
  wind.time.value = Number(env.TIME ?? 0);
  const materials = new Map<string, GrownTreeMaterial>();
  const materialOf = (kind: string) => {
    let m = materials.get(kind);
    if (!m) {
      m = grownTreeMaterial({
        lighting: stage.lighting,
        climate: stage.climate,
        land: stage.land,
        exaggeration: float(1) as Node<'float'>,
        wind,
        ...GROWN_KINDS[kind]!,
        multisampled: true,
      });
      materials.set(kind, m);
    }
    return m;
  };
  const forms = new Map(shown.map((t) => [t.id, t.forms.map(grownGeometry)]));
  // Today's trees, from the forest layer itself on a terrain that only has an exaggeration.
  const today = new ForestLayer(
    { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
    stage.lighting,
    stage.climate,
    stage.land,
  );
  const layer = today as unknown as {
    build(inst: object): object;
    listMeshes(tile: object, list: object): (Mesh | null)[];
  };

  const origin = stage.point(0, 0, roll(0, 0));
  const write = (g: InstancedBufferGeometry, spots: Spot[]) => {
    spots.forEach(([x, y, scale, angle, shade], i) => {
      const p = stage.point(x, y, roll(x, y));
      const u = p.clone().normalize();
      const put = (name: string, v: number[]) =>
        (g.getAttribute(name).array as Float32Array).set(v, i * v.length);
      put('iBase', [p.x - origin.x, p.y - origin.y, p.z - origin.z]);
      put('iUp', [u.x, u.y, u.z]);
      put('iParams', [0, scale, angle, shade]);
    });
    g.instanceCount = spots.length;
  };
  const byForm = (spots: Spot[], eye: P3, edge: number) => {
    const one = env.FORM === undefined ? null : Number(env.FORM);
    const lod = (s: Spot) => one ?? (Math.hypot(s[0] - eye[0], s[1] - eye[1]) < edge ? 0 : 1);
    return [0, 1].map((k) => spots.filter((s) => lod(s) === k));
  };
  const grown = (list: readonly GrownTree[], spots: Spot[], eye: P3) =>
    list.flatMap((t, i) =>
      byForm(
        spots.filter((s) => s[5] === i),
        eye,
        NEAR + 1,
      ).flatMap((some, k) => {
        if (!some.length) return [];
        const mesh = grownMesh(forms.get(t.id)![k]!, materialOf(t.about.kind), some.length);
        write(mesh.geometry as InstancedBufferGeometry, some);
        return [mesh];
      }),
    );
  const old = (kind: string, spots: Spot[], eye: P3) =>
    byForm(spots, eye, today.lodDistance.value).flatMap((list, k) => {
      if (!list.length) return [];
      const key = `tree-${kind}/whole`;
      const data = new Float32Array(INSTANCE_FLOATS * list.length);
      const tile = layer.build({
        lists: new Map([[key, data]]),
        origin: origin.clone(),
        part: {},
      });
      const mesh = layer.listMeshes(tile, { key, kind: `tree-${kind}`, data })[k];
      if (!mesh) return [];
      mesh.removeFromParent();
      mesh.visible = true;
      write(mesh.geometry as InstancedBufferGeometry, list);
      return [mesh];
    });
  const walk = env.WALK?.split(',').map(Number) as [number, number, number, number, number];
  const [film, first, last] = [...(env.FILM ?? '1').split(',').map(Number), 0, 1] as P3;
  const walker = walk
    ? new Mesh(modelGeometry(libraryModel('figure-walker')), litModelMaterial(stage.lighting))
    : null;
  /** Stands the figure where it is in frame `k` of the film, and sways the boughs as it came there. */
  const passer = (k: number) => {
    if (!walker) return;
    const [x0, y0, x1, y1, speed] = walk;
    const long = Math.hypot(x1 - x0, y1 - y0);
    const gone = long * (film > 1 ? first + ((last - first) * k) / (film - 1) : 1);
    const at = (d: number) => {
      const s = speed > 0 ? Math.max(0, d) / long : 1;
      const [x, y] = [x0 + (x1 - x0) * s, y0 + (y1 - y0) * s];
      return stage.point(x, y, roll(x, y));
    };
    const passers = new Passers();
    passers.enabled = env.BEND !== '0';
    for (let j = speed > 0 ? Math.ceil((60 * gone) / speed) : 0; j >= 0; j--) {
      passers.set([{ feet: at(gone - (j * speed) / 60), radius: 0.35, height: 1.8 }]);
      passers.update(stage.eye, 1 / 60);
    }
    showPassers(passers);
    const feet = at(gone);
    const up = new Vector3(feet.x, feet.y, feet.z).normalize();
    const [a, b] = [stage.point(x0, y0, 0), stage.point(x1, y1, 0)];
    const on = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z).projectOnPlane(up).normalize();
    walker.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(on, up, on.clone().cross(up)));
    relative(walker, feet);
  };
  const relative = (o: Object3D, at: Vec3d) =>
    o.position.set(at.x - stage.eye.x, at.y - stage.eye.y, at.z - stage.eye.z);

  if (env.AT) {
    const n = env.AT.split(',').map(Number);
    SHOTS.at = { from: n.slice(0, 3) as P3, to: n.slice(3, 6) as P3, fov: n[6] ?? 50 };
  }
  const names = (env.SHOTS ?? 'whole').split(',');
  const frames: Uint8Array[] = [];
  const tris = (m: Mesh) =>
    (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
  for (const name of names) {
    const shot = SHOTS[name];
    if (!shot) throw new Error(`no shot "${name}"; known: ${Object.keys(SHOTS)}`);
    const sun = (env.SUN?.split(',').map(Number) as [number, number]) ?? shot.sun ?? NOON;
    stage.setSun(...sun);
    // The stage's climate is 12 °C the year round, seen at the turn between its seasons.
    stage.land.seasonPhase.value = WARMEST_PHASE + 0.25;
    stage.land.temperatureOffset.value = Number(env.WARM ?? shot.warm ?? 18) - 12;
    if (env.HOUSES === '1') stage.settle();
    // What a frame shows: its name, its trees and where they stand, and where the eye does.
    interface Frame {
      name: string;
      list: GrownTree[];
      spots: Spot[];
      from: P3;
      to: P3;
      fov?: number;
      old?: string;
    }
    const jobs: Frame[] = [];
    const tag = env.TAG ?? asked.join('+');
    if (shot.many === 'stand')
      jobs.push({ ...shot, name: tag, list: shown, spots: stand(shown.length) });
    else if (shot.many === 'row') {
      // As far back as the row is wide.
      const { spots, wide } = row(shown);
      const tall = Math.max(...shown.map((t) => t.about.height));
      const half = Math.tan(((shot.fov ?? 40) * Math.PI) / 360);
      const back = Math.max((wide / 2 + 1) / (half * (W / H)), (tall * 0.62) / half);
      const [from, to]: P3[] = [
        [0, -back, 1.7],
        [0, 0, tall * 0.46],
      ];
      jobs.push({ name: tag, list: shown, spots, from, to, fov: shot.fov });
    } else
      for (const t of shown) {
        const k = shot.fixed
          ? 1
          : (Number(env.SCALE ?? 1) * Math.max(t.about.height, 1.5 * t.about.spread)) / 14;
        const scaled = (p: P3): P3 => [p[0] * k, p[1] * k, p[2] === 1.7 ? 1.7 : p[2] * k];
        const spots: Spot[] = [[0, 0, 1, TURN, 1, 0]];
        const at = {
          list: [t],
          spots,
          from: scaled(shot.from),
          to: scaled(shot.to),
          fov: shot.fov,
        };
        jobs.push({ ...at, name: t.id });
        if (withToday) jobs.push({ ...at, name: `${t.about.kind}-today`, old: t.about.kind });
      }
    for (const job of jobs) {
      const { name: which, spots } = job;
      stage.look(job.from, job.to, job.fov);
      const meshes = job.old ? old(job.old, spots, job.from) : grown(job.list, spots, job.from);
      stage.layer.group.add(...meshes);
      for (const m of meshes) relative(m, origin);
      if (walker) stage.layer.group.add(walker);
      for (let k = 0; k < (walker ? film : 1); k++) {
        passer(k);
        stage.draw();
        stage.draw();
        await gpu.finish();
        const file = `${name}-${which}${walker && film > 1 ? `-${String(k).padStart(2, '0')}` : ''}.png`;
        const rgb = await head.readRgb();
        if (env.SHEET) frames.push(Uint8Array.from(rgb));
        else writeFileSync(join(OUT, file), encodePng(W, H, rgb));
      }
      const path = join(OUT, `${name}-${which}.png`);
      const list = meshes.map(
        (m) => `${(m.geometry as InstancedBufferGeometry).instanceCount} × ${tris(m)}`,
      );
      console.log(
        `${name} ${which}: ${spots.length} trees, ${list.join(' + ')} triangles → ${path}`,
      );
      if (env.TIMES) {
        const time = async () => {
          const all: number[] = [];
          for (let i = 0; i < Number(env.TIMES); i++) {
            const t = performance.now();
            stage.draw();
            await gpu.finish();
            all.push(performance.now() - t);
          }
          return all.sort((a, b) => a - b)[all.length >> 1]!;
        };
        const full = await time();
        for (const m of meshes) m.visible = false;
        const bare = await time();
        for (const m of meshes) m.visible = true;
        console.log(
          `${name} ${which}: a frame ${full.toFixed(0)} ms, without trees ${bare.toFixed(0)} ms, ` +
            `the trees ${(full - bare).toFixed(0)} ms on this adapter`,
        );
      }
      if (env.COUNT === '1') {
        const atlas = job.old ? null : grownLeafAtlas;
        const c = crownLayers(stage.camera, meshes, atlas, W, H);
        // The stand is laid nearest row first; the other way round is the worst order.
        const worst =
          shot.many === 'stand' ? crownLayers(stage.camera, meshes, atlas, W, H, true).run : c.run;
        console.log(
          `${name} ${which}: ${((100 * c.covered) / (W * H)).toFixed(1)}% of the frame covered; per ` +
            `covered pixel ${c.drawn.toFixed(2)} layers drawn, ${c.run.toFixed(2)} run (${worst.toFixed(2)} drawn far to near) past the depth ` +
            `test, ${c.lit.toFixed(2)} lit`,
        );
      }
      for (const m of meshes) {
        m.removeFromParent();
        m.geometry.dispose();
      }
      if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
    }
  }
  if (frames.length) {
    const cols = Math.min(Number(env.SHEET), frames.length);
    const rows = Math.ceil(frames.length / cols);
    const all = new Uint8Array(W * cols * H * rows * 3);
    frames.forEach((f, i) => {
      const [x, y] = [(i % cols) * W, Math.floor(i / cols) * H];
      for (let j = 0; j < H; j++)
        all.set(f.subarray(j * W * 3, (j + 1) * W * 3), ((y + j) * W * cols + x) * 3);
    });
    const path = join(OUT, `sheet-${env.TAG ?? asked.join('+')}.png`);
    writeFileSync(path, encodePng(W * cols, H * rows, all));
    console.log(`sheet → ${path}`);
  }
  if (grownLeafAtlas)
    console.log(
      `leaf atlas ${grownLeafAtlas.size}², ${grownLeafAtlas.mips.length} levels, ` +
        `${(grownLeafAtlas.mips.reduce((s, m) => s + m.length, 0) / 1e6).toFixed(1)} MB, covers ` +
        `${(100 * grownLeafAtlas.cover).toFixed(0)}%, baked in ${grownLeafAtlas.ms.toFixed(0)} ms`,
    );
  stage.dispose();
  head.dispose();
});
