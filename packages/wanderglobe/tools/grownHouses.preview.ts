/**
 * Draws houses composed by the building grammar (P-065, stage 4) on the CPU: a sheet of every
 * type, a few seeds each, on level ground and on a slope, to judge shape, proportion and joints.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grownHouses.preview.ts
 *
 * Env: `TYPES` a list, `SEEDS` how many each (3) or `SEED` the first (1), `SLOPES` depths of
 * ground below the plinth (`0,2.2`), `STATES`, `PACK`, `LOD` (0), `W`, `H` of a cell, `YAW`,
 * `PITCH` in degrees, `ZOOM`, `KIT` a GLB other than the committed one (`none` for plain boxes),
 * `TOWER=1` a bell tower on a hall, `INSIDE=1` the room alone, seen through its near walls and ceiling, `INSIDE=eye` from a spot in it
 * (`SPOT` its number or its name), `NAME` the file → `tools/out/grown-houses/`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { parseKit, type Kit } from '../src/render/common/kit/kitGlb';
import { RockKind } from '../src/world/geology/rocks';
import { composeHouse } from '../src/world/settlements/grown/compose';
import {
  meshHouse,
  type GeometryOf,
  type HouseMesh,
} from '../src/world/settlements/grown/composeMesh';
import { SLOTS } from '../src/world/settlements/grown/composeTypes';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';
import { sampleHouse } from './grownHouseSamples';
import { encodePng } from './png';

const env = process.env;
const list = (v: string | undefined, or: string) => (v ?? or).split(',').filter(Boolean);
const OUT = join(import.meta.dirname, 'out/grown-houses');
const ASSETS = join(import.meta.dirname, '../assets/kits');
const DATA = join(import.meta.dirname, '../src/data/settlements');

type V3 = [number, number, number];
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const byte = (c: number) => {
  const x = Math.max(0, Math.min(1, c));
  return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
};

/** Triangles with a color a vertex, linear. */
interface Scene {
  position: number[];
  normal: number[];
  color: number[];
  glow: number[];
}

function addMesh(s: Scene, m: HouseMesh): void {
  const pane = SLOTS.indexOf('pane');
  for (const i of m.index) {
    for (let c = 0; c < 3; c++) {
      s.position.push(m.position[i * 3 + c]!);
      s.normal.push(m.normal[i * 3 + c]!);
      s.color.push(LINEAR[m.tint[i * 3 + c]!]! * m.color[i * 3 + c]!);
    }
    s.glow.push(m.slot[i] === pane ? 0.35 : 0);
  }
}

/** Grass: level before the house, falling to its low ground behind it. */
function addGround(s: Scene, h: House): void {
  const z0 = h.frontZ! - h.floorZ;
  const z1 = h.lowZ - h.floorZ;
  const w = h.halfWidth;
  const at = (z: number) =>
    z > w * 0.2 ? z0 : z < -w ? z1 : z0 + ((z1 - z0) * (w * 0.2 - z)) / (w * 1.2);
  const R = 24;
  const n = 32;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const p = (a: number, b: number): V3 => {
        const x = -R + (2 * R * a) / n;
        const z = -R + (2 * R * b) / n;
        return [x, at(z), z];
      };
      const q = [p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i, j), p(i + 1, j + 1), p(i + 1, j)];
      const nn = norm(
        cross(
          [q[1]![0] - q[0]![0], q[1]![1] - q[0]![1], q[1]![2] - q[0]![2]],
          [q[2]![0] - q[0]![0], q[2]![1] - q[0]![1], q[2]![2] - q[0]![2]],
        ),
      );
      for (const v of q) {
        s.position.push(...v);
        s.normal.push(...nn);
        s.color.push(0.16, 0.19, 0.075);
        s.glow.push(0);
      }
    }
}

