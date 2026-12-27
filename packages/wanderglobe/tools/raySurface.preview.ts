/**
 * Where a portal view's ray crosses the edited ground (WP-2.89 debugging): marches the ray
 * through a pixel of a `VIEWS=portal` render against the raw global grid and the edited
 * height service, from `ALIGNMENTS=` (a record saved by `tools/alignment.preview.ts`).
 *
 * Env: ALIGNMENTS (required), PORTAL_POSE "lat,lon,heading,pitch,altitude" (degrees, as the
 * render preview prints), PX, PY (the mark's pixel in a 2560 × 1408 render), W, H, SEED
 * (1983), TRES, GRES (the cache's resolutions), RANGE (how far to march, 1400).
 *
 * Pure of three.js; needs the GPU for the cached global pass (Dawn, as the other tools).
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { testGpu } from '../tests/gpu/device';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS, DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { previewWorld } from './previewWorld';
import { RiverIndex } from '../src/world/riverIndex';
import { terrainEditsFor } from '../src/world/edits';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { HeightService } from '../src/world/edits/heightService';
import { latLonToDirection } from '../src/core/coords';
import { localFrame } from '../src/world/edits/frame';
import { Vec3d } from '../src/core/vec3d';
import type { Alignments } from '../src/world/networks/alignments';

const DEG = Math.PI / 180;

it('marches the ray against the raw and the edited ground', async () => {
  const file = process.env.ALIGNMENTS;
  if (!file) throw new Error('ALIGNMENTS=path to a saved record is required');
  if (!process.env.PORTAL_POSE)
    throw new Error('PORTAL_POSE=lat,lon,heading,pitch,altitude is required');
  const seed = process.env.SEED ?? '1983';
  const tres = Number(process.env.TRES ?? String(COARSE_RESOLUTION));
  const gres = Number(process.env.GRES ?? String(DEFAULT_GLOBAL_RESOLUTION));

  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const gpu = await testGpu();
  if (!gpu) return;
  const { global } = await previewWorld(gpu, params, tres, gres, built.graph);
  const al = deserialize(readFileSync(file)) as Alignments;
  const riverIndex = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: params.radius,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const edits = terrainEditsFor({
    radius: params.radius,
    channels: riverIndex,
    corridors: alignmentCorridors(al, params.seed),
    mouths: mouthTerraform(al),
    bores: boreHolds(tunnelRecords(al)),
    interiors: tunnelInteriors(tunnelRecords(al), params.radius),
  });
  const edited = new HeightService(params.radius, global.height, global.n, edits);
  const raw = new HeightService(
    params.radius,
    global.height,
    global.n,
    terrainEditsFor({ radius: params.radius }),
  );

  const [lat, lon, heading, pitch, altitude] = process.env.PORTAL_POSE.split(',').map(Number);
  const R = params.radius;
  const up = latLonToDirection(lat * DEG, lon * DEG);
  const eye = up.clone().scale(R + altitude!);
  const { east, north } = localFrame(up);
  const cp = Math.cos(pitch! * DEG);
  const forward = new Vec3d()
    .addScaled(north, cp * Math.cos(heading! * DEG))
    .addScaled(east, cp * Math.sin(heading! * DEG))
    .addScaled(up, Math.sin(pitch! * DEG))
    .normalize();
  const W = Number(process.env.W ?? 2560);
  const H = Number(process.env.H ?? 1408);
  const px = Number(process.env.PX ?? 1175);
  const py = Number(process.env.PY ?? 480);
  const tanHalf = Math.tan((45 * DEG) / 2);
  const aspect = W / H;
  const z = forward.clone().scale(-1);
  const xA = up.clone().cross(z).normalize();
  const yA = z.clone().cross(xA).normalize();
  const nx = (px / W) * 2 - 1;
  const ny = 1 - (py / H) * 2;
  const dir = new Vec3d()
    .addScaled(xA, nx * tanHalf * aspect)
    .addScaled(yA, ny * tanHalf)
    .add(forward)
    .normalize();

  const range = Number(process.env.RANGE ?? 1400);
  console.log(
    `heights at the eye's direction: raw ${raw.height(up).toFixed(1)}, edited ${edited.height(up).toFixed(1)}; eye altitude ${altitude!.toFixed(1)}`,
  );
  const t = tunnelRecords(al)[Number(process.env.PORTAL ?? 6) >> 1]!;
  const mouthDir = t.points[0]!.clone();
  console.log(
    `heights at the entry mouth's direction: raw ${raw.height(mouthDir).toFixed(1)}, edited ${edited.height(mouthDir).toFixed(1)}, record ground ${al.ground[t.i0]!.toFixed(1)}, design floor ${t.design[0]!.toFixed(1)}`,
  );
  let rawCross: number | null = null;
  let editedCross: number | null = null;
  let editedLeast = Infinity;
  let editedLeastAt = 0;
  const step = 1;
  for (let d = step; d <= range; d += step) {
    const p = eye.clone().addScaled(dir, d);
    const r = p.length();
    const alt = r - R;
    const du = p.clone().scale(1 / r);
    if (rawCross === null && alt < raw.height(du) - 0.01) rawCross = d;
    const he = edited.height(du);
    if (editedCross === null && alt < he - 0.01) editedCross = d;
    const over = alt - he;
    if (over < editedLeast) {
      editedLeast = over;
      editedLeastAt = d;
    }
  }
  console.log(
    `ray through (${px}, ${py}): crosses the raw ground at ${rawCross ?? '—'} m, the edited ground at ${editedCross ?? '—'} m; ` +
      `the ray's least height over the edited ground ${editedLeast.toFixed(1)} m at ${editedLeastAt.toFixed(0)} m out`,
  );
  // The bore's crown line along the ray, for reference: where the ray passes closest to it.
  let best = { d: Infinity, s: 0, cover: 0 };
  for (let i = 0; i < t.s.length; i++) {
    const p = t.points[i]!.clone().scale(R + t.design[i]! + 3);
    const vec = p.clone().sub(eye);
    const along = vec.dot(dir);
    if (along <= 0) continue;
    const off = vec.clone().addScaled(dir, -along).length();
    if (off < best.d)
      best = { d: off, s: t.s[i]!, cover: al.ground[t.i0 + i]! - (t.design[i]! + 6) };
  }
  console.log(
    `the ray passes ${best.d.toFixed(1)} m from the bore's crown line at s ${best.s.toFixed(0)} m ` +
      `(raw crown cover there ${best.cover.toFixed(1)} m)`,
  );
});
