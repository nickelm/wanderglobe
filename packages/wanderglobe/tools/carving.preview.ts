/**
 * The carving by the ground on a world (WP-2.95a, P-042's _Ground-dependent carving_, D-586):
 * which rock and cover the roads' cuttings and embankments pass through, and the carving at each
 * benchmark cutting of tools/bench/edits.json (the deepest cutting per rock kind and the deep
 * gorges).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/carving.preview.ts
 *
 * Env: ALIGNMENTS (required: a record of tools/alignment.preview.ts, SAVE), SEED (1983), SITES
 * (tools/bench/edits.json), OUT (tools/out/wp295).
 *
 * Output: OUT/carving-<seed>.md: per rock kind the km of road cut more than 1 m into it (the
 * bedrock the cut reaches) and the km under a cover, the fills by what they are made of; per site
 * the cover, its thickness, the bedrock, the face's angle and the benches.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { CARVE_WORDS, Carver } from '../src/world/edits/carving';
import { ROCK_KIND_COUNT, ROCK_KIND_NAMES } from '../src/world/geology/rocks';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK, UNROUTED } from '../src/world/networks/link';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';

const env = process.env;

interface Site {
  kind: string;
  name: string;
  lat: number;
  lon: number;
  link?: number;
  depth?: number;
  note?: string;
}

it('reports the carving by the ground on a world', () => {
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
  const seed = env.SEED ?? '1983';
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp295');
  mkdirSync(outDir, { recursive: true });
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const geology = built.world.info.geology;
  if (!geology) throw new Error('the world has no geology record');
  const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
  const carver = new Carver(geology);
  const words = new Float64Array(CARVE_WORDS);
  const kinds = { cover: 0, bedrock: 0 };
  const p = new Vec3d();
  // Per kind: km cut more than 1 m into the bedrock, km of cut under a cover, km of fill.
  const cutRock = new Float64Array(ROCK_KIND_COUNT);
  const cutCover = new Float64Array(ROCK_KIND_COUNT);
  const fillOf = new Float64Array(ROCK_KIND_COUNT);
  let benched = 0;
  let bermed = 0;
  for (let k = 0; k < al.count; k++) {
    if (al.network[k] === NETWORK.Path) continue;
    const end = al.offsets[k + 1]!;
    const prev = new Vec3d();
    for (let i = al.offsets[k]!; i < end; i++) {
      alignedPoint(al, k, i, p);
      const step = i > al.offsets[k]! ? p.distanceTo(prev) * al.radius : 0;
      prev.copy(p);
      if (al.structure[i] !== STRUCTURE.Corridor || al.cls[i] === UNROUTED) continue;
      const depth = al.ground[i]! - al.design[i]!;
      if (Math.abs(depth) <= 1) continue;
      carver.carve(p, al.ground[i]!, al.design[i]!, words, 0, kinds);
      const km = step / 1000;
      if (depth > 0) {
        if (kinds.cover) cutCover[kinds.cover] += km;
        if (depth > words[3]! + 1) {
          cutRock[kinds.bedrock] += km;
          if (words[5]! > 0 && depth - words[3]! > 9) benched += km;
          if (words[4]! > 0) bermed += km;
        }
      } else fillOf[kinds.cover || kinds.bedrock] += km;
    }
  }
  const rows: string[] = [];
  rows.push(
    `# The carving by the ground, seed ${seed}`,
    '',
    `Record \`${env.ALIGNMENTS}\`: ${al.count} links. Written by \`tools/carving.preview.ts\` (WP-2.95a). The road on the ground with its design more than 1 m off its ground, by what the carving reads there (carving.ts's \`Carver\`): a cut by the bedrock it reaches below the rockhead (more than 1 m into it) and by the cover above, a fill by what it is made of (the cover's soil, else the bedrock's broken rock). Benched: cuts more than 9 m into a rock that takes benches; bermed: cuts through a cover into the bedrock.`,
    '',
    '| kind | cut into the bedrock (km) | cut through the cover (km) | fill of it (km) |',
    '| --- | --- | --- | --- |',
  );
  for (let r = 0; r < ROCK_KIND_COUNT; r++) {
    if (cutRock[r]! + cutCover[r]! + fillOf[r]! < 0.05) continue;
    rows.push(
      `| ${ROCK_KIND_NAMES[r]} | ${cutRock[r]!.toFixed(1)} | ${cutCover[r]!.toFixed(1)} | ${fillOf[r]!.toFixed(1)} |`,
    );
  }
  rows.push('', `Benched ${benched.toFixed(1)} km, bermed ${bermed.toFixed(1)} km.`, '');
  // The benchmark cuttings: the carving at the record's point nearest each.
  const sitesFile = env.SITES ?? join(import.meta.dirname!, 'bench', 'edits.json');
  if (existsSync(sitesFile)) {
    const all = JSON.parse(readFileSync(sitesFile, 'utf8')) as {
      seeds: Record<string, { sites: Site[] }>;
    };
    // The deepest cutting per rock kind first (the lithology byte's kind), then the gorges.
    const of = all.seeds[seed]?.sites ?? [];
    const sites = [...of.filter((s) => s.kind === 'rock'), ...of.filter((s) => s.kind === 'gorge')];
    rows.push(
      '## The benchmark cuttings',
      '',
      '| site | the file says | depth (m) | cover, thickness (m) | bedrock | face (°) | fill run | benches (m) |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const s of sites.slice(0, 30)) {
      const at = latLonToDirection(s.lat * DEG, s.lon * DEG);
      const k = s.link ?? -1;
      if (k < 0 || k >= al.count) continue;
      let best = -1;
      let bestD = Infinity;
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        alignedPoint(al, k, i, p);
        const d = p.distanceTo(at);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best < 0) continue;
      alignedPoint(al, k, best, p);
      carver.carve(p, al.ground[best]!, al.design[best]!, words, 0, kinds);
      const face = (Math.atan(1 / words[0]!) / DEG).toFixed(0);
      rows.push(
        `| ${s.name} | ${s.note ?? ''} | ${(al.ground[best]! - al.design[best]!).toFixed(1)} | ${kinds.cover ? ROCK_KIND_NAMES[kinds.cover] : 'none'}, ${words[3]!.toFixed(1)} | ${ROCK_KIND_NAMES[kinds.bedrock]} | ${face} | 1 : ${words[2]!.toFixed(2)} | ${words[5]!.toFixed(1)} |`,
      );
    }
  }
  const file = join(outDir, `carving-${seed}.md`);
  writeFileSync(file, rows.join('\n') + '\n');
  console.log(rows.join('\n'));
  console.log(`wrote ${file}`);
}, 600_000);
