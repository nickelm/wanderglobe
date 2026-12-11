/**
 * What a portal view's dark mark lands on (WP-2.89 debugging): casts the ray through a
 * pixel of a `VIEWS=portal` render and finds which bore's tube or mouth lies nearest it,
 * from `ALIGNMENTS=` (a record saved by `tools/alignment.preview.ts`, `SAVE`).
 *
 * Env: ALIGNMENTS (required), PORTAL (the preview's portal index, 6 = tunnel 3's entry),
 * PX, PY (the mark's pixel in the 2560 × 1408 render), W, H (the render's size),
 * TUNNEL (a tunnel index to inspect in full instead of scanning all).
 *
 * Pure: no three.js.
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { crownHeight, tunnelMouthSegments, tunnelPoint, tunnelRecords } from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { insideOpening, OPENING_FIELDS } from '../src/world/edits/openings';
import { portalView, viewPose } from '../src/app/places';
import { localFrame } from '../src/world/edits/frame';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import type { Alignments } from '../src/world/networks/alignments';

const DEG = Math.PI / 180;

it('casts the ray through a portal view’s pixel and names what it hits', () => {
  const file = process.env.ALIGNMENTS;
  if (!file) throw new Error('ALIGNMENTS=path to a saved record is required');
  const al = deserialize(readFileSync(file)) as Alignments;
  const R = al.radius;
  const tunnels = tunnelRecords(al);
  const W = Number(process.env.W ?? 2560);
  const H = Number(process.env.H ?? 1408);
  const px = Number(process.env.PX ?? 1175);
  const py = Number(process.env.PY ?? 480);
  const portal = Number(process.env.PORTAL ?? 6);

  const t = tunnels[portal >> 1]!;
  const end = (portal & 1) as 0 | 1;
  const eye = new Vec3d();
  const forward = new Vec3d();
  const target = tunnelPoint(t, t.portals[end], R, 3);
  if (process.env.PORTAL_POSE) {
    // The pose the render printed (degrees): lat, lon, heading, pitch, altitude.
    const [lat, lon, heading, pitch, altitude] = process.env.PORTAL_POSE.split(',').map(Number);
    const up = latLonToDirection(lat * DEG, lon * DEG);
    eye.copy(up).scale(R + altitude!);
    const { east, north } = localFrame(up);
    const cp = Math.cos(pitch! * DEG);
    forward
      .addScaled(north, cp * Math.cos(heading! * DEG))
      .addScaled(east, cp * Math.sin(heading! * DEG))
      .addScaled(up, Math.sin(pitch! * DEG))
      .normalize();
  } else {
    const view = portalView(al, t, end);
    const pose = viewPose(view.eye, view.target, R);
    eye.copy(view.eye);
    const up = eye.clone().scale(1 / eye.length());
    const { east, north } = localFrame(up);
    const cp = Math.cos(pose.pitch);
    forward
      .addScaled(north, cp * Math.cos(pose.heading))
      .addScaled(east, cp * Math.sin(pose.heading))
      .addScaled(up, Math.sin(pose.pitch))
      .normalize();
  }
  console.log(
    `tunnel ${portal >> 1} (${end ? 'exit' : 'entry'}), bore ${t.length.toFixed(0)} m, link ${t.link}`,
  );
  if (process.env.PORTAL_POSE)
    console.log(
      `  eye (${eye.x.toFixed(0)}, ${eye.y.toFixed(0)}, ${eye.z.toFixed(0)}) |eye| ${eye.length().toFixed(0)}; ` +
        `forward (${forward.x.toFixed(3)}, ${forward.y.toFixed(3)}, ${forward.z.toFixed(3)}); ` +
        `toTarget·forward ${(target.clone().sub(eye).dot(forward) / 1000).toFixed(1)} km`,
    );
  {
    const upD = eye.clone().scale(1 / eye.length());
    const fr = localFrame(upD);
    const toT = target.clone().sub(eye).normalize();
    console.log(
      `  up (${upD.x.toFixed(3)}, ${upD.y.toFixed(3)}, ${upD.z.toFixed(3)}) east (${fr.east.x.toFixed(3)}, ${fr.east.y.toFixed(3)}, ${fr.east.z.toFixed(3)}) north (${fr.north.x.toFixed(3)}, ${fr.north.y.toFixed(3)}, ${fr.north.z.toFixed(3)}); toTarget dir (${toT.x.toFixed(3)}, ${toT.y.toFixed(3)}, ${toT.z.toFixed(3)})`,
    );
  }
  // three.js lookAt basis: z = −forward, x = normalize(up × z), y = z × x.
  const up = eye.clone().scale(1 / eye.length());
  const z = forward.clone().scale(-1);
  const x = up.clone().cross(z).normalize();
  const y = z.clone().cross(x).normalize();
  const fovV = (45 * DEG);
  const tanHalf = Math.tan(fovV / 2);
  const aspect = W / H;
  const nx = (px / W) * 2 - 1;
  const ny = 1 - (py / H) * 2;
  const dir = new Vec3d()
    .addScaled(x, nx * tanHalf * aspect)
    .addScaled(y, ny * tanHalf)
    .add(forward)
    .normalize();

  const project = (p: Vec3d): { sx: number; sy: number; dist: number } | null => {
    const v = p.clone().sub(eye);
    const depth = v.dot(forward);
    if (depth <= 0) return null;
    const sxp = v.dot(x) / (depth * tanHalf * aspect);
    const syp = v.dot(y) / (depth * tanHalf);
    return { sx: ((sxp + 1) / 2) * W, sy: ((1 - syp) / 2) * H, dist: depth };
  };

  // Sanity: the view's target (the mouth's aim point) must project to the frame's center.
  const aim = project(target);
  console.log(
    `tunnel ${portal >> 1} (${end ? 'exit' : 'entry'}), bore ${t.length.toFixed(0)} m, link ${t.link}; ` +
      `aim projects to (${aim ? aim.sx.toFixed(0) : '—'}, ${aim ? aim.sy.toFixed(0) : '—'}) — the frame's center is (${W / 2}, ${H / 2})`,
  );

  // The bore's mouth faces on screen.
  for (const e of [0, 1] as const) {
    const p = tunnelPoint(t, t.portals[e], R, 1.5);
    const q = project(p);
    console.log(
      `  mouth ${e ? 'exit' : 'entry'}: screen (${q ? q.sx.toFixed(0) : '—'}, ${q ? q.sy.toFixed(0) : '—'}) at ${q ? q.dist.toFixed(0) : '—'} m`,
    );
  }

  // The closest approach of the ray to each bore's tube (floor line and crown line),
  // and where along the bore that happens.
  const step = 5;  const hits: { k: number; end: number; s: number; d: number; v: number; dist: number }[] = [];
  const scan = (rec: TunnelRecord, k: number) => {
    const cw = crownHeight(rec.halfWidth);
    for (let s = rec.s[0]! - 30; s <= rec.s[rec.s.length - 1]! + 30; s += step) {
      for (const v of [0, cw * 0.5, cw]) {
        const p = tunnelPoint(rec, s, R, v);
        const vec = p.clone().sub(eye);
        const along = vec.dot(dir);
        if (along <= 0) continue;
        const closest = vec.clone().addScaled(dir, -along).length();
        if (closest < 14) {
          const q = project(p);
          hits.push({
            k,
            end: s < rec.portals[0] ? 0 : s > rec.portals[1] ? 1 : -1,
            s,
            d: closest,
            v,
            dist: q ? q.dist : 0,
          });
        }
      }
    }
  };
  if (process.env.TUNNEL !== undefined) scan(tunnels[Number(process.env.TUNNEL)]!, portal >> 1);
  else for (let k = 0; k < tunnels.length; k++) scan(tunnels[k]!, k);
  hits.sort((a, b) => a.d - b.d);
  console.log(`ray through (${px}, ${py}); nearest tube passes (within 14 m):`);
  const seen = new Set<string>();
  for (const h of hits.slice(0, 24)) {
    const key = `${h.k}@${h.s.toFixed(0)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rec = tunnels[h.k]!;
    const i = rec.s.findIndex((sv) => sv >= h.s);
    const ii = i < 0 ? rec.s.length - 1 : i;
    const cover =
      h.s >= rec.s[0]! && h.s <= rec.s[rec.s.length - 1]!
        ? al.ground[rec.i0 + ii]! - (rec.design[ii]! + crownHeight(rec.halfWidth))
        : NaN;
    console.log(
      `  tunnel ${String(h.k).padStart(3)} (link ${String(rec.link).padStart(4)}, ${rec.length.toFixed(0).padStart(5)} m): ` +
        `${h.d.toFixed(1)} m off the ray at s ${h.s.toFixed(0)} (${h.end < 0 ? 'inside' : `${h.end ? 'beyond exit' : 'before entry'}`}), ` +
        `v ${h.v.toFixed(1)} m over the floor, ${h.dist.toFixed(0)} m from the eye, crown cover ${Number.isNaN(cover) ? '—' : cover.toFixed(1) + ' m'}`,
    );
  }

  // Where the ray enters the ground, and which opening volume it crosses first: the drawn
  // surface vanishes wherever a point is inside an opening (`insideOpening`), so a dark mark
  // on the rock is the bore behind a discarded stretch of the surface.
  const openings = tunnelMouthSegments(tunnels, R);
  const kinds = ['bore', 'cutting', 'slope', 'shaft'];
  // Sanity: a point on the entry mouth's floor just inside the face must sit in an opening.
  const probePoint = tunnelPoint(t, t.portals[0] + 2, R, 1);
  let probeHit = -1;
  for (let i = 0; i < openings.count; i++)
    if (insideOpening(openings, i, probePoint, R)) {
      probeHit = i;
      break;
    }
  console.log(
    `sanity: the floor 2 m inside the entry face is ${probeHit < 0 ? 'NOT in' : 'in'} an opening` +
      (probeHit >= 0 ? ` (kind ${kinds[openings.kind[probeHit]!]}, plug ${openings.plug[probeHit]})` : ''),
  );
  // The cutting boxes' chord spans before the entry face, and their tops.
  const ap = t.approaches[0];
  if (ap) {
    const span = ap.d[ap.d.length - 1]! - ap.d[0]!;
    console.log(
      `the entry cutting: ${ap.points.length} points, span ${span.toFixed(0)} m, ` +
        `first depths ${ap.depth.slice(0, 4).map((d) => d.toFixed(0)).join(', ')} m`,
    );
  }
  const march = 0.5;
  let firstHit: { t: number; i: number } | null = null;
  for (let d = march; d <= 1400; d += march) {
    const p = eye.clone().addScaled(dir, d);
    for (let i = 0; i < openings.count; i++) {
      if (insideOpening(openings, i, p, R)) {
        firstHit = { t: d, i };
        break;
      }
    }
    if (firstHit) break;
  }
  if (firstHit) {
    const f = firstHit.i * OPENING_FIELDS;
    const d = openings.data;
    console.log(
      `the ray first enters an opening at ${firstHit.t.toFixed(1)} m: kind ${kinds[openings.kind[firstHit.i]!]}, ` +
        `plug ${openings.plug[firstHit.i]} (tunnel ${openings.plug[firstHit.i]! >> 1}, ${openings.plug[firstHit.i]! & 1 ? 'exit' : 'entry'}), ` +
        `half-width ${d[f + 6]!.toFixed(1)} m, roof ${d[f + 7]!.toFixed(1)} m`,
    );
  } else console.log('the ray crosses no opening within 1400 m');

  // Where the ray crosses the line's own ground (the true surface along the link): the first
  // ground sample the ray passes from above to below.
  const pts = t.points;
  for (let i = 0; i + 1 < pts.length; i++) {
    const g0 = al.ground[t.i0 + i]!;
    const g1 = al.ground[t.i0 + i + 1]!;
    const q0 = pts[i]!.clone().scale(R + g0);
    const q1 = pts[i + 1]!.clone().scale(R + g1);
    const h0 = (q0.clone().sub(eye).dot(dir) > 0 ? signedOver(q0) : NaN) as number;
    const h1 = (q1.clone().sub(eye).dot(dir) > 0 ? signedOver(q1) : NaN) as number;
    if (Number.isNaN(h0) || Number.isNaN(h1)) continue;
    if (h0 > 0 && h1 <= 0) {
      const mid = q0
        .clone()
        .add(q1)
        .scale(0.5);
      const q = project(mid);
      console.log(
        `the ray crosses the link's ground near its point ${i} (s ${(t.s[i]!).toFixed(0)} m, ground ${g0.toFixed(0)} m): ` +
          `${q ? q.dist.toFixed(0) : '—'} m from the eye, screen (${q ? q.sx.toFixed(0) : '—'}, ${q ? q.sy.toFixed(0) : '—'})`,
      );
      break;
    }
  }
  function signedOver(q: Vec3d): number {
    // The ray point's height over the ground sample's place, along the local up.
    const vec = q.clone().sub(eye);
    const along = vec.dot(dir);
    const closest = eye.clone().addScaled(dir, along);
    return closest.clone().sub(q).dot(q.clone().scale(1 / q.length()));
  }
});
