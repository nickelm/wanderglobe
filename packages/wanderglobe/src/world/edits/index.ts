export { CHANNEL_PROTECTION, channelHold, channelsForTile } from './channels';
export type { ChannelSource } from './channels';
export { BORE_HOLD, BORE_ROOF, boreSegments } from './boreHold';
export type { BoreHoldEdit } from './boreHold';
export { CORRIDOR_BANKS, corridorAt, corridorSegments } from './corridor';
export type { CorridorEdit } from './corridor';
export { gradeBlend, padWeight, preparePad } from './pad';
export type { PadEdit, PreparedPad } from './pad';
export { CORRIDOR_MAX_SEGMENT, CORRIDOR_MIN_LEVEL, TerrainEdits } from './terrainEdits';
export {
  BED,
  BLEND_CODE,
  CATCH,
  EDIT_MIN_LEVEL,
  EditStack,
  FOOTPRINT_CODE,
  LAYER,
  MEDIAL,
  STACK_INDEX_LEVEL,
} from './stack';
export type {
  Blend,
  EditOperator,
  Falloff,
  Footprint,
  Layer,
  Ramp,
  Shoulder,
  Target,
} from './stack';
export {
  bermOperator,
  boreHoldOperator,
  boreRoofOperator,
  CATCH_EXTEND,
  corridorOperator,
  mouthOperator,
  PAD_PRIORITY,
  padOperator,
} from './operators';
export type { BermShape } from './operators';
export {
  riserShare,
  TERRACE,
  TERRACE_LOD,
  terraceHeight,
  terraceOperator,
  terraceTileError,
  terraceTiles,
} from './terrace';
export type { TerraceFlight } from './terrace';
export { findRetainingWalls, RETAIN, wallCandidates, wallLine, wallOperators } from './retaining';
export type { RetainingWall } from './retaining';
export {
  AGE,
  ORGANIC,
  organicNoise,
  organicShoulder,
  roadOrganic,
  shapeRecord,
  shoulderShape,
  wave,
} from './organic';
export type { RoadOrganic, ShoulderShape } from './organic';
export {
  CARVE,
  CARVE_WORDS,
  Carver,
  CARVING,
  cutRise,
  plainCarve,
  rockRise,
  rockRiseInverse,
  runOf,
} from './carving';
export type { CarveKind } from './carving';
export type { EditFn, TerrainEditsOptions, TileEditLists } from './terrainEdits';
export { EDITS_FLAT_WGSL, EDITS_WGSL, packAnchorEdits } from './gpuEdits';
export type { AnchorEdits, PackFilter } from './gpuEdits';
export {
  siteWonders,
  WONDER_MAX_UNEVEN,
  WONDER_SITE_RADIUS,
  WONDER_SITING_RADIUS,
} from './wonders';
export type { SitedWonder } from './wonders';
export { localFrame, offsetPoint } from './frame';
export { globalMapSampler, globalMaskSampler, globalMaxSampler } from './samplers';
export { terrainEditsFor } from './assemble';
export { HeightService } from './heightService';
export { lineOfSight } from './lineOfSight';
export {
  archHeight,
  headingAxis,
  insideOpening,
  NO_OPENINGS,
  OPENING,
  OPENING_FIELDS,
  OPENING_KIND,
  OpeningList,
  openingAt,
  shaftAt,
  siteOpenings,
  slopeMouthAt,
} from './openings';
export type { OpeningKind, Openings, OpeningSite, Shaft, SlopeMouth } from './openings';
export { GROUND, GroundLayers, LayeredGround, NO_INTERIORS } from './ground';
export type { BoreInterior, CuttingInterior, GroundColumn, GroundInteriors } from './ground';
export {
  BLOCK_NODES,
  blockKey,
  blockOf,
  nodeAt,
  nodeIJ,
  onFaceRim,
  patchBlocks,
  quantize,
  RASTER_BLOCKS,
  rasterDir,
  SETTLE,
  settlePatch,
} from './settle';
export type { SettleFigures, SettlePatch, Settled } from './settle';
export {
  decodePages,
  encodePages,
  RESIDUAL_AT,
  RESIDUAL_WGSL,
  ResidualPages,
  residualWords,
} from './residual';
export {
  archProfile,
  ChordCutter,
  CUTTER,
  FieldCutter,
  floorPoints,
  profileSdf,
  ShaftCutter,
  slopeCutter,
} from './cutters';
export type { ArchProfile, CaveField, Cutter, FieldCapsule, FieldEllipsoid } from './cutters';
export {
  decodeSeams,
  encodeSeams,
  SEAM,
  SEAM_KINDS,
  SEAM_OWNERS,
  seamEdgeStray,
  seamFromTrace,
  seamLoops,
  seamPoint,
  traceSeam,
} from './seams';
export type { Seam, SeamHeight, SeamKind, SeamOwnerKind, SeamStart, SeamTrace } from './seams';
export {
  BRUSH_LIMITS,
  brushBounds,
  DEFORM,
  DeformField,
  deformWgsl,
  greatestMove,
  packDeform,
  recordCheck,
} from './deform';
export type {
  DeformBrush,
  DeformFootprint,
  DeformOperator,
  DeformPin,
  RecordReport,
} from './deform';
export { atLimit, deformStressSet } from './deformStress';
// The water's places and the hook for built dams (docs/water/): plain values over the plan.
export type { BuiltDam, DamKind } from '../water/dams';
export { DAM_WALL, damWalls } from '../water/damWalls';
export type { FallCause, WaterFeature, WaterFeatureKind } from '../water/features';
