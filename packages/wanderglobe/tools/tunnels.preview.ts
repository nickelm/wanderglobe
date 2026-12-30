/**
 * Carved tunnel previews on the GPU (Dawn): a winding main road through a sample hill,
 * aligned as the world does it (corridor, tunnel where the cut would pass TUNNEL_CUT,
 * corridor), the hillside a stand-in mesh shaped by the road's real corridor edits
 * (its cuttings end in the cones the portals stand in) and opened at the mouths by the
 * terrain's own `RoadShading.tunnelHole`. The bore, torches and portals are the world
 * view's `TunnelLayer`, with its materials, under `PlanetLighting` and the sky.
 * Nine views → tools/out/tunnels.png (no post-processing, so the flames do not bloom):
 *
 *   row 1: the entry portal from the road by day; inside, looking along the bore;
 *          inside, looking back at the entry mouth's daylight
 *   row 2: the exit portal close at night; the entry portal close by day; a wall torch
 *   row 3: the exit portal at night from 40 m; inside at night; the hillside from above
 *
 * Also prints the triangles and draw calls of the sample tunnel, a short one and a long
 * one → tools/out/tunnels.txt.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/tunnels.preview.ts
 *   W × H per view (640 × 384), GRID (stand-in terrain spacing, 3 m; the world's finest is 6 m),
 *   VIEWS=portal,inside,back,nightClose,dayClose,torch,night,nightInside,above (default: all)
 */
