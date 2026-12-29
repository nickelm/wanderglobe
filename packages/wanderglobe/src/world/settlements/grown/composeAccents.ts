/**
 * The color on an earthen house (WP-2.225): a painted surround at its door, a band under its roof,
 * painted lattices, a rug over its parapet, each the likelier the richer the house; and the
 * guild's portal and banners on its hall, whose red no other house wears. Shell parts all, which
 * the cells merge, so they cost no draw. Drawn from a stream of its own.
 */
import { baysOf, facing, onRun, type Draft } from './composeDraft';
import { partSolids } from './composeFeatures';
import { free, standing, type MainDoor, type Walls } from './composeWalls';
import { rotate } from './warp';

/** Lengths (m) and shares, for look alone. */
const ACCENT = {
  /** The band's foot under the wall's head, and its height. */
  band: [0.8, 0.28],
  /** Half of what a door's surround and a rug take of a wall. */
  door: 0.95,
  rug: 0.6,
} as const;

/** The guild's portal and banners at the hall's way in. */
function guild(d: Draft, w: Walls, front: MainDoor): void {
  const r = d.rng.fork('guild');
  const k = d.onWall('guild-portal', front.piece.run, front.s, front.piece.level.y0, {}, r);
  partSolids(d, k, 'portal');
  const { size } = d.part('guild-banner').info;
  for (const p of w.pieces) {
    if (p.run.side !== 'front' || p.blank || p.inner || p.run.length < 1.5) continue;
    const high = Math.min(1, (p.level.h - 0.1) / size[1]);
    const half = (size[0] / 2) * high;
    const n = Math.max(1, Math.floor(p.run.length / 3.4));
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) * p.run.length) / n;
      if (p === front.piece && Math.abs(s - front.s) < 2.3) continue;
      if (!free(p, s - half, s + half)) continue;
      const y = p.level.y0 + p.level.h - size[1] * high;
      d.put('guild-banner', onRun(p.run, s, y), facing(p.run.out), [high, high, high], r);
    }
  }
}

/**
 * A timber hall's banners (WP-2.235): one on each side of its door, before the windows take their
 * places, and more along the front where a stretch of it stays free.
 */
export function hallBanners(d: Draft, w: Walls): void {
  if (d.pack.massive || !d.rule.extras.includes('guild') || !w.door) return;
  if (!standing(d) || d.house.state === 'abandoned' || !d.part('guild-banner').real) return;
  const r = d.rng.fork('guild');
  const { size } = d.part('guild-banner').info;
  const { piece: p, s: door, width } = w.door;
  const high = Math.min(1, (p.level.h - 0.25) / size[1]);
  const half = (size[0] / 2) * high + 0.1;
  const y = p.level.y0 + p.level.h - 0.1 - size[1] * high;
  const near = width / 2 + half + 0.5;
  for (const s of [door - near, door + near, door - near - 6.4, door + near + 6.4]) {
    if (!free(p, s - half, s + half)) continue;
    p.taken.push([s - half, s + half]);
    d.put('guild-banner', onRun(p.run, s, y), facing(p.run.out), [high, high, high], r);
  }
}

/** Everything painted or hung on a house that stands and is lived in. */
export function composeAccents(d: Draft, w: Walls, front: MainDoor | null): void {
  if (!d.pack.massive || !standing(d) || d.house.state === 'abandoned') return;
  if (!d.part('door-surround').real) return;
  const r = d.rng.fork('accents');
  const { wealth } = d.house;
  const [door, band, rug, lattice] = [r.nextFloat(), r.nextFloat(), r.nextFloat(), r.nextFloat()];
  const service = d.rule.extras.includes('sign') || d.rule.extras.includes('shop front');
  if (d.rule.extras.includes('guild') && front) guild(d, w, front);
  // A plain door on the street; a great one has its raised frame, a gate its crown.
  if (w.door && !w.door.piece.inner && d.rule.door === 'door-mud-bay')
    if (door < 0.15 + 0.75 * wealth + (service ? 0.3 : 0)) {
      const { piece, s } = w.door;
      d.onWall('door-surround', piece.run, s, piece.level.y0, { off: 0.02 }, r);
    }
  if (band < 1.1 * wealth - 0.45 + (service ? 0.2 : 0))
    for (const p of w.pieces) {
      if (p.run.side !== 'front' || p.inner || p.blank || p.level.h < 2.7) continue;
      const at = w.door?.piece === p ? w.door.s : -9;
      const spans: [number, number][] =
        at < 0
          ? [[0, p.run.length]]
          : [
              [0, at - ACCENT.door],
              [at + ACCENT.door, p.run.length],
            ];
      for (const [a, b] of spans)
        if (b - a > 0.5)
          for (const bay of baysOf(b - a, d.bay, false))
            d.onWall(
              'wall-band',
              p.run,
              a + bay.at,
              p.level.y0 + p.level.h - ACCENT.band[0],
              { width: bay.width, height: ACCENT.band[1], off: 0.01 },
              r,
            );
    }
  if (lattice < 0.2 + 0.6 * wealth)
    for (const p of d.parts)
      if (p.part.endsWith('window-bay')) p.tint = { ...p.tint, board: d.colors.paint };
  if (rug < 0.75 * wealth - 0.12) {
    // Over the parapet to the street, where a bay of it is wide enough.
    const over = d.parts.filter(
      (p) => p.part === 'parapet-mud-bay' && p.scale[0] > 0.6 && rotate(p.turn, [0, 0, 1])[2] > 0.9,
    );
    const many = Math.min(over.length, 1 + r.int(2));
    for (let i = 0; i < many; i++) {
      const p = over.splice(r.int(over.length), 1)[0]!;
      const y = p.at[1] + p.scale[1] * d.part(p.part).info.size[1] - 0.03;
      const wide = r.range(0.8, 1.15);
      d.put('rug-parapet', [p.at[0], y, p.at[2]], p.turn, [wide, r.range(0.75, 1.1), 1], r);
    }
  }
}
