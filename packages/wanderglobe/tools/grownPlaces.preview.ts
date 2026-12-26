/**
 * What the recorded settlements offer (WP-2.203): a line for each with its guild hall, whether one
 * walks into it, and its places by kind, with a check that each hangs on the walking net and
 * a body's walk through the hall. Env:
 * `PATCHES` (tools/grownSites.preview.ts), `SITES=1,2`, `SPECIALTY=bows` for a city whose record
 * has none.
 */
import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { growSettlement } from '../src/world/settlements/grown';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { PACKS } from '../src/world/settlements/grown/packs';
import { Tier } from '../src/world/settlements/types';
import { readKit } from './grownKit.scene';
import { walkRoom } from './grownRoomWalk';
import { loadSite } from './grownSites';

const NORTH = PACKS['medieval-north']!;
const KIT = readKit('medieval-north')!.manifest;

it('counts what the settlements offer', () => {
  const dir = process.env.PATCHES ?? 'tools/out/grown-sites';
  const ids =
    process.env.SITES?.split(',') ??
    readdirSync(dir)
      .filter((f) => f.endsWith('.bin'))
      .map((f) => f.slice(0, -4));
  const wrong: string[] = [];
  for (const id of ids) {
    const s = loadSite(Number(id), dir);
    const specialty = process.env.SPECIALTY ?? s.input.specialty;
    const input = { ...s.input, ...(specialty ? { specialty } : {}) };
    const t0 = performance.now();
    const plan = growSettlement(input, s.patch, s.seed, NORTH);
    const ms = performance.now() - t0;
    const g = plan.grown;
    const hall = g.houses.findIndex((h) => h.type === 'guildhall');
    const open = g.doors.some((d) => d.house === hall && d.enters);
    const n: Record<string, number> = {};
    for (const p of g.places) n[p.kind] = (n[p.kind] ?? 0) + 1;
    const next: number[][] = Array.from({ length: g.walk.nodes.length / 3 }, () => []);
    for (let i = 0; i < g.walk.links.length; i += 2) {
      next[g.walk.links[i]!]!.push(g.walk.links[i + 1]!);
      next[g.walk.links[i + 1]!]!.push(g.walk.links[i]!);
    }
    const seen = new Set([0]);
    for (const k of seen) for (const m of next[k]!) seen.add(m);
    const apart = g.places.filter((p) => !seen.has(p.node)).length;
    const known = g.houses.filter((h) => specialty && h.trade === specialty);
    const stalls = g.props.filter((p) => p.part === 'market-stall').length;
    const smithies = g.houses.filter((h) => h.type === 'smithy' && h.state === 'sound').length;
    console.log(
      `${id} ${plan.name} (${Math.round(input.population)}): hall ${hall < 0 ? 'none' : open ? 'open' : 'shut'}, ` +
        `${apart} apart, ${JSON.stringify(n)}, stalls ${stalls}, smithies ${smithies}` +
        `${specialty ? `, known for ${specialty}: ${known.length} houses` : ''}, ${ms.toFixed(0)} ms`,
    );
    // On foot through the hall that stands there.
    if (open)
      try {
        walkRoom(g.houses[hall]!, composeHouse(g.houses[hall]!, NORTH, KIT, g.past.stone));
      } catch (e) {
        const h = g.houses[hall]!;
        const size = `${(2 * h.halfLength).toFixed(1)} x ${(2 * h.halfWidth).toFixed(1)} m`;
        console.log(`${id} stopped in its hall of ${size}: ${(e as Error).message}`);
        wrong.push(id);
      }
    // A town the graph puts in the open sea has nothing to stand on (P-068).
    if (s.patch.water.every((w) => w)) {
      console.log(`${id} stands in open water`);
      continue;
    }
    if (apart || (plan.tier <= Tier.Town && !open)) wrong.push(id);
  }
  expect(wrong).toEqual([]);
}, 3_600_000);
