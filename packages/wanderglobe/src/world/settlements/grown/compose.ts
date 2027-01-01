/**
 * The building grammar (P-065, stage 4): a `House` record becomes a composed house of placed kit
 * parts, code-made faces and anchors. Pure in its arguments: the same record, pack and kit give
 * the same build in every engine. The pack's rules decide everything a type is; nothing here asks
 * for a pack or a type by name.
 */
import * as exact from '../../../core/exact';
import { rng, type Rng } from '../../../core/rng';
import type { RockKind } from '../../geology/rocks';
import { composeAccents, hallBanners } from './composeAccents';
import { houseColors } from './composeColors';
import { Draft } from './composeDraft';
import { composeFar } from './composeFar';
import { composeFeatures, type Anchored, type Features } from './composeFeatures';
import { composeRaised } from './composeRaised';
import { composeRoofs, planRoofs, spansOf } from './composeRoof';
import type { HouseBuild, HouseSolid, MassBox, PartPlacement, V3 } from './composeTypes';
import { composeTower } from './composeTower';
import { composeWalls, composeWindows, slotOf, standing, type MainDoor } from './composeWalls';
import { composeWhole } from './composeWhole';
import { massesOf, rectOf, shapeOf, type Shape } from './grammarMasses';
import { UNDER } from './grammarRaised';
import { COURT_LINE, type Court } from './grammarCourts';
import { backDoor } from './interiorKitchen';
import { composeInterior } from './interior';
import type { KitManifest } from './kitManifest';
import type { StylePack } from './stylePack';
import type { House } from './types';
import { rotate, warpPoint, warpRigid, type Quat, type WarpParams } from './warp';

/** Composes one house. Throws only for a type the pack has no rule for. */
export function composeHouse(
  house: House,
  pack: StylePack,
  kit: KitManifest | null,
  stone: RockKind,
): HouseBuild {
  const rule = pack.houses[house.type];
  if (!rule) throw new Error(`style pack: no rule for a ${house.type}`);
  const r = rng(house.seed, 'house');
  const { whole } = rule;
  if (whole) return composeWhole(house, { ...rule, whole }, pack, kit, stone, r);
  const shape = shapeOf(house, rule, pack, r.fork('shape'));
  const colors = houseColors(house, pack, stone, shape.roof.rule, r.fork('colors'));
  const d = new Draft(house, rule, pack, kit, shape, r, colors);
  const { features, door } = shape.raised ? { features: composeRaised(d), door: null } : build(d);
  const tower = composeTower(d);
  const warp = warpOf(d, r.fork('warp'), rule.interior !== undefined);
  const bent = (a: Anchored): V3 => bentPoint(warp, d.parts[a.part]!, a.at);
  const out: HouseBuild = {
    type: house.type,
    state: house.state,
    seed: house.seed,
    roof: standing(d) ? shape.roof.material : null,
    parts: d.parts,
    faces: d.faces,
    boxes: d.boxes,
    clips: d.clips,
    roofs: d.roofs,
    warp,
    colors,
    doors: warp.bow
      ? features.doors.map((o) => ({ ...o, at: grounded(warp, o.at) }))
      : features.doors,
    smokes: features.smokes.map(bent),
    lamps: features.lamps.map(bent),
    signs: features.signs.map((s) => ({ at: bent(s), out: s.out })),
    footprint: footprints(shape),
    masses: masses(d),
    outside: warp.bow ? d.outside.map((s) => beside(warp, s)) : d.outside,
    stands: d.stands,
    base: baseOf(house, shape),
    ...(shape.court ? { court: courtOf(shape.court) } : {}),
    ...(d.stair ? { stair: d.stair } : {}),
    ...(d.climbs.length ? { ladders: d.climbs } : {}),
    ...((pack.massive || shape.raised) && !standing(d) ? { fallen: true as const } : {}),
    ...(d.niches.length ? { niches: d.niches } : {}),
    ...(shape.raised ? { raised: { under: -UNDER, open: !!shape.raised.rule.open } } : {}),
    ...(tower ? { tower } : {}),
    bay: shape.leanTo?.side === 'front',
    soot: sootOf(house),
    drop: shape.drop,
    lit: standing(d) && house.state !== 'abandoned' ? (rule.lit ?? 0.35) : 0,
    late: rule.late ?? 1,
    interior: null,
  };
  if (rule.interior && standing(d) && door) out.interior = composeInterior(d, door, warp);
  return out;
}

