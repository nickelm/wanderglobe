/**
 * Unit directions in cubic buckets of a fixed size, for the neighbors of a point
 * within a small angle: the settlements' spacing and the hamlets' roads.
 */
export class PointIndex {
  private readonly map = new Map<number, number[]>();
  /** Points added, xyz interleaved, in id order. */
  readonly xyz: number[] = [];

  /** `cell`: bucket size (rad, at least 1e-3); queries reach at most one bucket. */
  constructor(private readonly cell: number) {
    if (!(cell >= 1e-3))
      throw new RangeError(`PointIndex needs buckets of at least 1e-3 rad, got ${cell}`);
  }

  get size(): number {
    return this.xyz.length / 3;
  }

  private key(i: number, j: number, k: number): number {
    // Unit directions: |i|, |j|, |k| ≤ 1 / cell + 1 ≤ 1001, inside ±2048 per axis.
    const B = 2048;
    return ((i + B) * 2 * B + (j + B)) * 2 * B + (k + B);
  }

  /** Adds a point; returns its id. */
  add(x: number, y: number, z: number): number {
    const id = this.size;
    this.xyz.push(x, y, z);
    const c = this.cell;
    const k = this.key(Math.floor(x / c), Math.floor(y / c), Math.floor(z / c));
    const l = this.map.get(k);
    if (l) l.push(id);
    else this.map.set(k, [id]);
    return id;
  }

  /**
   * Calls `visit(id, chord²)` for every point whose chord to (x, y, z) is under `chord`
   * (at most the bucket size); stops early when `visit` returns true. Returns whether it
   * stopped.
   */
  near(
    x: number,
    y: number,
    z: number,
    chord: number,
    visit: (id: number, chord2: number) => boolean | void,
  ): boolean {
    const c = this.cell;
    const bi = Math.floor(x / c);
    const bj = Math.floor(y / c);
    const bk = Math.floor(z / c);
    const r2 = chord * chord;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (let dk = -1; dk <= 1; dk++) {
          const l = this.map.get(this.key(bi + di, bj + dj, bk + dk));
          if (!l) continue;
          for (const id of l) {
            const dx = x - this.xyz[id * 3]!;
            const dy = y - this.xyz[id * 3 + 1]!;
            const dz = z - this.xyz[id * 3 + 2]!;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < r2 && visit(id, d2) === true) return true;
          }
        }
    return false;
  }
}