/** A person of 1.8 m, for scale: a plain capsule of boxes. */
function addPerson(s: Scene, x: number, y: number, z: number): void {
  const box = (cx: number, cy: number, cz: number, a: number, b: number, c: number) => {
    const f = (n: V3, u: V3, v: V3) => {
      const o: V3 = [cx + n[0] * a, cy + n[1] * b, cz + n[2] * c];
      const k = (su: number, sv: number): V3 => [
        o[0] + (u[0] * su + v[0] * sv) * a,
        o[1] + (u[1] * su + v[1] * sv) * b,
        o[2] + (u[2] * su + v[2] * sv) * c,
      ];
      for (const p of [k(-1, -1), k(1, -1), k(1, 1), k(-1, -1), k(1, 1), k(-1, 1)]) {
        s.position.push(...p);
        s.normal.push(...n);
        s.color.push(0.25, 0.25, 0.27);
        s.glow.push(0);
      }
    };
    f([1, 0, 0], [0, 1, 0], [0, 0, 1]);
    f([-1, 0, 0], [0, 0, 1], [0, 1, 0]);
    f([0, 1, 0], [0, 0, 1], [1, 0, 0]);
    f([0, 0, 1], [1, 0, 0], [0, 1, 0]);
    f([0, 0, -1], [0, 1, 0], [1, 0, 0]);
  };
  box(x, y + 0.75, z, 0.22, 0.75, 0.14);
  box(x, y + 1.64, z, 0.13, 0.16, 0.13);
}

const SUN = norm([-0.62, 0.62, 0.6]);

/** Rasterizes depth (and more) through a projection to (sx, sy, depth); larger depth is nearer. */
function raster(
  s: Scene,
  w: number,
  h: number,
  project: (x: number, y: number, z: number) => V3 | null,
  hit: (k: number, t: number, a: number, b: number, c: number) => void,
  cull = false,
): Float32Array {
  const depth = new Float32Array(w * h).fill(-Infinity);
  const n = s.position.length / 9;
  for (let t = 0; t < n; t++) {
    const P: V3[] = [];
    for (let v = 0; v < 3; v++) {
      const o = t * 9 + v * 3;
      const p = project(s.position[o]!, s.position[o + 1]!, s.position[o + 2]!);
      if (p) P.push(p);
    }
    if (P.length < 3) continue;
    const [a, b, c] = P as [V3, V3, V3];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9 || (cull && area > 0)) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const wa = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
        const wb = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
        const wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const z = wa * a[2] + wb * b[2] + wc * c[2];
        const k = y * w + x;
        if (z <= depth[k]!) continue;
        depth[k] = z;
        hit(k, t, wa, wb, wc);
      }
  }
  return depth;
}

