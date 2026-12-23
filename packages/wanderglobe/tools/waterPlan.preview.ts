/**
 * The water plan alone, on the CPU: times, segment counts, widths by type, and a few largest
 * rivers from source to mouth. No tile is made, so a run takes seconds after the world is cached.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/waterPlan.preview.ts
 *
 * Env: SEED (default 1983), RIVERS (how many to list, default 3).
 */
import { it } from 'vitest';
import { tileKey } from '../src/core/tiles';
import { CHANNEL_TYPE_NAMES, channelTypeOf, EX, EXTRA_FIELDS } from '../src/world/water/types';
import { waterWorld } from './waterWorld';

it('plans the water', async () => {
  const w = await waterWorld();
  const water = w.water;
  if (!water) throw new Error('WATER=0 leaves no plan');
  const { plan } = water;
  for (const t of plan.timings) console.log(`${t.stage.padEnd(14)} ${t.ms.toFixed(0)} ms`);
  const d = water.segments.data;
  const e = plan.pool.extra;
  const R = w.params.radius;
  const by = CHANNEL_TYPE_NAMES.map(() => ({ km: 0, width: 0, max: 0, depth: 0, bank: 0 }));
  for (let s = 0; s < water.segments.count; s++) {
    const o = s * 12;
    const km =
      (Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * R) / 1000;
    const b = by[channelTypeOf(e[s * EXTRA_FIELDS + EX.type]!)]!;
    b.km += km;
    b.width += km * d[o + 6]!;
    b.max = Math.max(b.max, d[o + 6]!);
    b.depth += km * e[s * EXTRA_FIELDS + EX.depthA]!;
    b.bank += km * e[s * EXTRA_FIELDS + EX.leftA]!;
  }
  console.log(`segments ${water.segments.count}`);
  by.forEach((b, i) =>
    console.log(
      `${CHANNEL_TYPE_NAMES[i]!.padEnd(14)} ${b.km.toFixed(0)} km, width ${(b.width / b.km).toFixed(1)} (max ${b.max.toFixed(0)}), depth ${(b.depth / b.km).toFixed(2)}, bank ${(b.bank / b.km).toFixed(2)}`,
    ),
  );
  const st = water.source.streams;
  if (st) {
    let cells = 0;
    for (const h of st.holds) cells += h;
    const t0 = performance.now();
    let n = 0;
    for (const [x, y] of [
      [20, 30],
      [21, 30],
      [40, 12],
      [33, 44],
      ...(process.env.TILES ? JSON.parse(process.env.TILES) : []),
    ] as [number, number][])
      for (let f = 0; f < 6; f++) n += water.source.forTile(tileKey(f as 0, 6, x, y), 2400).length;
    console.log(
      `stream cells ${cells}; 24 tiles: ${n} segments, ${st.stats.links} links, ${st.stats.segments} built, ${(performance.now() - t0).toFixed(0)} ms`,
    );
    const beaver = [...st.dams.values()].flat();
    console.log(
      `fans of streams ${st.fans.length}; beaver dams in those tiles ${beaver.length} on ${st.dams.size} links`,
    );
    for (const [c, marks] of [...st.dams].slice(0, 5)) {
      const o = st.link(c)[0] * 12;
      const s = water.source.segments.data;
      console.log(
        `    ${((Math.asin(s[o + 1]!) * 180) / Math.PI).toFixed(3)},${((Math.atan2(s[o]!, s[o + 2]!) * 180) / Math.PI).toFixed(3)} ${marks.map((m) => `h ${m.height.toFixed(1)} length ${m.length.toFixed(0)} width ${m.width.toFixed(0)}`).join('; ')}`,
      );
    }
  }
  // What there is to find: counts, sizes and the tallest of each kind.
  const kinds = new Map<string, typeof plan.features>();
  for (const f of plan.features) {
    const k = f.cause ? `${f.kind} (${f.cause})` : f.form ? `${f.kind} (${f.form})` : f.kind;
    if (!kinds.has(k)) kinds.set(k, []);
    kinds.get(k)!.push(f);
  }
  const deg = (v: number) => ((v * 180) / Math.PI).toFixed(3);
  for (const [k, list] of [...kinds].sort()) {
    list.sort((a, b) => b.size - a.size);
    const mid = list[list.length >> 1]!;
    console.log(`${k}: ${list.length}, median size ${mid.size.toFixed(1)}, tallest`);
    for (const f of list.slice(0, Number(process.env.TOP ?? 4)))
      console.log(
        `    ${deg(Math.asin(f.y))},${deg(Math.atan2(f.x, f.z))} size ${f.size.toFixed(1)} width ${f.width.toFixed(0)} Q ${f.flood.toFixed(0)} h ${f.height.toFixed(0)} river ${f.river}${f.rock ? ` rock ${f.rock}` : ''}`,
      );
  }
  const lines = [...Array(w.global.finish.rivers.count).keys()]
    .map((k) => ({ k, q: Math.max(...qOf(k)) }))
    .sort((a, b) => b.q - a.q)
    .slice(0, Number(process.env.RIVERS ?? 3));
  function qOf(k: number): number[] {
    const r = w.global.finish.rivers;
    return [...plan.reaches.qbf.subarray(r.offsets[k], r.offsets[k + 1])];
  }
  for (const { k } of lines) {
    const from = plan.lines[k]!;
    const to = plan.lines[k + 1]!;
    console.log(`river ${k}, ${to - from} segments`);
    for (let i = 0; i <= 12; i++) {
      const s = Math.min(to - 1, from + Math.round((i / 12) * (to - from)));
      const o = s * 12;
      const x = s * EXTRA_FIELDS;
      const lat = (Math.asin(d[o + 1]!) * 180) / Math.PI;
      const lon = (Math.atan2(d[o]!, d[o + 2]!) * 180) / Math.PI;
      console.log(
        `  ${lat.toFixed(3)},${lon.toFixed(3)} W ${d[o + 8]!.toFixed(1)} w ${d[o + 6]!.toFixed(0)} d ${e[x + EX.depthA]!.toFixed(1)} bank ${e[x + EX.leftA]!.toFixed(1)} floor ${e[x + EX.floorA]!.toFixed(0)} wall ${e[x + EX.wallA]!.toFixed(2)} u ${e[x + EX.trough]!.toFixed(1)} can ${e[x + EX.canyon]!.toFixed(1)} braid ${e[x + EX.braid]!.toFixed(1)} v ${e[x + EX.speed]!.toFixed(1)} silt ${e[x + EX.silt]!.toFixed(0)} ${CHANNEL_TYPE_NAMES[channelTypeOf(e[x + EX.type]!)]}`,
      );
    }
  }
}, 3_600_000);
