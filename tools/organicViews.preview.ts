/**
 * The organic roads' review views (WP-2.104a): per class, P-043's benchmark kinds on a seed's
 * stored record — `straight` (the straightest kilometer of the class's road, no structure on
 * it), `hillside` (the longest run where the ground beside the road rises or falls over 20%)
 * and `bankPortal` (a road's tunnel portal, from 80 m outside it) — each from the road at
 * walking height and from about 300 m (250 m back along the road and 170 m up). Poses are taken
 * on the record given (the before's, so both renders frame the same ground; the wobble moves a
 * road by under 3 m) and written as `VIEWS=berms` reads them (`BERM_VIEWS=`).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/organicViews.preview.ts
 *
 * Env: ALIGNMENTS (the record; default tools/out/wp2103/after/align-<seed>.bin), SEED (1983),
 *   CLASSES (main,local,mountainRoad), KINDS (straight,hillside,bankPortal), OUT
 *   (tools/out/wp2104/organic-views.json; seeds already in it are kept).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { localFrame } from '../src/world/edits/frame';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';

const env = process.env;
const DEG = Math.PI / 180;

const latLon = (d: Readonly<Vec3d>): [number, number] => [
  Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG,
  Math.atan2(d.x, d.z) / DEG,
];

function headingOf(p: Readonly<Vec3d>, t: Readonly<Vec3d>): number {
  const { east, north } = localFrame(p);
  return (Math.atan2(t.dot(east), t.dot(north)) / DEG + 360) % 360;
}

interface View {
  seed: string;
  name: string;
  cam: number[];
  look: string;
}

it('lays out the organic roads views', () => {
  const seed = env.SEED ?? '1983';
  const file =
    env.ALIGNMENTS ?? join(import.meta.dirname!, 'out', 'wp2103', 'after', `align-${seed}.bin`);
  const out = env.OUT ?? join(import.meta.dirname!, 'out', 'wp2104', 'organic-views.json');
  const classes = (env.CLASSES ?? 'main,local,mountainRoad').split(',');
  const kinds = (env.KINDS ?? 'straight,hillside,bankPortal').split(',');
  const al = deserialize(readFileSync(file)) as Alignments;
  const R = al.radius;
  const views: View[] = existsSync(out)
    ? (JSON.parse(readFileSync(out, 'utf8')) as View[]).filter((v) => v.seed !== seed)
    : [];
  const pt = (k: number, i: number) => alignedPoint(al, k, i);
  const tangent = (k: number, i: number) => {
    const a = pt(k, Math.max(al.offsets[k]!, i - 1));
    const b = pt(k, Math.min(al.offsets[k + 1]! - 1, i + 1));
    const p = pt(k, i);
    const t = b.sub(a);
    return t.addScaled(p, -t.dot(p)).normalize();
  };
  /** The point `m` meters back (−) or ahead (+) of point i along link k. */
  const along = (k: number, i: number, m: number) => {
    let j = i;
    let d = 0;
    const dir = Math.sign(m);
    while (d < Math.abs(m)) {
      const n = j + dir;
      if (n < al.offsets[k]! || n >= al.offsets[k + 1]!) break;
      d += pt(k, j).distanceTo(pt(k, n)) * R;
      j = n;
    }
    return j;
  };
  const pose = (k: number, i: number, back: number, up: number, pitch: number, toward = i) => {
    const e = along(k, i, -back);
    const p = pt(k, e);
    const q = pt(k, toward);
    let t = q.clone().sub(p);
    t.addScaled(p, -t.dot(p));
    if (!(t.length() > 1e-9)) t = tangent(k, e);
    const [lat, lon] = latLon(p);
    return [
      +lat.toFixed(6),
      +lon.toFixed(6),
      +(al.design[e]! + up).toFixed(1),
      +headingOf(p, t.normalize()).toFixed(1),
      pitch,
      60,
    ];
  };
  const both = (name: string, k: number, i: number, look: string, ahead = 0) => {
    const to = ahead > 0 ? along(k, i, ahead) : i;
    views.push({
      seed,
      name: `${name}-road`,
      cam: pose(k, i, 0, 1.8, -3, to),
      look: `${look}, from the road`,
    });
    views.push({
      seed,
      name: `${name}-300`,
      cam: pose(k, i, 250, 170, -32, along(k, i, 60)),
      look: `${look}, from about 300 m`,
    });
    const [lat, lon] = latLon(pt(k, i));
    console.log(`${name}: link ${k} point ${i} at ${lat.toFixed(5)}, ${lon.toFixed(5)}: ${look}`);
  };
  for (const cls of classes) {
    const code = CLASS_KEYS.indexOf(cls as (typeof CLASS_KEYS)[number]);
    let straight = { turn: Infinity, k: -1, i: -1 };
    let hill = { len: 0, k: -1, i: -1, rise: 0 };
    let portal = { k: -1, i: -1, len: 0 };
    for (let k = 0; k < al.count; k++) {
      if (al.network[k] !== NETWORK.Road) continue;
      const o0 = al.offsets[k]!;
      const o1 = al.offsets[k + 1]!;
      // The straightest kilometer: the least heading change between its ends' tangents, the
      // whole of it a plain corridor of the class.
      if (kinds.includes('straight'))
        for (let i = o0; i < o1; i += 10) {
          const j = along(k, i, 1000);
          if (j === i || pt(k, i).distanceTo(pt(k, j)) * R < 950) continue;
          let ok = true;
          for (let q = i; q <= j && ok; q++)
            ok = al.cls[q] === code && al.structure[q] === STRUCTURE.Corridor;
          if (!ok) continue;
          const turn = Math.acos(Math.min(1, tangent(k, i).dot(tangent(k, j))));
          // Not flat country only: a straight that also undulates; climb at least 5 m.
          if (Math.abs(al.design[j]! - al.design[i]!) < 5) continue;
          if (turn < straight.turn) straight = { turn, k, i: along(k, i, 300) };
        }
      // The longest hillside run: the ground beside the road rising over 20% on one side.
      if (kinds.includes('hillside') && al.side) {
        let run = 0;
        for (let i = o0; i < o1; i++) {
          const rise = Math.max(Math.abs(al.side[i * 2]!), Math.abs(al.side[i * 2 + 1]!));
          if (al.cls[i] === code && al.structure[i] === STRUCTURE.Corridor && rise > 0.2) run++;
          else {
            if (run > hill.len) hill = { len: run, k, i: i - Math.floor(run / 2), rise };
            run = 0;
          }
        }
      }
      // A portal: a bore's first point with 150 m of plain corridor of the class before it.
      if (kinds.includes('bankPortal'))
        for (let i = o0 + 1; i < o1; i++) {
          if (al.structure[i] !== STRUCTURE.Tunnel || al.structure[i - 1] === STRUCTURE.Tunnel)
            continue;
          const b = along(k, i, -150);
          let ok = b !== i;
          for (let q = b; q < i && ok; q++)
            ok = al.cls[q] === code && al.structure[q] === STRUCTURE.Corridor;
          let len = 0;
          while (i + len < o1 && al.structure[i + len] === STRUCTURE.Tunnel) len++;
          if (ok && len > portal.len) portal = { k, i, len };
        }
    }
    if (straight.k >= 0)
      both(
        `organic-${cls}-straight`,
        straight.k,
        straight.i,
        `A ${cls} road's straightest kilometer (${(straight.turn / DEG).toFixed(1)}° turn)`,
        200,
      );
    if (hill.k >= 0)
      both(
        `organic-${cls}-hillside`,
        hill.k,
        hill.i,
        `A ${cls} road on a hillside (${hill.len} points over 20% beside it)`,
        150,
      );
    if (portal.k >= 0) {
      const e = along(portal.k, portal.i, -80);
      both(
        `organic-${cls}-portal`,
        portal.k,
        e,
        `A ${cls} road's banks short of a tunnel portal (${portal.len} bore points)`,
        80,
      );
    }
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(views, null, 1) + '\n');
  console.log(`${views.length} views in ${out}`);
});
