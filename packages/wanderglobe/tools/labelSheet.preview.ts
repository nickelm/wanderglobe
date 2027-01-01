/**
 * The world map's names and marks without a GPU: the placement the map makes, drawn flat from the
 * label atlas over land and sea, a PNG per height, and how many names of each style stand in it.
 *
 *   GIVEN=<file> SEED=1983 AT=Freksholm ALTITUDES=400,130 PLACES=Freksholm:shield-round:2f62b5 \
 *     npx vitest run --config vitest.tools.config.ts tools/labelSheet.preview.ts
 *
 * W, H the size (1920 × 1080), PLACES the places a game marks (name:shield:color). Zones are read from
 * the world's cache (`previewWorld`), where a render has made it; without one their names are missing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { buildFontAtlas, EM_PX, FONT_IDS } from '../src/render/map/labels/fontAtlas';
import type { FontId } from '../src/render/map/labels/fontAtlas';
import { labelFontUrls } from '../src/render/map/labels/fontFiles';
import { buildLabels, withPlaces } from '../src/render/map/labels/labelModel';
import { perspectiveView, placeLabels } from '../src/render/map/labels/labelPlacement';
import { LABEL_STYLES } from '../src/render/map/labels/labelStyles';
import { MapCamera } from '../src/render/map/mapCamera';
import { buildPlaceMarks } from '../src/render/map/overlays/placeMarks';
import { bandForAltitude } from '../src/render/map/zoomBands';
import type { Point } from '../src/world/graph/graph';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import type { StoredWorld } from '../src/world/worldStore';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { placesFromEnv } from './mapPlaces';
import { encodePng } from './png';
import { previewGiven, previewKey } from './previewWorld';

const W = Number(process.env.W ?? 1920);
const H = Number(process.env.H ?? 1080);
const OUT = process.env.OUT ?? join(import.meta.dirname, 'out', 'labels');

it('draws the names of the map', { timeout: 900_000 }, () => {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: Number(process.env.SEED ?? 1983) };
  const { world, graph } = buildWorld(params, {
    resolution: COARSE_RESOLUTION,
    given: previewGiven,
  });
  const file = join(
    tmpdir(),
    'wanderglobe-tools-worlds',
    `${previewKey(params, COARSE_RESOLUTION, Number(process.env.GRES ?? 512))}.v8`,
  );
  const zones = existsSync(file)
    ? ((deserialize(readFileSync(file)) as StoredWorld).global.finish.zones?.records ?? null)
    : null;
  if (!zones) console.log(`no zones: ${file} is not there`);
  const grid = new CubeGrid(world.info.resolution);
  const at = new Vec3d();
  const heightAt = (p: Readonly<Point>) =>
    world.maps.height[grid.cellOfDirection(at.set(p[0], p[1], p[2]))]!;
  const s = graph.settlements;
  const places = placesFromEnv(s);
  const labels = withPlaces(buildLabels(graph, heightAt, zones), places, heightAt);
  const marks = buildPlaceMarks(s, places).marks;
  const urls = labelFontUrls();
  const atlas = buildFontAtlas(
    Object.fromEntries(
      FONT_IDS.map((id) => {
        const b = readFileSync(urls[id]);
        return [id, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)];
      }),
    ) as Record<FontId, ArrayBuffer>,
  );
  const cam = new MapCamera(params.radius);
  // AT: degrees, or a settlement's name.
  const named = s.names.indexOf(process.env.AT ?? '');
  const main = named >= 0 ? s.points.subarray(3 * named, 3 * named + 3) : world.info.mainContinent;
  const [lat, lon] = process.env.AT?.includes(',')
    ? process.env.AT.split(',').map((v) => Number(v) * DEG)
    : [Math.asin(main[1]!), Math.atan2(main[0]!, main[2]!)];
  console.log(`over ${(lat! / DEG).toFixed(4)},${(lon! / DEG).toFixed(4)}`);
  cam.lat = lat!;
  cam.lon = lon!;
  mkdirSync(OUT, { recursive: true });
  for (const km of (process.env.ALTITUDES ?? '900,400,150,100').split(',').map(Number)) {
    cam.altitude = cam.targetAltitude = km * KM;
    cam.update(0);
    const view = perspectiveView({
      eye: cam.eye,
      forward: cam.forward,
      up: cam.up,
      fovY: 45 * DEG,
      width: W,
      height: H,
      near: cam.near,
      radius: cam.radius,
      exaggeration: 4,
    });
    const band = bandForAltitude(km * KM);
    const rgb = new Uint8Array(3 * W * H).fill(190);
    const put = (x: number, y: number, c: number, a: number) => {
      const i = 3 * (Math.round(y) * W + Math.round(x));
      if (a <= 0 || x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return;
      for (let k = 0; k < 3; k++)
        rgb[i + k] = rgb[i + k]! * (1 - a) + ((c >> (16 - 8 * k)) & 255) * a;
    };
    // Land and sea, from directions all over the view.
    const d = latLonToDirection(lat!, lon!, new Vec3d());
    const reach = Math.min(1.2, (3 * km * KM) / params.radius);
    const east = new Vec3d(d.z, 0, -d.x).normalize();
    const north = new Vec3d(
      d.y * east.z - d.z * east.y,
      d.z * east.x - d.x * east.z,
      d.x * east.y - d.y * east.x,
    );
    const steps = 900;
    for (let i = -steps; i <= steps; i++)
      for (let j = -steps; j <= steps; j++) {
        const p = d
          .clone()
          .addScaled(east, (i / steps) * reach)
          .addScaled(north, (j / steps) * reach);
        p.normalize();
        const h = heightAt([p.x, p.y, p.z]);
        const q = view.project([p.x, p.y, p.z], h);
        if (!q) continue;
        const c = h > 0 ? 0xc3cba0 : 0x9dbfd0;
        for (let u = -1; u <= 2; u++) for (let v = -1; v <= 2; v++) put(q[0] + u, q[1] + v, c, 1);
      }
    for (const m of marks) {
      const q = m.bands.includes(band)
        ? view.project(m.point, Math.max(0, heightAt(m.point)))
        : null;
      if (!q) continue;
      const r = m.length / 2;
      for (let y = -r - 3; y <= r + 3; y++)
        for (let x = -r - 3; x <= r + 3; x++) {
          const e = Math.hypot(x, y) - r;
          put(q[0] + x, q[1] + y, m.casingColor ?? 0xf4efe4, Math.min(1, m.casing + 0.5 - e));
          put(q[0] + x, q[1] + y, m.color, Math.min(1, 0.5 - e));
        }
    }
    const t0 = performance.now();
    const placed = placeLabels(
      atlas,
      labels.filter((l) => l.bands.includes(band)),
      view,
    );
    const ms = performance.now() - t0;
    const count: Record<string, number> = {};
    for (const [id, { quads }] of placed) {
      const style = LABEL_STYLES[labels[id]!.style];
      count[labels[id]!.style] = (count[labels[id]!.style] ?? 0) + 1;
      const halo = (style.haloWidth * EM_PX) / style.size;
      for (const pass of [0, 1])
        for (const g of quads) {
          const r = Math.ceil(Math.hypot(g.w, g.h) / 2);
          const [c, n] = [Math.cos(g.angle), Math.sin(g.angle)];
          for (let y = -r; y <= r; y++)
            for (let x = -r; x <= r; x++) {
              const px = Math.round(g.x) + x;
              const py = Math.round(g.y) + y;
              const u = ((px - g.x) * c + (py - g.y) * n) / g.w + 0.5;
              const v = (-(px - g.x) * n + (py - g.y) * c) / g.h + 0.5;
              if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
              const ax = Math.floor(g.glyph.x + u * g.glyph.w);
              const ay = Math.floor(g.glyph.y + v * g.glyph.h);
              const sd = (atlas.data[ay * atlas.width + ax]! / 255 - 0.5) * 2 * 8;
              const edge = (style.size / EM_PX) * (pass ? sd : sd + halo);
              const a = Math.max(0, Math.min(1, edge + 0.5));
              put(px, py, pass ? style.color : style.halo, a * (pass ? 1 : style.haloOpacity));
            }
        }
    }
    const name = `labels-${params.seed}-${km}km`;
    writeFileSync(join(OUT, `${name}.png`), encodePng(W, H, rgb));
    console.log(`${name} (${band}): ${placed.size} names in ${ms.toFixed(1)} ms`, count);
  }
});
