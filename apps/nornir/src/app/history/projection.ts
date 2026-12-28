/**
 * The map's projection: Lambert's azimuthal equal-area, turned so that any point of the globe can
 * stand in the middle, north up. A square centimeter is the same ground everywhere, so the size of
 * a realm on the map is its size; what gives way toward the rim is shape.
 */

/** Unit vector, +Y through the north pole (the engine's world axes). */
export type Dir = [x: number, y: number, z: number];

const RAD = Math.PI / 180;

export function dirOf(latDeg: number, lonDeg: number): Dir {
  const lat = latDeg * RAD;
  const lon = lonDeg * RAD;
  return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
}

/** Latitude and longitude in degrees. */
export function latLonOf(d: ArrayLike<number>): [lat: number, lon: number] {
  const r = Math.hypot(d[0], d[1], d[2]);
  return [Math.asin(Math.max(-1, Math.min(1, d[1] / r))) / RAD, Math.atan2(d[0], d[2]) / RAD];
}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Dir => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function unit(a: Dir): Dir {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** The latitude the center may reach: at a pole itself, north is no direction. */
const MAX_LAT = 88;

/** A view of the globe: its center, and pixels per planet radius. The whole globe is a disc of 2. */
export class Projection {
  /** Center, east and north there. */
  readonly c: Dir;
  readonly e: Dir;
  readonly n: Dir;

  constructor(
    readonly lat: number,
    readonly lon: number,
    /** Pixels per planet radius at the center. */
    readonly scale: number,
    readonly width: number,
    readonly height: number,
  ) {
    this.c = dirOf(lat, lon);
    this.e = unit(cross([0, 1, 0], this.c));
    this.n = cross(this.c, this.e);
  }

  static at(c: ArrayLike<number>, scale: number, width: number, height: number): Projection {
    const [lat, lon] = latLonOf(c);
    const kept = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    return new Projection(kept, lon, scale, width, height);
  }

  /** Pixel of a direction; false within a degree of the point opposite the center. */
  project(x: number, y: number, z: number, out: [number, number]): boolean {
    const { c, e, n } = this;
    const cos = x * c[0] + y * c[1] + z * c[2];
    if (cos < -0.99985) return false;
    const k = Math.sqrt(2 / (1 + cos)) * this.scale;
    out[0] = this.width / 2 + k * (x * e[0] + y * e[1] + z * e[2]);
    out[1] = this.height / 2 - k * (x * n[0] + y * n[1] + z * n[2]);
    return true;
  }

  /** Direction under a pixel; false outside the globe. */
  invert(px: number, py: number, out: Dir): boolean {
    const { c, e, n } = this;
    const x = (px - this.width / 2) / this.scale;
    const y = (this.height / 2 - py) / this.scale;
    const r2 = x * x + y * y;
    if (r2 > 4) return false;
    const cos = 1 - r2 / 2;
    const k = Math.sqrt(1 - r2 / 4);
    for (let i = 0; i < 3; i++) out[i] = cos * c[i] + k * (x * e[i] + y * n[i]);
    return true;
  }

  /** The view turned until `d` lies under a pixel: dragging, and zooming about the pointer. */
  holding(d: ArrayLike<number>, px: number, py: number, scale = this.scale): Projection {
    // Inside the disc's edge, where the globe still turns with the pointer.
    const dx = px - this.width / 2;
    const dy = py - this.height / 2;
    const reach = Math.min(1, (1.9 * scale) / Math.max(1e-9, Math.hypot(dx, dy)));
    const qx = this.width / 2 + dx * reach;
    const qy = this.height / 2 + dy * reach;
    let view = Projection.at(this.c, scale, this.width, this.height);
    const under: Dir = [0, 0, 0];
    for (let k = 0; k < 6; k++) {
      view.invert(qx, qy, under);
      const axis = cross(under, d);
      const sin = Math.hypot(axis[0], axis[1], axis[2]);
      if (sin < 1e-9) break;
      const a: Dir = [axis[0] / sin, axis[1] / sin, axis[2] / sin];
      const cos = dot(under, d);
      // Rodrigues' rotation of the center by the turn that takes one point to the other.
      const c = view.c;
      const w = cross(a, c);
      const l = dot(a, c) * (1 - cos);
      view = Projection.at(
        [0, 1, 2].map((i) => c[i] * cos + w[i] * sin + a[i] * l),
        scale,
        this.width,
        this.height,
      );
    }
    return view;
  }

  resized(width: number, height: number): Projection {
    return new Projection(this.lat, this.lon, this.scale, width, height);
  }
}

/**
 * The center from which the land is least drawn out of shape. The projection stretches by
 * sec(d/2) across the radius at angle d from the center, so this is the least sum of its square
 * over the land.
 */
export function bestCenter(dirs: ArrayLike<number>, areas: ArrayLike<number>): Dir {
  const cost = (c: Dir): number => {
    let sum = 0;
    for (let i = 0; i < areas.length; i++) {
      const cos = dirs[3 * i] * c[0] + dirs[3 * i + 1] * c[1] + dirs[3 * i + 2] * c[2];
      sum += areas[i] / Math.max(1e-4, 1 + cos);
    }
    return sum;
  };
  let best: Dir = [0, 0, 1];
  let least = Infinity;
  // A spiral over the sphere, one candidate every few degrees.
  const count = 900;
  for (let k = 0; k < count; k++) {
    const y = 1 - (2 * (k + 0.5)) / count;
    const az = k * 2.399963229728653;
    const s = Math.sqrt(1 - y * y);
    const c: Dir = [s * Math.cos(az), y, s * Math.sin(az)];
    const at = cost(c);
    if (at < least) [least, best] = [at, c];
  }
  return best;
}
