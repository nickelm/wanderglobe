/**
 * Tile synthesis: heights and materials for any tile
 * key, as a pure function of each sample's direction on the sphere.
 *
 *   h(dir) = global(dir)                    the eroded global height by a smooth spline
 *          + detail(dir) · fade             ridged / fBm octaves below the global cell size,
 *                                           amplitude from uplift, roughness exponent H
 *          + gullies(dir) · fade            erosion filter: 3D Gabor waves across the slope,
 *                                           so gullies run downhill, depth ∝ slope · wavelength
 *   then min(h, river banks)                channels from the smoothed vector rivers
 *
 * `fade` goes to zero on floodplains, so river valleys stay smooth. Detail
 * amplitude on plains also falls with the global slope, so flat, sediment-filled
 * lowlands stay smooth while hills and mountains stay rough. On land, detail is
 * in physical meters (landforms keep Earth's heights) and follows
 * the landscape position from the global grid: little on valley floors, which
 * erosion has filled, most on ridges and upper slopes. Octaves
 * are added while their wavelength stays above two sample spacings (and
 * above MIN_WAVELENGTH, the finest baked detail), fading out between four and
 * 2.5 samples per wavelength, so coarse tiles are a low-pass version of fine
 * ones and no octave aliases into a sawtooth; the ridged octaves' creases are
 * rounded over a width the tile's samples can draw (WP-2.40). Tiles at or above the global grid's level
 * get no octaves at all: that is the "bake global maps into tiles" case.
 *
 * Because every input (global maps, rivers, noise tables) is fixed per world
 * and a sample's face coordinate comes from its integer global index,
 * neighboring tiles agree exactly on shared samples within a face, and to
 * float rounding across face seams, in any generation order.
 *
 * Output per tile, TILE_STRIDE² samples (row-major from the border corner):
 *   height   f32, physical meters above sea level
 *   material u32: biome | river coverage (0..255) << 8 | lake << 16
 *                 | aridity (0..15) << 17 | glaciation (0..7) << 21
 *                 | forest density (0..255) << 24
 *   lake     f32, lake surface (m) where a lake is within about one global
 *            cell, NO_LAKE elsewhere. The level is defined on dry ground near
 *            the lake too, so level − height is a signed depth whose zero
 *            crossing is the shoreline, following the fine terrain.
 *   strata   u32, the stratigraphic coordinate (WP-2.71, WP-2.74): s, the height above the bed
 *            plane through the column's top before the layered rock's remap, in bits 0–20 as a
 *            signed fixed point of 1/32 m (±32 km), and the rock code in bits 21–31: the
 *            domain + 1 (0: none, the sea or the sea floor's rock), or `STRATA_INTRUSION` plus
 *            the intrusion's rock; see `encodeStrata` and `decodeStrata`. The pages carry it as
 *            their ninth word and the ground shader bands by it (WP-2.74, D-419).
 */
import * as exact from '../../core/exact';
import { Noise3 } from '../../core/noise';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import {
  texelSizeAtLevel,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { TileKey } from '../../core/tiles';
import {
  DELTA_FIELDS,
  NO_SURFACE,
  RIVER_INDEX_LEVEL,
  RIVER_SEGMENT_FIELDS,
  RiverIndex,
  simplifyTileSegments,
} from '../riverIndex';
import type { GlobalGrid } from './globalGrid';
import type { GpuContext } from './gpuContext';
import { WORKGROUP_SIZE } from './gpuContext';
import { TILE_PART } from './tilePart';
import { FACE_WGSL, gridWgsl, SPLINE_PATCH_WGSL, splineSamplerWgsl } from './gridWgsl';
import { NOISE_COMPACT_WGSL, NOISE_WGSL, packPermutations, PERMUTATION_SIZE } from './noiseWgsl';
import { LANDFORM } from './erosion';
import { Biome, TileCover } from '../biomes';
import { BasinCell } from '../drainage';
import { emptyWaterBlock } from '../water/tileWater';
import { FORESHORE, foreshoreWgsl, tideWords } from '../water/foreshore';
import { Coast } from '../water/coast';
import type { TileWater } from '../water/tileWater';
import { moveBlock } from '../water/tileBlocks';
import type { BlockMaker, TileBlocks } from '../water/tileBlocks';
import type { BareTile } from '../water/drawnGround';
import { poolsWgsl } from '../water/poolsWgsl';
import { tileWaterWgsl } from '../water/tileWaterWgsl';
import { buildLandformMasks, LANDFORM_MASK_WGSL } from './landformMasks';
import { canopySeed } from '../canopy';
import { snowLineWgsl, TREE_LINE } from '../snowLine';
import { readSummary } from './tilePages';
import { landformScale } from '../../core/units';
import { SETTLEMENT_PILES, settlementsAtLeast, VILLAGE_MIN_POPULATION } from '../graph/graph';
import type { GeologyRecord } from '../geology/record';
import {
  bedsResolved,
  LAYERED_ROCK,
  layeredRockNoise,
  layeredRockWgsl,
  STRATA_INTRUSION,
  packLayeredRock,
} from '../geology/layeredRock';
import { CHANNEL_DEPTH, PROFILE_TUNING } from '../riverIndex';
import { MICRO_RELIEF, microBand, microReliefWgsl } from './microRelief';
import { buildStampGates, stampLayout } from '../graph/landforms';
import type { StampLayout } from '../graph/landforms';
import { landformStampsWgsl, stampsRise } from './landformStamps';
import { exactKernel, exactKernelSoon, prepareExact } from './exact/exactKernel';
import type { BigForms } from '../forms/bigForms';
import { FORM_SHAPE } from '../forms/formShape';
import { formsKernel, raiseForms } from './tileForms';
import { exactFloats } from './exact/exactF32';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import type { SettlementList } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import type { PageJob, PageSummary, TilePagePool, TileSamplePool } from './tilePages';

export const TILE_SYNTH_TUNING = {
  /** First detail octave, in global cells: just below what the global grid resolves (the detail stage covers 3+ cells). */
  firstOctaveCells: 1.5,
  /** Finest baked detail wavelength (m); finer detail is the renderer's job. */
  minWavelength: 100,
  /** Roughness exponent: octave amplitude ∝ wavelength^H. */
  roughness: 0.8,
  /**
   * Detail amplitude of the first octave (reference m) on plains, and per meter of
   * uplift. On land it is multiplied by the landform gain as well as reliefScale
   * on the sea floor by reliefScale only.
   */
  detailPlains: 6,
  detailPerUplift: 0.008,
  /**
   * Landscape position: the global height minus its mean on a ring
   * `positionRing` global cells out, over `positionScale` m plus `positionSlope` × the
   * height change along the slope across the ring. Detail is `valleyDetail` of full
   * on valley floors and `ridgeDetail` on ridges.
   */
  positionRing: 2,
  positionScale: 8,
  positionSlope: 0.5,
  valleyDetail: 0.25,
  ridgeDetail: 1,
  /** Height above a nearby lake's level (m) over which detail grows back to full. */
  lakeCalm: 120,
  /** Forest thins on global slopes (m/m, physical) between these. */
  forestSlope: [0.7, 1.05] as [number, number],
  /** Plains detail falls to this fraction where the global slope is below flatSlope[0]. */
  lowlandDetail: 0.15,
  /** Global slopes (m/m) over which plains detail ramps from lowlandDetail to full. */
  flatSlope: [0.002, 0.015] as [number, number],
  /**
   * High mountains: ridged octaves of `alpineRelief` m at
   * `alpineWavelength` × the first detail wavelength, over ground from
   * `alpineHeight[0]` to `alpineHeight[1]` m (physical) with mountain uplift. The relief is a
   * pair, [young, old], blended by the range's crest age as the crests are (WP-2.40c): young
   * ranges stand taller and steeper, old ones are worn lower. [900, 900] for the kernel before.
   */
  alpineHeight: [1500, 4000] as [number, number],
  alpineRelief: [1150, 900] as [number, number],
  alpineWavelength: 1.6,
  /** Extra alpine relief (fraction) on the highest ground, ramped over these heights (m). */
  alpineSummit: 0.8,
  alpineSummitHeight: [4500, 7500] as [number, number],
  /**
   * Crests (WP-2.40, D-189): the ridged octaves (the alpine ridges and the mountains' detail)
   * fold the noise at its zero, a crease of no width, which samples on a grid draw as a row of
   * teeth along a crest that crosses them aslant and as summits of one sample. The fold is
   * rounded over `crestRound` m, or `crestSamples` sample spacings where the tile is coarser:
   * |n| becomes √(n² + ε²) − ε with ε = `crestSlope` · width / λ, the noise's typical gradient
   * per wavelength times the width in wavelengths. Each is a pair, [young, old], blended by the
   * range's crest age (the landform masks' `crestAge` by province; WP-2.40c): young collision
   * ranges and arcs keep crests about one sample wide, sharp and craggy; old mountains are
   * rounded over 120 m or more. Set both pairs to [0, 0] for the creases before WP-2.40, and to
   * [120, 120] and [2.5, 2.5] for 2.40a's.
   */
  crestRound: [50, 120] as [number, number],
  crestSamples: [1, 2.5] as [number, number],
  crestSlope: 1.5,
  /**
   * Octaves fade out (WP-2.40, D-189) between `octaveResolve[1]` and `octaveResolve[0]` samples
   * per wavelength: a wave of about two samples aliases into a sawtooth. [0, 0] keeps every
   * octave the loop admits at full strength, as before WP-2.40.
   */
  octaveResolve: [2.5, 4] as [number, number],
  /**
   * The gullies' direction (WP-2.40, D-189): the erosion filter turns its waves across the
   * slope at each sample, so where the slope's direction swings round within a few samples
   * the waves' phase sweeps through periods and leaves teeth and spikes. The alpine ridges'
   * slope swings so at every crest; the gullies follow it with the fold rounded by this much
   * (noise units, as `crestSlope`'s ε): about 2 leaves a smooth field that falls from the crests
   * to the troughs, 0 the crease of before WP-2.40.
   */
  gullyAlpineRound: 2,
  /** Gully depth per (slope × wavelength), the share kept on valley floors, the slope at which depth stops growing, and the per-octave decay. */
  gullies: 0.35,
  gullyValley: 0.3,
  gullySlopeCap: 1.2,
  gullyDecay: 0.85,
  /**
   * Hill country (WP-2.41, P-032): the lowlands' hills, 1 to 6 km in wavelength, which the
   * global grid's 1.5 km cells cannot hold, shaped per kind of lowland from the rock, the ice
   * and the uplift (the landform masks' layered rock, rock hardness, glaciation and crest age,
   * and the uplift map), each with a cause a player can learn:
   * - downs and vales: in layered rock near a range (`cuestaUplift`), smooth swells, taller on
   *   hard beds (limestone, sandstone: `hillDowns` m) than on soft ones (shale: `hillVale`);
   * - scarplands: the same layered rock stepped into cuestas along the uplift's contours, the
   *   strata tilted away from the range: a steep face toward it, `cuestaFace` m wide, and a long
   *   back sloping toward the basin, a step every `cuestaSpacing` m of `cuestaStep` m; now and
   *   then (`escarpment`: the share of beds and their factor) a thick hard bed stands as an
   *   escarpment of a few hundred meters with a tableland behind it; the face is notched by
   *   ravines (`cuestaRavines`);
   * - knoll country: old hard crystalline rock (shields, the ground the ice scoured), rounded
   *   knobs `knollHeight` m tall about `knollWavelength` m apart with steep sides;
   * - drumlin fields: soft ground under the ice (till), whalebacks `drumlinHeight` m tall on a
   *   lattice of `drumlinSpacing` m, elongated along the ice's flow (toward the equator and
   *   downhill), blunt up-ice and tapering down-ice;
   * - rolling ground: other soft rock (loess, ash) `hillRolling` m, flattened in dry climates
   *   (steppe; `hillArid`);
   * - foothills: `foothills` m of swells growing with the uplift toward a range
   *   (`foothillUplift`), fading where the mountains' own relief takes over.
   * Within them: dells (`dellDepth`; `dellShape`: the noise's ramp and the most of a hill's
   * height a dell takes) let into the hillsides as hollows. The tors on the hard knolls' tops
   * (`torHeight` m) are out (0) since the WP-2.70 follow-up (D-407): granite's tors and domes
   * return as stamps (WP-2.72); generator 11's tuning keeps its own.
   * The swells read in a low sun (WP-2.41c, D-221): their profile steepens the flanks and domes
   * the tops (`swellProfile`: the shape's height at the top of a flank, and how much of the S
   * between floor and top is taken), a third octave of `swellNook` [0] m adds spurs, coves and
   * hummocks of [1] of the swell's height on the flanks and tops (never on the floors), and the
   * swells' height varies by district (`hillRegion`: wavelength m, then the least and the most
   * factor), so open vales lie between hillier ground. Knolls are steep-sided (`knollSides`: the
   * noise's foot, the width of its rise and the profile's exponent).
   * Plains stay flat: basin cores far from any uplift, floodplains and the ground near rivers
   * (`hillRiver`: from the floodplain's edge out, m), lakes and their shores (`hillLake`: over
   * this range of the global grid's lake share, which falls to 0 a cell from a lake), coasts
   * (`hillCoast`: the sea proximity), and the folds villages, towns and cities sit in
   * (`settlementFold`: the hills fade to the global ground over the built-up radius times [1]
   * plus [0] m). The swells' floors are flat (`swellFloor`), so valleys are broad and flat-
   * floored. `hillRelief` scales it all: 0 gives generator 10's kernel bit for bit, and
   * HILL_COUNTRY_GENERATOR_11 generator 11's.
   */
  hillRelief: 1,
  /**
   * Relief at 50 to 500 m (WP-2.62, P-039 section 2, D-310; `microRelief.ts`, MICRO_RELIEF): 1
   * draws the band-pass gain on the detail octaves, the gullies and the hill country's nooks and
   * dells, and the spurs and hollows along the fall line; 0 draws generator 20's tiles bit for bit
   * (`MICRO_RELIEF_GENERATOR_20`; `OFF=microRelief` in the tools). Needs the hill country
   * (`hillRelief` > 0), whose calm it shares.
   */
  microRelief: 1,
  /**
   * Landform stamps (WP-2.63, P-039 section 3, D-311; `src/world/graph/landforms.ts`, the kernel's
   * `landformStamps.ts`): 1 draws the drumlins, knolls, kames and kettle ponds as stamps, in place
   * of the hill country's drumlin lattice and knoll noise, with the fall line taking the stamps'
   * slope and the hollows damped on glaciated ground (D-480); 0 draws generator 21's tiles bit
   * for bit (`LANDFORM_STAMPS_GENERATOR_21`; `OFF=stamps` in the tools). Needs the relief at 50 to
   * 500 m (`microRelief` > 0), whose calm it shares.
   */
  landformStamps: 1,
  /** The hollows' depth at full glaciation, as a share (D-480 b), over the glaciation mask's range. */
  hollowGlacial: [0.4, 0.85, 1 / 3] as [number, number, number],
  /** The stamps' calm by rivers: from the floodplain's edge out, m (WP-2.63; the hill country's is `hillRiver`). */
  stampRiver: 250,
  /**
   * The stamps' calm by the sea, over the sea proximity (the hill country's is `hillCoast`):
   * only the last cell before the shore, for drumlins run out to glacial coasts.
   */
  stampCoast: [0.8, 0.95] as [number, number],
  /** The stamps' calm on uplifted ground, over the uplift (m; the hill country's is the mountains'). */
  stampUplift: [1500, 3000] as [number, number],
  /** The finest detail octave a kettle's anchor takes (m): finer ground its banks take up. */
  stampAnchorWavelength: 900,
  swellWavelength: [2000, 850] as [number, number],
  swellFloor: 0.12,
  swellProfile: [0.9, 0.6] as [number, number],
  swellNook: [480, 0.22] as [number, number],
  hillRegion: [16_000, 0.1, 1.25] as [number, number, number],
  hillVale: 42,
  hillDowns: 140,
  hillRolling: 95,
  hillArid: [0.08, 0.22] as [number, number],
  knollHeight: 60,
  knollWavelength: 850,
  knollSides: [0.1, 0.45, 2.2] as [number, number, number],
  /** The knolls' domes: their share of the height and the noise's rise over which they climb. */
  knollDome: [0, 0.6] as [number, number],
  /** The knolls' height where the ice never reached, as a share of `knollHeight`. */
  knollIce: 0.85,
  /** The noise's range over which the hard rock lies bare (knolls) rather than under cover. */
  knollBare: [0.05, 0.3] as [number, number],
  knollSwell: 10,
  /** Wavelength (m) of the patches where the hard rock lies bare (knolls) or under cover. */
  knollPatch: 14_000,
  drumlinHeight: 55,
  drumlinSpacing: 600,
  drumlinSwell: 8,
  foothills: 200,
  foothillUplift: [200, 900] as [number, number],
  cuestaUplift: [40, 160, 1000, 2200] as [number, number, number, number],
  cuestaStep: 110,
  cuestaSpacing: 5000,
  cuestaFace: 220,
  cuestaRavines: 0.12,
  /** Width (m at R₀) and peak (reference m) of the uplift profile the cuestas' contours assume. */
  cuestaWidth: 160_000,
  cuestaPeak: 4500,
  escarpment: [0.14, 2.6] as [number, number],
  dellDepth: 28,
  dellShape: [0.3, 0.5, 0.5] as [number, number, number],
  torHeight: 0,
  hillRiver: 900,
  hillLake: [0, 0.5] as [number, number],
  hillCoast: [0.5, 0.9] as [number, number],
  settlementFold: [350, 0.6] as [number, number],
  /** Floodplain half-width in channel widths, and at least this many meters. */
  floodplainWidths: 8,
  floodplainMin: 250,
  /** Rise of the valley floor away from the bank (m per m). */
  bankSlope: 0.04,
  /**
   * Floodplain edit: around channels at least `floodplainMinWidth` m
   * wide with a surface gradient under `floodplainGradient`, and oxbows, the ground
   * is lowered to `floodplainRise` m above the water out to `floodplainBelt` widths,
   * then rises at `floodplainBluff` m per m.
   */
  floodplainMinWidth: 60,
  floodplainGradient: 0.002,
  floodplainRise: 2,
  floodplainBelt: 3,
  floodplainBluff: 0.08,
  /** Distance (m) beyond which a river no longer shapes the terrain. */
  riverReach: 2500,
  /** Forest clumping: noise wavelengths (m) and strength. */
  forestClumps: [1600, 500] as [number, number],
  forestClumping: 0.9,
  /**
   * Forest thins out over this height band around the treeline (physical m), each way —
   * widened for WP-2.60 (D-302, P-038: the line a feature to see, the forest thinning and
   * its trees shortening over the last hundred or two meters) to the flanks' `TREE_LINE.band`,
   * so both the level contour and the ragged flank thin over the same 180 m.
   */
  treelineBand: 90,
  /**
   * The tree line's shape (WP-2.80, D-371, snowLine.ts): 1 moves the line with the slope's
   * exposure and the snow line's noise, ragged, over `TREE_LINE.band` m, on a mountain's flanks
   * (`TREE_LINE.slope` and `uplift`; gentle or low ground keeps the contour); 0 the level contour over
   * `treelineBand` everywhere, as before (`OFF=snowline` in the tools).
   */
  treelineShape: 1,
  /**
   * Layered rock (WP-2.71, P-040; `layeredRock.ts`): 1 reshapes the ground's relief by the rock
   * function's beds, benches where soft rock is stripped onto a harder unit and risers where a
   * hard unit caps a softer one, on dipping and folded bed planes (mesas, buttes, cuestas,
   * hogbacks), in place of the hill country's cuestas, the buttes and the 75 m strata; 0 draws
   * generator 17's cuestas, buttes and strata instead (`LAYERED_ROCK_GENERATOR_17`). The remap
   * is calm where the hill country is (rivers, lakes, coasts, settlements' folds), and weaker
   * where the climate is humid (`LAYERED_ROCK.contactHumid`, `bedHumid`). Needs the geology
   * record (`TileSynthOptions.geology`); without it neither is drawn.
   */
  layeredRemap: 1,
  /**
   * Generator 17's arid landforms (`layeredRemap` 0). Aridity (landform mask x) is remapped from
   * `aridRange` to 0..1. Rock is layered in strata `strataThickness` m thick; each
   * layer is stepped into a bench and a cliff by s ↦ s^p with p from
   * `strataSharpness` (per layer), where the regional layering noise (wavelength
   * `strataRegion` m) is high. Buttes and mesas rise `butteHeight` m from dry plains
   * and plateaus (global slope below `butteFlat`), where fBm noise of wavelength
   * `butteWavelength` m exceeds a threshold that varies over `butteRegion` m.
   */
  aridRange: [0.35, 0.85] as [number, number],
  strataThickness: 75,
  strataSharpness: [1.6, 3.5] as [number, number],
  strataRegion: 30_000,
  butteWavelength: 3500,
  butteRegion: 45_000,
  butteThreshold: 0.3,
  butteDensity: 0.3,
  butteEdge: 0.012,
  butteApron: 0.2,
  butteHeight: 320,
  butteFlat: [0.02, 0.07] as [number, number],
  /**
   * Skerry coasts: where glaciation (landform mask y) is high, ground
   * within `skerryDepth` m of sea level is scaled by `skerryShelf` toward it and
   * rounded knobs `skerryHeight` m tall, first wavelength `skerryWavelength` m, rise
   * through it.
   */
  skerryDepth: 160,
  /**
   * Falls: the river index steps the water surface down the rock
   * layers in pools and drops (PROFILE_TUNING); tiles whose samples
   * are finer than about 1.2–3 strata draw the steps.
   */
  /** Width of the gorge the steps cut, in river widths beyond the bank (plus 60 m). */
  fallGorge: 4,
  /** Deltas build only on ground lower than this (m), fading between the two. */
  deltaHigh: [12, 40] as [number, number],
  /**
   * Reefs: on warm coasts the crest runs `reefDistance` km offshore
   * (varying over 14 km), about `reefWidth` m wide, with a lagoon `reefLagoon` m deep
   * behind it. Coarse tiles fade the reef out below `reefResolve` samples across it.
   */
  reefDistance: [3.5, 8] as [number, number],
  reefWidth: 260,
  reefLagoon: [3, 9] as [number, number],
  reefResolve: 2,
  /**
   * Ragged coasts: first noise wavelength (m), the shore shift (m)
   * the noise aims for, and the amplitude's clamp (m).
   */
  coastWavelength: 3200,
  coastShift: 900,
  coastAmp: [2, 45] as [number, number],
  /**
   * Coastal profile: cliffs on headlands where the coast gains
   * `cliffRelief` m over 1.5 km (fading in between the two), as tall as that gain up to
   * `cliffMax` m, with the land's height near sea level raised to the power
   * `cliffPower` and the sea floor below dropping by the same map over `cliffFoot` of
   * the height. Beaches in coves of coasts gaining less than `beachRelief` m: heights
   * within `beachHeight` m of sea level raised to the power `beachPower`, sand up to
   * `beachSand` m.
   */
  cliffRelief: [25, 70] as [number, number],
  cliffMax: 220,
  cliffPower: 0.3,
  cliffFoot: 0.4,
  beachRelief: [40, 90] as [number, number],
  beachHeight: 6,
  beachPower: 1.8,
  beachSand: 2.5,
  /** Share of the flats between the tides (`water/foreshore.ts`), which need a water plan. */
  foreshore: 1,
  /**
   * Marshes: on ground with aridity below `marshArid` (fading between),
   * global slope below `marshSlope` m/m, up to `marshRise` m above the water table, in
   * patches of about `marshPatch` m; pools from noise of first wavelength `marshPool` m.
   */
  marshArid: [0.2, 0.4] as [number, number],
  marshSlope: [0.002, 0.006] as [number, number],
  marshRise: 3.5,
  marshPatch: 6000,
  marshPool: 380,
  /** River bars: out to this many half-widths beyond the bank, up to this rise above the water (m). */
  barWidths: 1.2,
  barRise: 1.6,
  /** Lake outlines: warp in global cells; aridity over which lakes become salt pans. */
  lakeWarp: 0.9,
  playaArid: [0.45, 0.65] as [number, number],
  /** Green corridor along rivers in dry land: half-width in river widths, clamped (m). */
  greenWidths: 9,
  greenMin: 250,
  greenMax: 2300,
  skerryShelf: 0.12,
  skerryHeight: 44,
  skerryWavelength: 900,
  /** Depth (m) of the skerry shelf where the land proximity reaches 0. */
  skerrySeaDepth: 50,
};

/**
 * The hill country of generator 11 (WP-2.41a and b) as a tuning: with it, the kernel draws
 * generator 11's tiles bit for bit, for comparison (`tools/lowlands.preview.ts`; the render
 * preview's TILE_TUNING).
 */
export const HILL_COUNTRY_GENERATOR_11: Partial<typeof TILE_SYNTH_TUNING> = {
  swellWavelength: [2600, 1100],
  swellProfile: [1, 0],
  swellNook: [480, 0],
  hillRegion: [18_000, 1, 1],
  hillVale: 18,
  hillDowns: 75,
  hillRolling: 38,
  knollHeight: 34,
  knollWavelength: 1100,
  knollSides: [0.04, 0.5, 2.5],
  knollDome: [0, 0.6],
  knollIce: 0.45,
  knollBare: [-0.12, 0.18],
  drumlinHeight: 30,
  foothills: 170,
  dellDepth: 12,
  dellShape: [0.3, 0.55, 0.4],
  torHeight: 14,
  hillLake: [0.15, 0.45],
  microRelief: 0,
  landformStamps: 0,
};

/**
 * Generator 17's layered rock as a tuning: the hill country's cuestas, the arid buttes and the
 * 75 m strata in place of WP-2.71's remap, for comparison (the render preview's TILE_TUNING).
 */
export const LAYERED_ROCK_GENERATOR_17: Partial<typeof TILE_SYNTH_TUNING> = {
  layeredRemap: 0,
  microRelief: 0,
  landformStamps: 0,
};

/**
 * Generator 20's tiles, before WP-2.62's relief at 50 to 500 m (the band-pass gain and the
 * hollows), for comparison (`tools/lowlands.preview.ts`, `OFF=microRelief` in the tools).
 */
export const MICRO_RELIEF_GENERATOR_20: Partial<typeof TILE_SYNTH_TUNING> = {
  microRelief: 0,
  landformStamps: 0,
};

/**
 * Generator 21's tiles, before WP-2.63's landform stamps (the hill country's drumlins and knolls
 * as they were), for comparison (`OFF=stamps` in the tools, `?benchOff=stamps` in the app).
 */
export const LANDFORM_STAMPS_GENERATOR_21: Partial<typeof TILE_SYNTH_TUNING> = {
  landformStamps: 0,
};

/** Deepest level with baked tiles (about 48 m samples at R = 500 km). */
export const MAX_BAKED_LEVEL = 6;

/**
 * The shore of a settlement. The kernel's ragged coast and its skerries move the shoreline by
 * hundreds of meters, which would leave some settlements no ground to stand on. Round a settlement's
 * middle they sink no land under the sea, and the land there stands over high water; past that the
 * coast is its own again, with its coves and bays, and the plan ends at it (`settlements/shore.ts`).
 * High ground keeps its shape.
 */
export const SHORE_HOLD = {
  /** The hold is whole out to this share of the built-up radius */
  share: 0.35,
  /** and this much (m) past it, */
  margin: 50,
  /** at most so far (m), however large the place; */
  most: 250,
  /** then it fades out over this width (m). */
  fade: 200,
  /** The ground's least height over the mean sea: half the tidal range and this much (m). */
  over: 0.5,
  /** From the shoreline the ground rises to that height over this width (m) of its own slope. */
  bank: 60,
  /** Land under the least height keeps this share of its own, so that it is no table. */
  own: 0.3,
  /** Land keeps its height up to this many least heights when the ragged coast or the skerries would sink it, */
  keep: 4,
  /** and this share of what it has above that. */
  above: 0.15,
  /** The sea floor off the held shore falls at most this many times as fast as it would. */
  drop: 4,
  /** Only a settlement whose fold the sea of the global grid comes this near (cells) is held. */
  near: 7,
};

/** How far (m) from its middle a settlement of built-up `radius` holds its shore whole. */
export const shoreHeld = (radius: number): number =>
  Math.min(SHORE_HOLD.share * radius + SHORE_HOLD.margin, SHORE_HOLD.most);

/** Which settlements the global grid's sea comes near, by `SHORE_HOLD.near`. */
function shoresNear(
  settlements: readonly TileSettlement[],
  height: Float32Array,
  n: number,
  radius: number,
  fold: readonly [number, number],
): boolean[] {
  const cell = ((Math.PI / 2) * radius) / n;
  const step = (1.5 * cell) / radius;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const c = new Vec3d();
  const east = new Vec3d();
  const north = new Vec3d();
  const d = new Vec3d();
  return settlements.map((s) => {
    c.set(s.dir[0], s.dir[1], s.dir[2]);
    // Any two directions across the center: which way they point does not matter.
    if (Math.abs(c.y) < 0.9) east.set(c.z, 0, -c.x).normalize();
    else east.set(0, -c.z, c.y).normalize();
    north.set(
      c.y * east.z - c.z * east.y,
      c.z * east.x - c.x * east.z,
      c.x * east.y - c.y * east.x,
    );
    const m = Math.ceil(((s.radius * (1 + fold[1]) + fold[0]) / cell + SHORE_HOLD.near) / 1.5);
    for (let y = -m; y <= m; y++)
      for (let x = -m; x <= m; x++) {
        d.copy(c)
          .addScaled(east, x * step)
          .addScaled(north, y * step)
          .normalize();
        directionToCubeFace(d, uv);
        const i = Math.min(n - 1, Math.floor(uv.u * n));
        const j = Math.min(n - 1, Math.floor(uv.v * n));
        if (height[(uv.face * n + j) * n + i]! <= 0) return true;
      }
    return false;
  });
}

/** Lake level of a sample with no lake nearby. */
export const NO_LAKE = -1e30;
/** The same, in the half-float global table. */
const NO_LAKE_HALF = -60_000;

/** `toHalf`'s one float and its bits: it runs for millions of texels, so it makes nothing. */
const HALF_F32 = new Float32Array(1);
const HALF_U32 = new Uint32Array(HALF_F32.buffer);

/** IEEE half-float bits of x (round to nearest even), for packing global tables. */
export function toHalf(x: number): number {
  HALF_F32[0] = x;
  const b = HALF_U32[0]!;
  const sign = (b >>> 16) & 0x8000;
  const exp = ((b >>> 23) & 0xff) - 127 + 15;
  let mant = b & 0x7fffff;
  if (exp >= 31) return sign | 0x7c00; // overflow → ±inf
  if (exp <= 0) {
    if (exp < -10) return sign; // underflow → ±0
    mant |= 0x800000;
    const shift = 14 - exp;
    let h = mant >>> shift;
    const rem = mant & ((1 << shift) - 1);
    const half = 1 << (shift - 1);
    if (rem > half || (rem === half && h & 1)) h++;
    return sign | h;
  }
  let h = (exp << 10) | (mant >>> 13);
  const rem = mant & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && h & 1)) h++;
  return sign | h;
}

