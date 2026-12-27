/**
 * The path crossings' checks (WP-2.135): the paths' footbridges and fords of a saved record
 * against the drawn ground — the finest tiles with render detail and the terrain's edits, as
 * the bridge layer reads them (`surfaceSampler` at `MAX_TILE_LEVEL`) — and the perched water
 * round them: water drawn on a data tile above dry ground beside it.
 *
 *   SEED=1983 LOAD=tools/out/wp26f/align-1983.v8 \
 *     npx vitest run --config vitest.tools.config.ts tools/pathCrossings.preview.ts
 *
 * Env: SEED, LOAD (a record saved by tools/alignment.preview.ts with PATHS=1 and SAVE=), GRES,
 * ONLY=footbridges|fords|water (default all three), FOOTBRIDGE=n and FORD=n (one place's rows in
 * detail), SITE=lat,lon (a grid of the data tile's samples round it, `SITE_HALF` m each way).
 *
 * Reports
 *   footbridges: per bridge the rope deck's lowest clearance over the drawn ground between its
 *     gates and the gates' decks against the ground under them; a count of the buried ones.
 *   fords: per ford the stones' line against the drawn water (`waterDistance`, the natural banks
 *     close up): the share of the wet span the stones cover, the stones' height over the drawn
 *     surface, and how far the line strays from a straight chord.
 *   water: every data-tile sample within `WATER_REACH` m of a path crossing where the data tile
 *     draws water (lake level over the ground) that stands more than `PERCH` m over a dry
 *     neighbor's drawn ground — a water body perched above the ground beside it — by cause (a
 *     marsh's pool, a kettle's pond, a lake).
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import {
  MAX_TILE_LEVEL,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { dataTileFor, lakeSampler, surfaceSampler } from '../src/render/common/terrain/tileMesh';
import { fordLine } from '../src/render/world/infra/bridgeLayer';
import { capSpill } from '../src/world/gpu/tilePages';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import { waterDistance } from '../src/world/channels/naturalBanks';
import { riverStretches } from '../src/render/world/forest/forestLayer';
import {
  DeckPath,
  catenaryDrop,
  fordWater,
  placeBridge,
  ropeHang,
  ropeSag,
} from '../src/render/world/infra/bridgeKit';
import type { BridgeLine } from '../src/render/world/infra/bridgeKit';
import { bridgeRecords, fordRecords } from '../src/render/world/infra/bridgeRecords';
import { TileCover } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { globalMapSampler, terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import type { Alignments } from '../src/world/networks/alignments';
import { alignmentCorridors } from '../src/world/networks/alignments';
import { CROSSING_FIELDS } from '../src/world/networks/link';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { tileTuningFromEnv } from './tileTuning';

const env = process.env;
/** Water standing more than this over a dry neighbor's ground counts as perched (m). */
const PERCH = 0.75;
/** The water survey's reach round each crossing (m). */
const WATER_REACH = 400;

const latLon = (d: Readonly<Vec3d>) =>
  `${(Math.asin(d.y) / DEG).toFixed(4)}°, ${(Math.atan2(d.x, d.z) / DEG).toFixed(4)}°`;

