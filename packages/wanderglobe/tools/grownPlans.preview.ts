/**
 * Draws grown settlements (P-065) from their recorded ground: for each site a plan and the same
 * plan colored by era in `tools/out/grown/`, and a line of measures. Env: `PATCHES` a folder of
 * `<n>.json` + `<n>.bin` (tools/grownSites.preview.ts), `SITES=23,88`, `PACK`, `ZOOM=x,y,half`,
 * `SIZE` (px), `SCARS=1` adds a late fire, siege and decline, `NAMES=1` lists streets, quarters and
 * inns with their reasons, `NOERAS=1` leaves the era pictures out, `LOW=1` lists
 * the houses on the tallest lower stories.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it } from 'vitest';
import { defaultPast, growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { GroundPatch, SettlementPast } from '../src/world/settlements/grown/types';
import type { SettlementInput } from '../src/world/settlements/types';
import { drawPlan } from './grownDraw';
import { checkPlan } from './grownChecks';

const DIR = process.env.PATCHES ?? 'tools/out/grown-sites';
const OUT = 'tools/out/grown';

function load(id: string): { input: SettlementInput; patch: GroundPatch; seed: number } {
  const s = JSON.parse(readFileSync(`${DIR}/${id}.json`, 'utf8'));
  const raw = readFileSync(`${DIR}/${id}.bin`);
  const b = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
  const n = s.patch.nx * s.patch.ny;
  const data = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const patch = {
    ...s.patch,
    height: new Float32Array(data, 0, n),
    water: new Uint8Array(data, n * 4, n),
  };
  return { input: s.input, patch, seed: s.seed };
}

/** The same past with a late fire, siege and decline, to see what they leave. */
function scarred(past: SettlementPast): SettlementPast {
  const now = past.presentYear;
  const people = past.population[past.population.length - 1]!.people;
  return {
    ...past,
    state: 'declining',
    population: [
      ...past.population.filter((p) => p.year < now - 60),
      { year: now - 60, people: Math.round(people * 1.25) },
      { year: now, people },
    ],
    events: [
      ...past.events.filter((e) => e.year < now - 60),
      { year: now - 50, kind: 'decline', weight: 0.6, text: 'Trade went elsewhere.' },
      { year: now - 12, kind: 'siege', weight: 0.9, text: 'The wall was breached.' },
      { year: now - 4, kind: 'fire', weight: 0.7, text: 'Fire took a row of houses.' },
    ],
  };
}

it('draws the grown plans', () => {
  mkdirSync(OUT, { recursive: true });
  const pack = PACKS[process.env.PACK ?? 'medieval-north']!;
  const all = readdirSync(DIR)
    .filter((f) => f.endsWith('.bin'))
    .map((f) => f.slice(0, -4))
    .sort((a, b) => Number(a) - Number(b));
  const tag = process.env.PACK ? `-${process.env.PACK}` : process.env.SCARS ? '-scars' : '';
  const zoom = process.env.ZOOM?.split(',').map(Number);
  const view = zoom ? { x: zoom[0]!, y: zoom[1]!, half: zoom[2]! } : undefined;
  const size = Number(process.env.SIZE ?? 1200);
  for (const id of process.env.SITES?.split(',') ?? all) {
    const s = load(id);
    const t0 = performance.now();
    const past = process.env.SCARS ? scarred(defaultPast(s.input, s.patch, s.seed)) : undefined;
    const plan = growSettlement(s.input, s.patch, s.seed, pack, { past });
    const ms = performance.now() - t0;
    const c = checkPlan(plan, s.patch);
    const g = plan.grown;
    console.log(
      `${id} ${plan.name} (${s.input.population}, ${g.past.founding}): ${c.homes} homes of ${g.houses.length} buildings, ` +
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
    writeFileSync(`${OUT}/${id}${tag}${at}.png`, drawPlan(plan, s.patch, { view, size }));
    if (!process.env.NOERAS)
      writeFileSync(
        `${OUT}/${id}${tag}${at}-eras.png`,
        drawPlan(plan, s.patch, { view, size, eras: true }),
      );
  }
}, 600_000);
