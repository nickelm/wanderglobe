/**
 * The grown oak beside today's oak (P-078, WP-2.248a), headless on a plain under the engine's own
 * light: no world, nothing placed. Each shot is drawn once with each tree from the same eye.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grownOak.preview.ts
 *   env: SHOTS (names below, comma separated, or `all`), TREES (grown,today), W × H (960 × 544),
 *        KIT=<glb> (another build of the trees), FORM=0|1 (one form at every distance; else near to
 *        40 m and middle beyond), TURN=degrees, OUT (tools/out/oak), POST=0,
 *        WIND=m/s and TIME=s (its clock), HOUSES=1 (a cottage beside it, for SHOTS=house), AT=x,y,up,x,y,up[,fov]
 *        (a shot `at`), SUN=elevation,azimuth, WARM=°C (the season: 18 summer, 8.5 fall),
 *        COUNT=1 (overdraw: layers a pixel of the trees is drawn, run and lit), TIMES=n
 *        (a frame's time on this adapter, the trees' share of it)
 *
 * Files: `<shot>-<tree>.png`. On a software adapter the times only compare the trees.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { Mesh } from 'three/webgpu';
import type { InstancedBufferGeometry, Node, Object3D } from 'three/webgpu';
import { float } from 'three/tsl';
import type { Vec3d } from '../src/core/vec3d';
import { parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import { ForestLayer } from '../src/render/world/forest/forestLayer';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import {
  grownGeometry,
  grownLeafAtlas,
  grownMesh,
  grownTreeMaterial,
  OAK_COLORS,
  treeWind,
} from '../src/render/world/forest/grownTree';
import { WARMEST_PHASE } from '../src/render/common/seasons';
import { BARK } from '../src/render/world/forest/forestPaint';
import { hash01 } from '../src/render/common/kit/cellMesh';
import { INSTANCE_FLOATS } from '../src/world/placement/trees';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { KitStage, planOfParts, readKit, record, roll } from './grownKit.scene';
import { crownLayers } from './grownOakCount';
import { encodePng } from './png';

const env = process.env;
const W = Number(env.W ?? 960);
const H = Number(env.H ?? 544);
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'oak');
/** Where the near form gives way to the middle one (m). */
const NEAR = 40;

type P3 = [number, number, number];
interface Shot {
  from: P3;
  to: P3;
  fov?: number;
  sun?: [number, number];
  /** °C at the tree: the season. */
  warm?: number;
  stand?: boolean;
}
const NOON: [number, number] = [50, 215];
const LOW: [number, number] = [9, 262];
const AGAINST: [number, number] = [8, 12];
const FALL = 8.4;
const SHOTS: Record<string, Shot> = {
  d5: { from: [1.2, -5, 1.7], to: [0, 0, 3.1], fov: 60 },
  d20: { from: [0, -20, 1.7], to: [0, 0, 7], fov: 50 },
  d40: { from: [0, -40.5, 1.7], to: [0, 0, 7], fov: 30 },
  d150: { from: [0, -150, 1.7], to: [0, 0, 7], fov: 12 },
  low: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, sun: LOW },
  against: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, sun: AGAINST },
  fall: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, warm: FALL },
  falllow: { from: [0, -24, 1.7], to: [0, 0, 7], fov: 50, sun: LOW, warm: FALL },
  below: { from: [2.4, -2.2, 1.7], to: [0.2, 1.4, 8.5], fov: 75 },
  belowlow: { from: [2.4, -2.2, 1.7], to: [0.2, 1.4, 8.5], fov: 75, sun: LOW },
  under: { from: [6.5, -6, 1.7], to: [-1, 1, 5.5], fov: 70 },
  leaves: { from: [7, -9.5, 1.7], to: [4.5, -4.5, 6], fov: 45 },
  house: { from: [-5, -23, 1.7], to: [4.5, 0, 6.2], fov: 52, sun: [24, 245] },
  stand: { from: [3, -58, 1.7], to: [0, 0, 6], fov: 55, stand: true },
  standin: { from: [5.5, -20, 1.7], to: [2, 0, 4.5], fov: 65, stand: true },
  standlow: { from: [3, -58, 1.7], to: [0, 0, 6], fov: 55, stand: true, sun: LOW },
  standfall: { from: [3, -58, 1.7], to: [0, 0, 6], fov: 55, stand: true, warm: FALL },
};

/** x, y, scale, angle, shade of each tree. */
type Spot = [number, number, number, number, number];
const LONE: Spot[] = [[0, 0, 1, (Number(env.TURN ?? 0) * Math.PI) / 180, 1]];

/** About sixty trees on the forest's jittered lattice of 11 m, turned, scaled and shaded. */
function stand(): Spot[] {
  const out: Spot[] = [];
  for (let j = -4; j <= 4; j++)
    for (let i = -4; i <= 4; i++) {
      const k = (j + 4) * 9 + i + 4;
      const [x, y] = [(i + (hash01(k, 1) - 0.5) * 0.5) * 11, (j + (hash01(k, 2) - 0.5) * 0.5) * 11];
      if (x * x + y * y > 48 * 48) continue;
      const scale = 0.8 + 0.4 * hash01(k, 3);
      out.push([x, y, scale, hash01(k, 4) * 6.283, 0.88 + 0.24 * hash01(k, 5)]);
    }
  return out;
}

