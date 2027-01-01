/**
 * Where each faction's adventurers could begin, and the town where nobody fights: what the director
 * needs of the history to lay out a faction's home (P-031, package 1; P-027, section 6; D-033).
 *
 * A start is a village that is small, green, gentle and safe, with water near, land of its own people
 * round it for the first levels, and something great on the horizon (`docs/design.md`, section 8).
 * The history knows districts and not slopes, so what it gives is a short list with its reasons, and
 * the engine and the director look at the ground itself.
 */
import { clamp01, ramp } from '../maths';
import type { Faction, Sanctuary, StartCandidate } from '../record/types';
import { GAIN } from '../snapshot/ground';
import type { BiomeName } from '../snapshot/tables';
import { apartKm } from './spots';
import type { Sim } from './state';

export const START_TUNING = {
  /**
   * People in a village one could begin in: enough for a smithy, a shrine and an inn, which the engine
   * gives a place from 60, 70 and 90 people on, and few enough to know (D-1554, D-1457). From 100 it
   * is a village rather than a hamlet.
   */
  least: 100,
  most: 300,
  /** How many a faction gets to choose from, and how far they lie apart (km). */
  count: 3,
  apart: 40,
  /** Travel (km) to an enemy's land that is too near, and that is far enough: four zones and the borderland. */
  enemy: [50, 170],
  /** Land for the first five levels: its reach by travel (km), and the districts of it that are enough. */
  round: 45,
  room: 5,
  /** A landmark: how near and how far it lies (km), and how high it stands over the horizon (degrees). */
  near: 5,
  far: 45,
  stands: [0.5, 3.5],
  /** What a height without a name is worth as a landmark. */
  nameless: 0.6,
  /** Ground a townsman has in a town (m²), and the margin of a sanctuary (m). */
  each: 90,
  margin: 500,
} as const;

/** How homely a landscape is: most of all a temperate one, and jungle or an oasis can be (design, section 8). */
const HOMELY: Partial<Record<BiomeName, number>> = {
  'temperate forest': 1,
  'temperate grassland': 1,
  'temperate rainforest': 0.95,
  'moorland and heath': 0.9,
  shrubland: 0.85,
  savanna: 0.75,
  'tropical seasonal forest': 0.75,
  'alpine meadow': 0.75,
  'tropical rainforest': 0.65,
  'cloud forest': 0.65,
  taiga: 0.65,
  mangrove: 0.4,
  wetland: 0.4,
  tundra: 0.3,
};
const OASIS = 0.6;

/** The best villages for a start of a faction. `foes`: the regions of those hostile to it. */
export function startsOf(sim: Sim, faction: Faction, foes: readonly number[]): StartCandidate[] {
  const T = START_TUNING;
  const { land, ground } = sim;
  const r = land.s.regions;
  const own = new Set(faction.regions);
  const danger = foes.length > 0 ? ground.reach(foes) : null;
  const all: StartCandidate[] = [];
  for (const live of sim.settlements) {
    const { rec } = live;
    const i = rec.region;
    if (!own.has(i) || rec.id === faction.capital) continue;
    if (!(live.people >= T.least && live.people <= T.most)) continue;
    const t = r.temperature[i];
    const wet = clamp01(r.river[i] / 8 + 3 * r.lake[i]);
    const enemy = danger ? danger[i] : Infinity;
    const homely = land.isDry(i) ? OASIS * wet : (HOMELY[land.biome[i]] ?? 0.2);
    const { score: landmark, feature } = horizon(sim, i, rec.dir);
    const parts: StartCandidate['parts'] = {
      climate: ramp(t, -1, 7) * ramp(t, 29, 22) * homely,
      gentle: ramp(r.relief[i], 60, 12),
      water: live.site.river || r.lake[i] > 0.1 ? 1 : live.site.coast ? 0.8 : 0.6 * wet,
      room: 0,
      landmark,
      peace: ramp(enemy, T.enemy[0], T.enemy[1]),
      clean: ramp(sim.corruption[i], 0.35, 0.08),
    };
    all.push({
      settlement: rec.id,
      region: i,
      score: 0,
      parts,
      landmark: feature,
      enemy: enemy === Infinity ? -1 : Math.round(enemy),
    });
  }
  const room = new Map<number, number>();
  for (const c of all) {
    let x = room.get(c.region);
    if (x === undefined) {
      x = 0;
      ground.reach([c.region], T.round).forEach((cost, j) => {
        if (cost < Infinity && own.has(j) && sim.people[j] > 0)
          x! += ramp(sim.corruption[j], 0.35, 0.08);
      });
      room.set(c.region, (x = clamp01(x / T.room)));
    }
    c.parts.room = x;
    const { climate, gentle, water, landmark, peace, clean } = c.parts;
    // Nothing makes up for a war or a shard next door; the rest can make up for one another.
    const mean = 0.3 * climate + 0.2 * gentle + 0.15 * water + 0.15 * x + 0.2 * landmark;
    c.score = Math.round(1000 * peace * clean * mean) / 1000;
  }
  all.sort((a, b) => b.score - a.score || a.settlement - b.settlement);
  const out: StartCandidate[] = [];
  for (const c of all) {
    if (out.length === T.count) break;
    const { dir } = sim.settlements[c.settlement].rec;
    const isNew = out.every(
      (o) => apartKm(sim.settlements[o.settlement].rec.dir, dir, land.s.source.radius) >= T.apart,
    );
    if (isNew) out.push(c);
  }
  return out;
}

