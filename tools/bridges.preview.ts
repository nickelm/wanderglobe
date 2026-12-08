/**
 * Bridge kit previews without a GPU: each kind assembled along a synthetic deck
 * line over a synthetic river or valley (green ground, blue water), drawn with the
 * model previews' CPU rasterizer into tools/out/bridge-<name>.png, four views:
 *
 *   top left: three-quarter from above;  top right: side elevation;
 *   bottom left: close three-quarter of the middle;  bottom right: close-up of the near end.
 *
 * Also prints each bridge's parts, triangles and draw calls (one per structure).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/bridges.preview.ts
 *   BRIDGES=stone-river,valley-tall   (default: all)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import type { BuiltModel } from '../src/render/common/models/builder';
import { hexToLinear } from '../src/render/common/models/palettes';
import { mergeParts, placeBridge } from '../src/render/world/infra/bridgeKit';
import type { BridgeLine, BridgeStyle } from '../src/render/world/infra/bridgeKit';
import { archCount } from '../src/world/graph/bridges';
import { gnomonic } from '../src/world/networks/pieces';
import { draw, flatSoft, view } from './modelRaster';
import { encodePng } from './png';

const R = PLANET_RADIUS;
const W = Number(process.env.W ?? 800);
const H = Number(process.env.H ?? 400);

interface Sample {
  name: string;
  style: BridgeStyle;
  /** Length (m) of the line. */
  length: number;
  /** Deck and ground elevation at x m from the middle. */
  deck: (x: number) => number;
  ground: (x: number) => number;
  /** Water level, if over a river. */
  water?: number;
  width: number;
  river: boolean;
  span?: number;
}

const valley = (depth: number, half: number) => (x: number) =>
  100 - depth * Math.max(0, 1 - (Math.abs(x) / half) ** 2);
const SAMPLES: Sample[] = [
  {
    name: 'stone-river',
    style: 'stone',
    length: 96,
    deck: () => 107,
    ground: (x) => (Math.abs(x) > 40 ? 106.5 : Math.abs(x) > 34 ? 101 : 96),
    water: 99,
    width: 14,
    river: true,
    span: 76,
  },
  {
    name: 'stone-valley',
    style: 'stone',
    length: 260,
    deck: (x) => 100 + 0.02 * x,
    ground: valley(48, 130),
    width: 14,
    river: false,
  },
  {
    name: 'stone-valley-tall',
    style: 'stone',
    length: 640,
    deck: (x) => 100 + 0.01 * x,
    ground: valley(95, 320),
    width: 14,
    river: false,
  },
  {
    name: 'stone-valley-piece',
    style: 'stone',
    length: 1200,
    deck: (x) => 100 + 0.005 * x,
    ground: valley(120, 600),
    width: 14,
    river: false,
  },
  {
    name: 'timber-river',
    style: 'timber',
    length: 70,
    deck: () => 106,
    ground: (x) => (Math.abs(x) > 30 ? 105.5 : 97),
    water: 99.5,
    width: 9,
    river: true,
  },
  {
    name: 'rope-gorge',
    style: 'rope',
    length: 130,
    deck: () => 100,
    ground: (x) => (Math.abs(x) > 60 ? 99.5 : 100 - 70 * (1 - (Math.abs(x) / 62) ** 6)),
    width: 9,
    river: false,
  },
];

