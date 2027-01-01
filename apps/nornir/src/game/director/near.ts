/** Points on the globe by place: finds those near a direction, across every seam of the cube. */

/** The chord between two unit directions times the radius: a length, true to a part in 10⁴ under 40 km. */
export const span = (
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number => {
  const x = ax - bx;
  const y = ay - by;
  const z = az - bz;
  return Math.sqrt(x * x + y * y + z * z);
};

export class Near {
  /** Unit directions, xyz interleaved. */
  readonly xyz: number[] = [];
  private readonly boxes = new Map<number, number[]>();
  private readonly side: number;

  /** `cell`: the length (m) of a box's edge; searches are quickest when it is about their reach. */
  constructor(
    cell: number,
    private readonly radius: number,
  ) {
    this.side = cell / radius;
  }

  get count(): number {
    return this.xyz.length / 3;
  }

  private box(x: number, y: number, z: number): number {
    return ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);
  }

  add(x: number, y: number, z: number): number {
    const id = this.count;
    this.xyz.push(x, y, z);
    const s = this.side;
    const key = this.box(Math.floor(x / s), Math.floor(y / s), Math.floor(z / s));
    const list = this.boxes.get(key);
    if (list) list.push(id);
    else this.boxes.set(key, [id]);
    return id;
  }

  /** Every point within `reach` (m), in no order that means anything but the same for the same points. */
  each(
    x: number,
    y: number,
    z: number,
    reach: number,
    found: (id: number, distance: number) => void,
  ): void {
    const s = this.side;
    const k = Math.ceil(reach / this.radius / s);
    const bx = Math.floor(x / s);
    const by = Math.floor(y / s);
    const bz = Math.floor(z / s);
    const p = this.xyz;
    for (let i = bx - k; i <= bx + k; i++)
      for (let j = by - k; j <= by + k; j++)
        for (let l = bz - k; l <= bz + k; l++)
          for (const id of this.boxes.get(this.box(i, j, l)) ?? []) {
            const d = span(x, y, z, p[3 * id]!, p[3 * id + 1]!, p[3 * id + 2]!) * this.radius;
            if (d <= reach) found(id, d);
          }
  }

  /** The nearest point within `reach`, the first added on a tie; −1 for none. */
  nearest(x: number, y: number, z: number, reach: number): { id: number; distance: number } {
    const best = { id: -1, distance: Infinity };
    const edge = this.side * this.radius;
    // Outward in shells of boxes: the first find bounds the rest.
    for (let r = edge; ; r *= 2) {
      const within = Math.min(r, reach);
      this.each(x, y, z, within, (id, d) => {
        if (d < best.distance || (d === best.distance && id < best.id)) {
          best.id = id;
          best.distance = d;
        }
      });
      if (best.id >= 0 || within === reach) return best;
    }
  }
}