it(
  'checks the path crossings against the drawn ground and water',
  { timeout: 7_200_000 },
  async () => {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const seed = env.SEED ?? '1983';
    const file = env.LOAD;
    if (!file) throw new Error('LOAD=<a record saved with PATHS=1> is required');
    const only = new Set((env.ONLY ?? 'footbridges,fords,water').split(','));
    const al = deserialize(readFileSync(file)) as Alignments;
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
    const rivers = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const wonders = sitedWonders(
      built.graph,
      R,
      globalMapSampler(global.height, global.n),
      wonderWet(global),
    );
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
      valleyFloor: global.finish.display.valleyFloor,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: rivers,
      wonders: tileWonders(wonders),
      settlements: tileSettlements(built.graph.settlements),
      tuning: tileTuningFromEnv(),
    });
    const edits = terrainEditsFor({
      radius: R,
      channels: rivers,
      corridors: alignmentCorridors(
        al,
        params.seed,
        global.geology ?? null,
        organicSwitchesFromEnv(process.env),
      ),
    });
    const opts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail: new Noise3(rng(params.seed, 'render-detail')),
      edits,
    };

    // The data tiles, generated on demand in batches.
    const tiles = new Map<string, TileData>();
    const want = new Map<string, TileKey>();
    const need = (d: Readonly<Vec3d>) => {
      const k = dataTileFor(tileForDirection(d, MAX_TILE_LEVEL));
      const s = tileKeyString(k);
      if (!tiles.has(s)) want.set(s, k);
    };
    const fetch = async () => {
      const all = [...want.values()];
      want.clear();
      for (let i = 0; i < all.length; i += 8) {
        const batch = all.slice(i, i + 8);
        const out = await synth.generate(batch);
        batch.forEach((k, j) => tiles.set(tileKeyString(k), out[j]!));
      }
    };
    const around = (d: Readonly<Vec3d>, half: number) => {
      const east = new Vec3d(0, 1, 0).cross(d).normalize();
      const north = d.clone().cross(east);
      for (const a of [-1, 0, 1])
        for (const b of [-1, 0, 1])
          need(
            d
              .clone()
              .addScaled(east, (a * half) / R)
              .addScaled(north, (b * half) / R)
              .normalize(),
          );
    };
    // The drawn ground at the finest level (the bridge layer's `groundAt`).
    const samplers = new Map<string, (sx: number, sy: number, d: Readonly<Vec3d>) => number>();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const groundAt = (d: Readonly<Vec3d>): number | null => {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(t);
      let s = samplers.get(key);
      if (!s) {
        const data = tiles.get(tileKeyString(dataTileFor(t)));
        if (!data) return null;
        s = surfaceSampler(t, t.level, data, opts);
        samplers.set(key, s);
      }
      directionToCubeFace(d, uv);
      const size = TILE_TEXELS * (1 << t.level);
      return s(uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS, d);
    };

    const feet = bridgeRecords(al).filter((r) => r.foot);
    const fords = fordRecords(al);
    console.log(`seed ${seed}: ${feet.length} footbridges, ${fords.length} fords`);

    if (only.has('footbridges')) {
      for (const r of feet) for (const p of r.line.points) around(p, 40);
      await fetch();
      let buried = 0;
      let gatesUnder = 0;
      let buriedBefore = 0;
      let gatesBefore = 0;
      const rows: string[] = [];
      feet.forEach((r, n) => {
        const line: BridgeLine = { ...r.line, groundAt };
        const path = new DeckPath(line, R);
        // The kit's rope deck (`placeRope`): gates in from the ends, a catenary between.
        const L = path.length;
        const { sA, sB, dA, dB, sag } = ropeHang(path);
        const span = sB - sA;
        let low = Infinity;
        let lowAt = 0;
        const k = Math.max(8, Math.ceil(span / 1));
        for (let i = 0; i <= k; i++) {
          const s = sA + (span * i) / k;
          const e = dA + ((dB - dA) * i) / k - catenaryDrop((span * i) / k, span, sag);
          const g = groundAt(path.dir(s));
          if (g === null) continue;
          if (e - g < low) {
            low = e - g;
            lowAt = s;
          }
        }
        // The hang before WP-2.135: the line's deck at the gates, the sag over the line's ground.
        {
          const oA = path.deckAt(sA);
          const oB = path.deckAt(sB);
          const oSag = ropeSag(path, sA, sB);
          let oLow = Infinity;
          for (let i = 0; i <= k; i++) {
            const s = sA + (span * i) / k;
            const e = oA + ((oB - oA) * i) / k - catenaryDrop((span * i) / k, span, oSag);
            const g = groundAt(path.dir(s));
            if (g !== null) oLow = Math.min(oLow, e - g);
          }
          if (oLow < 0) buriedBefore++;
          const ga = groundAt(path.dir(sA)) ?? NaN;
          const gb = groundAt(path.dir(sB)) ?? NaN;
          if (Math.min(oA - ga, oB - gb) < -0.2) gatesBefore++;
        }
        const gA = groundAt(path.dir(sA)) ?? NaN;
        const gB = groundAt(path.dir(sB)) ?? NaN;
        const gateLow = Math.min(dA - gA, dB - gB);
        if (low < 0) buried++;
        if (gateLow < -0.2) gatesUnder++;
        const parts = placeBridge(line, R).length;
        if (low < 0 || gateLow < -0.2 || env.FOOTBRIDGE === String(n))
          rows.push(
            `  footbridge:${n} (crossing ${r.crossing}) at ${latLon(r.center)}: span ${r.span.toFixed(0)} m, ` +
              `deck ${dA.toFixed(1)}..${dB.toFixed(1)} m, sag ${sag.toFixed(1)} m; lowest clearance ` +
              `${low.toFixed(1)} m at ${lowAt.toFixed(0)} of ${L.toFixed(0)} m; gates over ground ` +
              `${(dA - gA).toFixed(1)}, ${(dB - gB).toFixed(1)} m; ${parts} parts`,
          );
        if (env.FOOTBRIDGE === String(n)) {
          const o = r.crossing * CROSSING_FIELDS;
          rows.push(
            `    record: width ${al.crossings[o + 5]!.toFixed(1)}, span ${al.crossings[o + 6]!.toFixed(1)}, ` +
              `deck ${al.crossings[o + 7]!.toFixed(1)}, height ${al.crossings[o + 9]!.toFixed(1)}`,
          );
          for (let s = 0; s <= L; s += Math.max(1, L / 40)) {
            const d = path.dir(s);
            rows.push(
              `    s ${s.toFixed(0).padStart(4)}: line deck ${path.deckAt(s).toFixed(1)} ground ` +
                `${path.groundAt(s).toFixed(1)}, drawn ${groundAt(d)?.toFixed(1)}`,
            );
          }
        }
      });
      console.log(
        [
          `footbridges: ${buried} of ${feet.length} with the rope deck under the drawn ground ` +
            `(${buriedBefore} with the hang before WP-2.135); ${gatesUnder} with a gate's deck more ` +
            `than 0.2 m under it (${gatesBefore} before)`,
          ...rows,
        ].join('\n'),
      );
    }

    if (only.has('fords')) {
      for (const f of fords) for (const p of f.line.points) around(p, 80);
      await fetch();
      const lakeAt = (d: Readonly<Vec3d>): number | null => {
        const t = tileForDirection(d, MAX_TILE_LEVEL);
        const data = tiles.get(tileKeyString(dataTileFor(t)));
        if (!data) return null;
        directionToCubeFace(d, uv);
        const size = TILE_TEXELS * (1 << t.level);
        return lakeSampler(t, data)(
          uv.u * size - t.x * TILE_TEXELS,
          uv.v * size - t.y * TILE_TEXELS,
        );
      };
      const rows: string[] = [];
      const count = { short: [0, 0], floating: [0, 0], straight: [0, 0], dry: 0 };
      fords.forEach((f, n) => {
        const stretches = riverStretches(rivers, tileForDirection(f.center, 9), R);
        const line = fordLine(f.line, f.crossing, params.seed, groundAt, lakeAt, stretches, R);
        const water = line.waterAt!;
        const parts = placeBridge(line, R).filter((p) => p.model === 'bridge-step-stone');
        // The drawn water along the crossing's chord (the kit's own search).
        const a = f.line.points[0]!;
        const b = f.line.points[f.line.points.length - 1]!;
        const mid = f.line.points[0]!.clone().add(b).normalize();
        const up = mid.clone();
        const t0 = b.clone().sub(a);
        const chord = t0.addScaled(up, -t0.dot(up)).normalize();
        // The kit's way across: square to the river (`fordLine`), else the chord.
        const t = line.across
          ? line.across
              .clone()
              .addScaled(up, -line.across.dot(up))
              .normalize()
              .scale(line.across.dot(chord) < 0 ? -1 : 1)
          : chord;
        const side = t.clone().cross(up).normalize();
        const at = (x: number) =>
          mid
            .clone()
            .addScaled(t, x / R)
            .normalize();
        const run = fordWater((x) => (water(at(x))?.edge ?? 1) < 0);
        if (!run) count.dry++;
        const lo = run?.from ?? 0;
        const hi = run?.to ?? 0;
        const cover = (sLo: number, sHi: number, w = run) =>
          w && w.to > w.from
            ? Math.max(0, Math.min(w.to, sHi) - Math.max(w.from, sLo)) / (w.to - w.from)
            : 1;
        // The old stones lay on the record's chord: their water is the chord's own run.
        const chordRun = fordWater(
          (x) =>
            (water(
              mid
                .clone()
                .addScaled(chord, x / R)
                .normalize(),
            )?.edge ?? 1) < 0,
        );
        // Before WP-2.135: stones a stride apart on the record's straight chord at its deck.
        const L = f.line.points[0]!.distanceTo(b) * R;
        let overBefore = -Infinity;
        f.line.points.forEach((p, i) => {
          const w = water(p);
          if (w) overBefore = Math.max(overBefore, f.line.deck[i]! + 0.12 - w.level);
        });
        const coveredBefore = cover(-L / 2, L / 2, chordRun);
        // After: the kit's stones.
        let sLo = Infinity;
        let sHi = -Infinity;
        let over = -Infinity;
        let across = 0;
        for (const p of parts) {
          const d = p.at.clone().normalize();
          const u = d.clone().sub(mid).dot(t) * R;
          sLo = Math.min(sLo, u);
          sHi = Math.max(sHi, u);
          const w = water(d);
          if (w) over = Math.max(over, p.at.length() + 0.12 * p.y.length() - R - w.level);
          across = Math.max(across, Math.abs(d.clone().sub(mid).dot(side) * R));
        }
        const covered = cover(sLo, sHi);
        if (chordRun && coveredBefore < 0.9) count.short[0]++;
        if (run && covered < 0.9) count.short[1]++;
        if (overBefore > 0.25) count.floating[0]++;
        if (over > 0.25) count.floating[1]++;
        count.straight[0]++;
        if (across < 0.3) count.straight[1]++;
        if (env.FORD === String(n) || covered < 0.9 || over > 0.25)
          rows.push(
            `  ford:${n} (crossing ${f.crossing}) at ${latLon(f.center)}: priced ${f.span.toFixed(1)} m, ` +
              `drawn water ${run ? `${lo.toFixed(1)}..${hi.toFixed(1)}` : 'none on the chord'}; before: ` +
              `${(coveredBefore * 100) | 0}% covered, tops ${overBefore.toFixed(2)} m over the water; after: ` +
              `${parts.length} stones over ${sLo.toFixed(1)}..${sHi.toFixed(1)}, ${(covered * 100) | 0}% covered, ` +
              `tops ${over.toFixed(2)} m over the water, up to ${across.toFixed(2)} m off the chord`,
          );
      });
      console.log(
        [
          `fords (before → after): stones over less than 90% of the drawn water ${count.short[0]} → ` +
            `${count.short[1]} of ${fords.length}; a top more than 0.25 m over the water ` +
            `${count.floating[0]} → ${count.floating[1]}; in a straight line (within 0.3 m of the chord) ` +
            `${count.straight[0]} → ${count.straight[1]}; no drawn water on the chord: ${count.dry}`,
          ...rows,
        ].join('\n'),
      );
    }

    if (only.has('water')) {
      // Every data tile round the crossings, path or road.
      const sites: Vec3d[] = [];
      for (let c = 0; c < al.crossingLink.length; c++) {
        const o = c * CROSSING_FIELDS;
        sites.push(new Vec3d(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!));
      }
      if (env.SITE) {
        const [la, lo] = env.SITE.split(',').map(Number);
        sites.push(latLonToDirection(la! * DEG, lo! * DEG));
      }
      for (const d of sites) around(d, WATER_REACH);
      await fetch();
      // Per data tile, per cell of 2 × 2 samples: the level drawn between them (the highest of the
      // four, `capSpill` since WP-2.135) against the lowest of their own shown surfaces — water
      // standing more than PERCH over a corner's surface is a perched sheet ending in a wall.
      const shown = (data: TileData, i: number) => Math.max(0, data.height[i]!, data.lake[i]!);
      const causes = new Map<string, number>();
      let before = 0;
      let after = 0;
      let wet = 0;
      let wetAfter = 0;
      const near: string[] = [];
      const site = env.SITE
        ? latLonToDirection(
            ...(env.SITE.split(',').map((x) => Number(x) * DEG) as [number, number]),
          )
        : null;
      for (const [key, data] of tiles) {
        const at = (x: number, y: number) => (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER;
        for (let y = 0; y < TILE_TEXELS; y++)
          for (let x = 0; x < TILE_TEXELS; x++) {
            const i = at(x, y);
            const q = [i, i + 1, i + TILE_STRIDE, i + TILE_STRIDE + 1];
            const level = Math.max(...q.map((j) => data.lake[j]!));
            if (level < -1e5) continue;
            const rim = Math.min(...q.map((j) => shown(data, j)));
            const low = Math.min(...q.map((j) => Math.max(0, data.height[j]!)));
            const capped = capSpill(data, i);
            if (level > low) wet++;
            if (capped > low) wetAfter++;
            if (capped - rim > PERCH) after++;
            if (level - rim <= PERCH) continue;
            before++;
            // The cause: the corner the level comes from.
            const top = q.reduce((m, j) => (data.lake[j]! > data.lake[m]! ? j : m), q[0]!);
            const m = data.material[top]!;
            const cover = m & 0xff;
            const cause =
              cover === TileCover.Marsh
                ? 'a marsh pool'
                : (m >>> 16) & 1
                  ? "a lake's own cell"
                  : data.lake[top]! < data.height[top]!
                    ? "a dry sample's table (a marsh's fringe or a lake's reach)"
                    : 'other water (a kettle, a crater, a reach)';
            causes.set(cause, (causes.get(cause) ?? 0) + 1);
            if (site) {
              const k = data.key;
              const size = TILE_TEXELS << k.level;
              directionToCubeFace(site, uv);
              if (uv.face !== k.face) continue;
              const step = (R * Math.PI) / 2 / size;
              const dx = (uv.u * size - k.x * TILE_TEXELS - x) * step;
              const dy = (uv.v * size - k.y * TILE_TEXELS - y) * step;
              if (Math.hypot(dx, dy) < 400)
                near.push(
                  `    ${key} cell (${x}, ${y}), ${Math.hypot(dx, dy).toFixed(0)} m from the site: level ` +
                    `${level.toFixed(1)} over the lowest corner's ${rim.toFixed(1)} (now ${capped.toFixed(1)}); ${cause}`,
                );
            }
          }
      }
      console.log(
        [
          `water: ${tiles.size} data tiles round ${sites.length} crossings; cells drawing water over a corner's ground ${wet}, with the cap ${wetAfter}; ` +
            `perched more than ${PERCH} m over a corner's own surface: ${before} with the highest of the ` +
            `four, ${after} with the cap (LAKE_SPILL)`,
          ...[...causes].map(([c, k]) => `  ${c}: ${k}`),
          ...(site ? [`  near ${env.SITE}:`, ...near] : []),
        ].join('\n'),
      );
    }

    if (env.FINE) {
      // FINE=lat,lon: the drawn ground and water round a point, FINE_STEP m apart (3), FINE_HALF
      // cells each way (30): per cell the ground (m) and a mark — '~' a river drawn there (natural
      // banks), 'L' a lake or pool over the ground, ' ' dry.
      const [la, lo] = env.FINE.split(',').map(Number);
      const c = latLonToDirection(la! * DEG, lo! * DEG);
      const step = Number(env.FINE_STEP ?? 3);
      const half = Number(env.FINE_HALF ?? 30);
      around(c, step * half + 60);
      await fetch();
      const east = new Vec3d(0, 1, 0).cross(c).normalize();
      const north = c.clone().cross(east);
      const stretches = riverStretches(rivers, tileForDirection(c, 9), R);
      const rows: string[] = [
        `fine ${env.FINE}: ${step} m cells, north up, the middle marked by |`,
      ];
      for (let j = half; j >= -half; j--) {
        const cells: string[] = [];
        for (let i = -half; i <= half; i++) {
          const d = c
            .clone()
            .addScaled(east, (i * step) / R)
            .addScaled(north, (j * step) / R)
            .normalize();
          const g = groundAt(d) ?? NaN;
          const t = tileForDirection(d, MAX_TILE_LEVEL);
          const data = tiles.get(tileKeyString(dataTileFor(t)))!;
          directionToCubeFace(d, uv);
          const size = TILE_TEXELS * (1 << t.level);
          const l = lakeSampler(t, data)(
            uv.u * size - t.x * TILE_TEXELS,
            uv.v * size - t.y * TILE_TEXELS,
          );
          const mark =
            l > g
              ? 'L'
              : waterDistance(stretches, d, g, R, false) < 0
                ? '~'
                : i === 0 && j === 0
                  ? '|'
                  : ' ';
          cells.push(`${g.toFixed(0).padStart(3)}${mark}`);
        }
        rows.push(cells.join(''));
      }
      console.log(rows.join('\n'));
    }

    if (env.SITE) {
      const [la, lo] = env.SITE.split(',').map(Number);
      const c = latLonToDirection(la! * DEG, lo! * DEG);
      around(c, 200);
      await fetch();
      const data = tiles.get(tileKeyString(dataTileFor(tileForDirection(c, MAX_TILE_LEVEL))))!;
      const k = data.key;
      directionToCubeFace(c, uv);
      const size = TILE_TEXELS << k.level;
      const cx = Math.floor(uv.u * size - k.x * TILE_TEXELS);
      const cy = Math.floor(uv.v * size - k.y * TILE_TEXELS);
      const half = Number(env.SITE_HALF ?? 6);
      const rows: string[] = [
        `site ${la}, ${lo}: data tile ${tileKeyString(k)} sample ${cx}, ${cy}`,
      ];
      for (let y = cy - half; y <= cy + half; y++) {
        const cells: string[] = [];
        for (let x = cx - half; x <= cx + half; x++) {
          const i = (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER;
          const h = data.height[i]!;
          const l = data.lake[i]!;
          const m = data.material[i]!;
          const tag = (m & 0xff) === TileCover.Marsh ? 'M' : (m >>> 16) & 1 ? 'L' : ' ';
          cells.push(
            `${h.toFixed(1).padStart(6)}${l > -1e5 ? (l > h ? '~' : '.') + l.toFixed(1).padStart(5) : '      '}${tag}`,
          );
        }
        rows.push(cells.join(' '));
      }
      console.log(rows.join('\n'));
    }
  },
);
