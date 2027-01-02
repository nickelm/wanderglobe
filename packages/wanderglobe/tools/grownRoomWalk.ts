/**
 * Walks a body through an enterable house (P-065, WP-2.207): in at the door, up the stair to the
 * gallery and down where it has one, out, then from the door to every place on the floor. Throws where it is stopped.
 */
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import { inBlock, ObstacleField, solidBox, type Solid } from '../src/world/query';
import type { HouseBuild } from '../src/world/settlements/grown/composeTypes';
import { roomWays } from '../src/world/settlements/grown/places';
import { buildSolids, houseSolids } from '../src/world/settlements/grown/solids';
import type { House, HouseType, PlaceKind } from '../src/world/settlements/grown/types';

/** A body as Nornir's: 1.8 m high, 0.35 m round, climbing steps of 0.35 m. */
const SPEC = {
  height: 1.8,
  radius: 0.35,
  footprint: 0.12,
  step: 0.35,
  stepDown: 0.3,
  climb: (40 * Math.PI) / 180,
  probe: 0.3,
  stand: (46 * Math.PI) / 180,
  gravity: 24,
};

const R = 1e6;
const c = new Vec3d(0.3, 0.4, 0.86).normalize();
const { east, north: up } = localFrame(c);
const dir = (x: number, y: number) =>
  c
    .clone()
    .addScaled(east, x / R)
    .addScaled(up, y / R)
    .normalize();

const must = (ok: boolean, why: string): void => {
  if (!ok) throw new Error(why);
};

