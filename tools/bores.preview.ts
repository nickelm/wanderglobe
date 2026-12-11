/**
 * The bores' lengths (WP-2.83a): how short the carved tunnels of an alignment record run,
 * from `ALIGNMENTS=` (a record saved by `tools/alignment.preview.ts`, `SAVE`). A bore is
 * born wherever the road's profile would cut more than `TUNNEL_CUT` (30 m) into the ground,
 * however briefly, so the record carries bores of a few meters — a full arch, two portals
 * and their linings round a cut a walker crosses in two strides (Niklas, 2026-12-11: "there
 * are tunnels that are just 5-10 m, which seems silly; in these situations, we should just
 * blast the rock!"). The counts here size the minimum run below which the road stays open
 * as a cutting.
 *
 * Prints a table of the lengths' distribution and the shortest bores. Pure: no three.js.
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { tunnelRecords } from '../src/world/networks/tunnels';
import type { Alignments } from '../src/world/networks/alignments';

it('measures the bores’ lengths of an alignment record', () => {
  const file = process.env.ALIGNMENTS;
  if (!file) throw new Error('ALIGNMENTS=path to a saved record is required');
  const al = deserialize(readFileSync(file)) as Alignments;
  const bores = tunnelRecords(al)
    .map((t) => ({ link: t.link, length: t.length }))
    .sort((a, b) => a.length - b.length);
  const n = bores.length;
  const at = (p: number) => bores[Math.min(n - 1, Math.floor(p * n))]!.length;
  const band = (hi: number) => bores.filter((b) => b.length < hi).length;

  console.log(`bores: ${n} over ${al.count} links`);
  console.log(
    `length m: min ${bores[0]!.length.toFixed(1)}, p10 ${at(0.1).toFixed(1)}, p25 ${at(0.25).toFixed(1)}, ` +
      `median ${at(0.5).toFixed(1)}, p75 ${at(0.75).toFixed(1)}, p90 ${at(0.9).toFixed(1)}, max ${bores[n - 1]!.length.toFixed(1)}`,
  );
  for (const hi of [10, 15, 20, 25, 30, 40, 50, 75, 100])
    console.log(`  under ${String(hi).padStart(3)} m: ${String(band(hi)).padStart(3)} (${((100 * band(hi)) / n).toFixed(0)}%)`);
  console.log('the twelve shortest:');
  for (const b of bores.slice(0, 12)) console.log(`  link ${String(b.link).padStart(4)}: ${b.length.toFixed(1)} m`);
});
