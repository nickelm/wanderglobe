/** Rivers and streams with a water plan's records, laid by hand (`PlannedRivers`). */
import { latLonToDirection } from '../src/core/coords';
import { TILE_TEXELS, tileSampleDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { ChannelType, EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';

const R = PLANET_RADIUS;
const F = RIVER_SEGMENT_FIELDS;
const X = EXTRA_FIELDS;

/** A curve of `n` segments eastward from (lat, lon), swinging `sway` m to either side. */
export function curve(lat: number, lon: number, n: number, step: number, sway: number): Vec3d[] {
  return Array.from({ length: n + 1 }, (_, i) =>
    latLonToDirection(
      lat * DEG + (sway / R) * Math.sin(i * 0.35),
      lon * DEG + (i * step) / R / Math.cos(lat * DEG),
    ),
  );
}

/** A water index of lines laid by hand; the streams are added when a tile first asks for them. */
export class PlannedByHand {
  segments = { data: new Float64Array(0), count: 0, fields: F };
  readonly source = {
    segments: { data: new Float64Array(0), count: 0, fields: F },
    extra: new Float32Array(0),
    forTile: (k: TileKey, margin: number) => {
      if (this.waiting) {
        const w = this.waiting;
        this.waiting = null;
        this.push(w, 4, ChannelType.Cascade | EX_FLAGS.stream, { whiteA: 1, whiteB: 1 });
      }
      return this.near(k, margin, this.source.segments.count);
    },
  };
  /** The stream waits for the first tile that asks; the drawn levels fall by `fall` m a segment. */
  constructor(
    private waiting: Vec3d[] | null = null,
    private readonly fall = 1,
  ) {}

  /** Adds a river of the width (m); `more` sets further words of `EX` along it. */
  river(
    line: Vec3d[],
    width: number,
    type: number = ChannelType.Meandering,
    more: Partial<Record<keyof typeof EX, number>> = {},
  ): this {
    this.push(line, width, type, more);
    this.segments = { ...this.source.segments };
    return this;
  }

  /** New arrays each time, as the pool's when it grows. */
  private push(
    line: Vec3d[],
    width: number,
    type: number,
    more: Partial<Record<keyof typeof EX, number>> = {},
  ): void {
    const from = this.source.segments.count;
    const count = from + line.length - 1;
    const data = new Float64Array(count * F);
    const extra = new Float32Array(count * X);
    data.set(this.source.segments.data);
    extra.set(this.source.extra);
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const s = from + i;
      const f = this.fall;
      data.set(
        [a.x, a.y, a.z, b.x, b.y, b.z, width, width, 50, 49, 50 - f * i, 50 - f * (i + 1)],
        s * F,
      );
      extra[s * X + EX.type] = type;
      extra[s * X + EX.silt] = 230.7;
      extra[s * X + EX.speed] = 1.5;
      extra[s * X + EX.phase] = 0.25;
      extra[s * X + EX.turnsA] = i;
      extra[s * X + EX.turnsB] = i + 1;
      extra[s * X + EX.depthA] = extra[s * X + EX.depthB] = 2;
      extra[s * X + EX.leftA] = extra[s * X + EX.leftB] = 1.5;
      extra[s * X + EX.rightA] = extra[s * X + EX.rightB] = 1.5;
      for (const [word, value] of Object.entries(more))
        extra[s * X + EX[word as keyof typeof EX]] = value;
    }
    this.source.segments = { data, count, fields: F };
    this.source.extra = extra;
  }

  forTile(k: TileKey, margin: number): number[] {
    return this.near(k, margin, this.segments.count);
  }

  /** Every segment within `margin` of the tile, and some beyond it. */
  private near(k: TileKey, margin: number, count: number): number[] {
    const out: number[] = [];
    const d = this.source.segments.data;
    const side = ((Math.PI / 2) * R) / 2 ** k.level;
    const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
    for (let s = 0; s < count; s++) {
      const o = s * F;
      const gap = Math.hypot(d[o]! - c.x, d[o + 1]! - c.y, d[o + 2]! - c.z) * R;
      if (gap < side + margin + 600) out.push(s);
    }
    return out;
  }
}
