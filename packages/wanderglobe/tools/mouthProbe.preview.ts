/**
 * A probe of the edit stack round a point (WP-2.133): a transect through `AT`, and each
 * formation operator's target, weight and bed there, with its source (the link and first point of
 * a road's run, or a mouth's cone), to find what tears the ground at a mouth.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/mouthProbe.preview.ts
 *
 * Env: ALIGNMENTS (required), SEED (1983), AT=lat,lon (deg), HEADING (deg clockwise from north,
 *   the transect's way; 90), LEN (m either side, 20), STEP (m, 0.5), OPS=1 to list the operators
 *   at each sample (else only at the steps over 0.2 m), WHY=1 (each weight's factors, the
 *   catch's end hold among them), CORRIDORS=i,… (those corridors' points: structure, design,
 *   ground), PORTAL=n (the ground beside and over that portal's bore, base/final/drawn at level 12
 *   less the floor, every DSTEP m from FROM to DEPTH m in from the face), GRID=reach,step (with
 *   PORTAL: the final ground less the face's floor, and the drawn less the final, on a grid in
 *   the approach's frame), GRES.
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { splineNear } from '../src/world/edits/stack';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  boreHolds,
  crownHeight,
  tunnelFloor,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

it(
  'probes the edit stack round a point',
  async () => {
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS is required');
    const seed = env.SEED ?? '1983';
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    const { world, global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      built.graph,
    );
    const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
    const riverIndex = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const records = tunnelRecords(al);
    const geology = global.geology ?? null;
    const corridors = alignmentCorridors(al, params.seed, geology);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors,
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: riverIndex,
    });
    const twin = new EditsTwin(synth, edits, params);
    const [lat, lon] = (env.AT ?? '0,0').split(',').map(Number) as [number, number];
    const c = latLonToDirection(lat * DEG, lon * DEG);
    const len = Number(env.LEN ?? 20);
    const step = Number(env.STEP ?? 0.5);
    const hd = Number(env.HEADING ?? 90) * DEG;
    await twin.load(squareAround(c, len + 40, R));
    const north = new Vec3d(0, 1, 0).addScaled(c, -c.y).normalize();
    const east = north.clone().cross(c).normalize().scale(-1);
    const way = north.clone().scale(Math.cos(hd)).addScaled(east, Math.sin(hd));
    const stack = edits.stack as unknown as {
      opSource: { kind: string; ref: number }[];
      ops: Float64Array;
      opAt: Int32Array;
      opLayer: Uint8Array;
      piecesAt(d: Vec3d): Int32Array;
      pieceOp: Int32Array;
      op(
        op: number,
        pieces: Int32Array,
        i0: number,
        i1: number,
        dir: Vec3d,
        e: number,
        base: number,
      ): { target: number; weight: number; bed: number; near: number };
    };
    const name = (op: number) => {
      const s = stack.opSource[op]!;
      if (s.kind === 'road' || s.kind === 'mouth') {
        const cr = corridors[s.ref]!;
        return `${s.kind}#${s.ref}${cr.source ? ` link ${cr.source.link}@${cr.source.first}` : ''} p${stack.ops[stack.opAt[op]! + 2]}`;
      }
      return `${s.kind}#${s.ref}`;
    };
    const ops = (d: Vec3d, base: number) => {
      const pieces = stack.piecesAt(d);
      const parts: string[] = [];
      for (let i = 0; i < pieces.length;) {
        const op = stack.pieceOp[pieces[i]!]!;
        let j = i;
        while (j < pieces.length && stack.pieceOp[pieces[j]!] === op) j++;
        if (stack.opLayer[op] === 2) {
          const o = stack.op(op, pieces, i, j, d, base, base);
          let extra = '';
          if (env.WHY === '1' && stack.ops[stack.opAt[op]!]! === 0) {
            const a = stack.opAt[op]!;
            const st = stack as unknown as {
              endHold(...x: unknown[]): number;
              seg: Float64Array;
              pieceSeg: Int32Array;
            };
            let sdMin = Infinity;
            for (let k = i; k < j; k++)
              sdMin = Math.min(sdMin, splineNear(st.seg, st.pieceSeg[pieces[k]!]!, d, R).sd);
            const outer = stack.ops[a + 5]!;
            const catchOuter = stack.ops[a + 11]!;
            const catchFade = stack.ops[a + 12]!;
            const gap = Math.abs(o.target - base);
            const end = st.endHold(
              st.seg,
              pieces,
              i,
              j,
              d,
              catchFade,
              Math.max(catchFade, Math.min(20, gap)),
              Math.max(outer, catchOuter),
            );
            extra = ` [sd ${sdMin.toFixed(2)} outer ${outer.toFixed(1)} catch ${catchOuter.toFixed(1)} fade ${catchFade.toFixed(1)} gap ${gap.toFixed(1)} endHold ${end.toFixed(3)}]`;
          }
          if (o.weight > 0 || o.bed > 0)
            parts.push(
              `${name(op)} t ${o.target.toFixed(2)} w ${o.weight.toFixed(3)} bed ${o.bed.toFixed(3)} near ${o.near.toFixed(3)}${extra}`,
            );
        }
        i = j;
      }
      return parts.join(' | ');
    };
    // The corridors named in CORRIDORS (indices): their points' structure, design and ground.
    for (const ci of (env.CORRIDORS ?? '').split(',').filter(Boolean).map(Number)) {
      const cr = corridors[ci]!;
      const n = cr.elevation.length;
      const src = cr.source;
      console.log(
        `corridor ${ci}: ${n} points, half-width ${cr.halfWidth}, reach ${cr.reach.toFixed(1)}, priority ${cr.priority}${src ? `, link ${src.link} from ${src.first}` : ''}`,
      );
      for (let q = 0; q < n; q++) {
        const i = src ? src.first + q : -1;
        const pt = new Vec3d(cr.points[3 * q]!, cr.points[3 * q + 1]!, cr.points[3 * q + 2]!);
        console.log(
          `  ${q} (${(Math.asin(pt.y) / DEG).toFixed(5)}, ${(Math.atan2(pt.x, pt.z) / DEG).toFixed(5)}) design ${cr.elevation[q]!.toFixed(2)}${i >= 0 ? ` ground ${al.ground[i]!.toFixed(2)} structure ${al.structure[i]} next ${al.structure[i + 1]} prev ${al.structure[i - 1]}` : ''}`,
        );
      }
    }
    const splines = (d: Vec3d) =>
      edits.stack
        .splinesAt(d)
        .map((x) => `${name(x.op)} s ${x.station.toFixed(1)} sd ${x.sd.toFixed(1)}`)
        .join('; ');
    // PORTAL=n: the ground over and beside the bore from that portal's face into the hill.
    if (env.PORTAL) {
      const n = Number(env.PORTAL);
      const t = records[n >> 1]!;
      const end = (n & 1) as 0 | 1;
      const face = t.portals[end];
      const dirIn = end === 0 ? 1 : -1;
      const crown = crownHeight(t.halfWidth);
      console.log(
        `portal ${n}: tunnel ${n >> 1} end ${end}, link ${t.link}, length ${t.length.toFixed(1)} m, half-width ${t.halfWidth}, crown ${crown.toFixed(2)}, approach ${t.approaches[end] ? 'cutting' : 'apron'}`,
      );
      const ap = t.approaches[end];
      if (ap) {
        const ll = (v: Vec3d) =>
          `${(Math.asin(v.y) / DEG).toFixed(6)}, ${(Math.atan2(v.x, v.z) / DEG).toFixed(6)}`;
        const k = ap.points.length - 1;
        console.log(
          `  approach: ${ap.points.length} samples to ${ap.d[k]!.toFixed(1)} m, half-width ${ap.halfWidth}; face ${ll(ap.points[0]!)} floor ${ap.floor[0]!.toFixed(2)}; outer end ${ll(ap.points[k]!)} floor ${ap.floor[k]!.toFixed(2)}; before it ${ll(ap.points[k - 1]!)}`,
        );
      }
      const fp = tunnelPoint(t, face, R).normalize();
      await twin.load(squareAround(fp, 80, R));
      if (env.GRID && ap) {
        // GRID=reach,step: final and drawn (L12) less the face's floor on a grid in the face's frame.
        const [reach, gs] = env.GRID.split(',').map(Number) as [number, number];
        const f0 = ap.points[0]!.clone().normalize();
        const out = ap.points[Math.min(ap.points.length - 1, 3)]!.clone().normalize();
        const along = out.clone().sub(f0).normalize();
        const across = along.clone().cross(f0).normalize();
        const fl0 = ap.floor[0]!;
        const head = ['along\\across'];
        for (let u = -reach; u <= reach; u += gs) head.push(u.toFixed(0).padStart(6));
        console.log(head.join(''));
        for (let v = reach; v >= -reach / 2; v -= gs) {
          const row = [v.toFixed(0).padStart(6) + '  '];
          const row2 = ['        '];
          for (let u = -reach; u <= reach; u += gs) {
            const x = f0
              .clone()
              .addScaled(along, v / R)
              .addScaled(across, u / R)
              .normalize();
            row.push((twin.final(x) - fl0).toFixed(1).padStart(6));
            row2.push((twin.drawn(x, 12) - twin.final(x)).toFixed(1).padStart(6));
          }
          console.log(row.join('') + '\n' + row2.join(''));
        }
      }
      const offs = [
        -(t.halfWidth + 4),
        -(t.halfWidth + 0.05),
        0,
        t.halfWidth + 0.05,
        t.halfWidth + 4,
      ];
      for (
        let d = Number(env.FROM ?? -4);
        d <= Number(env.DEPTH ?? 30);
        d += Number(env.DSTEP ?? 1)
      ) {
        const sAt = face + dirIn * d;
        const p = tunnelPoint(t, sAt, R).normalize();
        const q = tunnelPoint(t, sAt + dirIn * 0.5, R).normalize();
        const side = q.clone().sub(p).cross(p).normalize();
        const fl = tunnelFloor(t, sAt);
        const cells = offs.map((u) => {
          const x = p
            .clone()
            .addScaled(side, u / R)
            .normalize();
          return `${u.toFixed(1)}: ${(twin.base(x) - fl).toFixed(1)}/${(twin.final(x) - fl).toFixed(1)}/${(twin.drawn(x, 12) - fl).toFixed(1)}`;
        });
        console.log(`  d ${d} floor ${fl.toFixed(1)}  ${cells.join('  ')}`);
        if (env.OPS === '1' && d % 3 === 0)
          console.log(`     ${ops(p, twin.base(p))}  [${splines(p)}]`);
      }
    }
    let prev = NaN;
    const all = env.OPS === '1';
    for (let x = -len; x <= len + 1e-9; x += step) {
      const d = c
        .clone()
        .addScaled(way, x / R)
        .normalize();
      const b = twin.base(d);
      const f = twin.final(d);
      const jump = Math.abs(f - prev);
      const line = `${x.toFixed(2)} m: base ${b.toFixed(2)} final ${f.toFixed(2)}${Number.isFinite(jump) ? ` Δ ${(f - prev).toFixed(2)}` : ''}`;
      console.log(all || jump > 0.2 * step * 4 ? `${line}  ${ops(d, b)}  [${splines(d)}]` : line);
      prev = f;
    }
  },
  30 * 60_000,
);
