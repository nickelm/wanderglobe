/**
 * The forest floor's fallen giants and the snag (WP-2.231a, `floorGiants.mjs`) close up, headless on
 * a plain under the engine's own light and the floor's own paint: from the roots' side, the side
 * and the top end, and beside the grown oak for scale. No world, nothing placed.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/floorGiants.preview.ts
 *   env: KINDS (floor-giant-fir,floor-giant-broad), SHOTS (root,flank,side,top,line), SCALE (1.35),
 *        WET (the climate's moisture, 0.85), SUN=elevation,azimuth, W × H (960 × 544),
 *        OUT (tools/out/giants)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { DataUtils } from 'three/webgpu';
import type { InstancedBufferGeometry, Mesh, Node } from 'three/webgpu';
import { float } from 'three/tsl';
import { Vec3d } from '../src/core/vec3d';
import { parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import { WARMEST_PHASE } from '../src/render/common/seasons';
import {
  grownGeometry,
  grownMesh,
  grownTreeMaterial,
  OAK_COLORS,
  treeWind,
} from '../src/render/world/forest/grownTree';
import { BARK } from '../src/render/world/forest/forestPaint';
import { FLOOR_KIT } from '../src/render/world/ground/coverKit';
import { COVER_FLOATS, GroundCoverLayer } from '../src/render/world/ground/groundCoverLayer';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { LowSea } from '../src/render/world/water/seaLevel';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { KitStage, roll } from './grownKit.scene';
import { encodePng } from './png';

const { env } = process;
const W = Number(env.W ?? 960);
const H = Number(env.H ?? 544);
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'giants');
const SCALE = Number(env.SCALE ?? 1.35);
type P3 = [number, number, number];
/** Eye, aim (east, north, up; m) and field of view; the trunk runs from its roots east. */
const shots = (x: number): Record<string, { from: P3; to: P3; fov: number }> => ({
  root: { from: [x - 9.5, -4, 1.7], to: [x, 0, 2], fov: 50 },
  flank: { from: [x - 4, -8, 1.7], to: [x + 1.5, 0, 1.9], fov: 55 },
  side: { from: [x + 6, -13, 1.7], to: [x + 7, 0, 1.4], fov: 62 },
  behind: { from: [x + 8, 6, 1.9], to: [x, 0, 1.9], fov: 50 },
  top: { from: [x + 29, -5, 1.7], to: [x + 18, 0, 0.7], fov: 55 },
  line: { from: [x + 6, -30, 1.7], to: [x + 8, 0, 5.5], fov: 50 },
});

it('draws the fallen giants', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  mkdirSync(OUT, { recursive: true });
  const head = await headlessRenderer(gpu.device, W, H, 4);
  const stage = new KitStage(head.renderer);
  stage.camera.aspect = W / H;
  const sun = (env.SUN ?? '48,205').split(',').map(Number) as [number, number];
  stage.setSun(...sun);
  stage.land.seasonPhase.value = WARMEST_PHASE + 0.25;
  // A wet wood's climate, for the moss.
  const texels = stage.climate.texture.image.data as Uint16Array;
  for (let i = 2; i < texels.length; i += 4)
    texels[i] = DataUtils.toHalfFloat(Number(env.WET ?? 0.85));
  stage.climate.texture.needsUpdate = true;

  const terrain = { exaggerationUniform: float(1), water: { low: new LowSea() } };
  const floor = new GroundCoverLayer(
    terrain as unknown as TerrainRenderer,
    stage.lighting,
    stage.climate,
    stage.land,
    FLOOR_KIT,
  );
  const inside = floor as unknown as {
    meshFor(model: string, items: Float32Array, kind: string): Mesh;
  };
  const origin = stage.point(0, 0, roll(0, 0));
  const up = origin.clone().normalize();
  const laid = (kind: string): Mesh => {
    const items = new Float32Array(COVER_FLOATS);
    // Its x to the east, its middle on the plain's.
    items.set([0, 0, 0, 0, 0, 0, up.x, up.y, up.z, SCALE, Math.PI, 12, 10, 0.13, 0.16, 0.05]);
    const mesh = inside.meshFor(kind, items, kind);
    (mesh.geometry as InstancedBufferGeometry).instanceCount = 1;
    mesh.userData.rootBase = -1;
    mesh.userData.range = 400;
    return mesh;
  };

  const bytes = readFileSync(fileURLToPath(treeKitUrl()));
  const oak = parseTrees(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  ).get('oak-grown')!;
  const wind = treeWind();
  const { east } = stage.frame;
  wind.velocity.value.set(east[0], east[1], east[2]).setLength(0);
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
  const tree = grownMesh(grownGeometry(oak.forms[0]!), material, 1);
  {
    const p = stage.point(14, 8, roll(14, 8)).sub(origin);
    const g = tree.geometry as InstancedBufferGeometry;
    const put = (name: string, v: number[]) =>
      (g.getAttribute(name).array as Float32Array).set(v, 0);
    put('iBase', [p.x, p.y, p.z]);
    put('iUp', [up.x, up.y, up.z]);
    put('iParams', [0, 1, 0, 1]);
    g.instanceCount = 1;
  }

  const place = (o: Mesh, at: Vec3d) =>
    o.position.set(at.x - stage.eye.x, at.y - stage.eye.y, at.z - stage.eye.z);
  for (const kind of (env.KINDS ?? 'floor-giant-fir,floor-giant-broad').split(',')) {
    const mesh = laid(kind);
    const x = { 'floor-giant-fir': -9.3, 'floor-giant-broad': -7.3 }[kind] ?? 0;
    const all = shots(x * SCALE);
    for (const name of (env.SHOTS ?? 'root,flank,side,behind,top,line').split(',')) {
      const shot = all[name];
      if (!shot) throw new Error(`no shot "${name}"; known: ${Object.keys(all)}`);
      stage.look(shot.from, shot.to, shot.fov);
      const meshes = name === 'line' ? [mesh, tree] : [mesh];
      stage.layer.group.add(...meshes);
      for (const m of meshes) place(m, origin);
      stage.draw();
      stage.draw();
      await gpu.finish();
      const path = join(OUT, `${kind}-${name}.png`);
      writeFileSync(path, encodePng(W, H, await head.readRgb()));
      console.log(path);
      for (const m of meshes) m.removeFromParent();
      if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
    }
  }
  floor.dispose();
  stage.dispose();
  head.dispose();
});
