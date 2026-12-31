/**
 * The far shell of a composed house (P-065, stage 4): its walls, its stone base and its roof as a
 * few large faces that bend like the near house, drawn from about 140 m. Written by code and not
 * from kit parts, so that a house costs some hundred triangles there; `composeMesh.ts` adds its
 * doors, windows and chimneys as flat quads and plain shafts.
 */
import * as exact from '../../../core/exact';
import { toward } from './composeColors';
import { onRun, OUT, runOf, UP, type Draft } from './composeDraft';
import { onSlope, spansOf, type Roofs, type Slope } from './composeRoof';
import { FAR, skirtOf, type V3 } from './composeTypes';
import { farTerraces } from './composeTerraces';
import { slotOf, standing } from './composeWalls';
import { HIP_PITCH, rectOf, SIDES, type RoundBay, type Side } from './grammarMasses';
import type { Slot } from './stylePack';
import { cross } from './warp';

/** Longest stretch of roof or wall between two cuts (m). */
const CUT = 5;

export function composeFar(d: Draft, roofs: Roofs): void {
  if (d.shape.roof.rule.terrace) return farTerraces(d);
  walls(d);
  if (!standing(d)) return;
  if (d.shape.main.pitch >= 0.05) for (const s of roofs.slopes) slope(d, s, roofs);
  if (d.shape.bay) bay(d, d.shape.bay, false);
  for (const e of d.shape.ends ?? []) bay(d, e, true);
}

const quad = (a: V3, b: V3, c: V3, e: V3): number[] => [...a, ...b, ...c, ...e];

function walls(d: Draft): void {
  const { main, wing, drop } = d.shape;
  const up = standing(d);
  // From afar a framed wall is its plaster and its timbers together.
  const framed = d.kit ? toward(d.colors.plaster, d.colors.post, 0.24) : d.colors.plaster;
  for (const m of wing ? [main, wing] : [main]) {
    for (const side of SIDES) {
      if (m.sides[side] === 'joined' && m.role === 'wing') continue;
      const ground = runOf(m.levels[0]!, side);
      d.face(
        quad(
          onRun(ground, 0, -drop - skirtOf(d.house)),
          onRun(ground, ground.length, -drop - skirtOf(d.house)),
          onRun(ground, ground.length, 0),
          onRun(ground, 0, 0),
        ),
        'stone',
        { cut: d.bowed ? CUT : 0, lods: FAR, shade: 0.88 },
      );
      // One face per run of stories made alike.
      const levels = up ? m.levels : [m.levels[0]!];
      for (let i = 0; i < levels.length; i++) {
        const l = levels[i]!;
        const run = runOf(l, side);
        let y1 = l.y0 + l.h * (up ? 1 : 0.4);
        while (
          i + 1 < levels.length &&
          levels[i + 1]!.kind === l.kind &&
          levels[i + 1]!.z1 === l.z1
        )
          y1 = levels[++i]!.y0 + levels[i]!.h;
        d.face(
          quad(
            onRun(run, 0, l.y0),
            onRun(run, run.length, l.y0),
            onRun(run, run.length, y1),
            onRun(run, 0, y1),
          ),
          slotOf(l.kind),
          { cut: CUT, lods: FAR, ...(l.kind === 'plaster' ? { tint: framed } : {}) },
        );
      }
    }
    if (up && m.pitch >= 0.05) gables(d, m);
  }
}

function gables(d: Draft, m: NonNullable<Draft['shape']['wing']>): void {
  const ends: Side[] = m.ridge === 'x' ? ['left', 'right'] : ['back', 'front'];
  ends.forEach((side, i) => {
    if (m.sides[side] === 'joined') return;
    const run = runOf(rectOf(m), side);
    const hip = m.hips[i as 0 | 1];
    const L = run.length;
    const a = onRun(run, 0, m.eaves);
    const b = onRun(run, L, m.eaves);
    if (hip === null) {
      d.face([...a, ...b, ...onRun(run, L / 2, m.top)], 'board', { cut: 0, lods: FAR });
      return;
    }
    const k = ((hip - m.eaves) / (m.top - m.eaves)) * (L / 2);
    d.face(quad(a, b, onRun(run, L - k, hip + 0.1), onRun(run, k, hip + 0.1)), 'board', {
      cut: 0,
      lods: FAR,
    });
  });
}

