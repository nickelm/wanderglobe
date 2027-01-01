/**
 * The big forms of an opened world (WP-2.155): `placeBigForms` on what the world's assembly has at
 * hand, once its water plan and its graph are made. The forms then go to the tile synthesizer
 * (`TileSynthesizer.setForms`), and with its tiles to everything that reads the ground.
 */
import type { Vec3d } from '../../core/vec3d';
import type { GlobalWorld } from '../globalPipeline';
import type { TileSynthesizer } from '../gpu/tileSynth';
import type { WorldGraph } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import type { PlanetParams } from '../params';
import { BROOK_FIELDS, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverIndex } from '../riverIndex';
import { WaterIndex } from '../water/waterIndex';
import { BigForms, placeBigForms } from './bigForms';

/** The channels round a point: the rivers of the index, and the plan's streams and washes. */
function channelsNear(index: RiverIndex, radius: number) {
  return (at: Readonly<Vec3d>, reach: number): number[] => {
    const out: number[] = [];
    const { data, count } = index.segments;
    const cos = 1 - (0.5 * (reach + 3000) * (reach + 3000)) / (radius * radius);
    for (let s = 0; s < count; s++) {
      const o = s * RIVER_SEGMENT_FIELDS;
      if (data[o]! * at.x + data[o + 1]! * at.y + data[o + 2]! * at.z < cos) continue;
      for (let q = 0; q < 6; q++) out.push(data[o + q]!);
      out.push(Math.max(data[o + 6]!, data[o + 7]!));
    }
    if (index instanceof WaterIndex) {
      const brooks = index.source.brooks(at, reach, radius);
      for (let o = 0; o < brooks.length; o += BROOK_FIELDS)
        for (let q = 0; q < 7; q++) out.push(brooks[o + q]!);
    }
    return out;
  };
}

/** Places the big forms of a world. */
export async function worldBigForms(world: {
  params: Pick<PlanetParams, 'seed' | 'radius'>;
  global: GlobalWorld;
  graph: Pick<WorldGraph, 'settlements' | 'roads' | 'tracks'>;
  index: RiverIndex;
  synth: TileSynthesizer;
}): Promise<BigForms> {
  const { params, global, graph, index, synth } = world;
  if (!global.geology) return new BigForms([], []);
  return placeBigForms({
    seed: params.seed,
    radius: params.radius,
    n: global.n,
    height: global.height,
    biome: global.finish.biome,
    forest: global.finish.forest,
    lakeDepth: global.finish.drainage.lakeDepth,
    geology: global.geology,
    settlements: graph.settlements,
    settlementRadius: (i) => builtUpRadius(graph.settlements.population[i]!),
    roads: graph.roads,
    tracks: graph.tracks,
    bare: (keys) => synth.bare(keys),
    channels: channelsNear(index, params.radius),
  });
}

/**
 * Puts the big forms on a world's graph (`WorldGraph.forms`), unless it has those of these rivers:
 * the first visit places them, and the world's record keeps them.
 */
export async function placeWorldForms(
  world: Omit<Parameters<typeof worldBigForms>[0], 'graph'> & {
    graph: Pick<WorldGraph, 'settlements' | 'roads' | 'tracks' | 'forms'>;
    /** The rivers' version (`RiverTerrain.version`). */
    version: number;
  },
): Promise<void> {
  const { graph, version: water } = world;
  if (graph.forms?.water === water) return;
  const { countries, forms } = await worldBigForms(world);
  graph.forms = { countries: [...countries], forms: [...forms], water };
}

/** One line on a world's forms, for the console. */
export function bigFormsLine(f: BigForms): string {
  const of = (k: string) => f.forms.filter((x) => x.kind === k).length;
  return `big forms: ${of('mesa')} mesas, ${of('butte')} buttes and ${of('fin')} fins in ${f.countries.length} countries`;
}