it('bridge kit previews', () => {
  const only = process.env.BRIDGES?.split(',').map((s) => s.trim());
  const out = join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  const lines: string[] = [];
  for (const b of SAMPLES) {
    if (only && !only.includes(b.name)) continue;
    const c = latLonToDirection(30 * DEG, 10 * DEG);
    const frame = gnomonic(c, R);
    const points: Vec3d[] = [];
    const deck: number[] = [];
    const ground: number[] = [];
    const n = Math.round(b.length / 10);
    for (let i = 0; i <= n; i++) {
      const x = -b.length / 2 + (i * b.length) / n;
      points.push(frame.toSphere(x, 0));
      deck.push(b.deck(x));
      ground.push(b.ground(x));
    }
    const span = b.span ?? b.length;
    const line: BridgeLine = {
      points,
      deck,
      ground,
      width: b.width,
      style: b.style,
      river: b.river,
      span,
      arches: b.style === 'stone' ? archCount(span) : 0,
    };
    const parts = placeBridge(line, R);
    const g = mergeParts(parts, points[0]!.clone().scale(R));
    const counts = new Map<string, number>();
    for (const p of parts) counts.set(p.model, (counts.get(p.model) ?? 0) + 1);
    lines.push(
      `${b.name.padEnd(18)} ${String(b.length).padStart(5)} m  ${String(g.triangles).padStart(6)} tris  ` +
        `1 draw call  ${[...counts].map(([k, v]) => `${k.replace('bridge-', '')} ${v}`).join(', ')}`,
    );
    // The local frame: x along the line, y up, z to the right; origin at the middle on the ground.
    const up = c.clone();
    const fwd = points[n]!.clone().sub(points[0]!);
    fwd.addScaled(up, -fwd.dot(up)).normalize();
    const right = fwd.clone().cross(up).normalize();
    const center = c.clone().scale(R + 100);
    const local = (px: number, py: number, pz: number): [number, number, number] => {
      const dx = px - center.x;
      const dy = py - center.y;
      const dz = pz - center.z;
      return [
        dx * fwd.x + dy * fwd.y + dz * fwd.z,
        dx * up.x + dy * up.y + dz * up.z,
        dx * right.x + dy * right.y + dz * right.z,
      ];
    };
    const tris: {
      p: number[];
      n: number[];
      c: number[];
      ao: number;
      s?: number[];
      t?: number[];
    }[] = [];
    for (let t = 0; t < g.triangles; t++) {
      const p: number[] = [];
      for (let k = 0; k < 3; k++) {
        const o = (t * 3 + k) * 3;
        p.push(
          ...local(
            g.origin.x + g.position[o]!,
            g.origin.y + g.position[o + 1]!,
            g.origin.z + g.position[o + 2]!,
          ),
        );
      }
      const o = t * 9;
      const nl = [g.normal[o]!, g.normal[o + 1]!, g.normal[o + 2]!];
      const nn = [
        nl[0]! * fwd.x + nl[1]! * fwd.y + nl[2]! * fwd.z,
        nl[0]! * up.x + nl[1]! * up.y + nl[2]! * up.z,
        nl[0]! * right.x + nl[1]! * right.y + nl[2]! * right.z,
      ];
      // The soft forms (WP-2.55b): the smooth normals in the local frame, their occlusion, the tint.
      const s: number[] = [];
      for (let k = 0; k < 3; k++) {
        const q = (t * 3 + k) * 4;
        const sl = [g.soft[q]!, g.soft[q + 1]!, g.soft[q + 2]!];
        s.push(
          sl[0]! * fwd.x + sl[1]! * fwd.y + sl[2]! * fwd.z,
          sl[0]! * up.x + sl[1]! * up.y + sl[2]! * up.z,
          sl[0]! * right.x + sl[1]! * right.y + sl[2]! * right.z,
          g.soft[q + 3]!,
        );
      }
      tris.push({
        p,
        n: nn,
        c: [g.color[o]!, g.color[o + 1]!, g.color[o + 2]!],
        ao: g.ao[t * 3]!,
        s,
        t: Array.from(g.tint.subarray(o, o + 9)),
      });
    }
    // Ground: a strip 120 m wide over the profile, extended a fifth beyond each end, and water.
    const grass = hexToLinear('#7A8C4A');
    const bank = hexToLinear('#8A7458');
    const blue = hexToLinear('#2F6B73');
    const ext = b.length * 0.2;
    const step = 5;
    const gz = 70;
    const gAt = (x: number) => b.ground(Math.max(-b.length / 2, Math.min(b.length / 2, x))) - 100;
    const quad = (a: number[], bb: number[], cc: number[], d: number[], col: number[]) => {
      for (const [p0, p1, p2] of [
        [a, bb, cc],
        [a, cc, d],
      ] as number[][][]) {
        const e1 = [p1![0]! - p0![0]!, p1![1]! - p0![1]!, p1![2]! - p0![2]!];
        const e2 = [p2![0]! - p0![0]!, p2![1]! - p0![1]!, p2![2]! - p0![2]!];
        let nn = [
          e1[1]! * e2[2]! - e1[2]! * e2[1]!,
          e1[2]! * e2[0]! - e1[0]! * e2[2]!,
          e1[0]! * e2[1]! - e1[1]! * e2[0]!,
        ];
        const l = Math.hypot(...nn) || 1;
        nn = nn.map((v) => v / l);
        if (nn[1]! < 0) nn = nn.map((v) => -v);
        tris.push({ p: [...p0!, ...p1!, ...p2!], n: nn, c: col, ao: 1 });
      }
    };
    for (let x = -b.length / 2 - ext; x < b.length / 2 + ext; x += step) {
      const y0 = gAt(x);
      const y1 = gAt(x + step);
      const steep = Math.abs(y1 - y0) / step > 0.6;
      quad(
        [x, y0, -gz],
        [x + step, y1, -gz],
        [x + step, y1, gz],
        [x, y0, gz],
        steep ? bank : grass,
      );
    }
    if (b.water !== undefined) {
      const wy = b.water - 100;
      const half = b.length / 2;
      quad([-half, wy, -gz], [half, wy, -gz], [half, wy, gz], [-half, wy, gz], blue);
    }
    const m = toModel(b.name, tris);
    const img = new Uint8Array(W * 2 * H * 2 * 3);
    const deckMid = b.deck(0) - 100;
    const lowMid = b.ground(0) - 100;
    const whole = { center: [0, (deckMid + lowMid) / 2, 0] as [number, number, number] };
    const L = b.length;
    const near = -L / 2 + Math.min(18, L / 6);
    const drop = Math.min(14, (b.deck(0) - b.ground(0)) / 2);
    const cells: [number, number, number, number, object][] = [
      [0, 0, -Math.PI * 0.3, 0.42, { ...whole, size: L * 0.62 }],
      [W, 0, Math.PI / 2, 0.02, { ...whole, size: L * 0.56 }],
      [0, H, -Math.PI * 0.18, 0.2, { center: [0, deckMid - drop, 0], size: Math.min(L, 90) * 0.5 }],
      [W, H, -Math.PI * 0.36, 0.22, { center: [near, b.deck(near) - 104, 0], size: 24 }],
    ];
    for (const [ox, oy, yaw, pitch, framing] of cells)
      draw(img, W * 2, ox, oy, m, view(yaw, pitch), false, {
        w: W,
        h: H,
        ...framing,
      });
    writeFileSync(join(out, `bridge-${b.name}.png`), encodePng(W * 2, H * 2, img));
  }
  writeFileSync(join(out, 'bridges.txt'), lines.join('\n') + '\n');
  console.info(lines.join('\n'));
}, 600_000);