import { CarriedGlow, CarriedLight } from '../src/render/world/lighting/carriedLight';
import { INDOOR } from '../src/render/world/infra/tunnelLight';
import { carryBefore } from './carried';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  AgXToneMapping,
  BufferAttribute,
  BufferGeometry,
  FrontSide,
  Mesh,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  Scene,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  Discard,
  float,
  Fn,
  If,
  modelWorldMatrix,
  normalize,
  positionWorld,
  varyingProperty,
  vec4,
} from 'three/tsl';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { placeCameraRelative } from '../src/render/common/cameraRelative';
import { hexToLinear } from '../src/render/common/models/palettes';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { RoadShading } from '../src/render/world/infra/roadShading';
import { TunnelLayer } from '../src/render/world/infra/tunnelLayer';
import { buildTunnelChunk, tunnelChunks } from '../src/render/world/infra/tunnelKit';
import { mouthBuffer } from '../src/render/world/infra/tunnelTables';
import {
  tunnelFrame,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { corridorAt, corridorSegments, CORRIDOR_SEGMENT_FIELDS } from '../src/world/edits/corridor';
import { BORE_SEGMENT_FIELDS, boreSegments, boreHoldRaise } from '../src/world/edits/boreHold';
import { boreHolds } from '../src/world/networks/tunnels';
import { mouthCut, prepareMouth } from '../src/world/edits/mouth';
import { STRUCTURE, TUNNEL_CUT } from '../src/world/networks/alignment';
import {
  alignmentCorridors,
  mouthTerraform,
  packAlignments,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import type { AlignedLink } from '../src/world/networks/link';
import { gnomonic } from '../src/world/networks/pieces';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { encodePng } from './png';

type V3 = Node<'vec3'>;

const R = PLANET_RADIUS;
const W = Number(process.env.W ?? 640);
const H = Number(process.env.H ?? 384);
const GRID = Number(process.env.GRID ?? 3);
const C = latLonToDirection(38 * DEG, 12 * DEG);
const frame = gnomonic(C, R);

/** The road's plan: winding, with a curve of about 70 m radius under the hill. */
const planY = (x: number) => 42 * Math.sin(x / 58) + 0.03 * x;
/** The sample hill (m), with a spur and some relief. */
function hill(x: number, y: number): number {
  const main = 92 * Math.exp(-((x / 210) ** 2) - ((y - 15) / 190) ** 2);
  const spur = 40 * Math.exp(-(((x - 120) / 90) ** 2) - ((y + 140) / 80) ** 2);
  const relief = 3 * Math.sin(x / 23 + y / 41) * Math.sin(y / 17 - x / 37);
  return 100 + main + spur + relief;
}

/** An aligned link along a plan: points every 10 m, a 1.5% grade, tunnel under deep cuts. */
function sampleLink(
  from: number,
  to: number,
  y: (x: number) => number,
  ground: (x: number, y: number) => number,
  design: (x: number) => number,
  cls: 'main' | 'local',
): Alignments {
  const xs: number[] = [];
  for (let x = from; x <= to + 1e-6;) {
    xs.push(x);
    // Even 10 m steps along the plan.
    const dx = 1e-3;
    const slope = (y(x + dx) - y(x)) / dx;
    x += 10 / Math.sqrt(1 + slope * slope);
  }
  const pts = xs.map((x) => frame.toSphere(x, y(x)));
  const g = xs.map((x) => ground(x, y(x)));
  const d = xs.map(design);
  const st = xs.map((_, i) => (g[i]! - d[i]! > TUNNEL_CUT ? STRUCTURE.Tunnel : STRUCTURE.Corridor));
  const link: AlignedLink = {
    id: 0,
    network: NETWORK.Road,
    line: 0,
    points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
    design: Float32Array.from(d),
    ground: Float32Array.from(g),
    structure: Uint8Array.from(st),
    cls: new Uint8Array(xs.length).fill(CLASS_KEYS.indexOf(cls)),
    fellBack: 0,
    forced: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
    length: (xs.length - 1) * 10,
    crossings: new Float64Array(0),
  };
  return packAlignments([link], R, { ms: 0, tiles: 0 });
}

/** Triangles and draw calls of every chunk of a tunnel. */
function figures(t: TunnelRecord, key = 7): { tris: number; chunks: number; flames: number } {
  let tris = 0;
  let flames = 0;
  const chunks = tunnelChunks(t, 0, R);
  for (const c of chunks) {
    const g = buildTunnelChunk(t, c, R, key);
    tris += g.triangles;
    flames += g.flames.triangles;
  }
  return { tris, chunks: chunks.length, flames };
}

/** The stand-in terrain: the hill under the road's corridor edits, flat-shaded triangles. */
function terrainMesh(al: Alignments, origin: Vec3d, material: MeshBasicNodeMaterial): Mesh {
  const corridors = alignmentCorridors(al, null);
  const seg = corridorSegments(corridors);
  const ids: number[][] = corridors.map(() => []);
  for (let s = 0; s < seg.length / CORRIDOR_SEGMENT_FIELDS; s++)
    ids[seg[s * CORRIDOR_SEGMENT_FIELDS + 14]!]!.push(s);
  const grass = hexToLinear('#7A8C4A');
  const dry = hexToLinear('#9A9A5A');
  const rock = hexToLinear('#8A857E');
  const road = hexToLinear('#B4AA96');
  const x0 = -420;
  const x1 = 420;
  const y0 = -260;
  const y1 = 300;
  const nx = Math.ceil((x1 - x0) / GRID);
  const ny = Math.ceil((y1 - y0) / GRID);
  const height = new Float64Array((nx + 1) * (ny + 1));
  const cover = new Float64Array((nx + 1) * (ny + 1));
  const dirs: Vec3d[] = [];
  // The mouths' terraform over the corridors (D-475), as the one height function does,
  // with the bores' rock hold (D-476) raised before the mouths' cut.
  const mouths = mouthTerraform(al).map((e) => prepareMouth(e, R));
  const boreSeg = boreSegments(boreHolds(tunnelRecords(al)), R);
  const boreIds = Array.from({ length: boreSeg.length / BORE_SEGMENT_FIELDS }, (_, i) => i);
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * GRID;
      const y = y0 + j * GRID;
      const d = frame.toSphere(x, y);
      let h = hill(x, y);
      let c = 0;
      for (const list of ids) {
        const e = corridorAt(seg, list, d, h, R);
        if (!e) continue;
        h += (e.target - h) * e.weight;
        c = Math.max(c, e.cover);
      }
      // The bores' rock hold, then the mouths' terraform (D-475, D-476), in the one
      // height function's order over the corridors.
      h = boreHoldRaise(boreSeg, boreIds, d, h, R);
      for (const m of mouths) h = mouthCut(m, d, h, R);
      height[j * (nx + 1) + i] = h;
      cover[j * (nx + 1) + i] = c;
      dirs.push(d);
    }
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const P = (i: number, j: number) => {
    const k = j * (nx + 1) + i;
    return dirs[k]!.clone().scale(R + height[k]!);
  };
  const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
    const pa = P(...a);
    const pb = P(...b);
    const pc = P(...c);
    const n = pb.clone().sub(pa).cross(pc.clone().sub(pa)).normalize();
    const up = pa.clone().normalize();
    if (n.dot(up) < 0) {
      // Keep the front faces up, as the terrain's.
      tri(a, c, b);
      return;
    }
    const steep = 1 - n.dot(up);
    const cv =
      (cover[a[1] * (nx + 1) + a[0]]! +
        cover[b[1] * (nx + 1) + b[0]]! +
        cover[c[1] * (nx + 1) + c[0]]!) /
      3;
    const base = steep > 0.25 ? rock : steep > 0.08 ? dry : grass;
    const color = cv > 0.5 ? road : base;
    for (const p of [pa, pb, pc]) {
      pos.push(p.x - origin.x, p.y - origin.y, p.z - origin.z);
      nor.push(n.x, n.y, n.z);
      col.push(...color);
    }
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      tri([i, j], [i + 1, j], [i + 1, j + 1]);
      tri([i, j], [i + 1, j + 1], [i, j + 1]);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(pos), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(nor), 3));
  g.setAttribute('color', new BufferAttribute(Float32Array.from(col), 3));
  const m = new Mesh(g, material);
  m.frustumCulled = false;
  return m;
}