/** Steps of the strata word's s per meter (a signed fixed point in 21 bits: ±32 km). */
export const STRATA_SCALE = 32;
/** The strata word's s bits, and where the rock code starts. */
export const STRATA_S_BITS = 21;
/** Rock codes from here on are intrusions: the code less this is the intrusion's `RockKind`. */
export { STRATA_INTRUSION };
const STRATA_S_MAX = (1 << (STRATA_S_BITS - 1)) - 1;

/** A strata word of s (m) and a rock code (0 none, domain + 1, or `STRATA_INTRUSION` + rock). */
export function encodeStrata(s: number, code: number): number {
  const q = Math.max(-STRATA_S_MAX, Math.min(STRATA_S_MAX, Math.round(s * STRATA_SCALE)));
  return ((q & ((1 << STRATA_S_BITS) - 1)) | (code << STRATA_S_BITS)) >>> 0;
}

/**
 * A sample's `strata` word: s (m), the rock code, the domain (−1 for none, −2 in an intrusion)
 * and, in an intrusion, its rock (−1 elsewhere).
 */
export function decodeStrata(word: number): {
  s: number;
  code: number;
  domain: number;
  rock: number;
} {
  const code = word >>> STRATA_S_BITS;
  const q = (word << (32 - STRATA_S_BITS)) >> (32 - STRATA_S_BITS);
  return {
    s: q / STRATA_SCALE,
    code,
    domain: code === 0 ? -1 : code >= STRATA_INTRUSION ? -2 : code - 1,
    rock: code >= STRATA_INTRUSION ? code - STRATA_INTRUSION : -1,
  };
}

/**
 * The share of lake cells between four cells' centers, of which a, b, c and e are lakes (1) or not:
 * bilinear, with diagonal pairs bridged. Bilinear alone pinches two lake cells that touch only at a
 * corner to a neck a fifth of a cell wide, so a lake along a diagonal valley drew as round ponds
 * strung on a thread; the bridge keeps it a ribbon. On the patch's edges the bridge is no wider
 * than the bilinear share, which the patch beyond the edge has too: a wider one ended in a straight
 * cut on the grid's line, where the relief that calms toward a lake was switched off (WP-2.167).
 */
export const LAKE_SHARE_WGSL = /* wgsl */ `
fn lakeShareOf(a: f32, b: f32, c: f32, e: f32, tx: f32, ty: f32) -> f32 {
  let bilinear = mix(mix(a, b, tx), mix(c, e, tx), ty);
  let k = 1.0 - 4.8 * tx * (1.0 - tx) * ty * (1.0 - ty);
  let bridge = max(a * e * (1.0 - k * abs(tx - ty)), b * c * (1.0 - k * abs(tx + ty - 1.0)));
  return max(bilinear, bridge);
}
`;

/** WGSL: the strata word of s (m) and a rock code (as `encodeStrata`). */
export const STRATA_WGSL = /* wgsl */ `
fn encodeStrata(s: f32, code: u32) -> u32 {
  let q = i32(clamp(round(s * ${STRATA_SCALE}.0), -${STRATA_S_MAX}.0, ${STRATA_S_MAX}.0));
  return (bitcast<u32>(q) & ${(1 << STRATA_S_BITS) - 1}u) | (code << ${STRATA_S_BITS}u);
}
fn strataS(word: u32) -> f32 {
  return f32(bitcast<i32>(word << ${32 - STRATA_S_BITS}u) >> ${32 - STRATA_S_BITS}u) / ${STRATA_SCALE}.0;
}
fn strataCode(word: u32) -> u32 { return word >> ${STRATA_S_BITS}u; }
`;

/** The number a half float's bits hold. */
export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * mant * 2 ** -24;
  if (exp === 31) return mant ? NaN : sign * Infinity;
  return sign * (1 + mant / 1024) * exact.pow(2, exp - 15);
}

export interface TileData {
  key: TileKey;
  /** TILE_STRIDE² physical heights (m). */
  height: Float32Array;
  /** TILE_STRIDE² packed materials (see module doc). */
  material: Uint32Array;
  /** TILE_STRIDE² lake surface heights (m), NO_LAKE where no lake is near. */
  lake: Float32Array;
  /** TILE_STRIDE² stratigraphic coordinates, packed (see the module doc and `decodeStrata`). */
  strata?: Uint32Array;
  /** The big forms that reach the tile (`BigForms.forTile`, WP-2.155), on level 6; most have none. */
  forms?: Float32Array;
  minHeight: number;
  maxHeight: number;
}

/**
 * A tile for `TileSynthesizer.synthesize`: a page to write (or null), whether the CPU reads it,
 * and an entry of the sample pool to copy its full-resolution samples into (WP-2.14b).
 */
export interface TileRequest {
  key: TileKey;
  page: number | null;
  cpu: boolean;
  samples?: number | null;
}

/** What `synthesize` gives for a tile: its data if read back, its page's summary if paged. */
export interface TileResult {
  key: TileKey;
  data: TileData | null;
  summary: PageSummary | null;
}

export interface TileSynthOptions {
  seed: WorldSeed;
  reliefScale: number;
  radius: number;
  /** Biome per global cell. */
  biome: Uint8Array;
  /** Lake depth per global cell (m). */
  lakeDepth: Float32Array;
  /** Eroded height per global cell (m), the CPU copy of the grid's "height" map. */
  height: Float32Array;
  /** Forest base density per global cell, 0..255. */
  forest: Uint8Array;
  /** Treeline height per global cell (physical m). */
  treeline: Float32Array;
  /**
   * The climate stage's prevailing surface wind, east and north components in each
   * tectonic cell's local frame, in the field's own relative scale (0..1, its belts
   * run 0.5 to 1), on the tectonic grid (`world.maps.windEast` and `windNorth`). The
   * tree line's flank shift reads it for the lee shelter (WP-2.108, D-559); each
   * global cell takes the wind of the tectonic cell its center falls in.
   * Absent: the line follows the sun alone, as before.
   */
  windEast?: Float32Array;
  windNorth?: Float32Array;
  /**
   * The valley floor per display cell (physical m; `finish.display.valleyFloor`), as the
   * renderer's climate texture has it. Below its floor a height's Earth-like elevation is
   * compressed by reliefScale, so the tree line's shift (Earth m) moves it by reliefScale per
   * meter there (WP-2.80, D-371). Absent: the shift moves it one for one everywhere.
   */
  valleyFloor?: Float32Array;
  /** Rock per global cell: strata and buttes only on layered rock. Absent: all layered, as before. */
  lithology?: Uint8Array;
  /** Terrain province per global cell: a range's crest age (WP-2.40c). Absent: every range young. */
  province?: Uint8Array;
  /**
   * Closed basins: `BasinCell` per global cell and the salt lake's
   * or playa's level. Absent: lakes in dry land are salt pans,.
   */
  basinCell?: Uint8Array;
  basinLevel?: Float32Array;
  index: RiverIndex;
  /**
   * The water plan's reaches (`water/tileWater.ts`): the kernel carves their valleys, streams
   * included, in place of the index's plain channels. Absent: the rivers as before the plan.
   * `'planned'`: they come later (`plan`), from a plan that reads the bare ground first (`bare`).
   */
  water?: TileWater | 'planned' | null;
  /**
   * The geological record (WP-2.69): the layered rock's remap reads its beds (WP-2.71). Absent:
   * no remap and no stratigraphic coordinate.
   */
  geology?: GeologyRecord;
  tuning?: Partial<typeof TILE_SYNTH_TUNING>;
  /** The chosen natural wonders the kernel shapes; absent: none. */
  wonders?: readonly TileWonder[];
  /**
   * Villages, towns and cities, whose ground the hill country leaves at the global grid's
   * height (WP-2.41: they sit in the folds of the hills, on the ground their plans were made
   * for); absent: none. `tileSettlements` makes them from the graph's list. Every settlement's
   * shore, the hamlets' too, is held over high water (`SHORE_HOLD`), but a village's on piles.
   */
  settlements?: readonly TileSettlement[];
}

/** A settlement the tile kernel's hill country keeps level (WP-2.41), and its shore dry. */
export interface TileSettlement {
  /** Unit direction of its center. */
  dir: readonly [number, number, number];
  /** Built-up radius (m). */
  radius: number;
  /** A hamlet: its shore is held dry, but the hills and all else stay round it as they are. */
  hamlet?: true;
  /** On piles: it holds no shore, which would lift the water it stands over to dry land. */
  piles?: true;
}

/**
 * The graph's settlements for the tile kernel, in the graph's order: villages, towns and cities,
 * whose ground lies level (WP-2.41), then the hamlets.
 */
export function tileSettlements(list: SettlementList): TileSettlement[] {
  const villages = settlementsAtLeast(list, VILLAGE_MIN_POPULATION);
  return Array.from(list.population, (population, i) => ({
    dir: [list.points[i * 3]!, list.points[i * 3 + 1]!, list.points[i * 3 + 2]!],
    radius: builtUpRadius(population),
    ...(i < villages ? {} : { hamlet: true as const }),
    ...(list.flags[i]! & SETTLEMENT_PILES ? { piles: true as const } : {}),
  }));
}

/** The settlements but the hamlets: those whose folds the hills, the stamps and the pools leave. */
export function levelSettlements(list: readonly TileSettlement[]): TileSettlement[] {
  return list.filter((s) => !s.hamlet);
}

/** A natural wonder shaped by the tile kernel. */
export interface TileWonder {
  /** Unit direction of its anchor. */
  dir: readonly [number, number, number];
  /** `WonderKind` (map/graph.ts); kinds without a shape here are ignored. */
  kind: number;
  /** Eroded height at the anchor (m): what the shape stands on. */
  base: number;
}

/**
 * The shapes, Earth's landmarks heightened, in meters.
 * Tepui: a table `tepuiRadius` across its warped outline, `tepuiRise` above the ground,
 * walled over `tepuiWall`. Caldera: a rim `calderaRadius` out, `calderaRim` above the
 * ground, its bowl `calderaDepth` below it holding a lake. Monolith: a dome
 * `monolithRadius` across and `monolithRise` high with near-vertical flanks. Blue hole:
 * a round shaft `blueHoleRadius` across, `blueHoleDepth` deep, in shallow sea.
 */
export const WONDER_SHAPES = {
  tepuiRadius: 3200,
  tepuiRise: 900,
  tepuiWall: 160,
  calderaRadius: 3500,
  calderaRim: 350,
  calderaDepth: 300,
  monolithRadius: 1600,
  monolithRise: 380,
  blueHoleRadius: 280,
  blueHoleDepth: 125,
};

/** Kinds shaped here: tepui, caldera crater lake, monolith, blue hole (`WonderKind`). */
const SHAPED_WONDERS: ReadonlySet<number> = new Set([0, 6, 9, 10]);

/** WGSL for the wonders: `shapeWonders(d, h)` → (height, lake level or NO_LAKE). */
function wondersWgsl(R: number): string {
  const W = WONDER_SHAPES;
  const reach = exact.cos(
    (Math.max(W.tepuiRadius * 1.4 + W.tepuiWall, W.calderaRadius * 2) + 2000) / R,
  );
  return `
fn wonderF(i: u32) -> f32 { return bitcast<f32>(perm[i]); }
// The selected wonders' shapes, on top of the ground:
// (height, lake level or NO_LAKE, least channel floor or NO_LAKE).
fn shapeWonders(d: vec3f, hIn: f32) -> vec3f {
  var h = hIn;
  var lake = NO_LAKE;
  var channel = NO_LAKE;
  for (var i = 0u; i < W_WONDERS; i++) {
    let wa = W_WONDERS_AT + 8u * i;
    let w = vec4f(wonderF(wa), wonderF(wa + 1u), wonderF(wa + 2u), wonderF(wa + 3u));
    let c = dot(d, w.xyz);
    if (c < ${f(reach)}) { continue; }
    let kind = i32(w.w);
    let base = wonderF(wa + 4u);
    let dist = acos(min(c, 1.0)) * R;
    if (kind == 0) {
      // Tepui: sheer sandstone walls round a table with a gentle, rocky top.
      let rr = ${f(W.tepuiRadius)} * (1.0 + 0.22 * noise3(d * (R / 2600.0) + vec3f(4.1, 7.3, 1.9), 512u));
      let top = base + ${f(W.tepuiRise)} + 25.0 * noise3(d * (R / 700.0) + vec3f(1.1, 2.2, 3.3), 0u);
      let wall = 1.0 - smoothstep(rr - ${f(W.tepuiWall)}, rr, dist);
      h = max(h, mix(h, top, wall));
    } else if (kind == 6) {
      // Caldera: a rim falling away outside, a bowl inside holding a crater lake.
      let r = ${f(W.calderaRadius)} * (1.0 + 0.1 * noise3(d * (R / 3000.0) + vec3f(8.2, 0.6, 5.1), 512u));
      let rim = base + ${f(W.calderaRim)};
      let floor = rim - ${f(W.calderaDepth)};
      let x = dist / r;
      if (x < 1.0) {
        h = floor + (rim - floor) * pow(x, 3.0);
        // Water inside the bowl only (x³ < 0.6), so a gorge through the rim drains no lake.
        if (x < 0.84) { lake = floor + 0.6 * (rim - floor); }
      } else {
        h = max(h, rim - (dist - r) * 0.22);
      }
      // A river through the caldera fills its lake and leaves by an outlet:
      // its channel stays under the water inside and starts at the lake's surface through
      // the rim, falling to the valley outside, not a gorge below the lake.
      let level = floor + 0.6 * (rim - floor);
      channel = max(channel, level - 2.0 - max(dist - 0.84 * r, 0.0) * 0.12);
    } else if (kind == 9) {
      // Monolith: a dome with near-vertical flanks over the plain.
      let x = dist / ${f(W.monolithRadius)};
      let rise = ${f(W.monolithRise)} * pow(clamp(1.0 - pow(x, 6.0), 0.0, 1.0), 0.3);
      h = max(h, base + rise + 8.0 * noise3(d * (R / 300.0) + vec3f(6.6, 5.5, 4.4), 0u) * step(x, 1.0));
    } else if (kind == 10) {
      // Blue hole: a round shaft in the shallow sea.
      let wall = 1.0 - smoothstep(${f(W.blueHoleRadius * 0.8)}, ${f(W.blueHoleRadius)}, dist);
      h = mix(h, min(h, -${f(W.blueHoleDepth)}), wall);
    }
  }
  return vec3f(h, lake, channel);
}
`;
}

/**
 * WGSL: `tileSampleDir(face, ix, iy, n)`, the direction of face sample (ix, iy) of n per
 * face edge (needs FACE_WGSL). Shared by the synthesizer and the page kernel (tilePages.ts).
 */