/** An ordinary house: walls on their foot, what stands before them, a roof and its far shell. */
function build(d: Draft): { features: Features; door: MainDoor | null } {
  const roofs = planRoofs(d);
  const walls = composeWalls(d, roofs.hipClips);
  backDoor(d, walls);
  const features = composeFeatures(d, walls, roofs);
  hallBanners(d, walls);
  composeWindows(d, walls);
  composeAccents(d, walls, features.gate ?? walls.door);
  if (standing(d)) composeRoofs(d, roofs);
  composeFar(d, roofs);
  return {
    features: { ...features, doors: [...walls.doors, ...features.doors] },
    door: walls.door,
  };
}

/** The house's rectangle without the ground under a lean-to, which stands on posts. */
function baseOf(house: House, shape: Shape): HouseBuild['base'] {
  // Under a court the masonry ends below its floor.
  if (shape.foot) {
    const { court, foot } = shape;
    const e = court ? COURT_LINE : 0;
    const rect = { x0: foot.x0 + e, x1: foot.x1 - e, z0: foot.z0 + e, z1: foot.z1 - e };
    return court ? { ...rect, top: court.floor - 0.06 } : rect;
  }
  const b = {
    x0: -house.halfLength,
    x1: house.halfLength,
    z0: -house.halfWidth,
    z1: house.halfWidth,
  };
  if (shape.ends) {
    // The round ends have feet of their own.
    const r = shape.main.levels[0]!;
    return { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 };
  }
  const l = shape.leanTo;
  if (l?.side === 'front') b.z1 -= l.depth;
  else if (l?.side === 'back') b.z0 += l.depth;
  else if (l?.side === 'right') b.x1 -= l.depth;
  else if (l) b.x0 += l.depth;
  return b;
}

/** The open ground of a court, from wall to wall. */
function courtOf(c: Court): HouseBuild['court'] {
  const { x0, x1, z0, z1, floor } = c;
  return { x0: x0 + 0.66, x1: x1 - 0.66, z0, z1: z1 - 0.66, floor };
}

/** Where a rigid part stands on the bent house: its own frame's origin and rotation. */
export function placeDetail(build: HouseBuild, p: PartPlacement): { at: V3; turn: Quat } {
  return warpRigid(build.warp, p.at, p.turn, p.about);
}

/** A point beside a bowed house, moved with its wall. */
export function grounded(warp: WarpParams, at: Readonly<V3>): V3 {
  const p = warpPoint(warp, at[0], 0, at[2], [0, 0, 0]);
  return [p[0], at[1], p[2]];
}

/** A collision box beside a bowed house, moved with its wall. */
function beside(warp: WarpParams, s: HouseSolid): HouseSolid {
  const p = grounded(warp, [s.x, 0, s.z]);
  return { ...s, x: p[0], z: p[2] };
}

/** A point of a part's own frame, on the bent house. */
function bentPoint(warp: WarpParams, p: PartPlacement, at: Readonly<V3>): V3 {
  const w = warpRigid(warp, p.at, p.turn, p.about);
  const o = rotate(w.turn, [at[0] * p.scale[0], at[1] * p.scale[1], at[2] * p.scale[2]]);
  return [w.at[0] + o[0], w.at[1] + o[1], w.at[2] + o[2]];
}

/** A fire that was put out blackened one end; one that was not, everything. */
function sootOf(house: House): HouseBuild['soot'] {
  if (house.state !== 'scorched' && house.state !== 'burnt') return null;
  const way = house.seed & 1 ? 1 : -1;
  const l = house.halfLength;
  return house.state === 'burnt'
    ? { from: -l * way, to: l * way, amount: 0.35, all: 0.4 }
    : { from: -l * 0.3 * way, to: l * 0.8 * way, amount: 1.5, all: 0.06 };
}