/** The stand-in terrain's material: lit like the bridges, opened at the mouths as the terrain's. */
function terrainMaterial(L: PlanetLighting, roads: RoadShading, mouths: number) {
  const m = new MeshBasicNodeMaterial({ side: FrontSide });
  const apIn = varyingProperty('vec3', 'vGroundInscatter');
  const apTr = varyingProperty('vec3', 'vGroundTransmittance');
  const local = attribute('position', 'vec3');
  m.positionNode = Fn(() => {
    const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(local, 1)).xyz as V3, 6);
    apIn.assign(ap.inscatter);
    apTr.assign(ap.transmittance);
    return local;
  })();
  m.colorNode = Fn(() => {
    const planet = L.planetPosition(positionWorld as V3);
    If(roads.openingHole(planet, float(0), float(mouths)).greaterThan(0.5), () => {
      Discard();
    });
    const albedo = attribute('color', 'vec3') as V3;
    const normal = normalize(attribute('normal', 'vec3')) as V3;
    return L.applyAerial(
      L.shadeDiffuse(albedo, normal, positionWorld as V3),
      apIn as V3,
      apTr as V3,
    );
  })();
  return m;
}

interface View {
  name: string;
  /** Eye and target (planet frame, m), and the sun's elevation (deg) and azimuth off the view. */
  eye: Vec3d;
  at: Vec3d;
  sun: [number, number];
  fov: number;
}

