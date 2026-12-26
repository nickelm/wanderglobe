/** The ground sent to a worker answers as the world's own does (WP-2.123). */
import { describe, expect, it } from 'vitest';
import { STREAM_TUNING } from '../src/world/water/streams';
import { neighborTile, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { offsetPoint } from '../src/world/edits';
import type { ChannelSource } from '../src/world/edits/channels';
import { TerrainEdits } from '../src/world/edits/terrainEdits';
import { tileGround } from '../src/world/query/ground';
import { WorldQuery } from '../src/world/query';
import type { RiverSegments } from '../src/world/riverIndex';
import { EX, EXTRA_FIELDS } from '../src/world/water/types';
import { segmentDistance, tileCap } from '../src/world/water/segmentBins';
import { SettlementFrame } from '../src/world/settlements/frame';
import { FINER } from '../src/world/walk';
import { newWalkSample, sampleWalk } from '../src/world/walk/fill';
import { plainGround, walkGround } from '../src/world/walk/ground';

const R = 500_000;
const HERE = tileForDirection(new Vec3d(0.31, 0.42, 0.86).normalize(), 6);
const CENTER = tileCap(HERE).center;
const at = (x: number, y: number) => offsetPoint(CENTER, Math.atan2(x, y), Math.hypot(x, y), 0, R);

/** Hills in the tile's own texels. */
const tileOf = (key: TileKey) => {
  const n = 260;
  const height = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      height[j * n + i] =
        400 + 90 * Math.sin((key.x * 256 + i) / 17) * Math.cos((key.y * 256 + j) / 23);
  return {
    key,
    height,
    material: new Uint32Array(n * n).fill(((200 << 24) | 4) >>> 0),
    lake: new Float32Array(n * n).fill(-1e30),
    minHeight: 300,
    maxHeight: 500,
  };
};

/** Rivers and, with `streams`, more segments that only the plan's source lists. */
const waterOf = (
  lines: readonly (readonly [Vec3d, Vec3d, number])[],
  rivers: number,
): ChannelSource => {
  const F = 12;
  const data = new Float64Array(lines.length * F);
  const extra = new Float32Array(lines.length * EXTRA_FIELDS);
  lines.forEach(([a, b, w], i) =>
    data.set([a.x, a.y, a.z, b.x, b.y, b.z, w, w, 380, 379, 380, 379], i * F),
  );
  lines.forEach((_, i) => {
    const set = (k: number, v: number) => (extra[i * EXTRA_FIELDS + k] = v);
    for (const k of [EX.depthA, EX.depthB]) set(k, 2);
    for (const k of [EX.leftA, EX.leftB, EX.rightA, EX.rightB]) set(k, 1);
    for (const k of [EX.wallA, EX.wallB]) set(k, 0.7);
    set(EX.cut, 20);
    set(EX.turnsB, 40);
  });
  const segments: RiverSegments = { count: lines.length, data, fields: F };
  const near = (k: TileKey, margin: number, most: number): number[] => {
    const cap = tileCap(k);
    const out: number[] = [];
    for (let i = 0; i < most; i++)
      if (segmentDistance(data, i, cap.center, R, F) <= Math.sin(cap.angle) * R + margin)
        out.push(i);
    return out;
  };
  return {
    segments,
    forTile: (k, margin) => near(k, margin, rivers),
    source: {
      segments,
      extra,
      forTile: (k: TileKey, margin: number) =>
        near(k, margin, k.level >= STREAM_TUNING.level ? lines.length : rivers),
    },
  };
};

const pad = (center: Vec3d, half: number, elevation: number) => ({
  center,
  heading: 0.4,
  along0: -half,
  along1: half,
  across0: -half,
  across1: half,
  elevation,
  margin: 30,
});

describe('the ground of some tiles, cut from the world', () => {
  const far = offsetPoint(CENTER, 1, 90_000, 0, R);
  const rivers = waterOf(
    [
      [far, offsetPoint(far, 1, 900, 0, R), 40],
      [at(-3000, 1000), at(3000, 1400), 24],
      [at(500, -3000), at(900, -1000), 3],
    ],
    2,
  );
  const edits = new TerrainEdits({
    radius: R,
    channels: rivers,
    pads: [pad(far, 60, 900), pad(at(200, 300), 80, 470), pad(at(-900, 1100), 70, 350)],
  });
  const keys = [HERE, neighborTile(HERE, 1, 0)];
  const plain = plainGround({ radius: R, edits, rivers }, keys.map(tileOf));
  const world = {
    seed: 'x',
    radius: R,
    relief: null,
    settlements: {
      points: Float64Array.of(
        ...(() => {
          const p = at(-2500, -2500);
          return [p.x, p.y, p.z];
        })(),
      ),
      population: Float32Array.of(3000),
    },
  };
  const sent = walkGround(world, null, structuredClone(plain));

  it('carries only what reaches them', () => {
    expect(plain.water!.segments.count).toBe(2);
    expect(plain.water!.rivers).toBe(1);
    expect(plain.edits!.opAt.length).toBe(2);
    expect(plain.edits!.opAt.length).toBeLessThan(edits.stack.operatorCount);
  });

  it('gives the same heights and water', () => {
    const whole = new WorldQuery({
      radius: R,
      rivers,
      ground: tileGround({
        radius: R,
        seed: 'x',
        edits,
        fineRelief: null,
        tile: (k) => (k.level === 6 ? tileOf(k) : null),
      }),
    });
    let edited = 0;
    let wet = 0;
    const bare = new WorldQuery({
      radius: R,
      ground: tileGround({
        radius: R,
        seed: 'x',
        edits: null,
        tile: (k) => (k.level === 6 ? tileOf(k) : null),
      }),
    });
    for (const [cx, cy] of [
      [0, 1200],
      [200, 300],
      [-900, 1100],
      [700, -2000],
      [2000, 1330],
    ] as const)
      for (let i = 0; i < 40; i++) {
        const d = at(cx + ((i * 37) % 90) - 45, cy + ((i * 53) % 110) - 55);
        const h = whole.body.height(d);
        expect(sent.height(d)).toBe(h);
        const w = whole.body.waterLevel!(d);
        expect(sent.waterLevel!(d)).toBe(w);
        if (h !== bare.body.height(d)) edited++;
        if (w !== null) wet++;
      }
    expect(edited).toBeGreaterThan(20);
    expect(wet).toBeGreaterThan(5);
    expect(sent.height(far)).toBeNull();
  });

  it('reads the same ground by places of a plane', () => {
    const m = at(0, 0);
    const frame = new SettlementFrame([m.x, m.y, m.z], R);
    const plane = sent.plane!(frame);
    const walk = newWalkSample();
    let dry = 0;
    let wet = 0;
    for (const [cx, cy] of [
      [0, 1200],
      [200, 300],
      [-900, 1100],
      [700, -2000],
      [2000, 1330],
    ] as const)
      for (let i = 0; i < 300; i++) {
        const [x, y] = [cx + ((i * 37.3) % 190) - 95, cy + ((i * 53.7) % 210) - 105];
        const d = new Vec3d(...frame.toSphere(x, y));
        const h = plane.height(x, y);
        const [cornerX, cornerY] = [Math.floor(x / 8) * 8, Math.floor(y / 8) * 8];
        const most = plane.steepest(cornerX, cornerY, 8);
        // Where water may stand the ground itself is asked, for the whole square about it too.
        if (Number.isNaN(h)) {
          expect(most).toBe(Infinity);
          if (sent.waterLevel!(d) !== null) wet++;
          continue;
        }
        dry++;
        expect(sent.waterLevel!(d)).toBeNull();
        expect(Math.abs(h - sent.height(d)!)).toBeLessThan(2e-3);
        sampleWalk(sent, d, R, 0.5, walk);
        const slope = plane.slope(x, y, 0.5);
        expect(Math.abs(slope - walk.slope)).toBeLessThan(5e-3);
        // No facet by the place is steeper than the square's steepest.
        expect(slope).toBeLessThanOrEqual(most * Math.SQRT2 + 1e-9);
      }
    expect(dry).toBeGreaterThan(900);
    expect(wet).toBeGreaterThan(10);
    // The river's depth along its middle, and none far from it.
    const river = (x: number) => 1200 + (x / 3000) * 200;
    const on = at(300, river(300));
    const [px, py] = frame.toPlane(on.x, on.y, on.z);
    expect(plane.deepNear(px, py, 10)).toBeCloseTo(2, 3);
    expect(plane.deepNear(px, py + 60, 10)).toBe(0);
  });

  it('says where to look closer and what trees and houses take', () => {
    expect(sent.finer!(at(200, 300))).toBe(FINER.edit);
    expect(sent.finer!(at(2000, 1330))).toBe(FINER.river);
    expect(sent.finer!(at(1500, -3500))).toBe(FINER.no);
    expect(sent.blocked!(at(-2500, -2500))).toBe(0.25);
    const wood = sent.blocked!(at(1500, -3500));
    expect(wood).toBeGreaterThan(0.005);
    expect(wood).toBeLessThan(0.02);
  });
});
