/**
 * The stage that founds the settlements where they belong (P-068, WP-2.202), run once when a world is
 * generated: after the global pass, before the water plan. It draws the ground round the settlements
 * near water, finds those that move and those that stand on piles (`settlements/ashore.ts`) and puts
 * them on the graph (`settlements/ashoreGraph.ts`).
 */
import type { GlobalWorld } from '../globalPipeline';
import { TileSynthesizer, tileSettlements } from '../gpu/tileSynth';
import type { TileSynthOptions } from '../gpu/tileSynth';
import { sitedWonders, tileWonders, wonderWet } from '../gpu/tileWonders';
import type { WorldGraph } from '../graph/graph';
import { CubeGrid } from '../../core/cubeGrid';
import { labelLandmasses } from '../landmasses';
import type { PlanetParams } from '../params';
import type { World } from '../pipeline';
import { globalMapSampler } from '../edits/samplers';
import type { SitedWonder } from '../edits';
import { ashoreOf, movedOn, putAshore, waysTo } from '../settlements/ashoreGraph';
import { ASHORE } from '../settlements/ashore';
import type { AshoreReport } from '../settlements/ashore';
import { dryIndex } from '../water/worldRivers';

/** What a tile synthesizer asks of the finished maps: all but the rivers, wonders and settlements. */
export function groundOptions(
  global: Pick<GlobalWorld, 'height' | 'finish' | 'geology'>,
  tectonic: Pick<World, 'maps'>,
  params: PlanetParams,
): Omit<TileSynthOptions, 'index'> {
  const f = global.finish;
  return {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: params.radius,
    biome: f.biome,
    lakeDepth: f.drainage.lakeDepth,
    height: global.height,
    forest: f.forest,
    treeline: f.treeline,
    // The prevailing wind of the climate stage, on the tectonic grid where it was
    // computed, for the tree line's lee shelter (WP-2.108, D-559).
    windEast: tectonic.maps.windEast,
    windNorth: tectonic.maps.windNorth,
    valleyFloor: f.display.valleyFloor,
    lithology: f.lithology,
    geology: global.geology,
    province: f.province,
    basinCell: f.drainage.basinCell,
    basinLevel: f.drainage.basinLevel,
  };
}

/** The chosen wonders, sited on the eroded ground. */
export function wondersOn(
  graph: WorldGraph,
  global: Pick<GlobalWorld, 'height' | 'n' | 'finish'>,
  radius: number,
): SitedWonder[] {
  return sitedWonders(graph, radius, globalMapSampler(global.height, global.n), wonderWet(global));
}

/** Founds the settlements of a graph fresh from the coarse pass, in place. */
export async function foundAshore(
  graph: WorldGraph,
  global: GlobalWorld,
  tectonic: World,
  params: PlanetParams,
): Promise<AshoreReport> {
  const wonders = tileWonders(wondersOn(graph, global, params.radius));
  const n = Math.round(Math.sqrt(tectonic.maps.height.length / 6));
  const { label } = labelLandmasses(new CubeGrid(n), tectonic.maps.height, params.radius);
  // One synthesizer for all: what it reads of the global maps takes seconds to lay out.
  const synth = new TileSynthesizer(global.grid, {
    ...groundOptions(global, tectonic, params),
    index: dryIndex(global, params),
    water: 'planned',
    wonders,
    settlements: tileSettlements(graph.settlements),
  });
  try {
    /** Who holds no shore on the synthesizer's ground now. */
    let now: ReadonlySet<number> | undefined;
    const settle = (afloat?: ReadonlySet<number>): void => {
      now = afloat;
      synth.settle(
        tileSettlements(graph.settlements).map((s, i) =>
          afloat?.has(i) ? { ...s, piles: true as const } : s,
        ),
      );
    };
    const ashore = ashoreOf(params.radius, global, params.seed, { label, n }, (afloat) => {
      if (afloat !== now) settle(afloat);
      return synth;
    });
    const from = { points: graph.settlements.points.slice() };
    const found = await ashore.find(graph.settlements, undefined, waysTo(graph));
    putAshore(graph, found.moves, params.seed);
    // The ground of a village lies level and its shore is held, so the port brings some of the
    // ground it stands on: a shore too shallow for that is dry land once it is there.
    const ports = new Set(found.moves.filter((m) => m.kind === 'port').map((m) => m.settlement));
    for (let k = 0; k < ASHORE.port.again && ports.size > 0; k++) {
      settle();
      const again = await ashore.find(graph.settlements, ports);
      found.parts += again.parts;
      if (again.moves.length === 0) break;
      putAshore(graph, again.moves, params.seed);
      found.moves = movedOn(found.moves, again.moves, from, params.radius);
    }
    return found;
  } finally {
    synth.dispose();
  }
}

/** The stage's line for the console. */
export function ashoreLine(found: AshoreReport, ms: number): string {
  const of = (kind: string): number => found.moves.filter((m) => m.kind === kind).length;
  return (
    `Settlements ashore: ${of('land')} moved to dry land, ${of('port')} ports to their water, ` +
    `${of('piles')} on piles, ${found.stuck.length} stay without a place; ` +
    `${found.asked} looked at over ${found.parts} squares of ground in ${(ms / 1000).toFixed(1)} s`
  );
}