it('draws the grown oak beside the oak of today', { timeout: 3_600_000 }, async () => {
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

  const file = env.KIT ?? fileURLToPath(treeKitUrl());
  const bytes = readFileSync(file);
  const tree = parseTrees(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  ).get('oak-grown')!;
  const wind = treeWind();
  const { east, north } = stage.frame;
  wind.velocity.value
    .set(east[0] + 0.4 * north[0], east[1] + 0.4 * north[1], east[2] + 0.4 * north[2])
    .setLength(Number(env.WIND ?? 0));
  wind.time.value = Number(env.TIME ?? 0);
  const material = grownTreeMaterial({
    lighting: stage.lighting,
    climate: stage.climate,
    land: stage.land,
    exaggeration: float(1) as Node<'float'>,
    wind,
    colors: OAK_COLORS,
    bark: BARK.furrowed,
    fall: [0.7, 0.6],
    multisampled: true,
  });
  const forms = tree.forms.map(grownGeometry);
  // Today's oak, from the forest layer itself on a terrain that only has an exaggeration.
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
  const make: Record<string, (spots: Spot[], eye: P3) => Mesh[]> = {
    grown: (spots, eye) =>
      byForm(spots, eye, NEAR + 1).flatMap((list, k) => {
        if (!list.length) return [];
        const mesh = grownMesh(forms[k]!, material, list.length);
        write(mesh.geometry as InstancedBufferGeometry, list);
        return [mesh];
      }),
    today: (spots, eye) =>
      byForm(spots, eye, today.lodDistance.value).flatMap((list, k) => {
        if (!list.length) return [];
        const data = new Float32Array(INSTANCE_FLOATS * list.length);
        const tile = layer.build({
          lists: new Map([['tree-oak/whole', data]]),
          origin: origin.clone(),
          part: {},
        });
        const mesh = layer.listMeshes(tile, { key: 'tree-oak/whole', kind: 'tree-oak', data })[k]!;
        mesh.removeFromParent();
        mesh.visible = true;
        write(mesh.geometry as InstancedBufferGeometry, list);
        return [mesh];
      }),
  };
  const relative = (o: Object3D, at: Vec3d) =>
    o.position.set(at.x - stage.eye.x, at.y - stage.eye.y, at.z - stage.eye.z);

  if (env.AT) {
    const n = env.AT.split(',').map(Number);
    SHOTS.at = { from: n.slice(0, 3) as P3, to: n.slice(3, 6) as P3, fov: n[6] ?? 50 };
  }
  const wanted = env.SHOTS ?? 'd20';
  const names = wanted === 'all' ? Object.keys(SHOTS) : wanted.split(',');
  const tris = (m: Mesh) =>
    (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
  for (const name of names) {
    const shot = SHOTS[name];
    if (!shot) throw new Error(`no shot "${name}"; known: ${Object.keys(SHOTS)}`);
    const sun = (env.SUN?.split(',').map(Number) as [number, number]) ?? shot.sun ?? NOON;
    stage.setSun(...sun);
    stage.look(shot.from, shot.to, shot.fov);
    // The stage's climate is 12 °C the year round, seen at the turn between its seasons.
    stage.land.seasonPhase.value = WARMEST_PHASE + 0.25;
    stage.land.temperatureOffset.value = Number(env.WARM ?? shot.warm ?? 18) - 12;
    if (env.HOUSES === '1') stage.settle();
    const spots = shot.stand ? stand() : LONE;
    for (const which of (env.TREES ?? 'grown,today').split(',')) {
      const meshes = make[which]!(spots, shot.from);
      stage.layer.group.add(...meshes);
      for (const m of meshes) relative(m, origin);
      stage.draw();
      stage.draw();
      await gpu.finish();
      const path = join(OUT, `${name}-${which}.png`);
      writeFileSync(path, encodePng(W, H, await head.readRgb()));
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
        const atlas = which === 'grown' ? grownLeafAtlas : null;
        const c = crownLayers(stage.camera, meshes, atlas, W, H);
        // The stand is laid nearest row first; the other way round is the worst order.
        const worst = shot.stand ? crownLayers(stage.camera, meshes, atlas, W, H, true).run : c.run;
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
  if (grownLeafAtlas)
    console.log(
      `leaf atlas ${grownLeafAtlas.size}², ${grownLeafAtlas.mips.length} levels, ` +
        `${(grownLeafAtlas.mips.reduce((s, m) => s + m.length, 0) / 1e6).toFixed(1)} MB, covers ` +
        `${(100 * grownLeafAtlas.cover).toFixed(0)}%, baked in ${grownLeafAtlas.ms.toFixed(0)} ms`,
    );
  stage.dispose();
  head.dispose();
});
