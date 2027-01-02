/**
 * Offline renders of the real scene: the app's WorldScene drawn
 * by three's WebGPURenderer on Dawn (tests/gpu/renderer.ts), from fixed
 * camera views, written as PNGs. This is how shading and atmosphere changes
 * are judged without a browser.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/render.preview.ts
 *   env: SEED (1983), TRES tectonic resolution (128), GRES global resolution (512),
 *        VIEWS comma list of view names (all; `checks` adds the Part I acceptance checks 1–5; `stand`
 *          the standing views of P-022 on a meadow, a forest floor, a local dirt road, a main gravel road
 *          and setts near a town; `rocks` WP-2.42's granite ridge and sandstone cliff from ROCKS,
 *          tools/rocks.preview.ts's file), W × H image size (1024 × 576),
 *        EX exaggeration (1, the world view's true scale), EDITS=0 leaves the terrain edits out (files get -unedited), CARVE=0 keeps the plain banks (no carving by the ground, WP-2.95a), SETTLE=1 bakes the settle pass round the seams (off by default),
 *        EARTHEN=0 leaves the earthen and the raised-timber packs out (WP-2.210, D-1438),
 *        BUDGET=device draws the world view and the map under the device profile (WP-2.153),
 *        WATER_SURFACE=1 draws the water's own surface (docs/water/water-surface.md), WATER_TIDE=-1..1
 *          its tide, WATER_WIND=<m/s>[,<deg toward>] and WATER_RAIN=0..1 its wind and rain in place
 *          of the weather's, WATER_OFF=waves,ripples,rings,mirror without these; WATER_FILM=frames,fps[,from,to] also each view's water in motion while all else
 *          stands still, a PNG per frame (WATER_TIDE=1,-1 lets the tide run out over the film),
 *        LIMIT the longest a run may take (s, 600),
 *        STEP_ON=m walks each observer view on once it stands and draws it with nothing more built,
 *        COUNTS=1 counts the draws and triangles of one more frame, by pass, shadows apart,
 *        PERF=n times n more frames per view once loaded: ms per frame until the GPU is
 *          done, CPU in scene.render and its parts, terrain loop lengths, draw statistics
 *          (on a software adapter only the ratios mean anything); PERF_MOVE=<m/s> flies the
 *          observer forward at that speed through those frames (1/30 s each) and logs the field
 *          boundaries' main-thread time per frame (WP-2.64c),
 *        PROF=<file> also writes a V8 CPU profile of those frames (.cpuprofile),
 *        OCCLUSION=0 leaves out the occlusion near the eye (WP-2.258), OCCLUSION=m sets its reach (150);
 *        POST=0 draws without the post-processing pipeline; BLOOM=0, GRAIN=0, GRADE_TOD=0 leave
 *          out its bloom, its grain and dither, its time-of-day grade; VOLTEST=1 adds a test
 *          height fog through its volumetric path (VOLSCALE, VOLDENSITY); PERF_POST=n times
 *          the frame drawn directly, through the bare pipeline, with its stages and with the
 *          test fog, interleaved over n rounds; MSAA=4 draws the world view with four
 *          samples per pixel, as the app does (default none),
 *        TREES=simple draws the older trees in the woods (WP-2.248c), TREES=<file.glb> another build of
 *          the grown ones, TREES=standins every kind and shape, made from the oak where the kit has none,
 *          with UNDERGROWTH=0 over the floor's saplings and bushes as they are without (WP-2.159),
 *        LATE_PATHS=km opens the world of ALIGNMENTS with its roads alone and lays the paths within km
 *          of CAM (or of MAP_AT) after it (WP-2.174b): the view takes them as at a jump, the map draws
 *          their lines and a straight dash for every other one;
 *        TRAILS=<settlement or lat,lon> draws the trails up the peaks near a place, with the roads
 *          round it unless ALIGNMENTS names a record; minutes the first time, then kept;
 *          VIEWS=peaktrails draws the scenes of tools/bench/peakTrails.json laid out there
 *          (WP-2.124a), TRAILS_DRAWN=0 the same without the trails,
 *        the sky: views sunrise, golden, golden-away, twilight6, twilight6-away,
 *          twilight12, moonlit and stars look at it from the tower, and moonlit-range at the
 *          highest range under a full moon; SUN_EL (deg) sets any view's
 *          sun elevation and MORNING=1 takes the morning's, MOON_AGE (days; 0 new, 14.8 full)
 *          moves a view to the day whose moon is that old, OBS_HEADING also takes sun, moon and
 *          antisun, PERF_SKY=n times the frame with the sky from its LUT against the march per
 *          pixel that it replaced, interleaved over n rounds; OUT=dir writes the images there;
 *          EARTH_PATH=x (0..1) gives a low sun's light that share of Earth's air path and
 *          OZONE=x multiplies the ozone's absorption (WP-2.9b);
 *          HAZE=x sets the clear-air haze over the ground (default 0.32; 1 = all of the
 *          in-scattered light), LOW_SUN_FILL=x the sky light's gain under a low sun (π/2) and
 *          VIBRANCE=x the sky's saturation around sunset (1 = as computed), LIGHTS=0 puts
 *          the settlements' night glow on the ground out (to judge moonlight on its own),
 *        shadows, snow and rain: SHADOW=0 leaves the mountain shadows out,
 *          SPARKLE=0 the snow's glints; SKY_LIGHT=x sets the sky light on surfaces (the fill in
 *          the shadows, default 2); WET=x (0..1) wets the ground whatever the weather (puddles on
 *          roads from about 0.15); PROFILE=0 draws roads plain, without WP-2.30's road profile;
 *          TEMP_OFFSET (°C) shifts every surface temperature (−30 puts snow on most ground);
 *          PERF_SHADOW=n times the frame without the shadow lookup and the glints, with the
 *          lookup, and with both, interleaved over n rounds; SHADOW_LIVE=1 keeps the shadows the
 *          app's per-frame bake made while the view settled, instead of baking them in one go;
 *          LOW_SUN_EXPOSURE=x sets the exposure of lit surfaces over the sky's under a low sun
 *          (default 1.7), SKY_LEAN=x how far the sky's light leans toward the sun (0.5),
 *          DAYLIGHT=x the sun's illuminance by day (1.4),
 *        weather and volumetrics: WEATHER=<preset> shows a weather preset
 *          (world/weather/presets.ts: clear, fair, overcast, drizzle, rain, storm, snow, blizzard,
 *          fog, duststorm) in place of the clock's, with the ground as wet as its rain makes it;
 *          QUALITY=low|medium|high sets the volumetrics' steps and resolution, VOL=0 leaves
 *          them out (the cloud shell shows instead), CLOUDS_3D=0 and AIR=0 leave out the clouds
 *          or the fog, dust and rain shafts alone, CIRRUS=x sets the amount of cirrus (0..1),
 *          TUNING='{"erosion":0}' and TUNING_AIR='{"strata":4}' override numbers of the
 *          cloud's light and of the look of fog, dust and rain (CLOUD_LIGHT, AIR_LOOK);
 *          PERF_VOL=n times the frame without the volumetrics and with them under each weather
 *          of PERF_WEATHER (clear,fair,overcast,storm) at each quality, interleaved over n
 *          rounds; FRAMES=n renders n more frames with the clocks running (FRAME_DT real seconds
 *          each, TIME_RATE game seconds per real second) and prints how far each differs from
 *          the one before (tools/clouds.preview.ts draws the volumetrics without a world),
 *        precipitation and lightning: RAIN=x, SNOW=x, DUST=x (0..1) set the
 *          intensity at the camera whatever the weather (WEATHER=storm RAIN=1 is a skyfall);
 *          PRECIP=0 leaves the particles out, PRECIP_DENSITY=x scales their number;
 *          LIGHTNING=<s> shows a strike to the ground that many seconds after it began,
 *          LIGHTNING_KM (4) ahead and LIGHTNING_SIDE degrees (0) off the view's heading, with
 *          the shape LIGHTNING_SEED picks; LIGHTNING=0 leaves the lightning out;
 *          CAM_VEL=<forward>[,<right>[,<up>]] (m/s) gives the camera a velocity for the
 *          particles' streaks; PERF_PRECIP=n times the frame without and with the particles,
 *          interleaved over n rounds (tools/precip.preview.ts times them on a plain scene),
 *        VIEWS=geology the geology stations of WP-2.69 (GEOLOGY_VIEWS, GEO_SHOTS, GEO_KINDS;
 *          tools/geologyStations.preview.ts lays them out),
 *        VIEWS=places frames places of the app's Places list (src/app/places.ts) as its jump
 *          does, from the place's view: PLACES=kind:n,… (default summit:0,cuesta:0,hogback:0,
 *          mesa:0,butte:0; a kind alone is its first; `kind:all` every one), PLACE_TIME local
 *          hours (11), PLACE_WALK=1 also from the walk's start at 2 m facing the place; files
 *          render-<seed>-place-<kind><n>[-walk].png; the highest summit from the level-6 tiles
 *          (WP-2.85),
 *        SEAMS_FILE=path draws the seams tools/seams.preview.ts stored (seams-<seed>.bin) round
 *          the site of each VIEWS=seams view (or a view posed before the portal and place poses) as
 *          lines with their vertices ticked, faint through what hides them (WP-2.96a),
 *        VIEWS=portal frames tunnel portals from the road as the app's Places jump does
 *          (PORTAL=n or a list, default 0; even n a tunnel's entry, odd its exit; PORTAL_TIME
 *          local hours, 14), with ALIGNMENTS=path; files render-<seed>-portal<n>.png;
 *          PORTAL_DIST=30,300,3000 instead frames each from that far out along its bore's line,
 *          raised with the distance (render-<seed>-portal<n>-<d>m.png; WP-2.35a),
 *        VIEWS=bore puts the walker in a tunnel on the layered ground (WP-2.35b) and frames it
 *          through the chase camera (BORE=n, default the longest; ALIGNMENTS=path; BORE_TIME
 *          local hours, 14): bore-entry walking into the entry portal from its cutting, bore-mid
 *          halfway through, bore-mid-far zoomed out to the boom's longest, bore-mid-orbit orbited
 *          up and aside so the boom meets the arch and the wall (render-<seed>-bore-*.png);
 *          VIEWS=walkin walks into it (WP-2.36a): the walker WALKIN m inside the entry face
 *          (-7,3,15,40,100,200; negative in the cutting) facing in, and at 60 m facing back out
 *          (render-<seed>-walkin*.png); SUN_EL and WEATHER set the hour and the weather,
 *        VIEWS=biomeshots the biome reference shots of docs/art-references/biome-shots.json
 *          (BIOME_SHOTS, BIOME_SHOTS_ONLY; a shot's `walkers` stand or walk among its plants,
 *          which OFF=passers leaves upright; tools/biomeShots.capture.mjs renders them at 2560 × 1080),
 *        VIEWS=finerelief frames each kind of the fine relief at walking height under a low sun,
 *          with the readability figures 10, 30 and 60 m ahead (WP-2.145; FINE_VIEWS, default
 *          tools/out/wp2145/views-<seed>.json, laid out by tools/fineRelief.preview.ts with
 *          VIEWS_OUT=1; FINE_ONLY=moor,sand keeps some,
 *          FINE_SUN the sun's height, 9°); FINE_RELIEF=0 builds any view's world
 *          without the band, OFF=fineRelief only leaves it undrawn, FINE_SCALE=1.5 or
 *          FINE_SCALE=limestone:2,scree:1.5 scales it (`?fineScale=`, D-895),
 *        VIEWS=deform frames layer 0's sample records over a real tile (WP-2.101b; DEFORM=stress|push|
 *          pinch|page or 0, DEFORM_AT=lat,lon, DEFORM_HEADING, DEFORM_VIEWS=road,near,300,top,
 *          DEFORM_TIMES; render-<seed>-deform-<kind>-<view>-<time>.png),
 *        REVIEW=<package> writes each view rendered as a review place of the app's Places list
 *          into src/data/reviewPlaces.json (REVIEW_FILE, REVIEW_NAMES, REVIEW_DATE; D-643,
 *          src/app/reviewPlaces.ts), from the eye the frame was drawn from,
 *        VIEWS=berms frames the berms' review views of BERM_VIEWS (tools/berms.preview.ts, WP-2.103),
 *          and draws them (BERMS=1 draws the roads' berms in any view, BERMS=0 leaves them out;
 *          off by default, D-721),
 *        VIEWS=cam with CAM=lat,lon,altitude,heading,pitch,fov (degrees and m, the app's `cam=`
 *          as its free camera copies a view) frames that eye at noon and with the sun 8° up to
 *          the side (render-<seed>-cam-noon.png, -cam-low.png; WP-2.93),
 *        AT_HOUR=23 renders any view at that hour (local solar time); TREATMENTS=carried0,carried1
 *          without and with the light a player carries, CARRIED=ahead,right,up m from the eye, or
 *          over the walker's shoulder in a chase view (tools/carried.ts)
 *        VIEWS=sites places WP-2.35a's sample openings, a mouth in a slope and a shaft, near
 *          tunnel portal SITE_NEAR (default 0; ALIGNMENTS=path) or at SITE_AT=lat,lon (deg), on
 *          the drawn ground, and frames each from SITE_DIST (30,300,3000) m
 *          (render-<seed>-slope-<d>m.png, -shaft-<d>m.png); OPENINGS=1 prints the terrain's
 *          openings (plugged, open, closed by the collar) as each view settles,
 *        PAGES=0 builds every terrain mesh on the CPU from read-back tiles (WP-2.12c),
 *        DETAIL=0 builds the levels below the finest bake and the tiles with edits on the CPU
 *          instead of the GPU detail kernel (WP-2.14b), DETAIL_LEVEL=12 takes the render
 *          detail's octaves down to the finest level's 6 m (D-175; 9, 48 m, by default),
 *        CDLOD=0 draws a mesh per tile, with skirts, instead of the CDLOD cut's shared grid
 *          (WP-2.13c), NODE_ERROR=k sets the share of a tile's error from its data the
 *          selection counts (WP-2.13a, D-144; 0 turns it off), SSE=px its error threshold (2 px;
 *          0.4 at 640 × 360 draws the levels a screen of 1800 lines does),
 *        OFF=cover,trees and TRY=prepass switch layers off and trials on, as in the terrain
 *          benchmark (BENCH_LAYERS, BENCH_TRIALS in src/app/bench/benchStats.ts),
 *        VEGETATION=off draws the trees and the forest floor before WP-2.54a (as OFF=vegetation),
 *          VEGETATION=bark,leaves,light,floor keeps the parts listed; TREATMENTS=veg0,veg1
 *          renders each view without and with them,
 *        PAINT_COVER=off draws the ground cover, bushes and rocks before WP-2.54b (as
 *          OFF=paintCover), PAINT_COVER=roots,up,bushes,more,rocks,wood,water keeps the parts listed;
 *          TREATMENTS=cover0,cover1 renders each view without and with them,
 *        PAINT_OBJECTS=off draws houses, walls, the settlement kit and bridges flat, before
 *          WP-2.55a (as OFF=objectPaint); TREATMENTS=obj0,obj1 renders each view without and with
 *          the kit,
 *        SOFT_FORMS=off draws the objects' flat facets and per-face colors, before WP-2.55b (as
 *          OFF=softForms; the ink hull stays retired); TREATMENTS=soft0,soft1 renders each view
 *          without and with the soft forms,
 *        LIGHT=lambert draws today's light, before WP-2.51's painted ramp (as TRY=lambert);
 *          TREATMENTS=floor1,floor0 renders each view with what lies on the forests' floors and
 *          without it (WP-2.231a),
 *          TREATMENTS=lambert,painted renders each view in both lights; SAGA_SUN=noon,low
 *          renders VIEWS=saga's stills at noon and with the sun 8° up to the side in place of
 *          their own times (-noon and -low in the names; the golden variants dropped),
 *        SCENE=map draws the map view (WorldMapScene) instead (MAP_AT=lat,lon centers its views),
 *          from MAP_PREVIEW_VIEWS (globe, night, continent, region, floor, cities, capital, front, winter,
 *          and sharp at 1920 × 1080; with clouds, tile counts and frame times per view;
 *          CVD=1 also writes each image as seen with protanopia, deuteranopia, tritanopia;
 *          OVERLAY=1 adds the graph debug overlay, TINT=x sets the territory tint opacity;
 *          MAP_HERE=lat,lon,heading (degrees) puts the view's mark there and centers each view
 *          on it (WP-2.88), MAP_AT=lat,lon (degrees) centers each view there without the mark,
 *          GAME=<file> lays a game's wash and lines over it (node:v8 of { wash, lines }, P-089),
 *          OUT a directory for the images
 *
 * Output: tools/out/render-<seed>-<view>.png, or render-<seed>-map-<view>[-<cvd>].png
 * (gitignored).
 *
 * A still does not depend on the views before it: the trees are cleared wherever a view stands at
 * a new place, since the forest keeps the parts the eye has been near (2027-01-01). The art
 * loop's captures (tools/biomeShots.capture.mjs) rest on that.
 */
import { carryBefore } from './carried';
import { readKitFile } from './kitDisk';
import { roadExposure } from '../src/world/edits/exposure';
import { RENDER_DETAIL } from '../src/render/common/terrain/tileMesh';
import { prepareTrials, switchOff, switchOn } from '../src/dev/bench/benchStats';
import { parseForestPaint, setForestPaint } from '../src/render/world/forest/forestPaint';
import {
  coverPaintParts,
  parseCoverPaint,
  setCoverPaint,
} from '../src/render/world/ground/coverPaint';
import {
  parseObjectPaint,
  setObjectPaint,
  setTunnelGrowth,
} from '../src/render/common/models/materialPaint';
import { parseSoftForms, setSoftForms } from '../src/render/common/models/softForms';
import { setObjectShadows } from '../src/render/world/lighting/objectShadow';
import { setCarpetWater } from '../src/render/world/ground/groundRoots';
import { enableSagaStudy, SAGA_TRIALS, sagaTrialNames } from '../src/render/world/sagaStudy';

/** The painted saga's shots in TREATMENTS (WP-2.49): today's look, each prototype, all three. */
const SAGA_SHOTS: string[] = ['today', ...SAGA_TRIALS, 'saga'];
/**
 * The light's shots in TREATMENTS (WP-2.51): `lambert` today's light, `painted` the painted
 * ramp (the default); each sets `PlanetLighting.painted` for its shot.
 */
const LIGHT_SHOTS: string[] = ['lambert', 'painted', 'carried0', 'carried1'];
import { makeZoneShift } from '../src/render/common/zoneLook';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { join } from 'node:path';
import { it } from 'vitest';
import { defaultEpoch, seasonPhase, sunDirection, withLocalTime } from '../src/core/calendar';
import { cubeFaceUvToDirection, directionToCubeFace, latLonToDirection } from '../src/core/coords';
import { Biome } from '../src/world/biomes';
import { moonAge, moonDirection, SYNODIC_MONTH_DAYS } from '../src/core/moon';
import {
  tileForDirection,
  tileKeyString,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { WebGPURenderer } from 'three/webgpu';
import type { TileKey } from '../src/core/tiles';
import type { TileData } from '../src/world/gpu/tileSynth';
import type { CubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { DAY, DEG, HOUR, KM, PLANET_SCALE } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { FARMABLE_BIOMES } from '../src/render/common/palette';
import { DEVICE_PROFILE, GROUND_PROFILE } from '../src/profiles';
import { WorldScene } from '../src/render/world/worldScene';
import type { BloomSpot } from '../src/render/world/ground/bloom';
import { DEFAULT_GRASS, GRASS_MODES, TIP_CONTRAST } from '../src/render/world/ground/grassLayer';
import type { GrassMode } from '../src/render/world/ground/grassLayer';
import { strikeAtPlace } from '../src/render/world/weather/lightning';
import { buildFontAtlas, FONT_IDS } from '../src/render/map/labels/fontAtlas';
import type { FontId } from '../src/render/map/labels/fontAtlas';
import { labelFontUrls } from '../src/render/map/labels/fontFiles';
import { WorldMapScene } from '../src/render/map/mapScene';
import type { MapWash } from '../src/render/map/mapWash';
import type { GameLine } from '../src/render/map/overlays/gameLines';
import { CloudLayer } from '../src/render/world/clouds/cloudLayer';
import { WeatherTexture } from '../src/render/world/clouds/weatherTexture';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { DEFICIENCIES, cvdView } from './cvd';
import {
  MAX_BAKED_LEVEL,
  TILE_SYNTH_TUNING,
  TileSynthesizer,
  tileSettlements,
} from '../src/world/gpu/tileSynth';
import {
  alignedPoint,
  alignmentCorridors,
  mouthTerraform,
  firstLinks,
  linksByLine,
  pickLinks,
  withoutTracks,
} from '../src/world/networks/alignments';
import { linkTasks } from '../src/world/networks/tasks';
import { NETWORK } from '../src/world/networks/link';
import type { LinkTask } from '../src/world/networks/link';
import { taskOff } from '../src/world/networks/tileHeights';
import { SHOWN } from '../src/render/trailFollower';
import { roomForPaths } from '../src/render/world/infra/pathTables';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { bridgeRecords } from '../src/render/world/infra/bridgeRecords';
import { placeRegistry, placesOf, PORTAL_VIEW, portalView, viewPose } from '../src/dev/places';
import { appendReviewPlace, camOf, eyeOf } from '../src/dev/reviewPlaces';
import type { ReviewEntry, ReviewFile } from '../src/dev/reviewPlaces';
import type { Place, PlaceKind } from '../src/dev/places';
import {
  findLandformSites,
  landformsOnTiles,
  summitOnTiles,
} from '../src/world/geology/landformSites';
import { finalReliefOf, namedSummit, peaksOnTiles } from '../src/world/geography/finalRelief';
import { bearing } from '../src/dev/bench/path';
import { Walker, WalkerFigure, WALKER_INSET, WALKER_RIG } from '../src/reference/walker';
import {
  OBSERVER_DEFAULT_FOV,
  OBSERVER_MIN_HEIGHT,
} from '../src/render/world/camera/observerCamera';
import {
  boreHolds,
  tunnelDirection,
  tunnelFloor,
  tunnelFrame,
  tunnelInteriors,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
  TUNNEL,
  seamHoles,
} from '../src/world/networks/tunnels';
import type { Alignments } from '../src/world/networks/alignments';
import { EditsDebug, seamDebugLines } from '../src/world/networks/editsDebug';
import { decodeSeams } from '../src/world/edits/seams';
import type { Seam } from '../src/world/edits/seams';
import { previewSeams } from './previewSeams';
import type { DebugMark } from '../src/world/networks/editsDebug';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { EditsTwin, squareAround } from './editsTwin';
import { attachWaterSurface } from '../src/render/world/water/surface/waterSurface';
import type { WaterSurface } from '../src/render/world/water/surface/waterSurface';
import { attachWaterfallMist } from '../src/render/world/water/mist/waterfallMist';
import { settleAround } from './settleBake';
import { fineReliefOf, parseFineScales } from '../src/world/fineRelief';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { alignmentBerms, bermsWanted } from '../src/world/networks/berms';
import type { RiverIndex } from '../src/world/riverIndex';
import { WATER_VERSION } from '../src/world/water/types';
import { WaterIndex } from '../src/world/water/waterIndex';
import { trailDrawn } from '../src/world/walk';
import type { LaidTrail } from '../src/world/walk';
import { riverTerrain } from '../src/world/water/worldRivers';
import type { TrailScene } from './peakTrailViews.preview';
import { trailsAt } from './trailsNear';
import { keptGround } from './keptGround';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { DrawingPipelines } from '../src/render/common/drawingPipelines';
import { heightFogTestSource } from '../src/render/world/post/heightFog';
import { AIR_LOOK, CLOUD_LIGHT } from '../src/render/world/clouds/volumetrics';
import type { VolumetricQuality } from '../src/render/world/clouds/volumetrics';
import { readTrees } from './treeKitFile';
import { placesFromEnv } from './mapPlaces';
import { encodePng } from './png';
import { ImageChecks } from './bench/imageChecks';
import { composeSheet } from './sheet';
import { setHostSites } from './hostSites';
import { previewGiven, previewWorld } from './previewWorld';
import { makeDepthPass } from './artloop/depth';
import { buildWorld } from '../src/world/worldBuild';
import {
  BRIDGE_KIND_NAMES,
  settlementKind,
  settlementPoint,
  VILLAGE_MIN_POPULATION,
} from '../src/world/graph/graph';
import { recordsOf, hamletRecords } from '../src/render/world/city/cityLayer';
import type { WorldSeed } from '../src/core/rng';
import { localFrame } from '../src/world/edits/frame';
import type { DeformOperator, DeformPin } from '../src/world/edits/deform';
import { DEFORM_SAMPLES, deformSample } from '../src/world/edits/deformStress';
import type { DeformSample } from '../src/world/edits/deformStress';
import {
  earthenSettlements,
  settlementInput,
  settlementWorld,
} from '../src/world/settlements/fromGraph';
import { shoreTiles, shoreWater } from '../src/world/settlements/shore';
import type { SettlementWorld, WorldGround } from '../src/world/settlements/fromGraph';
import { SettlementFrame } from '../src/world/settlements/frame';
import { planSettlement } from '../src/world/settlements/plan';
import { segDist } from '../src/world/settlements/geom';
import { CITY_POPULATION, TOWN_POPULATION } from '../src/world/settlements/tiers';
import { forestAt } from '../src/world/settlements/treeless';
import { Ground, LandmarkKind, StreetKind, Style } from '../src/world/settlements/types';
import type { WorldGraph } from '../src/world/graph/graph';
import { COBBLE_RANGE, InfraScene, offsetPoint } from '../src/render/world/infra/infraScene';
import { farmlandOf } from '../src/render/world/terrain/furlongTable';
import { wonderStations } from '../src/render/world/camera/observerStations';
import type { ChaseTarget } from '../src/render/world/camera/chaseCamera';
import type { BufferAttribute, BufferGeometry, Mesh } from 'three/webgpu';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import {
  globalMapSampler,
  LayeredGround,
  RETAIN,
  shaftAt,
  TERRACE_LOD,
  slopeMouthAt,
  terrainEditsFor,
  WONDER_SITE_RADIUS,
} from '../src/world/edits';
import type { OpeningSite } from '../src/world/edits';
import { planWorldTerraces, terraceAvoid, terraceLine, TERRACE_PLAN } from '../src/world/farmland';
import { drawnTileOf } from '../src/world/networks/fineGround';
import { WeatherModel } from '../src/world/weather/model';
import { buildWeatherClimate, meanGround } from '../src/world/weather/climate';
import { WeatherGrid } from '../src/world/weather/grid';
import { WeatherView } from '../src/world/weather/frame';
import { applyPreset, WEATHER_PRESETS } from '../src/world/weather/presets';
import type { WeatherPreset } from '../src/world/weather/presets';
import { findCheckTargets } from './checkViews';
import { canopySeed, cellHash, hashBits, hedgeShare, regionalTerm } from '../src/world/canopy';
import { ROAD_TILE_LEVEL } from '../src/render/world/infra/infraScene';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { earthElevation, LAPSE_RATE } from '../src/world/climate';
import { findSpots, SPOT_KINDS } from './landscapeSpots';
import type { SagaStills } from './saga.preview';
import type { LandscapeSpot } from './landscapeSpots';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { raiseForms } from './previewForms';
import { tileTuningFromEnv } from './tileTuning';
import { SNOW_LINE_BIAS, SNOW_LINE_ON } from '../src/render/common/snowLineNode';

export interface PreviewView {
  name: string;
  /** Offsets from the main continent's center, radians. */
  dLat: number;
  dLon: number;
  altitude: number;
  /** The map as an inset, straight down (`WorldMapScene.renderInset`). */
  inset?: boolean;
  tilt: number;
  heading: number;
  /** Local solar time at the camera, hours, on the built's first day (default 11:00). */
  localTime?: number;
  /** Days after the built start (default 0, mid-August local to the main continent). */
  day?: number;
  /**
   * Center on a feature instead of dLat/dLon: the deepest lake below 55°
   * latitude, the densely forested cell nearest the main continent, the
   * largest city, or the first town.
   */
  target?:
    | 'lake'
    | 'forest'
    | 'city'
    | 'town'
    | 'hilltown'
    | 'westcity'
    | 'village'
    | 'hillvillage'
    | 'hamlet'
    | 'industry'
    | 'peak'
    | 'farmland'
    | 'mixed'
    | 'conifer'
    | 'beach'
    | 'ocean'
    | 'hedges'
    | 'roadopen'
    | 'gallery'
    | 'scrubcoast'
    | 'meadow'
    | 'alpine'
    | 'road'
    | 'gravel'
    | 'setts'
    | 'lane'
    | 'walltown'
    | 'townslope';
  /**
   * With a target: face this far clockwise of the sun's azimuth (rad; 0 looks into
   * the sun, π puts it behind), standing back from the target along that heading.
   */
  sunHeading?: number;
  /** Trees and buildings on for this view (as DETAIL=1; DETAIL=0 still turns them off). */
  detail?: boolean;
  /** The Part I acceptance check this view captures (1–5; VIEWS=checks). */
  check?: number;
  /** With a target: the day of its hemisphere's midwinter instead of `day`. */
  midwinter?: boolean;
  /** Instead of localTime: the first evening time the sun at the camera sinks to this elevation (rad). */
  sunElevation?: number;
  /** With sunElevation: the morning time the sun stands at that elevation, not the evening's. */
  morning?: boolean;
  /**
   * With sunElevation and a pose: the morning's or the evening's time, whichever puts the sun
   * nearer 115° off the pose's heading (side light, so slopes shade; WP-2.41c).
   */
  sunSide?: boolean;
  /** With sunSide: the wanted angle (rad) between the sun's azimuth and the heading (SUN_SIDE). */
  sunSideAngle?: number;
  /**
   * The moon's age in days (0 new, 14.8 full): the view moves to the day, from `day` on, whose
   * moon at the view's time comes closest (core/moon.ts).
   */
  moonAge?: number;
  /** With observer: face the sun's or the moon's azimuth, or away from the sun's. */
  face?: 'sun' | 'moon' | 'antisun';
  /** With observer: pitch (rad) and height above the ground (m) instead of the station's. */
  /** The weather this view shows unless WEATHER is set (default: the clock's live weather). */
  weather?: WeatherPreset;
  /** Shifts every surface temperature (°C) unless TEMP_OFFSET is set (WP-2.46's winter view). */
  tempOffset?: number;
  pitch?: number;
  eyeHeight?: number;
  /**
   * Through the observer camera at the largest city's edge, at its station's
   * height, facing and pitch (altitude, tilt, heading and target are ignored).
   */
  observer?: boolean;
  /** Through the observer camera at a landscape spot (SPOTS=…, tools/landscapeSpots.ts). */
  spot?: LandscapeSpot;
  /**
   * With a target: through the observer camera this far (m) back from the target along
   * `heading`, facing it, at `eyeHeight` above the ground and `pitch`.
   */
  observerBack?: number;
  /** Image size for this view (map previews; default W × H). */
  width?: number;
  height?: number;
  /** The amount of cirrus (0..1) this view shows unless CIRRUS is set (default 0.5). */
  cirrus?: number;
  /** A tile of the sky study's sheet (VIEWS=study): its row and column. */
  study?: { row: number; col: number };
  /** The nth tunnel portal of the aligned roads, framed from the road (VIEWS=portal, PORTAL=n). */
  portal?: number;
  /** A place of the Places list (VIEWS=places): its kind, its index ('all' expands), the walk's start. */
  place?: { kind: PlaceKind; index: number; walk?: boolean };
  /**
   * A bridge of the aligned roads (VIEWS=bridge, WP-2.55a): record `index` (BRIDGE; default the
   * longest), framed from `back` m to its side, 4 m over the ground, looking at its middle.
   */
  bridge?: { index: number | null; back: number };
  /**
   * An opening framed from `dist` m out (WP-2.35a): tunnel portal `index` (PORTAL_DIST), or a
   * sample site of a kind (VIEWS=sites).
   */
  opening?: { kind: 'portal' | 'slope' | 'shaft'; index: number; dist: number };
  /**
   * A seam of the edits' screenshot set (WP-2.91, VIEWS=seams): a benchmark site of
   * tools/bench/edits.json (a portal, a cutting deeper than 5 m, a bridge's abutment) from one
   * of four angles: from the road at walking height 30 m out, from 45° above 60 m out, from the
   * side 30 m out, and looking back out of the portal or along the cut.
   */
  seam?: { site: SeamSite; angle: SeamAngle };
  /**
   * A view of layer 0's records (WP-2.101b, VIEWS=deform with DEFORM and DEFORM_AT): from `back` m
   * out along DEFORM_HEADING, `height` m over the drawn ground there, looking at the records'
   * center (`down` looks straight down from `height` m over it).
   */
  deform?: { back: number; height: number; down?: boolean };
  /**
   * A mouth's join with the ground (WP-2.97a, VIEWS=joins): tunnel portal `portal` (PORTAL, even
   * an entry, odd an exit) from `angle` — `road`, on the road 30 m out at walking height; `edge`
   * and `edgeLeft`, at walking height a meter past the paving's right or left edge 9 m out,
   * looking along the join to the face's foot; `above`, from 30 m over the floor 22 m out and
   * 16 m aside, looking down at the face's foot.
   */
  join?: { portal: number; angle: JoinAngle };
  /**
   * The walker in tunnel BORE on the layered ground (WP-2.35b), through the chase camera: `at`
   * the entry (in its cutting, `back` m before the face) or halfway through, the camera at
   * `zoom` and orbited by `yaw` and `pitch` (rad).
   */
  bore?: {
    at: 'entry' | 'mid';
    back?: number;
    zoom?: number;
    yaw?: number;
    pitch?: number;
    /** Instead of `back`: the walker this far (m) inside the entry face (negative: before it). */
    inside?: number;
    /** Facing back out toward the entry. */
    out?: boolean;
  };
  /**
   * Standing on the target (WP-2.29, P-022): `eye` through the observer camera at `eyeHeight`
   * above the ground, `chase` through the walker's chase camera behind its figure, as the app
   * frames a walk. Faces along the road on the road targets (`road`, `gravel`, `setts`), else
   * `sunHeading` off the sun.
   */
  stand?: 'eye' | 'chase';
  /**
   * With the `city` or `walltown` target (WP-2.39): through the observer camera on the
   * settlement's main road (else its first road), `back` m outside the point where the road
   * leaves the ring's radius, at `eyeHeight` over the ground, facing that point (`gate`) or the
   * settlement's center (`center`), tilted by `pitch` over the line to it.
   */
  gate?: { back: number; aim: 'gate' | 'center' };
  /**
   * With a settlement target (WP-2.49): through the observer camera on the settlement's green
   * (its green or park block nearest the center, planned as the city layer plans it), at
   * `eyeHeight`, facing the buildings nearest it.
   */
  green?: boolean;
  /**
   * With a target and `observerBack` (WP-2.49): face the highest ground within this many m of
   * the target, the eye `observerBack` m before the target on that line (a mountain from afar
   * over a settlement).
   */
  faceHigh?: number;
  /** With `stand: 'chase'` (WP-2.49): the chase camera's zoom, and its look orbited (rad). */
  chaseLook?: { zoom: number; yaw: number; pitch: number };
  /**
   * The target's point (rad) in place of a named target (the painted saga's village, WP-2.49):
   * with `green` or `gate`, the settlement nearest it.
   */
  at?: { lat: number; lon: number };
  /**
   * The readability figures of the painted saga (WP-2.49, P-037's still 8): the walker 10 m
   * ahead of the eye, three stand-ins (its spec recolored) 10 m ahead beside it, 30 and 60 m
   * ahead, all facing the eye, and a campfire beside the one at 30 m; the figures' contrast
   * with the ground behind them is measured and logged.
   */
  figures?: boolean;
  /** Who passes among the plants (WP-2.228b, a biome shot's `walkers`). */
  walkers?: readonly ShotWalker[];
  /** With figures: no campfire beside them. */
  noFire?: boolean;
  /**
   * A fixed eye (WP-2.40): latitude, longitude, compass heading and pitch (rad), at `altitude`
   * m above sea level (flying through the ground), `ground` m above the level-6 ground of the
   * tiles drawn (bilinear in the finest bake, so a frame keeps its height over the ground of the
   * kernel being rendered; WP-2.40c) or else `height` m above the displayed ground, with the
   * observer's field of view.
   */
  pose?: {
    lat: number;
    lon: number;
    heading: number;
    pitch: number;
    altitude?: number;
    ground?: number;
    height?: number;
    /** The field of view (rad); the observer's default without it. */
    fov?: number;
  };
  /** The peak whose trail it shows, for its review place. */
  trail?: string;
}

/**
 * REVIEW=<package> (D-643): each view rendered becomes a review place of the app's Places list,
 * written into REVIEW_FILE (default src/data/reviewPlaces.json) from the eye the frame was drawn
 * from: over the drawn ground (`eye`) where the observer stood on it, else its `cam=`.
 * REVIEW_NAMES='{"<view>":["<name>","<what to look at>"]}' names them (else the view's name and
 * a line to edit); REVIEW_DATE the date (today's). An entry of the same seed, package and name
 * is replaced.
 */
function writeReviewPlace(
  seed: string,
  view: string,
  ob: {
    pose: {
      lat: number;
      lon: number;
      altitude: number;
      heading: number;
      pitch: number;
      fov: number;
    };
    spot: Vec3d;
    collide: boolean;
    groundHeight: number | null;
    height: number;
  },
  trail?: string,
): void {
  const file =
    process.env.REVIEW_FILE ?? join(import.meta.dirname, '..', 'src', 'dev', 'reviewPlaces.json');
  const names = JSON.parse(process.env.REVIEW_NAMES ?? '{}') as Record<string, [string, string]>;
  const [name, look] = names[view] ?? [view, `the render preview's view ${view}`];
  const p = ob.pose;
  const onGround = ob.collide && ob.groundHeight !== null;
  const entry: ReviewEntry = {
    seed,
    package: process.env.REVIEW!,
    date: process.env.REVIEW_DATE ?? new Date().toISOString().slice(0, 10),
    name,
    look,
    ...(onGround
      ? { eye: eyeOf(ob.spot, p.heading, p.pitch, ob.height) }
      : { cam: camOf(p.lat, p.lon, p.altitude, p.heading, p.pitch, p.fov) }),
    ...(trail && { trail }),
    // A world its history settled has other towns (D-1338).
    ...(previewGiven && { settled: 'given' as const }),
    view,
  };
  const before = JSON.parse(readFileSync(file, 'utf8')) as ReviewFile;
  writeFileSync(file, JSON.stringify(appendReviewPlace(before, entry), null, 2) + '\n');
  console.log(`  ${view}: review place "${name}" (${process.env.REVIEW}) → ${file}`);
}

/** A site of tools/bench/edits.json (tools/edits.sites.preview.ts's `EditSite`), as the seams read it. */
interface SeamSite {
  kind: string;
  name: string;
  lat: number;
  lon: number;
  link?: number;
  heading?: number;
  depth?: number;
}
const SEAM_ANGLES = [
  'road',
  'above',
  'above30',
  'side',
  'back',
  'far',
  'farBack',
  'inside',
  'mouth',
] as const;

/** The seed's `town-slope` site of tools/bench/edits.json (WP-2.98a), or null. */
function benchTownSlope(seed: string): Vec3d | null {
  const all = JSON.parse(
    readFileSync(join(import.meta.dirname, 'bench', 'edits.json'), 'utf8'),
  ) as {
    seeds: Record<string, { sites: SeamSite[] }>;
  };
  const site = all.seeds[seed]?.sites.find((s) => s.name === 'town-slope');
  return site ? latLonToDirection(site.lat * DEG, site.lon * DEG) : null;
}
/** The seam angles drawn unless SEAM_ANGLES names others (`far` and `farBack`, WP-2.94a, on request). */
const SEAM_DEFAULT_ANGLES = ['road', 'above', 'side', 'back'] as const;
type SeamAngle = (typeof SEAM_ANGLES)[number];
/** The angles of VIEWS=joins (WP-2.97a; JOIN_ANGLES names a subset). */
const JOIN_ANGLES = ['road', 'edge', 'edgeLeft', 'above'] as const;
type JoinAngle = (typeof JOIN_ANGLES)[number];

/**
 * A mouth's join with the ground (WP-2.97a, VIEWS=joins): each portal of PORTAL (default 0)
 * from each of JOIN_ANGLES (road, edge, edgeLeft, above) at JOIN_TIME local hours (14); files
 * render-<seed>-join<n>-<angle>.png. MAX_LEVEL caps the drawn level, for the coarser ground.
 */
function joinViews(): PreviewView[] {
  const angles = (process.env.JOIN_ANGLES ?? JOIN_ANGLES.join(','))
    .split(',')
    .filter((a): a is JoinAngle => (JOIN_ANGLES as readonly string[]).includes(a));
  return (process.env.PORTAL ?? '0').split(',').flatMap((n) =>
    angles.map((angle): PreviewView => ({
      name: `join${Number(n)}-${angle}`,
      dLat: 0,
      dLon: 0,
      altitude: 0,
      tilt: 0,
      heading: 0,
      localTime: Number(process.env.JOIN_TIME ?? '14'),
      weather: 'clear',
      detail: true,
      join: { portal: Number(n), angle },
    })),
  );
}

/**
 * The edits' screenshot set (WP-2.91, VIEWS=seams): every portal, every cutting deeper than 5 m
 * and every gorge (WP-2.93),
 * every abutment, (WP-2.92) every switchback and (WP-2.93b) every junction of the seed's benchmark sites (SEAM_SITES, default tools/bench/edits.json),
 * each from SEAM_ANGLES (road, above, side, back; inside, from 16 m into a bore, and mouth, 4 m before the face at walking height, WP-2.96b) at noon and with the sun 8° up to the side
 * (SEAM_TIMES=noon,low). SEAMS=a,b keeps the sites of those names (portal6, cutting0, arches-a), and
 * SEAMS_MAX (default 6) caps the sites, portals first: on lavapipe a frame takes minutes.
 */
function seamViews(seed: string): PreviewView[] {
  const file = process.env.SEAM_SITES ?? join(import.meta.dirname, 'bench', 'edits.json');
  const all = JSON.parse(readFileSync(file, 'utf8')) as {
    seeds: Record<string, { sites: SeamSite[] }>;
  };
  const words = (process.env.SEAMS ?? '').split(',').filter(Boolean);
  // `rock`: the deepest cutting in each rock kind (WP-2.95a's carving).
  const order = ['portal', 'cutting', 'gorge', 'abutment', 'switchback', 'junction', 'rock'];
  const sites = (all.seeds[seed]?.sites ?? [])
    .filter((s) => order.includes(s.kind))
    .filter((s) => words.length === 0 || words.includes(s.name))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .slice(0, Number(process.env.SEAMS_MAX ?? 6));
  const angles = (process.env.SEAM_ANGLES ?? SEAM_DEFAULT_ANGLES.join(','))
    .split(',')
    .filter((a): a is SeamAngle => (SEAM_ANGLES as readonly string[]).includes(a));
  const times = (process.env.SEAM_TIMES ?? 'noon,low').split(',');
  return sites.flatMap((site) =>
    angles.flatMap((angle) =>
      times.map((time): PreviewView => ({
        name: `seam-${site.name}-${angle}-${time}`,
        dLat: 0,
        dLon: 0,
        altitude: 0,
        tilt: 0,
        heading: 0,
        weather: 'clear',
        detail: true,
        seam: { site, angle },
        ...(time === 'low' ? { sunElevation: 8 * DEG, sunSide: true } : { localTime: 12 }),
      })),
    ),
  );
}

/**
 * Layer 0 over a real tile (WP-2.101b, VIEWS=deform): DEFORM names the records (`stress`, the
 * stress set of every brush at its bounds with its page and river pin; `push`, one push at its
 * bound along a 600 m line, a bank moved 30 m; `pinch`, one pinch at its bound across an axis;
 * `page`, the stress set's page alone; unset or 0, none, for the before frames), DEFORM_AT=lat,lon
 * (deg) their center and DEFORM_HEADING (deg) the line's heading and the way the eye looks. The
 * views (DEFORM_VIEWS, default road,300,top): `road`, at walking height 120 m out; `300`, from
 * 300 m up 300 m out; `top`, straight down from 700 m; `near`, at walking height 40 m out; each
 * at noon and with the sun 8° up to the side (DEFORM_TIMES=noon,low).
 */
function deformViews(): PreviewView[] {
  const poses: Record<string, PreviewView['deform']> = {
    road: { back: 120, height: 1.7 },
    near: { back: 40, height: 1.7 },
    300: { back: 300, height: 300 },
    top: { back: 0, height: 700, down: true },
  };
  const names = (process.env.DEFORM_VIEWS ?? 'road,300,top').split(',').filter((n) => poses[n]);
  const times = (process.env.DEFORM_TIMES ?? 'noon,low').split(',');
  return names.flatMap((n) =>
    times.map((time): PreviewView => ({
      name: `deform-${process.env.DEFORM || 'none'}-${n}-${time}`,
      dLat: 0,
      dLon: 0,
      altitude: 0,
      tilt: 0,
      heading: 0,
      weather: 'clear',
      detail: true,
      deform: poses[n],
      ...(time === 'low' ? { sunElevation: 8 * DEG, sunSide: true } : { localTime: 12 }),
    })),
  );
}

/** DEFORM_AT as a direction, or null. */
function deformCenter(): Vec3d | null {
  const v = (process.env.DEFORM_AT ?? '').split(',').map(Number);
  return v.length === 2 && v.every(Number.isFinite)
    ? latLonToDirection(v[0]! * DEG, v[1]! * DEG)
    : null;
}

/** The records DEFORM names round DEFORM_AT (WP-2.101b, `deformSample`), or none. */
function deformRecords(R: number): { deform?: DeformOperator[]; pins?: DeformPin[] } {
  const kind = process.env.DEFORM ?? '';
  const c = deformCenter();
  if (!kind || kind === '0' || !c) return {};
  if (!(DEFORM_SAMPLES as readonly string[]).includes(kind))
    throw new Error(`DEFORM=${kind}: one of ${DEFORM_SAMPLES.join(', ')}`);
  return deformSample(kind as DeformSample, c, R, Number(process.env.DEFORM_HEADING ?? 0) * DEG);
}

/**
 * The app's copied view (VIEWS=cam, WP-2.93): CAM as the free camera's `cam=` writes it
 * (latitude, longitude, altitude above sea level in m, heading, pitch and field of view in
 * degrees), at noon and with the sun 8° up to the side.
 */
function camViews(): PreviewView[] {
  const v = (process.env.CAM ?? '').split(',').map(Number);
  if (v.length !== 6 || v.some((x) => !Number.isFinite(x)))
    throw new Error('VIEWS=cam needs CAM=lat,lon,altitude,heading,pitch,fov');
  const [lat, lon, altitude, heading, pitch, fov] = v as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const pose = {
    lat: lat * DEG,
    lon: lon * DEG,
    altitude,
    heading: heading * DEG,
    pitch: pitch * DEG,
    fov: fov * DEG,
  };
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  const day = Number(process.env.DAY ?? 0);
  return [
    { name: 'cam-noon', ...base, weather: 'clear', localTime: 12, day, pose },
    { name: 'cam-low', ...base, weather: 'clear', sunElevation: 8 * DEG, sunSide: true, day, pose },
  ];
}

/**
 * The berms' views (WP-2.103, VIEWS=berms): BERM_VIEWS (default tools/out/wp2103/berm-views.json,
 * written by tools/berms.preview.ts) lists named poses per seed as the free camera's `cam=`
 * writes them; each at noon and with the sun 8° up to the side (render-<seed>-<name>-noon.png,
 * -low.png). BERM_ONLY=a,b renders the names holding one of those words; BERM_SUN=low (or noon)
 * renders that light alone, BERM_SUN=25 the sun at 25° from the side (-sun25.png).
 */
function bermViews(seed: string): PreviewView[] {
  const file =
    process.env.BERM_VIEWS ?? join(import.meta.dirname, 'out', 'wp2103', 'berm-views.json');
  const all = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    name: string;
    cam: [number, number, number, number, number, number];
    /** Over the finest bake's ground (m) instead of the cam's altitude (WP-2.64c's close views). */
    ground?: number;
    /** The day of the world's year, for DAY's (WP-2.231a). */
    day?: number;
  }[];
  const only = (process.env.BERM_ONLY ?? '').split(',').filter(Boolean);
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  const out: PreviewView[] = [];
  for (const v of all) {
    if (v.seed !== seed) continue;
    if (only.length > 0 && !only.some((w) => v.name.includes(w))) continue;
    const day = v.day ?? Number(process.env.DAY ?? 0);
    const [lat, lon, altitude, heading, pitch, fov] = v.cam;
    const pose = {
      lat: lat * DEG,
      lon: lon * DEG,
      ...(v.ground !== undefined ? { ground: v.ground } : { altitude }),
      heading: heading * DEG,
      pitch: pitch * DEG,
      fov: fov * DEG,
    };
    out.push(
      { name: `${v.name}-noon`, ...base, weather: 'clear', localTime: 12, day, pose },
      {
        name: `${v.name}-low`,
        ...base,
        weather: 'clear',
        sunElevation: 8 * DEG,
        sunSide: true,
        day,
        pose,
      },
    );
  }
  // BERM_SUN=low or noon keeps that light alone (WP-2.64b's views at a low sun); a number of
  // degrees is one view at that sun, from the side (WP-2.155).
  const sun = process.env.BERM_SUN;
  if (sun && Number(sun) > 0)
    return out
      .filter((v) => v.name.endsWith('-low'))
      .map((v) => ({
        ...v,
        name: v.name.replace(/low$/, `sun${sun}`),
        sunElevation: Number(sun) * DEG,
      }));
  return sun ? out.filter((v) => v.name.endsWith(`-${sun}`)) : out;
}

/**
 * The painted saga's benchmark stills (WP-2.49, P-037, VIEWS=saga) for a seed, from
 * tools/saga.preview.ts's file (SAGA, default tools/bench/saga.json); SAGA_STILLS=a,b renders
 * only the stills whose names hold one of those words. Clear air but where a still says
 * otherwise, the trees and buildings drawn:
 *
 * 1. `saga1-green`: the village's green at 1.7 m, the sun 10° up in the evening;
 * 2. `saga2-meadow`: a meadow 45 m short of a forest's edge at noon, the walker in the chase view;
 * 3. `saga3-gorge`: a gorge from its floor at noon, and `-golden` with the sun 10° up to the side;
 * 4. `saga4-hills`: the rise near the village, toward the range, the sun 8° up ahead to the side;
 * 5. `saga5-range`: a range 25 to 40 km off over a lake at noon, and `-golden`;
 * 6. `saga6-walltown`: the walled town from its road 300 m out, the sun 2° under the horizon;
 * 7. `saga7-moor`: moorland under rain;
 * 8. `saga8-forest`, `saga8-snow`, `saga8-sunset`: the readability figures against the forest
 *    (the meadow 105 m from its edge at noon), against snow (the same, 30 °C colder) and against
 *    the setting sun (on the rise facing it, 3° up, from 1 m);
 * 9. `saga9-shard`: the shard's stand-in at noon (the file says what stands in for it).
 */
function sagaViews(seed: string): PreviewView[] {
  const file = process.env.SAGA ?? join(import.meta.dirname, 'bench', 'saga.json');
  const s = (JSON.parse(readFileSync(file, 'utf8')) as SagaStills[]).find((x) => x.seed === seed);
  if (!s) throw new Error(`${file} has no stills for seed ${seed}: run tools/saga.preview.ts`);
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  const clear = { ...base, weather: 'clear' as const };
  const golden = { sunElevation: 10 * DEG, sunSide: true };
  const R = DEFAULT_PLANET_PARAMS.radius;
  // The readability figures 105 m short of the forest's edge, so the one at 60 m still has
  // the meadow under it.
  const m = s.meadow;
  const back = offsetPoint(latLonToDirection(m.lat, m.lon), m.heading, -60, 0, R).normalize();
  const figuresAt = {
    ...m,
    lat: Math.asin(back.y),
    lon: Math.atan2(back.x, back.z),
    pitch: -1 * DEG,
  };
  const views: PreviewView[] = [
    {
      name: 'saga1-green',
      ...clear,
      at: { lat: s.village.lat, lon: s.village.lon },
      green: true,
      eyeHeight: STAND_EYE,
      pitch: -1 * DEG,
      sunElevation: 10 * DEG,
    },
    {
      name: 'saga2-meadow',
      ...clear,
      localTime: 12,
      pose: m,
      stand: 'chase',
      chaseLook: { zoom: 1, yaw: 0, pitch: 0 },
    },
    ...(s.gorge
      ? [
          { name: 'saga3-gorge', ...clear, localTime: 12, pose: s.gorge },
          { name: 'saga3-gorge-golden', ...clear, ...golden, pose: s.gorge },
        ]
      : []),
    {
      name: 'saga4-hills',
      ...clear,
      sunElevation: 8 * DEG,
      sunSide: true,
      sunSideAngle: 50 * DEG,
      pose: s.rise,
    },
    ...(s.lake
      ? [
          { name: 'saga5-range', ...clear, localTime: 12, pose: s.lake },
          { name: 'saga5-range-golden', ...clear, ...golden, pose: s.lake },
        ]
      : []),
    {
      name: 'saga6-walltown',
      ...clear,
      target: 'walltown',
      gate: { back: 300, aim: 'gate' },
      eyeHeight: STAND_EYE,
      pitch: 3 * DEG,
      sunElevation: -2 * DEG,
    },
    ...(s.moor
      ? [{ name: 'saga7-moor', ...base, weather: 'rain' as const, localTime: 13, pose: s.moor }]
      : []),
    { name: 'saga8-forest', ...clear, localTime: 12, pose: figuresAt, figures: true },
    {
      name: 'saga8-snow',
      ...clear,
      localTime: 12,
      pose: figuresAt,
      figures: true,
      tempOffset: -30,
    },
    {
      name: 'saga8-sunset',
      ...clear,
      sunElevation: 3 * DEG,
      pose: { ...s.rise, height: 1, pitch: 5 * DEG },
      face: 'sun',
      figures: true,
    },
    ...(s.shard ? [{ name: 'saga9-shard', ...clear, localTime: 12, pose: s.shard.pose }] : []),
  ];
  const only = process.env.SAGA_STILLS?.split(',');
  const chosen = only ? views.filter((v) => only.some((w) => v.name.includes(w))) : views;
  // SAGA_SUN=noon,low (WP-2.51): each still at noon and under a low sun to the side, in place
  // of its own time; the golden variants, which the low sun stands for, are dropped.
  const suns = process.env.SAGA_SUN?.split(',').filter(Boolean);
  if (!suns) return chosen;
  return chosen
    .filter((v) => !v.name.endsWith('-golden'))
    .flatMap((v) =>
      suns.map((sun): PreviewView => {
        const { sunElevation: _e, sunSide: _s, sunSideAngle: _a, localTime: _t, ...rest } = v;
        if (sun === 'noon') return { ...rest, name: `${v.name}-noon`, localTime: 12 };
        if (sun === 'low')
          return {
            ...rest,
            name: `${v.name}-low`,
            sunElevation: 8 * DEG,
            sunSide: true,
            sunSideAngle: v.sunSideAngle ?? 50 * DEG,
          };
        throw new RangeError(`SAGA_SUN: ${sun} is neither noon nor low`);
      }),
    );
}

/**
 * WP-2.80's snow line views for a seed (VIEWS=snowline): toward the saga's range from 12, 5 and
 * 2 km short of its crest and across its flank (tools/snowlineViews.preview.ts), at 11:00 in clear
 * air and with the sun 8° up to the side (`-low`). `OFF=snowline` draws both lines as before.
 */
function snowlineViews(seed: string): PreviewView[] {
  const file =
    process.env.SNOWLINES ?? join(import.meta.dirname, 'out', 'wp280', 'snowline-views.json');
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    name: string;
    pose: { lat: number; lon: number; heading: number; pitch: number; height: number };
  }[];
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  return list
    .filter((v) => v.seed === seed)
    .flatMap((v): PreviewView[] => [
      { name: v.name, ...base, localTime: 11, weather: 'clear', pose: v.pose },
      {
        name: `${v.name}-low`,
        ...base,
        weather: 'clear',
        sunElevation: 8 * DEG,
        sunSide: true,
        sunSideAngle: 60 * DEG,
        pose: v.pose,
      },
    ]);
}

/** WP-2.50's forest scenes for a seed, from tools/forestViews.preview.ts's file (FORESTS). */
function forestViews(seed: string): PreviewView[] {
  const file =
    process.env.FORESTS ?? join(import.meta.dirname, 'out', 'wp250', 'forest-views.json');
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    kind: string;
    pose: { lat: number; lon: number; heading: number; pitch: number; height: number };
  }[];
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  return list
    .filter((v) => v.seed === seed)
    .filter((v) => !process.env.FOREST_KINDS?.split(',').every((k) => k !== v.kind))
    .flatMap((v): PreviewView[] => [
      { name: `forest-${v.kind}`, ...base, localTime: 11, weather: 'clear', pose: v.pose },
      {
        name: `forest-${v.kind}-low`,
        ...base,
        localTime: 11,
        weather: 'clear',
        sunElevation: 8 * DEG,
        sunSide: true,
        sunSideAngle: 35 * DEG,
        pose: v.pose,
      },
      // From above the floor and the edge (WP-2.50's forest pattern): stands, their borders,
      // clearings and groves.
      ...(v.kind === 'vista'
        ? []
        : [
            {
              name: `forest-${v.kind}-above`,
              ...base,
              localTime: 11,
              weather: 'clear' as const,
              pose: { ...v.pose, height: 220, pitch: -22 * DEG },
            },
          ]),
    ]);
}

/**
 * The mountain-forest valley's scenes for a seed, from tools/valleyViews.preview.ts's file
 * (VALLEYS): a valley floor the rule woods under a bare wall, the wall from the floor and
 * the range from on high (WP-2.108, D-559).
 */
function valleyViews(seed: string): PreviewView[] {
  const file =
    process.env.VALLEYS ?? join(import.meta.dirname, 'out', 'wp2108', 'valley-views.json');
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    kind: string;
    day?: number;
    pose: { lat: number; lon: number; heading: number; pitch: number; height?: number };
  }[];
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  return list
    .filter((v) => v.seed === seed)
    .flatMap((v): PreviewView[] => [
      {
        name: `valley-${v.kind}`,
        ...base,
        localTime: 11,
        weather: 'clear',
        day: v.day,
        pose: v.pose,
      },
      ...(v.kind === 'far'
        ? []
        : [
            {
              name: `valley-${v.kind}-low`,
              ...base,
              weather: 'clear' as const,
              sunElevation: 8 * DEG,
              sunSide: true,
              sunSideAngle: 35 * DEG,
              day: v.day,
              pose: v.pose,
            },
          ]),
    ]);
}

/**
 * The scenes of the trails up the peaks near the place TRAILS names (WP-2.124a), from
 * tools/bench/peakTrails.json (tools/peakTrailViews.preview.ts lays them out): each at noon and
 * under a low sun from the side, or on the map. TRAIL_SCENES=a,b draws some of these views,
 * TRAIL_SCENES_FILE another file's.
 */
function peakTrailViews(seed: string, map: boolean): PreviewView[] {
  const file =
    process.env.TRAIL_SCENES_FILE ?? join(import.meta.dirname, 'bench', 'peakTrails.json');
  const list = JSON.parse(readFileSync(file, 'utf8')) as TrailScene[];
  const only = process.env.TRAIL_SCENES?.split(',');
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  return list
    .filter((s) => s.seed === seed && s.at === process.env.TRAILS && !!s.map === map)
    .flatMap((s): PreviewView[] => {
      if (s.map) {
        const { lat, lon, altitude, heading } = s.map;
        const at = { lat: lat * DEG, lon: lon * DEG };
        const view = { ...base, altitude, at, heading: heading * DEG };
        return [{ name: s.name, ...view, localTime: 11, day: s.day }];
      }
      const { lat, lon, heading, pitch, height } = s.pose!;
      const pose = {
        ...{ lat: lat * DEG, lon: lon * DEG, heading: heading * DEG, pitch: pitch * DEG, height },
      };
      const of = { ...base, weather: 'clear' as const, day: s.day, pose, trail: s.peak };
      const side = { sunSide: true, sunSideAngle: 105 * DEG };
      const low = {
        sunElevation: (s.low ?? 12) * DEG,
        ...(s.morning === undefined ? side : { morning: s.morning }),
      };
      return [
        { name: s.name, ...of, localTime: 11 },
        { name: `${s.name}-low`, ...of, ...low },
      ];
    })
    .filter((v) => !only || only.includes(v.name));
}

/**
 * The riparian groves' scenes for a seed, from tools/riparianGroves.preview.ts's file
 * (RIPARIANS): a dry-country river from its bank and from 2 km (WP-2.109, D-568),
 * at the day of its hemisphere's summer.
 */
function riparianViews(seed: string): PreviewView[] {
  const file =
    process.env.RIPARIANS ?? join(import.meta.dirname, 'out', 'wp2109', 'riparian-views.json');
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    kind: string;
    day?: number;
    pose: {
      lat: number;
      lon: number;
      heading: number;
      pitch: number;
      altitude?: number;
      height?: number;
    };
  }[];
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  return list
    .filter((v) => v.seed === seed)
    .map((v) => ({
      name: `riparian-${v.kind}`,
      ...base,
      localTime: 11,
      weather: 'clear' as const,
      day: v.day,
      pose: v.pose,
    }));
}

/**
 * A figure on the ground of a biome shot, `ahead` and to the `right` of the eye's foot (m), facing
 * `turn` (rad) clockwise of the eye; `speed` (m/s) has it come from behind itself so fast, so that
 * the plants bend as they do then.
 */
interface ShotWalker {
  ahead: number;
  right: number;
  turn?: number;
  speed?: number;
}

/**
 * The biome reference shots (docs/art-references/biome-shots.json, BIOME_SHOTS; laid out by
 * tools/biomeShots.preview.ts): each shot's eye at its height over the drawn ground, its time
 * local to the shot (the view's `at` puts the clock's longitude there), its weather, cirrus
 * 0.3, the trees and buildings drawn. BIOME_SHOTS_ONLY=a,b keeps the shots whose ids hold one
 * of those words. Files render-<seed>-<biome>-<shot>.png; tools/biomeShots.capture.mjs
 * renames them.
 */
function biomeShotViews(seed: string): PreviewView[] {
  const file =
    process.env.BIOME_SHOTS ??
    join(import.meta.dirname, '..', 'docs', 'art-references', 'biome-shots.json');
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    shots: {
      id: string;
      day: number;
      localHours: number;
      weather: WeatherPreset;
      /** °C warmer or colder than the day: a winter where none comes. */
      tempOffset?: number;
      /** Figures among the plants, which give way to them (WP-2.228b). */
      walkers?: ShotWalker[];
      pose: {
        lat: number;
        lon: number;
        heading: number;
        pitch: number;
        height: number;
        fov: number;
      };
    }[];
  };
  if (list.seed !== seed) return [];
  const only = process.env.BIOME_SHOTS_ONLY?.split(',');
  return list.shots
    .filter((s) => !only || only.some((w) => s.id.includes(w)))
    .map((s) => ({
      name: s.id,
      dLat: 0,
      dLon: 0,
      altitude: 0,
      tilt: 0,
      heading: 0,
      detail: true,
      at: { lat: s.pose.lat, lon: s.pose.lon },
      day: s.day,
      tempOffset: s.tempOffset,
      localTime: s.localHours,
      weather: s.weather,
      cirrus: 0.3,
      walkers: s.walkers,
      pose: s.pose,
    }));
}

/** The fine relief's views (WP-2.145, `VIEWS=finerelief`): a fixed eye, the same with and without it. */
function fineReliefViews(seed: string): PreviewView[] {
  const file =
    process.env.FINE_VIEWS ?? join(import.meta.dirname, 'out', 'wp2145', `views-${seed}.json`);
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    shots: {
      id: string;
      day: number;
      morning: boolean;
      tempOffset?: number;
      pose: NonNullable<PreviewView['pose']>;
    }[];
  };
  const only = process.env.FINE_ONLY?.split(',');
  return list.shots
    .filter((s) => !only || only.some((w) => s.id.includes(w)))
    .map((s) => ({
      name: s.id,
      dLat: 0,
      dLon: 0,
      altitude: 0,
      tilt: 0,
      heading: 0,
      detail: true,
      weather: 'clear',
      sunElevation: Number(process.env.FINE_SUN ?? 9) * DEG,
      day: s.day,
      tempOffset: s.tempOffset,
      morning: s.morning,
      noFire: true,
      figures: true,
      pose: s.pose,
    }));
}

/**
 * The lowland views of WP-2.41 for a seed, from tools/lowlands.preview.ts's file; with `prefix`
 * `rock`, WP-2.42's rock views from tools/rocks.preview.ts's (ROCKS); with `tree`, WP-2.46's
 * tree views from tools/treeViews.preview.ts's (TREES), both shots under a clear sky with the
 * trees drawn, and an entry's `tempOffset` (°C) for its winter.
 */
function lowlandViews(
  seed: string,
  prefix: 'lowland' | 'rock' | 'tree' = 'lowland',
): PreviewView[] {
  const file =
    prefix === 'rock'
      ? (process.env.ROCKS ?? join(import.meta.dirname, 'out', 'wp242', 'rock-views.json'))
      : prefix === 'tree'
        ? (process.env.TREES ?? join(import.meta.dirname, 'out', 'wp246', 'tree-views.json'))
        : (process.env.LOWLANDS ?? join(import.meta.dirname, 'out', 'wp241', 'lowland-views.json'));
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    kind: string;
    walk: { lat: number; lon: number; heading: number; pitch: number; height: number };
    high: { lat: number; lon: number; heading: number; pitch: number; ground: number };
    oblique?: { lat: number; lon: number; heading: number; pitch: number; ground: number };
    rise?: { lat: number; lon: number; heading: number; pitch: number; height: number };
    tempOffset?: number;
  }[];
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, localTime: 15.5 };
  // WP-2.41c's views in a low sun from the side (LOWLAND_SUN, deg; default 20).
  const low = {
    sunElevation: Number(process.env.LOWLAND_SUN ?? 20) * DEG,
    sunSide: true,
    weather: 'clear' as const,
  };
  return (
    list
      .filter((v) => v.seed === seed)
      // LOWLAND_KINDS=a,b renders only those kinds.
      .filter((v) => !process.env.LOWLAND_KINDS?.split(',').every((k) => k !== v.kind))
      .flatMap((v): PreviewView[] =>
        prefix === 'tree'
          ? [
              {
                name: `tree-${v.kind}-walk`,
                ...base,
                weather: 'clear',
                detail: true,
                tempOffset: v.tempOffset,
                pose: v.walk,
              },
              {
                name: `tree-${v.kind}-high`,
                ...base,
                weather: 'clear',
                detail: true,
                tempOffset: v.tempOffset,
                pose: v.high,
              },
            ]
          : [
              {
                name: `${prefix}-${v.kind}-walk`,
                ...base,
                weather: 'fair',
                detail: true,
                pose: v.walk,
              },
              // Clear skies from 2 km, where fair weather's cumulus stand in the view.
              { name: `${prefix}-${v.kind}-high`, ...base, weather: 'clear', pose: v.high },
              // 220 m over the ground, looking across the hills toward the horizon (WP-2.41c).
              ...(v.oblique
                ? [
                    {
                      name: `${prefix}-${v.kind}-oblique`,
                      ...base,
                      ...low,
                      detail: true,
                      pose: v.oblique,
                    },
                  ]
                : []),
              // WP-2.62's low-sun shots, only when LOWLAND_SHOTS names them: `eye`, the walk's
              // pose at the chase camera's eye (2.7 m), and `air`, the oblique's at 300 m over
              // the ground, both with the sun low to the side.
              ...(process.env.LOWLAND_SHOTS?.split(',').includes('eye')
                ? [
                    {
                      name: `${prefix}-${v.kind}-eye`,
                      ...base,
                      ...low,
                      detail: true,
                      pose: { ...v.walk, height: 2.7 },
                    },
                  ]
                : []),
              ...(v.oblique && process.env.LOWLAND_SHOTS?.split(',').includes('air')
                ? [
                    {
                      name: `${prefix}-${v.kind}-air`,
                      ...base,
                      ...low,
                      detail: true,
                      pose: { ...v.oblique, ground: 300 },
                    },
                  ]
                : []),
              // Standing on a rise, looking across a valley (WP-2.41c).
              ...(v.rise
                ? [
                    {
                      name: `${prefix}-${v.kind}-rise`,
                      ...base,
                      ...low,
                      detail: true,
                      pose: v.rise,
                    },
                  ]
                : []),
            ],
      )
      // LOWLAND_SHOTS=walk,high,oblique,rise renders only those (and eye, air: WP-2.62).
      .filter(
        (v) =>
          !process.env.LOWLAND_SHOTS ||
          process.env.LOWLAND_SHOTS.split(',').some((s) => v.name.endsWith(`-${s}`)),
      )
  );
}

/**
 * The geology stations (WP-2.69, D-389; tools/geologyStations.preview.ts lays them out in
 * GEOLOGY_VIEWS, default tools/out/wp269/geology-views.json): each rock family's station from
 * the road at walking height, from 300 m and from 3 km, at noon under a clear sky with the trees
 * and buildings drawn; those marked `lowSun` also with the sun 12° up to the side (`-low`).
 * GEO_SHOTS=walk,near,far renders only those; GEO_KINDS=a,b only those families.
 */
function geologyViews(seed: string): PreviewView[] {
  const file =
    process.env.GEOLOGY_VIEWS ?? join(import.meta.dirname, 'out', 'wp269', 'geology-views.json');
  type Pose = {
    lat: number;
    lon: number;
    heading: number;
    pitch: number;
    height?: number;
    ground?: number;
  };
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    seed: string;
    kind: string;
    lowSun?: boolean;
    walk: Pose;
    near: Pose;
    far: Pose;
  }[];
  const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
  const shots = process.env.GEO_SHOTS?.split(',') ?? ['walk', 'near', 'far'];
  const kinds = process.env.GEO_KINDS?.split(',');
  return list
    .filter((v) => v.seed === seed && (!kinds || kinds.includes(v.kind)))
    .flatMap((v) =>
      (['walk', 'near', 'far'] as const)
        .filter((shot) => shots.includes(shot))
        .flatMap((shot): PreviewView[] => [
          {
            name: `geo-${v.kind}-${shot}`,
            ...base,
            localTime: 12,
            weather: 'clear',
            pose: v[shot],
          },
          ...(v.lowSun
            ? [
                {
                  name: `geo-${v.kind}-${shot}-low`,
                  ...base,
                  sunElevation: 12 * DEG,
                  sunSide: true,
                  weather: 'clear' as const,
                  pose: v[shot],
                },
              ]
            : []),
        ]),
    );
}

/**
 * The sky study (P-018, WP-2.9a): the tower looking toward the sun and away from it, at a
 * sweep of evening sun elevations, under the skies where golden hours, afterglow and the
 * Earth's shadow show or hide. STUDY_ELEVATIONS (deg) and STUDY_WEATHER set the sweep.
 */
export const STUDY_ELEVATIONS = [10, 6, 3, 1, 0, -2, -4, -6];
export const STUDY_WEATHER: WeatherPreset[] = ['clear', 'fair', 'highcloud', 'broken'];
const STUDY_FACES = ['sun', 'antisun'] as const;

function studyViews(elevations: number[], weathers: WeatherPreset[]): PreviewView[] {
  const out: PreviewView[] = [];
  elevations.forEach((el, row) =>
    weathers.forEach((w, k) =>
      STUDY_FACES.forEach((face, f) =>
        out.push({
          name: `study-${w}-${face === 'sun' ? 'sun' : 'away'}-${el}`,
          ...TOWER,
          sunElevation: el * DEG,
          face,
          pitch: 6 * DEG,
          weather: w,
          // High cloud: the cirrus sheet in full over the altocumulus.
          cirrus: w === 'highcloud' ? 1 : undefined,
          study: { row, col: k * STUDY_FACES.length + f },
        }),
      ),
    ),
  );
  return out;
}

/** The tower: this far (m) south of the largest settlement's center, this high above the ground. */
const TOWER_EDGE = 2000;
const TOWER_HEIGHT = 30;
/** The study's western horizon lies at least this far (rad) under the eye's level. */
const STUDY_CLEAR = 0.3 * DEG;
/** The standing eye of the `stand` views and the ground metrics' walk (m above the ground, P-022). */
const STAND_EYE = 1.7;
/** An observer view at the largest city's edge; the view's own fields aim it. */
const TOWER = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, observer: true } as const;

/**
 * World-view previews, all within its 0–20 km envelope. The
 * five named for Part I's acceptance checks 1–5 carry `check` (VIEWS=checks
 * renders them); the others look at single features. Views of
 * the globe and the map's scales are in MAP_PREVIEW_VIEWS.
 */
export const PREVIEW_VIEWS: PreviewView[] = [
  {
    // Part I check 1: 5 km over forest, farmland, a river and a town, sun behind and to the side.
    name: 'mixed',
    dLat: 0,
    dLon: 0,
    altitude: 5 * KM,
    tilt: 68 * DEG,
    heading: 0,
    localTime: 10.5,
    target: 'mixed',
    sunHeading: 140 * DEG,
    detail: true,
    check: 1,
  },
  {
    // Part I check 2: 500 m over a conifer forest edge with a road.
    name: 'conifer',
    dLat: 0,
    dLon: 0,
    altitude: 500,
    tilt: 76 * DEG,
    heading: 0,
    localTime: 14,
    target: 'conifer',
    sunHeading: 150 * DEG,
    detail: true,
    check: 2,
  },
  {
    // Part I check 3: the highest range near the main continent at low sun, lit from the side.
    name: 'range',
    dLat: 0,
    dLon: 0,
    altitude: 12 * KM,
    tilt: 80 * DEG,
    heading: 0,
    sunElevation: 8 * DEG,
    target: 'peak',
    sunHeading: 80 * DEG,
    check: 3,
  },
  {
    // Check 4: the largest city at dusk with its lights coming on.
    name: 'dusk',
    dLat: 0,
    dLon: 0,
    altitude: 300,
    tilt: 80 * DEG,
    heading: 0,
    sunElevation: -1 * DEG,
    target: 'city',
    detail: true,
    check: 4,
  },
  {
    // Part I check 5: a warm, low coast with a shallow shelf, facing the sun for its glint.
    name: 'beach',
    dLat: 0,
    dLon: 0,
    altitude: 1500,
    tilt: 80 * DEG,
    heading: 0,
    localTime: 16.5,
    target: 'beach',
    sunHeading: 0,
    check: 5,
  },
  {
    name: 'low',
    dLat: 0,
    dLon: 0,
    altitude: 2 * KM,
    tilt: 82 * DEG,
    heading: 200 * DEG,
    localTime: 9,
  },
  {
    // Low over the check-5 coast, looking out to sea into the sun.
    name: 'sea',
    dLat: 0,
    dLon: 0,
    altitude: 600,
    tilt: 84 * DEG,
    heading: 0,
    localTime: 16.8,
    target: 'beach',
    sunHeading: 0,
  },
  {
    // Open sea off the check-5 coast from 12 km: the wave field must not
    // read as a repeating tile, and its glint should break into patches and streaks.
    name: 'ocean',
    dLat: 0,
    dLon: 0,
    altitude: 12 * KM,
    tilt: 62 * DEG,
    heading: 0,
    localTime: 15.5,
    target: 'ocean',
    sunHeading: 30 * DEG,
  },
  {
    // The check-5 coast with the sun behind: shallow water and foam without the glint.
    name: 'shore',
    dLat: 0,
    dLon: 0,
    altitude: 900,
    tilt: 60 * DEG,
    heading: 0,
    localTime: 14,
    target: 'beach',
    sunHeading: 180 * DEG,
  },
  {
    name: 'lake',
    dLat: 0,
    dLon: 0,
    altitude: 8 * KM,
    tilt: 70 * DEG,
    heading: 0,
    localTime: 13,
    target: 'lake',
  },
  {
    name: 'trees',
    dLat: 0,
    dLon: 0,
    altitude: 700,
    tilt: 80 * DEG,
    heading: 0,
    localTime: 15,
    target: 'forest',
  },
  {
    // Low over a river through dense forest: the canopy
    // shell and the near and edge trees, looking along the tree lines.
    name: 'treeline',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'forest',
    observerBack: 700,
    eyeHeight: 25,
    pitch: -3 * DEG,
    detail: true,
  },
  {
    // 55 m over the farmland view's lowland among broadleaf woods: woods'
    // edges, their fringe and the seasons (TEMP_OFFSET turns them to fall and winter).
    name: 'woodland',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'farmland',
    observerBack: 600,
    eyeHeight: 55,
    pitch: -10 * DEG,
    detail: true,
  },
  {
    // 60 m over the farmland whose climate hedges the most field boundaries:
    // hedgerows, tree rows along roads.
    name: 'hedgerows',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'hedges',
    observerBack: 150,
    eyeHeight: 60,
    pitch: -14 * DEG,
    detail: true,
  },
  {
    // 40 m over a river through open land: the woods along its banks and
    // the landmark trees in the fields around.
    name: 'gallery',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'gallery',
    observerBack: 400,
    eyeHeight: 40,
    pitch: -6 * DEG,
    detail: true,
  },
  // The grass carpet by water (WP-2.54b, D-357, D-358; VIEWS=water): the gallery's river from
  // its bank at walking height and from 25 m, and the check-5 coast's beach the same way.
  ...(
    [
      ['wb-river', 'gallery', 15, STAND_EYE, -12, 0],
      ['wb-river-above', 'gallery', 30, 35, -50, 0],
      ['wb-beach', 'beach', 25, STAND_EYE, -10, 180],
      ['wb-beach-above', 'beach', 60, 30, -25, 180],
      ['wb-scrub', 'scrubcoast', 25, STAND_EYE, -10, 0],
      ['wb-scrub-back', 'scrubcoast', 25, STAND_EYE, -10, 180],
      ['wb-scrub-above', 'scrubcoast', 60, 30, -25, 0],
    ] as const
  ).map(([name, target, back, eye, pitch, heading]): PreviewView => ({
    name,
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: heading * DEG,
    localTime: 14,
    weather: 'clear',
    target,
    observerBack: back,
    eyeHeight: eye,
    pitch: pitch * DEG,
    detail: true,
  })),
  {
    // Ground detail (check 11): a hover at 5 m over open, unsettled
    // grassland or shrubland (target `meadow`), the sun from the side. TARGET=peak puts it on a mountain.
    name: 'hover',
    // Judged in sunlight: the live weather put the meadow under an overcast deck.
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 16,
    target: 'meadow',
    sunHeading: 100 * DEG,
    observerBack: 150,
    eyeHeight: 5,
    pitch: -14 * DEG,
    detail: true,
  },
  {
    // Ground detail at 20 m (check 11).
    name: 'skid',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 16,
    target: 'meadow',
    sunHeading: 100 * DEG,
    observerBack: 250,
    eyeHeight: 20,
    pitch: -22 * DEG,
    detail: true,
  },
  {
    // Ground detail at 60 m over the farmland: where the micro-facets fade.
    name: 'nap',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 16,
    target: 'farmland',
    sunHeading: 100 * DEG,
    observerBack: 500,
    eyeHeight: 60,
    pitch: -12 * DEG,
    detail: true,
  },
  // Standing on the ground (P-022, WP-2.29 and WP-2.30; VIEWS=stand renders all ten): on open
  // grassland (`meadow`), on the floor of dense forest (`forest`), on a local dirt road between
  // settlements (`road`), on a main gravel road (`gravel`), on setts near a town (`setts`) and on
  // a road through a village (`lane`, WP-2.43), through a 1.7 m eye and through the walker's
  // chase camera, at 11:00 in clear air, the sun from the side (along the road on the roads).
  ...(['meadow', 'forest', 'road', 'gravel', 'setts', 'lane'] as const).flatMap((target) =>
    (['eye', 'chase'] as const).map((stand): PreviewView => ({
      name: `stand-${target}${stand === 'chase' ? '-chase' : ''}`,
      weather: 'clear',
      dLat: 0,
      dLon: 0,
      altitude: 0,
      tilt: 0,
      heading: 0,
      localTime: 11,
      target,
      sunHeading: 100 * DEG,
      observerBack: 0,
      eyeHeight: STAND_EYE,
      pitch: -8 * DEG,
      detail: true,
      stand,
    })),
  ),
  // The painterly style study (WP-2.49, VIEWS=painterly): six views, each at noon and under a
  // low sun (`-low`, 8° in the evening), in clear air, with the trees and buildings drawn; the
  // treatments come from TREATMENTS. A village from its green at 1.7 m; a hamlet (a farm) from
  // 35 m over the ground (lower, the eye lands in trees); a meadow at walking height; a walled
  // town from its road at 300 m; a mountain from afar, 120 m over the ground behind a village
  // under it; the walker close up through its chase camera, from the front.
  ...(
    [
      {
        name: 'pw-green',
        target: 'village',
        green: true,
        eyeHeight: STAND_EYE,
        pitch: -1 * DEG,
      },
      {
        name: 'pw-farm',
        target: 'hamlet',
        heading: 30 * DEG,
        observerBack: 130,
        eyeHeight: 35,
        pitch: -12 * DEG,
      },
      {
        name: 'pw-meadow',
        target: 'meadow',
        sunHeading: 100 * DEG,
        observerBack: 0,
        eyeHeight: STAND_EYE,
        pitch: -6 * DEG,
        stand: 'eye',
      },
      {
        name: 'pw-walltown',
        target: 'walltown',
        gate: { back: 300, aim: 'gate' },
        eyeHeight: STAND_EYE,
        pitch: 3 * DEG,
      },
      {
        name: 'pw-mountain',
        target: 'hillvillage',
        faceHigh: 25_000,
        observerBack: 500,
        eyeHeight: 120,
        pitch: -3 * DEG,
      },
      {
        name: 'pw-walker',
        target: 'lane',
        sunHeading: 100 * DEG,
        observerBack: 0,
        eyeHeight: STAND_EYE,
        pitch: -8 * DEG,
        stand: 'chase',
        chaseLook: { zoom: 0.55, yaw: 2.5, pitch: 0.12 },
      },
    ] as Partial<PreviewView>[]
  ).flatMap((v): PreviewView[] =>
    (['', '-low'] as const).map((sun) => ({
      dLat: 0,
      dLon: 0,
      altitude: 0,
      tilt: 0,
      heading: 0,
      weather: 'clear',
      detail: true,
      ...v,
      name: `${v.name}${sun}`,
      ...(sun ? { sunElevation: 8 * DEG } : { localTime: 12 }),
    })),
  ),
  // The grass carpet's fixes after review (WP-2.49, VIEWS=grassfix): Niklas's two cases and the
  // places the carpet must keep off or match, at noon in clear air with the trees drawn. A high
  // moor (target `alpine`) at 1.7 m toward the peaks (`gf-alpine`); 7.5 km on toward them on a
  // warm day (10 °C over the season's), from 30 m at a steep angle, rock pavement beside a
  // grass slope (`gf-rock`); 5 km on, dry grassland from 30 m (`gf-dry`); the moor 10 °C
  // colder, under patches of snow (`gf-snow`); the farmland target from 4 m (`gf-farm`).
  // Seed 7's dry red meadow is `pw-meadow` with SEED=7.
  ...(
    [
      {
        name: 'gf-alpine',
        target: 'alpine',
        faceHigh: 12_000,
        observerBack: 0,
        eyeHeight: STAND_EYE,
        pitch: 2 * DEG,
      },
      {
        name: 'gf-rock',
        target: 'alpine',
        faceHigh: 12_000,
        observerBack: -7500,
        eyeHeight: 30,
        pitch: -60 * DEG,
        tempOffset: 10,
      },
      {
        name: 'gf-dry',
        target: 'alpine',
        faceHigh: 12_000,
        observerBack: -5000,
        eyeHeight: 30,
        pitch: -60 * DEG,
      },
      {
        name: 'gf-snow',
        target: 'alpine',
        faceHigh: 12_000,
        observerBack: 0,
        eyeHeight: STAND_EYE,
        pitch: -4 * DEG,
        tempOffset: -10,
      },
      {
        name: 'gf-farm',
        target: 'farmland',
        heading: 200 * DEG,
        observerBack: 150,
        eyeHeight: 4,
        pitch: -6 * DEG,
      },
    ] as Partial<PreviewView>[]
  ).map((v): PreviewView => ({
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    weather: 'clear',
    detail: true,
    localTime: 12,
    ...v,
    name: v.name!,
  })),
  {
    // 120 m over a rural road through open country (no trees planted along it since
    // WP-2.109, D-567), looking down at it.
    name: 'roadopen',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'roadopen',
    observerBack: 200,
    eyeHeight: 120,
    pitch: -30 * DEG,
    detail: true,
  },
  {
    // 100 m over dense forest: stands, crowns and the shell's skyline.
    name: 'canopy',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'forest',
    observerBack: 300,
    eyeHeight: 100,
    pitch: -18 * DEG,
    detail: true,
  },
  {
    // The check-2 forest edge in its hemisphere's midwinter: snow on open ground, dark conifers.
    name: 'winter',
    dLat: 0,
    dLon: 0,
    altitude: 2 * KM,
    tilt: 72 * DEG,
    heading: 0,
    localTime: 12,
    target: 'conifer',
    sunHeading: 150 * DEG,
    midwinter: true,
    detail: true,
  },
  {
    // The highest summit near the main continent: rock and snow by face.
    name: 'alpine',
    dLat: 0,
    dLon: 0,
    altitude: 10 * KM,
    tilt: 72 * DEG,
    heading: 0,
    localTime: 15,
    target: 'peak',
  },
  {
    // Over the most settled farmable lowland near the main continent.
    name: 'farmland',
    dLat: 0,
    dLon: 0,
    altitude: 2 * KM,
    tilt: 70 * DEG,
    heading: 0,
    localTime: 11,
    target: 'farmland',
  },
  {
    name: 'sunset',
    dLat: 0,
    dLon: 0,
    altitude: 3 * KM,
    tilt: 84 * DEG,
    heading: 275 * DEG,
    localTime: 18.95,
  },
  {
    name: 'town',
    dLat: 0,
    dLon: 0,
    altitude: 3 * KM,
    tilt: 60 * DEG,
    heading: 0,
    localTime: 10,
    target: 'city',
    detail: true,
  },
  {
    // The standard city views: the largest city from 5 km and 1 km, a town from 300 m.
    name: 'city5k',
    dLat: 0,
    dLon: 0,
    altitude: 5 * KM,
    tilt: 55 * DEG,
    heading: 0,
    localTime: 10,
    target: 'city',
    detail: true,
  },
  {
    name: 'city1k',
    dLat: 0,
    dLon: 0,
    altitude: 1 * KM,
    tilt: 62 * DEG,
    heading: 0,
    localTime: 10,
    target: 'city',
    detail: true,
  },
  {
    name: 'town300',
    dLat: 0,
    dLon: 0,
    altitude: 300,
    tilt: 72 * DEG,
    heading: 0,
    localTime: 10,
    target: 'town',
    detail: true,
  },
  {
    name: 'citynight',
    dLat: 0,
    dLon: 0,
    altitude: 1.5 * KM,
    tilt: 65 * DEG,
    heading: 0,
    localTime: 22.5,
    target: 'city',
    detail: true,
  },
  {
    // The settlement report views.
    name: 'hilltown',
    dLat: 0,
    dLon: 0,
    altitude: 900,
    tilt: 66 * DEG,
    heading: 30 * DEG,
    localTime: 15,
    target: 'hilltown',
    detail: true,
  },
  {
    name: 'westcity',
    dLat: 0,
    dLon: 0,
    altitude: 1500,
    tilt: 62 * DEG,
    heading: 0,
    localTime: 11,
    target: 'westcity',
    detail: true,
  },
  {
    // A city's core from low over its market square (WP-2.4).
    name: 'citycore',
    dLat: 0,
    dLon: 0,
    altitude: 140,
    tilt: 74 * DEG,
    heading: 20 * DEG,
    localTime: 10.5,
    target: 'city',
    detail: true,
  },
  {
    name: 'village',
    dLat: 0,
    dLon: 0,
    altitude: 500,
    tilt: 68 * DEG,
    heading: 0,
    localTime: 16,
    target: 'village',
    detail: true,
  },
  {
    // A hamlet round its green or crossroads (WP-2.4c), under a clear sky, from 220 m back.
    name: 'hamlet',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 30 * DEG,
    localTime: 15,
    target: 'hamlet',
    detail: true,
    observerBack: 200,
    eyeHeight: 75,
    pitch: -19 * DEG,
  },
  {
    name: 'industry',
    dLat: 0,
    dLon: 0,
    altitude: 450,
    tilt: 64 * DEG,
    heading: 0,
    localTime: 10,
    target: 'industry',
    detail: true,
  },
  {
    // The observer camera at the largest city's edge: streets, blocks and towers.
    name: 'eye',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 10,
    target: 'city',
    observerBack: 900,
    eyeHeight: 19,
    pitch: -3 * DEG,
  },
  {
    // Walls and gates (WP-2.39): the largest city and a walled town from their road, standing
    // 150–200 m outside the ring on the main road (else a radial street), from 2.5–3.5 km
    // along it on a rise, and from 1.5–2 km at dusk.
    name: 'wallcity-road',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'city',
    detail: true,
    gate: { back: 200, aim: 'gate' },
    eyeHeight: 3,
    pitch: 4 * DEG,
  },
  {
    name: 'wallcity-far',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'city',
    detail: true,
    gate: { back: 3500, aim: 'center' },
    eyeHeight: 220,
    pitch: -3 * DEG,
  },
  {
    name: 'wallcity-dusk',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    sunElevation: 2 * DEG,
    target: 'city',
    detail: true,
    gate: { back: 2000, aim: 'center' },
    eyeHeight: 90,
    pitch: -2 * DEG,
  },
  {
    // A town on a slope (WP-2.98a, the edits' benchmark `town-slope`): from its road 60 m outside
    // its core's ring at walking height, and from 300 m out along it, 60 m up.
    name: 'slopetown-road',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'townslope',
    detail: true,
    gate: { back: 60, aim: 'center' },
    eyeHeight: 1.7,
    pitch: 2 * DEG,
  },
  {
    name: 'slopetown-far',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'townslope',
    detail: true,
    gate: { back: 300, aim: 'center' },
    eyeHeight: 60,
    pitch: -8 * DEG,
  },
  {
    name: 'walltown-road',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'walltown',
    detail: true,
    gate: { back: 150, aim: 'gate' },
    eyeHeight: 3,
    pitch: 4 * DEG,
  },
  {
    name: 'walltown-far',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    localTime: 15,
    target: 'walltown',
    detail: true,
    gate: { back: 2500, aim: 'center' },
    eyeHeight: 150,
    pitch: -3 * DEG,
  },
  {
    name: 'walltown-dusk',
    weather: 'clear',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    sunElevation: 2 * DEG,
    target: 'walltown',
    detail: true,
    gate: { back: 1500, aim: 'center' },
    eyeHeight: 70,
    pitch: -2 * DEG,
  },
  {
    name: 'eye-dusk',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    sunElevation: -1 * DEG,
    target: 'city',
    observerBack: 900,
    eyeHeight: 19,
    pitch: -3 * DEG,
  },
  {
    // The world view's ceiling: 20 km over the check-1 landscape (frame-time budgets).
    name: 'ceiling',
    dLat: 0,
    dLon: 0,
    altitude: 20 * KM,
    tilt: 75 * DEG,
    heading: 0,
    localTime: 10.5,
    target: 'mixed',
    sunHeading: 140 * DEG,
    detail: true,
  },
  // The sky through the day's edge, from the tower: into the sun and away from it.
  {
    name: 'sunrise',
    ...TOWER,
    sunElevation: 1 * DEG,
    morning: true,
    face: 'sun',
    pitch: 9 * DEG,
  },
  { name: 'golden', ...TOWER, sunElevation: 5 * DEG, face: 'sun', pitch: 9 * DEG },
  { name: 'golden-away', ...TOWER, sunElevation: 5 * DEG, face: 'antisun', pitch: 9 * DEG },
  { name: 'twilight6', ...TOWER, sunElevation: -6 * DEG, face: 'sun', pitch: 12 * DEG },
  { name: 'twilight6-away', ...TOWER, sunElevation: -6 * DEG, face: 'antisun', pitch: 12 * DEG },
  { name: 'twilight12', ...TOWER, sunElevation: -12 * DEG, face: 'sun', pitch: 12 * DEG },
  // A full-moon night with the moon in view, and a new-moon night under the stars.
  { name: 'moonlit', ...TOWER, localTime: 19.5, moonAge: 14.77, face: 'moon', pitch: 12 * DEG },
  { name: 'stars', ...TOWER, localTime: 23.5, moonAge: 0, face: 'antisun', pitch: 16 * DEG },
  // The mountain ridges of WP-2.40 on seed 1983 (VIEWS=ridges renders the four): the summit
  // path's opening frame, where Niklas saw the sawtooth (tools/bench/paths/summit.json as laid
  // out for generator 8), and two other ranges' highest summits from 5 km to their northeast and
  // southeast, with the sun behind; the second and the summit path's are young collision ranges,
  // the third old mountains. `ridges-old` looks at the summit of the second highest old range
  // from 7 km to its northeast, 60 m over the ground (WP-2.40c). Each eye stands at a fixed height over the level-6 ground of the tiles drawn
  // (`ground`: generator 8's eye heights over its own ground), so a frame keeps its place over
  // the ground whatever a change to the kernel does to it.
  {
    name: 'ridges-summit',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    pose: {
      lat: -1.0162114725261209,
      lon: -2.7486510653391707,
      heading: 1.964987,
      pitch: -0.1,
      ground: 26.5,
    },
  },
  {
    name: 'ridges-south',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    pose: {
      lat: -1.3353848771064394,
      lon: 2.4344878243548833,
      heading: 225 * DEG,
      pitch: 4 * DEG,
      ground: 61.6,
    },
  },
  {
    name: 'ridges-north',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    pose: {
      lat: 0.3462736360809925,
      lon: -1.4850460982611084,
      heading: 315 * DEG,
      pitch: 4 * DEG,
      ground: 57.9,
    },
  },
  {
    name: 'ridges-old',
    dLat: 0,
    dLon: 0,
    altitude: 0,
    tilt: 0,
    heading: 0,
    pose: {
      lat: 0.09398259080563684,
      lon: 1.1367897320337623,
      heading: 240 * DEG,
      pitch: 4 * DEG,
      ground: 60,
    },
  },
  {
    // The highest range under a full moon, far from any settlement's lights: moonlight alone.
    name: 'moonlit-range',
    dLat: 0,
    dLon: 0,
    altitude: 12 * KM,
    tilt: 80 * DEG,
    heading: 0,
    sunElevation: -30 * DEG,
    moonAge: 14.77,
    target: 'peak',
    sunHeading: 80 * DEG,
  },
  {
    // Settlement and road lights at night, over the largest city.
    name: 'night',
    dLat: 0,
    dLon: 0,
    altitude: 6 * KM,
    tilt: 65 * DEG,
    heading: 0,
    localTime: 23,
    target: 'city',
  },
];

/**
 * Map previews (SCENE=map): one view per zoom band and the Part II
 * acceptance checks. `globe` is check 1 (the Globe band with the
 * terminator, night lights and weather); every view feeds check 4 with CVD=1; `sharp`
 * is check 5 (the floor at 1920 × 1080). The old orbit, limb and terminator views of
 * the single renderer live here now.
 */
export const MAP_PREVIEW_VIEWS: PreviewView[] = [
  {
    name: 'globe',
    dLat: 0,
    dLon: 0,
    altitude: 3000 * KM * PLANET_SCALE,
    tilt: 0,
    heading: 0,
    localTime: 18.5,
  },
  {
    name: 'night',
    dLat: 0,
    dLon: 0,
    altitude: 3000 * KM * PLANET_SCALE,
    tilt: 0,
    heading: 0,
    localTime: 22,
  },
  {
    name: 'continent',
    dLat: 0,
    dLon: 0,
    altitude: 900 * KM * PLANET_SCALE,
    tilt: 0,
    heading: 0,
    localTime: 11,
  },
  {
    name: 'region',
    dLat: 0,
    dLon: 0,
    altitude: 250 * KM * PLANET_SCALE,
    tilt: 0,
    heading: 30 * DEG,
    localTime: 10,
  },
  { name: 'floor', dLat: 0, dLon: 0, altitude: 100 * KM, tilt: 0, heading: 0, localTime: 11 },
  // Settlements and infrastructure round the largest city: the Continent band's cities,
  // and the Region band's roads, bridges and symbols.
  {
    name: 'cities',
    dLat: 0,
    dLon: 0,
    altitude: 700 * KM * PLANET_SCALE,
    tilt: 0,
    heading: 0,
    localTime: 11,
    target: 'city',
  },
  {
    name: 'city',
    dLat: 0,
    dLon: 0,
    altitude: 150 * KM,
    tilt: 0,
    heading: 0,
    localTime: 11,
    target: 'city',
  },
  // The zoom floor over the largest city's country: villages, hamlets and their tracks, and
  // the hamlets' names in the foreground (WP-2.3).
  {
    name: 'hamlets',
    dLat: 0,
    dLon: 0,
    altitude: 100 * KM,
    tilt: 0,
    heading: 0,
    localTime: 11,
    target: 'city',
  },
  {
    name: 'winter',
    dLat: 0,
    dLon: 0,
    altitude: 1500 * KM * PLANET_SCALE,
    tilt: 0,
    heading: 0,
    localTime: 12,
    day: 150,
  },
  {
    name: 'sharp',
    dLat: 0,
    dLon: 0,
    altitude: 100 * KM,
    tilt: 0,
    heading: 0,
    localTime: 14,
    width: 1920,
    height: 1080,
  },
  // The round map's picture (WP-2.295): an inset, straight down, at the scale it has at the floor in
  // 1024 px; the round map shows its middle 24 km, and 6 km at its closest.
  {
    name: 'round',
    dLat: 0,
    dLon: 0,
    altitude: (100 * KM * 704) / 1024,
    tilt: 0,
    heading: 0,
    localTime: 11,
    width: 704,
    height: 704,
    inset: true,
  },
];

/**
 * Targets for the settlement report: the steepest town, the largest western and
 * eastern-bloc settlements, a village of 6,000 to 12,000 people, and the largest city's
 * first smokestack (planned here; a few seconds).
 */
function cityTargets(
  built: { graph: WorldGraph; world: { maps: { biome: Uint8Array } }; seed: WorldSeed },
  global: { height: Float32Array; n: number; finish: { drainage: { lakeDepth: Float32Array } } },
  radius: number,
  views: PreviewView[],
): Record<
  'hilltown' | 'westcity' | 'village' | 'hillvillage' | 'hamlet' | 'industry',
  Vec3d | null
> {
  type Out = Record<
    'hilltown' | 'westcity' | 'village' | 'hillvillage' | 'hamlet' | 'industry',
    Vec3d | null
  >;
  const none: Out = {
    hilltown: null,
    westcity: null,
    village: null,
    hillvillage: null,
    hamlet: null,
    industry: null,
  };
  const wanted = new Set(views.map((v) => v.target));
  if (![...Object.keys(none)].some((k) => wanted.has(k as PreviewView['target']))) return none;
  const g = built.graph;
  const sp = g.settlements;
  const height = globalMapSampler(global.height, global.n);
  const lake = globalMapSampler(global.finish.drainage.lakeDepth, global.n);
  const sw = settlementWorld(
    g,
    radius,
    { height: (d) => height(d), water: (d) => height(d) <= 0 || lake(d) > 0.5 },
    (i) => built.world.maps.biome[sp.cells[i]!] ?? 0,
  );
  const at = (i: number) => (i >= 0 ? new Vec3d(...settlementPoint(sp, i)) : null);
  const best = (score: (i: number) => number) => {
    let b = -1;
    let s = -Infinity;
    for (let i = 0; i < sp.cells.length; i++) {
      const v = score(i);
      if (v > s) {
        s = v;
        b = i;
      }
    }
    return Number.isFinite(s) ? b : -1;
  };
  const pop = (i: number) => sp.population[i]!;
  const slope = (i: number) => {
    const c = new Vec3d(...settlementPoint(sp, i));
    const { east, north } = localFrame(c);
    const h = (de: number, dn: number) =>
      height(
        c
          .clone()
          .addScaled(east, de / radius)
          .addScaled(north, dn / radius)
          .normalize(),
      );
    const hs = [h(800, 0), h(-800, 0), h(0, 800), h(0, -800), h(0, 0)];
    // A hill town on land: every sample well above the sea, the slope a town can climb.
    if (Math.min(...hs) < 30) return -Infinity;
    const g = Math.hypot(hs[0]! - hs[1]!, hs[2]! - hs[3]!) / 1600;
    return g <= 0.25 ? g : -Infinity;
  };
  const out: Out = { ...none };
  out.hilltown = at(
    best((i) => (pop(i) >= TOWN_POPULATION && pop(i) < CITY_POPULATION ? slope(i) : -Infinity)),
  );
  out.westcity = at(best((i) => (sw.styles[i] === Style.Western ? pop(i) : -Infinity)));
  // A large village (D-067: 100–1,000 people), of any style.
  out.village = at(
    best((i) =>
      pop(i) >= 500 && pop(i) < TOWN_POPULATION ? -Math.abs(pop(i) - 750) - i * 1e-6 : -Infinity,
    ),
  );
  // A village under a mountain (WP-2.49): of the villages, the one with the most ground above
  // it 8 to 25 km away that still stands under 12° from the village, so it reads from afar.
  if (wanted.has('hillvillage')) {
    const relief = (i: number) => {
      const c = new Vec3d(...settlementPoint(sp, i));
      const { east, north } = localFrame(c);
      const z0 = height(c);
      let top = -Infinity;
      for (let r = 2000; r <= 25_000; r += 1500)
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 2 * Math.PI;
          const q = c
            .clone()
            .addScaled(east, (r / radius) * Math.sin(a))
            .addScaled(north, (r / radius) * Math.cos(a))
            .normalize();
          const rise = height(q) - z0;
          if (Math.atan2(rise, r) > 12 * DEG) return -Infinity;
          if (r >= 8000) top = Math.max(top, rise);
        }
      return top;
    };
    out.hillvillage = at(
      best((i) => (pop(i) >= 100 && pop(i) < TOWN_POPULATION ? relief(i) : -Infinity)),
    );
  }
  // A hamlet of about 50 people on dry, gentle ground (D-067: under 100 people).
  out.hamlet = at(
    best((i) =>
      pop(i) < VILLAGE_MIN_POPULATION && slope(i) > -Infinity && slope(i) < 0.08
        ? -Math.abs(pop(i) - 50) - i * 1e-6
        : -Infinity,
    ),
  );
  if (wanted.has('industry')) {
    const big = best(pop);
    const plan = planSettlement(settlementInput(sw, big), built.seed, { radius });
    // A kiln in the crafts quarter, else a mill (WP-2.4d).
    const stack =
      plan.landmarks.find((l) => l.kind === LandmarkKind.Kiln) ??
      plan.landmarks.find((l) => l.kind === LandmarkKind.Windmill);
    if (stack) {
      const d = new SettlementFrame(plan.center, radius).toSphere(stack.x, stack.y);
      out.industry = new Vec3d(...d);
    }
  }
  return out;
}

/** The settlement closest to 3,000 people (log scale), a town (D-067): the town view. */
function townTarget(sp: WorldGraph['settlements']): Vec3d | null {
  let best = -1;
  let score = Infinity;
  for (let i = 0; i < sp.cells.length; i++) {
    const d = Math.abs(Math.log(Math.max(sp.population[i]!, 1) / 3_000));
    if (d < score) {
      score = d;
      best = i;
    }
  }
  return best >= 0 ? new Vec3d(...settlementPoint(sp, best)) : null;
}

/** Towns from this many people are walled (WP-2.39, D-186); the walled-town view's target. */
const WALL_TOWN_VIEW_POPULATION = 2_500;

/**
 * The town nearest 3,000 people (log scale) among the walled towns on gentle dry ground
 * (WP-2.39): a town in a steep valley has no core to wall.
 */
function wallTownTarget(
  sp: WorldGraph['settlements'],
  height: (d: Readonly<Vec3d>) => number,
  radius: number,
): Vec3d | null {
  let best = -1;
  let score = Infinity;
  for (let i = 0; i < sp.cells.length; i++) {
    const p = sp.population[i]!;
    if (p < WALL_TOWN_VIEW_POPULATION || p >= CITY_POPULATION) continue;
    const c = new Vec3d(...settlementPoint(sp, i));
    const { east, north } = localFrame(c);
    const h = (de: number, dn: number) =>
      height(
        c
          .clone()
          .addScaled(east, de / radius)
          .addScaled(north, dn / radius)
          .normalize(),
      );
    const hs = [h(600, 0), h(-600, 0), h(0, 600), h(0, -600), h(0, 0)];
    if (Math.min(...hs) < 5 || Math.hypot(hs[0]! - hs[1]!, hs[2]! - hs[3]!) / 1200 > 0.1) continue;
    const d = Math.abs(Math.log(p / 3_000));
    if (d < score) {
      score = d;
      best = i;
    }
  }
  return best >= 0 ? new Vec3d(...settlementPoint(sp, best)) : null;
}

/**
 * The green views' station (WP-2.49): settlement `i` planned as the city layer plans it, the eye
 * on the centroid of its green or park block nearest its center (else its open place nearest
 * it), facing the mean of the buildings within 150 m.
 */
function greenStation(
  sw: SettlementWorld,
  i: number,
  seed: WorldSeed,
  radius: number,
  water: WorldGround['water'],
): { point: Vec3d; facing: number } | null {
  const input = settlementInput(sw, i, [], water);
  const plan = planSettlement(input, seed, { radius });
  let best: [number, number] | null = null;
  for (const b of plan.blocks) {
    if (b.ground !== Ground.Green && b.ground !== Ground.Park) continue;
    if (b.area < 400) continue;
    let x = 0;
    let y = 0;
    const n = b.polygon.length / 2;
    for (let k = 0; k < n; k++) {
      x += b.polygon[k * 2]!;
      y += b.polygon[k * 2 + 1]!;
    }
    const c: [number, number] = [x / n, y / n];
    if (!best || Math.hypot(...c) < Math.hypot(...best)) best = c;
  }
  if (!best) {
    console.log(`settlement ${i}: no green or park; standing 30 m off its center`);
    best = [30, 0];
  }
  let mx = 0;
  let my = 0;
  let count = 0;
  for (const b of plan.buildings) {
    if (Math.hypot(b.x - best[0], b.y - best[1]) > 150) continue;
    mx += b.x;
    my += b.y;
    count++;
  }
  const [ax, ay] = count > 0 ? [mx / count, my / count] : [0, 0];
  const frame = new SettlementFrame(input.center, radius);
  return {
    point: new Vec3d(...frame.toSphere(best[0], best[1])),
    facing: Math.atan2(ax - best[0], ay - best[1]),
  };
}

/**
 * The gate views' station (WP-2.39): settlement `i` planned as the city layer plans it, its
 * main road (else its first) followed out from its center to where it leaves the ring's
 * radius (the gate), then `back` m farther (straight on past the road's end); the eye there,
 * facing the gate or the center. Planned from the input alone, so it is the same before and
 * after walls.
 */
function gateStation(
  sw: SettlementWorld,
  i: number,
  seed: WorldSeed,
  radius: number,
  gate: { back: number; aim: 'gate' | 'center' },
  water: WorldGround['water'],
): { point: Vec3d; facing: number; gate: [number, number] } | null {
  const input = settlementInput(sw, i, [], water);
  const plan = planSettlement(input, seed, { radius });
  const ring = Math.max(plan.coreRadius, 1);
  const roads = [...input.arterials].sort((a, b) => a.roadClass - b.roadClass);
  // Each road both ways (a road through the town leaves its ring twice); the first whose
  // stretch from the gate to the eye stays off water and bridges, its eye in the open.
  const reversed = (p: number[]) => {
    const q: number[] = [];
    for (let k = p.length - 2; k >= 0; k -= 2) q.push(p[k]!, p[k + 1]!);
    return q;
  };
  const dry = (ax: number, ay: number, bx: number, by: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 20);
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / Math.max(1, n);
      const y = ay + ((by - ay) * k) / Math.max(1, n);
      if (input.ground.water(x, y)) return false;
      for (const rv of input.rivers)
        for (let j = 0; j + 3 < rv.points.length; j += 2)
          if (
            segDist(x, y, rv.points[j]!, rv.points[j + 1]!, rv.points[j + 2]!, rv.points[j + 3]!)
              .d <
            rv.halfWidth + 60
          )
            return false;
    }
    return true;
  };
  for (const road of roads)
    for (const p of [road.points, reversed(road.points)]) {
      if (p.length < 4) continue;
      // The last crossing of the ring's radius going out.
      let at = -1;
      for (let k = 0; k + 3 < p.length; k += 2)
        if (Math.hypot(p[k]!, p[k + 1]!) < ring && Math.hypot(p[k + 2]!, p[k + 3]!) >= ring) at = k;
      if (at < 0) continue;
      const r0 = Math.hypot(p[at]!, p[at + 1]!);
      const r1 = Math.hypot(p[at + 2]!, p[at + 3]!);
      const t = (ring - r0) / Math.max(1e-6, r1 - r0);
      const gx = p[at]! + (p[at + 2]! - p[at]!) * t;
      const gy = p[at + 1]! + (p[at + 3]! - p[at + 1]!) * t;
      // `back` m on along the road, straight on past its end.
      let left = gate.back;
      let x = gx;
      let y = gy;
      for (let k = at; ; k += 2) {
        const nx = p[k + 2]!;
        const ny = p[k + 3]!;
        const L = Math.hypot(nx - x, ny - y);
        const last = k + 5 >= p.length;
        if (L >= left || last) {
          const ux = (nx - p[k]!) / (Math.hypot(nx - p[k]!, ny - p[k + 1]!) || 1);
          const uy = (ny - p[k + 1]!) / (Math.hypot(nx - p[k]!, ny - p[k + 1]!) || 1);
          x += ux * left;
          y += uy * left;
          break;
        }
        left -= L;
        x = nx;
        y = ny;
      }
      // Nor standing against a landmark (an arena by the road).
      const open = plan.landmarks.every((l) => Math.hypot(l.x - x, l.y - y) > l.size + 40);
      if (dry(gx, gy, x, y) && open) return pose(gx, gy, x, y);
    }
  // No road enters the ring: its radial street does, from where the main road comes nearest;
  // the gate on the ring's radius toward that point, the eye `back` m farther out.
  let best: [number, number] | null = null;
  for (const road of roads)
    for (let k = 0; k + 3 < road.points.length; k += 2) {
      const p = road.points;
      const s = segDist(0, 0, p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!);
      const q: [number, number] = [
        p[k]! + (p[k + 2]! - p[k]!) * s.t,
        p[k + 1]! + (p[k + 3]! - p[k + 1]!) * s.t,
      ];
      if (!best || Math.hypot(...q) < Math.hypot(...best)) best = q;
    }
  // No road at all: toward the farthest point of the plan's major streets, where a radial
  // street runs out to a gate without a road (D-140).
  if (!best)
    for (const st of plan.streets) {
      if (st.kind !== StreetKind.Major) continue;
      for (let k = 0; k + 1 < st.points.length; k += 2) {
        const q: [number, number] = [st.points[k]!, st.points[k + 1]!];
        if (!best || Math.hypot(...q) > Math.hypot(...best)) best = q;
      }
    }
  if (!best) return null;
  const d = Math.hypot(...best) || 1;
  const [ux, uy] = [best[0] / d, best[1] / d];
  return pose(ux * ring, uy * ring, ux * (ring + gate.back), uy * (ring + gate.back));

  function pose(gx: number, gy: number, x: number, y: number) {
    const [ax, ay] = gate.aim === 'gate' ? [gx, gy] : [0, 0];
    const frame = new SettlementFrame(input.center, radius);
    return {
      point: new Vec3d(...frame.toSphere(x, y)),
      facing: Math.atan2(ax - x, ay - y),
      gate: [gx, gy] as [number, number],
    };
  }
}

/** What one more frame draws, by the size of the picture it draws into: COUNTS=1. */
function frameCounts(renderer: WebGPURenderer, frame: () => void): string {
  const { info } = renderer;
  const passes = new Map<string, [number, number]>();
  const was = renderer.render.bind(renderer);
  const { autoReset } = info;
  info.autoReset = false;
  info.reset();
  let inner = [0, 0] as [number, number];
  renderer.render = ((...a: Parameters<typeof was>) => {
    const t = renderer.getRenderTarget();
    const key = t ? `${t.texture?.name || 'target'} ${t.width}x${t.height}` : 'canvas';
    const outer = inner;
    inner = [0, 0];
    const [d, n] = [info.render.drawCalls, info.render.triangles];
    was(...a);
    const all = [info.render.drawCalls - d, info.render.triangles - n] as const;
    const sum = passes.get(key) ?? [0, 0];
    passes.set(key, [sum[0] + all[0] - inner[0], sum[1] + all[1] - inner[1]]);
    inner = [outer[0] + all[0], outer[1] + all[1]];
  }) as typeof renderer.render;
  frame();
  renderer.render = was;
  info.autoReset = autoReset;
  return (
    `  counts: ${info.render.drawCalls} draws, ${info.render.triangles} triangles; ` +
    [...passes].map(([k, [d, n]]) => `${k}: ${d} / ${n}`).join('; ')
  );
}

/** Draw statistics for PERF lines: visible meshes and triangles per scene group, and layer counts. */
function drawStats(scene: WorldScene): string {
  const names = new Map<unknown, string>([
    [scene.terrain.group, 'terrain'],
    [scene.forest.group, 'trees'],
    [scene.structures.group, 'buildings'],
    [scene.cities.group, 'cities'],
    [scene.fieldBoundaries.group, 'boundaries'],
    [scene.clouds.group, 'clouds'],
    [scene.globe.group, 'grid'],
  ]);
  const groups = scene.scene.children
    .map((g) => {
      let n = 0;
      let tris = 0;
      g.traverseVisible((o) => {
        const m = o as unknown as {
          isMesh?: boolean;
          geometry?: {
            index?: { count: number } | null;
            instanceCount?: number;
            attributes: Record<string, { count: number; isInstancedBufferAttribute?: boolean }>;
          };
        };
        if (!m.isMesh || !m.geometry) return;
        n++;
        const g = m.geometry;
        // Indexed or not; instanced geometry draws its instance attributes' count
        // unless instanceCount limits it (three's default is Infinity).
        const vertices = g.index?.count ?? g.attributes.position?.count ?? 0;
        let instances = 1;
        for (const a of Object.values(g.attributes))
          if (a.isInstancedBufferAttribute) instances = a.count;
        if (Number.isFinite(g.instanceCount)) instances = Math.min(instances, g.instanceCount!);
        tris += (vertices / 3) * instances;
      });
      return n ? `${names.get(g) ?? g.type} ${n} draws ${(tris / 1e6).toFixed(2)} M tris` : '';
    })
    .filter(Boolean)
    .join(', ');
  return `${groups}; deepest L${scene.terrain.stats.deepest}, ${scene.forest.stats.instances} trees (${(scene.forest.stats.triangles / 1e6).toFixed(2)} M tris), ${scene.forest.stats.impostors} impostors, ${scene.terrain.stats.shells} canopy shells, ${scene.structures.stats.instances} buildings; cities: ${scene.cities.stats.plans} plans, ${scene.cities.stats.chunks} chunks, ${(scene.cities.stats.triangles / 1e6).toFixed(3)} M tris, ${scene.cities.stats.draws} draws; grown ${scene.grown.stats.draws} draws (near, mid, far, paving, plants' cells, parts, plants, far trees: ${scene.grown.stats.drawsBy.join(' ')}), ${(scene.grown.stats.triangles / 1e6).toFixed(3)} M tris (${scene.grown.stats.byLevel.map((n) => Math.round(n / 1000)).join(' ')} k), shadow ${scene.grown.stats.shadowDraws} draws ${(scene.grown.stats.shadowTriangles / 1e6).toFixed(3)} M`;
}

/** BUDGET=device draws under the device profile (WP-2.153). */
const BUDGET = process.env.BUDGET === 'device' ? DEVICE_PROFILE : GROUND_PROFILE;
const env = (k: string, d: string) => process.env[k] ?? d;
// The retaining walls over the mouths (WP-2.134, off by default, D-745): RETAINING_WALLS=1 builds them.
RETAIN.enabled = process.env.RETAINING_WALLS === '1';

const timeout = Number(process.env.LIMIT ?? 600) * 1000;

it('renders preview views', { timeout }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = Number(env('SEED', '1983'));
  const tres = Number(env('TRES', String(COARSE_RESOLUTION)));
  const gres = Number(env('GRES', String(DEFAULT_GLOBAL_RESOLUTION)));
  const study = env('VIEWS', '').split(',').includes('study');
  const width = Number(env('W', study ? '448' : '1024'));
  const height = Number(env('H', study ? '252' : '576'));
  const exaggeration = Number(env('EX', '1'));
  const wanted = env('VIEWS', '');
  const map = env('SCENE', 'world') === 'map';
  const studyElevations = env('STUDY_ELEVATIONS', STUDY_ELEVATIONS.join(','))
    .split(',')
    .map(Number);
  const studyWeather = env('STUDY_WEATHER', STUDY_WEATHER.join(',')).split(',') as WeatherPreset[];
  const views = [
    ...(map ? MAP_PREVIEW_VIEWS : PREVIEW_VIEWS).filter(
      (v) =>
        !wanted ||
        wanted.split(',').includes(v.name) ||
        (wanted.split(',').includes('checks') && v.check !== undefined) ||
        (wanted.split(',').includes('stand') && v.stand !== undefined) ||
        (wanted.split(',').includes('painterly') && v.name.startsWith('pw-')) ||
        (wanted.split(',').includes('grassfix') && v.name.startsWith('gf-')) ||
        (wanted.split(',').includes('water') && v.name.startsWith('wb-')) ||
        (wanted.split(',').includes('ridges') && v.name.startsWith('ridges-')),
    ),
    ...(study && !map ? studyViews(studyElevations, studyWeather) : []),
    // VIEWS=lowlands: the kinds of lowland of WP-2.41 (tools/lowlands.preview.ts lays them out
    // in LOWLANDS, default tools/out/wp241/lowland-views.json): each from walking height (1.7 m
    // over the displayed ground of the kernel drawn) and from 2 km over its level-6 ground,
    // 4.5 km back, looking at the window's center, in the afternoon under a fair sky.
    ...(!map && wanted.split(',').includes('lowlands') ? lowlandViews(env('SEED', '1983')) : []),
    // VIEWS=rocks: WP-2.42's granite ridge and sandstone cliff (tools/rocks.preview.ts lays them
    // out in ROCKS, default tools/out/wp242/rock-views.json), shot as the lowland views are.
    ...(!map && wanted.split(',').includes('rocks')
      ? lowlandViews(env('SEED', '1983'), 'rock')
      : []),
    // VIEWS=treeviews: WP-2.46's tree subjects (tools/treeViews.preview.ts lays them out in
    // TREES, default tools/out/wp246/tree-views.json), at walking height and from 300 m.
    ...(!map && wanted.split(',').includes('treeviews')
      ? lowlandViews(env('SEED', '1983'), 'tree')
      : []),
    // VIEWS=snowline: WP-2.80's snow line and tree line (tools/snowlineViews.preview.ts lays
    // them out in SNOWLINES, default tools/out/wp280/snowline-views.json).
    ...(!map && wanted.split(',').includes('snowline') ? snowlineViews(env('SEED', '1983')) : []),
    // VIEWS=walkstart (the WP-2.79 follow-up, D-388): the benchmark walk's first key, toward the
    // forest (south) at noon in clear air, as the walk's first frame sees it.
    ...(!map && wanted.split(',').includes('walkstart')
      ? (() => {
          const walk = JSON.parse(
            readFileSync(join(import.meta.dirname, 'bench', 'paths', 'walk.json'), 'utf8'),
          ) as { keys: { lat: number; lon: number; height: number; pitch: number }[] };
          const k = walk.keys[0]!;
          const pose = {
            lat: k.lat,
            lon: k.lon,
            heading: Math.PI,
            pitch: k.pitch,
            height: k.height,
          };
          const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
          const view: PreviewView = {
            name: 'walkstart',
            ...base,
            weather: 'clear',
            localTime: 12,
            pose,
          };
          return [view];
        })()
      : []),
    // VIEWS=geology: the geology stations WP-2.69 changes (D-389; tools/geologyStations.preview.ts).
    ...(!map && wanted.split(',').includes('geology') ? geologyViews(env('SEED', '1983')) : []),
    // VIEWS=saga: the painted saga's benchmark stills (WP-2.49, P-037; tools/saga.preview.ts
    // lays them out in tools/bench/saga.json).
    ...(!map && wanted.split(',').includes('saga') ? sagaViews(env('SEED', '1983')) : []),
    // VIEWS=bridge (WP-2.55a): a bridge of the aligned roads (ALIGNMENTS; BRIDGE=n, default the
    // longest) from BRIDGE_BACK m to its side (60,180), at 11:00 and with the sun 8° up.
    ...(!map && wanted.split(',').includes('bridge')
      ? env('BRIDGE_BACK', '60,180')
          .split(',')
          .flatMap((b): PreviewView[] => {
            const base = { dLat: 0, dLon: 0, altitude: 0, tilt: 0, heading: 0, detail: true };
            const bridge = {
              index: process.env.BRIDGE ? Number(process.env.BRIDGE) : null,
              back: Number(b),
            };
            return [
              { name: `bridge-${b}`, ...base, weather: 'clear', localTime: 11, bridge },
              {
                name: `bridge-${b}-low`,
                ...base,
                weather: 'clear',
                sunElevation: 8 * DEG,
                sunSide: true,
                sunSideAngle: 60 * DEG,
                bridge,
              },
            ];
          })
      : []),
    // VIEWS=forestviews: WP-2.50's distant forest scenes (tools/forestViews.preview.ts lays them
    // out in FORESTS, default tools/out/wp250/forest-views.json): a forest floor, a forest edge
    // and a hilltop vista, at 11:00 in clear air and with the sun 8° up ahead and to the side
    // (`-low`: the canopy's rim light and translucency).
    ...(!map && wanted.split(',').includes('forestviews') ? forestViews(env('SEED', '1983')) : []),
    // VIEWS=valley: WP-2.108's mountain-forest valley scenes (tools/valleyViews.preview.ts
    // lays them out in VALLEYS, default tools/out/wp2108/valley-views.json): the wooded
    // floor, the wall above it and the range from on high, at 11:00 in clear air and with
    // the sun 8° up to the side (`-low`).
    ...(!map && wanted.split(',').includes('valley') ? valleyViews(env('SEED', '1983')) : []),
    // VIEWS=peaktrails: the trails up the peaks near TRAILS (WP-2.124a; TRAILS_DRAWN=0 without them).
    ...(wanted.split(',').includes('peaktrails') ? peakTrailViews(env('SEED', '1983'), map) : []),
    // VIEWS=riparian: WP-2.109's dry-country river (tools/riparianGroves.preview.ts lays it
    // out in RIPARIANS, default tools/out/wp2109/riparian-views.json): from the bank at
    // walking height and from 2 km, at 11:00 in clear air at its hemisphere's summer.
    ...(!map && wanted.split(',').includes('riparian') ? riparianViews(env('SEED', '1983')) : []),
    // VIEWS=biomeshots: the biome reference shots of docs/art-references (BIOME_SHOTS).
    ...(!map && wanted.split(',').includes('biomeshots')
      ? biomeShotViews(env('SEED', '1983'))
      : []),
    ...(!map && wanted.split(',').includes('finerelief')
      ? fineReliefViews(env('SEED', '1983'))
      : []),
    // VIEWS=portal: the nth tunnel portals (PORTAL=n or a list, default 0) from the road, as
    // the app's Places jump frames them; it needs ALIGNMENTS.
    ...(!map && wanted.split(',').includes('portal') && process.env.PORTAL_DIST
      ? env('PORTAL', '0')
          .split(',')
          .flatMap((n) =>
            env('PORTAL_DIST', '')
              .split(',')
              .map((d): PreviewView => ({
                name: `portal${Number(n)}-${Number(d)}m`,
                dLat: 0,
                dLon: 0,
                altitude: 0,
                tilt: 0,
                heading: 0,
                localTime: Number(env('PORTAL_TIME', '14')),
                opening: { kind: 'portal', index: Number(n), dist: Number(d) },
                detail: true,
              })),
          )
      : []),
    // VIEWS=cam: the app's copied view (CAM, as `cam=`), at noon and under a low sun (WP-2.93).
    ...(!map && wanted.split(',').includes('cam') ? camViews() : []),
    // VIEWS=berms: the berms' review views (WP-2.103; BERM_VIEWS, BERM_ONLY).
    ...(!map && wanted.split(',').includes('berms') ? bermViews(String(seed)) : []),
    // VIEWS=seams: the edits' screenshot set (WP-2.91).
    ...(!map && wanted.split(',').includes('seams') ? seamViews(String(seed)) : []),
    // VIEWS=deform: layer 0's records over a real tile (WP-2.101b; DEFORM, DEFORM_AT).
    ...(!map && wanted.split(',').includes('deform') ? deformViews() : []),
    // VIEWS=joins: the mouths' joins with the ground (WP-2.97a).
    ...(!map && wanted.split(',').includes('joins') ? joinViews() : []),
    // VIEWS=sites: WP-2.35a's sample openings, each from SITE_DIST m.
    ...(!map && wanted.split(',').includes('sites')
      ? (['slope', 'shaft'] as const).flatMap((kind) =>
          env('SITE_DIST', '30,300,3000')
            .split(',')
            .map((d): PreviewView => ({
              name: `${kind}-${Number(d)}m`,
              dLat: 0,
              dLon: 0,
              altitude: 0,
              tilt: 0,
              heading: 0,
              localTime: Number(env('PORTAL_TIME', '14')),
              opening: { kind, index: 0, dist: Number(d) },
              detail: true,
            })),
        )
      : []),
    ...(!map && wanted.split(',').includes('bore')
      ? (
          [
            ['bore-entry', { at: 'entry', back: 7 }],
            ['bore-mid', { at: 'mid' }],
            ['bore-mid-far', { at: 'mid', zoom: 25 / WALKER_RIG.groundDistance }],
            ['bore-mid-orbit', { at: 'mid', zoom: 2, yaw: 1.1, pitch: 0.45 }],
          ] as const
        ).map(([name, bore]): PreviewView => ({
          name,
          dLat: 0,
          dLon: 0,
          altitude: 0,
          tilt: 0,
          heading: 0,
          localTime: Number(env('BORE_TIME', '14')),
          stand: 'chase',
          bore,
          detail: true,
        }))
      : []),
    // VIEWS=walkin: the walker walking into the tunnel from its cutting (WP-2.36a), WALKIN m
    // inside the entry face (negative: in the cutting), facing in; and at 60 m facing back out,
    // or at the depths of WALKIN_OUT (D-424: how a mouth reads from within).
    ...(!map && wanted.split(',').includes('walkin')
      ? [
          ...env('WALKIN', '-7,3,15,40,100,200')
            .split(',')
            .map(Number)
            .map((d) => [`walkin${d < 0 ? 'm' : ''}${Math.abs(d)}`, { inside: d }] as const),
          ['walkin60-out', { inside: 60, out: true }] as const,
          ...env('WALKIN_OUT', '')
            .split(',')
            .filter((d) => d !== '')
            .map(Number)
            .map(
              (d) =>
                [`walkin${d < 0 ? 'm' : ''}${Math.abs(d)}-out`, { inside: d, out: true }] as const,
            ),
        ].map(([name, b]): PreviewView => ({
          name,
          dLat: 0,
          dLon: 0,
          altitude: 0,
          tilt: 0,
          heading: 0,
          localTime: Number(env('BORE_TIME', '14')),
          stand: 'chase',
          bore: { at: 'entry', ...b },
          detail: true,
        }))
      : []),
    // VIEWS=places (WP-2.85): places of the Places list from their views, as the app jumps.
    ...(!map && wanted.split(',').includes('places')
      ? env('PLACES', 'summit:0,cuesta:0,hogback:0,mesa:0,butte:0')
          .split(',')
          .flatMap((e): PreviewView[] => {
            const [k, nText] = e.split(':');
            const kind = k as PlaceKind;
            const counts = nText === 'all' ? 8 : 1;
            return Array.from({ length: counts }, (_, q) =>
              nText === 'all' ? q : Number(nText ?? 0),
            ).flatMap((index) =>
              [false, ...(process.env.PLACE_WALK === '1' ? [true] : [])].map(
                (walk): PreviewView => ({
                  name: `place-${kind}${index}${walk ? '-walk' : ''}`,
                  dLat: 0,
                  dLon: 0,
                  altitude: 0,
                  tilt: 0,
                  heading: 0,
                  localTime: Number(env('PLACE_TIME', '11')),
                  weather: 'clear',
                  place: { kind, index, walk },
                  detail: true,
                }),
              ),
            );
          })
      : []),
    ...(!map && wanted.split(',').includes('portal') && !process.env.PORTAL_DIST
      ? env('PORTAL', '0')
          .split(',')
          .map((n): PreviewView => ({
            name: `portal${Number(n)}`,
            dLat: 0,
            dLon: 0,
            altitude: 0,
            tilt: 0,
            heading: 0,
            localTime: Number(env('PORTAL_TIME', '14')),
            portal: Number(n),
            detail: true,
          }))
      : []),
  ];
  // AT_HOUR=23: every view at that hour instead of its own.
  if (process.env.AT_HOUR)
    for (const v of views) {
      v.localTime = Number(process.env.AT_HOUR);
      delete v.sunElevation;
    }
  /** The sky study's tiles as they render, for its sheet. */
  const studyTiles: (Uint8Array | null)[][] = studyElevations.map(() =>
    new Array<Uint8Array | null>(studyWeather.length * STUDY_FACES.length).fill(null),
  );

  // The coarse pass first: the graph the scene draws its roads and settlements from.
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const { world, global } = await previewWorld(gpu, params, tres, gres, built.graph);
  // The named relief on the final world, as the app finds it (WP-2.87); the peaks' tops are read
  // from the tiles where a view needs them (the map, the places).
  finalReliefOf(built.graph, global, params, previewGiven);
  // TRAILS=place: the trails up the peaks near a settlement (its name, or lat,lon), and the roads
  // round it where ALIGNMENTS names none (tools/trailsNear.ts, WP-2.124a).
  const near = process.env.TRAILS ? await trailsAt(String(seed), process.env.TRAILS) : null;
  const trails = near && process.env.TRAILS_DRAWN !== '0' ? near.trails.filter(trailDrawn) : [];
  // ALIGNMENTS=path: roads along a record from tools/alignment.preview.ts (SAVE),
  // with their corridors cut into the terrain.
  const record = process.env.ALIGNMENTS
    ? (deserialize(readFileSync(process.env.ALIGNMENTS)) as Alignments)
    : (near?.alignments ?? null);
  const late = process.env.LATE_PATHS && record ? latePaths(record, built.graph) : null;
  // The tracks (WP-2.191a) are more than the view's tables hold: those near the views alone.
  const tracks = record && !late && !map ? tracksNear(record, built.graph, views) : null;
  const alignments = late?.roads ?? (record && !map ? withoutTracks(record) : record);
  const rivers = process.env.WATER === '0' ? 0 : WATER_VERSION;
  if (alignments && (alignments.water ?? 0) !== rivers)
    throw new Error(
      `ALIGNMENTS crosses the rivers of water version ${alignments.water ?? 0}, and this draws ${rivers}: align again (tools/alignment.preview.ts)`,
    );
  const infra = new InfraScene(
    built.graph,
    params.radius,
    alignments,
    undefined,
    process.env.EARTHEN !== '0' ? earthenSettlements(built.graph, built.world.maps) : undefined,
  );
  infra.addWalks(trails);
  if (tracks) infra.addWalks([], tracks);
  if (late) infra.pathRoom = roomForPaths(15_000 * KM);

  if (map) {
    await renderMap(gpu, {
      world,
      global,
      built,
      params,
      seed,
      width,
      height,
      views,
      alignments,
      late,
      trails,
    });
    return;
  }
  // TUNING='{"erosion":0}' overrides numbers of the cloud's light and TUNING_AIR='{"strata":4}'
  // numbers of the look of fog, dust and rain, as in tools/clouds.preview.ts: before the
  // volumetric shaders are built.
  if (process.env.TUNING) Object.assign(CLOUD_LIGHT, JSON.parse(process.env.TUNING));
  if (process.env.TUNING_AIR) Object.assign(AIR_LOOK, JSON.parse(process.env.TUNING_AIR));
  // The app antialiases with four samples (`antialias: true`); the previews draw one unless asked.
  const head = await headlessRenderer(gpu.device, width, height, Number(process.env.MSAA ?? 0));
  // BESIDE=1 compiles the drawing pipelines beside the frames, as the app does on a laptop.
  // three waits for a frame of the browser's while it compiles a kernel.
  (globalThis as Record<string, unknown>).requestAnimationFrame ??= (f: () => void) =>
    setTimeout(f, 0);
  const beside = process.env.BESIDE === '1' ? DrawingPipelines.on(head.renderer) : null;
  // The painterly study (WP-2.49): TREATMENTS=off,g1,g1d,g2,mix renders each view once per
  // treatment of the grass, as render-<seed>-<view>-<treatment>.png (the objects' treatments
  // went with the ink hull, WP-2.55b, D-381). The grass carpet is the mix by default
  // (D-332); GRASS=off|g1|g1d|g2|mix picks another, GRASS_TIPS=n its tip contrast (default
  // TIP_CONTRAST, 0 the study's), and a treatment's part `tips<n>` (mix+tips0) the same per shot.
  const treatments = env('TREATMENTS', '')
    .split(',')
    .filter(Boolean)
    .map((t) => {
      // A treatment of the grass, a switch's shot, or several joined by '+' (soft0+mix); or the
      // painted saga's prototypes (WP-2.49): `today`, `air`, `glow`, `saga` (both).
      for (const part of t.split('+'))
        if (
          !GRASS_MODES.includes(part as GrassMode) &&
          !/^tips\d+(\.\d+)?$/.test(part) &&
          !SAGA_SHOTS.includes(part) &&
          !LIGHT_SHOTS.includes(part) &&
          part !== 'veg0' &&
          part !== 'veg1' &&
          part !== 'cover0' &&
          part !== 'cover1' &&
          part !== 'water0' &&
          part !== 'water1' &&
          part !== 'shadow0' &&
          part !== 'shadow1' &&
          part !== 'obj0' &&
          part !== 'obj1' &&
          part !== 'soft0' &&
          part !== 'soft1' &&
          part !== 'floor0' &&
          part !== 'floor1'
        )
          throw new RangeError(
            `TREATMENTS: ${part} is none of ${GRASS_MODES}, tips<n>, ${SAGA_SHOTS}, ${LIGHT_SHOTS}, veg0/1, cover0/1, water0/1, shadow0/1, obj0/1, soft0/1, floor0/1`,
          );
      return t;
    });
  // The painted saga's prototypes build their shaders with the scene (TRY or TREATMENTS).
  prepareTrials(process.env.TRY);
  enableSagaStudy(treatments.join(','));
  const scene = new WorldScene(head.renderer, {
    radius: params.radius,
    grid: new CubeGrid(tres),
    input: false,
    profile: BUDGET,
  });
  scene.resize(width, height);
  // The grown trees, as in the app; TREES=simple without them; a .glb or `standins`: treeKitFile.ts.
  // UNDERGROWTH=0 keeps the floor's own saplings and bushes under them (WP-2.159).
  if (process.env.UNDERGROWTH === '0') scene.forest.onGrow = null;
  const trees = process.env.TREES?.endsWith('.json') ? 'grown' : (process.env.TREES ?? 'grown');
  if (trees !== 'simple') scene.forest.grow(Promise.resolve(readTrees(trees)), head.renderer);
  // WATER_SURFACE=1 as the app's ?waterSurface=1; WATER_TIDE as a share of half the range. Without
  // the surface it moves the painted sea, as a phone draws it.
  const waterSurface =
    process.env.WATER_SURFACE === '1' ? attachWaterSurface(scene, { budgetMs: Infinity }) : null;
  const waterTides = process.env.WATER_TIDE?.split(',').map(Number) ?? [];
  if (waterSurface && waterTides.length > 0) waterSurface.tide = waterTides[0]!;
  // WATER_WIND=<m/s>[,<degrees it blows toward>] ripples the water by another wind than the weather's;
  // WATER_RAIN=0..1 rings it by another rain, without the drops in the air (RAIN has both).
  const waterWind = process.env.WATER_WIND?.split(',').map(Number) ?? null;
  if (waterSurface && process.env.WATER_RAIN) waterSurface.rain = Number(process.env.WATER_RAIN);
  // WATER_OFF=waves,ripples,rings,mirror leaves parts of the water's look out.
  for (const part of env('WATER_OFF', '').split(',').filter(Boolean))
    if (waterSurface) waterSurface.strengths[part as keyof WaterSurface['strengths']].value = 0;
  // WATER_FILM: `from` and `to` pick some of the film's frames, to render it in parts.
  const waterFilm = waterSurface ? (process.env.WATER_FILM?.split(',').map(Number) ?? null) : null;
  /** The surface's clock (ms), 0 but in a film, and the eye it was last drawn from. */
  let waterClock = 0;
  const waterEye = new Vec3d();
  // WATER_MIST=1 draws the waterfalls' mist (docs/water/waterfall-mist.md), as the app's
  // ?waterMist=1, at MIST_TIME seconds of its clock (default 40) in every frame.
  const waterMist = process.env.WATER_MIST === '1' ? attachWaterfallMist(scene) : null;
  if (waterMist) waterMist.clock = Number(process.env.MIST_TIME ?? 40);
  // WP-2.110a (P-046, Section 1): DEPTHPASS=1 writes each still's depth and sky mask beside
  // it — the art loop's measurement — the same frame drawn once more by tools/artloop/depth.ts
  // with every material's color replaced by its packed view depth.
  const depthPass = process.env.DEPTHPASS
    ? makeDepthPass(
        head.renderer,
        scene.scene,
        scene.camera,
        () => head.readRgb(),
        () => gpu.finish(),
      )
    : null;
  if (process.env.GRASS) {
    if (!GRASS_MODES.includes(process.env.GRASS as GrassMode))
      throw new RangeError(`GRASS must be one of ${GRASS_MODES.join(', ')}`);
    scene.grass.mode = process.env.GRASS as GrassMode;
  }
  const grassTips0 = Number(env('GRASS_TIPS', String(TIP_CONTRAST)));
  scene.grass.contrast.value = grassTips0;
  // POST=0 draws directly, without the post-processing pipeline; BLOOM=0, GRAIN=0 (grain and
  // dither) and GRADE_TOD=0 (time-of-day grade) leave single stages out. VOLTEST=1 puts a
  // test height fog through the volumetric path (VOLSCALE sets its resolution, default 1/3;
  // VOLDENSITY its extinction at sea level, 1/m).
  scene.postEnabled = process.env.POST !== '0';
  if (scene.pipeline) {
    const pipeline = scene.pipeline;
    pipeline.bloom = process.env.BLOOM !== '0';
    pipeline.grain = pipeline.dither = process.env.GRAIN !== '0';
    pipeline.grading = process.env.GRADE_TOD !== '0';
    // OCCLUSION=0 leaves out the occlusion near the eye, OCCLUSION=m sets how far it reaches.
    if (process.env.OCCLUSION) pipeline.occlusion.range = Number(process.env.OCCLUSION);
    // The volumetric clouds, fog, dust and rain shafts: QUALITY=low|medium|high
    // sets their steps and resolution, VOL=0 leaves them out (the cloud shell shows instead),
    // CIRRUS=x sets the amount of cirrus (0..1), CLOUDS_3D=0 and AIR=0 leave out the clouds
    // or the fog, dust and rain shafts alone.
    // The picture kept is drawn at the quality asked for: no frame at the lower one to warm it up.
    scene.volumetrics.skipWarmUp();
    if (process.env.QUALITY) scene.volumetrics.quality = process.env.QUALITY as VolumetricQuality;
    if (process.env.VOL === '0') pipeline.volumetricsEnabled = false;
    if (process.env.CLOUDS_3D === '0') scene.volumetrics.cloudsEnabled = false;
    if (process.env.AIR === '0') scene.volumetrics.airEnabled = false;
    if (process.env.VOLSCALE) pipeline.volumetricScale = Number(process.env.VOLSCALE);
    if (process.env.VOLTEST === '1') {
      pipeline.volumetrics = heightFogTestSource({
        eye: scene.lighting.eye,
        radius: params.radius,
        density: process.env.VOLDENSITY ? Number(process.env.VOLDENSITY) : undefined,
      });
    }
  }
  scene.globe.setWorld(world);
  scene.climate.setWorld(world);
  // The valley floor, as the app sets it once the global pass is done.
  scene.climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
  scene.globe.setExaggeration(exaggeration);
  scene.terrain.setExaggeration(exaggeration);
  scene.builds.budgetMs = 10_000;
  // PAGES=0 builds every terrain mesh on the CPU from read-back tiles, as before WP-2.12c.
  scene.terrain.usePages = process.env.PAGES !== '0';
  // A still waits for every tile: no need to spread the streams over its frames.
  scene.terrain.streamBudget = Infinity;
  // CDLOD=0: a mesh per tile, with skirts, as before WP-2.13c.
  scene.terrain.useCut = process.env.CDLOD !== '0';
  // DETAIL=0: the finest levels and the tiles with edits built on the CPU, as before WP-2.14b.
  scene.terrain.useDetailKernel = process.env.DETAIL !== '0';
  // DETAIL_LEVEL=12: the render detail's octaves down to the finest level's (D-175; 9 by default).
  if (process.env.DETAIL_LEVEL) RENDER_DETAIL.finestLevel = Number(process.env.DETAIL_LEVEL);
  // NODE_ERROR=k: the share of a node's error from its data the selection counts (D-144).
  if (process.env.NODE_ERROR) scene.terrain.lod.dataErrorScale = Number(process.env.NODE_ERROR);
  // SSE=px: the selection's error threshold (2), so a small image draws a large one's levels.
  if (process.env.SSE) scene.terrain.lod.sseThreshold = Number(process.env.SSE);
  // MAX_LEVEL=6: the selection's deepest level (12 since WP-2.14c), as in the benchmark.
  if (process.env.MAX_LEVEL) scene.terrain.lod.maxLevel = Number(process.env.MAX_LEVEL);
  // CUT_BOXES=1: every cutting box before a portal opens with its plug, as before WP-2.97a.
  scene.terrain.cuttingBoxesAlways = process.env.CUT_BOXES === '1';
  // MOUTH_BACKS=0: the tiles with openings single-sided, as before WP-2.97a.
  scene.terrain.mouthBacks = process.env.MOUTH_BACKS !== '0';
  if (process.env.SINGLE_SIDED === '0') scene.terrain.singleSided = false;
  if (process.env.HOLES === '0') scene.terrain.mouthHoles = false;
  // SYNTH='{"gullies":0}': numbers of the tile kernel's tuning (TILE_SYNTH_TUNING), before the
  // scene's synthesizer is made (WP-2.40's diagnosis switches its components off one by one).
  if (process.env.SYNTH) Object.assign(TILE_SYNTH_TUNING, JSON.parse(process.env.SYNTH));
  scene.terrain.budgetMiB = BUDGET.budgets.tileMemoryMiB; // the app's (GUI → Tile memory)
  // WATER=0: the rivers of before the water plan, as ?water=0 in the app.
  const wonders = sitedWonders(
    built.graph,
    params.radius,
    globalMapSampler(global.height, global.n),
    wonderWet(global),
  );
  for (const w of wonders)
    console.log(
      `wonder ${w.feature}: sited ${(w.moved / 1000).toFixed(0)} km from its anchor, on ${w.base.toFixed(0)} m, ground ±${w.uneven.toFixed(0)} m`,
    );
  const makeSynth = (index: RiverIndex, water: 'planned' | undefined) =>
    new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      valleyFloor: global.finish.display.valleyFloor,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      water,
      // The chosen wonders shaped in the tiles, as in the app, and the settlements' folds.
      wonders: tileWonders(wonders),
      settlements: tileSettlements(built.graph.settlements),
      // TILE_TUNING='{"floodplainMinWidth":1e9}' overrides tile-synthesis tuning; generator10 and
      // generator11 draw those generators' tiles (tools/tileTuning.ts).
      tuning: tileTuningFromEnv(),
    });
  const planned = await riverTerrain(global, params, makeSynth, {
    planned: process.env.WATER !== '0',
    settlements: tileSettlements(built.graph.settlements),
    ...keptGround(params.seed, global.n),
  });
  const { index: riverIndex, synth } = planned;
  // The mesa countries (WP-2.155); BIG_FORMS=0 leaves them out.
  await raiseForms({ params, global, graph: built.graph, ...planned });
  // The Places list's summit and landforms (VIEWS=places, WP-2.85), as the app finds them.
  let placesCache: Place[] | null = null;
  const placesList = async (): Promise<Place[]> => {
    if (placesCache) return placesCache;
    const t0 = performance.now();
    await peaksOnTiles(built.graph, synth, params.radius);
    const found = namedSummit(built.graph, global.height, global.n, params.radius);
    const summit = found ? await summitOnTiles(synth, found, params.radius) : null;
    const found2 = global.geology
      ? findLandformSites({
          radius: params.radius,
          height: global.height,
          n: global.n,
          lakeDepth: global.finish.drainage.lakeDepth,
          basinCell: global.finish.drainage.basinCell,
          forest: global.finish.forest,
          geology: global.geology,
          roads: built.graph.roads,
        })
      : [];
    const landforms = await landformsOnTiles(synth, found2, params.radius);
    placesCache = placeRegistry({
      radius: params.radius,
      seed: params.seed,
      alignments,
      graph: null,
      heightAt: globalMapSampler(global.height, global.n),
      summit,
      landforms,
    });
    console.log(
      `places: the summit and ${landforms.length} of ${found2.length} landforms in ${(performance.now() - t0).toFixed(0)} ms`,
    );
    return placesCache;
  };
  // The finest bake's ground under a direction, bilinear in its level-6 tile (the `ground` poses).
  const bakedGround = async (d: Vec3d): Promise<number> => {
    const key = tileForDirection(d, MAX_BAKED_LEVEL);
    const [tile] = await synth.generate([key]);
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << MAX_BAKED_LEVEL;
    const fx = uv.u * size - key.x * TILE_TEXELS;
    const fy = uv.v * size - key.y * TILE_TEXELS;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const at = (x: number, y: number) =>
      tile!.height[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
    return (
      (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) +
      (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
    );
  };
  const previewCorridors = alignments
    ? alignmentCorridors(
        alignments,
        params.seed,
        process.env.CARVE === '0' ? null : (global.geology ?? null),
        // The organic roads' surface (WP-2.104a): ORGANIC=0, ROAD_UNDULATION, ROAD_CAMBER, ROAD_WIDTH.
        organicSwitchesFromEnv(process.env),
      )
    : [];
  // The terraces (WP-2.64b), planned on the level-6 data tiles; TERRACES=0 plans none.
  TERRACE_PLAN.enabled = process.env.TERRACES !== '0';
  // TERRACE_LOD=0: the flights' tiles at the selection's own error, without their refinement.
  if (process.env.TERRACE_LOD !== undefined) TERRACE_LOD.gain = Number(process.env.TERRACE_LOD);
  const terracePlan = await planWorldTerraces({
    graph: built.graph,
    maps: { ...built.world.maps, resolution: built.world.info.resolution },
    radius: params.radius,
    seed: params.seed,
    synthesize: async (keys) => (await synth.generate(keys)).map(drawnTileOf),
    rivers: riverIndex.segments,
    avoid: terraceAvoid(
      alignments ? mouthTerraform(alignments) : [],
      wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
    ),
  });
  console.log(terraceLine(terracePlan));
  // EDITS=0 leaves the corridors and protected channels out, for comparison.
  const terrainEdits =
    process.env.EDITS === '0'
      ? undefined
      : terrainEditsFor({
          radius: params.radius,
          channels: riverIndex,
          // The roads' banks carved by the ground (WP-2.95a); CARVE=0 keeps the plain runs.
          corridors: previewCorridors,
          // The roads' berms (WP-2.103): off by default (D-721); BERMS=1 or VIEWS=berms draws them.
          berms:
            alignments &&
            (bermsWanted(process.env.BERMS) ||
              (process.env.BERMS !== '0' && wanted.split(',').includes('berms')))
              ? alignmentBerms(
                  alignments,
                  previewCorridors,
                  process.env.CARVE === '0' ? null : (global.geology ?? null),
                ).berms
              : [],
          terraces: terracePlan.flights,
          // MOUTHS=0 leaves the mouths' terraform out, for comparison (WP-2.89).
          mouths: alignments && process.env.MOUTHS !== '0' ? mouthTerraform(alignments) : [],
          // BORES=0 leaves the bores' rock holds out, for comparison (WP-2.89).
          bores:
            alignments && process.env.BORES !== '0'
              ? boreHolds(tunnelRecords(alignments))
              : undefined,
          interiors: alignments
            ? tunnelInteriors(tunnelRecords(alignments), params.radius)
            : undefined,
          // DEFORM (WP-2.101b): layer 0's records round DEFORM_AT.
          ...deformRecords(params.radius),
        });
  // The portals' seams (WP-2.96b), traced by the world's stage on these edits and cached on disk
  // (tools/previewSeams.ts): the mouths' openings cut to them and their linings built from them,
  // as the app does. SEAM_KIT=0 keeps the portal kit and the openings of `TUNNEL.open`.
  let worldSeams: Seam[] = [];
  if (terrainEdits && alignments && process.env.SEAM_KIT !== '0') {
    const records = tunnelRecords(alignments);
    worldSeams = (
      await previewSeams({
        params,
        tectonicN: tres,
        globalN: gres,
        alignments,
        edits: terrainEdits,
        channels: riverIndex,
        synth,
        carved: process.env.CARVE !== '0',
        log: (line) => console.log(line),
      })
    ).seams;
    const holes = seamHoles(records, params.radius, worldSeams);
    terrainEdits.setInteriors(tunnelInteriors(records, params.radius, holes));
    infra.setTunnelHoles(holes);
  }
  // The settle pass's residual (WP-2.94b part 3) round the seams' sites, SETTLE_HALF m (1500)
  // each way, as the app bakes it with ?settle=1; SETTLE=1 only (off by default as in the app,
  // D-580; its repose would lay the carved rock faces back, WP-2.95a, D-588).
  const seamCenters = views
    .filter((v) => v.seam)
    .map((v) => latLonToDirection(v.seam!.site.lat * DEG, v.seam!.site.lon * DEG));
  // The banks' exposure (WP-2.95b, D-589 (c)); EXPOSURE=0 leaves it out, for comparison.
  if (terrainEdits && alignments && process.env.EXPOSURE !== '0')
    infra.setExposure(
      roadExposure(alignments.design.length, terrainEdits.corridors, params.radius),
    );
  if (terrainEdits && alignments && process.env.SETTLE === '1' && seamCenters.length > 0)
    await settleAround(
      synth,
      terrainEdits,
      alignments,
      tunnelMouthSegments(tunnelRecords(alignments), params.radius),
      params,
      globalMapSampler(global.height, global.n),
      seamCenters,
      Number(process.env.SETTLE_HALF ?? 1500),
      (line) => console.log(line),
    );
  scene.terrain.setWorld({
    synth,
    seed: params.seed,
    radius: params.radius,
    reliefScale: params.reliefScale,
    rivers: riverIndex,
    infra,
    edits: terrainEdits,
    anchorGround: globalMapSampler(global.height, global.n),
    // The fine relief by kind of ground (WP-2.145); FINE_RELIEF=0 builds the world without it.
    fineRelief:
      process.env.FINE_RELIEF === '0'
        ? undefined
        : fineReliefOf({
            seed: params.seed,
            radius: params.radius,
            geology: synth.geology,
            maps: built.world.maps,
            mapsN: built.world.info.resolution,
            settlements: built.graph.settlements,
            tunnels: alignments ? tunnelRecords(alignments) : [],
          }),
    // ZONES=0 leaves the zones' palette shift out.
    zoneShift:
      process.env.ZONES !== '0' && global.finish.zones
        ? makeZoneShift(global.finish.zones, global.n)
        : undefined,
    // The open field's furlongs (WP-2.64a); OFF=furlongs leaves them out.
    farmland: farmlandOf(
      built.graph,
      built.world.maps,
      built.world.info.resolution,
      params.radius,
      params.seed,
      infra,
      riverIndex.segments,
    ),
  });
  scene.setInfrastructure(infra);
  // Settlements from their plans; CITIES=0 draws the old town scatter.
  scene.citiesOn = process.env.CITIES !== '0';
  // The kit from the disk: Node does not fetch a file.
  scene.grown.readKit = async (file) => readKitFile(file);
  // EARTHEN=0 leaves the earthen and the raised-timber packs out (WP-2.210, D-1438).
  if (process.env.EARTHEN === '0') scene.cities.earthen = false;
  scene.cities.setWorld({
    graph: built.graph,
    radius: params.radius,
    seed: params.seed,
    height: global.height,
    lake: global.finish.drainage.lakeDepth,
    n: global.n,
    freeboard: (i, keys) => synth.freeboard(keys, synth.highWater(i)),
    highWater: (i) => synth.highWater(i),
    biomeOf: (i) => built.world.maps.biome[built.graph.settlements.cells[i]!] ?? 0,
    moistureOf: (i) => built.world.maps.moisture[built.graph.settlements.cells[i]!] ?? 1,
    forestOf: (i) => forestAt(global, built.graph, i),
    rivers: riverIndex.segments,
    ...(riverIndex instanceof WaterIndex
      ? { brooks: (c, reach) => riverIndex.source.brooks(c, reach, params.radius) }
      : {}),
    recordOf: recordsOf(infra.sites, hamletRecords(infra)),
    roads: infra.roadLines,
  });
  // The bridge kit and the carved tunnels along the alignments.
  if (alignments) scene.bridges.setAlignments(alignments, { road: built.graph.bridges });
  if (tracks) scene.bridges.addPaths(tracks);
  // SITES=<module>: what a host puts on the world (P-079, tools/hostSites.ts). A still waits for
  // what is near, so a site takes one frame.
  scene.sites.budgetMs = 10_000;
  await setHostSites(scene, built.graph.settlements, record ? [record] : []);
  if (alignments) scene.tunnels.setAlignments(alignments, params.seed, worldSeams);
  if (late) scene.addWalks([], late.laid);
  scene.terrainReady = true;
  // OFF and TRY as in the terrain benchmark: layers off, trials on (src/app/bench/benchStats.ts).
  scene.settings.fineScales = parseFineScales(process.env.FINE_SCALE).scales;
  switchOff(scene, process.env.OFF);
  // BLOOM_SPOTS=<json>: places that flower more, as old ruins will (WP-2.160b): a list of
  // { lat, lon (rad), radius (m), strength, sort }.
  if (process.env.BLOOM_SPOTS) {
    const spots = JSON.parse(readFileSync(process.env.BLOOM_SPOTS, 'utf8')) as (Omit<
      BloomSpot,
      'at'
    > & { lat: number; lon: number })[];
    spots.forEach((s, k) =>
      scene.grass.flowers.setSpot(`spot ${k}`, { ...s, at: latLonToDirection(s.lat, s.lon) }),
    );
  }
  // TERRACE_FACES=1: the terraces' draped stone faces (WP-2.64c), off by default (D-772).
  scene.fieldBoundaries.stoneFaces = process.env.TERRACE_FACES === '1';
  switchOn(scene, process.env.TRY);
  // WP-2.80's proofs that every path draws the snow line's shift: SNOWLINE_GAIN scales it
  // (exposure and noise), SNOWLINE_RAISE (m) raises every reader's line by a constant.
  if (process.env.SNOWLINE_GAIN) SNOW_LINE_ON.value = Number(process.env.SNOWLINE_GAIN);
  if (process.env.SNOWLINE_RAISE)
    SNOW_LINE_BIAS.value = Number(process.env.SNOWLINE_RAISE) * LAPSE_RATE;
  // LIGHT=lambert: today's light, before the painted ramp (WP-2.51).
  if (process.env.LIGHT === 'lambert') scene.lighting.painted.value = 0;
  else if (process.env.LIGHT && process.env.LIGHT !== 'painted')
    throw new RangeError(`LIGHT: ${process.env.LIGHT} is neither lambert nor painted`);
  // VEGETATION=off: the trees and the forest floor before WP-2.54a; or the parts on, a list of
  // bark, leaves, light, floor (all on by default).
  if (process.env.VEGETATION !== undefined)
    setForestPaint(scene.terrain.land.forestFloor, parseForestPaint(process.env.VEGETATION));
  // PAINT_COVER=off: the ground cover, bushes and rocks before WP-2.54b; or the parts on, a list
  // of roots, up, bushes, more, rocks, wood (all on by default).
  if (process.env.PAINT_COVER !== undefined)
    setCoverPaint(parseCoverPaint(process.env.PAINT_COVER));
  // PAINT_OBJECTS=off: houses, walls, the settlement kit and bridges flat, as before WP-2.55a.
  if (process.env.PAINT_OBJECTS !== undefined)
    setObjectPaint(parseObjectPaint(process.env.PAINT_OBJECTS));
  if (process.env.GROWTH !== undefined) setTunnelGrowth(process.env.GROWTH !== '0');
  // SOFT_FORMS=off: the objects' flat facets and per-face colors, as before WP-2.55b.
  if (process.env.SOFT_FORMS !== undefined) setSoftForms(parseSoftForms(process.env.SOFT_FORMS));
  // SHADOWS=off: no objects' shadows (WP-2.78, as OFF=shadows); or the kinds that cast, a list
  // of trees, buildings, cover, walker (all by default).
  if (process.env.SHADOWS !== undefined) setObjectShadows(scene.objectShadows, process.env.SHADOWS);
  // Mountain shadows from the global heights; SHADOW=0 leaves them out.
  // SPARKLE=0 leaves the snow's glints out; WET=x (0..1) wets the ground whatever the weather.
  if (process.env.SHADOW !== '0') scene.shadows.setHeights(global.height, global.n);
  if (process.env.SPARKLE === '0') scene.terrain.land.sparkle.value = 0;
  // MICRO=x scales the ground's micro-facets (0 = off); GLINT=x their glints.
  if (process.env.MICRO) scene.terrain.micro.strength.value = Number(process.env.MICRO);
  if (process.env.GLINT) scene.terrain.micro.glint.value = Number(process.env.GLINT);
  // FURROWS=1 and RIPPLES=1 turn the crop furrows and sand ripples back on (off by default).
  if (process.env.FURROWS === '1') scene.terrain.micro.furrows.value = 1;
  if (process.env.RIPPLES === '1') scene.terrain.micro.ripples.value = 1;
  // COVER=0 leaves the ground cover out.
  if (process.env.COVER === '0') scene.groundCover.enabled = false;
  // SKY_LIGHT=x sets the sky light on surfaces (PlanetLighting.skyLight): the fill in the shadows.
  if (process.env.SKY_LIGHT) scene.lighting.skyLight.value = Number(process.env.SKY_LIGHT);
  // DAYLIGHT=x sets the sun's illuminance by day (PlanetLighting.daylight, default 1.4): the exposure.
  if (process.env.DAYLIGHT) scene.lighting.daylight = Number(process.env.DAYLIGHT);
  // LOW_SUN_EXPOSURE=x sets the exposure of lit surfaces over the sky's under a low sun
  // (PlanetLighting.lowSunExposure, default 1.7; 1 exposes the ground as the sky).
  if (process.env.LOW_SUN_EXPOSURE) {
    scene.lighting.lowSunExposure = Number(process.env.LOW_SUN_EXPOSURE);
  }
  // SKY_LEAN=x sets how far the sky's light leans toward the sun (PlanetLighting.skyLean).
  if (process.env.SKY_LEAN) scene.lighting.skyLean.value = Number(process.env.SKY_LEAN);
  // HAZE=x sets the clear-air haze in front of surfaces (AtmosphereNodes.haze; 1 = all of the
  // in-scattered light), LOW_SUN_FILL=x the sky light's gain under a low sun and VIBRANCE=x the
  // sky's saturation around sunset (PlanetLighting.lowSunFill, sunsetVibrance).
  if (process.env.HAZE) scene.lighting.atmosphere.haze.value = Number(process.env.HAZE);
  if (process.env.LOW_SUN_FILL) scene.lighting.lowSunFill = Number(process.env.LOW_SUN_FILL);
  if (process.env.VIBRANCE) scene.lighting.sunsetVibrance = Number(process.env.VIBRANCE);
  // EARTH_PATH (0..1): how much of Earth's air path a low sun's light crosses (WP-2.9b);
  // OZONE multiplies the ozone's absorption (the blue of twilight and the Earth's shadow).
  if (process.env.EARTH_PATH)
    scene.lighting.atmosphere.earthPath.value = Number(process.env.EARTH_PATH);
  // PENUMBRA: the half-width of the planet's shadow edge in the sky (cosine; 0.006 the sun's).
  if (process.env.PENUMBRA)
    scene.lighting.atmosphere.skyPenumbra.value = Number(process.env.PENUMBRA);
  if (process.env.OZONE) {
    const air = scene.lighting.atmosphere;
    air.params.ozoneAbsorption = air.params.ozoneAbsorption.map(
      (x) => x * Number(process.env.OZONE),
    ) as [number, number, number];
    air.rebuild();
  }
  // LIGHTS=0 puts the settlements' and roads' night glow out, to judge moonlight on its own.
  if (process.env.LIGHTS === '0') scene.terrain.roadStyle.lights.value = 0;
  // FULL_MOON and NIGHT_LIGHT override the night's light.
  if (process.env.FULL_MOON) scene.lighting.fullMoon = Number(process.env.FULL_MOON);
  if (process.env.NIGHT_LIGHT) scene.lighting.nightLight.value = Number(process.env.NIGHT_LIGHT);
  if (process.env.WET) {
    const state = scene.weatherState;
    const update = state.update.bind(state);
    state.update = (...a: Parameters<typeof update>) => {
      update(...a);
      state.wetness.value = Number(process.env.WET);
    };
  }
  // Precipitation and lightning. RAIN=x, SNOW=x, DUST=x (0..1) set the
  // intensity at the camera whatever the weather; PRECIP=0 leaves the particles out and
  // PRECIP_DENSITY=x scales their number; LIGHTNING=0 leaves the lightning out.
  scene.lightning.seed = params.seed;
  if (process.env.LIGHTNING === '0') scene.lightning.enabled = false;
  if (scene.precipitation) {
    scene.precipitation.enabled = process.env.PRECIP !== '0';
    if (process.env.PRECIP_DENSITY) {
      scene.precipitation.density = Number(process.env.PRECIP_DENSITY);
    }
  }
  if (process.env.RAIN || process.env.SNOW || process.env.DUST) {
    const state = scene.weatherState;
    const update = state.update.bind(state);
    state.update = (...a: Parameters<typeof update>) => {
      update(...a);
      if (process.env.RAIN) state.rain.value = Number(process.env.RAIN);
      if (process.env.SNOW) state.snow.value = Number(process.env.SNOW);
      if (process.env.DUST) state.dust.value = Number(process.env.DUST);
    };
  }

  const main = new Vec3d(...world.info.mainContinent);
  const lat0 = Math.asin(main.y);
  const lon0 = Math.atan2(main.x, main.z);
  const calendar = defaultEpoch(main, params);
  // Live weather from the clock, replayed to each view's time.
  const climate = buildWeatherClimate(
    { ...world.maps, resolution: world.info.resolution, reliefScale: world.info.reliefScale },
    new WeatherGrid(),
    params.radius,
  );
  const weatherConfig = {
    seed: params.seed,
    radius: params.radius,
    orbit: params,
    calendar,
    climate,
  };
  let weatherModel = new WeatherModel(weatherConfig);
  let weatherTime = 0;
  /** A clock for forced coverage bakes, past the bake's minimum interval each time. */
  let bakeClock = 0;
  // WEATHER=<preset> (world/weather/presets.ts) shows that weather in place of the live model's.
  const preset = (process.env.WEATHER ?? 'live') as WeatherPreset;
  if (!WEATHER_PRESETS.includes(preset)) {
    throw new RangeError(`WEATHER must be one of ${WEATHER_PRESETS.join(', ')}`);
  }
  const presetView = new WeatherView(new WeatherGrid());
  // Cloud bases stand on the mean eroded ground of each weather sample, as in the app.
  scene.weather.setGround(meanGround(new WeatherGrid(), globalMapSampler(global.height, global.n)));
  const weatherAt = (t: number, shown: WeatherPreset = preset) => {
    if (t < weatherTime) weatherModel = new WeatherModel(weatherConfig);
    while (weatherModel.hour <= Math.floor(t / HOUR)) weatherModel.advance();
    weatherTime = t;
    let view = weatherModel.view();
    if (shown !== 'live') {
      applyPreset(shown, view, presetView);
      view = presetView;
    }
    scene.weather.setFrames(view);
    scene.weather.update(view, t);
    // The weather at the camera (WeatherState); the wetness starts from this weather's rain.
    scene.weatherView = view;
    scene.weatherState.reset();
  };

  // Targets: the deepest lake away from the ice caps, and dense forest near the main continent.
  const n = global.n;
  const lakeDepth = global.finish.drainage.lakeDepth;
  const forestMap = global.finish.forest;
  const cellDir = new Vec3d();
  const sp = built.graph.settlements;
  let biggest = 0;
  for (let i = 1; i < sp.cells.length; i++)
    if (sp.population[i]! > sp.population[biggest]!) biggest = i;
  /** The tower views' spot (`observer`): TOWER_EDGE m south of the largest settlement. */
  const towerPoint =
    sp.cells.length > 0
      ? offsetPoint(
          new Vec3d(
            sp.points[biggest * 3]!,
            sp.points[biggest * 3 + 1]!,
            sp.points[biggest * 3 + 2]!,
          ),
          Math.PI,
          TOWER_EDGE,
          0,
          params.radius,
        ).normalize()
      : latLonToDirection(lat0, lon0);
  /**
   * The sky study's spot: the most populous settlement whose ground from west-southwest to
   * west-northwest, out to 60 km, stays STUDY_CLEAR under the eye (a tower of TOWER_HEIGHT),
   * so the setting sun reaches the true horizon; else the tower's. STUDY_LAT (deg) keeps the
   * search within 8° of a latitude; OBS_LAT and OBS_LON still move it.
   */
  const studyPoint = ((): Vec3d => {
    if (!study) return towerPoint;
    const ground = globalMapSampler(global.height, global.n);
    const order = [...sp.population.keys()].sort((a, b) => sp.population[b]! - sp.population[a]!);
    // STUDY_LAT (deg): only settlements within 8° of that latitude, north or south.
    const wantLat = process.env.STUDY_LAT ? Number(process.env.STUDY_LAT) * DEG : null;
    const near = order.filter(
      (i) =>
        wantLat === null ||
        Math.abs(Math.abs(Math.asin(sp.points[i * 3 + 1]!)) - wantLat) < 8 * DEG,
    );
    for (const i of near.slice(0, 400)) {
      const at = new Vec3d(sp.points[i * 3]!, sp.points[i * 3 + 1]!, sp.points[i * 3 + 2]!);
      const eye = Math.max(0, ground(at)) * exaggeration + TOWER_HEIGHT;
      let open = true;
      for (let az = 240; az <= 300 && open; az += 15)
        for (let d = 1000; d <= 60_000 && open; d += 1500) {
          const h = Math.max(0, ground(offsetPoint(at, az * DEG, d, 0, params.radius).normalize()));
          if ((h * exaggeration - eye) / d - d / (2 * params.radius) > -STUDY_CLEAR) open = false;
        }
      if (open) {
        console.log(
          `sky study: settlement ${i} (population ${sp.population[i]}) at ` +
            `${(Math.asin(at.y) / DEG).toFixed(2)}, ${(Math.atan2(at.x, at.z) / DEG).toFixed(2)}, ` +
            `open to the west`,
        );
        return at;
      }
    }
    console.log('sky study: no settlement with an open western horizon; the tower instead');
    return towerPoint;
  })();
  // Check targets; tiles judge the conifer candidates only when a view needs them.
  const needsTiles = views.some((v) => v.target === 'conifer');
  const { notes: checkNotes, ...checks } = await findCheckTargets(
    global,
    built.graph,
    main,
    params.radius,
    needsTiles ? synth : undefined,
  );
  for (const note of checkNotes) console.log(note);
  const targets: Record<NonNullable<PreviewView['target']>, Vec3d | null> = {
    lake: null,
    forest: null,
    peak: null,
    farmland: null,
    ...checks,
    city: sp.cells.length ? new Vec3d(...settlementPoint(sp, biggest)) : null,
    // A town of 8,000 to 40,000 people (town tier): the largest such on the main
    // continent's node, else the one nearest 20,000.
    town: townTarget(sp),
    // A walled town (WP-2.39): the town nearest 3,000 people among those the plan walls.
    walltown: wallTownTarget(sp, globalMapSampler(global.height, global.n), params.radius),
    // The edits' benchmark town on a slope (WP-2.98a; tools/bench/edits.json's `town-slope`).
    townslope: benchTownSlope(String(seed)),
    // The settlement report views.
    ...cityTargets(built, global, params.radius, views),
    ocean: null,
    hedges: null,
    roadopen: null,
    gallery: null,
    scrubcoast: null,
    meadow: null,
    alpine: null,
    road: null,
    gravel: null,
    setts: null,
    lane: null,
  };
  /** The road targets' headings along their roads (rad clockwise from north). */
  const roadHeadings = new Map<string, number>();
  /** The walker and its figure for the `stand` views through the chase camera. */
  let stander: { walker: Walker; figure: WalkerFigure } | null = null;
  /**
   * The painted saga's readability figures (WP-2.49, `figures`): the walker and three stand-ins,
   * each with its distance ahead of the eye (m) and offset to the right (m).
   */
  let readers: {
    walker: Walker;
    figure: WalkerFigure;
    ahead: number;
    right: number;
    label: string;
  }[] = [];
  /** The figures of the biome shots' `walkers`. */
  const passersBy: { walker: Walker; figure: WalkerFigure }[] = [];
  // Hedgerow country: the settled, farmable open cell anywhere whose
  // climate and region hedge the largest share of field boundaries.
  {
    const cseed = canopySeed(params.seed);
    const hd = new Vec3d();
    const climate = new Float32Array(4);
    let best = 0;
    for (let c = 0; c < global.height.length; c++) {
      if (global.height[c]! < 20 || !FARMABLE_BIOMES.has(global.finish.biome[c]!)) continue;
      // Open farmland, not woods.
      if (global.finish.forest[c]! > 60) continue;
      const face = Math.floor(c / (n * n)) as CubeFace;
      cubeFaceUvToDirection(face, ((c % n) + 0.5) / n, ((Math.floor(c / n) % n) + 0.5) / n, hd);
      const hab = habitabilityAt(built.graph.habitability, built.graph.resolution, hd);
      if (hab < 0.45) continue;
      scene.climate.sampleAt(hd, climate);
      const meanT =
        climate[0]! -
        earthElevation(Math.max(0, global.height[c]!), climate[3]!, params.reliefScale) *
          LAPSE_RATE;
      const R = params.radius;
      const share = hedgeShare(
        climate[1]!,
        climate[2]!,
        meanT,
        0.03,
        regionalTerm(hd.x * R, hd.y * R, hd.z * R, cseed),
      );
      if (share * hab > best) {
        best = share * hab;
        targets.hedges = hd.clone();
      }
    }
    console.log(`hedges: best share × habitability ${best.toFixed(2)}`);
  }
  // Open, unsettled grassland or shrubland: forest density (of 255) well
  // under the canopy's threshold in its global cell and its neighbors, few fields, the nearest such cell to the main continent, for the
  // ground detail's views.
  {
    let bestDot = -2;
    const md = new Vec3d();
    for (let c = 0; c < global.height.length; c++) {
      const b = global.finish.biome[c]!;
      if (b !== Biome.TemperateGrassland && b !== Biome.Shrubland) continue;
      if (global.height[c]! < 30) continue;
      const face = Math.floor(c / (n * n)) as CubeFace;
      const i = c % n;
      const j = Math.floor(c / n) % n;
      if (i < 1 || j < 1 || i > n - 2 || j > n - 2) continue;
      let open = true;
      for (let dj = -1; dj <= 1 && open; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (forestMap[c + dj * n + di]! > (dj === 0 && di === 0 ? 45 : 70)) {
            open = false;
            break;
          }
        }
      }
      if (!open) continue;
      cubeFaceUvToDirection(face, (i + 0.5) / n, (j + 0.5) / n, md);
      if (habitabilityAt(built.graph.habitability, built.graph.resolution, md) > 0.25) continue;
      if (md.dot(main) > bestDot) {
        bestDot = md.dot(main);
        targets.meadow = md.clone();
      }
    }
    if (targets.meadow) {
      const km = (Math.acos(Math.min(1, bestDot)) * params.radius) / KM;
      console.log(`meadow: open grassland ${km.toFixed(0)} km from the main continent`);
    }
  }
  // An alpine meadow (WP-2.49's fixes): open alpine, moorland or temperate grassland at 900 to 1,700 m
  // with ground at least 1,200 m higher within 12 km, unsettled, between 22° and 48° of latitude;
  // the one nearest the main continent.
  {
    let bestDot = -2;
    const md = new Vec3d();
    const hAt = globalMapSampler(global.height, global.n);
    const kinds = new Set<number>([Biome.Alpine, Biome.Moorland, Biome.TemperateGrassland]);
    for (let c = 0; c < global.height.length; c++) {
      if (!kinds.has(global.finish.biome[c]!)) continue;
      const z = global.height[c]!;
      if (z < 900 || z > 1700 || forestMap[c]! > 60) continue;
      const face = Math.floor(c / (n * n)) as CubeFace;
      cubeFaceUvToDirection(face, ((c % n) + 0.5) / n, ((Math.floor(c / n) % n) + 0.5) / n, md);
      if (md.dot(main) <= bestDot) continue;
      // Temperate latitudes: nearer the poles the summer's meadow lies under snow.
      if (Math.abs(md.y) > Math.sin(48 * DEG) || Math.abs(md.y) < Math.sin(22 * DEG)) continue;
      if (habitabilityAt(built.graph.habitability, built.graph.resolution, md) > 0.2) continue;
      const { east, north } = localFrame(md);
      let top = -Infinity;
      for (let r = 2000; r <= 12_000; r += 2000)
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 2 * Math.PI;
          const q = md
            .clone()
            .addScaled(east, (r / params.radius) * Math.sin(a))
            .addScaled(north, (r / params.radius) * Math.cos(a))
            .normalize();
          top = Math.max(top, hAt(q));
        }
      if (top < z + 1200) continue;
      bestDot = md.dot(main);
      targets.alpine = md.clone();
    }
    if (targets.alpine) console.log(`alpine: open high ground ${hAt(targets.alpine).toFixed(0)} m`);
  }
  let deepest = 0;
  let nearest = -2;
  let highest = 0;
  for (let c = 0; c < lakeDepth.length; c++) {
    const lakeCandidate = lakeDepth[c]! > deepest;
    const forestCandidate = forestMap[c]! > 220 && global.height[c]! > 30;
    const peakCandidate = global.height[c]! > highest;
    if (!lakeCandidate && !forestCandidate && !peakCandidate) continue;
    const face = Math.floor(c / (n * n)) as CubeFace;
    cubeFaceUvToDirection(face, ((c % n) + 0.5) / n, ((Math.floor(c / n) % n) + 0.5) / n, cellDir);
    if (lakeCandidate && Math.abs(cellDir.y) < Math.sin(55 * DEG)) {
      deepest = lakeDepth[c]!;
      targets.lake = cellDir.clone();
    }
    // Within about 600 km of the main continent, away from the ice caps.
    if (
      peakCandidate &&
      cellDir.dot(main) > Math.cos((600 * KM) / params.radius) &&
      Math.abs(cellDir.y) < 0.8
    ) {
      highest = global.height[c]!;
      targets.peak = cellDir.clone();
    }
    if (forestCandidate && cellDir.dot(main) > nearest) {
      nearest = cellDir.dot(main);
      targets.forest = cellDir.clone();
    }
  }
  // Farmland: the most settled cell of the coarse habitability map within
  // about 600 km of the main continent whose global cell is open, low, farmable land.
  {
    const m = infra.habitabilityResolution;
    let best = 0;
    for (let h = 0; h < infra.habitability.length; h++) {
      if (infra.habitability[h]! <= best) continue;
      const face = Math.floor(h / (m * m)) as CubeFace;
      cubeFaceUvToDirection(
        face,
        ((h % m) + 0.5) / m,
        ((Math.floor(h / m) % m) + 0.5) / m,
        cellDir,
      );
      if (cellDir.dot(main) < Math.cos((600 * KM) / params.radius)) continue;
      const uv = directionToCubeFace(cellDir);
      const g =
        uv.face * n * n +
        Math.min(n - 1, Math.floor(uv.v * n)) * n +
        Math.min(n - 1, Math.floor(uv.u * n));
      const open = forestMap[g]! < 80 && global.height[g]! > 5 && global.height[g]! < 800;
      if (!open || !FARMABLE_BIOMES.has(global.finish.biome[g]!)) continue;
      best = infra.habitability[h]!;
      targets.farmland = cellDir.clone();
    }
  }
  // A sandy coast in scrub, savanna, steppe or moor (WP-2.54b, D-358): a cell 0–25 m high in those
  // biomes beside the sea, off the polar coasts, nearest the main continent's middle; the paint draws its low
  // ground as a beach's sand, where the carpet grew scrub or heather before D-358.
  {
    const n = global.n;
    const SCRUB = new Set<number>([
      Biome.Shrubland,
      Biome.Savanna,
      Biome.ColdDesert,
      Biome.Moorland,
    ]);
    let nearest = -2;
    const h = global.height;
    for (let c = 0; c < h.length; c++) {
      if (h[c]! <= 0 || h[c]! > 25 || !SCRUB.has(global.finish.biome[c]!)) continue;
      const face = Math.floor(c / (n * n));
      const j = Math.floor(c / n) % n;
      const i = c % n;
      const sea = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const x = i + dx!;
        const y = j + dy!;
        return x >= 0 && y >= 0 && x < n && y < n && h[face * n * n + y * n + x]! < 0;
      });
      if (!sea) continue;
      cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / n, (j + 0.5) / n, cellDir);
      // Off the polar coasts (within about 44° of the equator).
      if (Math.abs(cellDir.y) > 0.7 || cellDir.dot(main) <= nearest) continue;
      nearest = cellDir.dot(main);
      targets.scrubcoast = cellDir.clone();
    }
  }
  // A river 8–80 m wide through open, wet, temperate or boreal land, out of lakes
  //, nearest the farmland target.
  {
    const GALLERY_BIOMES = new Set<number>([
      Biome.TemperateGrassland,
      Biome.Shrubland,
      Biome.TemperateForest,
      Biome.Taiga,
    ]);
    const from = targets.farmland ?? main;
    const seg = riverIndex.segments.data;
    const f = riverIndex.segments.fields ?? 12;
    let nearest = -2;
    for (let s = 0; s < riverIndex.segments.count; s++) {
      const width = (seg[s * f + 6]! + seg[s * f + 7]!) / 2;
      if (width < 8 || width > 80) continue;
      const mid = new Vec3d(
        seg[s * f]! + seg[s * f + 3]!,
        seg[s * f + 1]! + seg[s * f + 4]!,
        seg[s * f + 2]! + seg[s * f + 5]!,
      ).normalize();
      if (mid.dot(from) <= nearest || mid.dot(from) > Math.cos((8 * KM) / params.radius)) continue;
      // Not where it runs through a lake: the cells of both ends and their neighbors dry.
      const cellOf = (q: Vec3d) => {
        const uv = directionToCubeFace(q);
        return { face: uv.face, x: Math.floor(uv.u * n), y: Math.floor(uv.v * n) };
      };
      const wet = [s * f, s * f + 3].some((o) => {
        const c = cellOf(new Vec3d(seg[o]!, seg[o + 1]!, seg[o + 2]!));
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = Math.min(n - 1, Math.max(0, c.x + dx));
            const y = Math.min(n - 1, Math.max(0, c.y + dy));
            if (lakeDepth[c.face * n * n + y * n + x]! > 0) return true;
          }
        return false;
      });
      if (wet) continue;
      const uvm = directionToCubeFace(mid);
      const cellm =
        uvm.face * n * n +
        Math.min(n - 1, Math.floor(uvm.v * n)) * n +
        Math.min(n - 1, Math.floor(uvm.u * n));
      if (
        global.height[cellm]! > 5 &&
        global.finish.forest[cellm]! < 30 &&
        GALLERY_BIOMES.has(global.finish.biome[cellm]!) &&
        scene.climate.sampleAt(mid)[2]! > 0.3
      ) {
        nearest = mid.dot(from);
        targets.gallery = mid;
      }
    }
  }
  // A rural road through open country — none of its trees planted along it since
  // WP-2.109 (D-567) — 4–60 km from the hedgerow target, the farmland target or the
  // check-1 town: wet, not savanna, away from towns. The road is chosen by the removed
  // rows' own road hash (share 0.2 and 0.3 by class, seed 0x4ac215, kept here as
  // literals so this view keeps framing the road the avenue view framed, and the
  // before frames from `main` pair with these).
  for (const from of [targets.hedges, targets.farmland, checks.mixed]) {
    if (!from || targets.roadopen) continue;
    const cseed = canopySeed(params.seed);
    const seen = new Set<string>();
    const rp = built.graph.roads.points;
    for (let p = 0; p < rp.length / 3 && !targets.roadopen; p++) {
      const pd = new Vec3d(rp[p * 3]!, rp[p * 3 + 1]!, rp[p * 3 + 2]!).normalize();
      const km = (Math.acos(Math.min(1, pd.dot(from))) * params.radius) / 1000;
      if (km < 4 || km > 60) continue;
      const key = tileKeyString(tileForDirection(pd, ROAD_TILE_LEVEL));
      if (seen.has(key)) continue;
      seen.add(key);
      for (const st of infra.roadsInTile(key)) {
        const h = cellHash(st.road, 0, 0, cseed ^ 0x4ac215);
        const mid = st.a.clone().add(st.b).normalize();
        const uvm = directionToCubeFace(mid);
        const cellm =
          uvm.face * n * n +
          Math.min(n - 1, Math.floor(uvm.v * n)) * n +
          Math.min(n - 1, Math.floor(uvm.u * n));
        if (
          hashBits(h, 0) < (st.roadClass ? 0.3 : 0.2) &&
          scene.climate.sampleAt(mid)[2]! > 0.3 &&
          global.finish.biome[cellm] !== Biome.Savanna &&
          global.finish.forest[cellm]! < 40 &&
          infra.sitesNear(mid, 2000).length === 0
        ) {
          targets.roadopen = mid;
          break;
        }
      }
    }
  }
  // The road targets of the `stand` views (WP-2.29, WP-2.30), each the middle of a stretch at
  // least 60 m long on dry land, nearest the hedgerow target (else the farmland target or the
  // check-1 town); each view faces along its road.
  // - `road`: a local road (dirt) through moist, open grassland or woodland 2 km from any built
  //   site, within 80 km.
  // - `gravel`: a main road (packed gravel) through open land that is neither dry nor cold (a
  //   mean over 12 °C at sea level, so no snow lies on it at the views' date), 500 m beyond any
  //   town's or city's cobbles (COBBLE_RANGE) and 1 km from any built site, within 1,000 km.
  // - `setts`: a road on a town's or city's cobbles, 200 to 600 m short of their end (they end
  //   inside the town's urban radius), within 1,000 km.
  // - `lane`: a road whose stretch's middle lies 40 to 160 m from a village's center, within
  //   1,000 km (WP-2.43: a path through a village).
  {
    const STAND_ROAD_BIOMES = new Set<number>([Biome.TemperateGrassland, Biome.TemperateForest]);
    const from = targets.hedges ?? targets.farmland ?? checks.mixed ?? main;
    /** Towns and cities with their cobbles' reach (rad). */
    const cobbles = infra.sites
      .filter((s) => s.kind === 'town' && ['town', 'city'].includes(settlementKind(s.population)))
      .map((s) => ({
        point: s.point,
        reach: COBBLE_RANGE[settlementKind(s.population) as 'town' | 'city'] / params.radius,
      }));
    const cellOf = (d: Vec3d) => {
      const uvm = directionToCubeFace(d);
      return (
        uvm.face * n * n +
        Math.min(n - 1, Math.floor(uvm.v * n)) * n +
        Math.min(n - 1, Math.floor(uvm.u * n))
      );
    };
    const open = (mid: Vec3d) => {
      const cellm = cellOf(mid);
      return (
        global.finish.forest[cellm]! < 40 &&
        STAND_ROAD_BIOMES.has(global.finish.biome[cellm]!) &&
        scene.climate.sampleAt(mid)[2]! > 0.3
      );
    };
    const villages = infra.sites
      .filter((s) => s.kind === 'town' && settlementKind(s.population) === 'village')
      .map((s) => s.point);
    const roadTargets: {
      name: 'road' | 'gravel' | 'setts' | 'lane';
      what: string;
      within: number;
      accept: (mid: Vec3d, roadClass: number) => boolean;
    }[] = [
      {
        name: 'road',
        what: 'a local dirt road',
        within: 80 * KM,
        accept: (mid, cls) => cls === 1 && open(mid) && infra.sitesNear(mid, 2000).length === 0,
      },
      {
        name: 'gravel',
        what: 'a main gravel road',
        within: 1000 * KM,
        accept: (mid, cls) =>
          cls === 0 &&
          global.finish.forest[cellOf(mid)]! < 40 &&
          scene.climate.sampleAt(mid)[2]! > 0.3 &&
          scene.climate.sampleAt(mid)[0]! > 12 &&
          infra.sitesNear(mid, 1000).length === 0 &&
          cobbles.every(
            (c) => Math.acos(Math.min(1, mid.dot(c.point))) > c.reach + 500 / params.radius,
          ),
      },
      {
        name: 'setts',
        what: 'setts near a town',
        within: 1000 * KM,
        accept: (mid) =>
          cobbles.some((c) => {
            const a = Math.acos(Math.min(1, mid.dot(c.point))) * params.radius;
            return a < c.reach * params.radius - 200 && a > c.reach * params.radius - 600;
          }),
      },
      {
        name: 'lane',
        what: 'a road through a village',
        within: 1000 * KM,
        accept: (mid) =>
          villages.some((v) => {
            const a = Math.acos(Math.min(1, mid.dot(v))) * params.radius;
            return a > 40 && a < 160;
          }),
      },
    ];
    for (const { name, what, within, accept } of roadTargets) {
      let nearest = -2;
      let along: Vec3d | null = null;
      const seen = new Set<string>();
      const rp = built.graph.roads.points;
      for (let p = 0; p < rp.length / 3; p++) {
        const pd = new Vec3d(rp[p * 3]!, rp[p * 3 + 1]!, rp[p * 3 + 2]!).normalize();
        if (pd.dot(from) <= nearest || pd.dot(from) < Math.cos(within / params.radius)) continue;
        const key = tileKeyString(tileForDirection(pd, ROAD_TILE_LEVEL));
        if (seen.has(key)) continue;
        seen.add(key);
        for (const st of infra.roadsInTile(key)) {
          if (Math.acos(Math.min(1, st.a.dot(st.b))) * params.radius < 60) continue;
          const mid = st.a.clone().add(st.b).normalize();
          if (mid.dot(from) <= nearest) continue;
          const cellm = cellOf(mid);
          if (global.height[cellm]! > 5 && lakeDepth[cellm]! <= 0 && accept(mid, st.roadClass)) {
            nearest = mid.dot(from);
            targets[name] = mid;
            along = st.b;
          }
        }
      }
      const at = targets[name];
      if (at && along) {
        roadHeadings.set(name, bearing(at, along));
        const km = (Math.acos(Math.min(1, nearest)) * params.radius) / KM;
        console.log(
          `${name}: ${what} ${km.toFixed(1)} km out, heading ${(roadHeadings.get(name)! / DEG).toFixed(0)}°`,
        );
      }
    }
  }
  // Open sea: the cell deeper than 150 m nearest the check-5 coast (or
  // the main continent), away from the ice caps.
  {
    const from = checks.beach ?? main;
    let bestDot = -2;
    const od = new Vec3d();
    for (let c = 0; c < global.height.length; c += 2) {
      if (global.height[c]! > -150) continue;
      const face = Math.floor(c / (n * n)) as CubeFace;
      cubeFaceUvToDirection(face, ((c % n) + 0.5) / n, ((Math.floor(c / n) % n) + 0.5) / n, od);
      if (Math.abs(od.y) > 0.75) continue;
      const dot = od.dot(from);
      if (dot > bestDot) {
        bestDot = dot;
        targets.ocean = od.clone();
      }
    }
  }
  // OUT=dir writes the images there instead of tools/out (several sessions rendering at once).
  const outDir = process.env.OUT ?? join(import.meta.dirname, 'out');
  mkdirSync(outDir, { recursive: true });

  // SPOTS=all or a comma list of landscape kinds: observer views at landscape spots.
  if (process.env.SPOTS) {
    const kinds =
      process.env.SPOTS === 'all'
        ? [...SPOT_KINDS]
        : (process.env.SPOTS.split(',') as (typeof SPOT_KINDS)[number][]);
    // The sun's compass azimuth at a spot at the spot views' local time, for framing.
    const spotHour = Number(process.env.SPOT_TIME ?? 15.5);
    const sunAzimuth = (p: Readonly<Vec3d>) => {
      const lon = Math.atan2(p.x, p.z);
      let at = withLocalTime(0, lon, spotHour * HOUR, params, calendar);
      if (at < 0) at = withLocalTime(DAY, lon, spotHour * HOUR, params, calendar);
      const sun = sunDirection(at, params, calendar, new Vec3d());
      const east = new Vec3d(0, 1, 0).cross(p).normalize();
      const north = p.clone().cross(east);
      return Math.atan2(sun.dot(east), sun.dot(north));
    };
    // Framing reads synthesized level-6 tiles (about 100 m samples) around each spot.
    const prepare = async (center: Readonly<Vec3d>, radiusM: number) => {
      const level = 6;
      const keys = new Map<string, TileKey>();
      const east = new Vec3d(0, 1, 0).cross(center).normalize();
      const north = center.clone().cross(east);
      for (let y = -radiusM; y <= radiusM; y += 4000) {
        for (let x = -radiusM; x <= radiusM; x += 4000) {
          const d = center
            .clone()
            .addScaled(east, x / params.radius)
            .addScaled(north, y / params.radius)
            .normalize();
          const k = tileForDirection(d, level);
          keys.set(tileKeyString(k), k);
        }
      }
      const tiles = new Map<string, TileData>();
      for (const t of await synth.generate([...keys.values()])) tiles.set(tileKeyString(t.key), t);
      const uv = { face: 0, u: 0, v: 0 } as ReturnType<typeof directionToCubeFace>;
      return (d: Readonly<Vec3d>) => {
        const k = tileForDirection(d, level);
        const t = tiles.get(tileKeyString(k));
        if (!t) return 0;
        directionToCubeFace(d, uv);
        const size = TILE_TEXELS * (1 << level);
        const sx = Math.min(TILE_TEXELS, Math.max(0, Math.round(uv.u * size - k.x * TILE_TEXELS)));
        const sy = Math.min(TILE_TEXELS, Math.max(0, Math.round(uv.v * size - k.y * TILE_TEXELS)));
        return t.height[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]!;
      };
    };
    const spots = await findSpots(global, params.radius, sunAzimuth, prepare);
    for (const k of kinds) {
      const spot = spots.get(k);
      if (!spot) {
        console.log(`spot ${k}: none in this world`);
        continue;
      }
      const lat = Math.asin(spot.point.y) / DEG;
      const lon = Math.atan2(spot.point.x, spot.point.z) / DEG;
      console.log(
        `spot ${k}: ${lat.toFixed(3)}, ${lon.toFixed(3)} facing ${(spot.facing / DEG).toFixed(0)}° at ${spot.height.toFixed(0)} m (${spot.note})`,
      );
      views.push({
        name: `spot-${k}`,
        dLat: 0,
        dLon: 0,
        altitude: 0,
        tilt: 0,
        heading: 0,
        localTime: Number(process.env.SPOT_TIME ?? 15.5),
        spot,
      });
    }
  }
  // WONDERS=1 frames every wonder; WONDERS=324,334 those features only.
  if (process.env.WONDERS) {
    const onlyWonders = process.env.WONDERS === '1' ? null : process.env.WONDERS.split(',');
    const ws = wonderStations(
      built.graph.features,
      built.graph.wonders,
      params.radius,
      globalMapSampler(global.height, global.n),
      new Map(wonders.map((w) => [w.feature, w.dir])),
    );
    for (const st of ws) {
      if (onlyWonders && !onlyWonders.includes(st.key.slice('wonder-'.length))) continue;
      console.log(`${st.key}: ${st.label}`);
      views.push({
        name: st.key,
        dLat: 0,
        dLon: 0,
        altitude: 0,
        tilt: 0,
        heading: 0,
        localTime: Number(process.env.SPOT_TIME ?? 15.5),
        spot: {
          kind: 'peaks',
          point: st.point,
          facing: st.facing,
          height: st.height,
          pitch: st.pitch,
          note: st.label,
        },
      });
    }
  }
  // TARGETS=1 prints every target's latitude and longitude (for NEAR in tools/alignment.preview.ts).
  if (process.env.TARGETS === '1')
    for (const [k, t] of Object.entries(targets))
      if (t)
        console.log(
          `target ${k}: ${((Math.asin(t.y / t.length()) * 180) / Math.PI).toFixed(3)}, ` +
            `${((Math.atan2(t.x, t.z) * 180) / Math.PI).toFixed(3)}`,
        );
  // VIEWS=sites (WP-2.35a): a mouth in a slope and a shaft on the drawn ground near a tunnel
  // portal (SITE_NEAR) or a point (SITE_AT), placed once that ground has loaded; the terrain
  // then takes the world again with their openings, and the scene their throats.
  if (views.some((v) => v.opening && v.opening.kind !== 'portal')) {
    const R = params.radius;
    let near: Vec3d | null = null;
    if (process.env.SITE_AT) {
      const [la, lo] = process.env.SITE_AT.split(',').map(Number);
      near = latLonToDirection(la! * DEG, lo! * DEG);
    } else if (alignments) {
      const n = Number(process.env.SITE_NEAR ?? 0);
      const t = tunnelRecords(alignments)[n >> 1];
      if (t) near = tunnelPoint(t, t.portals[n & 1], R).normalize();
    }
    if (!near) throw new Error('VIEWS=sites needs SITE_AT=lat,lon or ALIGNMENTS with a tunnel');
    // Load the ground round it: the observer 400 m over it, looking down.
    scene.observer.setStation({
      key: 'sites',
      label: 'sites',
      kind: 'wonder',
      point: near,
      facing: 0,
      height: 400,
      pitch: -60 * DEG,
    });
    scene.observer.collide = false;
    scene.cameraMode = 'observer';
    const ground = (d: Readonly<Vec3d>) => scene.terrain.displaySurfaceAt(d) ?? NaN;
    const loaded = async (dirs: readonly Vec3d[]) => {
      for (let f = 0; f < 200; f++) {
        scene.render(0);
        await gpu.finish();
        if (dirs.every((d) => Number.isFinite(ground(d)))) return true;
      }
      return false;
    };
    const { east, north } = localFrame(near);
    const ring: Vec3d[] = [];
    for (let r = 120; r <= 600; r += 40)
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * 2 * Math.PI;
        ring.push(
          near
            .clone()
            .addScaled(east, (r * Math.cos(a)) / R)
            .addScaled(north, (r * Math.sin(a)) / R)
            .normalize(),
        );
      }
    // The inner rings in view from 400 m; a point still unloaded after that is skipped.
    await loaded(ring.slice(0, 48));
    for (let f = 0; f < 20; f++) {
      scene.render(0);
      await gpu.finish();
    }
    const shape = { halfWidth: 3, spring: 2.6, depth: 14, apron: 2.5, cover: 3 };
    let slope: OpeningSite | null = null;
    let shaft: OpeningSite | null = null;
    let flattest = Infinity;
    for (const d of ring) {
      // Off the roads, their banks and the portals' clearings.
      if (!Number.isFinite(ground(d)) || infra.isClear(d, false, 10)) continue;
      if (!slope) {
        const m = slopeMouthAt(ground, d, R, shape);
        // An even natural slope: along the axis from 12 m out to 18 m in, the ground within
        // 2.5 m of its line and rising 0.35 to 1.5 m a meter (not a road's bank or a cliff).
        const along = (s: number) =>
          ground(
            d
              .clone()
              .addScaled(m?.axis ?? d, s / R)
              .normalize(),
          );
        const even =
          m &&
          (() => {
            const ss = [-12, -6, 0, 6, 12, 18];
            const hs = ss.map(along);
            if (!hs.every(Number.isFinite)) return false;
            const grade = (hs[5]! - hs[0]!) / 30;
            return (
              grade > 0.35 &&
              grade < 1.5 &&
              ss.every((x, i) => Math.abs(hs[i]! - (hs[2]! + grade * x)) < 2.5)
            );
          })();
        const okay =
          m &&
          even &&
          [-6, 6].every((u) => {
            const side = d
              .clone()
              .addScaled(m.axis.clone().cross(d).normalize(), u / R)
              .normalize();
            return Number.isFinite(ground(side)) && Math.abs(ground(side) - ground(d)) < 3;
          });
        if (m && okay) slope = m;
      }
      const h0 = ground(d);
      let relief = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * 2 * Math.PI;
        const q = d
          .clone()
          .addScaled(east, (6 * Math.cos(a)) / R)
          .addScaled(north, (6 * Math.sin(a)) / R)
          .normalize();
        relief = Math.max(relief, Math.abs(ground(q) - h0));
      }
      if (relief < flattest && h0 > 2) {
        flattest = relief;
        shaft = shaftAt(ground, d, R, 3.5, 12, 0.6);
      }
    }
    const sites = [slope, shaft].filter((x): x is OpeningSite => x !== null);
    for (const site of sites)
      console.log(
        `site ${site.kind} at ${(Math.asin(site.at.y) / DEG).toFixed(5)}, ` +
          `${(Math.atan2(site.at.x, site.at.z) / DEG).toFixed(5)}: floor ${site.floor.toFixed(1)} m` +
          (site.kind === 'shaft' ? `, top ${site.top.toFixed(1)} m` : ''),
      );
    infra.addSites(sites);
    const current = scene.terrain.currentWorld!;
    scene.terrain.setWorld({ ...current, infra });
    scene.setInfrastructure(infra);
  }
  /** An eye `dist` m out from an opening, looking at it (WP-2.35a). */
  // The edits' debug lines (DEBUG=edits, WP-2.91) over the analytic final surface.
  const editsDebug =
    process.env.DEBUG === 'edits' && alignments && scene.terrain.edits
      ? new EditsDebug(alignments, params.radius, params.seed)
      : null;
  const editsTwin =
    editsDebug && scene.terrain.edits ? new EditsTwin(synth, scene.terrain.edits, params) : null;
  const reportMarks: DebugMark[] = process.env.REPORT
    ? (
        JSON.parse(readFileSync(process.env.REPORT, 'utf8')) as {
          marks: { lat: number; lon: number; kind: DebugMark['kind'] }[];
        }
      ).marks.map((m) => ({ dir: latLonToDirection(m.lat * DEG, m.lon * DEG), kind: m.kind }))
    : [];
  // SEAMS_FILE (WP-2.96a): the seams tools/seams.preview.ts stored, drawn round each view.
  const seamsDrawn = process.env.SEAMS_FILE
    ? (() => {
        const b = readFileSync(process.env.SEAMS_FILE);
        return decodeSeams(
          b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
        );
      })()
    : null;
  /** The ground with the edits (m), from the finest bake. */
  const editedGround = async (d: Vec3d): Promise<number> => {
    // The unedited ground where layer 0 moved it from (WP-2.101b), then the strict layers.
    const b = await bakedGround(scene.terrain.edits ? scene.terrain.edits.source(d) : d);
    return scene.terrain.edits ? scene.terrain.edits.apply(d, b) : b;
  };
  /** A seam's eye (WP-2.91): see `PreviewView.seam`. */
  /**
   * The point `m` m along a seam site's link from its nearest point to `c`, the way `out` points
   * (WP-2.95a); null without the link.
   */
  const alongRoad = (site: SeamSite, c: Vec3d, out: Vec3d, m: number): Vec3d | null => {
    if (!alignments || site.link === undefined || site.link >= alignments.count) return null;
    const k = site.link;
    const i0 = alignments.offsets[k]!;
    const i1 = alignments.offsets[k + 1]!;
    if (i1 - i0 < 2) return null;
    const R = params.radius;
    const q = new Vec3d();
    let best = i0;
    let bestD = Infinity;
    for (let i = i0; i < i1; i++) {
      const d = alignedPoint(alignments, k, i, q).distanceTo(c);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (bestD * R > 60) return null;
    // The way along the link that `out` points.
    const nb = alignedPoint(alignments, k, Math.min(best + 1, i1 - 1), new Vec3d());
    const pb = alignedPoint(alignments, k, Math.max(best - 1, i0), new Vec3d());
    const dir = nb.clone().sub(pb).dot(out) >= 0 ? 1 : -1;
    let left = m;
    let a = alignedPoint(alignments, k, best, new Vec3d());
    for (let i = best + dir; i >= i0 && i < i1; i += dir) {
      const b = alignedPoint(alignments, k, i, new Vec3d());
      const seg = a.distanceTo(b) * R;
      if (seg >= left)
        return a
          .clone()
          .addScaled(b.clone().sub(a), left / seg)
          .normalize();
      left -= seg;
      a = b;
    }
    return a;
  };
  const seamPose = async (
    site: SeamSite,
    angle: SeamAngle,
  ): Promise<PreviewView['pose'] | null> => {
    const R = params.radius;
    const center = latLonToDirection(site.lat * DEG, site.lon * DEG);
    const { east, north } = localFrame(center);
    const h = (site.heading ?? 0) * DEG;
    // `out` points away from the site along its road: out of a portal, back along a cutting.
    let out = east.clone().scale(-Math.sin(h)).addScaled(north, -Math.cos(h));
    let target: Vec3d;
    let floor: number;
    if (site.kind === 'portal') {
      // The face nearest the site's position, so a record from other code frames the same place.
      let best: { t: TunnelRecord; k: number; end: 0 | 1; d: number } | null = null;
      for (const [k, t] of (alignments ? tunnelRecords(alignments) : []).entries())
        for (const end of [0, 1] as const) {
          const d = tunnelPoint(t, t.portals[end], R).normalize().distanceTo(center) * R;
          if (d < 150 && (!best || d < best.d)) best = { t, k, end, d };
        }
      if (!best) return null;
      const face = best.t.portals[best.end];
      floor = tunnelFloor(best.t, face);
      target = tunnelPoint(best.t, face, R, 3);
      out = tunnelFrame(best.t, face).f.scale(best.end === 0 ? -1 : 1);
      console.log(
        `${site.name}: the face of tunnel ${best.k} end ${best.end}, ${best.d.toFixed(1)} m from the site`,
      );
    } else {
      floor = await editedGround(center);
      target = center.clone().scale(R + floor + 1.5);
    }
    const c = target.clone().normalize();
    const up = c.clone();
    out = out.addScaled(up, -out.dot(up)).normalize();
    const side = up.clone().cross(out).normalize();
    const at = (dir: Vec3d, m: number) =>
      c
        .clone()
        .addScaled(dir, m / R)
        .normalize();
    let eyeDir: Vec3d;
    let alt: number;
    let look = target;
    if (angle === 'road') {
      // On the road itself, 30 m back along its line (WP-2.95a): a straight line out of a
      // winding road climbs its bank, which a carved face fills. SEAM_ROAD=line as before.
      eyeDir =
        (site.kind !== 'portal' && process.env.SEAM_ROAD !== 'line'
          ? alongRoad(site, c, out, 30)
          : null) ?? at(out, 30);
      alt = (await editedGround(eyeDir)) + 1.7;
    } else if (angle === 'above30') {
      // From 30 m over the site 22 m out and 16 m aside (WP-2.98a, as the joins' `above`).
      eyeDir = at(out, 22)
        .clone()
        .addScaled(side, 16 / R)
        .normalize();
      alt = target.length() - R + 30;
    } else if (angle === 'above') {
      eyeDir = at(out, 42);
      alt = target.length() - R + 42;
    } else if (angle === 'far' || angle === 'farBack') {
      // From 300 m out along the road, either way (WP-2.94a), 60 m over the site.
      eyeDir = at(angle === 'far' ? out : out.clone().scale(-1), 300);
      alt = Math.max(target.length() - R + 60, (await editedGround(eyeDir)) + 20);
    } else if (angle === 'side') {
      eyeDir = at(side, 30);
      alt = Math.max((await editedGround(eyeDir)) + 1.7, floor + 1.7);
    } else if (angle === 'mouth' && site.kind === 'portal') {
      // At walking height 4 m before the face, looking into the bore (WP-2.96b).
      eyeDir = at(out, 4);
      alt = floor + 1.7;
      const deep = at(out, -12);
      look = deep.clone().scale(R + floor + 1.7);
    } else if (angle === 'inside' && site.kind === 'portal') {
      // From inside the bore, 16 m in from the face (past a seamed mouth's lining and its
      // first rough ring, WP-2.96b), looking out toward the road 40 m out.
      eyeDir = at(out, -16);
      alt = floor + 1.7;
      const far = at(out, 40);
      look = far.clone().scale(R + (await editedGround(far)) + 1.5);
    } else {
      // Back out of the portal, or along the cut: from just before the face (the cutting's
      // deepest point) toward the road 40 m out.
      eyeDir = at(out, site.kind === 'portal' ? 2 : 0);
      alt = floor + 1.7;
      const far = at(out, 40);
      look = far.clone().scale(R + (await editedGround(far)) + 1.5);
    }
    const pose = viewPose(eyeDir.clone().scale(R + alt), look, R);
    return {
      lat: pose.lat,
      lon: pose.lon,
      heading: pose.heading,
      pitch: pose.pitch,
      altitude: pose.altitude,
    };
  };
  const joinPose = async (
    portal: number,
    angle: JoinAngle,
  ): Promise<PreviewView['pose'] | null> => {
    const R = params.radius;
    const t = alignments ? tunnelRecords(alignments)[portal >> 1] : undefined;
    if (!t) return null;
    const end = (portal & 1) as 0 | 1;
    const face = t.portals[end];
    const floor = tunnelFloor(t, face);
    const { u, f } = tunnelFrame(t, face);
    // Out of the mouth along the road, and to its right as one looks in.
    const out = f.clone().scale(end === 0 ? -1 : 1);
    const right = u.clone().cross(out).normalize();
    const ap = t.approaches[end];
    const half = ap ? ap.halfWidth : t.halfWidth + TUNNEL.apronSide;
    const base = tunnelPoint(t, face, R).normalize();
    const at = (along: number, side: number) =>
      base
        .clone()
        .addScaled(out, along / R)
        .addScaled(right, side / R)
        .normalize();
    let eyeDir: Vec3d;
    let alt: number;
    let look: Vec3d;
    if (angle === 'road') {
      eyeDir = at(30, 0);
      alt = (await editedGround(eyeDir)) + 1.7;
      look = tunnelPoint(t, face, R, 2.5);
    } else if (angle === 'edge' || angle === 'edgeLeft') {
      const sgn = angle === 'edge' ? 1 : -1;
      eyeDir = at(9, sgn * (half + 1));
      alt = Math.max((await editedGround(eyeDir)) + 1.7, floor + 1.7);
      look = at(0, sgn * half)
        .clone()
        .scale(R + floor + 0.3);
    } else {
      eyeDir = at(22, 16);
      alt = floor + 30;
      look = tunnelPoint(t, face, R, 1);
    }
    const pose = viewPose(eyeDir.clone().scale(R + alt), look, R);
    console.log(
      `join${portal}-${angle}: tunnel ${portal >> 1} end ${end}, ${ap ? 'cutting' : 'apron'} half ${half.toFixed(2)} m; ` +
        `lat ${(pose.lat / DEG).toFixed(5)} lon ${(pose.lon / DEG).toFixed(5)} heading ${(pose.heading / DEG).toFixed(2)} ` +
        `pitch ${(pose.pitch / DEG).toFixed(2)} altitude ${pose.altitude.toFixed(2)}`,
    );
    return {
      lat: pose.lat,
      lon: pose.lon,
      heading: pose.heading,
      pitch: pose.pitch,
      altitude: pose.altitude,
    };
  };
  const openingPose = async (
    o: NonNullable<PreviewView['opening']>,
  ): Promise<PreviewView['pose'] | null> => {
    const R = params.radius;
    let target: Vec3d;
    let out: Vec3d;
    let base: number;
    let lift: number;
    if (o.kind === 'portal') {
      const t = alignments ? tunnelRecords(alignments)[o.index >> 1] : undefined;
      if (!t) return null;
      const end = (o.index & 1) as 0 | 1;
      const face = t.portals[end];
      target = tunnelPoint(t, face, R, 3);
      out = tunnelFrame(t, face).f.scale(end === 0 ? -1 : 1);
      base = tunnelFloor(t, face) + 4.5;
      lift = 0.12;
    } else {
      const entry = infra.openingSites.find((e) => e.site.kind === o.kind);
      if (!entry) return null;
      const site = entry.site;
      if (site.kind === 'shaft') {
        target = site.at.clone().scale(R + site.floor);
        out = localFrame(site.at).north.scale(-1);
        base = site.top + 1;
        lift = 1;
      } else {
        target = site.at.clone().scale(R + site.floor + 1.5);
        out = site.axis.clone().scale(-1);
        base = site.floor + 2;
        lift = 0.15;
      }
    }
    const eyeDir = target
      .clone()
      .normalize()
      .addScaled(out, o.dist / R)
      .normalize();
    let alt = base + lift * o.dist;
    // A site's eye stays 2 m over the drawn ground under it, where that has loaded.
    const under = o.kind === 'portal' ? null : scene.terrain.displaySurfaceAt(eyeDir);
    if (under !== null && Number.isFinite(under)) alt = Math.max(alt, under + 2);
    if (o.dist >= 200) {
      // High enough that the line to the opening clears the finest bake's ground by 15 m over
      // its first nine tenths (the last tenth is the opening's own approach).
      const top = target.length() - R;
      alt = Math.max(alt, (await bakedGround(eyeDir)) + 25);
      for (let k = 1; k < 18; k++) {
        const f = k / 20;
        const d = eyeDir
          .clone()
          .scale(1 - f)
          .addScaled(target.clone().normalize(), f)
          .normalize();
        const bulge = (f * (1 - f) * o.dist * o.dist) / (2 * R);
        const need = ((await bakedGround(d)) + 15 + bulge - top * f) / (1 - f);
        alt = Math.max(alt, need);
      }
    }
    const pose = viewPose(eyeDir.clone().scale(R + alt), target, R);
    if (o.kind === 'portal')
      console.log(
        `pose portal${o.index} d${o.dist}: lat ${(pose.lat / DEG).toFixed(5)} lon ${(pose.lon / DEG).toFixed(5)} ` +
          `heading ${(pose.heading / DEG).toFixed(3)} pitch ${(pose.pitch / DEG).toFixed(3)} altitude ${pose.altitude.toFixed(2)}`,
      );
    return {
      lat: pose.lat,
      lon: pose.lon,
      heading: pose.heading,
      pitch: pose.pitch,
      altitude: pose.altitude,
    };
  };
  let gateWorld: SettlementWorld | null = null;
  /** Where the last view stood: the forest is cleared at a new place (below). */
  let stood = '';
  for (const listed of views) {
    // ALT (m) and TILT (deg) override a view's altitude and tilt.
    const view: PreviewView = {
      ...listed,
      altitude: process.env.ALT ? Number(process.env.ALT) : listed.altitude,
      tilt: process.env.TILT ? Number(process.env.TILT) * DEG : listed.tilt,
    };
    // TARGET=<name> moves a targeted view to another target.
    const targetName = (process.env.TARGET as typeof view.target | undefined) ?? view.target;
    const target = view.at
      ? latLonToDirection(view.at.lat, view.at.lon)
      : view.target && targetName
        ? targets[targetName]
        : null;
    if (view.target && !target) {
      console.log(`${view.name}: no ${targetName} target in this world; skipped`);
      continue;
    }
    // Midwinter: about 150 days after the built's mid-August start in the main
    // continent's hemisphere, mid-July of the next year in the other.
    const v =
      view.midwinter && target
        ? { ...view, day: Math.sign(target.y) === Math.sign(main.y) ? 150 : 335 }
        : view;
    // A place of the Places list (VIEWS=places): the app's view of it, or its walk's start.
    if (v.place) {
      const list = placesOf(await placesList(), v.place.kind);
      const p = list[v.place.index];
      if (!p) {
        console.log(`${v.name}: no ${v.place.kind} ${v.place.index} in this world; skipped`);
        continue;
      }
      const at = v.place.walk ? p.walk.spot : p.view.spot;
      // The walk's shot looks at the place's ground from 2 m.
      const walkPitch = v.place.walk
        ? Math.atan2(
            (await bakedGround(p.position.clone())) - (await bakedGround(at.clone())) - 2,
            Math.max(1, Math.acos(Math.min(1, at.dot(p.position))) * params.radius),
          )
        : 0;
      v.pose = {
        lat: Math.asin(Math.max(-1, Math.min(1, at.y))),
        lon: Math.atan2(at.x, at.z),
        heading: v.place.walk ? p.walk.heading : p.view.heading,
        pitch: v.place.walk ? Math.max(-20 * DEG, Math.min(30 * DEG, walkPitch)) : p.view.pitch,
        height: v.place.walk ? 2 : p.view.height,
      };
      const q = p.position;
      console.log(
        `${v.name}: ${p.label}, ${p.description}; at ${(Math.asin(q.y) / DEG).toFixed(3)}°, ${(Math.atan2(q.x, q.z) / DEG).toFixed(3)}°; eye ${(v.pose.lat / DEG).toFixed(3)}°, ${(v.pose.lon / DEG).toFixed(3)}°, ${v.pose.height} m up, heading ${(v.pose.heading / DEG).toFixed(0)}°, pitch ${(v.pose.pitch / DEG).toFixed(1)}°`,
      );
    }
    const o = scene.orbit;
    if (target) {
      // Stand back from the target, south of it, looking north.
      o.lat =
        Math.asin(target.y) - (v.altitude * Math.tan(Math.min(v.tilt, 70 * DEG))) / params.radius;
      o.lon = Math.atan2(target.x, target.z);
    } else {
      o.lat = lat0 + v.dLat;
      o.lon = lon0 + v.dLon;
    }
    o.altitude = o.targetAltitude = v.altitude;
    o.tilt = v.tilt;
    o.heading = v.heading;
    // The walker in a tunnel (WP-2.35b): where it stands, on which floor, facing along the bore.
    let boreStand: { spot: Vec3d; heading: number; floor: number } | null = null;
    if (v.bore) {
      const tunnels = alignments ? tunnelRecords(alignments) : [];
      let n = 0;
      for (let i = 0; i < tunnels.length; i++) if (tunnels[i]!.length > tunnels[n]!.length) n = i;
      if (process.env.BORE) n = Number(process.env.BORE);
      const t = tunnels[n];
      if (!t) {
        console.log(`${v.name}: no tunnel ${n} (ALIGNMENTS=…); skipped`);
        continue;
      }
      const back = v.bore.inside !== undefined ? -v.bore.inside : (v.bore.back ?? 7);
      const s = v.bore.at === 'entry' ? t.portals[0] - back : (t.portals[0] + t.portals[1]) / 2;
      const spot =
        v.bore.at === 'entry' && back > 0 && t.approaches[0]
          ? (() => {
              const ap = t.approaches[0];
              const q = Math.max(
                1,
                ap.d.findIndex((d) => d >= back),
              );
              return ap.points[q]!.clone();
            })()
          : tunnelDirection(t, s);
      const ahead = v.bore.out
        ? tunnelDirection(t, s - 4)
        : tunnelDirection(t, Math.max(t.portals[0] + 2, s + 4));
      const { east, north } = localFrame(spot);
      const heading = Math.atan2(ahead.dot(east), ahead.dot(north));
      boreStand = { spot, heading, floor: tunnelFloor(t, Math.max(t.portals[0], s)) };
      console.log(
        `${v.name}: tunnel ${n} of ${tunnels.length}, bore ${t.length.toFixed(0)} m, at s ` +
          `${s.toFixed(0)} m, ${(Math.asin(spot.y) / DEG).toFixed(4)}, ${(Math.atan2(spot.x, spot.z) / DEG).toFixed(4)}`,
      );
      v.pose = {
        lat: Math.asin(spot.y),
        lon: Math.atan2(spot.x, spot.z),
        heading,
        pitch: 0,
        height: 2,
      };
    }
    // A seam of the edits' screenshot set (WP-2.91).
    if (v.seam) {
      const pose = await seamPose(v.seam.site, v.seam.angle);
      if (!pose) {
        console.log(`${v.name}: no portal near ${v.seam.site.name} in this record; skipped`);
        continue;
      }
      v.pose = pose;
    }
    // Layer 0's records over a real tile (WP-2.101b).
    if (v.deform) {
      const c = deformCenter();
      if (!c) {
        console.log(`${v.name}: VIEWS=deform needs DEFORM_AT=lat,lon; skipped`);
        continue;
      }
      const R = params.radius;
      const heading = Number(process.env.DEFORM_HEADING ?? 0) * DEG;
      const ground = await editedGround(c);
      const target = c.clone().scale(R + ground);
      const eyeDir = v.deform.down
        ? offsetPoint(c, heading, -1, 0, R)
        : offsetPoint(c, heading, -v.deform.back, 0, R);
      const eye = eyeDir.clone().scale(R + (await editedGround(eyeDir)) + v.deform.height);
      const pose = viewPose(eye, target, R);
      v.pose = {
        lat: pose.lat,
        lon: pose.lon,
        heading: pose.heading,
        pitch: pose.pitch,
        altitude: pose.altitude,
      };
    }
    // A mouth's join with the ground (WP-2.97a).
    if (v.join) {
      const pose = await joinPose(v.join.portal, v.join.angle);
      if (!pose) {
        console.log(`${v.name}: no portal ${v.join.portal} in this record; skipped`);
        continue;
      }
      v.pose = pose;
    }
    // DEBUG=edits (WP-2.91): the edits' footprints, catch lines, seams and classes round the
    // eye's ground point, with the checks' hits of REPORT (an edits-report-<seed>.json).
    if (editsDebug && v.pose) {
      const at = v.seam
        ? latLonToDirection(v.seam.site.lat * DEG, v.seam.site.lon * DEG)
        : latLonToDirection(v.pose.lat, v.pose.lon);
      const range = Number(process.env.DEBUG_RANGE ?? 300);
      await editsTwin!.load(squareAround(at, range, params.radius));
      scene.debugLines.set(editsDebug.lines(at, range, editsTwin!, reportMarks));
    }
    // SEAMS_FILE (WP-2.96a): the seams within DEBUG_RANGE (300 m) of the view's site, lifted
    // 3 cm, with faint lines through what hides them (a seam behind a portal's headwall).
    if (seamsDrawn && v.pose) {
      const at = v.seam
        ? latLonToDirection(v.seam.site.lat * DEG, v.seam.site.lon * DEG)
        : latLonToDirection(v.pose.lat, v.pose.lon);
      const range = Number(process.env.DEBUG_RANGE ?? 300);
      scene.debugLines.set({ ...seamDebugLines(seamsDrawn, at, range, params.radius), xray: true });
    }
    // An opening from a distance (WP-2.35a): a fixed eye looking at it.
    if (v.opening) {
      const pose = await openingPose(v.opening);
      if (!pose) {
        console.log(`${v.name}: no ${v.opening.kind} ${v.opening.index} here; skipped`);
        continue;
      }
      v.pose = pose;
    }
    // A tunnel portal from the road: the app's Places pose (src/app/places.ts).
    let portalStation: {
      key: string;
      label: string;
      kind: 'wonder';
      point: Vec3d;
      facing: number;
      height: number;
      pitch: number;
    } | null = null;
    if (v.portal !== undefined) {
      const tunnels = alignments ? tunnelRecords(alignments) : [];
      const t = tunnels[v.portal >> 1];
      if (!alignments || !t) {
        console.log(`${v.name}: no tunnel portal ${v.portal} (ALIGNMENTS=…); skipped`);
        continue;
      }
      const end = (v.portal & 1) as 0 | 1;
      const view = portalView(alignments, t, end);
      const pose = viewPose(view.eye, view.target, params.radius);
      const face = view.target.clone().normalize();
      console.log(
        `${v.name}: tunnel ${v.portal >> 1} (${end ? 'exit' : 'entry'}), bore ${t.length.toFixed(0)} m, ` +
          `at ${(Math.asin(face.y) / DEG).toFixed(4)}, ${(Math.atan2(face.x, face.z) / DEG).toFixed(4)}`,
      );
      portalStation = {
        key: `portal-${v.portal}`,
        label: v.name,
        kind: 'wonder',
        point: view.eye.clone().normalize(),
        facing: pose.heading,
        height: PORTAL_VIEW.height,
        pitch: pose.pitch,
      };
    }
    // A bridge from its side (WP-2.55a).
    if (v.bridge) {
      const records = alignments ? bridgeRecords(alignments) : [];
      let i = v.bridge.index ?? -1;
      if (i < 0) records.forEach((r, k) => (i < 0 || r.length > records[i]!.length ? (i = k) : 0));
      const r = records[i];
      if (!r) {
        console.log(`${v.name}: no bridge ${i} (ALIGNMENTS=…); skipped`);
        continue;
      }
      const R = params.radius;
      const pts = r.line.points;
      const along = pts[pts.length - 1]!.clone().sub(pts[0]!).normalize();
      const up = r.center.clone().normalize();
      const side = up.clone().cross(along).normalize();
      const mid = r.line.deck[Math.floor(r.line.deck.length / 2)]!;
      const target = up.clone().scale(R + mid);
      const eyeDir = up.clone().scale(R).addScaled(side, v.bridge.back).normalize();
      const eye = eyeDir.clone().scale(R + Math.min(...r.line.ground) + 4);
      const pose = viewPose(eye, target, R);
      console.log(
        `${v.name}: bridge ${i}, ${BRIDGE_KIND_NAMES[r.kind] ?? r.kind}, ${r.length.toFixed(0)} m, from ${v.bridge.back} m`,
      );
      portalStation = {
        key: `bridge-${i}-${v.bridge.back}`,
        label: v.name,
        kind: 'wonder',
        point: eyeDir,
        facing: pose.heading,
        height: 4,
        pitch: pose.pitch,
      };
    }
    // A gate from its road (WP-2.39): the settlement at the target, planned as the city layer plans it.
    let gateView: { point: Vec3d; facing: number; gate?: [number, number] } | null = null;
    if ((v.gate || v.green) && target) {
      gateWorld ??= settlementWorld(
        built.graph,
        params.radius,
        {
          height: globalMapSampler(global.height, global.n),
          water: (() => {
            const h = globalMapSampler(global.height, global.n);
            const l = globalMapSampler(global.finish.drainage.lakeDepth, global.n);
            return (d: Readonly<Vec3d>) => h(d) <= 0 || l(d) > 0.5;
          })(),
        },
        (i) => built.world.maps.biome[sp.cells[i]!] ?? 0,
        riverIndex.segments,
        infra.roadLines,
      );
      let si = 0;
      let sd = -Infinity;
      for (let i = 0; i < sp.cells.length; i++) {
        const d = new Vec3d(...settlementPoint(sp, i)).dot(target);
        if (d > sd) {
          sd = d;
          si = i;
        }
      }
      const shore = await shoreTiles(gateWorld, si, (i, keys) =>
        synth.freeboard(keys, synth.highWater(i)),
      );
      const water = shore ? shoreWater(shore) : undefined;
      gateView = v.gate
        ? gateStation(gateWorld, si, built.seed, params.radius, v.gate, water)
        : greenStation(gateWorld, si, built.seed, params.radius, water);
      if (!gateView) {
        console.log(`${v.name}: no road leaves the ring of settlement ${si}; skipped`);
        continue;
      }
      console.log(
        `${v.name}: settlement ${si} (${sp.population[si]} people)` +
          (gateView.gate
            ? `, gate at ${gateView.gate.map((c) => c.toFixed(0)).join(', ')} m`
            : ', on its green'),
      );
    }
    // A mountain from afar over a settlement (WP-2.49): face the highest ground within reach.
    if (v.faceHigh && target) {
      const h = globalMapSampler(global.height, global.n);
      const { east, north } = localFrame(target);
      let top = -Infinity;
      for (let r = 2000; r <= v.faceHigh; r += 1000)
        for (let k = 0; k < 72; k++) {
          const a = (k / 72) * 2 * Math.PI;
          const q = target
            .clone()
            .addScaled(east, (r / params.radius) * Math.sin(a))
            .addScaled(north, (r / params.radius) * Math.cos(a))
            .normalize();
          const z = h(q);
          if (z > top) {
            top = z;
            v.heading = a;
          }
        }
      console.log(
        `${v.name}: highest ground ${top.toFixed(0)} m, heading ${(v.heading / DEG).toFixed(0)}°`,
      );
    }
    const back =
      target && v.observerBack !== undefined
        ? offsetPoint(target, v.heading, -v.observerBack, 0, params.radius).normalize()
        : null;
    const station = portalStation
      ? portalStation
      : v.pose
        ? {
            key: `pose-${v.name}`,
            label: v.name,
            kind: 'wonder' as const,
            point: latLonToDirection(v.pose.lat, v.pose.lon),
            facing: v.pose.heading,
            height: v.pose.height ?? 30,
            pitch: v.pose.pitch,
          }
        : gateView
          ? {
              key: `gate-${v.name}`,
              label: v.name,
              kind: 'wonder' as const,
              point: gateView.point,
              facing: gateView.facing,
              height: v.eyeHeight ?? 3,
              pitch: v.pitch ?? 0,
            }
          : back
            ? {
                key: `view-${v.name}`,
                label: v.name,
                kind: 'wonder' as const,
                point: back,
                facing: v.heading,
                height: v.eyeHeight ?? 30,
                pitch: v.pitch ?? -6 * DEG,
              }
            : v.spot
              ? {
                  key: `spot-${v.spot.kind}`,
                  label: v.spot.kind,
                  kind: 'wonder' as const,
                  point: v.spot.point,
                  facing: v.spot.facing,
                  height: v.spot.height,
                  pitch: v.spot.pitch,
                }
              : v.observer
                ? {
                    key: `tower-${v.name}`,
                    label: v.name,
                    kind: 'wonder' as const,
                    point: v.study ? studyPoint : towerPoint,
                    facing: v.heading,
                    height: v.eyeHeight ?? TOWER_HEIGHT,
                    pitch: v.pitch ?? 0,
                  }
                : null;
    if (station) {
      // OBS_HEIGHT (m above the ground) and OBS_PITCH (deg) override the station's;
      // OBS_HEADING (deg, or 'sun' to face the sun's azimuth) is applied once the sun is set.
      const env = process.env;
      scene.observer.setStation({
        ...station,
        height: env.OBS_HEIGHT ? Number(env.OBS_HEIGHT) : (v.eyeHeight ?? station.height),
        pitch: env.OBS_PITCH ? Number(env.OBS_PITCH) * DEG : (v.pitch ?? station.pitch),
      });
      // OBS_LAT and OBS_LON (deg) move the observer from the station to that spot.
      if (env.OBS_LAT && env.OBS_LON) {
        scene.observer.spot.copy(
          latLonToDirection(Number(env.OBS_LAT) * DEG, Number(env.OBS_LON) * DEG),
        );
      }
      // The clock and the sun follow the observer's spot.
      o.lat = scene.observer.lat;
      o.lon = scene.observer.lon;
    }
    // A portal's eye stands where the road is, under the terrain mesh's coarse ground there, as
    // the app's places list puts it (collision off).
    scene.observer.collide = true;
    // OBS_CLEARANCE (m): the observer's least height over the drawn surface (its default 2 m;
    // the free camera's 0.2, FREE_CLEARANCE), to bring the eye down onto a snowfield (WP-2.47).
    scene.observer.clearance = Number(process.env.OBS_CLEARANCE ?? OBSERVER_MIN_HEIGHT);
    if (v.portal !== undefined && alignments) {
      const t = tunnelRecords(alignments)[v.portal >> 1]!;
      const view = portalView(alignments, t, (v.portal & 1) as 0 | 1);
      scene.observer.setPose(viewPose(view.eye, view.target, params.radius));
      scene.observer.collide = false;
    }
    // A fixed eye above sea level, or over the finest bake's ground, flies through the displayed
    // ground, so the frame does not follow it.
    if (v.pose?.altitude !== undefined || v.pose?.ground !== undefined) {
      const altitude =
        v.pose.altitude ??
        (await bakedGround(latLonToDirection(v.pose.lat, v.pose.lon))) + v.pose.ground!;
      // Before the pose: with collision on it would lift the eye over the coarse ground loaded so far.
      scene.observer.collide = false;
      scene.observer.setPose({ ...v.pose, altitude, fov: v.pose.fov ?? OBSERVER_DEFAULT_FOV });
    }
    scene.beforeDraw = null;
    if (stander) stander.figure.group.visible = false;
    scene.cameraMode = station ? 'observer' : 'free';
    const localAt = (day: number) =>
      withLocalTime(day * DAY, o.lon, (v.localTime ?? 11) * HOUR, params, calendar);
    // MOON_AGE (days; 0 new, 14.8 full) or the view's moonAge moves the view to the day, of the
    // month from its own on, whose moon at the view's time comes closest.
    const wantedAge = process.env.MOON_AGE ? Number(process.env.MOON_AGE) : v.moonAge;
    let day = v.day ?? 0;
    if (wantedAge !== undefined) {
      let best = Infinity;
      for (let d = v.day ?? 0; d < (v.day ?? 0) + 30; d++) {
        const off = Math.abs(moonAge(Math.max(0, localAt(d)), params, calendar) - wantedAge);
        const miss = Math.min(off, SYNODIC_MONTH_DAYS - off);
        if (miss < best) {
          best = miss;
          day = d;
        }
      }
    }
    // The clock starts at the epoch: an early local time on day 0 can fall before it.
    let t = localAt(day);
    if (t < 0) t = localAt(day + 1);
    // SUN_EL (deg) overrides the view's sun elevation; MORNING=1 takes the morning's.
    const wantedElevation = process.env.SUN_EL ? Number(process.env.SUN_EL) * DEG : v.sunElevation;
    if (wantedElevation !== undefined) {
      // Step through the afternoon and evening until the sun sinks to the elevation
      // (back through the morning for the rising sun).
      const up = latLonToDirection(o.lat, o.lon);
      const sun = new Vec3d();
      const solve = (morning: boolean) => {
        for (let k = 0; k < 12 * 60; k++) {
          const h = morning ? 12 - k / 60 : 12 + k / 60;
          let at = withLocalTime(day * DAY, o.lon, h * HOUR, params, calendar);
          if (at < 0) at = withLocalTime(day * DAY + DAY, o.lon, h * HOUR, params, calendar);
          if (sunDirection(at, params, calendar, sun).dot(up) < Math.sin(wantedElevation))
            return at;
        }
        return t;
      };
      let morning = process.env.MORNING ? process.env.MORNING === '1' : v.morning === true;
      if (v.sunSide && v.pose && !process.env.MORNING) {
        // The morning's or the evening's sun, whichever stands nearer SUN_SIDE (deg, default
        // 115) off the view's heading: light from the side and a little behind, so slopes
        // facing it are lit and those turned away shaded.
        const east = new Vec3d(0, 1, 0).cross(up).normalize();
        const north = up.clone().cross(east);
        const side = process.env.SUN_SIDE
          ? Number(process.env.SUN_SIDE) * DEG
          : (v.sunSideAngle ?? 115 * DEG);
        const miss = (m: boolean) => {
          sunDirection(solve(m), params, calendar, sun);
          const az = Math.atan2(sun.dot(east), sun.dot(north));
          const off = Math.abs(
            Math.atan2(Math.sin(az - v.pose!.heading), Math.cos(az - v.pose!.heading)),
          );
          return Math.abs(off - side);
        };
        morning = miss(true) < miss(false);
      }
      t = solve(morning);
      const el = Math.asin(sunDirection(t, params, calendar, sun).dot(up)) / DEG;
      console.log(
        `${v.name}: sun at ${el.toFixed(1)}° (wanted ${(wantedElevation / DEG).toFixed(1)}°)`,
      );
    }
    // The moon and the stars follow the game time.
    scene.gameTime = t;
    scene.planetOrbit = params;
    scene.calendar = calendar;
    {
      const up = latLonToDirection(o.lat, o.lon);
      const moon = moonDirection(t, params, calendar);
      const sun = sunDirection(t, params, calendar, new Vec3d());
      console.log(
        `${v.name}: sun ${(Math.asin(sun.dot(up)) / DEG).toFixed(1)}° up, ` +
          `moon ${moonAge(t, params, calendar).toFixed(1)} days old, ` +
          `${(Math.asin(moon.dot(up)) / DEG).toFixed(1)}° up`,
      );
    }
    sunDirection(t, params, calendar, scene.sun);
    // SUN_HEADING (deg) overrides a view's facing relative to the sun (0 looks into it).
    const sunHeading = process.env.SUN_HEADING
      ? Number(process.env.SUN_HEADING) * DEG
      : v.sunHeading;
    if (target && sunHeading !== undefined && !station) {
      // Face relative to the sun's azimuth at the target, standing back along that heading.
      const east = new Vec3d(0, 1, 0).cross(target).normalize();
      const north = target.clone().cross(east);
      o.heading = Math.atan2(scene.sun.dot(east), scene.sun.dot(north)) + sunHeading;
      const back = v.altitude * Math.tan(Math.min(v.tilt, 70 * DEG));
      const p = offsetPoint(target, o.heading, -back, 0, params.radius);
      o.lat = Math.asin(p.y);
      o.lon = Math.atan2(p.x, p.z);
      console.log(
        `${v.name}: target ${(Math.asin(target.y) / DEG).toFixed(3)}, ${(Math.atan2(target.x, target.z) / DEG).toFixed(3)}, heading ${(o.heading / DEG).toFixed(0)}°`,
      );
    }
    if (station && (process.env.OBS_HEADING || v.face)) {
      const h = process.env.OBS_HEADING ?? v.face!;
      if (h === 'sun' || h === 'moon' || h === 'antisun') {
        // Compass azimuth of the body at the spot: atan2(east, north) of its tangential part.
        const up = scene.observer.spot;
        const east = new Vec3d(0, 1, 0).cross(up).normalize();
        const north = up.clone().cross(east);
        const body = h === 'moon' ? moonDirection(t, params, calendar) : scene.sun;
        scene.observer.heading =
          Math.atan2(body.dot(east), body.dot(north)) + (h === 'antisun' ? Math.PI : 0);
      } else {
        scene.observer.heading = Number(h) * DEG;
      }
    }
    if (v.stand && target && station && !process.env.OBS_HEADING) {
      // Standing: along the road on the road targets, else `sunHeading` clockwise of the sun.
      const up = scene.observer.spot;
      const east = new Vec3d(0, 1, 0).cross(up).normalize();
      const north = up.clone().cross(east);
      scene.observer.heading =
        roadHeadings.get(targetName ?? '') ??
        Math.atan2(scene.sun.dot(east), scene.sun.dot(north)) + (sunHeading ?? 0);
    }
    if (v.stand === 'chase') {
      // The walker's chase camera behind its figure, as the app frames a walk: the figure
      // stands on the drawn surface at the observer's spot, facing its heading.
      stander ??= (() => {
        const walker = new Walker(params.radius);
        walker.groundAt = (d) => scene.terrain.displaySurfaceAt(d);
        const figure = new WalkerFigure(scene.lighting, scene.actorLight);
        scene.actors.add(figure.group);
        return { walker, figure };
      })();
      const { walker, figure } = stander;
      const spot = boreStand?.spot ?? scene.observer.spot.clone();
      const heading = boreStand?.heading ?? scene.observer.heading;
      // In a tunnel, on the layered ground: the highest floor under the bore's crown.
      const layers = scene.terrain.edits?.layers;
      const ground =
        boreStand && layers
          ? new LayeredGround(layers, (d) => scene.terrain.displaySurfaceAt(d), WALKER_INSET)
          : null;
      walker.layersAt = ground ? (d, feet, reach) => ground.at(d, feet, reach) : null;
      const pose = () => {
        walker.setPlace(spot, heading, boreStand ? boreStand.floor + 0.5 : Infinity);
        walker.update(0, scene.chase.target);
      };
      scene.chase.rig = WALKER_RIG;
      scene.chase.stickyLook = true;
      scene.chase.resetView();
      // CHASE_ZOOM, CHASE_YAW and CHASE_PITCH override the view's chase look (WP-2.78: the
      // walker's feet and its shadow in frame).
      const chaseEnv = (k: string) => (process.env[k] ? Number(process.env[k]) : undefined);
      scene.chase.zoom = chaseEnv('CHASE_ZOOM') ?? v.bore?.zoom ?? v.chaseLook?.zoom ?? 1;
      scene.chase.lookYaw = chaseEnv('CHASE_YAW') ?? v.bore?.yaw ?? v.chaseLook?.yaw ?? 0;
      scene.chase.lookPitch = chaseEnv('CHASE_PITCH') ?? v.bore?.pitch ?? v.chaseLook?.pitch ?? 0;
      scene.chase.reset();
      pose();
      figure.group.visible = true;
      scene.cameraMode = 'chase';
      scene.beforeDraw = (eye) => {
        // In a tunnel the first frames may come before the ground there has loaded: the boom
        // starts afresh each frame rather than easing out from where the rock held it.
        if (boreStand) scene.chase.reset();
        pose();
        figure.place(walker, eye);
      };
      if (boreStand) {
        pose();
        scene.chase.update(0);
        const ch = scene.chase;
        console.log(
          `${v.name}: feet ${walker.body.height.toFixed(2)} m (floor ${boreStand.floor.toFixed(2)}), ` +
            `headroom ${walker.body.headroom().toFixed(2)} m; eye ${ch.eye.distanceTo(ch.target.pos).toFixed(2)} m ` +
            `from the head, ${ch.height.toFixed(2)} m over its floor`,
        );
      }
    }
    // The readability figures (WP-2.49, P-037's still 8): the walker and three stand-ins, its
    // spec recolored (its colors' channels turned), on the ground ahead of the eye, facing it;
    // a campfire beside the one at 30 m.
    for (const r of readers) r.figure.group.visible = false;
    if (v.figures) {
      if (readers.length === 0) {
        const turned = (k: number) => (g: BufferGeometry) => {
          const c = g.getAttribute('color') as BufferAttribute;
          const a = c.array as Float32Array;
          for (let i = 0; i < a.length; i += 3) {
            const rgb = [a[i]!, a[i + 1]!, a[i + 2]!];
            for (let j = 0; j < 3; j++) a[i + j] = rgb[(j + k) % 3]!;
          }
          c.needsUpdate = true;
        };
        readers = (
          [
            [10, 1.2, 'walker', null],
            [10, -1.2, 'stand-in 10 m', turned(1)],
            [30, 0, 'stand-in 30 m', turned(2)],
            [60, 0, 'stand-in 60 m', turned(1)],
          ] as const
        ).map(([ahead, right, label, recolor]) => {
          const walker = new Walker(params.radius);
          walker.groundAt = (d) => scene.terrain.displaySurfaceAt(d);
          const figure = new WalkerFigure(scene.lighting, scene.actorLight);
          if (recolor) {
            const g = (figure.group.children[0] as Mesh).geometry.clone();
            recolor(g);
            for (const m of figure.group.children) (m as Mesh).geometry = g;
          }
          scene.actors.add(figure.group);
          return { walker, figure, ahead, right, label };
        });
      }
      const spot = scene.observer.spot.clone();
      const heading = scene.observer.heading;
      const target: ChaseTarget = {
        pos: new Vec3d(),
        forward: new Vec3d(),
        up: new Vec3d(),
        velocity: new Vec3d(),
        onGround: true,
      };
      const placeReaders = (eye: Readonly<Vec3d>) => {
        for (const r of readers) {
          const at = offsetPoint(spot, heading, r.ahead, r.right, params.radius).normalize();
          r.walker.setPlace(at, heading + Math.PI);
          r.walker.update(0, target);
          r.figure.place(r.walker, eye);
          r.figure.group.visible = true;
        }
      };
      scene.beforeDraw = placeReaders;
      const fire = offsetPoint(spot, heading, 30, 3, params.radius).normalize();
      const fireGround = scene.terrain.displaySurfaceAt(fire) ?? 0;
      scene.effects.clear();
      if (!v.noFire)
        scene.effects.spawnPreset('campfire', fire.scale(params.radius + Math.max(0, fireGround)));
    }
    for (const p of passersBy) p.figure.group.visible = false;
    if (v.walkers) {
      while (passersBy.length < v.walkers.length) {
        const walker = new Walker(params.radius);
        walker.groundAt = (d) => scene.terrain.displaySurfaceAt(d);
        const figure = new WalkerFigure(scene.lighting, scene.actorLight);
        scene.actors.add(figure.group);
        passersBy.push({ walker, figure });
      }
      const spot = scene.observer.spot.clone();
      const { heading } = scene.observer;
      const list = v.walkers;
      const walked: ChaseTarget = {
        pos: new Vec3d(),
        forward: new Vec3d(),
        up: new Vec3d(),
        velocity: new Vec3d(),
        onGround: true,
      };
      // Each where it is `s` seconds before the picture, on the ground drawn by then.
      const stand = (s: number) =>
        list.map(({ ahead, right, turn = 0, speed = 0 }, k) => {
          const back = s * speed;
          const at = offsetPoint(
            spot,
            heading,
            ahead - back * Math.cos(turn),
            right - back * Math.sin(turn),
            params.radius,
          ).normalize();
          const { walker } = passersBy[k]!;
          walker.setPlace(at, heading + turn);
          walker.update(0, walked);
          return { id: k, feet: walker.feet(), radius: 0.35, height: 1.8 };
        });
      const on = scene.passers.enabled;
      scene.beforeDraw = (eye) => {
        // The steps that led there, which their wakes come from.
        scene.passers.enabled = false;
        scene.passers.update(eye, 0);
        scene.passers.enabled = on;
        for (let k = 180; k >= 0; k--) {
          scene.passers.set(stand(k / 60));
          scene.passers.update(eye, 1 / 60);
        }
        list.forEach((_, k) => {
          const { walker, figure } = passersBy[k]!;
          figure.place(walker, eye);
          figure.group.visible = true;
        });
      };
    } else scene.passers.set(null);
    scene.terrain.land.seasonPhase.value = seasonPhase(t, params, calendar);
    // HOURS shifts only the clouds' clock (to see them move with the sun held fixed).
    const cloudTime = t + Number(process.env.HOURS ?? 0) * HOUR;
    scene.clouds.time.value = cloudTime;
    weatherAt(cloudTime, process.env.WEATHER ? preset : (v.weather ?? preset));
    scene.volumetrics.cirrus.value = process.env.CIRRUS
      ? Number(process.env.CIRRUS)
      : (v.cirrus ?? 0.5);
    if (waterSurface) {
      const placed = scene.beforeDraw as ((eye: Vec3d) => void) | null;
      scene.beforeDraw = (eye) => {
        placed?.(eye);
        if (waterWind) {
          const [speed = 0, toward = 90] = waterWind;
          const { east, north } = localFrame(eye.clone().normalize());
          waterSurface.wind = east
            .scale(speed * Math.sin(toward * DEG))
            .addScaled(north, speed * Math.cos(toward * DEG));
        }
        // At time 0 in every frame but a film's, so that a still is the same each time.
        waterSurface.update(waterEye.copy(eye), waterClock);
      };
    } else if (process.env.WATER_TIDE) {
      const placed = scene.beforeDraw as ((eye: Vec3d) => void) | null;
      scene.beforeDraw = (eye) => {
        placed?.(eye);
        scene.paintTide(eye, waterTides[0]!);
      };
    }
    if (waterMist) {
      const placed = scene.beforeDraw as ((eye: Vec3d) => void) | null;
      scene.beforeDraw = (eye) => {
        placed?.(eye);
        waterMist.update(eye, 0);
      };
    }
    scene.volumetrics.reset();
    scene.clouds.enabled.value = process.env.CLOUDS === '0' ? 0 : 1;
    // RIVERS=x sets how strongly sub-pixel rivers are drawn (0 = their true pixel fraction).
    if (process.env.RIVERS) scene.terrain.riverStyle.legibility.value = Number(process.env.RIVERS);
    // NATURAL=0 draws rivers with smooth banks.
    if (process.env.NATURAL === '0') scene.terrain.riverStyle.natural.value = 0;
    // PROFILE=0 draws roads plain, without the road profile of WP-2.30.
    if (process.env.PROFILE === '0') scene.terrain.roadStyle.profile.value = 0;
    // LAND_DETAIL=0 takes the albedo's detail noise out (its strength; 1 by default), to tell
    // the noise's pattern from the facets' (WP-2.40c).
    if (process.env.LAND_DETAIL) scene.terrain.land.detail.value = Number(process.env.LAND_DETAIL);
    // COVER_DEBUG=1 draws the covers (rock red, snow green, bare ice blue), 2 the ground's own
    // vertex color, unlit (WP-2.44).
    scene.terrain.debugCover.value = Number(process.env.COVER_DEBUG ?? 0);
    // TEMP_OFFSET (°C) shifts every surface temperature: −30 puts snow on most ground.
    scene.terrain.land.temperatureOffset.value = process.env.TEMP_OFFSET
      ? Number(process.env.TEMP_OFFSET)
      : (v.tempOffset ?? 0);
    // FARMLAND=0 leaves the fields out.
    scene.terrain.land.farmland.value = process.env.FARMLAND === '0' ? 0 : 1;
    // SHELL=0 leaves the forests' canopy shell out; TREE_NEAR and TREE_EDGE set the mesh
    // trees' and the impostors' ranges (m; WP-2.50); SHELL_TIERS=0 keeps the shell as before
    // WP-2.50 (the understory under the near trees, full height beyond them).
    scene.terrain.canopy.enabled.value = process.env.SHELL === '0' ? 0 : 1;
    // CANOPY_PAINT=0 shades the shell as before WP-2.50's painted clumps.
    scene.terrain.canopy.paint.value = process.env.CANOPY_PAINT === '0' ? 0 : 1;
    if (process.env.TREE_NEAR) scene.forest.meshRange.value = Number(process.env.TREE_NEAR);
    if (process.env.TREE_EDGE) scene.forest.impostorRange.value = Number(process.env.TREE_EDGE);
    scene.terrain.canopy.tiers.value = process.env.SHELL_TIERS === '0' ? 0 : 1;
    // HEDGES=x hedges that share of field boundaries wherever there are fields.
    if (process.env.HEDGES) scene.forest.hedgeShareOverride = Number(process.env.HEDGES);
    // DETAIL=1 adds the instanced trees and buildings (off in the map view).
    // A view's own detail flag turns them on unless DETAIL=0.
    scene.forest.enabled = scene.structures.enabled =
      process.env.DETAIL === '1' || (v.detail === true && process.env.DETAIL !== '0');
    // A view at a new place begins with no trees placed. The forest keeps the parts the eye has
    // been near, whole or cut down to their crests, where a layer new at this place would place
    // them for the far ring alone (2027-01-01); those also hold the hedge, riverside and landmark
    // trees on crests. So a still would follow the order of the views round one site, and the
    // art loop's captures must not. Views of one place (another hour, another sky) keep their trees.
    const stands = [
      o.lat,
      o.lon,
      v.altitude,
      o.tilt,
      o.heading,
      scene.observer.lat,
      scene.observer.lon,
      v.pose?.altitude ?? v.pose?.ground ?? v.pose?.height ?? '',
    ].join();
    if (stands !== stood) scene.forest.clear();
    stood = stands;
    // Render until the terrain has loaded everything this view wants.
    let stable = 0;
    let last = '';
    // Frames with nothing in flight but slots still to build: the frame's build budget may go to
    // the other layers for some frames on a slow machine, so the cut gets some more.
    let held = 0;
    const t0 = performance.now();
    for (let f = 0; f < 400 && stable < 3; f++) {
      // The camera clamps to 2 km above the highest terrain until the ground under it
      // has loaded; ask for the view's altitude again every frame.
      o.altitude = o.targetAltitude = v.altitude;
      scene.render(0);
      await gpu.finish();
      await new Promise((r) => setTimeout(r, 2));
      const s = scene.terrain.stats;
      const sig = `${s.drawn}/${s.deepest}/${s.meshes}`;
      if (process.env.DEBUG) console.log(v.name, f, JSON.stringify(s), o.tilt, o.altitude);
      const treesPending =
        (scene.forest.group.visible ? scene.forest.stats.pending : 0) +
        (scene.structures.group.visible ? scene.structures.stats.pending : 0) +
        (scene.cities.group.visible ? scene.cities.stats.pending : 0) +
        (scene.groundCover.group.visible ? scene.groundCover.stats.pending : 0) +
        (scene.forestFloor.group.visible ? scene.forestFloor.stats.pending : 0) +
        (scene.bridges.group.visible ? (scene.bridges.stats.pending ?? 0) : 0) +
        scene.sites.stats.pending +
        (scene.fieldBoundaries.group.visible ? scene.fieldBoundaries.stats.pending : 0) +
        (waterSurface?.stats.pending ?? 0) +
        // A software driver bakes past the woods' patience; the towns' trees wait for the last of them.
        (scene.forest.grown && !scene.forest.grown.baker.failed
          ? scene.forest.grown.baker.left
          : 0);
      const idle = s.pending === 0 && treesPending === 0;
      if (idle && s.settling > 0) held++;
      stable = idle && (s.settling === 0 || held > 60) && sig === last ? stable + 1 : 0;
      last = sig;
      if (f === 399)
        console.log(
          `${v.name}: did not settle: terrain ${s.pending}, settling ${s.settling}, trees ${scene.forest.stats.pending}, ` +
            `towns ${scene.cities.stats.pending} (grown ${scene.grown.stats.pending}), cover ${scene.groundCover.stats.pending}, floor ${scene.forestFloor.stats.pending}`,
        );
    }
    // The grass computed before a town was planned stands on its paving until the field has been
    // taken again, 2 ms a frame: far too long over a software driver. Off and on takes it whole.
    if (scene.grass.enabled && scene.grass.group.visible)
      for (const on of [false, true, true, true]) {
        scene.grass.enabled = on;
        scene.render(0);
        await gpu.finish();
      }
    // STEP_ON=m (WP-2.225): once all stands, the observer walks on that far and a frame is drawn with
    // no time to build anything: what a walker sees while the finer cells are still under way.
    if (process.env.STEP_ON && station) {
      const { budgetMs } = scene.builds;
      scene.builds.budgetMs = 0;
      scene.observer.walk(Number(process.env.STEP_ON), 0);
      for (let k = 0; k < 2; k++) {
        scene.render(0);
        await gpu.finish();
      }
      scene.builds.budgetMs = budgetMs;
      console.log(`${v.name}: walked on, ${scene.grown.stats.pending} cells to build`);
    }
    // COVER_COUNT=r1,r2 (the WP-2.79 follow-up, D-388): the cover items round the observer's
    // spot within each radius (m) along the ground, the bushes apart, printed per view.
    if (process.env.COVER_COUNT) {
      const R = params.radius;
      const spot = scene.observer.spot.clone().normalize();
      const eye = spot.clone().scale(R);
      for (const r of process.env.COVER_COUNT.split(',').map(Number)) {
        let all = 0;
        let bushes = 0;
        // Reached in 3D from sea level, so up to 9 km of ground height; counted along the ground.
        scene.groundCover.forEachItemNear(eye, r + 9000, (_id, kind, base) => {
          if (Math.acos(Math.min(1, base.clone().normalize().dot(spot))) * R > r) return;
          all++;
          if (kind === 'cover-bush' || kind === 'cover-bush-dry') bushes++;
        });
        console.log(`${v.name}: cover within ${r} m: ${all} items, ${bushes} bushes`);
      }
    }
    // CLOSEUP=kind (WP-2.54b): an observer view stands CLOSEUP_DIST m (3) from the nearest
    // cover item whose kind starts with `kind` (cover-bush, cover-boulder, cover-log...), on
    // the side it came from, looking at the item's middle, and settles again.
    // CLOSEUP_MIN (m) the least height of the item.
    const closeup = process.env.CLOSEUP;
    const closeupMin = Number(process.env.CLOSEUP_MIN ?? 0);
    if (closeup && station) {
      const R = params.radius;
      const eye = scene.observer.spot.clone().scale(R);
      // With a `cover0` treatment, an item placed before WP-2.54b too: the cover placed
      // without the understory while the item is chosen.
      const parts = coverPaintParts();
      const settleCover = async () => {
        for (let f = 0; f < 100; f++) {
          scene.render(0);
          await gpu.finish();
          if (f > 3 && scene.groundCover.stats.pending === 0) break;
        }
      };
      if (treatments.some((t) => t.split('+').includes('cover0'))) {
        setCoverPaint(false);
        await settleCover();
      }
      let best: Vec3d | null = null;
      let bestHeight = 0;
      let bestD = Infinity;
      scene.groundCover.forEachItemNear(eye, 400, (_id, kind, base, h) => {
        const d = base.distanceTo(eye);
        if (!kind.startsWith(closeup) || d < 4 || d >= bestD || h < closeupMin) return;
        best = base.clone();
        bestD = d;
        bestHeight = h;
        console.log(`${v.name}: closeup ${kind} at ${d.toFixed(1)} m, ${h.toFixed(2)} m tall`);
      });
      setCoverPaint(parts);
      await settleCover();
      if (best) {
        const item = (best as Vec3d).clone().normalize();
        const { east, north } = localFrame(item);
        const away = scene.observer.spot.clone().sub(item);
        const back = Math.atan2(away.dot(east), away.dot(north));
        const dist = Number(process.env.CLOSEUP_DIST ?? 3);
        // The observer's own eye, without the walker (a chase view's figure stays behind).
        scene.cameraMode = 'observer';
        scene.beforeDraw = null;
        if (stander) stander.figure.group.visible = false;
        const eyeHeight = Math.max(OBSERVER_MIN_HEIGHT, Number(process.env.OBS_HEIGHT ?? 2));
        scene.observer.place(
          offsetPoint(item, back, dist, 0, R),
          back + Math.PI,
          -Math.atan2(eyeHeight - bestHeight * 0.5, dist),
          eyeHeight,
        );
        for (let f = 0; f < 200; f++) {
          scene.render(0);
          await gpu.finish();
          await new Promise((r) => setTimeout(r, 2));
          const pending =
            scene.terrain.stats.pending +
            scene.groundCover.stats.pending +
            scene.forestFloor.stats.pending +
            scene.forest.stats.pending;
          if (f > 20 && pending === 0) break;
        }
      } else console.log(`${v.name}: no ${closeup} within 400 m`);
    }
    if (v.opening || process.env.OPENINGS === '1')
      console.log(
        `${v.name}: openings ${JSON.stringify(scene.terrain.stats.openings)}, ` +
          `${scene.terrain.stats.mouthLeaves} leaves with the discard`,
      );
    // CRACKS=1 (WP-2.35a): the benchmark's crack check on the settled view, the tiles drawn with
    // the tunnels' and the openings' interiors over magenta: a pixel that looks through an
    // opening must find its interior. A failing view saves crack-<name>.png.
    if (process.env.CRACKS === '1') {
      const checks = new ImageChecks(head.renderer, width, height);
      const c = await checks.after(scene, scene.observer.eye, params.radius, undefined, [
        scene.tunnels.group,
        scene.openings.group,
      ]);
      console.log(`${v.name}: ${c.cracks} crack pixels of ${c.mustHit} that must show ground`);
      if (c.cracks > 0 && checks.last)
        writeFileSync(
          join(outDir, `crack-${v.name}.png`),
          encodePng(width, height, checks.last.tiles.rgb),
        );
      checks.dispose();
    }
    // OBS_EYE (m): once the view has loaded, the observer's eye that far over the ground (the
    // finest facets), as a free camera skimming a snowfield; the observer's clamp (collision,
    // OBS_CLEARANCE) then keeps it over the drawn surface (WP-2.47).
    if (process.env.OBS_EYE && scene.cameraMode === 'observer') {
      const ob = scene.observer;
      const ground = scene.terrain.displaySurfaceAt(ob.spot, false) ?? 0;
      ob.setPose({ ...ob.pose, altitude: ground + Number(process.env.OBS_EYE) });
      for (let f = 0; f < 3; f++) {
        scene.render(0);
        await gpu.finish();
      }
    }
    if (process.env.SHADOW_LIVE === '1') {
      // SHADOW_LIVE=1: the mountain shadows as the app bakes them, a pass per frame while the
      // view settled (and until the last grid is published), to compare with the bake in one go.
      let frames = 0;
      while (scene.shadows.busy && frames++ < 600) scene.render(1 / 60);
      for (let f = 0; f < 60; f++) scene.render(1 / 60);
      const st = scene.shadows.stats;
      console.log(
        `  shadows live: ${st.bakes} grids in ${st.passes} passes, ${st.sourceRows} rows of tile heights, ` +
          `${frames} more frames, strength ${scene.shadows.strength.value.toFixed(2)}`,
      );
    } else {
      // The mountain shadows in one go for the settled view; the app spreads the passes over frames.
      const e = scene.lighting.eye.value;
      scene.shadows.reset();
      scene.shadows.exaggeration = exaggeration;
      scene.shadows.bake(head.renderer, new Vec3d(e.x, e.y, e.z), scene.sun);
    }
    {
      // LIGHTNING=<s> shows a strike to the ground that many seconds after it began, ahead of
      // the camera at LIGHTNING_KM (default 4) and LIGHTNING_SIDE degrees off the view's
      // heading (default 0); LIGHTNING_SEED picks its shape. CAM_VEL=<forward>[,<right>[,<up>]]
      // (m/s) gives the camera a velocity for the particles' streaks.
      const e = scene.lighting.eye.value;
      const eye = new Vec3d(e.x, e.y, e.z);
      const up = eye.clone().normalize();
      // The camera looks along −Z of its world matrix.
      const m = scene.camera.matrixWorld.elements;
      const forward = new Vec3d(-m[8]!, -m[9]!, -m[10]!).normalize();
      const level = forward.clone().addScaled(up, -forward.dot(up)).normalize();
      const right = level.clone().cross(up);
      const age = Number(process.env.LIGHTNING ?? 0);
      if (age > 0) {
        const side = Number(process.env.LIGHTNING_SIDE ?? 0) * DEG;
        const range = Number(process.env.LIGHTNING_KM ?? 4) * KM;
        const place = eye
          .clone()
          .addScaled(level, range * Math.cos(side))
          .addScaled(right, range * Math.sin(side));
        scene.lightning.forced = {
          strike: strikeAtPlace(place, Number(process.env.LIGHTNING_SEED ?? 7)),
          age,
        };
      }
      if (process.env.CAM_VEL && scene.precipitation) {
        const [f = 0, r = 0, u = 0] = process.env.CAM_VEL.split(',').map(Number);
        scene.precipitation.velocityOverride = new Vec3d()
          .addScaled(forward, f)
          .addScaled(right, r)
          .addScaled(up, u);
      }
    }
    scene.render(0);
    if (scene.precipitation) {
      const p = scene.precipitation;
      const kinds = (['rain', 'snow', 'dust'] as const).filter((k) => p.counts[k] > 0);
      if (kinds.length > 0) {
        console.log(
          `  particles ${v.name}: ` +
            kinds.map((k) => `${k} ${p.levels[k].toFixed(2)} → ${p.counts[k]}`).join(', '),
        );
      }
    }
    if (scene.lightning.current) {
      const b = scene.lightning.bolt;
      console.log(
        `  lightning ${v.name}: flash ${scene.lightning.intensity.toFixed(2)}` +
          (b
            ? `, bolt ${b.segments} segments, ${b.height.toFixed(0)} m, ` +
              `${(100 * scene.lightning.boltShowing).toFixed(0)}% showing past the cloud`
            : ''),
      );
    }
    // PERF=n: time n more frames of the loaded view (CPU in scene.render, and until the GPU is done).
    // FLICKER=n: n frames at 30 fps with the view turning slowly (as when dragging),
    // logging terrain statistics and the lower half's brightness per frame.
    const flicker = Number(process.env.FLICKER ?? 0);
    for (let f = 0; f < flicker; f++) {
      // FLICKER_TURN: radians per frame (default 0.004, about 7°/s).
      const turn = Number(process.env.FLICKER_TURN ?? 0.004);
      if (scene.cameraMode === 'observer') scene.observer.heading += turn;
      else o.heading += turn;
      // FLICKER_FORWARD (−1..1) moves the observer along the view, FLICKER_CLIMB (−1..1) climbs,
      // FLICKER_BOOST=1 moves five times faster;
      // PREFETCH=0 turns the terrain's prefetch off, to compare.
      scene.observer.input.forward = Number(process.env.FLICKER_FORWARD ?? 0);
      scene.observer.input.climb = Number(process.env.FLICKER_CLIMB ?? 0);
      scene.observer.input.boost = process.env.FLICKER_BOOST === '1' ? 1 : 0;
      scene.terrain.prefetch.enabled = process.env.PREFETCH !== '0';
      scene.render(1 / 30);
      await gpu.finish();
      const px = await head.readRgb();
      let sum = 0;
      for (let i = (px.length / 2) | 0; i < px.length; i++) sum += px[i]!;
      const s = scene.terrain.stats;
      console.log(
        `  frame ${f}: lower mean ${(sum / (px.length / 2)).toFixed(1)}, drawn ${s.drawn}, visited ${s.visited}, deepest ${s.deepest}, meshes ${s.meshes}, data ${s.dataTiles}, pending ${s.pending}, generated ${s.generated}, waiting ${s.waiting}, bubble ${s.bubbleReady}/${s.bubble}, ahead ${s.ahead}`,
      );
    }
    if (process.env.COUNTS === '1') console.log(frameCounts(head.renderer, () => scene.render(0)));
    const perfFrames = Number(process.env.PERF ?? 0);
    if (perfFrames > 0) {
      await gpu.finish();
      let cpu = 0;
      const p0 = performance.now();
      const parts: Record<string, number> = {};
      const wrap = (obj: Record<string, unknown>, name: string, label: string) => {
        const fn = obj[name] as (...a: unknown[]) => unknown;
        obj[name] = (...a: unknown[]) => {
          const q0 = performance.now();
          const r = fn.apply(obj, a);
          parts[label] = (parts[label] ?? 0) + performance.now() - q0;
          return r;
        };
        return () => (obj[name] = fn);
      };
      const unwrap = [
        wrap(scene.terrain as unknown as Record<string, unknown>, 'update', 'terrain'),
        wrap(scene.forest as unknown as Record<string, unknown>, 'update', 'forest'),
        wrap(scene.structures as unknown as Record<string, unknown>, 'update', 'buildings'),
        wrap(scene.fieldBoundaries as unknown as Record<string, unknown>, 'update', 'boundaries'),
        wrap(head.renderer as unknown as Record<string, unknown>, 'render', 'three'),
      ];
      const { Session } = await import('node:inspector/promises');
      const session = process.env.PROF ? new Session() : null;
      if (session) {
        session.connect();
        await session.post('Profiler.enable');
        await session.post('Profiler.start');
      }
      const frameCpu: number[] = [];
      // PERF_MOVE=<m/s>: the observer flies forward at that speed, a frame of 1/30 s each, and
      // the boundaries' main-thread time is logged per frame (WP-2.64c's stutter).
      const move = Number(process.env.PERF_MOVE ?? 0);
      const layerMs: number[] = [];
      const buildMs: number[] = [];
      const controlMs: number[] = [];
      if (move > 0) {
        scene.observer.manualSpeed = move;
        scene.observer.input.forward = 1;
      }
      for (let f = 0; f < perfFrames; f++) {
        const c0 = performance.now();
        scene.render(move > 0 ? 1 / 30 : 0);
        frameCpu.push(performance.now() - c0);
        layerMs.push(scene.fieldBoundaries.stats.ms);
        buildMs.push(scene.fieldBoundaries.stats.buildMs ?? 0);
        // A control: the same fixed piece of work each frame, so a stall of the main thread
        // (the software renderer's threads take the cores) shows apart from the layer's own.
        {
          const k0 = performance.now();
          let acc = 0;
          for (let i = 0; i < 20000; i++) acc += Math.sqrt(i + acc * 1e-9);
          controlMs.push(performance.now() - k0 + (acc < 0 ? 1 : 0));
        }
        cpu += frameCpu[f]!;
        await gpu.finish();
      }
      if (move > 0) {
        scene.observer.input.forward = 0;
        scene.observer.manualSpeed = null;
      }
      {
        const sorted = [...layerMs].sort((a, b) => a - b);
        console.log(
          `  boundaries per frame: median ${sorted[sorted.length >> 1]!.toFixed(2)} ms, ` +
            `p90 ${sorted[Math.floor(sorted.length * 0.9)]!.toFixed(2)} ms, max ${sorted[sorted.length - 1]!.toFixed(2)} ms, ` +
            `${layerMs.filter((x) => x > 0.5).length} of ${layerMs.length} frames over 0.5 ms` +
            (move > 0 ? ` (moving ${move} m/s)` : ' (still)'),
        );
        // The same less the chunks' builds, which run on the shared build budget.
        const rest = layerMs.map((x, i) => x - buildMs[i]!).sort((a, b) => a - b);
        console.log(
          `  boundaries per frame less builds: median ${rest[rest.length >> 1]!.toFixed(2)} ms, ` +
            `max ${rest[rest.length - 1]!.toFixed(2)} ms, ${rest.filter((x) => x > 0.5).length} over 0.5 ms; ` +
            `builds max ${Math.max(...buildMs).toFixed(2)} ms in ${buildMs.filter((x) => x > 0.05).length} frames`,
        );
        const ctl = [...controlMs].sort((a, b) => a - b);
        console.log(
          `  control work per frame: median ${ctl[ctl.length >> 1]!.toFixed(2)} ms, max ${ctl[ctl.length - 1]!.toFixed(2)} ms, ` +
            `${controlMs.filter((x) => x > ctl[ctl.length >> 1]! + 0.5).length} frames stalled over 0.5 ms`,
        );
      }
      frameCpu.sort((a, b) => a - b);
      console.log(
        `  CPU per frame: median ${frameCpu[frameCpu.length >> 1]!.toFixed(1)} ms, max ${frameCpu[frameCpu.length - 1]!.toFixed(1)} ms`,
      );
      const wall = (performance.now() - p0) / perfFrames;
      if (session) {
        const { profile } = await session.post('Profiler.stop');
        writeFileSync(process.env.PROF!, JSON.stringify(profile));
        session.disconnect();
      }
      for (const u of unwrap) u();
      const counts: Record<string, number[]> = { river: [], road: [], light: [] };
      scene.terrain.group.traverseVisible((m) => {
        if (!(m as { isMesh?: boolean }).isMesh) return;
        for (const k of ['river', 'road', 'light'])
          counts[k]!.push(m.userData[`${k}Count`] as number);
      });
      console.log(
        '  loops per mesh (mean/max): ' +
          Object.entries(counts)
            .map(
              ([k, c]) =>
                `${k} ${(c.reduce((a, b) => a + b, 0) / Math.max(1, c.length)).toFixed(0)}/${Math.max(0, ...c)}`,
            )
            .join(', '),
      );
      console.log(
        '  CPU parts: ' +
          Object.entries(parts)
            .map(([k, ms]) => `${k} ${(ms / perfFrames).toFixed(1)}`)
            .join(', '),
      );
      const fb = scene.fieldBoundaries.stats;
      console.log(
        `  boundaries: ${fb.chunks} chunks, ${fb.instances} instances (${fb.near} near, ${fb.far} far, ${fb.marks} marks), ` +
          `${(fb.triangles / 1e6).toFixed(3)} M tris, ${fb.faces} faces (${fb.faceTriangles} tris), ${fb.draws} draws, ` +
          `last copy ${fb.copyMs.toFixed(2)} ms`,
      );
      console.log(
        `  perf ${v.name}: ${wall.toFixed(1)} ms/frame, CPU ${(cpu / perfFrames).toFixed(1)} ms, ` +
          drawStats(scene),
      );
    }
    // PERF_SKY=n: n rounds of the frame with the sky from its LUT and from the march per pixel
    // that it replaced, interleaved; prints the median ms per frame of each.
    const skyRounds = Number(process.env.PERF_SKY ?? 0);
    if (skyRounds > 0) {
      const sky = scene.lighting.atmosphere.sky;
      const times: Record<string, number[]> = { lut: [], march: [] };
      for (let round = -1; round < skyRounds; round++) {
        for (const mode of ['lut', 'march'] as const) {
          sky.forceMarch = mode === 'march';
          scene.render(0);
          await gpu.finish();
          const q0 = performance.now();
          scene.render(0);
          await gpu.finish();
          // Round −1 compiles and bakes.
          if (round >= 0) times[mode]!.push(performance.now() - q0);
        }
      }
      sky.forceMarch = false;
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
      console.log(
        `  sky ${v.name}: LUT ${median(times.lut!).toFixed(1)} ms/frame, march ${median(times.march!).toFixed(1)} ms/frame ` +
          `(medians of ${skyRounds}); ${sky.bakes} bakes so far`,
      );
      scene.render(0);
      await gpu.finish();
    }
    // PERF_POST=n: n rounds of the frame drawn directly, through the bare pipeline (every stage
    // off), through the pipeline as configured, and with the volumetric source on, interleaved
    // so that other load on the machine falls on all four alike. Prints the median ms per frame.
    const postRounds = Number(process.env.PERF_POST ?? 0);
    if (postRounds > 0 && scene.pipeline) {
      const pipeline = scene.pipeline;
      const saved = {
        post: scene.postEnabled,
        bloom: pipeline.bloom,
        grading: pipeline.grading,
        grain: pipeline.grain,
        dither: pipeline.dither,
        volumetrics: pipeline.volumetricsEnabled,
      };
      const source = pipeline.volumetrics;
      pipeline.volumetrics ??= heightFogTestSource({
        eye: scene.lighting.eye,
        radius: params.radius,
      });
      const stages = (on: boolean) => {
        pipeline.bloom = on && saved.bloom;
        pipeline.grading = on && saved.grading;
        pipeline.grain = on && saved.grain;
        pipeline.dither = on && saved.dither;
      };
      const modes: [string, () => void][] = [
        ['direct', () => (scene.postEnabled = false)],
        [
          'bare',
          () => ((scene.postEnabled = true), stages(false), (pipeline.volumetricsEnabled = false)),
        ],
        ['pipeline', () => (stages(true), (pipeline.volumetricsEnabled = false))],
        ['volumetric', () => (pipeline.volumetricsEnabled = true)],
      ];
      const times: Record<string, number[]> = {};
      for (let round = -1; round < postRounds; round++) {
        for (const [name, set] of modes) {
          set();
          scene.render(0);
          await gpu.finish();
          const q0 = performance.now();
          scene.render(0);
          await gpu.finish();
          // Round −1 compiles each mode's shaders.
          if (round >= 0) (times[name] ??= []).push(performance.now() - q0);
        }
      }
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
      console.log(
        `  post ${v.name}: ` +
          modes
            .map(
              ([name]) =>
                `${name} ${median(times[name]!).toFixed(1)} (least ${Math.min(...times[name]!).toFixed(1)})`,
            )
            .join(', ') +
          ` ms/frame (median of ${postRounds}); passes ${pipeline.stats.passes}, targets ${pipeline.stats.targets}`,
      );
      scene.postEnabled = saved.post;
      stages(true);
      pipeline.volumetricsEnabled = saved.volumetrics;
      pipeline.volumetrics = source;
      scene.render(0);
      await gpu.finish();
    }
    // PERF_VOL=n: n rounds of the frame without the volumetrics and with them under each
    // weather of PERF_WEATHER (default clear,fair,overcast,storm) at each quality, interleaved
    // like PERF_POST. Prints the median ms per frame and what each adds over the frame without.
    const volRounds = Number(process.env.PERF_VOL ?? 0);
    if (volRounds > 0 && scene.pipeline) {
      const pipeline = scene.pipeline;
      const saved = {
        enabled: pipeline.volumetricsEnabled,
        quality: scene.volumetrics.quality,
        scale: pipeline.volumetricScale,
      };
      const kinds = (process.env.PERF_WEATHER ?? 'clear,fair,overcast,storm').split(
        ',',
      ) as WeatherPreset[];
      const show = (kind: WeatherPreset) => {
        weatherAt(cloudTime, kind);
        scene.clouds.bake(head.renderer, (bakeClock += 1e9));
      };
      const levels = ['low', 'medium', 'high'] as const;
      const modes: [string, () => void][] = [];
      for (const kind of kinds) {
        modes.push([
          `${kind}/off`,
          () => {
            // Without the volumetrics and without the shell that would stand in for them.
            show(kind);
            pipeline.volumetricsEnabled = false;
            scene.clouds.shellEnabled = false;
          },
        ]);
        for (const quality of levels) {
          modes.push([
            `${kind}/${quality}`,
            () => {
              show(kind);
              pipeline.volumetricsEnabled = true;
              scene.clouds.shellEnabled = true;
              scene.volumetrics.quality = quality;
            },
          ]);
        }
      }
      const times: Record<string, number[]> = {};
      for (let round = -1; round < volRounds; round++) {
        for (const [name, set] of modes) {
          set();
          // A new quality's shader is compiled and drawn a few frames before the source may
          // rest in clear air; the weather's coverage is baked.
          for (let k = 0; k < 3; k++) {
            scene.render(0);
            await gpu.finish();
          }
          const q0 = performance.now();
          scene.render(0);
          await gpu.finish();
          if (round >= 0) (times[name] ??= []).push(performance.now() - q0);
        }
      }
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
      console.log(
        `  volumetrics ${v.name} (median of ${volRounds}, ms/frame): ` +
          kinds
            .map((kind) => {
              const off = median(times[`${kind}/off`]!);
              return (
                `${kind}: off ${off.toFixed(1)}, ` +
                levels
                  .map((l) => `${l} ${(median(times[`${kind}/${l}`]!) - off).toFixed(1)}`)
                  .join(', ')
              );
            })
            .join('; '),
      );
      pipeline.volumetricsEnabled = saved.enabled;
      scene.clouds.shellEnabled = true;
      scene.volumetrics.quality = saved.quality;
      pipeline.volumetricScale = saved.scale;
      weatherAt(cloudTime);
      scene.clouds.bake(head.renderer, (bakeClock += 1e9));
      scene.render(0);
      await gpu.finish();
    }
    // PERF_PRECIP=n: n rounds of the frame without the particles and with them, interleaved
    // like PERF_POST (the overlay pass exists only with them); prints the median ms per frame.
    const precipRounds = Number(process.env.PERF_PRECIP ?? 0);
    if (precipRounds > 0 && scene.precipitation) {
      const p = scene.precipitation;
      const modes: [string, () => void][] = [
        ['without', () => (p.enabled = false)],
        ['with', () => (p.enabled = true)],
      ];
      const times: Record<string, number[]> = {};
      for (let round = -1; round < precipRounds; round++) {
        for (const [name, set] of modes) {
          set();
          scene.render(0);
          await gpu.finish();
          const q0 = performance.now();
          scene.render(0);
          await gpu.finish();
          // Round −1 compiles each mode's shaders.
          if (round >= 0) (times[name] ??= []).push(performance.now() - q0);
        }
      }
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
      console.log(
        `  precipitation ${v.name}: ` +
          modes
            .map(
              ([name]) =>
                `${name} ${median(times[name]!).toFixed(1)} (least ${Math.min(...times[name]!).toFixed(1)})`,
            )
            .join(', ') +
          ` ms/frame (median of ${precipRounds}); instances rain ${p.counts.rain}, snow ${p.counts.snow}, dust ${p.counts.dust}`,
      );
    }
    // PERF_SHADOW=n: n rounds of the frame without the mountain shadows' lookup and the snow's
    // glints, with the lookup, and with both, interleaved like PERF_POST. Nothing is baked
    // meanwhile (the view is still), so this is the cost per shaded fragment.
    const shadowRounds = Number(process.env.PERF_SHADOW ?? 0);
    if (shadowRounds > 0) {
      const land = scene.terrain.land;
      const modes: [string, () => void][] = [
        ['neither', () => ((scene.shadows.enabled = false), (land.sparkle.value = 0))],
        ['shadows', () => ((scene.shadows.enabled = true), (land.sparkle.value = 0))],
        ['shadows and sparkle', () => ((scene.shadows.enabled = true), (land.sparkle.value = 1))],
      ];
      const times: Record<string, number[]> = {};
      for (let round = -1; round < shadowRounds; round++) {
        for (const [name, set] of modes) {
          set();
          scene.render(0);
          await gpu.finish();
          const q0 = performance.now();
          scene.render(0);
          await gpu.finish();
          if (round >= 0) (times[name] ??= []).push(performance.now() - q0);
        }
      }
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
      console.log(
        `  shadow ${v.name}: ` +
          modes
            .map(
              ([name]) =>
                `${name} ${median(times[name]!).toFixed(1)} (least ${Math.min(...times[name]!).toFixed(1)})`,
            )
            .join(', ') +
          ` ms/frame (median of ${shadowRounds}); strength ${scene.shadows.strength.value.toFixed(2)}, bake passes ${scene.shadows.stats.passes}`,
      );
      land.sparkle.value = process.env.SPARKLE === '0' ? 0 : 1;
      scene.render(0);
      await gpu.finish();
    }
    // TREATMENTS (WP-2.49): the view once per treatment, a few frames to settle each.
    const shots = treatments.length > 0 ? treatments : [''];
    const grass0 = (process.env.GRASS ?? DEFAULT_GRASS) as GrassMode;
    scene.grass.mode = grass0;
    let file = '';
    // The readability figures' campfire burns for 2 s before the first picture.
    if (v.figures)
      for (let f = 0; f < 20; f++) {
        scene.render(0.1);
        await gpu.finish();
      }
    for (const shot of shots) {
      const parts = shot.split('+');
      // The painted saga's prototypes (WP-2.49): each shot switches on its own, the rest off.
      const saga = parts.filter((p) => SAGA_SHOTS.includes(p) && p !== 'today');
      if (parts.some((p) => SAGA_SHOTS.includes(p))) {
        scene.lighting.atmosphere.deepAir.value = 0;
        if (scene.pipeline) scene.pipeline.glow = false;
        switchOn(scene, sagaTrialNames(saga.join(',')).join(','));
      }
      // The light (WP-2.51): each shot that names one sets it.
      if (parts.includes('lambert')) scene.lighting.painted.value = 0;
      else if (parts.includes('painted')) scene.lighting.painted.value = 1;
      // `carried1` with the light a player carries, before the eye (tools/carried.ts).
      if (parts.includes('carried1'))
        if (v.stand === 'chase')
          carryBefore(scene.carriedLight, scene.chase.target.pos, scene.chase.forward, [0, 0.42]);
        else carryBefore(scene.carriedLight, scene.observer.eye, scene.observer.forward);
      else scene.carriedLight.level = 0;
      // WP-2.54a: `veg0` the trees and the forest floor before it, `veg1` with it.
      if (parts.includes('veg0')) setForestPaint(scene.terrain.land.forestFloor, false);
      else if (parts.includes('veg1')) setForestPaint(scene.terrain.land.forestFloor, true);
      // WP-2.54b: `cover0` the ground cover, bushes and rocks before it, `cover1` with them.
      if (parts.includes('cover0')) setCoverPaint(false);
      else if (parts.includes('cover1')) setCoverPaint(true);
      // WP-2.55a: `obj0` the objects before the painted kit, `obj1` with it.
      if (parts.includes('obj0')) setObjectPaint(false);
      else if (parts.includes('obj1')) setObjectPaint(true);
      // WP-2.55b: `soft0` the objects' flat facets and per-face colors, `soft1` the soft forms.
      if (parts.includes('soft0')) setSoftForms(false);
      else if (parts.includes('soft1')) setSoftForms(true);
      // WP-2.78: `shadow0` without the objects' shadow map, `shadow1` with it.
      if (parts.includes('shadow0')) scene.objectShadows.enabled = false;
      else if (parts.includes('shadow1')) scene.objectShadows.enabled = true;
      // WP-2.231a: `floor0` without what lies on the forests' floors, `floor1` with it.
      if (parts.includes('floor0')) scene.settings.layers.off('forestFloor');
      else if (parts.includes('floor1')) {
        scene.settings.layers.apply({ forestFloor: { enabled: true } });
        for (let f = 0; f < 3000; f++) {
          scene.render(0);
          await gpu.finish();
          if (f > 2 && scene.forestFloor.stats.pending === 0) break;
        }
      }
      // `water0` the grass carpet in rivers and on beaches as before (D-357, D-358), `water1` not.
      if (parts.includes('water0') || parts.includes('water1')) {
        setCarpetWater(parts.includes('water1'));
        // The carpet's field is built afresh: until its nodes are all computed.
        for (let f = 0; f < 300; f++) {
          scene.render(0);
          await gpu.finish();
          if (f > 2 && scene.grass.stats.pending === 0) break;
        }
      }
      const grass = parts.find((p) => GRASS_MODES.includes(p as GrassMode)) as
        GrassMode | undefined;
      scene.grass.mode = grass ?? grass0;
      const tips = parts.find((p) => /^tips\d/.test(p));
      scene.grass.contrast.value = tips ? Number(tips.slice(4)) : grassTips0;
      if (shot) {
        for (let f = 0; f < 3; f++) {
          scene.render(0);
          await gpu.finish();
        }
        // Ten frames of the wind before the picture, so the grass is caught mid-sway.
        for (let f = 0; f < 10; f++) scene.render(0.1);
        await gpu.finish();
        console.log(
          `  ${v.name} ${shot}: grass ${scene.grass.stats.clumps} clumps, ` +
            `${(scene.grass.stats.triangles / 1e6).toFixed(2)} M tris, field ${scene.grass.stats.fieldMs.toFixed(0)} ms`,
        );
      }
      // Whole once ten frames in a row left nothing out.
      for (let whole = 0; beside && whole < 10;) {
        const before = beside.skipped;
        beside.begin();
        scene.render(0);
        await gpu.finish();
        whole = beside.skipped === before && beside.kernelsAhead === 0 ? whole + 1 : 0;
        if (whole === 0) await new Promise((r) => setTimeout(r, 200));
      }
      const rgb = await head.readRgb();
      const unedited = process.env.EDITS === '0' ? '-unedited' : '';
      const tag = shot ? `-${shot}` : '';
      file = join(outDir, `render-${seed}-${v.name}${unedited}${tag}.png`);
      writeFileSync(file, encodePng(width, height, rgb));
      if (scene.grass.flowers.group.visible) {
        const bunches = await scene.grass.flowers.count(head.renderer);
        const { drawCalls, triangles } = head.renderer.info.render;
        console.log(
          `${v.name}: ${bunches} bunches of flowers, ${scene.grass.flowers.stats.triangles} triangles in one draw; the last pass ${drawCalls} draws, ${triangles} triangles`,
        );
      }
      if (waterSurface) {
        const w = waterSurface.stats;
        const ms = (x: number) => (x / Math.max(1, w.built)).toFixed(1);
        console.log(
          `  water surface: ${w.drawn} sheets, ${(w.triangles / 1e6).toFixed(2)} M triangles; ` +
            `${w.built} tiles built, per tile ground ${ms(w.ms.ground)}, cells ${ms(w.ms.cells)}, ` +
            `mesh ${ms(w.ms.mesh)} ms`,
        );
      }
      if (waterSurface && waterFilm) {
        const [frames = 1, fps = 20, from = 0, to = frames] = waterFilm;
        const [tide0, tide1 = tide0] = waterTides;
        const f0 = performance.now();
        for (let f = 0; f < to; f++) {
          // The clock takes at most 0.1 s per frame, which every rate from 10 on stays under.
          waterClock += 1000 / fps;
          if (waterMist) waterMist.clock += 1 / fps;
          if (tide0 !== undefined)
            waterSurface.tide = tide0 + ((tide1! - tide0) * f) / Math.max(1, frames - 1);
          if (f < from) {
            waterSurface.update(waterEye, waterClock);
            continue;
          }
          scene.render(0);
          await gpu.finish();
          writeFileSync(
            file.replace(/\.png$/, `-f${String(f).padStart(4, '0')}.png`),
            encodePng(width, height, await head.readRgb()),
          );
        }
        const each = (performance.now() - f0) / Math.max(1, to - from);
        console.log(`  ${v.name}: film frames ${from} to ${to}, ${each.toFixed(0)} ms each`);
      }
      if (waterMist) {
        const s = waterMist.stats;
        console.log(
          `  waterfall mist: ${s.drawn} of ${s.near} falls near, ${s.cards} cards, ${s.ms.toFixed(2)} ms`,
        );
        // MIST_FRAMES=40.2,40.4: the view again at these seconds of the mist's clock.
        const kept = waterMist.clock;
        for (const at of env('MIST_FRAMES', '').split(',').filter(Boolean)) {
          waterMist.clock = Number(at);
          scene.render(0);
          await gpu.finish();
          const name = file.replace(/\.png$/, `-t${at}.png`);
          writeFileSync(name, encodePng(width, height, await head.readRgb()));
        }
        waterMist.clock = kept;
      }
      if (process.env.REVIEW) writeReviewPlace(String(seed), v.name, scene.observer, v.trail);
      // WP-2.110a: the still's depth and sky mask beside it, so a shot's image and its
      // measurement come from one run. The still is already on disk and the next read
      // re-renders, so the pass may leave the frame holding codes.
      if (depthPass) {
        const side = await depthPass.capture();
        writeFileSync(file.replace(/\.png$/, '-depth.png'), encodePng(width, height, side.depth));
        writeFileSync(file.replace(/\.png$/, '-sky.png'), encodePng(width, height, side.sky));
      }
      if (scene.objectShadows.on.value > 0)
        console.log(`  ${v.name}${tag}: object shadows ${scene.objectShadows.stats.draws} draws`);
      if (process.env.SWIM === '1' && scene.objectShadows.on.value > 0) {
        // WP-2.78's swimming check: the map's center moved by a fraction of a texel with the
        // view held, snapped (as drawn) and not; where nothing swims the two frames are equal.
        // The differences are counted where the shadow darkens the frame (`shadowed`: the
        // frame with the map against one without it, by more than 4 levels).
        const os = scene.objectShadows;
        // The grain stands still between the frames, as in the glow check.
        const animated = scene.pipeline?.animateNoise;
        if (scene.pipeline) scene.pipeline.animateNoise = false;
        const frame = async () => {
          scene.render(0);
          await gpu.finish();
          return head.readRgb();
        };
        const base = await frame();
        os.enabled = false;
        const none = await frame();
        os.enabled = true;
        const shadowed = new Uint8Array(base.length / 3);
        for (let i = 0; i < shadowed.length; i++)
          shadowed[i] = Number(none[i * 3 + 1]! - base[i * 3 + 1]! > 4);
        const diff = (a: Uint8Array, b: Uint8Array) => {
          let n = 0;
          let sum = 0;
          let most = 0;
          let over = 0;
          for (let i = 0; i < shadowed.length; i++) {
            if (!shadowed[i]) continue;
            n++;
            for (let c = 0; c < 3; c++) {
              const d = Math.abs(a[i * 3 + c]! - b[i * 3 + c]!);
              sum += d;
              most = Math.max(most, d);
              if (d > 8) over++;
            }
          }
          return `${(sum / Math.max(1, 3 * n)).toFixed(3)} mean, ${most} most, ${over} channels over 8`;
        };
        const lines: string[] = [];
        for (const snap of [true, false]) {
          os.snap = snap;
          for (const k of [0.25, 0.5]) {
            os.nudge.right = k;
            os.nudge.up = k * 0.6;
            const moved = await frame();
            lines.push(`${snap ? 'snapped' : 'unsnapped'} ${k} texel: ${diff(base, moved)}`);
            if (k === 0.5)
              writeFileSync(
                file.replace(/\.png$/, `-swim-${snap ? 'snapped' : 'unsnapped'}.png`),
                encodePng(width, height, moved),
              );
          }
        }
        os.snap = true;
        os.nudge.right = os.nudge.up = 0;
        if (scene.pipeline && animated !== undefined) scene.pipeline.animateNoise = animated;
        console.log(
          `  ${v.name}${tag} swim (${shadowed.reduce((a, b) => a + b, 0)} shadowed px): ` +
            lines.join('; '),
        );
      }
      if (saga.includes('glow') && scene.pipeline) {
        // P-037's glow check: this frame with the glow and without, the scene and the noise
        // standing still between them; the largest rise of a pixel's luma (of white) and the
        // rise of the darkest decile's mean (P-037: at most 12% and under 2%).
        const pipeline = scene.pipeline;
        const animated = pipeline.animateNoise;
        pipeline.animateNoise = false;
        const still = async () => {
          scene.render(0);
          await gpu.finish();
          return head.readRgb();
        };
        const lit = await still();
        pipeline.glow = false;
        const plain = await still();
        pipeline.glow = true;
        pipeline.animateNoise = animated;
        const y = (p: Uint8Array, i: number) =>
          (0.2126 * p[i]! + 0.7152 * p[i + 1]! + 0.0722 * p[i + 2]!) / 255;
        const n = plain.length / 3;
        const order = Array.from({ length: n }, (_, k) => k).sort(
          (a, b) => y(plain, 3 * a) - y(plain, 3 * b),
        );
        let rise = 0;
        for (let k = 0; k < n; k++) rise = Math.max(rise, y(lit, 3 * k) - y(plain, 3 * k));
        const decile = order.slice(0, Math.max(1, Math.floor(n / 10)));
        let dark = 0;
        for (const k of decile) dark += y(lit, 3 * k) - y(plain, 3 * k);
        console.log(
          `  glow ${v.name}${tag}: largest rise ${(100 * rise).toFixed(1)}% of white, ` +
            `darkest decile +${((100 * dark) / decile.length).toFixed(2)}%`,
        );
      }
      if (v.figures) {
        // P-037's readability check: each figure's luminance against the ground behind it, from
        // a frame without the figures and one with only that figure (its pixels: those that
        // differ, its shadow included). Relative luminance from the encoded image; the contrast (L1 + 0.05) / (L2 +
        // 0.05) of the means.
        const lin = (c: number) => {
          const x = c / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        };
        const lum = (p: Uint8Array, i: number) =>
          0.2126 * lin(p[i]!) + 0.7152 * lin(p[i + 1]!) + 0.0722 * lin(p[i + 2]!);
        const frame = async () => {
          scene.render(0);
          await gpu.finish();
          return head.readRgb();
        };
        // The dither and grain stand still between these frames, so only the figure differs.
        const animated = scene.pipeline?.animateNoise;
        if (scene.pipeline) scene.pipeline.animateNoise = false;
        const placed = scene.beforeDraw;
        scene.beforeDraw = (eye) => {
          placed?.(eye);
          for (const r of readers) r.figure.group.visible = false;
        };
        const bg = await frame();
        const rows: string[] = [];
        for (const r of readers) {
          scene.beforeDraw = (eye) => {
            placed?.(eye);
            for (const o of readers) o.figure.group.visible = o === r;
          };
          const img = await frame();
          let n = 0;
          let fig = 0;
          let back = 0;
          for (let i = 0; i < img.length; i += 3) {
            const d =
              Math.abs(img[i]! - bg[i]!) +
              Math.abs(img[i + 1]! - bg[i + 1]!) +
              Math.abs(img[i + 2]! - bg[i + 2]!);
            if (d < 12) continue;
            n++;
            fig += lum(img, i);
            back += lum(bg, i);
          }
          const a = n ? fig / n : 0;
          const b = n ? back / n : 0;
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          rows.push(
            `${r.label} ${n} px, figure ${a.toFixed(3)}, behind ${b.toFixed(3)}, ${ratio.toFixed(2)}:1`,
          );
        }
        scene.beforeDraw = placed;
        if (scene.pipeline && animated !== undefined) scene.pipeline.animateNoise = animated;
        console.log(`  readability ${v.name}${tag}: ${rows.join('; ')}`);
      }
      if (v.pose) {
        const spot = scene.observer.spot;
        const ground = scene.terrain.displaySurfaceAt(spot, false);
        // The snow the vertex stage draws over the ground under the eye (WP-2.47).
        const snow = ground === null ? 0 : scene.terrain.snowDepthAt(spot, ground);
        console.log(
          `  ${v.name}: eye ${(scene.observer.eye.length() - params.radius).toFixed(1)} m above sea level, ` +
            `${(scene.observer.eye.length() - params.radius - (ground ?? 0)).toFixed(2)} m over the ground, ` +
            `snow ${snow.toFixed(2)} m deep under it`,
        );
      }
      {
        // Where the terrain's meshes came from (WP-2.12c): pages on the GPU, or read-back data.
        const ts = scene.terrain.stats;
        console.log(
          `  ${v.name}: meshes ${ts.gpuMeshes} from pages and ${ts.cpuMeshes} on the CPU so far; ` +
            `tiles ${ts.pagedOnly} paged only and ${ts.readBack} read back; ${ts.pages} pages resident`,
        );
        const wl = scene.terrain.waterLists;
        if (wl)
          console.log(
            `  water: ${wl.lists} lists of ${wl.records} records, ${wl.built} made in ${wl.ms.toFixed(0)} ms, ` +
              `${wl.evicted} given up, ${wl.refused} refused; a visible tile draws ${ts.lists.riverMean.toFixed(0)} at the mean, ${ts.lists.riverMax} at most`,
          );
      }
      if (v.study) studyTiles[v.study.row]![v.study.col] = rgb.slice();
      // FRAMES=n: n more frames with the clocks running (FRAME_DT real seconds each, default
      // 1/30; TIME_RATE game seconds per real second, default 1), each written as
      // render-<seed>-<view>-f<k>.png and compared with the one before: the mean and the largest
      // difference per channel, to judge the volumetrics' noise, crawl and motion.
      const sequence = Number(process.env.FRAMES ?? 0);
      if (sequence > 0) {
        const frameDt = Number(process.env.FRAME_DT ?? 1 / 30);
        const rate = Number(process.env.TIME_RATE ?? 1);
        let before = rgb;
        for (let k = 1; k <= sequence; k++) {
          scene.gameTime += frameDt * rate;
          scene.clouds.time.value += frameDt * rate;
          scene.render(frameDt);
          await gpu.finish();
          const now = await head.readRgb();
          let sum = 0;
          let worst = 0;
          let over = 0;
          for (let i = 0; i < now.length; i++) {
            const d = Math.abs(now[i]! - before[i]!);
            sum += d;
            if (d > worst) worst = d;
            if (d > 6) over++;
          }
          console.log(
            `  frame ${k}: mean difference ${(sum / now.length).toFixed(2)}, largest ${worst}, ` +
              `${((100 * over) / now.length).toFixed(2)}% of values over 6`,
          );
          writeFileSync(
            join(outDir, `render-${seed}-${v.name}${tag}-f${k}.png`),
            encodePng(width, height, now),
          );
          before = now;
        }
      }
    }
    const s = scene.terrain.stats;
    if (process.env.DEBUG) {
      let withRivers = 0;
      let total = 0;
      scene.terrain.group.traverse((m) => {
        if (!m.visible || !(m as { isMesh?: boolean }).isMesh) return;
        total++;
        if ((m.userData.riverCount as number) > 0) withRivers++;
      });
      console.log(`  meshes ${total}, with rivers ${withRivers}`);
    }
    if (scene.structures.stats.instances) {
      console.log(`  buildings: ${scene.structures.stats.instances}`);
    }
    if (scene.forest.stats.instances) {
      console.log(
        `  trees: ${scene.forest.stats.tiles} parts, ${scene.forest.stats.instances} trees, ${(scene.forest.stats.triangles / 1e6).toFixed(2)} M triangles, ${scene.forest.stats.impostors} impostors (atlas baked in ${scene.forest.stats.bakeMs.toFixed(0)} ms), trees ready to ${scene.forest.stats.ready.toFixed(0)} m; ${scene.terrain.stats.shells} canopy shells`,
      );
      const { grown } = scene.forest;
      if (grown) {
        const { stats: g, baker, bytes } = grown;
        console.log(
          `  grown trees: ${g.trees} in ${g.draws} draws, ${g.near} near ones, ${(g.triangles / 1e6).toFixed(2)} M triangles, made in ${g.madeMs.toFixed(0)} ms, gathered in ${g.gatherMs.toFixed(2)} ms (${g.gathers} times); ` +
            `${grown.layers.length} impostor layers ${(bytes.atlas / 1e6).toFixed(1)} MB, forms ${(bytes.forms / 1e6).toFixed(1)} MB, baked in ${baker.stats.ms.toFixed(0)} ms, ${baker.stats.longest.toFixed(1)} ms at once at most`,
        );
      }
    }
    for (const [name, gc] of [
      ['ground cover', scene.groundCover.stats],
      ['forest floor', scene.forestFloor.stats],
    ] as const) {
      if (!gc.instances) continue;
      const layer = name === 'forest floor' ? scene.forestFloor : scene.groundCover;
      let bytes = 0;
      for (const m of layer.group.children)
        bytes +=
          ((m.userData.buffer as { array: Float32Array } | undefined)?.array ?? []).length * 4;
      console.log(
        `  ${name}: ${gc.chunks} chunks, ${gc.instances} items in ${gc.draws} draws, ${(gc.triangles / 1e6).toFixed(3)} M triangles, ` +
          `items' buffers ${(bytes / 2 ** 20).toFixed(1)} MiB, the last fill ${gc.fillMs.toFixed(1)} ms`,
      );
    }
    if (scene.forestFloor.stats.instances) {
      // What lies within 30 m of the eye, by kind: what a frame should show.
      const near = new Map<string, number>();
      const { x, y, z } = scene.lighting.eye.value;
      const eyeAt = new Vec3d(x, y, z);
      scene.forestFloor.forEachItemNear(eyeAt, 30, (_, kind) =>
        near.set(kind, (near.get(kind) ?? 0) + 1),
      );
      console.log(`  on the floor: ${[...near].map(([k, n]) => `${n} ${k}`).join(', ')}`);
    }
    {
      // What the volumetric marches ran over, and the camera's height: for reproducing a view
      // in tools/clouds.preview.ts.
      const vs = scene.volumetrics.stats;
      const eyeHeight = scene.lighting.eye.value.length() - params.radius;
      console.log(
        `  volumetrics: camera ${eyeHeight.toFixed(0)} m; ` +
          (vs.clouds ? `clouds ${vs.bottom.toFixed(0)}–${vs.top.toFixed(0)} m` : 'no clouds') +
          (vs.air ? `, air to ${vs.airTop.toFixed(0)} m` : ', air off'),
      );
    }
    // DEBUG_CITIES=1 lists the city layer's plans: buildings, each chunk's level and triangles,
    // and the plan's distance from the view's target (m).
    if (process.env.DEBUG_CITIES) {
      const plans = (
        scene.cities as unknown as {
          plans: Map<
            number,
            {
              plan: { buildings: Float32Array; center: number[] } | null;
              chunks: Map<
                number,
                { lod: number; mesh: { visible: boolean; userData: { triangles: number } } | null }
              >;
            }
          >;
        }
      ).plans;
      for (const [i, p] of plans)
        console.log(
          'plan',
          i,
          p.plan ? p.plan.buildings.length / 16 : 'pending',
          [...p.chunks.values()]
            .map(
              (c) =>
                `${c.lod}:${c.mesh ? (c.mesh.visible ? 'v' : 'h') + c.mesh.userData.triangles : '-'}`,
            )
            .join(' '),
          target
            ? (
                Math.acos(Math.min(1, target.dot(new Vec3d(...(p.plan?.center ?? [0, 0, 1]))))) *
                params.radius
              ).toFixed(0)
            : '',
        );
    }
    console.log(
      `${v.name}: ${s.drawn} tiles, deepest ${s.deepest}, ${((performance.now() - t0) / 1000).toFixed(1)} s → ${file}`,
    );
  }
  if (study) {
    // The sweep as one sheet: rows the sun's elevation, columns each sky toward the sun and away.
    const lat = (scene.observer.lat / DEG).toFixed(0);
    const sheet = composeSheet({
      tileW: width,
      tileH: height,
      title: `seed ${seed}, lat ${lat}, evening`,
      columns: studyWeather.flatMap((w) => [`${w} sun`, `${w} away`]),
      rows: studyElevations.map((el) => `${el > 0 ? '+' : ''}${el}°`),
      tiles: studyTiles,
    });
    const file = join(outDir, `sky-study-${seed}-lat${lat}.png`);
    writeFileSync(file, encodePng(sheet.width, sheet.height, sheet.rgb));
    console.log(`sky study → ${file}`);
  }
  if (gpu.errors.length) throw new Error(`GPU errors: ${gpu.errors.join(' | ')}`);
  scene.dispose();
  synth.dispose();
  global.grid.dispose();
  head.dispose();
});

/** The tracks of `al` within `SHOWN` of the places the views look at; null where there are none. */
function tracksNear(
  al: Alignments,
  graph: WorldGraph,
  views: readonly PreviewView[],
): Alignments | null {
  const cam = process.env.CAM?.split(',').map((v) => Number(v) * DEG);
  const spots = views.flatMap((v) => {
    const p = v.pose ?? v.at;
    return p ? [latLonToDirection(p.lat, p.lon)] : [];
  });
  if (cam) spots.push(latLonToDirection(cam[0]!, cam[1]!));
  // By the track's line: a record of the links near a place (NEAR in the alignment tool) has other ids.
  const laid = linksByLine(al, NETWORK.Track);
  const near = linkTasks(graph, al.radius, { paths: true, tracks: al })
    .filter(
      (t) =>
        t.network === NETWORK.Track &&
        laid.has(t.line) &&
        spots.some((d) => taskOff(t, d, al.radius) <= SHOWN),
    )
    .map((t) => laid.get(t.line)!);
  return near.length > 0 ? pickLinks(al, near) : null;
}

/** LATE_PATHS: the roads' record, the paths near the place looked at, and the tasks of the rest. */
function latePaths(al: Alignments, graph: WorldGraph) {
  const at = (process.env.CAM ?? process.env.MAP_AT)?.split(',').map(Number);
  if (!at) throw new Error('LATE_PATHS needs CAM or MAP_AT');
  const dir = latLonToDirection(at[0]! * DEG, at[1]! * DEG);
  const reach = Number(process.env.LATE_PATHS) * KM;
  const roads = firstLinks(al, linkTasks(graph, al.radius).length);
  const tasks = linkTasks(graph, al.radius, { paths: true, tracks: roads });
  const paths = tasks.filter((t) => t.network !== NETWORK.Road);
  const near = new Set(paths.filter((t) => taskOff(t, dir, al.radius) <= reach));
  const links = (of: readonly LinkTask[]) => ({
    ...pickLinks(
      al,
      of.map((t) => t.id),
    ),
  });
  return {
    roads,
    laid: links([...near]),
    unlaid: paths.filter((t) => !near.has(t)),
  };
}

/**
 * SCENE=map: the map view's scene from MAP_PREVIEW_VIEWS, with clouds
 * from the clock's weather, tile counts and frame times, and (CVD=1) the same images as
 * seen with protanopia, deuteranopia and tritanopia (acceptance check 4).
 */
async function renderMap(
  gpu: NonNullable<Awaited<ReturnType<typeof testGpu>>>,
  o: {
    world: Awaited<ReturnType<typeof previewWorld>>['world'];
    global: Awaited<ReturnType<typeof previewWorld>>['global'];
    built: ReturnType<typeof buildWorld>;
    params: typeof DEFAULT_PLANET_PARAMS;
    seed: number;
    width: number;
    height: number;
    views: PreviewView[];
    /** The aligned record (ALIGNMENTS): its paths draw on the map (WP-2.6 part E). */
    alignments: Alignments | null;
    /** The paths laid after the opening (LATE_PATHS). */
    late: ReturnType<typeof latePaths> | null;
    /** The trails up the peaks (TRAILS). */
    trails: readonly LaidTrail[];
  },
): Promise<void> {
  const { world, global, built, params } = o;
  const cvd = process.env.CVD === '1';
  const d = global.finish.display;
  let maxHeight = -Infinity;
  for (const h of d.height) maxHeight = Math.max(maxHeight, h);
  const displayWorld = {
    maps: {
      ...world.maps,
      height: d.height,
      biome: d.biome,
      discharge: d.discharge,
      lakeDepth: d.lakeDepth,
    },
    info: { ...world.info, maxHeight },
  };
  // WATER=0: the rivers of before the water plan, as ?water=0 in the app.
  // The relief mesh from the same synthesizer as the terrain.
  const makeSynth = (index: RiverIndex, water: 'planned' | undefined) =>
    new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      valleyFloor: global.finish.display.valleyFloor,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      water,
      // The chosen wonders shaped in the tiles, as the app's synthesizer does.
      wonders: tileWonders(
        sitedWonders(
          built.graph,
          params.radius,
          globalMapSampler(global.height, global.n),
          wonderWet(global),
        ),
      ),
      settlements: tileSettlements(built.graph.settlements),
    });
  const { index: riverIndex, synth } = await riverTerrain(global, params, makeSynth, {
    planned: process.env.WATER !== '0',
    settlements: tileSettlements(built.graph.settlements),
    ...keptGround(params.seed, global.n),
  });
  // The named peaks' tops as the tiles draw them (WP-2.87), for their labels.
  await peaksOnTiles(built.graph, synth, params.radius);
  const main = new Vec3d(...world.info.mainContinent);
  const lat0 = Math.asin(main.y);
  const lon0 = Math.atan2(main.x, main.z);
  const calendar = defaultEpoch(main, params);
  // Live weather from the clock, replayed to each view's time, for the map's clouds.
  const weatherConfig = {
    seed: params.seed,
    radius: params.radius,
    orbit: params,
    calendar,
    climate: buildWeatherClimate(
      { ...world.maps, resolution: world.info.resolution, reliefScale: world.info.reliefScale },
      new WeatherGrid(),
      params.radius,
    ),
  };
  let weatherModel = new WeatherModel(weatherConfig);
  let weatherTime = 0;
  const outDir = process.env.OUT ?? join(import.meta.dirname, 'out');
  mkdirSync(outDir, { recursive: true });
  // MAP_HERE=lat,lon,heading (degrees): the view's mark there (WP-2.88), each view centered on it.
  const hereEnv = process.env.MAP_HERE?.split(',').map(Number);
  const here = hereEnv
    ? {
        dir: latLonToDirection(hereEnv[0]! * DEG, hereEnv[1]! * DEG),
        heading: (hereEnv[2] ?? 0) * DEG,
      }
    : null;
  // MAP_AT=lat,lon (degrees): each view centered there, without a mark (WP-2.87).
  const atEnv = process.env.MAP_AT?.split(',').map(Number);
  const center = atEnv ? latLonToDirection(atEnv[0]! * DEG, atEnv[1]! * DEG) : here?.dir;
  // One renderer and scene per image size.
  const sizes = new Map<string, PreviewView[]>();
  for (const v of o.views) {
    const key = `${v.width ?? o.width}x${v.height ?? o.height}`;
    sizes.set(key, [...(sizes.get(key) ?? []), v]);
  }
  let fakeNow = 0;
  for (const [key, group] of sizes) {
    const [width, height] = key.split('x').map(Number) as [number, number];
    const head = await headlessRenderer(gpu.device, width, height);
    const weather = new WeatherTexture();
    const clouds = new CloudLayer(params.radius, new PlanetLighting(params.radius), weather);
    const scene = new WorldMapScene(head.renderer, {
      radius: params.radius,
      grid: new CubeGrid(world.info.resolution),
      input: false,
      weather: clouds,
      memory: BUDGET.budgets.memory,
    });
    scene.resize(width, height);
    scene.setWorld(displayWorld);
    scene.setValleyFloor(global.finish.display.valleyFloor ?? null);
    scene.setGraph(built.graph);
    scene.setGamePlaces(placesFromEnv(built.graph.settlements));
    if (process.env.GAME) {
      const { wash, lines } = deserialize(readFileSync(process.env.GAME)) as {
        wash: MapWash;
        lines: GameLine[];
      };
      scene.setWash(wash);
      scene.setGameLines(lines);
    }
    // The paths on the map from the same record the world view draws (WP-2.6 part E).
    if (o.alignments) scene.setAlignments(o.alignments);
    if (o.late) {
      scene.addPaths(o.late.laid);
      scene.setUnlaid(o.late.unlaid);
    }
    scene.setTrails(o.trails);
    // Labels: the same fonts as the app, read from node_modules.
    if (process.env.LABELS !== '0') scene.setLabelFonts(labelAtlas());
    scene.setTerrainWorld({
      synth,
      seed: params.seed,
      radius: params.radius,
      reliefScale: params.reliefScale,
      biome: global.finish.biome,
      biomeResolution: global.n,
      height: global.height,
      rivers: riverIndex,
    });
    scene.relief.buildBudgetMs = 10_000;
    if (here) scene.setHere(here.dir, here.heading);
    for (const v of group) {
      const cam = scene.orbit;
      cam.lat = lat0 + v.dLat;
      cam.lon = lon0 + v.dLon;
      if (center) {
        cam.lat = Math.asin(center.y) + v.dLat;
        cam.lon = Math.atan2(center.x, center.z) + v.dLon;
      } else if (v.target === 'city') {
        const s = built.graph.settlements;
        let big = 0;
        for (let i = 1; i < s.cells.length; i++) if (s.population[i]! > s.population[big]!) big = i;
        if (s.cells.length > 0) {
          cam.lat = Math.asin(s.points[big * 3 + 1]!) + v.dLat;
          cam.lon = Math.atan2(s.points[big * 3]!, s.points[big * 3 + 2]!) + v.dLon;
        }
      }
      // MAP_AT=lat,lon (deg): the views' center.
      const mapAt = process.env.MAP_AT?.split(',').map((x) => Number(x) * DEG);
      if (mapAt) [cam.lat, cam.lon] = [mapAt[0]!, mapAt[1]!];
      else if (v.at) [cam.lat, cam.lon] = [v.at.lat, v.at.lon];
      const limits = { ...cam.limits };
      if (v.inset) {
        cam.limits.maxTilt = 0;
        cam.limits.floor = Math.min(limits.floor, v.altitude);
      }
      const draw = () => (v.inset ? scene.renderInset(0, width) : scene.render(0));
      cam.altitude = cam.targetAltitude = v.altitude;
      cam.heading = v.heading;
      // The sun, season and weather at the view's local time and day.
      const localAt = (day: number) =>
        withLocalTime(day * DAY, cam.lon, (v.localTime ?? 11) * HOUR, params, calendar);
      let when = localAt(v.day ?? 0);
      if (when < 0) when = localAt((v.day ?? 0) + 1);
      sunDirection(when, params, calendar, scene.sun);
      scene.relief.seasonPhase.value = seasonPhase(when, params, calendar);
      if (when < weatherTime) weatherModel = new WeatherModel(weatherConfig);
      while (weatherModel.hour <= Math.floor(when / HOUR)) weatherModel.advance();
      weatherTime = when;
      const view = weatherModel.view();
      weather.setFrames(view);
      weather.update(view, when);
      clouds.time.value = when;
      // A clock far ahead of real time, so the bake runs now whatever its throttle.
      clouds.bake(head.renderer, (fakeNow += 1e9));
      // Render until every tile this view wants has loaded.
      let stable = 0;
      let last = '';
      for (let f = 0; f < 300 && stable < 3; f++) {
        draw();
        await gpu.finish();
        await new Promise((r) => setTimeout(r, 2));
        const s = scene.relief.stats;
        const sig = `${s.drawn}/${s.deepest}/${s.meshes}`;
        stable = s.pending === 0 && sig === last ? stable + 1 : 0;
        last = sig;
      }
      // Frame time of the loaded view (ms until the GPU is done; on a software adapter
      // only ratios between views mean anything).
      const frames = 20;
      const p0 = performance.now();
      scene.cpu.enabled = true;
      scene.cpu.reset();
      for (let f = 0; f < frames; f++) {
        draw();
        await gpu.finish();
      }
      const ms = (performance.now() - p0) / frames;
      // CPU time per section of the map's frame; MOVE=1 also pans the camera a
      // little every frame, as the player does, which keeps the labels from settling.
      console.log(`  map CPU ${v.name}, still: ${scene.cpu.describe()}`);
      if (process.env.MOVE === '1') {
        scene.cpu.reset();
        for (let f = 0; f < frames; f++) {
          scene.orbit.move(scene.orbit.altitude * 0.004, 0);
          scene.render(1 / 60);
          await gpu.finish();
        }
        console.log(`  map CPU ${v.name}, panning: ${scene.cpu.describe()}`);
      }
      scene.cpu.enabled = false;
      if (process.env.MAP_COST === '1') await mapCost(scene, gpu, v.name);
      const rgb = await head.readRgb();
      const base = join(outDir, `render-${o.seed}-map-${v.name}`);
      writeFileSync(`${base}.png`, encodePng(width, height, rgb));
      if (cvd) {
        for (const kind of DEFICIENCIES)
          writeFileSync(`${base}-${kind}.png`, encodePng(width, height, cvdView(rgb, kind)));
      }
      const s = scene.relief.stats;
      console.log(
        `map ${v.name} (${width}×${height}): ${s.drawn} tiles, deepest L${s.deepest}, ` +
          `${ms.toFixed(1)} ms/frame → ${base}.png`,
      );
      Object.assign(cam.limits, limits);
    }
    scene.dispose();
    clouds.dispose();
    head.dispose();
  }
  if (gpu.errors.length) throw new Error(`GPU errors: ${gpu.errors.join(' | ')}`);
  synth.dispose();
  global.grid.dispose();
}

/**
 * MAP_COST=1: what the parts of a map's frame cost, each left out in turn, the median of some frames
 * until the GPU is done, and the whole again after each part, for a machine that others use as well.
 * On a software adapter the shares say how much work the pixels are, not what a graphics card takes.
 */
async function mapCost(
  scene: WorldMapScene,
  gpu: { finish(): Promise<unknown> },
  name: string,
): Promise<void> {
  const time = async () => {
    const ms: number[] = [];
    for (let f = 0; f < 7; f++) {
      const t = performance.now();
      scene.render(0);
      await gpu.finish();
      ms.push(performance.now() - t);
    }
    return ms.sort((a, b) => a - b)[3]!;
  };
  const counts = scene.relief.group.children.map((m) => ({ m, was: { ...m.userData } }));
  const parts: [string, (on: boolean) => void][] = [
    [
      'rivers',
      (on) => {
        for (const { m, was } of counts) {
          m.userData.majorCount = on ? was.majorCount : 0;
          m.userData.regionalCount = on ? was.regionalCount : 0;
        }
      },
    ],
    ['weather', (on) => void (scene.relief.weatherOn.value = on ? 1 : 0)],
    ['seasons', (on) => void (scene.relief.seasons.value = on ? 1 : 0)],
    ['patterns', (on) => void (scene.relief.patterns.value = on ? 1 : 0)],
    ['labels', (on) => void (scene.showLabels = on)],
    ['all but the sky', (on) => void (scene.useTiles = on)],
  ];
  await time();
  const visible = counts.filter(({ m }) => m.visible);
  const segments = visible.map(
    ({ was }) => (was.majorCount as number) + (was.regionalCount as number),
  );
  console.log(
    `  map cost ${name}: ${visible.length} tiles, river segments a tile ${segments.join(' ')}`,
  );
  for (const [part, set] of parts) {
    const whole = await time();
    set(false);
    const without = await time();
    set(true);
    console.log(
      `  map cost ${name}: whole ${whole.toFixed(0)} ms, without ${part} ${without.toFixed(0)} ms`,
    );
  }
}

/** The label atlas from the package's font files (assets/fonts/). */
function labelAtlas() {
  const urls = labelFontUrls();
  const buffers = Object.fromEntries(
    FONT_IDS.map((id) => {
      const b = readFileSync(urls[id]);
      return [id, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)];
    }),
  ) as Record<FontId, ArrayBuffer>;
  return buildFontAtlas(buffers);
}
