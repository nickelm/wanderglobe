/**
 * Where the temples stand (WP-2.238): every settlement of a folder of recorded sites
 * (`tools/grownSites.preview.ts`, GROWN_SITES) whose pack builds one is grown with its temple and
 * without, and a line of JSON says where it stands, what it cost in houses, how far its stone foot
 * must reach, and whether a body comes to its healers. IDS a list, OUT the file the lines go to.
 */
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { buildHouse } from '../src/world/settlements/grown/packs';
import { defaultPast, growSettlement } from '../src/world/settlements/grown';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import { loadSite, sitePack } from './grownSites';
import { walkPlan } from './grownWalk';

const { IDS = '', OUT = '' } = process.env;

const without = (pack: StylePack): StylePack => ({
  ...pack,
  layout: {
    ...pack.layout,
    services: pack.layout.services.filter((s) => s.type !== 'temple'),
  },
});

it('measures the temples', () => {
  for (const id of IDS.split(',').map(Number)) {
    const s = loadSite(id);
    const pack = sitePack(s.input);
    const wants = pack?.layout.services.find((q) => q.type === 'temple');
    if (!pack || !wants || s.input.population < wants.from) continue;
    const past = defaultPast(s.input, s.patch, s.seed);
    const grow = (p: StylePack) => growSettlement(s.input, s.patch, s.seed, p, { past });
    const plan = grow(pack);
    const g = plan.grown;
    const k = g.houses.findIndex((h) => h.type === 'temple');
    const line: Record<string, unknown> = {
      id,
      name: plan.name,
      people: s.input.population,
      pack: pack.id,
      houses: g.houses.length,
      before: grow(without(pack)).grown.houses.length,
    };
    if (k >= 0) {
      const h = g.houses[k]!;
      const build = buildHouse(h, pack, g.past.stone);
      const walk = walkPlan(plan, s.patch, pack);
      const market = plan.landmarks.find((l) => l.name === 'the Market') ?? g.founded;
      Object.assign(line, {
        at: [h.x, h.y].map((v) => Math.round(v)),
        market: Math.round(Math.hypot(h.x - market.x, h.y - market.y)),
        quarter: g.quarters[h.quarter]?.kind,
        drop: +build.drop.toFixed(2),
        up: +(h.floorZ - (h.frontZ ?? 0)).toFixed(2),
        enters: g.doors.some((d) => d.house === k && d.enters),
        healers: g.places.filter((p) => p.kind === 'healer').length,
        lost: walk.lost.length,
        closed: walk.closed.length,
      });
    }
    appendFileSync(OUT, `${JSON.stringify(line)}\n`);
  }
}, 900_000);