/**
 * The greatest thing on the horizon of a place: a peak or a wonder with a name, else high land. How far
 * it stands over the horizon is an estimate, for the finished ground is some six times as high as the
 * snapshot's (`GAIN`), and this planet is small enough to hide a hill at 40 km.
 */
function horizon(
  sim: Sim,
  region: number,
  dir: [number, number, number],
): { score: number; feature: number } {
  const T = START_TUNING;
  const { s } = sim.land;
  const { radius } = s.source;
  const high = (i: number, height: number): number =>
    height * (GAIN[s.regions.province[i]] ?? GAIN[0]);
  const eye = high(region, s.regions.height[region]);
  const rises = (at: [number, number, number], top: number): number => {
    const km = apartKm(dir, at, radius);
    if (km < T.near || km > T.far) return 0;
    const m = km * 1000;
    const degrees = ((top - eye - (m * m) / (2 * radius)) / m) * 57.3;
    return ramp(degrees, T.stands[0], T.stands[1]);
  };
  let best = { score: 0, feature: -1 };
  for (const f of s.features) {
    if (f.kind !== 'peak' && f.kind !== 'wonder') continue;
    const at = f.regions.find((i) => i >= 0);
    if (at === undefined) continue;
    const score =
      f.kind === 'wonder'
        ? Math.max(0.6 * ramp(apartKm(dir, f.dir, radius), 25, 8), rises(f.dir, high(at, f.height)))
        : rises(f.dir, high(at, f.height));
    if (score > best.score) best = { score, feature: f.id };
  }
  for (let j = 0; j < sim.land.count; j++) {
    const score = T.nameless * rises(sim.land.dir(j), high(j, s.regions.top[j]));
    if (score > best.score) best = { score, feature: -1 };
  }
  return best;
}

/** The faction's capital, as the town where nobody fights. */
export function sanctuaryOf(sim: Sim, faction: Faction): Sanctuary | null {
  const T = START_TUNING;
  if (faction.capital < 0) return null;
  const { rec, people } = sim.settlements[faction.capital];
  const faith = faction.faith >= 0 ? sim.faiths[faction.faith].rec : null;
  const lord = sim.owner[rec.region];
  const because =
    faith?.holySite === rec.region
      ? `the {faith/${faith.id}} has its holy place there`
      : faction.shards.concat(faction.shard).some((k) => sim.shards[k].rec.region === rec.region)
        ? `{shard/${faction.shards.concat(faction.shard).find((k) => sim.shards[k].rec.region === rec.region)!}} lies there`
        : lord >= 0 && sim.realms[lord].capital === rec.id
          ? `{realm/${lord}} is ruled from it, the first of their realms`
          : 'it is the greatest of their towns';
  return {
    settlement: rec.id,
    radius: Math.round(Math.sqrt((people * T.each) / Math.PI) + T.margin),
    because,
  };
}