/** Triangles in the local frame as a model the rasterizer draws. */
function toModel(
  name: string,
  tris: { p: number[]; n: number[]; c: number[]; ao: number; s?: number[]; t?: number[] }[],
): BuiltModel {
  const count = tris.length;
  const position = new Float32Array(count * 9);
  const normal = new Float32Array(count * 9);
  const color = new Float32Array(count * 9);
  const ao = new Float32Array(count * 3);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  tris.forEach((t, i) => {
    position.set(t.p, i * 9);
    for (let k = 0; k < 3; k++) {
      normal.set(t.n, i * 9 + k * 3);
      color.set(t.c, i * 9 + k * 3);
      ao[i * 3 + k] = t.ao;
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, t.p[k * 3 + a]!);
        max[a] = Math.max(max[a]!, t.p[k * 3 + a]!);
      }
    }
  });
  return {
    id: name,
    name,
    class: 'building',
    triangles: count,
    position,
    normal,
    color,
    ao,
    ...soften(flatSoft(normal, color, ao), tris),
    material: new Uint8Array(count).fill(255),
    group: new Uint16Array(count),
    groupNames: ['bridge'],
    emissives: [],
    bounds: { min, max },
  };
}

/** The bridge's own soft forms over the flat ones of the ground and water. */
function soften(
  flat: { soft: Float32Array; tint: Float32Array; paint: Float32Array },
  tris: { s?: number[]; t?: number[] }[],
): { soft: Float32Array; tint: Float32Array; paint: Float32Array } {
  tris.forEach((t, i) => {
    if (t.s) flat.soft.set(t.s, i * 12);
    if (t.t) flat.tint.set(t.t, i * 9);
  });
  return flat;
}
