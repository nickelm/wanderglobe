/**
 * What stands in the land that somebody may live at (WP-3.43, `game/director/lairs.ts`): the great mossy
 * boulders and the fallen giants of the forest as the engine placed them, and the ruins, farms and graves
 * of the past once their sites are laid.
 */
import {
  directionToCubeFace,
  tileForDirection,
  tileKeyString,
  Vec3d,
} from '@nickelm/wanderglobe/core';
import type { TileKey } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import type { Landmark } from '../../game/director';
import type { Base } from '../../history/record/types';
import type { Remain, RemainKind, RemainsField } from '../../history/writer/remains';

/** How the engine has the forest's floor: chunks of a tile, and of each item its place and its frame. */
export const FLOOR = { level: 9, split: 8, floats: 19, up: 6, scale: 9, angle: 10 } as const;

/** A landmark of the forest's floor: how far it reaches and where its middle is along its own x, both of its size (m). */
const FLOOR_MARKS = {
  'floor-erratic': { kind: 'boulder', radius: 2.3, middle: 0 },
  // The torn-up root plate, at the foot of the trunk.
  'floor-giant-fir': { kind: 'giant', radius: 2.5, middle: -9.3 },
  'floor-giant-broad': { kind: 'giant', radius: 2.5, middle: -7.3 },
} as const;
type FloorMark = keyof typeof FLOOR_MARKS;

/** In which of the remains the dead may still be; nobody lived at a well or a circle of stones. */
const REMAIN_MARKS: Partial<Record<RemainKind, Landmark['kind']>> = {
  farm: 'ruin',
  gable: 'ruin',
  'burnt hall': 'ruin',
  watchtower: 'ruin',
  fort: 'ruin',
  longhouse: 'ruin',
  'ring fort': 'ruin',
  shrine: 'ruin',
  'stone ship': 'grave',
  'passage grave': 'grave',
};

interface Floor {
  placed(
    tile: TileKey,
    i: number,
    j: number,
  ): { readonly origin: Readonly<Vec3d>; readonly lists: FloorLists } | null;
}
interface FloorLists {
  get(kind: FloorMark): Float32Array | undefined;
}
interface Sites {
  answer(key: string): { dir: readonly [number, number, number]; radius: number } | string | null;
}
interface Past {
  key: string;
  kind: Landmark['kind'];
  base: Base | null;
  seat: Vec3d;
}

const Y = new Vec3d(0.0001, 1, 0.0002);

export class Standing {
  private field: Pick<RemainsField, 'remains'> | null = null;
  private ruins: readonly Past[] = [];
  private readonly chunks = new WeakMap<object, readonly Landmark[]>();

  constructor(
    private readonly floor: Floor,
    private readonly sites: Sites,
    private readonly radius: number,
  ) {}

  /** What the past left in a world just opened. */
  set(field: Pick<RemainsField, 'remains'>, ruins: readonly Past[]): void {
    this.field = field;
    this.ruins = ruins;
  }

  clear(): void {
    this.field = null;
    this.ruins = [];
  }

  /** What is known to stand within `reach` m of a place; more comes as the ground is filled. */
  *near(at: Readonly<Vec3d>, reach: number): Generator<Landmark> {
    const { radius, field } = this;
    const within = (m: { readonly at: Readonly<Vec3d> }): boolean =>
      m.at.distanceTo(at) * radius <= reach;
    for (const m of this.onFloor(at, reach)) if (within(m)) yield m;
    const past = (x: Past): Landmark | null => {
      const laid = this.sites.answer(x.key);
      if (!laid || typeof laid === 'string') return null;
      return { ...x, at: new Vec3d(...laid.dir), radius: laid.radius };
    };
    const kindOf = (x: Remain) => REMAIN_MARKS[x.kind];
    // A site may have moved from its seat for better ground.
    for (const x of field?.remains(at, reach + 120) ?? []) {
      const kind = kindOf(x);
      const mark = kind && past({ key: x.key, kind, base: x.base, seat: x.seat });
      if (mark && within(mark)) yield mark;
    }
    for (const x of this.ruins) {
      if (x.seat.distanceTo(at) * radius > reach + 2_000) continue;
      const mark = past(x);
      if (mark && within(mark)) yield mark;
    }
  }

  private *onFloor(at: Readonly<Vec3d>, reach: number): Generator<Landmark> {
    const { level, split } = FLOOR;
    const size = (Math.PI * this.radius) / 2 / 2 ** level / split;
    // The chunks are smaller toward the corners of the cube.
    const step = 0.6 * size;
    const n = Math.ceil(reach / step);
    const seen = new Set<string>();
    const middle = new Vec3d(at.x, at.y, at.z);
    for (let b = -n; b <= n; b++)
      for (let a = -n; a <= n; a++) {
        const d = offsetPoint(middle, 0, a * step, b * step, this.radius);
        const tile = tileForDirection(d, level);
        const { u, v } = directionToCubeFace(d);
        const inTile = (x: number, t: number): number =>
          Math.min(split - 1, Math.max(0, Math.floor((x * 2 ** level - t) * split)));
        const [i, j] = [inTile(u, tile.x), inTile(v, tile.y)];
        const key = `${tileKeyString(tile)}/${i}/${j}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const placed = this.floor.placed(tile, i, j);
        if (!placed) continue;
        let marks = this.chunks.get(placed);
        if (!marks) this.chunks.set(placed, (marks = [...marksIn(key, placed)]));
        yield* marks;
      }
  }
}

/** The landmarks among a chunk's items. Their keys are their places in it, whatever else is placed or cleared. */
function* marksIn(
  chunk: string,
  { origin, lists }: { readonly origin: Readonly<Vec3d>; readonly lists: FloorLists },
): Generator<Landmark> {
  for (const model of Object.keys(FLOOR_MARKS) as FloorMark[]) {
    const { kind, radius, middle } = FLOOR_MARKS[model];
    const d = lists.get(model);
    if (!d) continue;
    for (let o = 0; o + FLOOR.floats <= d.length; o += FLOOR.floats) {
      const base = [d[o]!, d[o + 1]!, d[o + 2]!] as const;
      const up = new Vec3d(d[o + FLOOR.up]!, d[o + FLOOR.up + 1]!, d[o + FLOOR.up + 2]!);
      const scale = d[o + FLOOR.scale]!;
      const turn = d[o + FLOOR.angle]!;
      const t0 = up.clone().cross(Y).normalize();
      const t1 = up.clone().cross(t0);
      const at = new Vec3d(origin.x + base[0], origin.y + base[1], origin.z + base[2])
        .addScaled(t0, Math.cos(turn) * middle * scale)
        .addScaled(t1, Math.sin(turn) * middle * scale)
        .normalize();
      const key = `${chunk}:${base.map((x) => Math.round(x)).join(',')}`;
      yield { key, kind, at, radius: radius * scale };
    }
  }
}