it('carved tunnel previews', async () => {
  const out = join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  const al = sampleLink(-400, 400, planY, hill, (x) => 101 + 0.015 * x, 'main');
  const records = tunnelRecords(al);
  if (records.length === 0) throw new Error('the sample hill has no tunnel');
  const t = records[0]!;
  // Figures: the sample, a short local tunnel and a long winding main one.
  const shortAl = sampleLink(
    -60,
    60,
    () => 0,
    (x) => 100 + 45 * Math.exp(-((x / 30) ** 2)),
    () => 100,
    'local',
  );
  const longAl = sampleLink(
    -4000,
    4000,
    (x) => 60 * Math.sin(x / 140),
    (x) => 100 + 300 * Math.exp(-((x / 3600) ** 4)),
    () => 100,
    'main',
  );
  const lines: string[] = [];
  for (const [name, rec] of [
    ['sample (main)', t],
    ['short (local)', tunnelRecords(shortAl)[0]!],
    ['long (main)', tunnelRecords(longAl)[0]!],
  ] as const) {
    const f = figures(rec);
    lines.push(
      `${name.padEnd(14)} bore ${rec.length.toFixed(0).padStart(5)} m  ${f.chunks} chunk(s)  ` +
        `${f.tris} tris + ${f.flames} flame tris  ${2 * f.chunks} draw calls ` +
        `(${(f.tris / Math.max(1, rec.length)).toFixed(1)} tris/m)`,
    );
  }
  writeFileSync(join(out, 'tunnels.txt'), lines.join('\n') + '\n');
  console.info(lines.join('\n'));

  const gpu = await testGpu();
  if (!gpu) return;
  const head = await headlessRenderer(gpu.device, W, H);
  const renderer = head.renderer;
  renderer.toneMapping = AgXToneMapping;
  const lighting = new PlanetLighting(R);
  // LIGHT=1: with the light a player carries, CARRIED=ahead,right,up m from the eye.
  const carried = new CarriedLight();
  lighting.carried = carried;
  const glow = new CarriedGlow(carried);
  const layer = new TunnelLayer(null, lighting);
  layer.setAlignments(al, 1983);
  const scene = new Scene();
  scene.backgroundNode = lighting.atmosphere.skyNode();
  scene.add(layer.group, glow.mesh);
  // The mouths' chords in a buffer of their own: the same shader as the terrain's.
  const mouths = tunnelMouthSegments(records, R);
  const segs = mouthBuffer(mouths);
  const roads = new RoadShading(
    { segments: segs, lists: Uint32Array.from({ length: mouths.count }, (_, i) => i) },
    R,
  );
  const origin = C.clone().scale(R);
  const ground = terrainMesh(al, origin, terrainMaterial(lighting, roads, mouths.count));
  scene.add(ground);
  const camera = new PerspectiveCamera(60, W / H, 0.1, 2e6);

  // Views, in each portal's frame.
  const [sIn, sOut] = t.portals;
  const fIn = tunnelFrame(t, sIn);
  const fOut = tunnelFrame(t, sOut);
  const P = (s: number, v = 0, u = 0) => {
    const { r } = tunnelFrame(t, s);
    return tunnelPoint(t, s, R, v).addScaled(r, u);
  };
  const views: View[] = [
    {
      name: 'portal',
      eye: P(sIn, 5, -4).addScaled(fIn.f, -42),
      at: P(sIn, 3.5),
      sun: [32, -60],
      fov: 55,
    },
    { name: 'inside', eye: P(sIn + 40, 1.8, -1.2), at: P(sIn + 70, 2.2), sun: [32, -60], fov: 70 },
    { name: 'back', eye: P(sIn + 38, 1.8, 1.2), at: P(sIn + 2, 2.4), sun: [32, -60], fov: 70 },
    {
      name: 'nightClose',
      eye: P(sOut, 2.5, 1).addScaled(fOut.f, 14),
      at: P(sOut - 6, 2.5),
      sun: [-25, 0],
      fov: 60,
    },
    {
      name: 'dayClose',
      eye: P(sIn, 2.5, -1).addScaled(fIn.f, -14),
      at: P(sIn + 6, 2.5),
      sun: [35, 160],
      fov: 60,
    },
    {
      name: 'torch',
      eye: P(sIn + 52, 2.2, -2),
      at: P(sIn + 64, 2.6, 4),
      sun: [32, -60],
      fov: 50,
    },
    {
      name: 'night',
      eye: P(sOut, 4.5, 3).addScaled(fOut.f, 40),
      at: P(sOut, 3.5),
      sun: [-25, 0],
      fov: 55,
    },
    {
      name: 'nightInside',
      eye: P(sOut - 30, 1.8, 1),
      at: P(sOut - 60, 2.2),
      sun: [-25, 0],
      fov: 70,
    },
    {
      name: 'above',
      eye: P(sIn, 120, -150).addScaled(fIn.f, -170),
      at: P((sIn + sOut) / 2, 0),
      sun: [40, -90],
      fov: 50,
    },
  ];
  const only = process.env.VIEWS?.split(',').map((s) => s.trim());
  const shown = views.filter((v) => !only || only.includes(v.name));
  const cols = Math.min(3, shown.length);
  const rows = Math.ceil(shown.length / cols);
  const sheet = new Uint8Array(W * cols * H * rows * 3);
  for (const [n, v] of shown.entries()) {
    const up = v.eye.clone().normalize();
    // The sun: its elevation over the view's horizontal direction turned by the azimuth.
    const fwd = v.at.clone().sub(v.eye);
    fwd.addScaled(up, -fwd.dot(up)).normalize();
    const right = fwd.clone().cross(up).normalize();
    const az = v.sun[1] * DEG;
    const el = v.sun[0] * DEG;
    const sun = up
      .clone()
      .scale(Math.sin(el))
      .addScaled(fwd, Math.cos(el) * Math.cos(az))
      .addScaled(right, Math.cos(el) * Math.sin(az));
    lighting.update(v.eye, sun);
    lighting.atmosphere.bakeSky(renderer);
    // The layer builds every chunk within its range of the eye.
    layer.buildPerFrame = 100;
    layer.update(v.eye, 10);
    placeCameraRelative(ground, origin, v.eye);
    camera.fov = v.fov;
    camera.up.set(up.x, up.y, up.z);
    camera.position.set(0, 0, 0);
    const d = v.at.clone().sub(v.eye);
    camera.lookAt(d.x, d.y, d.z);
    camera.updateProjectionMatrix();
    if (process.env.LIGHT === '1') carryBefore(carried, v.eye, d.normalize());
    // With LIGHT given (0 or 1), at the app's exposure inside a bore.
    const opened = process.env.LIGHT && /inside|torch|back/i.test(v.name) ? 2 ** INDOOR.stops : 1;
    renderer.toneMappingExposure = opened;
    carried.update(v.eye, opened);
    glow.update(v.eye, opened);
    renderer.render(scene, camera);
    const rgb = await head.readRgb();
    const cx = n % cols;
    const cy = Math.floor(n / cols);
    for (let y = 0; y < H; y++)
      sheet.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), ((cy * H + y) * W * cols + cx * W) * 3);
    console.info(
      `${v.name}: ${layer.stats.drawn} chunks drawn, ${layer.stats.triangles} triangles`,
    );
  }
  head.dispose();
  if (gpu.errors.length) throw new Error(`GPU errors: ${gpu.errors.join(' | ')}`);
  writeFileSync(join(out, 'tunnels.png'), encodePng(W * cols, H * rows, sheet));
}, 1_800_000);