const SAG: Partial<Record<House['state'], number>> = { new: 0.45, patched: 1.15, abandoned: 1.7 };

/** How this house is bent: by its pack's rule, its age and its neighbors. */
function warpOf(d: Draft, r: Rng, entered: boolean): WarpParams {
  const { house, shape, pack } = d;
  const { main, wing } = shape;
  const w = pack.warp;
  const s = spansOf(main);
  const half = (s.a1 - s.a0) / 2;
  const age = SAG[house.state] ?? 1;
  const sag = Math.min(w.sagMax * Math.max(1, age), r.range(w.sag[0], w.sag[1]) * 2 * half * age);
  const low = r.range(-0.15, 0.15) * 2 * half;
  // A tall house leans less by the meter, and one that people enter hardly at all.
  const lean =
    (r.range(w.lean[0], w.lean[1]) * (entered ? 0.35 : Math.min(1.3, age))) /
    Math.sqrt(main.levels.length);
  const way = r.range(0, 2 * Math.PI);
  const row = house.partyLeft || house.partyRight;
  const rise = w.rise ? Math.min(w.rise[1], w.rise[0] * 2 * half) : 0;
  const bow = w.bow && d.bowed ? Math.min(w.bow[1], w.bow[0] * 2 * half) : 0;
  return {
    seed: house.seed,
    ridge: main.ridge,
    mid: (s.a0 + s.a1) / 2,
    half,
    low,
    span: s.half,
    spanMid: s.mid,
    eaves: main.eaves,
    top: Math.max(main.top, main.eaves + 0.5),
    sag: main.pitch < 0.05 ? 0 : sag - rise,
    leanX: row ? 0 : lean * exact.cos(way),
    leanZ: lean * exact.sin(way),
    bulge: entered ? w.bulge * 0.4 : w.bulge,
    wobble: w.wobble,
    wing: wing ? wingBend(shape, r.range(w.sag[0], w.sag[1]), w.sagMax) : null,
    ...(bow > 0 ? { bow } : {}),
  };
}

function wingBend(shape: Shape, sag: number, most: number): WarpParams['wing'] {
  const { main, wing } = shape;
  const m = spansOf(main);
  const w = spansOf(wing!);
  const outward = (w.a0 + w.a1) / 2 > m.mid ? w.a1 : w.a0;
  return {
    a0: w.mid - w.half,
    a1: w.mid + w.half,
    fade: 1.6,
    c0: m.mid,
    c1: outward,
    sag: Math.min(most, sag * Math.abs(outward - m.mid)),
  };
}

function footprints(shape: Shape): number[][] {
  const out: number[][] = [];
  for (const m of massesOf(shape)) {
    const r = m.levels[0]!;
    // z runs against v: the front edge comes first, so that the ring is counterclockwise.
    out.push([r.x0, -r.z1, r.x1, -r.z1, r.x1, -r.z0, r.x0, -r.z0]);
  }
  return out;
}

function masses(d: Draft): MassBox[] {
  const { drop, raised } = d.shape;
  const up = standing(d);
  return massesOf(d.shape).map((m) => {
    const r = up ? rectOf(m) : m.levels[0]!;
    const { kind } = m.levels[m.levels.length - 1]!;
    const brick = m.levels[0]!.kind === 'brick';
    // A fallen earthen house is only its floor; its stumps are in `outside`.
    const y1 = up ? m.eaves : d.pack.massive || raised ? 0.02 : m.levels[0]!.h * 0.4;
    return {
      x0: r.x0,
      x1: r.x1,
      z0: r.z0,
      z1: r.z1,
      y0: raised ? -UNDER : -drop,
      y1,
      ridge: m.ridge,
      top: up ? m.top : y1,
      wall: slotOf(kind),
      ...(brick ? { brick } : {}),
    };
  });
}