export const TILE_SAMPLE_DIR_WGSL = /* wgsl */ `
// The direction of face sample (ix, iy) of n per face edge, bit for bit the same from
// either face of a seam: the warped coordinate comes from integers, is odd in its
// argument, and is exactly ±1 on an edge, so a sample on the edge is the same vector
// computed from both faces (faceUvDir rounds tan(π/4) and the two faces' 1 − u apart,
// which put the two tiles' edge samples about half a meter apart).
fn warpedCoord(k: i32, n: i32) -> f32 {
  let s = f32(2 * k - n) / f32(n);
  let a = abs(s);
  return sign(s) * select(tan(QUARTER_PI * a), 1.0, a == 1.0);
}
fn tileSampleDir(face: i32, ix: i32, iy: i32, n: i32) -> vec3f {
  return normalize(FACE_NORMAL[face] + warpedCoord(ix, n) * FACE_U[face] + warpedCoord(iy, n) * FACE_V[face]);
}
`;

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** The tiles a bare kernel is made for: its text is a level's own. */
interface BareLevel {
  /** The sample spacing (m) there. */
  spacing: number;
}

/**
 * Whether an octave of wavelength `lambda` (m), which starts to show at `from` samples a wavelength,
 * is nothing at all on the tiles of a bare kernel. The margin is the kernel's rounding.
 */
function fadesOut(lambda: number, bare: BareLevel | null, from: number): boolean {
  return bare !== null && lambda / bare.spacing < 0.999 * from;
}

/**
 * A bare kernel's text with every reader of the global maps, `name(d)`, also as `nameOn(p)`: at a
 * direction already projected onto its face. The kernel reads eight maps at each sample's own.
 */
