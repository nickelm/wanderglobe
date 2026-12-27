/**
 * The mouths' joins with the ground (WP-2.97a, D-634 to D-637): for every portal of a world, where
 * the drawn ground of levels 12 to 9 (the facets at morph 1, tools/editsTwin.ts) stands against
 * the portal's fixed geometry, so the overlap's figures can be judged against the gaps they hide.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/joins.preview.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (tools/out/wp293a/after: align-<seed>.v8, as
 *   tools/seams.preview.ts reads), GRES, OUT (tools/out/wp297a/joins), PORTALS (a list of portal
 *   numbers, 2 × tunnel + end; all by default), LEVELS (12,11,10,9).
 *
 * Measured per portal and level (m):
 * - **skirt**: along both edges of the paved floor (`pavedFloor`: the cutting's road or the
 *   apron) and across its outer end, how far the skirt's foot (`PAVING.skirt` under the floor)
 *   stands over the drawn ground — the gap the skirt leaves open; 0 where the ground meets it.
 * - **footing**: the same at the headwall's outer pilasters and the wing walls' far ends, 5 m under
 *   the floor (`tunnel-headwall`, `tunnel-wingwall`).
 * - **slot**: at the discard box's side over the cutting (`tunnelMouthSegments`), how far the drawn
 *   ground stands over the paving: the slot a box cuts there, which the kerb hides up to its top
 *   (`PAVING.kerbHeight`) and the tiles' back faces past it (D-637). Only the face's box at level 12
 *   (the others stay shut there), every box at the coarser levels.
 *
 * Output: OUT/joins-<seed>.md (per level: portals, the share of samples the skirt and footings
 * meet, the worst and median gaps, the slots over the kerb) and OUT/joins-<seed>.json (per portal).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  boreHolds,
  tunnelFrame,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
  TUNNEL,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import {
  PAVING,
  pavedStations,
  PORTAL_HALF_WIDTH,
  WING,
} from '../src/render/world/infra/tunnelKit';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
/** The headwall's and the wing walls' feet under the floor (m): the specs'. */
const FOOTING = 5;
/** The wing wall's length (m), the spec's. */
const WING_LENGTH = 6;

interface LevelResult {
  /** Samples of the skirt and their gaps (m, 0 where the ground meets the skirt). */
  skirt: number[];
  footing: number[];
  /** The drawn ground's height over the paving at the open boxes' sides (m). */
  slot: number[];
}

const median = (a: readonly number[]) => {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)]!;
};
const max = (a: readonly number[]) => a.reduce((m, x) => Math.max(m, x), 0);