/** Draws a scene in perspective with sun, its shadow and sky light; `k` samples a pixel's edge. */
function shoot(
  s: Scene,
  w: number,
  h: number,
  target: V3,
  size: number,
  yaw: number,
  pitch: number,
  cull = false,
  from?: V3,
): Uint8Array {
  const k = 2;
  const W = w * k;
  const H = h * k;
  // The sun's shadow map.
  const M = 1400;
  const su = norm(cross([0, 1, 0], SUN));
  const sv = cross(SUN, su);
  const scale = M / 60;
  const light = (x: number, y: number, z: number): V3 => {
    const p: V3 = [x, y, z];
    return [M / 2 + dot(p, su) * scale, M / 2 + dot(p, sv) * scale, dot(p, SUN)];
  };
  const shadow = raster(s, M, M, light, () => {});
  const dir: V3 = [
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch),
  ];
  const dist = from ? 1 : size * 2.6;
  const eye: V3 = from ?? [
    target[0] + dir[0] * dist,
    target[1] + dir[1] * dist,
    target[2] + dir[2] * dist,
  ];
  const right = norm(cross([0, 1, 0], dir));
  const up = cross(dir, right);
  const f = from ? W * 0.55 : (H * dist) / size;
  const project = (x: number, y: number, z: number): V3 | null => {
    const p: V3 = [x - eye[0], y - eye[1], z - eye[2]];
    const d = -dot(p, dir);
    if (d < 0.12) return null;
    return [W / 2 + (dot(p, right) * f) / d, H / 2 - (dot(p, up) * f) / d, 1 / d];
  };
  const img = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = y / H;
      img[(y * W + x) * 3] = 0.42 + 0.2 * t;
      img[(y * W + x) * 3 + 1] = 0.55 + 0.14 * t;
      img[(y * W + x) * 3 + 2] = 0.72;
    }
  raster(
    s,
    W,
    H,
    project,
    (i, t, a, b, c) => {
      // Perspective-correct weights are not worth it for a sheet: the parts are small.
      const at = (arr: number[], q: number) =>
        a * arr[t * 9 + q]! + b * arr[t * 9 + 3 + q]! + c * arr[t * 9 + 6 + q]!;
      const p: V3 = [at(s.position, 0), at(s.position, 1), at(s.position, 2)];
      let n = norm([at(s.normal, 0), at(s.normal, 1), at(s.normal, 2)]);
      const o = t * 9;
      const e: V3 = [s.position[o]!, s.position[o + 1]!, s.position[o + 2]!];
      const g = cross(
        [s.position[o + 3]! - e[0], s.position[o + 4]! - e[1], s.position[o + 5]! - e[2]],
        [s.position[o + 6]! - e[0], s.position[o + 7]! - e[1], s.position[o + 8]! - e[2]],
      );
      const seen: V3 = [eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]];
      const back = dot(g, seen) < 0;
      if (back) n = [-n[0], -n[1], -n[2]];
      const l = light(p[0] + n[0] * 0.05, p[1] + n[1] * 0.05, p[2] + n[2] * 0.05);
      let lit = 0;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const q = Math.floor(l[1] - 0.5 + dy) * M + Math.floor(l[0] - 0.5 + dx);
        if (!(shadow[q]! > l[2] + 0.06)) lit += 0.25;
      }
      const sun = Math.max(0, dot(n, SUN)) * (cull || from ? 0.5 : lit * 1.55);
      const sky = 0.42 + 0.22 * n[1];
      const glow = a * s.glow[t * 3]! + b * s.glow[t * 3 + 1]! + c * s.glow[t * 3 + 2]!;
      const col = [at(s.color, 0), at(s.color, 1), at(s.color, 2)];
      // Backs show in magenta: a flipped face or a hole is seen at once.
      const wrong = back && env.BACKS === '1';
      img[i * 3] = wrong ? 1 : col[0]! * (sun * 1.05 + sky * 0.92 + glow);
      img[i * 3 + 1] = wrong ? 0 : col[1]! * (sun * 0.97 + sky + glow);
      img[i * 3 + 2] = wrong ? 1 : col[2]! * (sun * 0.82 + sky * 1.12 + glow);
    },
    cull,
  );
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let j = 0; j < k; j++)
          for (let i = 0; i < k; i++) v += img[((y * k + j) * W + x * k + i) * 3 + c]!;
        out[(y * w + x) * 3 + c] = byte(v / (k * k));
      }
  return out;
}

function openKit(): { kit: Kit | null; manifest: KitManifest | null } {
  const id = PACKS[env.PACK ?? 'medieval-north']!.kit;
  if (env.KIT === 'none' || !id) return { kit: null, manifest: null };
  const glb = env.KIT ?? join(ASSETS, `${id}.glb`);
  const json = env.MANIFEST ?? join(DATA, `${id}.kit.json`);
  if (!existsSync(glb) || !existsSync(json)) return { kit: null, manifest: null };
  const b = readFileSync(glb);
  return {
    kit: parseKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer),
    manifest: JSON.parse(readFileSync(json, 'utf8')) as KitManifest,
  };
}

