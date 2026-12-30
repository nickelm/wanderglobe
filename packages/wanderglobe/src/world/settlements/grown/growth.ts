/**
 * The eras (P-065): in each, the place takes up as many fronts as its people need, the nearest
 * to the heart first. Fronts along the streets there are go first; when the next one lies farther
 * than a new lane would, a lane opens. Main roads carry people farther for the same walk, so a
 * young place strings out along them and an old one fills in behind.
 */
import { openLane } from './lanes';
import { layLots, partLot } from './lots';
import { farmsteads, plotRule, quarterAt, TOWNLY } from './town';
import type { Town } from './town';
import { beside } from './lots';
import { web } from './streets';

/** Fronts taken up by now that a household can live on. */
export function housed(t: Town): number {
  // Among farmsteads the lots on the shore have boathouses.
  const boats = farmsteads(t) !== null;
  let n = 0;
  for (const l of t.lots) if (!l.gone && l.use === 'house' && !(boats && l.kind === 'harbor')) n++;
  return n;
}

/** Houses for so many people: larger places pack more of them under a roof. */
export function housesFor(t: Town, people: number): number {
  const household = farmsteads(t)?.household ?? t.pack.layout.household;
  const crowd = 1 + 0.36 * Math.min(1, Math.max(0, (people - 400) / 2400));
  return Math.max(people < 16 ? 3 : 4, Math.round(people / (household * crowd)));
}

/** Takes up `want` more fronts; returns how many it found. */
export function settle(t: Town, want: number): number {
  let got = 0;
  if (want <= 0) return 0;
  got += partOld(t, Math.ceil(want * 0.45));
  const small = t.people < 420;
  const wait = web(t)?.wait ?? farmsteads(t)?.wait ?? (small ? 80 : 16);
  const step = 22;
  const most = 3.2 * t.ground.radius + 200;
  for (let limit = 30; limit < most && got < want; limit += step) {
    got += fill(t, limit, want - got);
    while (got < want) {
      const w = openLane(t, limit - wait);
      if (!w) break;
      got += fill(t, limit, want - got);
    }
  }
  // No land left: heirs share their fathers' ground, the widest near the heart first.
  if (got < want) got += share(t, want - got);
  return got;
}

/** The boathouses of a village of farmsteads, on the shore before anyone else builds there. */
export function boathouses(t: Town): void {
  let want = 1 + Math.floor(Math.sqrt(t.peak) / 5);
  for (const w of t.net.ways)
    if (w.kind === 'quay')
      for (const side of [0, 1] as const) want -= layLots(t, w, side, Infinity, want);
}

/** Parts wide lots into home plots; at most `want` new ones. */
function share(t: Town, want: number): number {
  let got = 0;
  const wide = t.lots.filter((l) => !l.gone && l.use === 'house' && l.kind !== 'homes');
  wide.sort((a, b) => a.net - b.net || a.index - b.index);
  const least = 2.05 * plotRule(t, 'homes').frontage[0];
  for (const l of wide) {
    if (got >= want) break;
    if (l.a1 - l.a0 >= least) got += partLot(t, l, 'homes');
  }
  return got;
}

/** Takes up fronts on every street as far as `limit`. */
function fill(t: Town, limit: number, want: number): number {
  let got = 0;
  for (const w of t.net.ways) {
    for (const side of [0, 1] as const) {
      if (got >= want) return got;
      got += layLots(t, w, side, limit, want - got);
    }
  }
  return got;
}

/** Old wide lots whose quarter has become a town's are parted; at most `most` new ones. */
function partOld(t: Town, most: number): number {
  if (t.people < TOWNLY) return 0;
  let got = 0;
  const n = t.lots.length;
  const old = t.lots.slice(0, n).filter((l) => !l.gone && l.use === 'house' && l.era < t.era);
  old.sort((a, b) => a.net - b.net || a.index - b.index);
  for (const l of old) {
    if (got >= most) break;
    const w = t.net.ways[l.way]!;
    const at = beside(w, w.sides[l.side].way, 0.5 * (l.a0 + l.a1), w.halfWidth + 4);
    const kind = quarterAt(t, w, at[0], at[1], l.net);
    if (kind === l.kind) continue;
    got += partLot(t, l, kind);
  }
  return got;
}