it(
  'measures the mouths’ joins with the drawn ground',
  async () => {
    const seeds = (env.SEEDS ?? '1983,4,7,27').split(',').map(Number);
    const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname, 'out', 'wp293a', 'after');
    const outDir = env.OUT ?? join(import.meta.dirname, 'out', 'wp297a', 'joins');
    const levels = (env.LEVELS ?? '12,11,10,9').split(',').map(Number);
    mkdirSync(outDir, { recursive: true });
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    for (const seed of seeds) {
      const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
      const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
      const R = params.radius;
      const { world, global } = await previewWorld(
        gpu,
        params,
        COARSE_RESOLUTION,
        Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
        built.graph,
      );
      const al = deserialize(readFileSync(join(alignDir, `align-${seed}.v8`))) as Alignments;
      const riverIndex = new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const records = tunnelRecords(al);
      const edits = terrainEditsFor({
        radius: R,
        channels: riverIndex,
        corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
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
      const only = env.PORTALS ? new Set(env.PORTALS.split(',').map(Number)) : null;
      const per: { portal: number; cutting: boolean; levels: Record<number, LevelResult> }[] = [];
      console.log(`seed ${seed}: ${records.length} tunnels`);
      for (const [k, t] of records.entries())
        for (const end of [0, 1] as const) {
          const portal = 2 * k + end;
          if (only && !only.has(portal)) continue;
          const face = t.portals[end];
          const dir = end === 0 ? 1 : -1;
          const ap = t.approaches[end];
          await twin.load(squareAround(tunnelPoint(t, face, R).normalize(), 60, R, 30));
          const { stations, halfWidth: H } = pavedStations(t, face, dir, ap, R);
          const foot = H + PAVING.batter * PAVING.skirt;
          const box = ap ? t.halfWidth + TUNNEL.holeMargin : t.halfWidth;
          // The skirt's foot: both edges at every station, and across the outer end.
          const skirtFeet: Vec3d[] = [];
          for (const st of stations)
            for (const side of [-1, 1]) skirtFeet.push(st.at(side * foot, -PAVING.skirt));
          const last = stations[stations.length - 1]!;
          for (let i = -2; i <= 2; i++) skirtFeet.push(last.at((i / 2) * foot, -PAVING.skirt));
          // The footings: the headwall's outer pilasters at the face, the wing walls' far ends.
          const { u, f, r } = tunnelFrame(t, face);
          const half = (WING.headwall * t.halfWidth) / PORTAL_HALF_WIDTH;
          const base = tunnelPoint(t, face, R);
          const out = f.clone().scale(-dir);
          const footings: Vec3d[] = [];
          for (const side of [-1, 1]) {
            footings.push(
              base
                .clone()
                .addScaled(r, side * half)
                .addScaled(u, -FOOTING),
            );
            const x = out
              .clone()
              .scale(Math.cos(WING.splay))
              .addScaled(r, side * Math.sin(WING.splay));
            footings.push(
              base
                .clone()
                .addScaled(r, side * (half - WING.tuck))
                .addScaled(x, WING_LENGTH)
                .addScaled(u, -FOOTING),
            );
          }
          // The boxes' sides over the cutting, with the paving's top under them.
          const sides: { p: Vec3d; top: number; face: boolean }[] = [];
          if (ap)
            for (let q = 0; q < stations.length; q++) {
              if (q + 1 < ap.depth.length && Math.min(ap.depth[q]!, ap.depth[q + 1]!) <= 0) break;
              for (const side of [-1, 1]) {
                const p = stations[q]!.at(side * box, TUNNEL.pave);
                sides.push({ p, top: p.length() - R, face: q === 0 });
              }
            }
          const levelsOut: Record<number, LevelResult> = {};
          for (const level of levels) {
            const gap = (p: Vec3d) => {
              const d = p.clone().normalize();
              return Math.max(0, p.length() - R - twin.drawn(d, level));
            };
            levelsOut[level] = {
              skirt: skirtFeet.map(gap),
              footing: footings.map(gap),
              slot: sides
                .filter((s) => level < 12 || s.face)
                .map((s) => Math.max(0, twin.drawn(s.p.clone().normalize(), level) - s.top)),
            };
          }
          per.push({ portal, cutting: ap !== null, levels: levelsOut });
        }
      const md: string[] = [
        `# Seed ${seed}: the mouths' joins with the drawn ground (WP-2.97a)`,
        '',
        `${per.length} portals (${per.filter((p) => p.cutting).length} with a cutting), the records of ${alignDir}. ` +
          `Skirt ${PAVING.skirt} m under the floor, footings ${FOOTING} m, kerb ${PAVING.kerbHeight} m over the paving.`,
        '',
        '| Level | Skirt: samples met | Skirt gap, worst / median of portals’ worst | Portals with a skirt gap over 0.1 m | Footings met | Footing gap, worst | Slots over the kerb | Slot, worst / median |',
        '| ----- | ------------------ | ------------------------------------------- | ----------------------------------- | ------------ | ------------------ | ------------------- | -------------------- |',
      ];
      for (const level of levels) {
        const skirt = per.flatMap((p) => p.levels[level]!.skirt);
        const worst = per.map((p) => max(p.levels[level]!.skirt));
        const footing = per.flatMap((p) => p.levels[level]!.footing);
        const slot = per.flatMap((p) => p.levels[level]!.slot);
        const share = (a: number[], ok: (x: number) => boolean) =>
          `${((100 * a.filter(ok).length) / Math.max(1, a.length)).toFixed(1)}%`;
        md.push(
          `| ${level} | ${share(skirt, (x) => x === 0)} of ${skirt.length} | ${max(worst).toFixed(2)} / ${median(worst).toFixed(2)} | ${worst.filter((x) => x > 0.1).length} | ${share(footing, (x) => x === 0)} | ${max(footing).toFixed(2)} | ${slot.filter((x) => x > PAVING.kerbHeight).length} of ${slot.length} | ${max(slot).toFixed(2)} / ${median(slot).toFixed(2)} |`,
        );
      }
      writeFileSync(join(outDir, `joins-${seed}.md`), md.join('\n') + '\n');
      writeFileSync(join(outDir, `joins-${seed}.json`), JSON.stringify(per));
      console.log(md.join('\n'));
    }
  },
  6 * 3600 * 1000,
);
