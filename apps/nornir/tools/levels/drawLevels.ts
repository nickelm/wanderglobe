/** Draws a level map: the whole globe over a close view of each realm's way. */
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { AreaIndex, cellAt } from '../../src/game/director';
import type { DirectorWorld, LevelMap } from '../../src/game/director';

type RGB = [number, number, number];
const SEA: RGB = [214, 222, 228];
/** From level 1 to 50: green, yellow, orange, red, violet. */
const RAMP: RGB[] = [
  [196, 226, 178],
  [142, 196, 134],
  [228, 208, 112],
  [226, 150, 84],
  [196, 86, 84],
  [112, 62, 124],
];
const colorOf = (level: number): RGB => {
  const t = ((level - 1) / 49) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(t));
  return RAMP[i]!.map((a, k) => a + (RAMP[i + 1]![k]! - a) * (t - i)) as RGB;
};

function encodePng(w: number, h: number, rgb: Uint8Array): Buffer {
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc(h * (1 + 3 * w));
  for (let y = 0; y < h; y++)
    raw.set(rgb.subarray(3 * w * y, 3 * w * (y + 1)), y * (1 + 3 * w) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ]);
}

export function drawLevels(world: DirectorWorld, map: LevelMap, file: string): void {
  const W = 1800;
  const globeH = 900;
  const side = 600;
  const H = globeH + side * Math.ceil(map.ways.length / 3);
  const rgb = new Uint8Array(3 * W * H).fill(255);
  const index = new AreaIndex(map.areas, world);
  const put = (x: number, y: number, c: RGB) => rgb.set(c, 3 * (y * W + x));
  const sea = (x: number, y: number, z: number): boolean => zoneAt(x, y, z) === 0xffff;
  const zoneAt = zoneLookup(world);
  const shade = (at: number): RGB => {
    const a = map.areas[at]!;
    return colorOf((a.low + a.high) / 2);
  };
  // The globe, every other pixel.
  for (let y = 0; y < globeH; y += 2)
    for (let x = 0; x < W; x += 2) {
      const lon = (x / W) * 2 * Math.PI - Math.PI;
      const lat = Math.PI / 2 - (y / globeH) * Math.PI;
      const d = [
        Math.cos(lat) * Math.sin(lon),
        Math.sin(lat),
        Math.cos(lat) * Math.cos(lon),
      ] as const;
      const at = sea(...d) ? -1 : index.at(...d);
      const c = at < 0 ? SEA : shade(at);
      for (const [i, j] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const)
        put(x + i, y + j, c);
    }
  const dot = (x: number, y: number, r: number, c: RGB, box = [0, 0, W, H]) => {
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const [u, v] = [Math.round(x + i), Math.round(y + j)];
        if (i * i + j * j <= r * r && u >= box[0]! && v >= box[1]! && u < box[2]! && v < box[3]!)
          put(u, v, c);
      }
  };
  map.ways.forEach((way, k) => {
    const p = way.points;
    for (let i = 0; i < p.length; i += 3) {
      const lon = Math.atan2(p[i]!, p[i + 2]!);
      const lat = Math.asin(p[i + 1]!);
      dot(
        ((lon + Math.PI) / (2 * Math.PI)) * W,
        ((Math.PI / 2 - lat) / Math.PI) * globeH,
        2,
        [20, 20, 30],
      );
    }
    // The way close by: the plane that touches the globe at its middle.
    const [ox, oy] = [(k % 3) * side, globeH + Math.floor(k / 3) * side];
    const c = [0, 0, 0];
    for (let i = 0; i < p.length; i++) c[i % 3]! += p[i]!;
    const l = Math.hypot(...c);
    const [cx, cy, cz] = c.map((v) => v / l) as RGB;
    const h = Math.hypot(cx, cz);
    const e: RGB = [cz / h, 0, -cx / h];
    const n: RGB = [cy * e[2] - cz * e[1], cz * e[0] - cx * e[2], cx * e[1] - cy * e[0]];
    let far = 20_000;
    const flat = (x: number, y: number, z: number): [number, number] => {
      const dot3 = (a: RGB) => (a[0] * x + a[1] * y + a[2] * z) * world.radius;
      return [dot3(e), -dot3(n)];
    };
    for (let i = 0; i < p.length; i += 3)
      far = Math.max(far, ...flat(p[i]!, p[i + 1]!, p[i + 2]!).map(Math.abs));
    far *= 1.15;
    const of = (px: number, py: number): RGB => {
      const u = ((px / side) * 2 - 1) * far;
      const v = -((py / side) * 2 - 1) * far;
      const q = [0, 1, 2].map((i) => [cx, cy, cz][i]! * world.radius + e[i]! * u + n[i]! * v);
      const m = Math.hypot(...q);
      return q.map((a) => a / m) as RGB;
    };
    const ids = new Int32Array(side * side);
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const d = of(x, y);
        ids[y * side + x] = sea(...d) ? -1 : index.at(...d);
      }
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const at = ids[y * side + x]!;
        const edge =
          (x > 0 && ids[y * side + x - 1] !== at) || (y > 0 && ids[(y - 1) * side + x] !== at);
        const frame = x === 0 || y === 0;
        put(
          ox + x,
          oy + y,
          frame ? [255, 255, 255] : edge ? [110, 104, 100] : at < 0 ? SEA : shade(at),
        );
      }
    const box = [ox + 1, oy + 1, ox + side, oy + side];
    const draw = (x: number, y: number, z: number, r: number, color: RGB) => {
      const [u, v] = flat(x, y, z);
      dot(ox + ((u / far + 1) / 2) * side, oy + ((v / far + 1) / 2) * side, r, color, box);
    };
    for (let i = 3; i < p.length; i += 3)
      for (let t = 0; t <= 1; t += 0.05)
        draw(
          p[i - 3]! * (1 - t) + p[i]! * t,
          p[i - 2]! * (1 - t) + p[i + 1]! * t,
          p[i - 1]! * (1 - t) + p[i + 2]! * t,
          1,
          [20, 20, 30],
        );
    const s = world.graph.settlements;
    for (let i = 0; i < s.population.length && s.population[i]! >= 1000; i++) {
      const [x, y, z] = [s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!];
      if (x * cx + y * cy + z * cz > 0.8) draw(x, y, z, 3, [250, 250, 250]);
    }
    draw(p[0]!, p[1]!, p[2]!, 6, [255, 255, 255]);
    draw(p[0]!, p[1]!, p[2]!, 4, [20, 90, 200]);
  });
  writeFileSync(file, encodePng(W, H, rgb));
}

function zoneLookup(world: DirectorWorld): (x: number, y: number, z: number) => number {
  const { zone } = world.zones;
  const n = Math.round(Math.sqrt(zone.length / 6));
  return (x, y, z) => zone[cellAt(n, x, y, z)]!;
}
