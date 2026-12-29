/**
 * Draws grown settlements (P-065) from their recorded ground: for each site a plan and the same
 * plan colored by era in `tools/out/grown/`, and a line of measures. Env: `PATCHES` a folder of
 * `<n>.json` + `<n>.bin` (tools/grownSites.preview.ts), `SITES=23,88`, `PACK`, `ZOOM=x,y,half`,
 * `SIZE` (px), `SCARS=1` adds a late fire, siege and decline, `NAMES=1` lists streets, quarters and
 * inns with their reasons, `PLACES=1` marks what it offers, `NOERAS=1` leaves the era pictures out, `LOW=1` lists
 * the houses on the tallest lower stories; `OUT` the folder of the pictures. A neighbor's houses (WP-2.211,
 * `GUESTS` in grownSites.ts) are ringed.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { defaultPast, growSettlement } from '../src/world/settlements/grown';
import { drawPlan } from './grownDraw';
import { scarred } from './grownScars';
import { loadSite, sitePack, sitesDir } from './grownSites';
import { checkPlan } from './grownChecks';

const DIR = process.env.PATCHES ?? sitesDir();
const OUT = process.env.OUT ?? 'tools/out/grown';

it('draws the grown plans', () => {
  mkdirSync(OUT, { recursive: true });
  const all = readdirSync(DIR)
    .filter((f) => f.endsWith('.bin'))
    .map((f) => f.slice(0, -4))
    .sort((a, b) => Number(a) - Number(b));
  const tag = process.env.PACK ? `-${process.env.PACK}` : process.env.SCARS ? '-scars' : '';
  const zoom = process.env.ZOOM?.split(',').map(Number);
  const view = zoom ? { x: zoom[0]!, y: zoom[1]!, half: zoom[2]! } : undefined;
  const size = Number(process.env.SIZE ?? 1200);
  for (const id of process.env.SITES?.split(',') ?? all) {
    const s = loadSite(Number(id), DIR);
    const t0 = performance.now();
    const past = process.env.SCARS ? scarred(defaultPast(s.input, s.patch, s.seed)) : undefined;
    const plan = growSettlement(s.input, s.patch, s.seed, sitePack(s.input), { past });
    const ms = performance.now() - t0;
    const c = checkPlan(plan, s.patch);
    const g = plan.grown;
    console.log(
      `${id} ${plan.name} (${s.input.population}, ${g.past.founding}): ${c.homes} homes of ${g.houses.length} buildings (${g.houses.filter((h) => h.pack).length} the neighbors'), ` +
        `${plan.streets.length} streets, ${g.stairs.length} flights, ${g.benches.length} benches, ${g.walls.length} walls; ` +
        `overlaps ${c.overlaps}, on streets ${c.onStreet}, wet ${c.wet}, unreached ${c.unreached}, back to street ${c.turned}, ` +
        `steepest ${c.steepest.toFixed(3)}, relief under houses mean ${c.relief.mean.toFixed(2)} max ${c.relief.max.toFixed(2)}, ` +
        `lower story max ${c.lower.toFixed(2)}, cut ${c.cut.toFixed(2)}, longest straight ${c.straight.toFixed(0)} m; ${ms.toFixed(0)} ms`,
    );
    if (process.env.LOW)
      for (const h of [...g.houses]
        .sort((p, q) => q.floorZ - q.lowZ - p.floorZ + p.lowZ)
        .slice(0, 6))
        console.log(
          `  ${h.type} at ${h.x.toFixed(0)},${h.y.toFixed(0)}: floor ${h.floorZ.toFixed(2)} door ${h.frontZ?.toFixed(2)} low ${h.lowZ.toFixed(2)} ${h.lowSide}` +
            ` ${(2 * h.halfLength).toFixed(1)} × ${(2 * h.halfWidth).toFixed(1)}${h.gableFront ? ' gable' : ''}${h.wing ? ' wing' : ''}`,
        );
    if (process.env.NAMES) {
      console.log(
        `  ${g.past.because} Founded ${g.past.founded}. Lives by ${g.past.trades.map((t) => t.good).join(', ')}.`,
      );
      for (const e of g.past.events) console.log(`  ${e.year} ${e.kind}: ${e.text}`);
      for (const q of g.quarters) console.log(`  quarter ${q.kind}: ${q.name}`);
      const seen = new Set<string>();
      for (const q of g.streets)
        if (!seen.has(q.name)) {
          seen.add(q.name);
          console.log(`  ${q.role} ${q.name}: ${q.reason}`);
        }
      for (const h of g.houses) if (h.name) console.log(`  ${h.type} ${h.name}: ${h.reason}`);
    }
    const at = zoom ? '-zoom' : '';
    writeFileSync(
      `${OUT}/${id}${tag}${at}.png`,
      drawPlan(plan, s.patch, { view, size, places: !!process.env.PLACES }),
    );
    if (!process.env.NOERAS)
      writeFileSync(
        `${OUT}/${id}${tag}${at}-eras.png`,
        drawPlan(plan, s.patch, { view, size, eras: true }),
      );
  }
}, 600_000);
