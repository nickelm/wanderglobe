/**
 * The fields' boundaries along a walk toward them (render/world/fields/boundaryLayer.ts): at each
 * step of a straight approach, every 3 m stretch of wall or hedge near TARGET: whether the vertex
 * stage draws it, as its near kit or under its far block, and how high it stands over the ground as
 * the terrain draws it at that distance (tools/drawnSurface.ts). No picture: the terrain and the
 * layer are updated as a frame of H px at 60° would, and the instances in the pools are read back.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/boundaryApproach.preview.ts
 *
 * Env: SEED (1983), TARGET=lat,lon (degrees), HEADING (degrees, the way walked, 0), FROM, TO, STEP
 * (m from the target: 1500, 50, 10), RADIUS (m round the target whose stretches count, 120), H
 * (1080) and ASPECT (1.78), ALIGNMENTS (a saved record), FRAMES (updates a step beside the
 * settling, 2), OUT (a folder for `approach.json`).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  BOUNDARY_FLOATS,
  BOUNDARY_MODELS,
  FAR_MODELS,
  KIT,
} from '../src/render/world/fields/boundaryChunks';
import type { BoundaryChunk } from '../src/render/world/fields/boundaryChunks';
import { localFrame } from '../src/world/edits/frame';
import type { Alignments } from '../src/world/networks/alignments';
import { testGpu } from '../tests/gpu/device';
import { benchScene } from './benchScene';
import { DrawnSurface } from './drawnSurface';

const env = process.env;

it('walks toward the fields’ boundaries', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'boundary-approach');
  mkdirSync(out, { recursive: true });
  const [lat, lon] = (env.TARGET ?? '-45.87,115.80').split(',').map(Number);
  const heading = Number(env.HEADING ?? 0) * DEG;
  const [from, to, step] = [Number(env.FROM ?? 1500), Number(env.TO ?? 50), Number(env.STEP ?? 10)];
  const radius = Number(env.RADIUS ?? 120);
  const b = await benchScene(gpu, {
    seed: env.SEED ?? '1983',
    width: 64,
    height: 36,
    alignments: env.ALIGNMENTS
      ? (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments)
      : undefined,
  });
  const { terrain, fieldBoundaries: layer } = b.scene;
  const R = b.params.radius;
  const target = latLonToDirection(lat! * DEG, lon! * DEG);
  const { east, north } = localFrame(target);
  const way = east.clone().scale(Math.sin(heading)).addScaled(north, Math.cos(heading));
  const spot = (back: number) =>
    target
      .clone()
      .addScaled(way, -back / R)
      .normalize();
  const stats = { build: 0, copy: 0, n: 0, chunks: 0, instances: 0 };
  /** One frame's update of the terrain and the layer from `back` m before the target. */
  const frame = async (back: number): Promise<Vec3d> => {
    const d = spot(back);
    const g = Math.max(0, terrain.displaySurfaceAt(d) ?? 0);
    const eye = d.clone().scale(R + g + 1.7);
    const fwd = target
      .clone()
      .scale(R + Math.max(0, terrain.displaySurfaceAt(target) ?? g))
      .sub(eye);
    fwd.normalize();
    const up = d.clone().addScaled(fwd, -d.dot(fwd)).normalize();
    b.scene.builds.beginFrame();
    terrain.update({
      eye,
      forward: fwd,
      up,
      fovY: 60 * DEG,
      aspect: Number(env.ASPECT ?? 1.78),
      viewportHeight: Number(env.H ?? 1080),
      radius: R,
      maxHeight: b.scene.globe.maxDisplayedHeight,
      dt: 0,
    });
    layer.update(eye, 1.7);
    stats.build += layer.stats.buildMs;
    stats.copy += layer.stats.copyMs;
    stats.n++;
    stats.chunks = Math.max(stats.chunks, layer.stats.chunks);
    stats.instances = Math.max(stats.instances, layer.stats.instances);
    await gpu.finish();
    await new Promise((r) => setTimeout(r, 1));
    return eye;
  };
  const settle = async (back: number, most: number) => {
    for (let f = 0, still = 0; f < most && still < 3; f++) {
      await frame(back);
      const s = terrain.stats;
      still = s.pending + s.waiting + s.settling + layer.stats.pending === 0 ? still + 1 : 0;
    }
  };
  await settle(from, 4000);
  console.log(`settled: ${JSON.stringify(terrain.stats)}`);

  type Built = {
    chunk: BoundaryChunk;
    slot: number;
    far: number[];
    blocks: (number[] | null)[];
  };
  const { chunks, offsets } = layer as unknown as {
    chunks: Map<string, Built>;
    offsets: { array: { w: number }[] };
  };
  const F = BOUNDARY_FLOATS;
  const surface = new DrawnSurface(terrain);
  /** A stretch: where it is, its far block, whether each is up. */
  const stretches = () => {
    const list: {
      id: string;
      a: Vec3d;
      b: Vec3d;
      hs: number;
      wall: boolean;
      /** Whether the near instance is in the pools. */
      up: boolean;
      /** `lap`: how far within the near range its chunk's far strip begins (m). */
      far: { a: Vec3d; b: Vec3d; hs: number; up: boolean; lap: number } | null;
    }[] = [];
    for (const [key, built] of chunks) {
      const { chunk } = built;
      const at = (data: Float32Array, o: number) =>
        new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!).add(chunk.origin);
      for (let m = 0; m < BOUNDARY_MODELS.length; m++) {
        if (FAR_MODELS.has(m) || m > 5) continue;
        const wall = BOUNDARY_MODELS[m] !== 'field-hedge';
        const farModel = BOUNDARY_MODELS.indexOf(wall ? 'field-wall-far' : 'field-hedge-far');
        const data = chunk.data[m]!;
        const far = chunk.data[farModel]!;
        for (let i = 0; i < chunk.counts[m]!; i++) {
          const o = i * F;
          const a = at(data, o);
          const bb = at(data, o + 3);
          const mid = a.clone().add(bb).scale(0.5);
          if (mid.clone().normalize().distanceTo(target) * R > radius) continue;
          const block = chunk.blocks.findIndex(
            (bk) => bk.count[m]! > 0 && i >= bk.start[m]! && i < bk.start[m]! + bk.count[m]!,
          );
          let found: (typeof list)[number]['far'] = null;
          const s = (data[o + 13]! + data[o + 14]!) / 2;
          for (let q = 0; q < chunk.counts[farModel]!; q++) {
            const p = q * F;
            if (s < far[p + 13]! || s > far[p + 14]!) continue;
            const fa = at(far, p);
            const fb = at(far, p + 3);
            const t = (s - far[p + 13]!) / (far[p + 14]! - far[p + 13]!);
            const on = fa.clone().addScaled(fb.clone().sub(fa), t);
            if (on.distanceTo(mid) > 4) continue;
            found = {
              a: fa,
              b: fb,
              hs: far[p + 9]! * far[p + 15]!,
              up: built.far[farModel]! >= 0,
              lap: offsets.array[built.slot]!.w,
            };
            break;
          }
          list.push({
            id: `${key}/${m}/${i}`,
            a,
            b: bb,
            hs: data[o + 9]!,
            wall,
            up: built.blocks[block] != null,
            far: found,
          });
        }
      }
    }
    return list;
  };

  const rows: {
    back: number;
    near: number;
    far: number;
    none: number;
    buried: number;
    floating: number;
    leftOut: number;
    drawn: number;
    low: number;
    state: string;
  }[] = [];
  const seen = new Map<string, string>();
  for (let back = from; back >= to - 1e-6; back -= step) {
    let eye = await frame(back);
    for (let f = 1; f < Number(env.FRAMES ?? 2); f++) eye = await frame(back);
    await settle(back, 200);
    const drawnAt = surface.at(terrain.drawnLeaves());
    const row = {
      back,
      near: 0,
      far: 0,
      none: 0,
      buried: 0,
      floating: 0,
      leftOut: 0,
      drawn: 0,
      low: 0,
    };
    const levels: number[] = [];
    let n = 0;
    const over: number[] = [];
    const all = stretches();
    for (const s of all) {
      n++;
      const mid = s.a.clone().add(s.b).scale(0.5);
      const g = drawnAt(mid.clone().normalize());
      const dist = mid.distanceTo(eye);
      const near = s.up && dist < layer.nearRange;
      const fm = s.far ? s.far.a.clone().add(s.far.b).scale(0.5).distanceTo(eye) : 0;
      const far = !near && !!s.far?.up && fm >= layer.nearRange - s.far.lap && fm < layer.range;
      let code = '.';
      if (near || far) {
        // Its top and its foot at the stretch's middle over the drawn ground.
        const kit = s.wall ? KIT.wall.height : KIT.hedge.height;
        let base = mid.length() - R;
        let height = kit * s.hs;
        if (far) {
          const f = s.far!;
          const ab = f.b.clone().sub(f.a);
          const t = mid.clone().sub(f.a).dot(ab) / ab.dot(ab);
          base = f.a.clone().addScaled(ab, t).length() - R;
          height = kit * f.hs;
        }
        if (near) row.near++;
        else row.far++;
        if (g) {
          levels.push(g.level);
          const top = base + height - g.height;
          over.push(top / height);
          // Less than a third of its height shows; or its foot hangs over the ground.
          if (top < height / 3) row.buried++;
          if (base - g.height > 0.9) row.floating++;
          code = top < height / 3 ? 'b' : near ? 'n' : 'f';
        } else code = '?';
      } else {
        row.none++;
        if (dist < layer.nearRange) row.leftOut++;
      }
      seen.set(s.id, (seen.get(s.id) ?? '') + code);
    }
    over.sort((a, c) => a - c);
    row.drawn = n ? (row.near + row.far) / n : 0;
    row.low = over[Math.floor(over.length / 10)] ?? NaN;
    rows.push({ ...row, state: '' });
    console.log(
      `${String(back).padStart(5)} m: ${n} stretches, near ${row.near}, far ${row.far}, none ${row.none} ` +
        `(${row.leftOut} within ${layer.nearRange} m), buried ${row.buried}, foot over the ground ${row.floating}; ` +
        `shown height p10 ${row.low.toFixed(2)}, median ${(over[over.length >> 1] ?? NaN).toFixed(2)}; ` +
        `leaves L${Math.min(...levels)}-${Math.max(...levels)}`,
    );
  }
  // How often each stretch comes, goes and comes again on the way.
  let flickers = 0;
  for (const line of seen.values()) {
    // Only '.' is a stretch not drawn: '?' is one on ground no drawn leaf gives a height for.
    const shown = [...line].map((c) => c !== '.');
    let goes = 0;
    for (let k = 1; k < shown.length; k++) if (shown[k - 1] && !shown[k]) goes++;
    if (goes > 0) flickers++;
  }
  console.log(
    `${seen.size} stretches, ${flickers} of them vanish again after they showed; ` +
      `the ground at the target ${(terrain.displaySurfaceAt(target) ?? 0).toFixed(0)} m; ` +
      `the layer: ${(stats.build / stats.n).toFixed(3)} ms building and ${(stats.copy / stats.n).toFixed(3)} ms placing a frame, ` +
      `at most ${stats.chunks} chunks and ${stats.instances} instances`,
  );
  for (const [id, line] of [...seen].filter((_, i) => i % Math.ceil(seen.size / 40) === 0))
    console.log(`${id.padEnd(22)} ${line}`);
  // The lines near the target, for a plan of them.
  const lines = [...chunks.values()].flatMap(({ chunk }) =>
    [...FAR_MODELS].flatMap((m) =>
      Array.from({ length: chunk.counts[m]! }, (_, i) => {
        const d = chunk.data[m]!;
        return [0, 3].flatMap((k) => {
          const p = new Vec3d(d[i * F + k]!, d[i * F + k + 1]!, d[i * F + k + 2]!).add(
            chunk.origin,
          );
          const u = p.clone().normalize();
          return [u.dot(east) * R, u.dot(north) * R, p.length() - R];
        });
      }),
    ),
  );
  writeFileSync(join(out, 'approach.json'), JSON.stringify({ rows, seen: [...seen], lines }));
  b.dispose();
});