/** One slope: the covering bent up at its foot, its drip edge, its underside and its ends. */
function slope(d: Draft, s: Slope, roofs: Roofs): void {
  const { rule } = d.shape.roof;
  const slot = rule.slot ?? 'thatch';
  const t = roofs.thick + 0.02;
  const m = s.mass;
  const span = spansOf(m);
  const party = (side: Side) => m.sides[side] === 'party';
  const flank: Side =
    s.out[0] > 0.5 ? 'right' : s.out[0] < -0.5 ? 'left' : s.out[2] > 0 ? 'front' : 'back';
  const drop = party(flank) ? 0 : (rule.eaves / exact.cos(s.pitch)) * 0.97;
  // The bell-cast eases the last meter by about 20 degrees.
  const lift = party(flank) || rule.parts === null ? 0 : 0.17;
  const knee = Math.min(0.35, s.length * 0.3);
  const run = (y: number | null) => (y === null ? 0 : (m.top - y) / exact.tan(HIP_PITCH));
  const hip0 = m.hips[0] === null ? null : span.a0 + run(m.hips[0]);
  const hip1 = m.hips[1] === null ? null : span.a1 - run(m.hips[1]);
  let from = s.from;
  let to = s.to;
  // A wing's far roof simply runs into the main slope: the buried end is never seen.
  if (m.role === 'wing') {
    if (m.sides[m.ridge === 'x' ? 'left' : 'back'] === 'joined') from += 1;
    else to -= 1;
  }
  const flip = onSlope(s, 1, 0)[0] !== onSlope(s, 0, 0)[0] ? s.out[2] > 0 : s.out[0] < 0;
  const put = (p: V3[], tone: number, which: Slot = slot, cut = CUT) =>
    d.face((flip ? p : [...p].reverse()).flat(), which, { cut, lods: FAR, shade: tone });
  const q0 = (y: number) => (y - m.eaves) / exact.sin(s.pitch);
  // Under a hip the slope ends in a slanting edge from the hip's eave up to the ridge.
  const h0 = m.hips[0] === null ? null : q0(m.hips[0]);
  const h1 = m.hips[1] === null ? null : q0(m.hips[1]);
  const drip0 = onSlope(s, from, -drop, t + lift);
  const drip1 = onSlope(s, to, -drop, t + lift);
  const knee0 = onSlope(s, from, knee, t);
  const knee1 = onSlope(s, to, knee, t);
  put([drip0, drip1, knee1, knee0], 1);
  const T = t * exact.tan(s.pitch / 2);
  const ridge = s.length + T;
  if (h0 === null && h1 === null)
    put([knee0, knee1, onSlope(s, to, ridge, t), onSlope(s, from, ridge, t)], 1);
  else {
    const mid = Math.min(h0 ?? Infinity, h1 ?? Infinity);
    put([knee0, knee1, onSlope(s, to, mid, t), onSlope(s, from, mid, t)], 1);
    put(
      [
        onSlope(s, from, mid, t),
        onSlope(s, to, mid, t),
        onSlope(s, hip1 ?? to, ridge, t),
        onSlope(s, hip0 ?? from, ridge, t),
      ],
      1,
    );
  }
  // The drip's edge and the soffit behind it.
  put([onSlope(s, from, -drop, lift), onSlope(s, to, -drop, lift), drip1, drip0], 0.95);
  if (!party(flank))
    put(
      [
        onSlope(s, from, 0, 0),
        onSlope(s, to, 0, 0),
        onSlope(s, to, -drop, lift),
        onSlope(s, from, -drop, lift),
      ],
      0.6,
    );
  // The gable edges.
  for (const [a, low, side] of [
    [from, true, m.ridge === 'x' ? 'left' : 'back'],
    [to, false, m.ridge === 'x' ? 'right' : 'front'],
  ] as const) {
    if (m.sides[side] !== 'free') continue;
    const top = (low ? h0 : h1) ?? ridge;
    const p = [
      onSlope(s, a, -drop, lift),
      onSlope(s, a, -drop, t + lift),
      onSlope(s, a, top, t),
      onSlope(s, a, top, 0),
    ];
    put(low ? p : p.reverse(), 0.95, slot, 0);
  }
  // The hipped tip, once per pair of slopes.
  if (s.out[2] > 0.5 || s.out[0] > 0.5)
    [m.hips[0], m.hips[1]].forEach((y, i) => {
      if (y === null) return;
      const a = i === 0 ? from : to;
      const other = roofs.slopes.find((o) => o.mass === m && o !== s)!;
      const p = [
        onSlope(s, a, q0(y), t),
        onSlope(other, a, q0(y), t),
        onSlope(s, i === 0 ? hip0! : hip1!, ridge, t),
      ];
      put(i === 0 ? p : p.reverse(), 1, slot, 0);
    });
}

/** The round end as five flats and its cone. */
function bay(d: Draft, b: RoundBay, oval: boolean): void {
  const { drop, main } = d.shape;
  const out = OUT[b.side];
  const ax = cross(UP, out);
  const n = 5;
  const at = (i: number, y: number, rad: number): V3 => {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const s = exact.sin(a) * rad;
    const c = exact.cos(a) * rad * ((b.depth ?? b.radius) / b.radius);
    return [b.x + ax[0] * s + out[0] * c, y, b.z + ax[2] * s + out[2] * c];
  };
  const slot = d.shape.roof.rule.slot ?? 'thatch';
  const cone = d.part('thatch-hip-cone').info.size;
  const over = (b.radius * cone[0]) / 7.2;
  const rise = oval ? main.top - main.eaves + 0.3 : cone[1] * Math.min(1.1, b.radius / 3.6);
  const tip: V3 = [b.x, b.height + rise, b.z];
  for (let i = 0; i < n; i++) {
    const o = { cut: 0, lods: FAR };
    d.face(
      quad(
        at(i, -drop - skirtOf(d.house), b.radius),
        at(i + 1, -drop - skirtOf(d.house), b.radius),
        at(i + 1, 0, b.radius),
        at(i, 0, b.radius),
      ),
      'stone',
      o,
    );
    d.face(
      quad(
        at(i, 0, b.radius),
        at(i + 1, 0, b.radius),
        at(i + 1, b.height, b.radius),
        at(i, b.height, b.radius),
      ),
      oval && main.levels[0]!.kind === 'stone' ? 'stone' : 'plaster',
      d.kit ? { ...o, tint: toward(d.colors.plaster, d.colors.post, 0.24) } : o,
    );
    d.face([...at(i, b.height - 0.35, over), ...at(i + 1, b.height - 0.35, over), ...tip], slot, o);
  }
}
