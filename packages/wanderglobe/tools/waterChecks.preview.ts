/**
 * The rules no water may break, checked on a real world: nothing climbs, rivers and streams meet
 * on one level, no water floats over the ground beside it or lies under it, no seam between tiles
 * shows, and a region is ready within its budget (docs/water/budgets.md).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/waterChecks.preview.ts
 *
 * Env: SEED (default 1983), REGIONS (level-6 tiles looked at, default 18), LINKS (streams spread
 * over the world, default 2500), STATIONS (per region, on rivers and on streams, default 24),
 * LAKES (level-6 tiles where rivers run in lakes, default 30),
 * STRICT=1 (fail where a rule is broken), OUT (default tools/out/water) → `checks-<seed>.json`
 * and a table on the console. The worst places are listed as AT= for `waterMap.preview.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  chooseRegions,
  lakeChecks,
  lineChecks,
  REGION_BUDGET,
  regionChecks,
  streamChecks,
} from './waterChecks';
import { waterWorld } from './waterWorld';

const round = (_: string, v: unknown) =>
  typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(4)) : v;

it('keeps the rules of the water', async () => {
  const out = process.env.OUT ?? 'tools/out/water';
  mkdirSync(out, { recursive: true });
  const env = (name: string, or: number) => Number(process.env[name] ?? or);
  const w = await waterWorld();
  if (!w.water) throw new Error('WATER=0 leaves nothing to check');
  const lines = lineChecks(w);
  // The regions first: the streams' times are of links nothing has asked for before.
  const regions = chooseRegions(w, env('REGIONS', 18));
  const stations = env('STATIONS', 24);
  const region = await regionChecks(w, regions, { rivers: stations, streams: stations });
  const streams = streamChecks(w, env('LINKS', 2500));
  const lakes = await lakeChecks(w, env('LAKES', 30));
  const kinds: Record<string, number> = {};
  for (const f of [...w.water.plan.features, ...(w.water.pools?.features ?? [])]) {
    const kind = f.kind.replace('-', ' ');
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  const plan = w.water.plan.timings.map((t) => ({ stage: t.stage, ms: Math.round(t.ms) }));
  const seed = String(w.params.seed);
  writeFileSync(
    join(out, `checks-${seed}.json`),
    JSON.stringify(
      {
        seed,
        lines,
        streams,
        regions: { tiles: regions, ...region },
        lakes,
        kinds,
        plan,
        budget: REGION_BUDGET,
      },
      round,
      1,
    ),
  );

  const share = (a: number, of: number) =>
    of === 0 ? 'none' : `${a} of ${of} (${((100 * a) / of).toFixed(1)} %)`;
  const both = (o: { rivers: number; streams: number }) =>
    `rivers ${share(o.rivers, region.stations.rivers)}, streams ${share(o.streams, region.stations.streams)}`;
  // Each rule: what is counted, and whether it holds.
  const rules: [string, string, boolean | null][] = [
    ['values that are no number', String(lines.broken), lines.broken === 0],
    [
      'rises along rivers, oxbows, arms',
      `${lines.climbs} of ${lines.segments} segments, ${lines.km.toFixed(0)} km`,
      lines.climbs === 0,
    ],
    ['gaps along them', String(lines.gaps), lines.gaps === 0],
    ['steep drops that are no fall', String(lines.walls), lines.walls === 0],
    [
      'junctions off their level',
      `${lines.junctionClimbs + lines.junctionSteps} of ${lines.junctions}`,
      lines.junctionClimbs + lines.junctionSteps === 0,
    ],
    [
      'crossings',
      `itself ${lines.crossings.itself}, two rivers ${lines.crossings.rivers}, arms ${lines.crossings.arms}`,
      null,
    ],
    ['rises along streams', `${streams.climbs} of ${streams.segments}`, streams.climbs === 0],
    ['steps between streams', `${streams.steps} of ${streams.links}`, streams.steps === 0],
    [
      'steep drops of streams',
      `${streams.walls} of ${streams.segments}, ${streams.deepest.toFixed(0)} m at most`,
      null,
    ],
    ['streams that end nowhere', String(streams.loose), streams.loose === 0],
    ['streams that sink in a closed basin', share(streams.sunk, streams.links), null],
    [
      'streams that end under water',
      `${share(streams.low, streams.links)}, by ${streams.lowest.toFixed(1)} m at most`,
      streams.low <= 0.01 * streams.links,
    ],
    ['buried water', both(region.buried), region.buried.rivers + region.buried.streams === 0],
    [
      'floating water',
      both(region.floating),
      region.floating.rivers + region.floating.streams <=
        0.01 * (region.stations.rivers + region.stations.streams),
    ],
    [
      'rivers lost beside their lakes',
      `${lakes.dry.toFixed(1)} of ${lakes.km.toFixed(0)} km in ${lakes.tiles} regions`,
      lakes.dry <= 0.01 * lakes.km,
    ],
    ['perched 40 m past the bank', both(region.perched), null],
    ['on ground raised by over 5 m', both(region.embanked), null],
    [
      'seams of data tiles',
      `${region.seams.data.apart} of ${region.seams.data.samples} samples, ${region.seams.data.most} m`,
      region.seams.data.most === 0 && region.seams.data.lake === 0,
    ],
    [
      'seams of mesh tiles',
      `${region.seams.mesh.apart} of ${region.seams.mesh.samples} samples, ${region.seams.mesh.most} m, rivers ${region.seams.mesh.water} m`,
      region.seams.mesh.most <= 1e-3 && region.seams.mesh.water <= 1e-3,
    ],
    ...Object.entries(REGION_BUDGET).map(([k, most]): [string, string, boolean] => {
      const [mid, worst] = region.ms[k as keyof typeof REGION_BUDGET];
      return [
        `time per region: ${k}`,
        `${mid.toFixed(1)} ms, at most ${worst.toFixed(1)} (budget ${most})`,
        mid <= most,
      ];
    }),
    [
      'a data tile on this GPU',
      `${region.ms.tile[0].toFixed(0)} ms, at most ${region.ms.tile[1].toFixed(0)}, by the clock`,
      null,
    ],
  ];
  const say = [`\nWater of seed ${seed}, ${regions.length} regions, ${streams.links} streams\n`];
  for (const [what, value, good] of rules)
    say.push(`${good === null ? '    ' : good ? ' ok ' : 'FAIL'} ${what.padEnd(34)} ${value}`);
  say.push(
    '',
    `Features: ${Object.entries(kinds)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
  );
  say.push(`Plan: ${plan.map((t) => `${t.stage} ${t.ms}`).join(', ')} ms`, '', 'Worst places:');
  for (const f of [
    ...lines.faults.slice(0, 6),
    ...streams.faults.slice(0, 6),
    ...region.faults,
    ...lakes.faults,
  ])
    say.push(`  AT=${f.at}  ${f.what}`);
  console.log(say.join('\n'));
  if (process.env.STRICT === '1')
    expect(rules.filter((r) => r[2] === false).map((r) => r[0])).toEqual([]);
}, 7_200_000);