/** Walks through `b`, the build of `house`, by a man or a body of another size; the kinds of place reached. */
export function walkRoom(
  house: House,
  b: HouseBuild,
  size: { height: number; radius: number } = SPEC,
): Set<PlaceKind> {
  const inside = b.interior!;
  const door = b.doors.find((q) => q.open)!;
  must(door.width >= 1.9, `the door is ${door.width} m wide`);
  must(door.height >= 3.3, `the door is ${door.height} m high`);
  const list: Solid[] = houseSolids(house, b).map((s) => {
    const at = dir(s.x, s.y);
    const long = dir(s.x + Math.cos(s.angle), s.y + Math.sin(s.angle))
      .sub(at)
      .normalize();
    return solidBox(s.what, s.cls, at, long, s.halfLength, s.halfWidth, s.base, s.top);
  });
  const field = new ObstacleField({
    radius: R,
    sources: [
      {
        version: () => 1,
        build: (key, put) => {
          const mine = inBlock(key);
          for (const s of list) if (mine(s.at)) put(s);
          return true;
        },
      },
    ],
  });
  // The build frame's x and z on the plan.
  const [cos, sin] = [Math.cos(house.angle), Math.sin(house.angle)];
  const spot = (x: number, z: number) =>
    dir(house.x + cos * x + sin * z, house.y + sin * x - cos * z);
  const ground = { height: () => house.frontZ! };
  const body = new KinematicBody(R, ground, { ...SPEC, ...size });
  body.obstacles = field;
  field.follow(body);
  // Beyond its steps, and the court of a house that has one.
  const front = Math.max(door.at[2] + 7, ...b.outside.map((s) => s.z + s.halfZ + 1.2));
  body.place(spot(door.at[0], front));
  field.settle();
  const trail: string[] = [];
  const go = (what: string, x: number, z: number, y: number, slack = 0.35) => {
    const to = spot(x, z);
    let contact = '';
    for (let i = 0; i < 900; i++) {
      const way = to.clone().sub(body.spot);
      const long = way.length() * R;
      if (long < 0.05) break;
      const step = body.step(way.scale(Math.min(1, 0.045 / long) * R), 1 / 60);
      if (step.contact) contact = step.contact.what;
    }
    const left = to.distanceTo(body.spot) * R;
    const h = body.height - house.floorZ;
    trail.push(`${what}: ${left.toFixed(2)} m short at ${h.toFixed(2)} m (${contact})`);
    must(left < 0.1, trail.join('\n'));
    must(Math.abs(h - y) < slack, trail.join('\n'));
  };
  // What stands in the middle of the court before the door, as a basin does, is walked round.
  const amid = b.outside.filter(
    (s) => s.cls !== 'floor' && s.z > door.at[2] && s.z < front && Math.abs(s.x - door.at[0]) < 0.1,
  );
  const inWay = amid.filter((s) => s.top > SPEC.step);
  const round = (way: 1 | -1): void => {
    if (!inWay.length) return;
    const reach = Math.max(...inWay.map((s) => Math.hypot(s.halfX, s.halfZ))) + size.radius + 0.2;
    for (const [x, z] of [
      [0, 1],
      [0.75, 0.75],
      [1, 0],
      [0.75, -0.75],
      [0, -1],
    ] as const)
      go('round the basin', door.at[0] + x * reach, inWay[0]!.z + way * z * reach, 0);
  };
  const { rooms, spots } = inside;
  const stairs = inside.solids.filter((s) => s.what === 'stair');
  const wide = size.radius - SPEC.radius;
  if (stairs.length) climb();
  else {
    round(1);
    go('threshold', door.at[0], door.at[2] - 1, 0);
    round(-1);
  }
  go('out', door.at[0], front, house.frontZ! - house.floorZ, 0.1);
  // Every place on the floor is walked to along its way, and back from the door.
  const ways = roomWays(
    // A broad body also goes round the open door's leaf.
    wide > 0
      ? [...inside.solids, ...buildSolids(b).filter((s) => s.what === 'door')]
      : inside.solids,
    spots,
    rooms[0]!,
    size === SPEC ? undefined : size.radius + 0.03,
  );
  const kinds = new Set(ways.places.map((q) => q.kind));
  const needs: Partial<Record<HouseType, PlaceKind[]>> = {
    inn: ['bar', 'kitchen'],
    guildhall: ['high seat', 'sparring floor', 'racks', 'notice board', 'kitchen'],
    temple: ['healer'],
  };
  for (const kind of needs[house.type]!) must(kinds.has(kind), `no way to the ${kind}`);
  for (const q of ways.places) {
    body.place(spot(ways.entry[0], ways.entry[2]), house.floorZ + 0.05);
    for (const [x, y, z] of q.way) go(q.kind, x, z, y);
  }
  if (house.type === 'guildhall') {
    const step = ways.places.find((q) => q.kind === 'high seat')!;
    const [x, , z] = step.way[step.way.length - 1]!;
    body.place(spot(x, z), house.floorZ + 0.05);
    const seat = step.keeper!.at;
    const side = Math.sign(seat[0] - x);
    go('on to the dais', seat[0] - side * 1.1, z, 0.3);
  }
  // The walls hold: a body that runs at the side wall stays inside.
  body.place(spot(door.at[0], door.at[2] - 2), house.floorZ + 0.1);
  for (let i = 0; i < 400; i++)
    body.step(spot(0, -40).sub(body.spot).normalize().scale(0.06), 1 / 60);
  const p = body.spot.clone().sub(dir(house.x, house.y));
  const v = Math.abs(p.dot(up) * R * cos - p.dot(east) * R * sin);
  must(v < house.halfWidth, 'the wall let the body out');
  return kinds;

  /** In at the door, up to the gallery, down again and back to the door. */
  function climb(): void {
    const foot = stairs[0]!;
    const top = stairs[stairs.length - 1]!;
    const landing = spots.find((s) => s.what === 'landing')!;
    const before = Math.sign(foot.x - top.x) * (0.75 + 0.35 * wide);
    /** Beside the lowest treads, clear of the hearth. */
    const beside = foot.x + (wide > 0 ? -Math.sign(before) * 0.45 : before);
    go('threshold', door.at[0], door.at[2] - 1, 0);
    go('to the stair', beside, foot.z + 1.4 + 0.95 * wide, 0);
    go('the foot', foot.x + before, foot.z, 0);
    go('the head', top.x - before * 0.9, top.z, landing.at[1]);
    go('the landing', landing.at[0], landing.at[2], landing.at[1]);
    must(landing.at[1] > 2.8, 'the gallery is low');
    // A jump under the ceiling: no head in the roof.
    must(rooms[0]!.max[1] - landing.at[1] >= 3.3, 'the gallery has no headroom');
    go('back', top.x - before * 0.9, top.z, landing.at[1]);
    go('down', foot.x + before, foot.z, 0);
    go('to the hall', beside, foot.z + 1.4 + 0.95 * wide, 0);
    go('to the door', door.at[0], door.at[2] - 1, 0);
  }
}