it('draws a sheet of composed houses', () => {
  const pack = PACKS[env.PACK ?? 'medieval-north']!;
  const { kit, manifest } = openKit();
  const geometry: GeometryOf = (part, lod) => {
    const p = kit?.get(part);
    return p ? (p.lods[lod] ?? null) : undefined;
  };
  const types = list(env.TYPES, Object.keys(pack.houses).join(',')) as HouseType[];
  const seeds = Array.from({ length: Number(env.SEEDS ?? 3) }, (_, i) => Number(env.SEED ?? 1) + i);
  const slopes = list(env.SLOPES, '0,2.2').map(Number);
  const states = list(env.STATES, 'sound') as HouseState[];
  const lods = list(env.LOD, '0').map(Number);
  const w = Number(env.W ?? 420);
  const h = Number(env.H ?? 330);
  const columns = seeds.length * slopes.length * states.length * lods.length;
  const img = new Uint8Array(w * columns * h * types.length * 3);
  const missing = new Set<string>();
  types.forEach((type, row) => {
    let col = 0;
    for (const slope of slopes)
      for (const state of states)
        for (const lod of lods)
          for (const seed of seeds) {
            const house = sampleHouse(pack, type, seed, {
              slope,
              state,
              ...(env.TOWER ? { tower: true } : {}),
              ...(env.WEALTH ? { wealth: Number(env.WEALTH) } : {}),
            });
            const t0 = performance.now();
            const build = composeHouse(house, pack, manifest, RockKind.Granite);
            const t1 = performance.now();
            const mesh = meshHouse(build, geometry, lod, {
              kit: manifest,
              interior: env.INTERIOR === '1',
            });
            const t2 = performance.now();
            for (const p of build.parts) if (!kit?.has(p.part)) missing.add(p.part);
            if (env.STATS === '1')
              console.log(
                `${type} ${seed} slope ${slope} lod ${lod}: ${build.parts.length} parts, ${mesh.index.length / 3} triangles, ${mesh.slot.length} vertices, compose ${(t1 - t0).toFixed(1)} ms, mesh ${(t2 - t1).toFixed(1)} ms`,
              );
            const scene: Scene = { position: [], normal: [], color: [], glow: [] };
            if (env.INSIDE && build.interior) {
              const inside = meshHouse(
                { ...build, parts: [], faces: [], boxes: [] },
                geometry,
                lod,
                { interior: true },
              );
              console.log(
                `${type} ${seed}: inside ${inside.index.length / 3} triangles, ${build.interior.solids.length} solids`,
              );
              addMesh(scene, inside);
              for (const q of build.interior.spots) addPerson(scene, q.at[0], q.at[1], q.at[2]);
              const eyed = env.INSIDE === 'eye';
              const spot =
                build.interior.spots.find((q) => q.what === env.SPOT) ??
                build.interior.spots[Number(env.SPOT ?? build.interior.spots.length - 1)]!;
              const yaw = (Number(env.YAW ?? 32) * Math.PI) / 180;
              const pic = eyed
                ? shoot(
                    scene,
                    w,
                    h,
                    [0, 0, 0],
                    1,
                    Math.atan2(-spot.facing[0], -spot.facing[2]) + (env.YAW ? yaw : 0),
                    0.02,
                    false,
                    [spot.at[0], spot.at[1] + 2.3, spot.at[2]],
                  )
                : shoot(
                    scene,
                    w,
                    h,
                    [0, 2.5, 0],
                    20 / Number(env.ZOOM ?? 1),
                    yaw,
                    (Number(env.PITCH ?? 35) * Math.PI) / 180,
                    true,
                  );
              for (let y = 0; y < h; y++)
                img.set(
                  pic.subarray(y * w * 3, (y + 1) * w * 3),
                  ((row * h + y) * w * columns + col * w) * 3,
                );
              col++;
              continue;
            }
            addMesh(scene, mesh);
            addGround(scene, house);
            const door = build.doors[0];
            if (door)
              addPerson(
                scene,
                door.at[0] + 1.6,
                house.frontZ! - house.floorZ,
                house.halfWidth + 2.2,
              );
            const top = Math.max(...build.masses.map((m) => m.top));
            const wing = house.wing;
            const reach = Math.max(
              2 * Math.max(house.halfLength, house.halfWidth) + (wing ? wing.halfLength : 0),
              (top + build.drop) * 1.35,
              6,
            );
            const target: V3 = [0, (top - build.drop) * 0.42, wing ? -wing.v * 0.3 : 0];
            const yaw = (Number(env.YAW ?? (col % 2 ? -32 : 32)) * Math.PI) / 180;
            const pitch = (Number(env.PITCH ?? 13) * Math.PI) / 180;
            const pic = shoot(
              scene,
              w,
              h,
              target,
              (reach * 0.86 + 2.6) / Number(env.ZOOM ?? 1),
              slope > 0 && !env.YAW ? yaw + Math.PI : yaw,
              pitch,
            );
            for (let y = 0; y < h; y++)
              img.set(
                pic.subarray(y * w * 3, (y + 1) * w * 3),
                ((row * h + y) * w * columns + col * w) * 3,
              );
            col++;
          }
  });
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `${env.NAME ?? 'sheet'}.png`);
  writeFileSync(file, encodePng(w * columns, h * types.length, img));
  console.log(`${file}${missing.size ? `; plain boxes for ${[...missing].join(', ')}` : ''}`);
});
