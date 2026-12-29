/**
 * Walks the recorded sites' plans (P-065): the doors no body can reach, and the network's health.
 *
 * PACK=earthen-courts walks the dry-land pack, whose stairs, ladders and courts are looked at too.
 *
 *   SITES=386,840 GROWN_SITES=<dir> npx vitest run --config vitest.tools.config.ts tools/grownWalk.preview.ts
 */
import { it } from 'vitest';
import { growSettlement } from '../src/world/settlements/grown';
import { loadSite, sitePack } from './grownSites';
import { walkPlan } from './grownWalk';

it('walks the plans', () => {
  for (const id of (process.env.SITES ?? '386').split(',')) {
    const s = loadSite(Number(id), process.env.GROWN_SITES);
    const pack = sitePack(s.input);
    const t0 = performance.now();
    const plan = growSettlement(s.input, s.patch, s.seed, pack);
    const ms = performance.now() - t0;
    const w = walkPlan(plan, s.patch, pack);
    const g = plan.grown;
    console.log(
      `${id} ${plan.name}: ${g.doors.length} doors, ${w.shut.length} shut, ${(100 * w.joined).toFixed(1)}% joined, ` +
        `${w.crossed} of ${g.walk.links.length / 2} links blocked; ${g.shops.length} shops, ${g.spawns.length} spawns, ` +
        `${g.props.filter((p) => p.part === 'garden-gate').length} garden gates, ${g.props.length} props; ` +
        `${g.houses.filter((h) => h.pack).length} of ${g.houses.length} houses the neighbors'; ${ms.toFixed(0)} ms`,
    );
    if (w.climbs || w.courts)
      console.log(
        `  ${w.climbs} stairs and ladders, ${w.lost.length} out of reach; ${w.courts} courts, ${w.closed.length} out of reach`,
      );
    for (const q of w.lost.slice(0, Number(process.env.LIST ?? 5)))
      console.log(
        `  out of reach: ${q.what} of a ${g.houses[q.house]!.type} at ${q.x.toFixed(1)}, ${q.y.toFixed(1)}`,
      );
    for (const k of w.closed.slice(0, Number(process.env.LIST ?? 5)))
      console.log(`  out of reach: court of ${g.houses[k]!.type} ${k}, ${g.houses[k]!.state}`);
    for (const [what, list] of [
      ['shut', w.shut],
      ['apart', w.apart],
    ] as const)
      for (const d of list.slice(0, Number(process.env.LIST ?? 5))) {
        const h = g.houses[d.house]!;
        console.log(
          `  ${what}: ${h.type} ${h.state} ${d.main ? 'front' : 'other'} at ${d.x.toFixed(1)}, ${d.y.toFixed(1)}, door ${d.z.toFixed(2)}, floor ${h.floorZ.toFixed(2)}`,
        );
      }
  }
});
