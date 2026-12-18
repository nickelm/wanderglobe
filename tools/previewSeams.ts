/**
 * The portals' seams of a world for offline tools (WP-2.96b), cached on disk beside the tools'
 * worlds (tools/previewWorld.ts): traced by the world's own stage (`bakeSeams`, its tasks run
 * inline by `traceSeamTask`, as the app's workers run them) on the edits the caller built, and
 * stored as the app stores them (`encodeSeams`). The key is the world's (`worldKey`, so a
 * `GENERATOR_VERSION` bump retraces), the alignment record's digest, the seams' record version
 * and whether the banks are carved and the retaining walls built (WP-2.134).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serialize } from 'node:v8';
import { tileKeyString } from '../src/core/tiles';
import type { ChannelSource } from '../src/world/edits/channels';
import { RETAIN } from '../src/world/edits/retaining';
import { decodeSeams, encodeSeams } from '../src/world/edits/seams';
import type { Seam } from '../src/world/edits/seams';
import type { TerrainEdits } from '../src/world/edits/terrainEdits';
import type { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { bakeSeams, SEAM_BAKE, traceSeamTask } from '../src/world/networks/seamBake';
import type { SeamBakeStats } from '../src/world/networks/seamBake';
import { boreHolds, tunnelRecords } from '../src/world/networks/tunnels';
import type { PlanetParams } from '../src/world/params';
import { worldKey } from '../src/world/worldStore';

const CACHE_DIR = join(tmpdir(), 'wanderglobe-tools-worlds');

/** A digest of an alignment record, for the cache's key. */
export function alignmentDigest(al: Alignments): string {
  return createHash('sha1').update(serialize(al)).digest('hex').slice(0, 16);
}

/** The cache file of a world's seams. */
export function seamsCacheFile(
  params: PlanetParams,
  tectonicN: number,
  globalN: number,
  al: Alignments,
  carved: boolean,
): string {
  return join(
    CACHE_DIR,
    `${worldKey(params, tectonicN, globalN)}-seams-${alignmentDigest(al)}-v${SEAM_BAKE.version}${carved ? '' : '-plain'}${RETAIN.enabled ? '' : '-nowalls'}.bin`,
  );
}

/** The world's seams: from the cache, or traced (and cached). `stats` is set when traced. */
export async function previewSeams(o: {
  params: PlanetParams;
  tectonicN: number;
  globalN: number;
  alignments: Alignments;
  edits: TerrainEdits;
  channels: ChannelSource | null;
  synth: TileSynthesizer;
  carved: boolean;
  log?: (line: string) => void;
}): Promise<{ seams: Seam[]; buffer: ArrayBuffer; file: string; stats: SeamBakeStats | null }> {
  const file = seamsCacheFile(o.params, o.tectonicN, o.globalN, o.alignments, o.carved);
  if (existsSync(file)) {
    const b = readFileSync(file);
    const buffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    o.log?.(`seams: from cache (${file})`);
    return { seams: decodeSeams(buffer), buffer, file, stats: null };
  }
  const records = tunnelRecords(o.alignments);
  const R = o.params.radius;
  let last = 0;
  const { seams, stats } = await bakeSeams({
    records,
    radius: R,
    seed: o.params.seed,
    edits: o.edits,
    mouths: mouthTerraform(o.alignments),
    bores: boreHolds(records),
    channels: o.channels,
    synthesize: async (keys) => {
      const byKey = new Map(
        (await o.synth.generate(keys)).map((t) => [tileKeyString(t.key), t.height]),
      );
      return keys.map((k) => byKey.get(tileKeyString(k))!);
    },
    trace: (task) => Promise.resolve(traceSeamTask(task)),
    workers: 1,
    onProgress: (_f, done, total) => {
      if (done - last >= 40 || done === total) {
        last = done;
        o.log?.(`seams: ${done} of ${total} portals`);
      }
    },
  });
  const buffer = encodeSeams(seams);
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(file, new Uint8Array(buffer));
  o.log?.(
    `seams: ${stats.seams} of ${stats.portals} portals traced in ${(stats.ms / 1000).toFixed(1)} s (${file})`,
  );
  return { seams, buffer, file, stats };
}