function readersOnSpots(text: string): string {
  const reader =
    /fn (\w+)\(d: vec3f(, word: u32)?\) -> (\w+) \{\n {2}let face = dirFace\(d\);\n {2}let uv = projectToFace\(d, face\);\n/g;
  return `struct Spot { face: i32, uv: vec2f };
fn spotOf(d: vec3f) -> Spot {
  let face = dirFace(d);
  return Spot(face, projectToFace(d, face));
}
${text.replace(
  reader,
  (_, name: string, word: string | undefined, type: string) =>
    `fn ${name}(d: vec3f${word ?? ''}) -> ${type} { return ${name}On(spotOf(d)${word ? ', word' : ''}); }
fn ${name}On(p: Spot${word ?? ''}) -> ${type} {
  let face = p.face;
  let uv = p.uv;
`,
)}`;
}

/** WGSL for `shoreHold(d, tile)`, where and at what height the settlements' shores are held. */
function shoreHoldWgsl(R: number): string {
  return /* wgsl */ `
// How far the settlements near the sea, hamlets too, hold their shore here (x, 0..1), and the
// height the ground is held at (m, y): where two meet, the mean by their holds.
fn shoreHold(d: vec3f, tile: Tile) -> vec2f {
  var fold = 0.0;
  var sum = vec2f(0.0);
  for (var k = 0u; k < (tile.settleCount >> 16u); k++) {
    let o = (tile.settleStart + k) * SEG_FIELDS;
    if (segs[o + 4u] <= 0.0) { continue; }
    let v = d - vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
    let whole = segs[o + 5u];
    let end = whole + ${f(SHORE_HOLD.fade)};
    let far = end * ${1.001 / R};
    if (dot(v, v) > far * far) { continue; }
    let w = 1.0 - smoothstep(whole, end, length(v) * R);
    fold = max(fold, w);
    sum += vec2f(w * segs[o + 4u], w);
  }
  return vec2f(fold, sum.x / max(sum.y, 1e-6));
}

// How low the ragged coast and the skerries may take ground of height h where the shore is held at
// \`least\`: low land not at all, high land most of the way, the sea floor in proportion.
fn heldLow(h: f32, least: f32) -> f32 {
  if (h < 0.0) { return ${f(SHORE_HOLD.drop)} * h; }
  let top = ${f(SHORE_HOLD.keep)} * least;
  return min(h, top) + ${f(SHORE_HOLD.above)} * max(h - top, 0.0);
}
`;
}

/**
 * WGSL for the hill country (WP-2.41, TILE_SYNTH_TUNING's `hill…`, `knoll…`, `drumlin…`,
 * `cuesta…`): `hillCountry(d, masks, masks2, up, mountain, grad, spacing)`, the height (m) the
 * lowlands' hills add at d, and `settlementFold(d, tile)`, how far the settlements' folds level
 * them there (0..1). Needs the kernel's noise, `resolved`, `hash1`, `pcg3` and `segs`. `bare`:
 * without what a tile of its level cannot draw.
 */
function hillCountryWgsl(
  t: typeof TILE_SYNTH_TUNING,
  R: number,
  bare: BareLevel | null = null,
): string {
  const lost = (lambda: number) => fadesOut(lambda, bare, t.octaveResolve[0]);
  const micro = t.microRelief > 0;
  // With the landform stamps (WP-2.63) the knolls and drumlins are stamps, not fields.
  const stamped = micro && t.landformStamps > 0;
  const [l1, l2] = t.swellWavelength;
  const [top, k] = t.swellProfile;
  const [nookL, nookAmp] = t.swellNook;
  const profiled = k > 0 || nookAmp > 0;
  const [regionL, regionLo, regionHi] = t.hillRegion;
  const [kFoot, kRise, kExp] = t.knollSides;
  const [dome, domeRise] = t.knollDome;
  const [dellLo, dellHi, dellCap] = t.dellShape;
  const [u0, u1, u2, u3] = t.cuestaUplift;
  const cw = t.cuestaWidth * landformScale(R);
  return /* wgsl */ `${
    micro
      ? `
// The band-pass gain the hill country's nooks and dells take (WP-2.62; set by the kernel before
// it calls hillCountry), and the swells' amplitude hillCountry leaves for the fall line.
var<private> mrHillGain: f32 = 0.0;
var<private> mrSwellAmp: f32 = 0.0;`
      : ''
  }
// The folds of the settlements but the hamlets, which come last: 1 within a built-up radius,
// fading to 0 over the fold's margin.
fn settlementFold(d: vec3f, tile: Tile) -> f32 {
  var fold = 0.0;
  for (var k = 0u; k < (tile.settleCount & 0xffffu); k++) {
    let o = (tile.settleStart + k) * SEG_FIELDS;
    let r = segs[o + 3u];
    ${
      bare
        ? `// Past the margin, where the fold is 0, without the root.
    let v = d - vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
    let far = (r * ${f(1 + t.settlementFold[1])} + ${f(t.settlementFold[0])}) * ${1.001 / R};
    if (dot(v, v) > far * far) { continue; }
    let dist = length(v) * R;`
        : 'let dist = length(d - vec3f(segs[o], segs[o + 1u], segs[o + 2u])) * R;'
    }
    fold = max(fold, 1.0 - smoothstep(r, r * ${f(1 + t.settlementFold[1])} + ${f(t.settlementFold[0])}, dist));
  }
  return fold;
}

// Swells: two octaves of smooth noise, their low ground flattened into broad floors and
// saddles and their highs left domed; 0 on the floors, about 1 on the highest tops.${
    profiled
      ? `
// The profile (WP-2.41c) blends the rise from floor to top (s = top) toward an S, so the
// flanks steepen and the tops dome over; above the top the rise goes on at the S's last slope.
// The nooks, a third octave, ride on the flanks and tops and never touch the floors.`
      : ''
  }
fn hillSwell(d: vec3f, spacing: f32) -> f32 {
  let n = 0.7 * noise3(d * (R / ${f(l1)}) + vec3f(37.7, 11.3, 59.1), 512u)${
    lost(l2)
      ? ''
      : `
    + 0.45 * noise3(d * (R / ${f(l2)}) + vec3f(5.9, 83.1, 21.7), 512u) * resolved(${f(l2)}, spacing)`
  };
  let x = (n + ${f(t.swellFloor)}) / 0.62;${
    profiled
      ? `
  var s = 0.5 * (x + sqrt(x * x + 0.01));
  let u = s / ${f(top)};
  s = ${f(top)} * (${f(1 - k)} * u + ${f(k)} * select(1.0, u * u * (3.0 - 2.0 * u), u < 1.0));${
    nookAmp > 0 && !lost(nookL)
      ? `
  s += ${f(nookAmp)}${micro ? ` * (1.0 + mrHillGain * ${f(microBand(nookL))})` : ''} * noise3(d * (R / ${f(nookL)}) + vec3f(61.3, 17.9, 33.1), 512u)
    * resolved(${f(nookL)}, spacing) * smoothstep(0.08, 0.45, s);`
      : ''
  }
  return max(s, 0.0) * resolved(${f(l1)}, spacing);`
      : `
  return 0.5 * (x + sqrt(x * x + 0.01)) * resolved(${f(l1)}, spacing);`
  }
}

// Knolls: the noise's high lobes as domes with steep sides and rounded tops, 0..1, in patches
// where the rock lies bare (elsewhere sand and bog cover it).
fn hillKnolls(d: vec3f, spacing: f32) -> f32 {
  let n = noise3(d * (R / ${f(t.knollWavelength)}) + vec3f(19.3, 7.1, 44.9), 512u)
    + 0.45 * noise3(d * (R / ${f(t.knollWavelength * 0.46)}) + vec3f(2.3, 61.7, 9.9), 512u)
      * resolved(${f(t.knollWavelength * 0.46)}, spacing);
  let k = clamp((n - ${f(kFoot)}) / ${f(kRise)}, 0.0, 1.0);
  let bare = smoothstep(${f(t.knollBare[0])}, ${f(t.knollBare[1])}, noise3(d * (R / ${f(t.knollPatch)}) + vec3f(6.1, 33.3, 70.7), 512u));
  ${dome > 0 ? 'var' : 'let'} knob = 1.0 - pow(1.0 - k, ${f(kExp)});${
    dome > 0
      ? `
  // A dome that keeps rising over the lobe, so the knob's top is round, not a table.
  knob = mix(knob, clamp((n - ${f(kFoot)}) / ${f(domeRise)}, 0.0, 1.0), ${f(dome)});`
      : ''
  }
  return knob * bare * resolved(${f(t.knollWavelength)}, spacing);
}

// Drumlins: whalebacks on a jittered lattice (q in lattice units), elongated along the ice's
// flow f (unit, tangent), blunt up-ice and tapering down-ice; 0..about 1.
fn hillDrumlins(q: vec3f, f: vec3f) -> f32 {
  let cell = floor(q);
  var sum = 0.0;
  for (var k = 0; k < 27; k++) {
    let o = vec3f(f32(k % 3 - 1), f32((k / 3) % 3 - 1), f32(k / 9 - 1));
    let lc = cell + o;
    let hh = pcg3(bitcast<vec3u>(vec3i(lc)) + vec3u(0x5bd1u, 0x2c1bu, 0x7f4au));
    if (f32(hh.y >> 16u) / 65535.0 > 0.85) { continue; }
    let dlt = q - (lc + vec3f(hh & vec3u(0xffffu)) / 65535.0);
    let a = dot(dlt, f);
    let c2 = max(dot(dlt, dlt) - a * a, 0.0);
    let len = select(0.95, 0.45, a < 0.0);
    let e = a * a / (len * len) + c2 / 0.07;
    let b = max(1.0 - e, 0.0);
    sum += (0.6 + 0.4 * f32(hh.z >> 16u) / 65535.0) * b * sqrt(b);
  }
  return (1.0 - exp(-1.4 * sum)) / 0.753;
}

// Cuestas: layered rock tilted away from the range whose uplift reaches here, stepped along the
// uplift's contours (x̂, the distance a Gaussian profile of the assumed width and peak gives):
// each bed's hard cap stands as a steep face toward the range and a long back falling toward
// the basin, a vale at its foot; ravines notch the face. Height (m).
fn hillCuestas(d: vec3f, up: f32, hard: f32, spacing: f32) -> f32 {
  let x = ${f(cw)} * sqrt(max(log(${f(t.cuestaPeak)} / max(up, 1.0)), 0.0));
  let phi = x / ${f(t.cuestaSpacing)}
    + 0.35 * noise3(d * (R / 15000.0) + vec3f(3.1, 47.9, 15.3), 512u)
    + ${f(t.cuestaRavines)} * (noise3(d * (R / 700.0) + vec3f(71.3, 2.9, 38.7), 512u) * resolved(700.0, spacing)
      + 0.35 * noise3(d * (R / 270.0) + vec3f(9.7, 40.1, 3.3), 512u) * resolved(270.0, spacing));
  let k = floor(phi);
  let fr = phi - k;
  let fw = min(max(${f(t.cuestaFace)}, 2.5 * spacing) / ${f(t.cuestaSpacing)}, 0.6);
  let p = smoothstep(0.0, fw, fr) * (1.0 - smoothstep(fw, 1.0, fr));
  let thick = 0.35 + 0.9 * hash1(k + 7.0);
  let escarp = select(1.0, ${f(t.escarpment[1])}, hash1(k + 1301.0) < ${f(t.escarpment[0])});
  return ${f(t.cuestaStep)} * thick * escarp * mix(0.25, 1.0, smoothstep(0.62, 0.85, hard)) * p;
}

// The lowlands' hills at d (m), by kind: see TILE_SYNTH_TUNING's hill country.
fn hillCountry(d: vec3f, m1: vec4f, m2: vec4f, up: f32, mountain: f32, grad: vec3f, spacing: f32) -> f32 {
  let low = 1.0 - mountain;
  if (low <= 0.0) { return 0.0; }
  let lay = smoothstep(0.3, 0.7, m2.y);
  let hard = m2.w;
  let ice = smoothstep(0.45, 0.85, m1.y);
  // Knolls where old hard rock lies bare, highest where the ice scoured it; drumlins in soft
  // ground in a belt toward the ice's former edge (the cold ground's glaciation falling off),
  // till plains beyond it.
  let knollW = (1.0 - lay) * smoothstep(0.55, 0.8, hard) * smoothstep(0.6, 0.9, m2.z);
  let drumW = (1.0 - lay) * (1.0 - smoothstep(0.3, 0.55, hard))
    * smoothstep(0.4, 0.62, m1.y) * (1.0 - 0.8 * smoothstep(0.86, 0.97, m1.y));
  let rollW = max(1.0 - lay - knollW - drumW, 0.0)
    * (1.0 - smoothstep(${f(t.hillArid[0])}, ${f(t.hillArid[1])}, m1.x));
  let band = lay * smoothstep(${f(u0)}, ${f(u1)}, up) * (1.0 - smoothstep(${f(u2)}, ${f(u3)}, up));
  let foot = (1.0 - lay) * smoothstep(${f(t.foothillUplift[0])}, ${f(t.foothillUplift[1])}, up);
  ${regionLo !== 1 || regionHi !== 1 ? 'var' : 'let'} swellAmp = band * mix(${f(t.hillVale)}, ${f(t.hillDowns)}, smoothstep(0.35, 0.6, hard))
    + knollW * ${f(t.knollSwell)} + drumW * ${f(t.drumlinSwell)} + rollW * ${f(t.hillRolling)}
    + foot * ${f(t.foothills)};${
      regionLo !== 1 || regionHi !== 1
        ? `
  // Hillier districts and open vales between them (WP-2.41c).
  swellAmp *= mix(${f(regionLo)}, ${f(regionHi)},
    smoothstep(-0.05, 0.35, noise3(d * (R / ${f(regionL)}) + vec3f(44.4, 71.9, 12.5), 512u)));`
        : ''
    }
  var hills = 0.0;
  var shape = 0.0;${micro ? '\n  mrSwellAmp = swellAmp * low;' : ''}
  if (swellAmp > 0.0) {
    shape = hillSwell(d, spacing);
    hills += swellAmp * shape;
  }${
    bare && stamped
      ? ''
      : `
  if (${stamped ? 'false' : 'knollW > 0.0'}) {
    let knob = hillKnolls(d, spacing);
    hills += knollW * mix(${f(t.knollIce)}, 1.0, ice) * ${f(t.knollHeight)} * knob;
    shape = max(shape, knob);
  }
  let drumRes = resolved(${f(t.drumlinSpacing)}, spacing);
  if (${stamped ? 'false' : 'drumW > 0.0 && drumRes > 0.0'}) {
    // The ice flowed toward the equator and downhill.
    let eq = vec3f(0.0, -sign(d.y), 0.0) + d * abs(d.y);
    let gl = length(grad);
    var flow = eq / max(length(eq), 1e-4)
      - grad / max(gl, 1e-6) * 0.6 * smoothstep(0.002, 0.01, gl);
    flow = flow - d * dot(flow, d);
    flow = select(normalize(cross(vec3f(0.0, 1.0, 0.0), d) + vec3f(1e-7, 0.0, 0.0)),
      flow / max(length(flow), 1e-6), length(flow) > 1e-3);
    hills += drumW * ${f(t.drumlinHeight)} * drumRes * hillDrumlins(d * (R / ${f(t.drumlinSpacing)}), flow);
  }`
  }${
    lost(800) && dellLo > 0 && t.torHeight === 0
      ? ''
      : `
  // Dells: hollows let into the hillsides; tors on the knolls' tops where torHeight > 0.
  let hilly = min(swellAmp / 30.0 + knollW, 1.0);
  if (hilly > 0.0) {
    let dn = noise3(d * (R / 800.0) + vec3f(8.3, 29.9, 4.1), 512u) * resolved(800.0, spacing);
    hills -= min(${f(t.dellDepth)}, ${f(dellCap)} * hills)${micro ? ` * (1.0 + mrHillGain * ${f(microBand(800))})` : ''} * hilly * smoothstep(${f(dellLo)}, ${f(dellHi)}, dn)
      * smoothstep(0.15, 0.4, shape);
${
  t.torHeight > 0
    ? `    let tn = noise3(d * (R / 420.0) + vec3f(55.1, 13.7, 90.3), 512u) * resolved(420.0, spacing);
    hills += ${f(t.torHeight)} * knollW * smoothstep(0.75, 0.95, hard) * smoothstep(0.45, 0.65, tn)
      * smoothstep(0.35, 0.7, shape);`
    : ''
}
  }`
  }
  hills *= low;${
    t.layeredRemap > 0
      ? ''
      : `
  if (band > 0.0) {
    hills += low * band * hillCuestas(d, up, hard, spacing);
  }`
  }
  return hills;
}
`;
}
/**
 * All that the text of a synthesizer's kernels hangs on: no world's own numbers, which the kernels
 * read from `perm` (`worldWords`). Worlds of one size share their kernels, so that a build may have
 * them compiled before it knows its world (`warmTileKernels`) and a browser keeps them for the next.
 */
export interface TileKernelShape {
  /** Global grid cells per face edge, and the planet's radius (m). */
  n: number;
  radius: number;
  reliefScale: number;
  tuning: typeof TILE_SYNTH_TUNING;
  /** The geological record's cells per face edge; null without the layered remap. */
  geologyN: number | null;
  /** Whether a unit of this world has beds that tiles this coarse (`ALWAYS_BEDS`) draw. */
  wideBeds: (spacing: number) => boolean;
  /** Whether the kernel draws a water plan, and its pools. */
  planned: boolean;
  pools: boolean;
  /** Whether the closed basins come with the drainage. */
  basins: boolean;
}

/** Whether a tuning draws the relief at 50 to 500 m, and the landform stamps. */
const reliefOf = (t: typeof TILE_SYNTH_TUNING): { micro: boolean; stamps: boolean } => {
  // Relief at 50 to 500 m (WP-2.62): with the hill country, whose calm it shares.
  const micro = t.hillRelief > 0 && t.microRelief > 0;
  // The landform stamps (WP-2.63): with the relief at 50 to 500 m, whose calm they share.
  return { micro, stamps: micro && t.landformStamps > 0 };
};

/** The longest wavelength (m) of the detail's octaves. */
const firstWavelength = (t: typeof TILE_SYNTH_TUNING, n: number, radius: number): number =>
  (t.firstOctaveCells * ((Math.PI / 2) * radius)) / n;

/** Where a world's own words stand in `perm`: after the noise tables. */
const worldAt = (s: Pick<TileKernelShape, 'geologyN'>): number =>
  PERMUTATION_SIZE * (s.geologyN === null ? 2 : 3);

/** The words of `worldWords` before the wonders'. */
const WORLD_WORDS = 32;

/**
 * A world's own numbers for its kernels, after the noise tables in `perm`: the canopy's seed, the
 * landform stamps' salts, where the packed record's parts stand, the wonders. `then` holds the
 * record, which follows at once; the wonders come last.
 */
function worldWords(
  seed: WorldSeed,
  salts: StampLayout,
  wonders: readonly TileWonder[],
  at: number,
  then: ReturnType<typeof packLayeredRock> | null,
): Uint32Array {
  const list = wonders.filter((w) => SHAPED_WONDERS.has(w.kind));
  const record = at + WORLD_WORDS;
  const wondersAt = record + (then?.words.length ?? 0);
  const out = new Uint32Array(wondersAt - at + 8 * list.length);
  out[0] = canopySeed(seed) >>> 0;
  out[1] = list.length;
  out[2] = wondersAt;
  if (then) {
    const { domains, units, columns, intrusions } = then.layout;
    out.set(
      [domains, units, columns, intrusions].map((o) => record + o),
      3,
    );
    out.set(then.words, WORLD_WORDS);
  }
  out.set([...salts.salt, salts.swarmSalt, salts.clusterSalt, salts.districtSalt].flat(), 7);
  const f32 = new Float32Array(out.buffer);
  list.forEach((w, i) => f32.set([...w.dir, w.kind, w.base], wondersAt - at + 8 * i));
  return out;
}

/** WGSL: the words of `worldWords` as private variables, which `readWorld()` fills. */
const worldWgsl = (at: number): string => {
  const salt = (w: number) => `vec3u(perm[${w}u], perm[${w + 1}u], perm[${w + 2}u])`;
  return /* wgsl */ `
var<private> W_CANOPY: u32;
var<private> W_WONDERS: u32;
var<private> W_WONDERS_AT: u32;
var<private> W_DOMAINS: u32;
var<private> W_UNITS: u32;
var<private> W_COLUMNS: u32;
var<private> W_INTRUSIONS: u32;
// The landform stamps' salts (landformStamps.ts).
var<private> LS_SALT: array<vec3u, 4>;
var<private> LS_SWARM: vec3u;
var<private> LS_CLUSTER: vec3u;
var<private> LS_DISTRICT: vec3u;
fn readWorld() {
  W_CANOPY = perm[${at}u];
  W_WONDERS = perm[${at + 1}u];
  W_WONDERS_AT = perm[${at + 2}u];
  W_DOMAINS = perm[${at + 3}u];
  W_UNITS = perm[${at + 4}u];
  W_COLUMNS = perm[${at + 5}u];
  W_INTRUSIONS = perm[${at + 6}u];
${[0, 1, 2, 3].map((k) => `  LS_SALT[${k}] = ${salt(at + 7 + 3 * k)};`).join('\n')}
  LS_SWARM = ${salt(at + 19)};
  LS_CLUSTER = ${salt(at + 22)};
  LS_DISTRICT = ${salt(at + 25)};
}
`;
};

/** On tiles sampled at least so finely (m) the kernel has the beds, whether a unit draws any or not. */
const ALWAYS_BEDS = 100;

/** The WGSL of the drawing kernel, or of a bare one, for worlds of one shape. */
export function tileKernelText(shape: TileKernelShape, bare: BareLevel | null): string {
  const { n, radius: R, tuning: t, planned, pools, basins } = shape;
  const { micro, stamps } = reliefOf(t);
  const layeredWgsl = (spacing: number | null) =>
    shape.geologyN === null
      ? `fn layeredRemap(d: vec3f, h: f32, ground: f32, kBed: f32, kContact: f32, spacing: f32) -> vec3f { return vec3f(0.0); }`
      : layeredRockWgsl({
          n: shape.geologyN,
          radius: R,
          at: {
            cells: `${worldAt(shape) + WORLD_WORDS}u`,
            domains: 'W_DOMAINS',
            units: 'W_UNITS',
            columns: 'W_COLUMNS',
            intrusions: 'W_INTRUSIONS',
          },
          noiseBase: 2 * PERMUTATION_SIZE,
          spacing,
          beds: spacing === null || spacing <= ALWAYS_BEDS || shape.wideBeds(spacing),
        });
  /** Text of the drawing kernel alone, and of the bare one alone. */
  const drawn = (text: string) => (bare ? '' : text);
  const only = (text: string) => (bare ? text : '');
  const drawnWater = !bare && planned;
  const smooth = !bare && pools;
  const kettles = !bare && stamps && !pools;
  const rises = stamps && (!bare || stampsRise(bare.spacing));
  // The hollows along the fall line: none of their waves is longer.
  const hollows =
    micro && !fadesOut(MICRO_RELIEF.hollowWavelength[1], bare, MICRO_RELIEF.resolve[0]);
  // What the drawing kernel works out where it is read, the bare one keeps.
  const at = (reader: string) => (bare ? `${reader}On(here)` : `${reader}(d)`);
  const lakeShare = 'lakeShare';
  // The drawing kernel is not exact: compilers rewrite its sums by the text round them. Kept in one
  // place, these masks move heights by half a millimeter, and with them the roads (WP-2.175).
  const masks2 = bare ? 'masks2' : 'landformMasks2(d)';
  const foldHere = 'foldHere';
  // Calm by rivers, in lakes and on their shores, by the sea and on the lowest ground.
  const calm = `hillRiver
      * (1.0 - smoothstep(${f(t.hillLake[0])}, ${f(t.hillLake[1])}, ${lakeShare}))
      * (1.0 - smoothstep(${f(t.hillCoast[0])}, ${f(t.hillCoast[1])}, masks.w))
      * smoothstep(1.0, 12.0, base)`;
  const calmHere = bare ? 'calmHere' : calm;
  // The biome's noise: where the global cell of a sample is read, and how its lakes' shores wander.
  const jitter = `  // Biome from the global cell under a noise-jittered position (about one cell),
  // so biome borders are organic rather than 1.5 km steps.
  let cellAngle = 2.0 * QUARTER_PI / f32(N);
  var jit = vec3f(0.0);
  var jf = R / (1.5 * LAMBDA0);
  var ja = 0.8;
  for (var o = 0; o < 3; o++) {
    let jq = d * jf;
    var jn = vec3f(0.0);
    for (var k = 0; k < 3; k++) {
      jn[k] = noise3(jq + select(select(vec3f(0.0, 47.3, 0.0), vec3f(31.7, 0.0, 0.0), k == 1), vec3f(0.0), k == 0), 512u);
    }
    jit += ja * jn;
    jf *= 2.7;
    ja *= 0.55;
  }
`;
  const patches = `    let patches = smoothstep(-0.2, 0.2, noise3(d * (R / ${f(t.marshPatch)}) + vec3f(5.7, 2.3, 9.4), 512u));
`;
  const coast = `  let coastW = select(smoothstep(0.55, 0.95, masks.w), smoothstep(0.3, 0.8, masks.z), base <= 0.0)
    * select(1.0, 0.0, lakeLevel > NO_LAKE * 0.5);
`;
  const text = /* wgsl */ `${FACE_WGSL}${gridWgsl(n)}${worldWgsl(worldAt(shape))}
struct Tile { face: i32, level: i32, x: i32, y: i32, segStart: u32, segCount: u32, octaves: u32,
  deltaStart: u32, deltaCount: u32, settleStart: u32, settleCount: u32,
  // A bare tile has no rivers: segStart is the first sample its part begins at, along x in
  // the low half and along y in the high one, and segCount the part's samples a side.
  // The water plan's block (water/tileWater.ts) and its pools' (water/pools.ts): their first words
  // in segs. For a bare tile, water is 1 where its freeboard is asked.
  water: u32, pools: u32,
  // 1 where the coast has its foreshore: with the plan's tide (water/foreshore.ts). For a tile's
  // freeboard, high water (m), as the bits of an f32.
  tide: u32 };
@group(0) @binding(0) var<storage, read> perm: array<u32>;
@group(0) @binding(1) var<storage, read> gHeight: array<f32>;
@group(0) @binding(2) var<storage, read> gUplift: array<f32>;
@group(0) @binding(3) var<storage, read> gMaterial: array<u32>;
/** Word w (0..4) of global cell c: material 0, level | treeline 1, stamp gates 2-3,
 * the prevailing wind (east | north half floats) 4 (WP-2.108, D-559). */
fn matWord(c: i32, w: i32) -> u32 { return gMaterial[c * 5 + w]; }
@group(0) @binding(4) var<storage, read> segs: array<f32>;
@group(0) @binding(5) var<storage, read> tiles: array<Tile>;
${bare ? '// Per sample: height.' : '// Per sample: height and lake level (f32 bits), material, strata (encodeStrata).'}
@group(0) @binding(6) var<storage, read_write> outSample: array<${bare ? 'f32' : 'vec4u'}>;
@group(0) @binding(7) var<storage, read> gMasks: array<vec2u>;
${bare ? NOISE_COMPACT_WGSL : NOISE_WGSL}
${STRATA_WGSL}
${LANDFORM_MASK_WGSL}
${snowLineWgsl('W_CANOPY')}
${SPLINE_PATCH_WGSL}
${splineSamplerWgsl('sampleHeight', 'gHeight')}
${splineSamplerWgsl('sampleUplift', 'gUplift')}

const R: f32 = ${f(R)};
const RELIEF: f32 = ${f(shape.reliefScale)};
const STRIDE: i32 = ${TILE_STRIDE};
const BORDER: i32 = ${TILE_BORDER};
const TEXELS: f32 = ${f(TILE_TEXELS)};
const LAMBDA0: f32 = ${f(firstWavelength(t, n, R))};
const SEG_FIELDS: u32 = ${RIVER_SEGMENT_FIELDS}u;
const TWO_PI: f32 = 6.283185307;
const NO_LAKE: f32 = ${NO_LAKE};
const NO_LAKE_HALF: f32 = ${f(NO_LAKE_HALF)};
const RIVER_REACH: f32 = ${f(t.riverReach)};
${wondersWgsl(R)}

${TILE_SAMPLE_DIR_WGSL}

// Lake surface near d: the highest level among the 3×3 global cells around d's cell
// whose centers lie within about one cell of d, or NO_LAKE.
fn lakeLevelAt(d: vec3f${only(', here: Spot')}) -> f32 {
  let c0 = ${at('dirCell')};
  let reach = cos(1.1 * 2.0 * QUARTER_PI / f32(N));
  var level = NO_LAKE;
  for (var k = -1; k < 8; k++) {
    var c = c0;
    if (k >= 0) { c = neighbor(c0, k); }
    if (c < 0) { continue; }
    let l = unpack2x16float(matWord(c, 1)).x;
    if (l > NO_LAKE_HALF * 0.5 && l > level && dot(cellDir(c), d) > reach) { level = l; }
  }
  return level;
}

${LAKE_SHARE_WGSL}
// Share of lake cells around d (the lake bit of the global material).
fn lakeFraction(d: vec3f) -> f32 {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  let fi = uv.x * f32(N) - 0.5;
  let fj = uv.y * f32(N) - 0.5;
  let i0 = i32(floor(fi));
  let j0 = i32(floor(fj));
  let tx = fi - floor(fi);
  let ty = fj - floor(fj);
  let a = f32((matWord(wrapCellSafe(face, i0, j0), 0) >> 16u) & 1u);
  let b = f32((matWord(wrapCellSafe(face, i0 + 1, j0), 0) >> 16u) & 1u);
  let c = f32((matWord(wrapCellSafe(face, i0, j0 + 1), 0) >> 16u) & 1u);
  let e = f32((matWord(wrapCellSafe(face, i0 + 1, j0 + 1), 0) >> 16u) & 1u);
  return lakeShareOf(a, b, c, e, tx, ty);
}

${drawn(`// The biome of the nearest land cell among the 5×5 around d; with none, one by
// latitude. Land the tiles raise over global sea cells (islets,
// coastal ground) would otherwise take the sea's color.
fn landBiomeNear(d: vec3f) -> u32 {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  let i0 = i32(floor(uv.x * f32(N)));
  let j0 = i32(floor(uv.y * f32(N)));
  var best = 0u;
  var bestDot = -2.0;
  for (var k = 0; k < 25; k++) {
    let c = wrapCellSafe(face, i0 + k % 5 - 2, j0 + k / 5 - 2);
    let b = matWord(c, 0) & 0xffu;
    let dd = dot(cellDir(c), d);
    if (b > ${Biome.SeaIce}u && ((matWord(c, 0) >> 16u) & 1u) == 0u && dd > bestDot) {
      best = b;
      bestDot = dd;
    }
  }
  if (bestDot > -2.0) { return best; }
  let lat = abs(d.y);
  return select(select(${Biome.Tundra}u, ${Biome.TemperateGrassland}u, lat < 0.82), ${Biome.Savanna}u, lat < 0.42);
}
`)}
fn heightAt(d: vec3f) -> f32 {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  return sampleHeight(face, uv.x, uv.y);
}
${drawn(`// The heights a radians off d along e and back, then along n and back. In a loop, as every
// helper asked for more than once: a compiler lays each call out anew (WP-2.175).
fn heightRing(d: vec3f, e: vec3f, n: vec3f, a: f32) -> vec4f {
  var z = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let step = select(a, -a, (k & 1) == 1);
    z[k] = heightAt(normalize(d + step * select(e, n, k > 1)));
  }
  return z;
}
`)}fn upliftAt(d: vec3f) -> f32 {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  return sampleUplift(face, uv.x, uv.y);
}

// |x| with its crease rounded over ±eps (WP-2.40): equal to |x| − eps far from zero, 0 at zero.
fn softAbs(x: f32, eps: f32) -> f32 {
  return sqrt(x * x + eps * eps) - eps;
}

// How much of an octave of wavelength lambda a tile of this sample spacing keeps (WP-2.40).
fn resolved(lambda: f32, spacing: f32) -> f32 {
  return smoothstep(${f(t.octaveResolve[0])}, ${f(t.octaveResolve[1])} + 1e-6, lambda / spacing);
}

// The crease's rounding in noise units for an octave of wavelength lambda (WP-2.40), on a range
// of crest age 0 (young) to 1 (old) (WP-2.40c).
fn crestEps(lambda: f32, spacing: f32, age: f32) -> f32 {
  let width = max(mix(${f(t.crestRound[0])}, ${f(t.crestRound[1])}, age),
    mix(${f(t.crestSamples[0])}, ${f(t.crestSamples[1])}, age) * spacing);
  return ${f(t.crestSlope)} * width / lambda;
}

// Ridged noise for high mountains: crests where the noise crosses zero, squared to sharpen them,
// the crease rounded over eps.
fn alpineRidge(q: vec3f, eps: f32) -> f32 {
  let r = 1.0 - softAbs(noise3(q, 0u), eps);
  return r * r;
}

fn hash1(k: f32) -> f32 {
  return f32(pcg3(vec3u(bitcast<u32>(i32(k)), 0x9e37u, 0x79b9u)).x & 0xffffu) / 65535.0;
}

fn pcg3(v0: vec3u) -> vec3u {
  var v = v0 * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

// Erosion filter: Gabor waves varying along t (across the slope), on a jittered 3D lattice.
// Returns the wave sum and its sine sum (the derivative along t is −2π × the latter${only(', left out without more')}).
fn gully(q: vec3f, t: vec3f, salt: u32${only(', more: bool')}) -> vec2f {
  let cell = floor(q);
  var sum = 0.0;
  var dsum = 0.0;
  var wsum = 0.0;
  for (var k = 0; k < 27; k++) {
    let o = vec3f(f32(k % 3 - 1), f32((k / 3) % 3 - 1), f32(k / 9 - 1));
    let lc = cell + o;
    let h = pcg3(bitcast<vec3u>(vec3i(lc)) + vec3u(salt));
    let jitter = vec3f(h & vec3u(0xffffu)) / 65535.0;
    let dlt = q - (lc + jitter);
    let w = exp(-2.0 * dot(dlt, dlt));
    let phase = TWO_PI * dot(dlt, t);
    sum += w * cos(phase);
    ${only('if (more) { ')}dsum += w * sin(phase);${only(' }')}
    wsum += w;
  }
  return vec2f(sum, dsum) / max(wsum, 1e-6);
}

${shoreHoldWgsl(R)}
${t.hillRelief > 0 ? hillCountryWgsl(t, R, bare) : ''}
${micro ? microReliefWgsl(R) : ''}
${
  stamps
    ? `${landformStampsWgsl(stampLayout(0, n, R), { ...(bare ? { spacing: bare.spacing, slope: hollows } : {}), salts: 'given' })}
// The stamps' gates (words 2 and 3 of the global material) and a kettle's anchor (WP-2.63).
fn stampGate(c: i32) -> vec2u { return vec2u(matWord(c, 2), matWord(c, 3)); }
${drawn(`// The anchor is the ground the tiles draw at the center, as near as a function of the center
// alone gets it: the global grid's height, the detail's octaves down to ${f(t.stampAnchorWavelength)} m and the hill
// country's swells, at full calm. A pond's level must be the same in every sample and tile; the
// rest of the ground, finer and calmer, the kettle's banks take up (landforms.ts, kettleGround).
fn stampAnchor(c: vec3f) -> f32 {
  let base = heightAt(c);
  let e0 = normalize(cross(vec3f(0.0, 1.0, 0.0), c) + vec3f(1e-7, 0.0, 0.0));
  let n0 = cross(c, e0);
  let dl = 0.5 * QUARTER_PI * 2.0 / f32(N);
  let near4 = heightRing(c, e0, n0, dl);
  let he = near4.x - near4.y;
  let hn = near4.z - near4.w;
  let grad = (he * e0 + hn * n0) / (2.0 * dl * R);
  let slope = length(grad);
  let up = upliftAt(c);
  let mountain = smoothstep(500.0, 2500.0, up);
  let lowland = mix(${f(t.lowlandDetail)}, 1.0, smoothstep(${f(t.flatSlope[0])}, ${f(t.flatSlope[1])}, slope));
  let ring = ${f(t.positionRing)} * 2.0 * QUARTER_PI / f32(N);
  let far4 = heightRing(c, e0, n0, ring);
  let ringMean = 0.25 * (far4.x + far4.y + far4.z + far4.w);
  let relScale = ${f(t.positionScale)} + ${f(t.positionSlope)} * slope * ring * R;
  let position = smoothstep(-1.0, 1.0, (base - ringMean) / relScale);
  let a0 = (${f(t.detailPlains)} * lowland + ${f(t.detailPerUplift)} * max(up, 0.0)) * RELIEF
    * ${f(LANDFORM.gain)} * mix(${f(t.valleyDetail)}, ${f(t.ridgeDetail)}, position);
  var detail = 0.0;
  var lambda = LAMBDA0;
  for (var o = 0u; o < 16u; o++) {
    if (lambda < ${f(t.stampAnchorWavelength)}) { break; }
    let q = c * (R / lambda) + f32(o) * vec3f(17.31, 9.17, 3.71);
    detail += a0 * pow(lambda / LAMBDA0, ${f(t.roughness)}) * noise3(q, 0u);
    lambda *= 0.5;
  }
  var hills = 0.0;${
    t.hillRelief > 0
      ? `
  // hillCountry() sets the hollows' swell amplitude for the sample: keep the sample's.
  let keep = mrSwellAmp;
  hills = ${f(t.hillRelief)} * hillCountry(c, landformMasks(c), landformMasks2(c), up, mountain, grad, ${f(t.stampAnchorWavelength / 2)});
  mrSwellAmp = keep;`
      : ''
  }
  return base + detail + hills;
}`)}`
    : ''
}

${layeredWgsl(bare?.spacing ?? null)}

${drawnWater ? tileWaterWgsl({ stride: TILE_STRIDE, border: TILE_BORDER }) : ''}
${drawnWater && t.foreshore > 0 ? foreshoreWgsl(f) : ''}
${smooth ? poolsWgsl(stamps ? 'stampAnchor' : null) : ''}
${drawn(`// River channels: every segment within reach cuts the ground down to
// its channel, whose water surface comes from the river index's profile and never
// rises downstream. Each segment lowers h by its own share, so where channels meet
// the deeper one wins without a seam, and carving never raises the ground.
fn carveRivers(d: vec3f, h: f32, tile: Tile, stepped: f32) -> f32 {
  var cut = 0.0;
  for (var s = 0u; s < tile.segCount; s++) {
    let o = (tile.segStart + s) * SEG_FIELDS;
    let sA = segs[o + 8u];
    if (sA > ${f(NO_SURFACE * 0.5)}) { continue; }
    let a = vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
    let b = vec3f(segs[o + 3u], segs[o + 4u], segs[o + 5u]);
    let ab = b - a;
    let tt = clamp(dot(d - a, ab) / max(dot(ab, ab), 1e-20), 0.0, 1.0);
    let dist = length(d - (a + tt * ab)) * R;
    if (dist >= RIVER_REACH) { continue; }
    let w = mix(segs[o + 6u], segs[o + 7u], tt);
    let smoothSurf = mix(sA, segs[o + 9u], tt);
    let surf = mix(smoothSurf, mix(segs[o + 10u], segs[o + 11u], tt), stepped);
    let half = 0.5 * w;
    let depth = ${f(CHANNEL_DEPTH.base)} + ${f(CHANNEL_DEPTH.perWidth)} * w;
    var c = 0.0;
    if (dist < half) {
      let x = dist / half;
      c = surf - depth * (1.0 - x * x);
    } else {
      // The steps cut a gorge a few widths across; the valley beyond keeps its slope.
      let banks = mix(surf, smoothSurf, smoothstep(half, half + ${f(t.fallGorge)} * w + 60.0, dist));
      c = banks + (dist - half) * ${f(t.bankSlope)};
      // Floodplain: wide, slow rivers and oxbows lie in a flat meander
      // belt, the ground lowered to a little above the water out to a few widths and
      // rising at the bluffs beyond. It only lowers, as the carve does.
      let segLen = max(length(ab) * R, 1.0);
      let grad = max(0.0, sA - segs[o + 9u]) / segLen;
      let plain = smoothstep(${f(0.75 * t.floodplainMinWidth)}, ${f(t.floodplainMinWidth)}, w)
        * (1.0 - smoothstep(${f(t.floodplainGradient)}, ${f(2 * t.floodplainGradient)}, grad));
      let floor = smoothSurf + ${f(t.floodplainRise)}
        + max(0.0, dist - ${f(t.floodplainBelt)} * w) * ${f(t.floodplainBluff)};
      c = min(c, mix(c, floor, plain));
    }
    let reach = 1.0 - smoothstep(0.6 * RIVER_REACH, RIVER_REACH, dist);
    cut = max(cut, reach * max(h - c, 0.0));
  }
  return h - cut;
}
`)}${only(`
fn jitterAt(d: vec3f) -> vec3f {
${jitter}  return jit;
}
`)}
@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  readWorld();
  let id = i32(gid.x);
${
  bare
    ? `  let tile = tiles[gid.z];
  let side = i32(tile.segCount);
  if (id >= side * side) { return; }
  let sx = id % side + i32(tile.segStart & 0xffffu) - BORDER;
  let sy = id / side + i32(tile.segStart >> 16u) - BORDER;`
    : `  if (id >= STRIDE * STRIDE) { return; }
  let tile = tiles[gid.z];
  let sx = id % STRIDE - BORDER;
  let sy = id / STRIDE - BORDER;`
}
  let denom = TEXELS * f32(1u << u32(tile.level));
  let d = tileSampleDir(tile.face, tile.x * ${TILE_TEXELS} + sx, tile.y * ${TILE_TEXELS} + sy, i32(denom));
  let slot = gid.z * ${bare ? 'u32(side * side)' : 'u32(STRIDE * STRIDE)'} + u32(id);

${only('  let here = spotOf(d);\n')}  let base = ${at('heightAt')};
  var h = base;
  let lakeLevel = lakeLevelAt(d${only(', here')});
  // Lake beds are sediment-filled: no detail where the smooth surface lies below the
  // lake, so a lake reads as one body of water rather than puddles in rough ground.
  // Near a lake, detail calms toward its level: gullies and crests cut
  // hundreds of meters into trough walls and would let the lake spill into them.
  let dryBed = (1.0 - clamp((lakeLevel - base) / 2.0, 0.0, 1.0))
    * select(1.0, smoothstep(0.0, ${f(t.lakeCalm)}, base - lakeLevel), lakeLevel > NO_LAKE * 0.5);
${
  bare
    ? ''
    : `${jitter}  let jitIndex = dirCell(normalize(d + 1.4 * cellAngle * jit));
  let mat = matWord(jitIndex, 0);
  let treeline = unpack2x16float(matWord(jitIndex, 1)).y;
  // The prevailing wind at the jittered cell (WP-2.108, D-559): east and north in the
  // field's relative scale (0..1) in the local frame, for the tree line's lee shelter
  // below.
  let wind = unpack2x16float(matWord(jitIndex, 4));
`
}  let sampleSpacing = R * 2.0 * QUARTER_PI / denom;
${drawn(`  var riverCover = 0.0;
  var forest = 0.0;
  // The forest's cut at the tree line, 1 on land below it (set on land only): the gallery's
  // groves take it too, so a corridor never stands woods above the line (WP-2.60, D-303).
  var tlCut = 1.0;
`)}  // Landform masks for the renderer: aridity in bits 17–20, glaciation in 21–23.
${
  bare
    ? `  var masks = vec4f(0.0);
  var masks2 = vec4f(0.0);
  for (var w = 0u; w < 2u; w++) {
    let word = landformMaskWordOn(here, w);
    if (w == 0u) { masks = word; } else { masks2 = word; }
  }`
    : '  let masks = landformMasks(d);'
}
${drawn(`  let maskBits = (u32(round(masks.x * 15.0)) << 17u) | (u32(round(masks.y * 7.0)) << 21u);
  var biomeOut = mat & 0xffu;
  // Green ground by water in dry land: along rivers and on deltas.
  var fertile = 0.0;
  // The nearest river: distance (m), half-width and water surface, for
  // the coastal profile and marshes; the global slope (m/m) on land.
  var riverDist = 1.0e9;
  var riverHalf = 0.0;
  var riverSurf = NO_LAKE;
`)}  var globalSlope = 0.0;
${drawn(`  ${planned ? 'var reaches = WaterNear(1.0, 1.0, 1.0, 1.0e9, 0.0, NO_LAKE, 0.0, 0.0, 0u, 0u, 0u);\n  ' : ''}// The stratigraphic coordinate for the shader (WP-2.71; decodeStrata).
  var strataWord = 0u;`)}${
    smooth
      ? `
  // The ground without its relief under 900 m, which the ponds' banks settle to.
  var smoothGround = base;`
      : ''
  }${
    kettles
      ? `
  // A kettle pond's water level here (WP-2.63), or NO_STAMP_WATER.
  var lsWater = NO_STAMP_WATER;`
      : ''
  }

${
  drawnWater
    ? `  if (base <= 0.0) {
    // Over the sea only the land the water built, and how near a river runs out.
    reaches = waterNear(d, tile, sx, sy, sampleSpacing);
  }`
    : ''
}
${only(`${coast}  // The global ground a half cell round the sample, for its slope, and at the ring's radius.
  let e0 = normalize(cross(vec3f(0.0, 1.0, 0.0), d) + vec3f(1e-7, 0.0, 0.0));
  let n0 = cross(d, e0);
  let dl = 0.5 * QUARTER_PI * 2.0 / f32(N);
  let ring = ${f(t.positionRing)} * 2.0 * QUARTER_PI / f32(N);
  var he = 0.0;
  var hn = 0.0;
  var ringSum = 0.0;
  for (var k = 0; k < select(select(0, 4, coastW > 0.0), 8, base > 0.0); k++) {
    let step = select(dl, ring, k > 3) * select(1.0, -1.0, (k & 1) == 1);
    let z = heightAt(normalize(d + step * select(e0, n0, (k & 2) == 2)));
    if (k > 3) { ringSum += z; }
    else if (k == 0) { he = z; }
    else if (k == 1) { he -= z; }
    else if (k == 2) { hn = z; }
    else { hn -= z; }
  }
`)}  if (base > 0.0) {
${
  bare
    ? `    // Far from any river.
    let hillRiver = 1.0;
    let stampRiver = 1.0;
    let fade = 1.0;
    // What several of the forms below read.
    let lakeShare = lakeFractionOn(here);
    ${t.hillRelief > 0 ? 'let foldHere = settlementFold(d, tile);' : '// No hills, no folds in them; the binding stays.\n    _ = segs[0];'}
    let calmHere = ${calm};
`
    : planned
      ? `    // The water plan's reaches: how near the water is, and how calm the ground lies by it.
    reaches = waterNear(d, tile, sx, sy, sampleSpacing);
    // The plan's levels follow the ground's own relief (water/drawnGround.ts), so it stays.
    let hillRiver = mix(0.9, 1.0, reaches.hill);
    let stampRiver = mix(0.9, 1.0, reaches.stamp);
    let bestDist = reaches.dist;
    let bestWidth = 2.0 * reaches.half;
    riverCover = reaches.cover;
    riverDist = reaches.dist;
    riverHalf = reaches.half;
    riverSurf = reaches.surf;
    let fade = mix(0.9, 1.0, reaches.fade);
`
      : `    // Rivers: the nearest channel (relative to its floodplain) shapes the terrain.
    var nearest = 1.0e9;
    var hillRiver = 1.0;
    var stampRiver = 1.0;
    var bestDist = 1.0e9;
    var bestWidth = 0.0;
    for (var s = 0u; s < tile.segCount; s++) {
      let o = (tile.segStart + s) * SEG_FIELDS;
      let a = vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
      let b = vec3f(segs[o + 3u], segs[o + 4u], segs[o + 5u]);
      let ab = b - a;
      let tt = clamp(dot(d - a, ab) / max(dot(ab, ab), 1e-20), 0.0, 1.0);
      let p = a + tt * ab;
      let dist = length(d - p) * R;
      let w = mix(segs[o + 6u], segs[o + 7u], tt);
      let plain = max(${f(t.floodplainMin)}, ${f(t.floodplainWidths)} * w);
      // Coverage for drawing: at least ~2.5 samples wide with soft edges, so thin
      // rivers stay continuous at this level (the carved channel keeps its true width).
      let spacing = R * 2.0 * QUARTER_PI / denom;
      let halfVis = max(0.5 * w, 1.25 * spacing);
      riverCover = max(riverCover, 1.0 - smoothstep(halfVis - 0.75 * spacing, halfVis + 0.75 * spacing, dist));
      if (dist / plain < nearest) {
        nearest = dist / plain;
        bestDist = dist;
        bestWidth = w;
      }${
        t.hillRelief > 0 || shape.geologyN !== null
          ? `
      // The hill country's calm by rivers (WP-2.41): the least over the segments, within the
      // reach every tile's list covers, so it is continuous and tiles agree on it. The layered
      // rock's remap is calm there too (WP-2.71).
      hillRiver = min(hillRiver, smoothstep(min(plain, 1500.0), min(plain + ${f(t.hillRiver)}, 2400.0), dist));${
        stamps
          ? `
      // The stamps' calm by rivers (WP-2.63): only the floodplain and a short reach past it, for
      // a glacial lowland's drumlins stand between its brooks.
      stampRiver = min(stampRiver, smoothstep(min(plain, 1500.0), min(plain, 1500.0) + ${f(t.stampRiver)}, dist));`
          : ''
      }`
          : ''
      }
      if (dist < riverDist && segs[o + 8u] < ${f(NO_SURFACE * 0.5)}) {
        riverDist = dist;
        riverHalf = 0.5 * w;
        riverSurf = mix(segs[o + 8u], segs[o + 9u], tt);
      }
    }
    let fade = smoothstep(0.0, 1.0, nearest);
`
}${drawn(`    // A green corridor along rivers through dry land, wider for wider rivers, with a
    // ragged edge (irrigation and gallery woods; the Nile's valley).
    let belt = clamp(${f(t.greenWidths)} * bestWidth, ${f(t.greenMin)}, ${f(t.greenMax)})
      * (1.0 + 0.35 * noise3(d * (R / 1500.0) + vec3f(8.1, 2.2, 6.6), 512u));
    fertile = 1.0 - smoothstep(0.75 * belt, belt, bestDist);
`)}    // Global slope: shapes the gullies, and calms detail on flat lowlands.
${drawn(`    let e0 = normalize(cross(vec3f(0.0, 1.0, 0.0), d) + vec3f(1e-7, 0.0, 0.0));
    let n0 = cross(d, e0);
    let dl = 0.5 * QUARTER_PI * 2.0 / f32(N);
    let near4 = heightRing(d, e0, n0, dl);
    let he = near4.x - near4.y;
    let hn = near4.z - near4.w;
    let lakeShare = lakeFraction(d);
${t.hillRelief > 0 ? '    let foldHere = settlementFold(d, tile);\n' : ''}`)}    let grad = (he * e0 + hn * n0) / (2.0 * dl * R);
    let slope = length(grad);
    globalSlope = slope;

    // Detail octaves.
    let up = ${at('upliftAt')};
    let mountain = smoothstep(500.0, 2500.0, up);${
      micro
        ? `
    // Relief at 50 to 500 m (WP-2.62, microRelief.ts): calm where the hill country is (rivers
    // and their floodplains, lakes and their shores, the sea, the lowest ground), in the
    // settlements' folds and on lake beds; the gain from the ground's rock and climate.
    let mrHillCalm = ${calmHere};
${
  bare
    ? '    let mrFold = foldHere;'
    : `    var mrFold = 1.0;
    if (mrHillCalm > 0.0${stamps ? ' || stampRiver > 0.0' : ''}) { mrFold = foldHere; }`
}
    let mrCalm = mrHillCalm * (1.0 - mrFold) * dryBed * ${f(t.microRelief)};
    let mrM2 = ${masks2};
    let mrGain = mrCalm * microGain(masks.x, mrM2.w, mountain, slope);
    mrHillGain = mrGain;`
        : ''
    }
    let lowland = mix(${f(t.lowlandDetail)}, 1.0, smoothstep(${f(t.flatSlope[0])}, ${f(t.flatSlope[1])}, slope));
    // Landscape position: above the ring mean on ridges, below it in valleys.
${
  bare
    ? '    let ringMean = 0.25 * ringSum;'
    : `    let ring = ${f(t.positionRing)} * 2.0 * QUARTER_PI / f32(N);
    let far4 = heightRing(d, e0, n0, ring);
    let ringMean = 0.25 * (far4.x + far4.y + far4.z + far4.w);`
}
    let relScale = ${f(t.positionScale)} + ${f(t.positionSlope)} * slope * ring * R;
    let position = smoothstep(-1.0, 1.0, (base - ringMean) / relScale);
    // Detail continues the global grid's landform relief: reference
    // amplitude × reliefScale × the landform gain, so slopes stay Earth-like.
    let a0 = (${f(t.detailPlains)} * lowland + ${f(t.detailPerUplift)} * max(up, 0.0)) * RELIEF
      * ${f(LANDFORM.gain)} * mix(${f(t.valleyDetail)}, ${f(t.ridgeDetail)}, position);
    // The range's crest age (WP-2.40c): young ranges' crests stay sharp, old ones' round.
    let crestAge = ${masks2}.z;
    var detail = 0.0;
    var lambda = LAMBDA0;
    for (var o = 0u; o < tile.octaves; o++) {
      let q = d * (R / lambda) + f32(o) * vec3f(17.31, 9.17, 3.71);
      let n = noise3(q, 0u);
${
  bare
    ? `      // Ridged in the mountains alone.
      var ridge = 0.0;
      if (mountain > 0.0) { ridge = 0.45 - 2.0 * softAbs(n, crestEps(lambda, sampleSpacing, crestAge)); }`
    : `      let ridge = 0.45 - 2.0 * softAbs(n, crestEps(lambda, sampleSpacing, crestAge));`
}
      detail += a0 * pow(lambda / LAMBDA0, ${f(t.roughness)}) * mix(n, ridge, mountain)
        * resolved(lambda, sampleSpacing)${micro ? ' * (1.0 + mrGain * microBand(lambda))' : ''};
      lambda *= 0.5;${
        smooth
          ? `
      if (lambda * 2.0 >= ${f(t.stampAnchorWavelength)}) { smoothGround = base + detail * fade * dryBed; }`
          : ''
      }
    }

    // Erosion filter: gullies across the slope, so they run downhill,
    // with depth ∝ slope × wavelength. Each octave follows the gradient accumulated
    // so far (global slope plus the coarser gullies), so finer gullies bend into
    // coarser ones and branch like tributaries, and the ground between them is left
    // as sharp spurs. Gullies sharpen into creases: valleys V-shaped, ridges rounded
    // by the cosine's crest. Fewer on valley floors (landscape position).
    // High mountains: ridged octaves whose crests become arêtes and
    // horns, strongest on high, uplifted ground and on ridges. Their gradient feeds
    // the erosion filter below, so gullies cut down between the crests.
    var peaks = 0.0;
    var g = grad;
    let alpine = smoothstep(${f(t.alpineHeight[0])}, ${f(t.alpineHeight[1])}, base) * mountain
      * mix(0.35, 1.0, position) * fade * dryBed;
    if (alpine > 0.0) {
      lambda = LAMBDA0 * ${f(t.alpineWavelength)};
      // The highest massifs tower more (Everest over the Himalaya).
      var pa = mix(${f(t.alpineRelief[0])}, ${f(t.alpineRelief[1])}, crestAge) * alpine
        * (1.0 + ${f(t.alpineSummit)} * smoothstep(${f(t.alpineSummitHeight[0])}, ${f(t.alpineSummitHeight[1])}, base));
      for (var o = 0u; o < 2u; o++) {
        if (lambda < 2.0 * sampleSpacing) { break; }
        let q = d * (R / lambda) + vec3f(23.9, 71.3, 5.7) * f32(o + 1u);
        let dq = 0.15;
        let eps = crestEps(lambda, sampleSpacing, crestAge);
        let rc = alpineRidge(q, eps);
        let epsG = max(eps, ${f(t.gullyAlpineRound)});
${
  bare
    ? `        // In a loop: side by side, the two sums take SwiftShader over 8 GB to compile.
        var rise = vec3f(0.0);
        for (var k = 0; k < 2; k++) {
          let e = select(e0, n0, k == 1);
          rise += (alpineRidge(q + dq * e, epsG) - alpineRidge(q - dq * e, epsG)) / (2.0 * dq) * e;
        }`
    : `        var side4 = vec4f(0.0);
        for (var k = 0; k < 4; k++) {
          side4[k] = alpineRidge(q + select(dq, -dq, (k & 1) == 1) * select(e0, n0, k > 1), epsG);
        }
        let gx = (side4.x - side4.y) / (2.0 * dq);
        let gy = (side4.z - side4.w) / (2.0 * dq);`
}
        let pr = pa * resolved(lambda, sampleSpacing);
        peaks += pr * (rc - 0.4);
        g += pr * ${bare ? 'rise' : '(gx * e0 + gy * n0)'} / lambda;
        lambda *= 0.5;
        pa *= 0.45;
      }
    }

    var gullies = 0.0;
    lambda = LAMBDA0;
    var gAmp = ${f(t.gullies)} * mix(${f(t.gullyValley)}, 1.0, position);${
      hollows
        ? `
    // The fall line the hollows follow: the global slope and the coarser gullies (WP-2.62).
    var mrFall = g;`
        : ''
    }
    for (var o = 0u; o < tile.octaves; o++) {
      let gs = length(g);
      if (gs > 1e-5) {
        let across = normalize(cross(d, g / gs));
        let q = d * (R / lambda);
${
  hollows || !bare
    ? ''
    : `        // The finest octave's slope bends nothing any more.
        let more = o + 1u < tile.octaves;
`
}        let w = gully(q, across, o * 7919u${bare ? (hollows ? ', true' : ', more') : ''});
        let depth = gAmp * min(gs, ${f(t.gullySlopeCap)}) * lambda * resolved(lambda, sampleSpacing)${
          micro ? '\n          * (1.0 + mrGain * microBand(lambda))' : ''
        };
        // Creases: 1 − |sin| style valleys from the wave (−1 at gully floors).
        gullies += depth * w.x;
        ${bare && !hollows ? 'if (more) { ' : ''}g += depth * (-TWO_PI / lambda) * w.y * across;${bare && !hollows ? ' }' : ''}${
          hollows
            ? `\n        if (lambda >= ${f(MICRO_RELIEF.fallWavelength)}) { mrFall = g; }`
            : ''
        }
      }
      lambda *= 0.5;
      gAmp *= ${f(t.gullyDecay)};
    }

    h = base + (detail + gullies) * fade * dryBed + peaks;
${
  t.hillRelief > 0
    ? `
    // Hill country (WP-2.41): calm by rivers (from the floodplain's edge out), in lakes and on
    // their shores (the lake cells' share, continuous where the lake level is not), by the sea,
    // on the lowest ground and in the settlements' folds.
    let hillCalm = ${calmHere};
    if (hillCalm > 0.0) {
      let fold = ${foldHere};
      if (fold < 1.0) {
        ${smooth ? 'let hills =' : 'h +='} ${f(t.hillRelief)} * hillCalm * (1.0 - fold)
          * hillCountry(d, masks, ${masks2}, up, mountain, grad, sampleSpacing);${
            smooth
              ? `
        h += hills;
        smoothGround += hills;`
              : ''
          }
      }
    }
`
    : ''
}${
    hollows || rises
      ? `
    // Spurs and hollows along the fall line (WP-2.62, microRelief.ts): the fall line is the global
    // slope, the coarser gullies' and the hill country's swells' (finite differences).
${
  rises
    ? `
    // Landform stamps (WP-2.63, landformStamps.ts): the drumlins, knolls and kames, calm where
    // the hill country is (by rivers, lakes and coasts, in the folds), none on lake beds or in the
    // mountains; their slope joins the fall line (D-480 c).
    let lsCalm = stampRiver
      * (1.0 - smoothstep(${f(t.hillLake[0])}, ${f(t.hillLake[1])}, ${lakeShare}))
      * (1.0 - smoothstep(${f(t.stampCoast[0])}, ${f(t.stampCoast[1])}, masks.w))
      * smoothstep(1.0, 12.0, base)
      * (1.0 - mrFold) * (1.0 - clamp((lakeLevel - base) / 2.0, 0.0, 1.0))
      * ${f(t.landformStamps)} * (1.0 - smoothstep(${f(t.stampUplift[0])}, ${f(t.stampUplift[1])}, up));
    let lsNear = matWord(${at('dirCell')}, 3) >> 24u;
${hollows ? '    var lsFall = vec3f(0.0);\n' : ''}    if (lsCalm > 0.0 && lsNear != 0u) {
      let rise = stampRises(d, sampleSpacing, lsNear);
      h += lsCalm * rise.x;
${hollows ? '      lsFall = lsCalm * rise.yzw;\n' : ''}    }`
    : ''
}
${
  hollows
    ? `    if (mrCalm > 0.0) {
      var fall = mrFall${rises ? ' + lsFall' : ''};
      let swellK = ${f(t.hillRelief)} * mrHillCalm * (1.0 - mrFold) * mrSwellAmp;
      if (swellK > 0.0) {
        let st = ${f(MICRO_RELIEF.fallStep / R)};
        var se = 0.0;
        var sn = 0.0;
        for (var k = 0; k < 4; k++) {
          let off = select(st, -st, (k & 1) == 1);
          let z = hillSwell(normalize(d + off * select(e0, n0, k > 1)), sampleSpacing);
          if (k == 0) { se = z; }
          else if (k == 1) { se -= z; }
          else if (k == 2) { sn = z; }
          else { sn -= z; }
        }
        fall += swellK * (se * e0 + sn * n0) / ${f(2 * MICRO_RELIEF.fallStep)};
      }
      let depth = mrCalm * (1.0 - mountain) * hollowDepth(masks.x, mrM2.w, length(fall))${
        stamps
          ? `
        // Young glacial ground is hardly dissected yet (D-480 b): its small forms are the stamps.
        * (1.0 - ${f(1 - t.hollowGlacial[2])} * smoothstep(${f(t.hollowGlacial[0])}, ${f(t.hollowGlacial[1])}, masks.y))`
          : ''
      };
      if (depth > 0.0) { h += microHollows(d, fall, depth, sampleSpacing); }
    }`
    : ''
}${
          kettles
            ? `
    // Kettle ponds (WP-2.63): bowls with their banks, after the hollows so none crosses a pond.
    if (lsCalm > 0.0 && (lsNear & 4u) != 0u) {
      let k = stampKettles(d, h, sampleSpacing, lsNear, lsCalm);
      h = k.x;
      lsWater = k.y;
    }`
            : ''
        }
`
      : ''
  }
${
  shape.geologyN !== null
    ? `
    // Layered rock (WP-2.71, layeredRock.ts): the relief reshaped by the beds, lowering only,
    // calm where the hill country is: by rivers, in lakes and on their shores, by the sea, on the
    // lowest ground and in the settlements' folds; weaker in humid climates; none under a cover.
    let lrCalm = ${calmHere} * dryBed
      * (1.0 - smoothstep(${f(LAYERED_ROCK.cover[0])}, ${f(LAYERED_ROCK.cover[1])}, geoBilinear(d, 2u)))
      * ${f(t.layeredRemap)};
    var lrK = lrCalm;
    if (lrK > 0.0) { lrK *= 1.0 - ${t.hillRelief > 0 ? foldHere : '0.0'}; }
    lrK *= 1.0 - ${f(LAYERED_ROCK.alpine)} * mountain;
${bare ? '    if (lrK > 0.0) {\n' : ''}    let lrArid = smoothstep(${f(t.aridRange[0])}, ${f(t.aridRange[1])}, masks.x);
    let lr = layeredRemap(d, h, base, lrK * mix(${f(LAYERED_ROCK.bedHumid)}, 1.0, lrArid),
      lrK * mix(${f(LAYERED_ROCK.contactHumid)}, 1.0, lrArid), sampleSpacing);
    h -= lr.x;
    ${bare ? '}' : 'strataWord = encodeStrata(lr.y, u32(lr.z));'}
`
    : t.layeredRemap > 0
      ? ''
      : `
    // Arid landforms: buttes and mesas on dry plains and plateaus,
    // then the layered rock stepped into benches and cliffs.
    // Only horizontally layered sedimentary rock steps into strata and buttes.
    let layeredRock = smoothstep(0.3, 0.7, ${masks2}.y);
    let arid = smoothstep(${f(t.aridRange[0])}, ${f(t.aridRange[1])}, masks.x) * dryBed * layeredRock;
    if (arid > 0.0) {
      let flat = 1.0 - smoothstep(${f(t.butteFlat[0])}, ${f(t.butteFlat[1])}, slope);
      let bq = d * (R / ${f(t.butteWavelength)}) + vec3f(41.3, 7.9, 23.1);
      let m = 0.62 * noise3(bq, 512u) + 0.28 * noise3(bq * 2.31, 512u) + 0.1 * noise3(bq * 5.07, 512u);
      let region = noise3(d * (R / ${f(t.butteRegion)}) + vec3f(5.1, 77.7, 3.3), 512u);
      let theta = ${f(t.butteThreshold)} - ${f(t.butteDensity)} * smoothstep(0.0, 0.7, region);
      let cap = smoothstep(theta - ${f(t.butteEdge)}, theta + ${f(t.butteEdge)}, m);
      let apron = smoothstep(theta - ${f(t.butteApron)}, theta, m);
      let tall = ${f(t.butteHeight)} * (0.6 + 0.8 * (0.5 + 0.5 * noise3(d * (R / 9000.0) + vec3f(3.0, 1.0, 9.0), 512u)));
      // Buttes need a few samples across; coarse tiles leave them out.
      let resolvedB = smoothstep(4.0, 10.0, ${f(t.butteWavelength)} / sampleSpacing);
      h += arid * flat * resolvedB * tall * (0.75 * cap + 0.25 * apron * apron);

      let layered = 0.5 + 0.5 * noise3(d * (R / ${f(t.strataRegion)}) + vec3f(12.7, 3.1, 55.5), 512u);
      let T = ${f(t.strataThickness)};
      let resolvedT = smoothstep(3.0 * T, 1.2 * T, sampleSpacing);
      let strength = arid * smoothstep(0.2, 0.5, layered) * resolvedT;
      if (strength > 0.0 && h > 0.0) {
        let x = h / T;
        let k = floor(x);
        let s = x - k;
        let p = mix(${f(t.strataSharpness[0])}, ${f(t.strataSharpness[1])}, hash1(k));
        h = mix(h, (k + pow(s, p)) * T, strength);
      }
    }
`
}
    // Coastal plains stay land, so detail does not pepper the coast with islands.
    h = select(h, max(h, 0.05), base > 0.5);
${drawn(`
    // Forest: the cell's base density, cut by the treeline at the fine
    // height, steep slopes and water, then clumped into stands and clearings by noise
    // where the clumps are resolved (coarse tiles keep the mean).
    forest = f32((mat >> 24u) & 0xffu) / 255.0;
${
  t.treelineShape > 0
    ? `    // The tree line moves with the slope's exposure and the snow line's noise, ragged;
    // the prevailing wind's shelter adds to it — the line creeps up the lee flank and
    // drops on the windward one (WP-2.108, D-559) — and thins over a wider band:
    // scattered, shrinking stands rather than a contour (WP-2.80).
    // Under the valley floor a meter of Earth-like elevation is reliefScale of a physical one.
    let tlRate = select(1.0, RELIEF, ((mat >> 19u) & 1u) == 1u);
    // Exposure from the global slope alone: the gullies' octaves stop where a tile cannot
    // resolve them, so their gradient differs between levels and would square the forest's
    // edge at a coarse tile's border (WP-2.80).
    // Only on a mountain's flanks: on gentle or low ground (a cold climate's line in rolling
    // lowland) the line keeps the level contour and band of before, bit for bit, since a shift there
    // moves the forest's edge by kilometers (WP-2.80 follow-up, treeLineShape in snowLine.ts).
    let tlShape = smoothstep(${f(TREE_LINE.slope[0])}, ${f(TREE_LINE.slope[1])}, slope)
      * smoothstep(${f(TREE_LINE.uplift[0])}, ${f(TREE_LINE.uplift[1])}, up);
    let tl = treeline + tlShape * tlRate * treeLineShift(d * R, d, grad, wind);
    let tlBand = mix(${f(t.treelineBand)}, ${f(TREE_LINE.band)}, tlShape);
    // The subalpine thinning (WP-2.108, D-559): below the line the forest opens over
    // TREE_LINE.thinning m — parkland, scattered stands — instead of holding its base
    // to the band and stopping dead; above the line the band's scatter ends it.
    let tlBelow = mix(${f(t.treelineBand)}, ${f(TREE_LINE.thinning)}, tlShape);
    tlCut = smoothstep(tl + tlBand, tl - tlBelow, h);
    forest *= tlCut;`
    : `    tlCut = smoothstep(treeline + ${f(t.treelineBand)}, treeline - ${f(t.treelineBand)}, h);
    forest *= tlCut;`
}
    forest *= 1.0 - smoothstep(${f(t.forestSlope[0])}, ${f(t.forestSlope[1])}, slope);
    forest *= 1.0 - riverCover;
    forest *= select(1.0, 0.0, h < lakeLevel || h <= 0.0);
    var clump = 0.0;
    var clumpAmp = 1.0;
    var resolved = 0.0;
    for (var o = 0; o < 2; o++) {
      let lam = select(${f(t.forestClumps[1])}, ${f(t.forestClumps[0])}, o == 0);
      let r = smoothstep(2.0, 4.0, lam / sampleSpacing);
      clump += clumpAmp * r * noise3(d * (R / lam) + vec3f(91.3, 47.1, 13.7 + f32(o) * 29.0), 0u);
      resolved = max(resolved, r);
      clumpAmp *= 0.5;
    }
    let clumped = smoothstep(0.38, 0.62, forest + ${f(t.forestClumping)} * clump) * step(0.01, forest);
    forest = mix(forest, clumped, resolved);
`)}  } else {
    // Sea floor: gentle detail only.
    var lambda = LAMBDA0;
    var detail = 0.0;
    for (var o = 0u; o < tile.octaves; o++) {
      let q = d * (R / lambda) + f32(o) * vec3f(17.31, 9.17, 3.71);
      detail += ${f(t.detailPlains)} * pow(lambda / LAMBDA0, ${f(t.roughness)}) * noise3(q, 0u);
      lambda *= 0.5;
    }
    h = min(base + detail * RELIEF, -0.05);
  }

  // Ragged coasts: the coastline is the global grid's smooth zero
  // contour, so in a band either side of it fractal noise moves the shore by up to
  // about coastShift m (scaled by the local slope): headlands, coves, inlets and
  // offshore rocks. Not in lakes.
  var beachW = 0.0;
  // How far a settlement holds its shore here, and at what height.
  let hold = shoreHold(d, tile);
${drawn(`  var rockyShore = 0.0;`)}${
    drawnWater && t.foreshore > 0
      ? `
  // How much of a foreshore lies here, how steep it is to the ground before it, the tidal range (m).
  var foreshore = 0.0;
  var foreshoreK = 1.0;
  var tideRange = 0.0;`
      : ''
  }
${drawn(coast)}  if (coastW > 0.0) {
${
  bare
    ? '    let cslope = length(vec2f(he, hn)) / (2.0 * dl * R);'
    : `    let ce = normalize(cross(vec3f(0.0, 1.0, 0.0), d) + vec3f(1e-7, 0.0, 0.0));
    let cn = cross(d, ce);
    let cd = 0.5 * QUARTER_PI * 2.0 / f32(N);
    let coast4 = heightRing(d, ce, cn, cd);
    let cgx = coast4.x - coast4.y;
    let cgy = coast4.z - coast4.w;
    let cslope = length(vec2f(cgx, cgy)) / (2.0 * cd * R);`
}
    let amp = clamp(cslope * ${f(t.coastShift)}, ${f(t.coastAmp[0])}, ${f(t.coastAmp[1])});
    var cnoise = 0.0;
    var cl = ${f(t.coastWavelength)};
    var ca = 1.0;
    for (var o = 0; o < 5; o++) {
      let r = smoothstep(2.0, 4.0, cl / sampleSpacing);${only('\n      if (r <= 0.0) { break; }')}
      cnoise += ca * r * noise3(d * (R / cl) + vec3f(13.1, 5.9, 21.7) + f32(o) * vec3f(3.7, 9.2, 1.4), 512u);
      cl *= 0.47;
      ca *= 0.6;
    }
    let ragged = amp * cnoise * coastW;
    if (hold.x > 0.0 && ragged < 0.0) {
      // Where a settlement holds its shore, the noise takes land no lower than \`low\`, and the sea
      // floor falls from the same shoreline.
      let low = heldLow(h, hold.y);
      let k = min(0.5 * abs(h), 1.0) + 0.01;
      let sunk = h + ragged;
      let u = clamp(0.5 + 0.5 * (sunk - low) / k, 0.0, 1.0);
      h = mix(sunk, mix(low, sunk, u) + k * u * (1.0 - u), hold.x);
    } else {
      h += ragged;
    }

    // Coastal profile: headlands are cut into cliffs and sand fills the
    // coves between them. A monotone map of the height near sea level, so the
    // shoreline itself stays where it is: on headlands (where the coastal noise
    // raises the shore) of coasts with relief, ground within the cliff height of sea
    // level is lifted toward it (and the sea floor below it drops away); in the
    // coves of gentle coasts, the first meters above and below sea level are
    // flattened into a beach and a sandy shelf.
    let relief = cslope * 1500.0;
    let region = noise3(d * (R / 18000.0) + vec3f(3.3, 8.1, 0.7), 512u);
    let headland = smoothstep(0.0, 0.4, cnoise + 0.35 * region);
${
  bare
    ? ''
    : `    let notRiver = smoothstep(riverHalf + 300.0, riverHalf + 1200.0, riverDist);
`
}    let cliffW = coastW * headland${drawn(' * notRiver')}
      * smoothstep(${f(t.cliffRelief[0])}, ${f(t.cliffRelief[1])}, relief);
${only('    if (cliffW > 0.0) {\n')}    let cliffH = clamp(relief, ${f(t.cliffRelief[0])}, ${f(t.cliffMax)})
      * (0.7 + 0.3 * noise3(d * (R / 2500.0) + vec3f(1.9, 4.4, 2.8), 512u));
    let hc = select(cliffH, ${f(t.cliffFoot)} * cliffH, h <= 0.0);
    if (cliffW > 0.0 && abs(h) < hc) {
      let p = mix(1.0, ${f(t.cliffPower)}, cliffW);
      h = sign(h) * hc * pow(abs(h) / hc, p);
    }
${only('    }\n')}    beachW = coastW * (1.0 - headland) * (1.0 - smoothstep(${f(t.beachRelief[0])}, ${f(t.beachRelief[1])}, relief))
      * (1.0 - smoothstep(0.35, 0.65, masks.y));
    let hb = ${f(t.beachHeight)};
    if (beachW > 0.0 && abs(h) < hb) {
      h = sign(h) * hb * pow(abs(h) / hb, mix(1.0, ${f(t.beachPower)}, beachW));
    }
${
  drawnWater && t.foreshore > 0
    ? `    // The flat between the tides (water/foreshore.ts), to the slope the beach has already: not
    // by a river, whose banks and forms are the plan's, nor in a town.
    if (tile.tide != 0u) {
      let near = select(smoothstep(0.55, 0.8, masks.w), smoothstep(0.3, 0.6, masks.z), base <= 0.0);
      foreshore = near * (1.0 - smoothstep(${f(FORESHORE.relief[0])}, ${f(FORESHORE.relief[1])}, relief))
        * (1.0 - headland * smoothstep(${f(FORESHORE.headland[0])}, ${f(FORESHORE.headland[1])}, relief))
        * reaches.fade * (1.0 - reaches.form) * ${f(t.foreshore)};
      if (foreshore > 0.0) {
        let tide = tideAt(d);
        let p = mix(1.0, ${f(t.beachPower)}, beachW);
        let s = ${f(FORESHORE.slope)} * cslope * pow(clamp(0.5 * tide.x / hb, 0.01, 1.0), 1.0 - 1.0 / p);
        foreshoreK = foreshoreSlope(tide, s);
        tideRange = tide.x;
        foreshore *= 1.0 - hold.x;
      }
    }
`
    : ''
}${drawn(`    // Rock above water off the shore: stacks off headlands, islets in the sea.
    if (h > 0.0 && (base <= 0.0 || cliffW > 0.5)) { rockyShore = 1.0; }
`)}  }
${drawn(`
  // Deltas: a low fan from an apex upstream of the mouth out into
  // the sea, a few meters above it, cut by distributaries that fan out and branch.
  for (var k = 0u; k < tile.deltaCount; k++) {
    let o = (tile.deltaStart + k) * SEG_FIELDS;
    let mouth = vec3f(segs[o], segs[o + 1u], segs[o + 2u]);
    let sea = vec3f(segs[o + 3u], segs[o + 4u], segs[o + 5u]);
    let width = segs[o + 6u];
    let rd = segs[o + 7u];
    let apex = normalize(mouth - sea * (0.3 * rd / R));
    let v = (d - apex) * R;
    let x = dot(v, sea);
    let y = dot(v, cross(apex, sea));
    let r = length(vec2f(x, y));
    let theta = atan2(y, x);
    let salt = f32(k) * 13.7 + mouth.x * 1000.0;
    let lobes = 1.0 + 0.18 * noise3(vec3f(theta * 2.2, salt, 0.5), 512u)
      + 0.08 * noise3(vec3f(theta * 7.0, salt, 3.5), 512u);
    let edge = rd * lobes;
    let side = 1.15 + 0.25 * noise3(vec3f(r / 3000.0, salt, 7.5), 512u);
    let fan = (1.0 - smoothstep(0.8 * edge, edge, r)) * (1.0 - smoothstep(side - 0.3, side, abs(theta)))
      // Deltas build on low ground and out into the sea; higher ground stays.
      * (1.0 - smoothstep(${f(t.deltaHigh[0])}, ${f(t.deltaHigh[1])}, h));
    if (fan <= 0.0) { continue; }
    let rel = r / rd;
    var surface = 0.8 + 5.0 * (1.0 - rel) + 0.6 * noise3(d * (R / 700.0), 512u);
    // Distributaries: channels along warped rays from the apex, splitting with distance.
    var channel = 0.0;
    for (var j = 0; j < 7; j++) {
      let base_j = (f32(j) / 6.0 - 0.5) * 2.0;
      let born = 0.12 + 0.35 * abs(base_j) * abs(base_j);
      let warp = 0.13 * noise3(vec3f(r / 2600.0, f32(j) * 3.1, salt), 512u);
      let off = abs(theta + warp - base_j) * r;
      let cw = width * mix(0.45, 0.18, rel) + 25.0;
      channel = max(channel, (1.0 - smoothstep(0.6 * cw, cw, off)) * smoothstep(born, born + 0.05, rel));
    }
    surface = mix(surface, -2.5, channel);
    h = mix(h, surface, fan);
    fertile = max(fertile, fan * (1.0 - channel));
    if (h > 0.0 && biomeOut <= ${Biome.SeaIce}u) { biomeOut = ${Biome.Savanna}u; }
  }
  if (h > 0.0 && fertile > 0.0) {
    // The green paint along the dry country's rivers (P-038, D-303): the gate is aridity
    // or a dry-country cell biome — savanna always, and since WP-2.60 grassland and
    // shrubland too — and it turns the corridor green.
    let dry = smoothstep(0.3, 0.7, masks.x)
      + select(0.0, 1.0, biomeOut == ${Biome.Savanna}u)
      + select(0.0, 1.0, biomeOut == ${Biome.TemperateGrassland}u)
      + select(0.0, 1.0, biomeOut == ${Biome.Shrubland}u);
    if (dry > 0.0 && fertile > 0.5) {
      biomeOut = ${Biome.TemperateGrassland}u;
    }
    // The grove-likelihood gradient (WP-2.109, D-568, amending D-303): in every marginal
    // biome — the dry country above, whatever the biome where aridity alone rules, and the
    // open and sparse woods: wetland, moorland, tundra and alpine, where the tree line
    // still allows trees — the riverside woods rise with nourishment, a gradient of the
    // corridor's fertility from the bank out to the belt's edge rather than a gate at the
    // corridor's inner half: groved in clumps by their own noise, thinned by the river's
    // own cover, kept under the tree line and out of the lakes.
    let marginal = dry
      + select(0.0, 1.0, biomeOut == ${Biome.Wetland}u)
      + select(0.0, 1.0, biomeOut == ${Biome.Moorland}u)
      + select(0.0, 1.0, biomeOut == ${Biome.Tundra}u)
      + select(0.0, 1.0, biomeOut == ${Biome.Alpine}u);
    if (marginal > 0.0) {
      let groves = smoothstep(0.1, 0.4, noise3(d * (R / 450.0) + vec3f(1.0, 9.0, 4.0), 0u));
      forest = max(
        forest,
        0.6 * groves * smoothstep(0.05, 0.9, fertile) * (1.0 - riverCover) * tlCut
          * select(1.0, 0.0, h < lakeLevel),
      );
    }
  } else if (h <= 0.0) {
    forest = 0.0;
  }
`)}
  // Skerry coasts: on glaciated, low coasts the shore zone is
  // flattened toward sea level and rounded rock knobs (roches moutonnées) rise
  // through it, as islands at sea and as inlets and ponds on land.
  let iceHere = masks.y;
  // Within reach of the shore (land proximity at sea, sea proximity on land) and low.
  let shoreReach = select(smoothstep(0.55, 1.0, masks.w), smoothstep(0.12, 0.45, masks.z), base <= 0.0);
  let skerry = shoreReach * smoothstep(0.45, 0.85, iceHere) * (1.0 - smoothstep(0.3, 0.6, masks.x))
    * (1.0 - smoothstep(0.6 * ${f(t.skerryDepth)}, ${f(t.skerryDepth)}, base))
    * select(1.0, 0.0, lakeLevel > base - 1.0);
  if (skerry > 0.0) {
    var knob = 0.0;
    var kl = ${f(t.skerryWavelength)};
    var ka = 1.0;
    for (var o = 0; o < 5; o++) {
      let r = smoothstep(2.0, 4.0, kl / sampleSpacing);${only('\n      if (r <= 0.0) { break; }')}
      let n = noise3(d * (R / kl) + vec3f(61.7, 14.3, 29.9) + f32(o) * vec3f(5.3, 1.1, 7.7), 512u);
      // Rounded knobs: the noise's positive lobes, softened.
      knob += ka * r * (n + 0.35 * abs(n));
      kl *= 0.42;
      ka *= 0.55;
    }
    // The sea floor shoals toward the shore whatever its depth; land is flattened.
    let floor = select(base * ${f(t.skerryShelf)}, -${f(t.skerrySeaDepth)} * (1.0 - masks.z) - 4.0, base <= 0.0);
    let shelf = floor + ${f(t.skerryHeight)} * knob;
    h = mix(h, mix(shelf, max(shelf, heldLow(h, hold.y)), hold.x), skerry);
${drawn(`    // New islands are bare, ice-polished rock, with pines on the higher knobs.
    if (h > 0.0 && biomeOut <= ${Biome.SeaIce}u) {
      biomeOut = ${Biome.Alpine}u;
      forest = 0.55 * smoothstep(6.0, 16.0, h)
        * smoothstep(0.0, 0.3, noise3(d * (R / 300.0) + vec3f(4.4, 8.8, 1.2), 0u) + 0.2);
    }
    if (h <= 0.0) { forest = 0.0; }
`)}  }
  // Reefs: along warm coasts, a reef crest runs offshore at a
  // distance set by the land proximity, with a sandy lagoon behind it a few meters
  // deep and the open sea beyond; low points of the crest break the surface as
  // sand islets. Fringing reefs hug the shore, barrier reefs stand kilometers out.
${
  bare
    ? `  let warmCoast = masks2.x;
`
    : `  let warmCoast = landformMasks2(d).x;
  var reefed = 0.0;
`
}  if (base <= 0.0 && skerry <= 0.0 && warmCoast > 0.1 && h < 0.0) {
    let cellKm = 2.0 * QUARTER_PI * R / f32(N) / 1000.0;
    let distKm = log(max(masks.z, 1e-4)) / log(${f(0.86)}) * cellKm;
    let ring = ${f(t.reefDistance[0])} + ${f(t.reefDistance[1] - t.reefDistance[0])}
      * (0.5 + 0.5 * noise3(d * (R / 14000.0) + vec3f(2.2, 9.1, 5.5), 512u));
    let wobble = 0.12 * noise3(d * (R / 900.0) + vec3f(7.7, 1.3, 3.9), 512u);
    let off = distKm + wobble - ring;
    let crest = 1.0 - smoothstep(0.05, 0.18, abs(off));
    let lagoon = 1.0 - smoothstep(-0.05, 0.05, off);
    // Ragged: the crest breaks into separate reefs and passes.
    let patches = smoothstep(-0.05, 0.25, noise3(d * (R / 2500.0) + vec3f(4.1, 6.6, 0.4), 512u));
    let lagoonDepth = ${f(t.reefLagoon[0])} + ${f(t.reefLagoon[1] - t.reefLagoon[0])}
      * (0.5 + 0.5 * noise3(d * (R / 1800.0) + vec3f(3.3, 3.3, 8.8), 512u));
    let crestTop = -0.8 + 1.6 * max(noise3(d * (R / 500.0) + vec3f(9.9, 2.4, 6.1), 512u), 0.0);
    var reef = mix(-lagoonDepth, crestTop, crest * patches);
    let w = smoothstep(0.1, 0.35, warmCoast) * max(lagoon, crest * patches)
      * smoothstep(0.0, ${f(t.reefResolve)}, ${f(t.reefWidth)} / sampleSpacing);
    h = mix(h, max(h, reef), w);
${drawn(`    reefed = w;
    if (h > 0.0) { biomeOut = ${Biome.HotDesert}u; forest = 0.0; }
`)}  }
  // A settlement's ground lies over high water: from the shoreline of the global grid it rises by
  // a bank to the least height, and lower land than that keeps a share of its own.
  if (hold.x > 0.0 && base > 0.0 && base < 40.0 && lakeLevel < NO_LAKE * 0.5) {
    let rise = smoothstep(0.0, max(0.05, ${f(SHORE_HOLD.bank)} * globalSlope), base);
    let least = rise * hold.y + ${f(SHORE_HOLD.own)} * min(base, 3.0 * hold.y);
    // The greater of the two, rounded where they meet.
    let k = 0.5 * rise + 0.01;
    let u = clamp(0.5 + 0.5 * (h - least) / k, 0.0, 1.0);
    let held = mix(least, h, u) + k * u * (1.0 - u);
    h = mix(h, held, hold.x);
  }

${
  drawnWater
    ? `${
        t.foreshore > 0
          ? `  // The tide's flats leave the shoreline where it is, so they come after all that moves it but
  // the rivers' own land; rock and coral have none.
  foreshore *= (1.0 - skerry) * (1.0 - reefed);
  if (foreshore > 0.0) { h = foreshoreHeight(h, tideRange, mix(1.0, foreshoreK, foreshore)); }
`
          : ''
      }  // The land the water built: delta arms, fans, debris (water/forms.ts).
  let built = raiseForms(d, h, reaches);
  h = built.x;
  fertile = max(fertile, built.y);
  if (h > 0.0 && built.y > 0.0 && biomeOut <= ${Biome.SeaIce}u) { biomeOut = ${Biome.Wetland}u; }
`
    : ''
}${drawn(`  // Rivers cut their channels last, so coastal noise, skerries and
  // delta fans cannot dam them. Not under lakes: a lake bed has no channel.
  if (base > 0.0 && dryBed > 0.0) {
    // The river index's falls step down 75 m layers (PROFILE_TUNING.strata).
    let stepped = smoothstep(3.0 * ${f(PROFILE_TUNING.strata)}, 1.2 * ${f(PROFILE_TUNING.strata)}, sampleSpacing);
    ${
      planned
        ? `if (h > 0.0) { h = mix(h, max(carveWater(d, h, reaches), 0.05), dryBed); }`
        : 'h = mix(h, carveRivers(d, h, tile, stepped), dryBed);'
    }
  }
`)}${only(`  // Land stays over the sea, as the drawing kernel's carve leaves it.
  if (base > 0.0 && dryBed > 0.0 && h > 0.0) { h = mix(h, max(h, 0.05), dryBed); }
`)}  // The chosen natural wonders, after the rivers: a river's valley would
  // cut a shape away, so only its channel keeps its cut, a gorge through a wall or rim.
  let shaped = shapeWonders(d, h);
  h = ${bare ? 'shaped.x' : 'mix(shaped.x, max(min(h, shaped.x), shaped.z), riverCover)'};

  // Lake water stands only on the lake's cells: elsewhere within the
  // lake level's reach, ground the interpolation or detail left below the level is
  // raised to just above it, so the lake does not spill out to the reach's blocky edge.
  // The share is read at a noise-warped position with a noisy threshold, so shores
  // wander instead of tracing the cells' staircase.
  var lakeOut = lakeLevel;
${only(`  // No marsh lies on a salt pan or on ice.
  var pan = false;
  // The noise the lakes' shores wander by, and the word of the cell the biome is read from, where a
  // lake or a marsh may lie.
  var jit = vec3f(0.0);
  var word = 0u;
  if (max(lakeLevel, shaped.y) > NO_LAKE * 0.5 || (base > 0.0 && masks.w > 0.6)) {
    jit = jitterAt(d);
    word = matWord(dirCell(normalize(d + 1.4 * 2.0 * QUARTER_PI / f32(N) * jit)), 0);
  }
`)}  if (lakeLevel > NO_LAKE * 0.5) {
${only(`    let cellAngle = 2.0 * QUARTER_PI / f32(N);
`)}    let share = lakeFraction(normalize(d + ${f(t.lakeWarp)} * cellAngle * jit));
    let edge = 0.42 + 0.12 * noise3(d * (R / 700.0) + vec3f(6.2, 0.7, 2.9), 512u);
    // River channels near a lake keep their cut: raising them would dam the outlet.
    let outside = (1.0 - smoothstep(edge - 0.08, edge + 0.08, share))${drawn(' * (1.0 - riverCover)')};
    h = max(h, mix(h, lakeLevel + 0.6, outside));
    // Lakes in dry land are salt pans: flat white ground a little
    // below the level, no water (Bonneville, the Etosha pan).
    // With closed basins the basin's own record decides: playas are
    // crust, salt lakes keep their water; without them, dry land's lakes are pans.
    let playa = ${basins ? `f32((${bare ? 'word' : 'mat'} >> 18u) & 1u)` : `smoothstep(${f(t.playaArid[0])}, ${f(t.playaArid[1])}, masks.x)`};
    if (playa > 0.5 && h < lakeLevel) {
      h = max(lakeLevel - 0.4, 0.3);
      lakeOut = NO_LAKE;
      ${
        bare
          ? 'pan = true;'
          : `biomeOut = ${Biome.IceSheet}u;
      forest = 0.0;`
      }
    }
  }
  // A caldera's crater lake.
  if (shaped.y > NO_LAKE * 0.5 && h < shaped.y) {
    lakeOut = max(lakeOut, shaped.y);
${drawn(`    forest = 0.0;
`)}  }
  // Marshes: flat, wet ground within a few meters of a water table
  // (a river's surface on its floodplain, a lake's level on its shore, sea level on
  // low coasts) is leveled to it, with pools where the ground dips below: the pools
  // are water at the table's level, drawn like lakes. Not in dry land, on slopes,
  // in river channels or on salt pans.
  if (h > 0.0 && base > 0.0 && ${bare ? '!pan' : `biomeOut != ${Biome.IceSheet}u`}) {
    let wetClimate = 1.0 - smoothstep(${f(t.marshArid[0])}, ${f(t.marshArid[1])}, masks.x);
    let flatW = 1.0 - smoothstep(${f(t.marshSlope[0])}, ${f(t.marshSlope[1])}, globalSlope);
${drawn(patches)}    var water = NO_LAKE;
    var near = 0.0;
    if (lakeOut > NO_LAKE * 0.5) {
      water = lakeOut;
      // The shore only: the lake itself keeps its bed.
      near = (1.0 - smoothstep(1.0, ${f(t.marshRise)}, h - lakeOut)) * smoothstep(-0.5, 0.0, h - lakeOut);
    }${drawn(` else if (riverSurf > NO_LAKE * 0.5) {
      let plain = ${
        planned
          ? 'min(120.0 + 2.0 * riverHalf, 500.0)'
          : `max(${f(t.floodplainMin)}, ${f(t.floodplainWidths)} * 2.0 * riverHalf)`
      };
      water = riverSurf + 0.3;
      // A dry levee along the channel, a few samples wide; marsh beyond it.
      near = (1.0 - smoothstep(1.5 * plain, 3.0 * plain, riverDist))
        * smoothstep(riverHalf + 2.0 * sampleSpacing, riverHalf + 5.0 * sampleSpacing, riverDist)
        * (1.0 - smoothstep(1.5, ${f(t.marshRise)}, h - water));
    }`)}
    // Low coasts: salt marsh (mangroves where the coast is warm), not on beaches.
    let coastNear = smoothstep(0.6, 0.9, masks.w) * (1.0 - smoothstep(1.2, 2.5, h)) * (1.0 - beachW)${
      drawnWater && t.foreshore > 0
        ? `
      // The tide's flat is bare up to where only the highest waters reach.
      * mix(1.0, smoothstep(0.1 * tideRange, 0.4 * tideRange, h + 1e-3), foreshore)`
        : ''
    };
    var salt = 0.0;
    if (coastNear > near) {
      water = 0.25;
      near = coastNear;
      salt = 1.0;
    }
${only(`    if (near > 0.0) {
${patches}`)}    // Not on skerry coasts, whose low ground is ice-polished rock.
    // Low coasts are flat enough at three times the slope a floodplain needs.
    let flatHere = select(flatW, 1.0 - smoothstep(3.0 * ${f(t.marshSlope[0])}, 3.0 * ${f(t.marshSlope[1])}, globalSlope), salt > 0.5);
    let marsh = smoothstep(0.0, 0.45, wetClimate * flatHere * patches * near${drawn(' * (1.0 - riverCover)')}
      * (1.0 - smoothstep(0.0, 0.2, skerry)) * (1.0 - hold.x));
    if (marsh > 0.0 && water > NO_LAKE * 0.5${only(` && (word & 0xffu) != ${Biome.IceSheet}u`)}) {
      var pool = 0.0;
      var pl = ${f(t.marshPool)};
      var pa = 1.0;
      for (var o = 0; o < 3; o++) {
        let r = smoothstep(2.0, 4.0, pl / sampleSpacing);${only('\n        if (r <= 0.0) { break; }')}
        pool += pa * r * noise3(d * (R / pl) + vec3f(8.8, 0.4, 6.1) + f32(o) * vec3f(2.9, 7.3, 1.7), 512u);
        pl *= 0.45;
        pa *= 0.55;
      }
      // Pools only inside the marsh: its edge stays dry ground, so no water meets the
      // samples beyond, which carry no water table.
      let ground = water + 0.5 + 2.2 * pool;
      // Ground below the table elsewhere in the marsh's reach (a carved bank) is raised
      // just above it first, so only the pools' noise makes water.
      h = mix(max(h, water + 0.4), ground, smoothstep(0.0, 0.25, marsh));
${only('      lakeOut = water;\n')}${drawn(`      lakeOut = water;
      if (marsh > 0.2) {
        biomeOut = ${TileCover.Marsh}u;
        // Reeds and sedge, a few trees; mangroves on warm coasts.
        let stands = smoothstep(0.0, 0.35, noise3(d * (R / 400.0) + vec3f(2.0, 6.0, 1.0), 0u));
        forest = mix(forest * 0.2, 0.65 * stands, salt * smoothstep(0.2, 0.45, warmCoast));
      }
`)}    }
${only('    }\n')}  }
${
  smooth
    ? `  // Ponds, crater lakes and hot springs (water/poolsWgsl.ts), after the marshes: no site touches a
  // valley, a lake or the shore.
  if (base > 0.0 && segs[tile.pools] > 0.0) {
    let pool = poolsAt(d, h, base, smoothGround, reaches.hill, sampleSpacing, tile);
    // The bed plane stays where it is: the sample's height over it moves with the ground.
    if (strataWord != 0u) { strataWord = encodeStrata(strataS(strataWord) + pool.h - h, strataCode(strataWord)); }
    h = pool.h;
    if (pool.level > NO_LAKE * 0.5) { lakeOut = pool.level; }
    forest *= pool.forest;
    if (pool.cover != 0u) { biomeOut = pool.cover; }
  }
`
    : ''
}${
    kettles
      ? `  // A kettle's pond (WP-2.63): water at its level over the bowl, after the marshes, which
  // would level it; not where the skerries or a river reshaped the ground.
  if (lsWater > NO_STAMP_WATER * 0.5 && h < lsWater && skerry <= 0.0 && riverCover <= 0.0) {
    lakeOut = max(lakeOut, lsWater);
    forest = 0.0;
  }
`
      : ''
  }${
    bare
      ? `  // The ground itself, or how high it stands over the water there (\`freeboard\`).
  outSample[slot] = select(h, min(h - bitcast<f32>(tile.tide), h - lakeOut), tile.water != 0u);`
      : `  // River banks: ground just outside a channel and within about a
  // meter and a half of its water is a bar, sand on lowland rivers and gravel on steep
  // or glacial ones, in patches that alternate along and across the river (point
  // bars, shoals). Not in marshes, under lakes or in towns' ground (none here yet).
  if (h > 0.0 && riverSurf > NO_LAKE * 0.5 && h >= lakeOut && biomeOut != ${TileCover.Marsh}u) {
    let barWidth = max(${f(t.barWidths)} * riverHalf, 1.5 * sampleSpacing);
    let beyond = riverDist - riverHalf;
    let rise = h - riverSurf;
    let bars = smoothstep(-0.1, 0.25, noise3(d * (R / max(8.0 * riverHalf, 300.0)) + vec3f(1.7, 3.3, 9.1), 512u));
    if (beyond > -0.5 * sampleSpacing && beyond < barWidth && rise < ${f(t.barRise)} && bars > 0.5) {
      let steep = smoothstep(0.015, 0.04, globalSlope) + smoothstep(0.45, 0.85, masks.y);
      biomeOut = select(${TileCover.Beach}u, ${TileCover.Gravel}u, steep > 0.5);
      forest = 0.0;
    }
  }
  // Sand on the beaches of gentle coves; bare rock on islets and stacks.
  let sandTop = ${f(t.beachSand)} * (1.0 + 0.5 * noise3(d * (R / 600.0) + vec3f(0.3, 5.5, 2.2), 512u));
  if (h > 0.0 && beachW > 0.25 && h < sandTop && h >= lakeOut && biomeOut != ${TileCover.Marsh}u && skerry <= 0.0) {
    biomeOut = ${TileCover.Beach}u;
    forest = 0.0;
  }
  if (h > 0.0 && rockyShore > 0.0 && biomeOut <= ${Biome.SeaIce}u) {
    biomeOut = ${Biome.Alpine}u;
    forest = 0.0;
  }
  // Dry ground on a water biome (lake shores, islets and coastal ground over global
  // sea cells) takes a land biome near it, not the water's color.
  if (h > 0.0 && h >= lakeOut && biomeOut <= ${Biome.SeaIce}u) { biomeOut = landBiomeNear(d); }
  outSample[slot] = vec4u(bitcast<u32>(h), bitcast<u32>(lakeOut),
    biomeOut | (u32(riverCover * 255.0) << 8u) | (mat & 0x10000u) | maskBits
    | (u32(clamp(forest, 0.0, 1.0) * 255.0) << 24u), strataWord);`
  }
}`;
  return bare ? readersOnSpots(text) : text;
}

/**
 * Has the kernels compiled that a build of a world of this size will ask for, beside its first
 * stages: on some drivers each takes many seconds (D-565). They hang on nothing of the world
 * (`tileKernelText`), and a wrong guess costs no more than the stage's own wait. `drawing` is the
 * tiles' own, which every world needs, with the big forms' pass after it (`forms`); `bare` the levels whose bare ground will be read: a new world
 * reads level 6 and level 3, a world stored without its ground level 3, any other none. With `after`
 * they compile one after another behind it, where memory is short. Resolves once all are there.
 */
export async function warmTileKernels(
  gpu: GpuContext,
  world: { n: number; radius: number; reliefScale: number; geologyN: number },
  {
    bare,
    drawing,
    forms = false,
    after,
  }: { bare: readonly number[]; drawing: boolean; forms?: boolean; after: Promise<void> | null },
  tuning?: Partial<typeof TILE_SYNTH_TUNING>,
): Promise<void> {
  const shape: TileKernelShape = {
    ...world,
    tuning: { ...TILE_SYNTH_TUNING, ...tuning },
    wideBeds: () => false,
    planned: true,
    pools: true,
    basins: true,
  };
  const wanted = [
    ...bare.map((level) => (): Promise<unknown> => {
      const spacing = sampleSpacing(level, world.radius);
      return exactKernelSoon(
        gpu,
        tileKernelText(shape, { spacing }),
        `the bare ground at level ${level}`,
      );
    }),
    ...(drawing ? [() => gpu.kernelSoon(tileKernelText(shape, null), 'main', DATA_TILES)] : []),
    ...(drawing && forms ? [() => formsKernel(gpu)] : []),
  ];
  // A kernel that is refused fails the stage that needs it.
  const all: Promise<unknown>[] = [];
  let last: Promise<unknown> = after ?? Promise.resolve();
  for (const make of wanted) {
    last = (after ? last.then(make) : make()).catch(() => undefined);
    all.push(last);
  }
  await Promise.all([after, ...all]);
}

const SAMPLES = TILE_STRIDE * TILE_STRIDE;
/** The drawing kernel's name in the GPU's messages. */
const DATA_TILES = 'the data tiles';
/** Words of the kernel's `Tile`. */
const TILE_WORDS = 14;

/** Dispatches of the bare ground under way at once. */
const UNDER_WAY = 3;

/** Sample spacing (m) at a level. */
export function sampleSpacing(level: number, radius: number): number {
  return ((Math.PI / 2) * radius) / (TILE_TEXELS * (1 << level));
}

export class TileSynthesizer {
  readonly tuning: typeof TILE_SYNTH_TUNING;
  /** The drawing kernel; compiled on the spot where nobody waited for `ready`. */
  readonly drawing: () => GPUComputePipeline;
  /** This world's own numbers in the kernels but its rock record, which its seed makes (tools). */
  readonly own: string;
  /** The drawing kernel's text. */
  private readonly text: string;
  /** The kernel's text; for `bare`, the ground without water on the tiles of one level. */
  private readonly source: (bare: BareLevel | null) => string;
  /** The bare kernels' texts, by level. */
  private readonly bareTexts = new Map<number, string>();
  /** The global cells' words before the tide's bits, until a plan brings them (water/foreshore.ts). */
  private words: Uint32Array | null = null;
  /** The rivers, and the plan's reaches; whether the kernel was built for a plan and its pools. */
  private index: RiverIndex;
  private water: TileWater | null;
  /** The big forms its tiles carry (WP-2.155); none until `setForms`. */
  private forms: { forms: BigForms; kernel: GPUComputePipeline } | null = null;
  private readonly planned: boolean;
  private readonly pools: boolean;
  private readonly perm: GPUBuffer;
  /** Per global cell, five words: packed material, and the lake level's f32 bits. */
  private readonly material: GPUBuffer;
  /** Per global cell: landform masks, four unorm8 (landformMasks.ts). */
  private readonly masks: GPUBuffer;
  /** The landform stamps' gates, two words per global cell (landforms.ts), or null without them. */
  readonly stampGates: Uint32Array | null;
  /**
   * Makes the water's blocks of `generate`'s tiles while a build asks for thousands (WP-2.175); null
   * has them made here, as the renderer's own are.
   */
  maker: BlockMaker | null = null;
  private readonly firstWavelength: number;
  /** The settlements whose ground the kernels fold level. */
  settlements!: readonly TileSettlement[];
  /** The sea's own field, from the global grid alone. */
  private sea: Coast | null = null;
  /** High water (m over the mean sea) at each: half the tidal range. */
  private highWaters!: Float32Array;
  /** The height (m) their shores are held at: `SHORE_HOLD.over` over high water, 0 far from the sea. */
  private shoreHeights!: Float32Array;
  /** Those the kernels read: all but the hamlets far from the sea. */
  private folds!: readonly number[];
  /** The geological record whose columns the strata words name (null without the remap). */
  readonly geology: GeologyRecord | null;

  constructor(
    private readonly grid: GlobalGrid,
    private readonly opts: TileSynthOptions,
  ) {
    const t = (this.tuning = { ...TILE_SYNTH_TUNING, ...opts.tuning });
    const { stamps } = reliefOf(t);
    const gpu = grid.gpu;
    const R = opts.radius;
    this.firstWavelength = firstWavelength(t, grid.n, R);
    this.settle(opts.settlements ?? []);

    const r = rng(opts.seed, 'tiles');
    // The noise tables, then the layered rock's warp and its record (WP-2.71): one buffer, since
    // WebGPU's default allows eight storage buffers in a stage and the kernel binds eight.
    const geology = t.layeredRemap > 0 ? opts.geology : undefined;
    const water = opts.water ?? null;
    // The plan's ponds, crater lakes and hot springs (`water/pools.ts`), in place of the stamps'
    // kettles.
    const pools = water === 'planned' || (water?.pools ?? null) !== null;
    this.pools = pools;
    this.water = water === 'planned' ? null : water;
    this.index = opts.index;
    this.planned = water !== null;
    this.geology = geology ?? null;
    const noises = [new Noise3(r.fork('detail')), new Noise3(r.fork('gullies'))];
    if (geology) noises.push(layeredRockNoise(geology));
    const perm = packPermutations(noises);
    const shape: TileKernelShape = {
      n: grid.n,
      radius: R,
      reliefScale: opts.reliefScale,
      tuning: t,
      geologyN: geology ? geology.n : null,
      wideBeds: (spacing) => geology !== undefined && bedsResolved(geology, spacing),
      planned: this.planned,
      pools,
      basins: opts.basinCell !== undefined,
    };
    const beds = geology ? packLayeredRock(geology) : null;
    const own = worldWords(
      opts.seed,
      stampLayout(opts.seed, grid.n, R),
      opts.wonders ?? [],
      perm.length,
      beds,
    );
    const rock = beds?.words.length ?? 0;
    this.own = [...own.subarray(0, WORLD_WORDS), ...own.subarray(WORLD_WORDS + rock)].join();
    const all = new Uint32Array(perm.length + own.length);
    all.set(perm);
    all.set(own, perm.length);
    this.perm = gpu.storageFrom(all, 'tiles.perm');
    // Per cell, five words: biome | lake << 16 | forest << 24, then two half floats: the lake
    // surface (the Priority-Flood fill level, terrain + depth) and the treeline.
    // Half floats give about 1 m at these heights: lake levels are flat per lake and
    // lakes are at least 3 m deep, so that is enough.
    // Closed basins: bit 17 salt lake, bit 18 playa; a playa's cells
    // carry its crust's level like a lake, so the shore code below shapes them.
    // Bit 19: the cell's tree line lies on or under its valley floor, where heights are
    // compressed by reliefScale (WP-2.80, D-371).
    // Word 4: the prevailing wind, east and north half floats in the field's relative
    // scale (0..1), for the tree line's lee shelter (WP-2.108, D-559); zero without
    // the wind maps.
    const floor = opts.valleyFloor;
    const dn = floor ? Math.round(Math.sqrt(floor.length / 6)) : 0;
    const k = floor ? grid.n / dn : 0;
    const treelineLow = (c: number): boolean => {
      if (!floor || !Number.isInteger(k)) return false;
      const n = grid.n;
      const face = Math.floor(c / (n * n));
      const j = Math.floor((c % (n * n)) / n);
      const i = c % n;
      const d = (face * dn + Math.floor(j / k)) * dn + Math.floor(i / k);
      return opts.treeline[c]! <= Math.max(0, floor[d]!);
    };
    // Words 2 and 3: the landform stamps' gates (WP-2.63, landforms.ts), zero without them.
    const gates = stamps
      ? buildStampGates({
          n: grid.n,
          radius: R,
          biome: opts.biome,
          height: opts.height,
          treeline: opts.treeline,
          lakeDepth: opts.lakeDepth,
          lithology: opts.lithology,
          province: opts.province,
          settlements: levelSettlements(this.settlements),
          iceSheetKettles: pools,
        })
      : null;
    this.stampGates = gates;
    this.joinPools();
    // The prevailing wind per global cell (WP-2.108, D-559), as east and north half
    // floats in the field's relative scale (0..1) in word 4: each global cell reads the
    // tectonic cell its center falls in, the same box mapping the valley floor's
    // display grid uses the other way. Without wind maps the words stay zero and the
    // lee shelter falls away.
    const windEast = opts.windEast;
    const windNorth = opts.windNorth;
    const wn =
      windEast && windNorth && windEast.length === windNorth.length
        ? Math.round(Math.sqrt(windEast.length / 6))
        : 0;
    const windReady = wn >= 2 && 6 * wn * wn === windEast?.length;
    const packed = new Uint32Array(grid.cellCount * 5);
    for (let c = 0; c < grid.cellCount; c++) {
      if (windReady) {
        const n = grid.n;
        const face = Math.floor(c / (n * n));
        const j = Math.floor((c % (n * n)) / n);
        const i = c % n;
        const t =
          (face * wn + Math.floor(((j + 0.5) * wn) / n)) * wn + Math.floor(((i + 0.5) * wn) / n);
        packed[c * 5 + 4] = toHalf(windEast![t]!) | (toHalf(windNorth![t]!) << 16);
      }
      if (gates) {
        packed[c * 5 + 2] = gates[c * 2]!;
        packed[c * 5 + 3] = gates[c * 2 + 1]!;
      }
      const depth = opts.lakeDepth[c]!;
      const basin = opts.basinCell?.[c] ?? 0;
      const playa = basin === BasinCell.Playa;
      packed[c * 5] =
        opts.biome[c]! |
        (treelineLow(c) ? 1 << 19 : 0) |
        (depth > 0 || playa ? 1 << 16 : 0) |
        (basin === BasinCell.SaltLake ? 1 << 17 : 0) |
        (playa ? 1 << 18 : 0) |
        (opts.forest[c]! << 24);
      const level =
        depth > 0 ? opts.height[c]! + depth : playa ? opts.basinLevel![c]! : NO_LAKE_HALF;
      packed[c * 5 + 1] = toHalf(level) | (toHalf(Math.max(-60_000, opts.treeline[c]!)) << 16);
    }
    // Bits 8-15 and 20-23: the tide, once a water plan gives it (water/foreshore.ts).
    this.material = gpu.storageFrom(packed, 'tiles.globalMaterial');
    if (this.planned && t.foreshore > 0) this.words = packed;
    this.joinTide();
    this.masks = buildLandformMasks(
      grid,
      opts.biome,
      opts.height,
      opts.treeline,
      opts.lithology,
      opts.province,
    );

    // The kernels' text holds nothing of this one world: its own numbers are in `perm`.
    this.source = (bare) => tileKernelText(shape, bare);
    const text = (this.text = this.source(null));
    this.drawing = () => gpu.kernel(text, 'main', DATA_TILES);
  }

  /** Compiles the drawing kernel beside everything else; resolves once `drawing` takes no time. */
  async ready(): Promise<void> {
    await this.gpu.kernelSoon(this.text, 'main', DATA_TILES);
  }

  /** The landform masks read back, two words per global cell (tools; landformMasks.ts). */
  async readMasks(): Promise<Uint32Array> {
    return new Uint32Array(await this.grid.gpu.read(this.masks));
  }

  /** The GPU the synthesizer runs on (three's device in the app). */
  get gpu(): GpuContext {
    return this.grid.gpu;
  }

  /**
   * Puts the settlements on the ground, in place of those before: whose hills are leveled and whose
   * shores are held. Tiles made before keep the old ones; and the stamps' gates stay as the first
   * ones had them, which matters to a kettle hole beside a new place alone. For who asks where
   * settlements belong before the world is drawn (`open/foundAshore.ts`).
   */
  settle(settlements: readonly TileSettlement[]): void {
    if (settlements.some((s, i, l) => l[i - 1]?.hamlet && !s.hamlet))
      throw new RangeError('The hamlets come last in the settlements');
    const { height, radius, seed } = this.opts;
    const { n } = this.grid;
    this.settlements = settlements;
    // The plan's tide (water/foreshore.ts) comes later than the bare ground, which holds the shore
    // at the same height.
    if (settlements.length > 0) this.sea ??= new Coast(height, n, radius, seed);
    const at = new Vec3d();
    this.highWaters = Float32Array.from(
      settlements,
      ({ dir }) => 0.5 * this.sea!.tidalRange(at.set(dir[0], dir[1], dir[2])),
    );
    const near = shoresNear(settlements, height, n, radius, this.tuning.settlementFold);
    const holds = near.map((is, i) => is && !settlements[i]!.piles);
    this.shoreHeights = this.highWaters.map((h, i) => (holds[i] ? h + SHORE_HOLD.over : 0));
    // An inland hamlet asks nothing of the kernel.
    this.folds = settlements.flatMap((s, i) => (s.hamlet && !holds[i] ? [] : [i]));
  }

  /**
   * The settlements whose folds reach tile `k` (with its border samples): those whose built-up
   * radius plus the fold's margin come within the tile's bounding cap. A settlement left out
   * reaches none of its samples, so neighboring tiles agree on the samples they share.
   */
  private settlementsForTile(k: TileKey): number[] {
    if (this.folds.length === 0) return [];
    const [m0, m1] = this.tuning.settlementFold;
    const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
    let capCos = 1;
    const corner = new Vec3d();
    for (const [sx, sy] of [
      [-TILE_BORDER, -TILE_BORDER],
      [TILE_TEXELS + TILE_BORDER, -TILE_BORDER],
      [-TILE_BORDER, TILE_TEXELS + TILE_BORDER],
      [TILE_TEXELS + TILE_BORDER, TILE_TEXELS + TILE_BORDER],
    ] as const) {
      tileSampleDirection(k, sx, sy, corner);
      capCos = Math.min(capCos, c.dot(corner));
    }
    const cap = exact.acos(Math.min(1, capCos));
    const R = this.opts.radius;
    const out: number[] = [];
    for (const i of this.folds) {
      const st = this.settlements[i]!;
      const reach = (st.radius * (1 + m1) + m0) / R;
      const dot = c.x * st.dir[0] + c.y * st.dir[1] + c.z * st.dir[2];
      // A little slack over the cap: the kernel's distances are float32.
      const most = cap + reach + 200 / R;
      // Nearly all lie far away: cos x is never under 1 - x²/2.
      if (dot < 1 - most * most * 0.500001) continue;
      if (exact.acos(Math.min(1, dot)) <= most) out.push(i);
    }
    return out;
  }

  /** A tile's settlements as the kernels count them: those that level the hills, then all of them. */
  private settleCounts(ids: readonly number[]): number {
    const hamlet = ids.findIndex((i) => this.settlements[i]!.hamlet);
    return (hamlet < 0 ? ids.length : hamlet) | (ids.length << 16);
  }

  /** A settlement's record in `segs`. */
  private settleRecord(id: number): number[] {
    const { dir, radius } = this.settlements[id]!;
    return [dir[0], dir[1], dir[2], radius, this.shoreHeights[id]!, shoreHeld(radius)];
  }

  /** High water (m over the mean sea) at settlement `id`. */
  highWater(id: number): number {
    return this.highWaters[id]!;
  }

  /** Detail octaves at a level (0 at and above the global grid's resolution). */
  octavesAt(level: number): number {
    const t = this.tuning;
    const minLambda = Math.max(2 * sampleSpacing(level, this.opts.radius), t.minWavelength);
    let o = 0;
    while (this.firstWavelength / exact.pow(2, o) >= minLambda && o < 12) o++;
    return o;
  }

  /** The rivers of a plan made after the synthesizer (`water: 'planned'`). */
  plan(index: RiverIndex, water: TileWater): void {
    if (!this.planned || this.water) throw new Error('No water plan is awaited');
    if ((water.pools !== null) !== this.pools) throw new Error('A plan with its pools is awaited');
    this.index = index;
    this.water = water;
    this.joinPools();
    this.joinTide();
  }

  /** Builds what tile `k` lacks of the plan's streams until `until`: `TileWater.prepare`. */
  prepare(k: TileKey, until: number): boolean {
    return this.water?.prepare(k, until) ?? true;
  }

  /** Gives the global cells the plan's tide. */
  private joinTide(): void {
    if (!this.water || !this.words) return;
    const { words } = this;
    const tide = tideWords(this.water.coast, this.opts.height, this.grid.n);
    for (let c = 0; c < tide.length; c++) words[c * 5] = words[c * 5]! | tide[c]!;
    this.grid.gpu.write(this.material, words);
    this.words = null;
  }

  private joinPools(): void {
    const { seed, radius } = this.opts;
    if (this.stampGates)
      this.water?.pools?.useStamps(stampLayout(seed, this.grid.n, radius), this.stampGates);
  }

  /**
   * The tiles the drawing kernel makes of the ground before any water: `bare`'s heights as this GPU
   * rounds them, and the cover. The tests hold the bare kernel to it, and `exact` to exact.
   */
  async dry(keys: readonly TileKey[], exact = false): Promise<TileData[]> {
    if (!this.planned)
      throw new Error('Only a kernel built for a water plan draws the ground without water');
    const gpu = this.grid.gpu;
    if (exact) await prepareExact(gpu);
    const kernel = exact ? exactKernel(gpu, this.source(null)) : this.drawing();
    const out = this.dispatchBatch(keys, true, kernel);
    const raw = await gpu.read(out);
    out.destroy();
    return this.unpack(keys, raw);
  }

  /** The WGSL of the bare ground's kernel on the tiles of a level, before the exact rewrite. */
  bareWgsl(level: number): string {
    let text = this.bareTexts.get(level);
    if (!text) {
      text = this.source({ spacing: sampleSpacing(level, this.opts.radius) });
      this.bareTexts.set(level, text);
    }
    return text;
  }

  /**
   * The ground before any river, stream or pool, heights alone: what a water plan reads
   * (`water/drawnGround.ts`) and the peaks' tops (`geography/finalRelief.ts`). Its kernel is an
   * exact one, a level's own, so the heights are the same bits on every GPU (D-1010). Throws where
   * the GPU raised an error meanwhile. `inexact` runs the text as it is, for comparison.
   */
  async bare(keys: readonly TileKey[], inexact = false): Promise<BareTile[]> {
    return this.exactHeights(keys, null, inexact);
  }

  /**
   * How high (m) the ground of `bare` stands over the water that is drawn on it: over the sea at
   * `high` m, over a lake or a marsh's pool at its own level; 0 and less is under water. The same
   * kernel's text, so that what asks where the land is dry (the settlements' planner) sees the
   * shore that is drawn; exact too. The rivers and the plan's ponds are not in it.
   */
  async freeboard(keys: readonly TileKey[], high: number): Promise<BareTile[]> {
    return this.exactHeights(keys, high, false);
  }

  /**
   * `freeboard` of small squares of ground, each named by the tile `TILE_PART.deeper` levels below
   * the tile it is part of, `level`: that tile's own values at the `TILE_PART.samples`² of its
   * samples that lie there, edges included. For who asks for a few of them (`settlements/ashore.ts`).
   */
  async freeboardParts(
    parts: readonly TileKey[],
    level: number,
    high: number,
  ): Promise<BareTile[]> {
    if (parts.some((p) => p.level !== level + TILE_PART.deeper))
      throw new RangeError(`A part of a level-${level} tile is asked`);
    return this.exactHeights(parts, high, false, TILE_PART);
  }

  /** `bare` of small squares of ground, named as `freeboardParts` names them. */
  async bareParts(parts: readonly TileKey[], level: number): Promise<BareTile[]> {
    if (parts.some((p) => p.level !== level + TILE_PART.deeper))
      throw new RangeError(`A part of a level-${level} tile is asked`);
    return this.exactHeights(parts, null, false, TILE_PART);
  }

  private async exactHeights(
    keys: readonly TileKey[],
    high: number | null,
    inexact: boolean,
    part: typeof TILE_PART | null = null,
  ): Promise<BareTile[]> {
    if (keys.length === 0) return [];
    const deeper = part?.deeper ?? 0;
    const samples = part ? part.samples * part.samples : SAMPLES;
    const gpu = this.grid.gpu;
    const since = gpu.mark();
    const t0 = performance.now();
    // In integers a tile takes several times as long: one at a time, so that no dispatch does.
    const one = Math.floor(SAMPLES / samples);
    const slow = !inexact && (await prepareExact(gpu)) === 'integer';
    const most = slow ? one : 4 * one;
    const out: BareTile[] = new Array<BareTile>(keys.length);
    // A few at a time are under way: while the CPU reads one the GPU makes the next.
    const under: Promise<void>[] = [];
    for (const at of new Set(keys.map((k) => k.level))) {
      const level = at - deeper;
      if (level > MAX_BAKED_LEVEL) throw new RangeError(`Level ${level} > ${MAX_BAKED_LEVEL}`);
      const all = keys.flatMap((k, i) => (k.level === at ? [i] : []));
      const code = this.bareWgsl(level);
      const asked = performance.now();
      const kernel = inexact
        ? gpu.kernel(code)
        : await exactKernelSoon(gpu, code, `the bare ground at level ${level}`);
      gpu.tally.waitedMs += performance.now() - asked;
      for (let first = 0; first < all.length; first += most) {
        const at = all.slice(first, first + most);
        gpu.tally.bareCalls++;
        gpu.tally.bareTiles += (at.length * samples) / SAMPLES;
        const batch = this.dispatchBare(
          kernel,
          at.map((i) => keys[i]!),
          high,
          part,
        );
        const read = gpu.read(batch).then((raw) => {
          batch.destroy();
          const heights = new Float32Array(raw);
          at.forEach((i, slot) => {
            const height = heights.slice(slot * samples, (slot + 1) * samples);
            out[i] = { key: keys[i]!, height };
          });
        });
        // Where one fails the call does, and those after it are not waited for.
        read.catch(() => undefined);
        under.push(read);
        if (under.length >= UNDER_WAY) await under.shift();
      }
    }
    await Promise.all(under);
    gpu.tally.bareMs += performance.now() - t0;
    await gpu.check(since, 'The bare ground');
    return out;
  }

  /**
   * Records a bare kernel for `keys`, or for those parts of tiles, and returns its output: per key
   * its samples, TILE_STRIDE² of a whole tile, f32 (caller destroys).
   */
  private dispatchBare(
    kernel: GPUComputePipeline,
    keys: readonly TileKey[],
    high: number | null,
    part: typeof TILE_PART | null,
  ): GPUBuffer {
    const gpu = this.grid.gpu;
    const deeper = part?.deeper ?? 0;
    const side = part?.samples ?? TILE_STRIDE;
    /** Where a part begins among its tile's samples, its border before it. */
    const first = (k: number): number =>
      part ? (k % (1 << deeper)) * part.texels + TILE_BORDER : 0;
    const tileWords = new Int32Array(keys.length * TILE_WORDS);
    const settled = keys.map((k) => this.settlementsForTile(k));
    const count = settled.reduce((s, ids) => s + ids.length, 0);
    const segData = new Float32Array(Math.max(1, count) * RIVER_SEGMENT_FIELDS);
    const highBits = new Int32Array(exactFloats(new Float32Array([high ?? 0])).buffer)[0]!;
    let at = 0;
    keys.forEach((k, slot) => {
      const w = slot * TILE_WORDS;
      tileWords.set([k.face, k.level - deeper, k.x >> deeper, k.y >> deeper], w);
      tileWords[w + 4] = first(k.x) | (first(k.y) << 16);
      tileWords[w + 5] = side;
      tileWords[w + 6] = this.octavesAt(k.level - deeper);
      tileWords[w + 9] = at;
      tileWords[w + 10] = this.settleCounts(settled[slot]!);
      tileWords[w + 11] = high === null ? 0 : 1;
      tileWords[w + 13] = highBits;
      for (const id of settled[slot]!)
        segData.set(this.settleRecord(id), at++ * RIVER_SEGMENT_FIELDS);
    });
    const tilesBuf = gpu.storageFrom(tileWords, 'tiles.bareParams');
    const segBuf = gpu.storageFrom(exactFloats(segData), 'tiles.bareFolds');
    const out = gpu.storage(keys.length * side * side * 4, 'tiles.bareHeights');
    gpu.dispatch(
      kernel,
      [
        this.perm,
        this.grid.get('height'),
        this.grid.get('uplift'),
        this.material,
        segBuf,
        tilesBuf,
        out,
        this.masks,
      ],
      [Math.ceil((side * side) / WORKGROUP_SIZE), 1, keys.length],
    );
    gpu.flush();
    for (const b of [tilesBuf, segBuf]) b.destroy();
    return out;
  }

  /** The big forms (WP-2.155) that every data tile made from now on carries; null for none. */
  async setForms(forms: BigForms | null): Promise<void> {
    const some = forms && forms.forms.length > 0 ? forms : null;
    this.forms = some && { forms: some, kernel: await formsKernel(this.grid.gpu) };
  }

  /** The big forms the tiles carry, if any. */
  get bigForms(): BigForms | null {
    return this.forms?.forms ?? null;
  }

  /**
   * Generates `keys` in one batch and reads them back. Levels must not exceed MAX_BAKED_LEVEL.
   * `streams` false leaves out the water plan's small streams and the kettles beside them: a data
   * tile's take tens of milliseconds and a megabyte that stays, too much for who reads the ground of
   * a whole world and stops at no brook (the tracks' router, WP-2.191a).
   */
  async generate(keys: readonly TileKey[], streams = true): Promise<TileData[]> {
    if (keys.length === 0) return [];
    // Level-6 tiles alone read the streams, and enough of them to have them made elsewhere.
    const helped = this.maker && streams && keys.every((k) => k.level === MAX_BAKED_LEVEL);
    const blocks = helped ? await this.maker!.make(keys) : null;
    const out = this.dispatchBatch(keys, false, this.drawing(), streams, blocks);
    const data = await this.grid.gpu.readWith(out, out.size, 0, (raw) => this.unpack(keys, raw));
    out.destroy();
    return data;
  }

  /**
   * Generates a batch into pages of `pool` and, for the tiles the CPU needs, reads it
   * back (WP-2.12b): a tile with a page gets its page and summary and is not read back
   * unless it also asks for `cpu`. Levels must not exceed MAX_BAKED_LEVEL.
   */
  async synthesize(
    requests: readonly TileRequest[],
    pool: TilePagePool | null,
    samplePool: TileSamplePool | null = null,
  ): Promise<TileResult[]> {
    if (requests.length === 0) return [];
    // The tiles read back come first, so one copy covers them.
    const order = requests
      .map((r, i) => ({ r, i }))
      .sort((a, b) => Number(b.r.cpu) - Number(a.r.cpu) || a.i - b.i);
    const keys = order.map((o) => o.r.key);
    const cpuCount = order.filter((o) => o.r.cpu).length;
    const out = this.dispatchBatch(keys);
    const jobs: PageJob[] = [];
    order.forEach((o, slot) => {
      if (o.r.page !== null) {
        if (!pool) throw new Error('A page was asked for without a pool');
        jobs.push({ key: o.r.key, slot, page: o.r.page });
      }
    });
    const summaries = pool && jobs.length > 0 ? pool.write(out, jobs) : null;
    const gpu = this.grid.gpu;
    order.forEach((o, slot) => {
      const e = o.r.samples;
      if (e === null || e === undefined) return;
      if (!samplePool || e < 0 || e >= samplePool.capacity)
        throw new RangeError(`Sample pool entry ${e}`);
      gpu.copy(out, samplePool.buffer, SAMPLES * 16, slot * SAMPLES * 16, e * SAMPLES * 16);
    });
    gpu.flush();
    const [data, sums] = await Promise.all([
      cpuCount > 0
        ? gpu.readWith(out, cpuCount * SAMPLES * 16, 0, (raw) =>
            this.unpack(keys.slice(0, cpuCount), raw),
          )
        : Promise.resolve<TileData[]>([]),
      summaries ? gpu.read(summaries) : Promise.resolve(null),
    ]);
    out.destroy();
    summaries?.destroy();
    const sumF = sums ? new Float32Array(sums) : null;
    const results: TileResult[] = new Array<TileResult>(requests.length);
    let j = 0;
    order.forEach((o, slot) => {
      results[o.i] = {
        key: o.r.key,
        data: slot < cpuCount ? data[slot]! : null,
        summary: o.r.page !== null ? readSummary(sumF!, j++) : null,
      };
    });
    return results;
  }

  /** Records the kernel for `keys` and returns its output, TILE_STRIDE² vec4u per tile (caller destroys). */
  private dispatchBatch(
    keys: readonly TileKey[],
    dry = false,
    kernel: GPUComputePipeline = this.drawing(),
    streams = true,
    made: readonly TileBlocks[] | null = null,
  ): GPUBuffer {
    const gpu = this.grid.gpu;
    const t = this.tuning;
    const water = dry ? null : this.water;
    if (this.planned && !dry && !water) throw new Error('The water plan has not come yet');
    const tileWords = new Int32Array(keys.length * TILE_WORDS);
    // Each tile's river segments, simplified to its texel (a migrated river's fine
    // segments would otherwise cost a coarse tile a thousand per sample).
    const src = this.index.segments.data;
    const segRecords: Float64Array[] = [];
    let segTotal = 0;
    const deltaIds: number[][] = [];
    keys.forEach((k, slot) => {
      if (k.level > MAX_BAKED_LEVEL) throw new RangeError(`Level ${k.level} > ${MAX_BAKED_LEVEL}`);
      const ids =
        k.level >= RIVER_INDEX_LEVEL && !this.planned
          ? this.index.forTile(k, t.riverReach, this.opts.radius)
          : [];
      const recs = simplifyTileSegments(
        src,
        ids,
        texelSizeAtLevel(k.level, this.opts.radius),
        this.opts.radius,
      );
      const count = recs.length / RIVER_SEGMENT_FIELDS;
      const w = slot * TILE_WORDS;
      tileWords[w] = k.face;
      tileWords[w + 1] = k.level;
      tileWords[w + 2] = k.x;
      tileWords[w + 3] = k.y;
      tileWords[w + 4] = segTotal;
      tileWords[w + 5] = count;
      tileWords[w + 6] = this.octavesAt(k.level);
      segRecords.push(recs);
      segTotal += count;
      deltaIds.push(this.index.deltasForTile(k, this.opts.radius));
    });
    // Delta records follow the segments in the same buffer (same stride), then the
    // settlements' (WP-2.41).
    let deltaAt = segTotal;
    deltaIds.forEach((ids, slot) => {
      tileWords[slot * TILE_WORDS + 7] = deltaAt;
      tileWords[slot * TILE_WORDS + 8] = ids.length;
      deltaAt += ids.length;
    });
    const settleIds = keys.map((k) => this.settlementsForTile(k));
    let settleAt = deltaAt;
    settleIds.forEach((ids, slot) => {
      tileWords[slot * TILE_WORDS + 9] = settleAt;
      tileWords[slot * TILE_WORDS + 10] = this.settleCounts(ids);
      settleAt += ids.length;
    });
    // The water plan's blocks last: a table of bins and the reaches' records, per tile.
    let words = Math.max(1, settleAt) * RIVER_SEGMENT_FIELDS;
    const blocks = this.planned
      ? keys.map((k, slot) => {
          const block =
            water && k.level >= RIVER_INDEX_LEVEL
              ? made
                ? moveBlock(made[slot]!.water, words)
                : water.block(k, words, streams)
              : emptyWaterBlock(words);
          tileWords[slot * TILE_WORDS + 11] = words;
          words += block.length;
          return block;
        })
      : [];
    const pools = this.pools
      ? keys.map((k, slot) => {
          const block = made
            ? made[slot]!.pools
            : water
              ? water.pools!.block(k, streams)
              : new Float32Array(1);
          tileWords[slot * TILE_WORDS + 12] = words;
          words += block.length;
          return block;
        })
      : [];
    if (water && t.foreshore > 0)
      for (let slot = 0; slot < keys.length; slot++) tileWords[slot * TILE_WORDS + 13] = 1;
    const segData = new Float32Array(words);
    blocks.forEach((b, slot) => segData.set(b, tileWords[slot * TILE_WORDS + 11]!));
    pools.forEach((b, slot) => segData.set(b, tileWords[slot * TILE_WORDS + 12]!));
    let segAt = 0;
    for (const recs of segRecords) {
      segData.set(recs, segAt);
      segAt += recs.length;
    }
    const deltas = this.index.deltas;
    let at = segTotal;
    for (const ids of deltaIds) {
      for (const id of ids) {
        for (let k = 0; k < DELTA_FIELDS; k++) {
          segData[at * RIVER_SEGMENT_FIELDS + k] = deltas[id * DELTA_FIELDS + k]!;
        }
        at++;
      }
    }

    for (const ids of settleIds) {
      for (const id of ids) {
        segData.set(this.settleRecord(id), at * RIVER_SEGMENT_FIELDS);
        at++;
      }
    }

    const tilesBuf = gpu.storageFrom(tileWords, 'tiles.params');
    const segBuf = gpu.storageFrom(segData, 'tiles.segments');
    const out = gpu.storage(keys.length * SAMPLES * 16, 'tiles.samples');
    gpu.dispatch(
      kernel,
      [
        this.perm,
        this.grid.get('height'),
        this.grid.get('uplift'),
        this.material,
        segBuf,
        tilesBuf,
        out,
        this.masks,
      ],
      [Math.ceil(SAMPLES / WORKGROUP_SIZE), 1, keys.length],
    );
    gpu.flush();
    for (const b of [tilesBuf, segBuf]) b.destroy();
    if (this.forms && !dry) raiseForms(gpu, this.forms.kernel, this.forms.forms, keys, out);
    return out;
  }

  /** Unpacks a read-back batch into TileData. */
  private unpack(keys: readonly TileKey[], raw: ArrayBuffer): TileData[] {
    const asF32 = new Float32Array(raw);
    const asU32 = new Uint32Array(raw);
    return keys.map((key, slot) => {
      const height = new Float32Array(SAMPLES);
      const lake = new Float32Array(SAMPLES);
      const material = new Uint32Array(SAMPLES);
      const strata = new Uint32Array(SAMPLES);
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0, at = slot * SAMPLES * 4; i < SAMPLES; i++, at += 4) {
        const h = (height[i] = asF32[at]!);
        lake[i] = asF32[at + 1]!;
        material[i] = asU32[at + 2]!;
        strata[i] = asU32[at + 3]!;
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
      const forms = key.level === MAX_BAKED_LEVEL ? this.forms?.forms.forTile(key) : null;
      // What is drawn stands over the samples there: caps by their relief, tiers and crests.
      if (forms) hi += FORM_SHAPE.coarseCap + 45;
      return {
        key,
        height,
        material,
        lake,
        strata,
        ...(forms ? { forms } : {}),
        minHeight: lo,
        maxHeight: hi,
      };
    });
  }

  dispose(): void {
    this.perm.destroy();
    this.material.destroy();
    this.masks.destroy();
  }
}
