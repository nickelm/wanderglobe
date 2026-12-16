/**
 * Writes docs/art-references/gemini-prompts.md: the prompts for painting concept art over the
 * biome reference shots by hand in an image model's web interface, one section per shot in the
 * order of docs/art-references/biome-shots.json, each prompt complete and ready to paste.
 *
 *   node tools/geminiPrompts.mjs
 *
 * The pose, time, sun and weather come from the JSON; the restyling per biome (from its look
 * text, the palette of docs/visual-style.md and a color script after P-037) and the notes per
 * shot (what is in the frame, and what in the render could mislead) live in the tables below.
 * The variants and which shots take them come from tools/concept.variants.mjs.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCAR_PROXY, VARIANT_ORDER, artDir, loadShots, variantsFor } from './concept.variants.mjs';

/**
 * Per biome: the subject, a color script (mood, warm and cool member of the complementary pair,
 * the haze), the strict restyle of what the render already shows, the dressed ground details
 * (implemented biomes), and the biome variant's additions (biomes with missing content):
 * `adds` names them for the prohibition, `landforms` the new landforms allowed, if any.
 */
const BIOMES = {
  'ice-sheet': {
    subject: 'an ice sheet, a high plain of snow and ice',
    script: { mood: 'sublime', warm: 'pale rose-gold', cool: 'ice blue', haze: 'pale blue-gray' },
    restyle:
      'Paint the snow as clean white firn shaped into soft, wind-carved drifts with long, flat strokes; on the side away from the sun it turns blue-gray and ice blue (#A9D3E6), and the steepest icy slopes show glacier blue (#CFE6F0). Paint any exposed rock as dark gray-brown (#6E665E) outcrops with snow on their ledges. Give the snow a faint sparkle where the sun strikes it.',
    dress:
      'small wind-carved ridges (sastrugi) and drift tails in the snow, and a glint of wind-polished ice crust here and there',
    adds: 'crevasses, ice cliffs and seracs',
    landforms: 'crevasses, an ice cliff and seracs',
    add: {
      vista:
        'Where the ice slopes, open crevasses in loose parallel sets: long, narrow cracks with blue-shadowed walls and snow bridges, curving across the slope. At the far edge of the ice plain, before the mountain range, let the sheet end in a low ice cliff of glacier blue, broken into seracs (tall blocks and towers of ice).',
      walk: 'Cut a few crevasses across the snow slope in the middle distance: long, narrow cracks with blue-shadowed walls and snow bridges, in a loose parallel set. Below the range at the right, let the ice break into a short field of seracs. Keep the snow close to the camera unbroken.',
    },
  },
  tundra: {
    subject: 'open tundra',
    script: { mood: 'melancholy', warm: 'tawny gold', cool: 'slate blue', haze: 'cool gray-blue' },
    restyle:
      'Paint the ground as low, open tundra in olive (#9A9A70), khaki (#8A8A62) and tawny (#B0A27A), laid in short, dabbed strokes that read as tussocks and lichen mats. Paint lingering snow, wherever the screenshot shows white, as clean white with blue-gray shade; the few bushes as small, dark-green rounded clumps; the boulders as gray, simple blocks with lichen-pale tops.',
    dress:
      'tussock tufts in tawny and straw, gray-green and pale lichen crusts on the ground and the boulders, tiny white cotton-grass heads, and low red-brown dwarf-shrub patches',
  },
  taiga: {
    subject: 'boreal forest (taiga)',
    script: {
      mood: 'quiet and a little ominous',
      warm: 'amber',
      cool: 'deep blue-violet',
      haze: 'blue-gray',
    },
    restyle:
      'Paint the conifers as dark firs and spruces (#2C5236, #355E3E): narrow spires of drooping tiers, each tier a simple, dark painted clump with a warm amber rim on its sun side and cool blue-green shade beneath. Paint bare hilltops in olive and dull ochre, the ground under the trees in dark moss green and needle brown, and any water in cool slate blue that mirrors the sky.',
    dress:
      'low blueberry and lingonberry shrubs, pale gray-green reindeer lichen, moss hummocks and rust patches of fallen needles on the open ground and the forest floor',
  },
  'temperate-grassland': {
    subject: 'temperate grassland, rolling green downs',
    script: { mood: 'cozy', warm: 'gold', cool: 'soft cornflower blue', haze: 'warm pale blue' },
    restyle:
      'Paint the grass as rolling downs in fresh green (#8DB255, #7FA34A), warming to gold-green (#A3C266) on the sunlit crests, in long strokes that follow the contours of the hills. Paint woods and copses as rounded, dark-green painted clumps, bare earth in warm brown (#8A7458), and stones and tufts as small, simple dabs.',
    dress:
      'wildflowers in small scattered dabs (buttercup yellow, white clover, a few red poppies), seed-head tufts, and a few small gray stones half sunk in the grass',
  },
  'temperate-forest': {
    subject: 'temperate broadleaf forest',
    script: { mood: 'cozy', warm: 'honey gold', cool: 'blue-violet', haze: 'soft blue-gray' },
    restyle:
      'Paint the canopy as a mosaic of rounded broadleaf crowns in many greens (#3F7A35, #4E8C3F, #5E9C48), each crown a soft painted clump, warm yellow-green where the sun strikes it and cool blue-green in shade, with lighter yellow-green birch crowns among them. Paint trunks gray-brown with vertical bark strokes, birch trunks chalk white with dark marks, and the ground in leaf-litter browns and moss green.',
    dress:
      'ferns, small white and yellow flowers at the edges of the lane, mushrooms at the feet of the trunks, moss on the roots and warm brown leaf litter',
  },
  'temperate-rainforest': {
    subject: 'temperate rainforest',
    script: {
      mood: 'serene, ancient and hushed',
      warm: 'muted moss gold',
      cool: 'blue-green gray',
      haze: 'damp blue-gray',
    },
    restyle:
      'Paint the forest in deep, wet greens (#22593A, #2E6B44): conifer crowns as tall, dark, ragged spires, trunks dark red-brown and damp, the ground in moss green. Everything looks wet: a soft, cool sheen on damp surfaces and thin mist pooling in the hollows.',
    adds: 'giant conifers, moss, hanging lichen and fern carpets',
    add: {
      vista:
        'Paint the existing conifers as giant old-growth conifers: taller, more ragged, layered crowns, the oldest rising well above the rest. Keep them where the screenshot has forest, and keep the clearing open. Let wisps of mist lie among the crowns.',
      walk: 'Paint the trunks as massive, straight conifer trunks, several meters across, with deep furrowed bark, the nearest wrapped in thick green moss. Hang pale gray-green lichen in strands from the lower branches, and carpet the ground beside the lane with ferns and moss. Keep the lane open.',
    },
  },
  'cold-desert': {
    subject: 'cold desert steppe',
    script: {
      mood: 'austere and melancholy',
      warm: 'ochre-gold',
      cool: 'pale steel blue',
      haze: 'pale dusty blue',
    },
    restyle:
      'Paint the plain as dry, dun-colored steppe (#B7A77C, #A39468) in short, dry strokes; gravel as darker brown-gray ground with simple pebbles; sparse sage scrub as small, gray-green rounded clumps; any distant water as a pale blue sheet.',
    dress:
      'sagebrush tufts, dry yellow grass tufts, scattered small stones, and pale crust lichen on the stones',
  },
  'hot-desert': {
    subject: 'hot sand desert',
    script: {
      mood: 'majestic and harsh',
      warm: 'orange-ochre',
      cool: 'violet-blue',
      haze: 'dusty pale blue',
    },
    restyle:
      'Paint the sand in orange and gold (#E3A35A, #D98C45, #EDB873), smooth and wind-polished, with fine ripple strokes that follow the slopes and violet-blue shade on the sides away from the sun. Paint the scrub as small, dusty olive tufts, the stones as warm brown and rust pebbles, and any distant water as a pale, hazy blue.',
    adds: 'dunes and one palm oasis',
    landforms: 'crescent dunes (and the small pool of the oasis)',
    add: {
      vista:
        'Raise the sand slopes into crescent dunes with sharp, curving crests, rippled windward sides and long, violet-blue shadows on their lee sides; the dunes stay on the ground the screenshot shows as sand. On the sand in the middle distance at the right, near the lake, place one small palm oasis: a cluster of date palms round a small spring pool.',
      walk: 'Shape the far sand into crescent dunes with sharp crests rising toward the horizon; keep the near plain, its scrub and its stones level. Paint the dark-green strip on the horizon as a distant palm oasis, a line of date palms.',
    },
  },
  shrubland: {
    subject: 'warm Mediterranean-type scrubland',
    script: {
      mood: 'cozy and relaxed',
      warm: 'honey gold',
      cool: 'deep sea blue',
      haze: 'warm, soft blue',
    },
    restyle:
      'Paint the slopes in sage green and olive (#8A9A5B, #9FA86A, #7C8B50): scrub as rounded, dabbed clumps over pale cream and ochre rock and dry earth; trees as dark olive-green rounded clumps; any houses whitewashed with terracotta roofs; any road in red earth (#A4583A).',
    adds: 'cypress spires, olive trees and umbrella pines',
    add: {
      vista:
        'Paint the grove at the right as gnarled olive trees and umbrella pines with wide, flat crowns, with two or three tall, dark cypress spires rising among them. Add a few cypress spires, singly or in a short row, beside the small houses.',
      walk: 'Paint the wood line as olive trees and umbrella pines with wide, flat crowns. Add two or three tall, dark cypress spires near the road, standing on the dry ground beside it, not on it.',
    },
  },
  savanna: {
    subject: 'savanna, golden grass plains',
    script: {
      mood: 'majestic and warm',
      warm: 'gold',
      cool: 'blue-violet',
      haze: 'warm dusty blue',
    },
    restyle:
      'Paint the grass golden (#C9B458, #B8A24A, #D6C46A) in long, upright strokes that catch the light, with olive green in the damp hollows. Paint the woodland as rounded, dark-green crowns with warm rims, and far hills and ranges in dusty rose-red stepping into the haze.',
    dress:
      'dry seed-head tufts, a few darker green tussocks, small red-brown stones, and a few tiny yellow and white flowers',
    adds: 'flat-topped trees',
    add: {
      vista:
        'Scatter flat-topped, acacia-like trees over the open grass between the camera and the gallery woodland: single trees and small groups, far apart, each a wide, flat, umbrella-shaped crown on a thin, forking trunk, casting a short shadow.',
      walk: 'Place a few flat-topped, acacia-like trees on the grass in the middle distance, single and far apart, each a wide, flat, umbrella-shaped crown on a thin, forking trunk. Keep the near grass open.',
    },
  },
  'tropical-seasonal-forest': {
    subject: 'tropical seasonal forest',
    script: {
      mood: 'lively and humid',
      warm: 'warm gold-green',
      cool: 'teal blue',
      haze: 'humid blue-green',
    },
    restyle:
      'Paint the forest in lush, warm greens (#4E8F3A, #6FA04A), with touches of dry-season gold in a few crowns; crowns as broad, rounded painted clumps; trunks pale gray-brown with vertical bark strokes; the floor in ochre leaf litter and green.',
    adds: 'tropical tree forms, bamboo and palms',
    add: {
      vista:
        'Paint the existing crowns as tropical trees: broad, flat-layered crowns on tall, pale trunks, with feathery, yellow-green bamboo clumps and a few palms at the edges of the canopy. Keep the canopy where it is and its outline against the sky.',
      walk: 'Paint the trunks as tall, pale tropical trunks with broad, flat-layered crowns overhead. Add clumps of bamboo between them, arching in yellow-green plumes, and a few young palms and broad-leaved shrubs at the edges of the lane. Keep the lane open.',
    },
  },
  'tropical-rainforest': {
    subject: 'tropical rainforest',
    script: {
      mood: 'majestic and mysterious',
      warm: 'gold',
      cool: 'teal blue',
      haze: 'steamy blue-green',
    },
    restyle:
      'Paint the jungle in deep, saturated greens (#1F7A3A, #2A8C45, #3FA052): crowns as rounded, overlapping painted clumps that lean into one another, trunks red-brown and damp, the floor dark green and shadowed. Humid air softens everything beyond the middle distance.',
    adds: 'emergent trees, buttress roots, palms, lianas and jungle understory',
    add: {
      vista:
        'Let a few emergent giants rise above the canopy, each a tall, bare trunk carrying a broad, flat crown high over the rest. Hang lianas from the crowns at the forest edge in the foreground, wrap the bare trunks there in vines, and mix palm crowns into the canopy near the camera.',
      walk: 'Give the near trunks wide buttress roots and wrap them in lianas. Fill the glade and the forest floor with jungle understory up to head height (broad leaves, ferns, young palms), keeping a gap open through the middle so the forest edge beyond stays in view.',
    },
  },
  'alpine-meadow': {
    subject: 'alpine meadows below snowy peaks',
    script: {
      mood: 'majestic and refreshing',
      warm: 'gold',
      cool: 'clear cobalt blue',
      haze: 'clear pale blue',
    },
    restyle:
      'Paint the high pastures bright green (#7DAA5A, #96BC6E), fresher than the dull olive of the screenshot, in short strokes along the contours; crags and rock in gray (#6E665E) with sharp, simple planes; snowfields clean white with blue-gray shade; any streams as narrow ribbons of blue-white water.',
    dress:
      'alpine flowers in small dabs (deep blue, yellow, white and pink), grass tufts, a few small scattered stones, and pale lichen on the rocks',
  },
  'cloud-forest': {
    subject: 'tropical montane cloud forest',
    script: {
      mood: 'dreamlike and serene',
      warm: 'pale gold',
      cool: 'blue-green',
      haze: 'pale gray-green',
    },
    restyle:
      'Paint the forest in soft, moist greens (#3E8C5A, #5BA37A), crowns as rounded clumps that blur into the haze; any lakes as pale jade water; the air thick with moisture, so every plane of distance fades quickly to pale gray-green.',
    adds: 'gnarled, moss-draped trees, epiphytes, tree ferns and cloud standing on the slopes',
    add: {
      vista:
        'Paint the crowns gnarled and draped in moss, with epiphytes (small bromeliad rosettes and orchids) in the branches, and tree ferns at the forest edges and the lake shores. Let banks of white cloud stand on the slopes and drift through the canopy, hiding parts of the far forest.',
      walk: 'Paint the trunks gnarled and twisted, wrapped in thick moss, with epiphytes on the branches and strands of moss hanging down. Add a few tree ferns with umbrella-like fronds beside the trunks.',
    },
  },
  mangrove: {
    subject: 'mangrove forest on a tropical coast',
    script: {
      mood: 'close and humid',
      warm: 'warm olive-gold',
      cool: 'teal blue',
      haze: 'humid blue-gray',
    },
    restyle:
      'Paint the thicket as glossy, dark-green crowns (#2F6E4A, #3E7F55), rounded and dense, with a cool sheen on the leaves; trunks dark red-brown.',
    adds: 'stilt-rooted mangroves, tidal water, mudflats and tidal channels',
    add: {
      vista:
        'Set the thicket on arching stilt roots standing in shallow, tea-colored water. Paint the flat clearing at the left as open tidal water and mudflat: shallow, tea-colored water over gray-brown mud, reflecting the sky and the trees, with a few mud banks. One narrow tidal channel may wind from it into the thicket.',
      walk: 'Raise the trunks on tangled, arching stilt roots and flood the sunlit floor with shallow, tea-colored tidal water over gray-brown mud, reflecting the trunks; leave a few mud banks above the water.',
    },
  },
  'rocky-desert': {
    subject: 'rocky desert',
    script: {
      mood: 'stark and sunlit',
      warm: 'burnt ochre',
      cool: 'violet-blue',
      haze: 'hot pale blue',
    },
    restyle:
      'Paint the ground as brown and rust gravel (#B9825A, #A0694A, #C99A70) in short, angular strokes; stones and boulders as simple, warm-brown blocks with violet-blue shade; slopes in dry ochre; a light heat haze over the far ground.',
    dress:
      'scattered small pebbles, a few dry, gray-green tufts and thorny cushions, pale crust lichen on the stones, and dark varnish streaks on the boulders',
    adds: 'faceted rock faces and boulder fields',
    landforms:
      'faceted, bare rock faces on the existing slopes (each slope keeps its silhouette and height) and boulder fields',
    add: {
      vista:
        'Break the smooth ochre slopes into bare rock with faceted, angular faces and sharp edges, keeping each slope’s silhouette and height. Scatter boulder fields at the feet of the slopes.',
      walk: 'Paint the hills at the left as bare, faceted rock with angular faces, keeping their silhouette. Spread a boulder field over the stony plain in the middle distance.',
    },
  },
  'red-rock-desert': {
    subject: 'red-rock desert',
    script: {
      mood: 'epic and timeless',
      warm: 'burnt orange',
      cool: 'deep blue',
      haze: 'warm blue-gray',
    },
    restyle:
      'Paint the rock in sienna and burnt orange (#A85E36, #B46A3C, #C98552), never salmon or pink. Lay ledges and bands as horizontal strata in cream, rust and deep red with flat, horizontal strokes; paint the flats in red earth, striped as in the screenshot, shadows in deep violet-blue, and snow on any far range clean white.',
    dress:
      'pale sage-gray tufts, small red stones and chips, a few dry grass tufts, and orange and pale-green lichen on the boulders',
    adds: 'arches, hoodoos and slot canyons',
    landforms: 'one natural arch, hoodoos and a slot canyon',
    add: {
      vista:
        'Pierce the banded ledge at the left with one natural arch. Raise a cluster of hoodoos (thin spires of banded rock with dark capstones) on the red-striped flats. Cut the dark, winding mouth of a narrow slot canyon into the sienna ridge in the foreground.',
      walk: 'Raise a few hoodoos on the plain in the middle distance, pierce the banded red country beyond with one natural arch, and let the dark mouth of a narrow slot canyon open in it. Keep the near plain and its boulders as they are.',
    },
  },
  'fog-desert': {
    subject: 'coastal fog desert',
    script: {
      mood: 'eerie and muted',
      warm: 'pale sand gold',
      cool: 'cold gray-blue',
      haze: 'gray-white',
    },
    restyle:
      'Paint the ground as pale gray-beige sand and gravel (#C8B9A0, #B5A58C), stones in muted red-brown, everything softened by the damp, gray air.',
    adds: 'a standing fog bank, succulents and lichen fields',
    add: {
      vista:
        'Lay a low, white bank of sea fog over the far ground, rolling in from the right and spilling over the low ridges; keep the near slope clear. Spread lichen fields over the gravel: patches of pale orange, gray-green and white. Add a few odd succulents among the stones: squat, fleshy rosettes.',
      walk: 'Spread lichen fields over the sand and gravel near the camera: crusts of pale orange, gray-green and white. Add a few odd, squat succulents and fleshy rosettes among the stones.',
    },
  },
  moorland: {
    subject: 'heather moorland',
    script: {
      mood: 'wild and brooding',
      warm: 'heather rose',
      cool: 'slate blue',
      haze: 'wet blue-gray',
    },
    restyle:
      'Paint the moor as rolling heather in muted purple (#8A6A7A, #9C7F8C) over brown peat (#7A6248, #4A3B2E), in short, dabbed strokes; the lone conifer as a dark, wind-bent silhouette; any track in dark peat brown; the air rain-washed and cool.',
    dress:
      'heather in flower as tiny pink-purple dabs, white cotton-grass heads, rust-red bracken tufts, and small gray, lichen-spotted stones',
  },
  wetland: {
    subject: 'wetland fen',
    script: {
      mood: 'still and soft',
      warm: 'pale gold',
      cool: 'soft violet-blue',
      haze: 'moist pale blue',
    },
    restyle:
      'Paint the flat ground as wet fen in damp greens (#5E8A55, #6E9A60), with darker, soaked patches in the low places; the shrubs and trees as rounded, soft clumps; the air moist and still.',
    dress:
      'sedge and rush tufts, small yellow and white marsh flowers, and cushions of bright green moss in the wet patches',
    adds: 'reed beds, pools and channels',
    add: {
      vista:
        'Turn the flat green ground into fen: reed beds in straw and green, dark pools reflecting the sky (#4D7A80), and slow, winding channels between them. Keep the shrubs and the wood edges where they are, as willow-like trees on drier ground.',
      walk: 'Fill the ground ahead with reed beds of straw and green, taller than the grass of the screenshot, with dark pools between them reflecting the sky and one slow channel winding away. Keep the shrubs and the wood edges where they are.',
    },
  },
  beach: {
    subject: 'a tropical sand coast',
    script: {
      mood: 'bright and welcoming',
      warm: 'warm sand gold',
      cool: 'turquoise blue',
      haze: 'bright, pale sea-blue',
    },
    restyle:
      'Paint the sand in warm, pale gold (#C9B48A, #B9A276) rather than orange; the water turquoise over the pale shelf, deepening to sea blue beyond; the surf as soft white strokes; far land and headlands in dusty ochre.',
    dress:
      'a few shells and pebbles at the waterline, small tufts of dune grass at the top of the sand, and a thin line of washed-up weed',
    adds: 'palms',
    add: {
      vista:
        'Place a few palms along the top of the beaches and on the sand spits, leaning toward the sea, singly and in small groups.',
      walk: 'Place a few palms along the top of the beach at the right, leaning toward the sea; keep the beach itself open.',
    },
  },
  'sea-ice': {
    subject: 'a polar coast on a frozen sea',
    script: {
      mood: 'desolate and luminous',
      warm: 'pale rose-gold',
      cool: 'ice blue',
      haze: 'pale blue-gray',
    },
    restyle:
      'Paint snow and snow-covered land clean white with blue-gray shade; bare ground in tan and dun; open water as cold, dark slate blue with a few white glints; far mountains in white and gray rock.',
    adds: 'sea ice',
    landforms: 'sea-ice floes, pressure ridges and leads',
    add: {
      vista:
        'Cover the open water at the right with sea ice: white floes of many sizes, low pressure ridges of broken ice blocks, and dark leads of open water between them. Keep the tan islands.',
      walk: 'Cover the dark band of open sea with sea ice: white floes, low pressure ridges and a few dark leads of open water between them, the floes meeting the snowy shore.',
    },
  },
};

/** The scars: the restyle over the proxy biome's shots and their color script. */
const SCARS = {
  'scar-glassed-sand': {
    subject: 'a desert scarred by elemental fire (glassed sand)',
    script: {
      mood: 'ominous',
      warm: 'ember orange',
      cool: 'blue-violet',
      haze: 'dusty ash-gray',
      muted: true,
    },
    restyle: {
      vista:
        'Repaint the desert as scarred land, glassed by fire: the sand fused into wide fields of glassy, cracked crust, dark amber to smoky green, glinting where it catches the sun, with drifts of loose sand and streaks of gray ash over it; the scrub burnt to black stubs; the stones blackened and glazed. The lake keeps its outline but turns dull and leaden.',
      walk: 'Repaint the desert as scarred land, glassed by fire: the sand fused into a glassy, cracked crust, dark amber to smoky green, glinting where it catches the sun, with drifts of loose sand and streaks of gray ash over it; the scrub clumps burnt to black stubs; the stones blackened and glazed.',
    },
    adds: 'the glassed crust, ash and burnt scrub',
  },
  'scar-frozen-forest': {
    subject: 'a boreal forest scarred by unnatural ice (frozen forest)',
    script: {
      mood: 'ominous and still',
      warm: 'pale, sickly cyan-white',
      cool: 'deep blue-violet',
      haze: 'cold pale cyan-gray',
      muted: true,
    },
    restyle: {
      vista:
        'Repaint the forest as scarred land, locked in unnatural ice out of season: every tree coated in thick white rime and glassy blue ice, its tiers heavy and brittle; the bare hilltops frozen hard under white hoarfrost and blue ice crusts, with no soft fresh snow; the sea at the right dark and still, with a rim of ice along the shore.',
      walk: 'Repaint the forest as scarred land, locked in unnatural ice out of season: every tree coated in thick white rime and glassy blue ice, its tiers heavy and brittle, the near spruce glittering with frost; the lane and the forest floor frozen hard under hoarfrost and blue ice crusts, with no soft fresh snow.',
    },
    adds: 'rime, ice crusts and hoarfrost',
  },
  'scar-poisoned-marsh': {
    subject: 'a wetland scarred by the deep (poisoned marsh)',
    script: {
      mood: 'eerie and stagnant',
      warm: 'sickly yellow-green',
      cool: 'violet',
      haze: 'low yellow-green',
      muted: true,
    },
    restyle: {
      vista:
        'Repaint the wetland as scarred land, poisoned by the deep: the grass turned sickly yellow-gray and dead in patches; the shrubs and trees dead, gray and leafless; beds of dead, gray reeds and pools of stagnant, discolored water, olive-green to rust, in the low places; a low, tinted haze of yellow-green lying over the ground.',
      walk: 'Repaint the wetland as scarred land, poisoned by the deep: the grass turned sickly yellow-gray and dead in patches; the shrubs and the wood edges dead, gray and leafless; a few beds of dead, gray reeds and small pools of stagnant, discolored water, olive-green to rust, on the ground ahead; a low, tinted haze of yellow-green lying over the ground.',
    },
    adds: 'dead reeds and discolored pools',
  },
};

/**
 * Per shot: what is in the frame (kept in place), and what in the render could mislead the image
 * model. `note` applies to every variant; `notes[variant]` replaces it for that variant.
 */
const SHOTS = {
  'ice-sheet-vista': {
    scene:
      'the undulating snow plain in the foreground and the snowy mountain range on the horizon',
  },
  'ice-sheet-walk': {
    scene:
      'the snow slope, the mountain range at the right and the smooth snow close to the camera',
  },
  'tundra-vista': {
    scene:
      'the flat, open plain, the long band of cloud shadow across it, the distant snowy range at the center and the clouds',
    note: 'The long, shadowed band across the plain is the shadow of a cloud: keep it as a soft, cool shadow on the ground, not water, a ridge or a road.',
  },
  'tundra-walk': {
    scene: 'the tussock ground, the few green bushes and the gray boulders',
  },
  'taiga-vista': {
    scene: 'the spruce forest in the foreground, the bare olive hilltops and the sea at the right',
    note: 'The trees in the screenshot stand in regular, planted-looking rows: keep each crown roughly where it is, but vary the crowns’ heights, widths and tones so the stand reads as natural forest. Do not move, add or remove trees.',
  },
  'taiga-walk': {
    scene:
      'the lane through the forest and the large spruce whose lower branches fill the left third of the frame',
    note: 'The dark mass filling the left third of the frame is the lower tiers of a spruce close to the camera: keep it as near branches, painted in broad, dark, simple strokes.',
  },
  'temperate-grassland-vista': {
    scene:
      'the rolling green hills, the conifer wood at the middle left, the brown patches of bare earth and the lake on the horizon at the left',
    note: 'The very dark, blue-black blotches on the hills are the lee of the hills themselves at the low sun - terrain shadow, not cloud shadow - drawn deeper than the concept wants: paint them as soft, cool green shadows only somewhat darker than the lit grass, with the same outlines, not as water, holes or woods. The brown patches are bare earth: keep them as earth, not roads or paths.',
  },
  'temperate-grassland-walk': {
    scene: 'the open grass with its tufts and hummocks, the wood line and the broken cloud',
  },
  'temperate-forest-vista': {
    scene: 'the unbroken broadleaf canopy and the pale, flat distance on the horizon',
  },
  'temperate-forest-walk': {
    scene: 'the broadleaf and birch trunks and the lane between them',
    note: 'The screenshot is dim under the canopy: keep it a forest interior with patches of sunlight, but lift its darkest shadows into readable, cool greens rather than black.',
  },
  'temperate-rainforest-vista': {
    scene: 'the forested ridges and the meadow clearing at the right',
  },
  'temperate-rainforest-walk': {
    scene: 'the dark trunks and the level lane between them',
  },
  'cold-desert-vista': {
    scene:
      'the pale plain, the darker gravel patches in the foreground and at the far right, the scattered stones and the water along the left horizon',
    note: 'The large, darker patches are gravel pans and the faint square grid inside them is a rendering artifact: paint them as uneven darker gravel with the same outlines and no grid, not as water, mud or burnt ground.',
  },
  'cold-desert-walk': {
    scene: 'the dirt road with its ruts and grassy median, and the plain on both sides',
    note: 'The road in the screenshot is red-brown: paint it as dry ochre dust (#C4A26A) with pale ruts and the grassy median, keeping its exact course and width.',
  },
  'hot-desert-vista': {
    scene:
      'the rolling sand slopes, the scattered stones and scrub, the pale gray-blue lake on the horizon at the right and the reddish land beyond it',
    note: 'The few small, dark gray ovals on the sand are rendering artifacts: paint them as faint, soft shadows on the sand, not as holes, pools or rocks.',
  },
  'hot-desert-walk': {
    scene:
      'the level sand plain, the scrub clumps, the stones and the dark-green strip on the horizon',
  },
  'shrubland-vista': {
    scene:
      'the scrub-covered slopes, the grove of round trees at the right, the three small red-roofed houses in the middle distance and the road at the left',
  },
  'shrubland-walk': {
    scene: 'the red dirt road, the dry ground, the shrub clumps and the wood line',
  },
  'savanna-vista': {
    scene:
      'the grassland, the long band of gallery woodland across the middle ground and the clouds',
  },
  'savanna-walk': {
    scene: 'the grass tufts, the wood at the right and the red range in the distance',
  },
  'tropical-seasonal-forest-vista': {
    scene: 'the close, rounded canopy rising to the right',
  },
  'tropical-seasonal-forest-walk': {
    scene: 'the massive trunks and the lane between them',
  },
  'tropical-rainforest-vista': {
    scene:
      'the canopy, the forest edge with its bare trunks and the clearing below it in the foreground, and the sea haze at the left',
    note: 'The small gaps in the canopy that show walls of bare red-brown trunks are holes the renderer leaves: paint them as soft, shadowed gaps between crowns.',
  },
  'tropical-rainforest-walk': {
    scene: 'the woods at the camera, the open glade and the forest edge beyond it',
    note: 'The open glade in the middle is a gap the renderer leaves in the trees: keep it as open, shaded ground.',
    notes: { biome: '' },
  },
  'alpine-meadow-vista': {
    scene: 'the meadows, the snowfields, the peaks and the gully with its stream',
    note: 'The blue-gray strip in the gully is a mountain stream: keep its course and paint it as water.',
  },
  'alpine-meadow-walk': {
    scene: 'the snow slope at the right, the dark rock on the snow and the meadow valley',
  },
  'cloud-forest-vista': {
    scene: 'the forested slopes under the haze and the pale-green lakes',
  },
  'cloud-forest-walk': {
    scene: 'the trunks in the fog and the mossy floor',
  },
  'mangrove-vista': {
    scene: 'the low, continuous canopy and the flat clearing at the left bounded by trunks',
    note: 'The flat, matte dark-green area at the left, bounded by trunks, is an open clearing: keep it flat and open, painted in dark olive green, not as a lawn or a road.',
    notes: { biome: '' },
  },
  'mangrove-walk': {
    scene: 'the trunks and the sunlit floor between them',
  },
  'rocky-desert-vista': {
    scene: 'the smooth slopes, the stones and the pale knob at the top right',
  },
  'rocky-desert-walk': {
    scene:
      'the stony plain with its boulders and scrub, the bright water on the horizon and the hills at the left',
    note: 'The bright white band on the horizon is distant water under glare: paint it as a pale, hazy blue sheet of water, not snow or salt.',
  },
  'red-rock-desert-vista': {
    scene:
      'the sienna ridge in the foreground, the banded ledge at the left and the red-striped flats',
  },
  'red-rock-desert-walk': {
    scene: 'the rust plain, the boulders, the banded red country and the snow-capped range',
  },
  'fog-desert-vista': {
    scene: 'the gray-beige slope and the red stones',
  },
  'fog-desert-walk': {
    scene: 'the pale sand, the stones and the rock at the right in the fog',
  },
  'moorland-vista': {
    scene: 'the open heather moor, the haze and the one lone conifer',
  },
  'moorland-walk': {
    scene: 'the dirt track across the heather and the one conifer',
  },
  'wetland-vista': {
    scene: 'the flat green ground, the shrubs and the wood edges',
    note: 'The screenshot shows no open water: do not add any.',
    notes: { biome: '', 'scar-poisoned-marsh': '' },
  },
  'wetland-walk': {
    scene: 'the flat green ground, the shrubs and the wood edges',
    note: 'The screenshot shows no open water: do not add any.',
    notes: { biome: '', 'scar-poisoned-marsh': '' },
  },
  'beach-vista': {
    scene: 'the coast, the sand spits, the turquoise lagoon and the sea',
    note: 'The bright white glare along the horizon is the sea under a low sun: paint it as soft, warm light on the water, not as land, ice or surf.',
  },
  'beach-walk': {
    scene: 'the sand, the shallow water at the lower left and the sea',
    note: 'The flat, white-gray sheet at the lower left with a stepped edge is shallow sea water that the renderer draws wrongly, and the grass tufts standing on it are errors: paint it as clear, turquoise shallow water over pale sand with a soft, curving waterline in about the same place, and leave the tufts in it out. The white glare on the horizon is the sea in the sun.',
  },
  'sea-ice-vista': {
    scene:
      'the snowy mountain at the left, the white, snow-covered land, the open water with its tan islands at the right and the shore in the foreground',
    note: 'The stair-stepped tan-and-white edge at the bottom of the frame is a rendering artifact of the snow line: paint it as a natural, irregular edge of snow over tan ground in about the same place.',
  },
  'sea-ice-walk': {
    scene: 'the snowy shore in the foreground, the dark band of open sea and the land beyond it',
  },
};

// --- light and wording -------------------------------------------------------------------------

const COMPASS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
/** Signed angle from the camera's heading to a direction, −180 … 180, positive to the right. */
const relative = (azimuth, heading) => ((((azimuth - heading + 540) % 360) + 360) % 360) - 180;
const side = (a) => (a > 0 ? 'right' : 'left');

function sunPlace(off) {
  const a = Math.abs(off);
  if (a >= 155)
    return a >= 175 ? 'behind the camera' : `behind the camera, a little to the ${side(off)}`;
  if (a >= 110) return `behind the camera and to the ${side(off)}`;
  if (a >= 70) return `to the ${side(off)}`;
  if (a >= 25) return `ahead and to the ${side(off)}`;
  return 'ahead';
}

function shadowWay(off) {
  const r = relative(off + 180, 0);
  const a = Math.abs(r);
  if (a < 25) return 'away from the camera, into the picture';
  if (a < 70) return `away from the camera and to the ${side(r)}`;
  if (a < 110) return `to the ${side(r)}, across the frame`;
  if (a < 155) return `toward the camera and to the ${side(r)}`;
  return 'toward the camera';
}

function litWay(off) {
  const a = Math.abs(off);
  if (a >= 155) return 'toward the viewer';
  if (a >= 110) return `toward the viewer and to the ${side(off)}`;
  if (a >= 70) return `to the ${side(off)}`;
  return `away from the viewer and to the ${side(off)}, so most faces in view stand in shade with bright rims`;
}

function timeOfDay(h) {
  if (h < 7) return 'early morning';
  if (h < 9.5) return 'morning';
  if (h < 11.5) return 'late morning';
  if (h < 13.5) return 'midday';
  if (h < 15.5) return 'early afternoon';
  if (h < 17) return 'late afternoon';
  return 'early evening';
}

function sunHeight(el) {
  const e = Math.round(el);
  if (el < 16) return `low, about ${e}° above the horizon`;
  if (el < 32) return `fairly low, about ${e}° above the horizon`;
  if (el < 50) return `at middle height, about ${e}° above the horizon`;
  return `high, about ${e}° above the horizon`;
}

function lightColor(el) {
  if (el < 20) return 'warm, golden-orange light with long shadows';
  if (el < 35) return 'warm, golden light with long shadows';
  if (el < 50) return 'warm, clear light with shadows of middle length';
  return 'clear, warm-white light with short shadows';
}

function sky(weather) {
  if (weather === 'clear') return 'a clear, deep-blue sky with a few thin, high cirrus streaks';
  if (weather === 'fair')
    return 'fair-weather cumulus and a few cirrus streaks, the clouds kept roughly where they are';
  return '';
}

function lightParagraph(s) {
  const off = relative(s.sun.azimuth, s.heading);
  const time = `${timeOfDay(s.localHours)} (${s.localTime} local time)`;
  const halfH = s.fovHorizontal / 2;
  const inFrame = Math.abs(off) < halfH && s.sun.elevation < s.pitch + s.fov / 2;
  const frame = inFrame ? 'in the frame' : 'out of frame';
  if (s.weather === 'overcast' || s.weather === 'fog') {
    const deck =
      s.weather === 'fog'
        ? 'in ground fog under a low cloud deck: the nearest ground stays clear, and everything beyond fades into pale gray-white fog within a few hundred meters, one layer at a time'
        : 'under a closed, even overcast deck about a kilometer up';
    return (
      `Light: ${time}, ${deck}. There is no direct sun and there are no cast shadows: soft, even, diffuse light, a little brighter in the sky ${sunPlace(off)}, where the hidden sun stands (${compass(s.sun.azimuth)}, ${sunHeight(s.sun.elevation)}). ` +
      'Keep this time of day and this diffuse light; do not add sunbeams, sunlit patches or a visible sun. Only soft, dark accents under trees, stones and overhangs.'
    );
  }
  return (
    `Light: ${time}, the sun ${sunHeight(s.sun.elevation)} in the ${compass(s.sun.azimuth)}, ${sunPlace(off)}, ${frame}. ` +
    `Keep this sun direction and time of day exactly: the lit faces are those turned ${litWay(off)}, and shadows fall ${shadowWay(off)}. ` +
    `${cap(lightColor(s.sun.elevation))}; ${sky(s.weather)}.`
  );
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function styleParagraph(script, diffuse) {
  const shading = diffuse
    ? `Soft painted shading under the diffuse light, with colored shadows: cool violet-blue shade, leaning toward ${script.cool}, on the sides away from the brightest sky, and a faint ${script.warm} warmth on the faces turned toward it.`
    : `Soft painted shading with a gentle, eased edge between light and shade, and colored shadows: ${script.warm.startsWith('warm') ? script.warm : `warm ${script.warm}`} light against cool violet-blue shadows that lean toward ${script.cool}.`;
  const glow = diffuse
    ? 'A soft glow in the brightest part of the sky, never a wash over the whole frame.'
    : 'A soft, warm glow on sunlit edges and in the sky toward the sun, never a wash over the whole frame.';
  const muted = script.muted
    ? ' Lower the saturation of the whole land; only the warm member keeps some strength.'
    : '';
  return (
    'Style: a painted saga. Sturdy, simple forms. Materials textured by the brush, with visible brushstrokes that follow the form: down the slopes, along the contours, along the water. ' +
    `${shading} ` +
    `Strong aerial perspective in clear planes: each plane of distance steps lighter, cooler and lower in contrast, and distant ranges step down in value into a ${script.haze} haze. ` +
    `${glow} ` +
    `Forest canopies and crowns as rounded painted clumps with ${diffuse ? 'a faint, light rim toward the brightest sky' : 'a warm rim of light toward the sun'}. Clouds as large, simple masses in three painted values with brushed edges. ` +
    'Bold, readable shapes rather than fine detail: detail near the camera, broad, simplified masses in the distance. ' +
    `Color script: ${script.mood}, built on ${script.warm} and ${script.cool} as its complementary pair.${muted} ` +
    'No ink outlines, no hard cel-shaded bands, no photographic textures, no overall filter effect.'
  );
}

const FORBID_TAIL = 'and no people, animals, boats, banners or signs';
const UNIQUE =
  'Give the image a unique look of its own: it must not resemble any existing game, its art or its characters.';

function keepParagraph(s, scene, addsSomething) {
  return (
    'Keep the exact aspect ratio (a wide 2560 × 1080 frame, 64:27), the framing, the camera position, height and angle, and the horizon line exactly where they are. ' +
    `Keep every landform, forest, tree, body of water, road and structure in its place, size and outline${addsSomething ? ', except where the additions below say otherwise' : ''}: ${scene}.`
  );
}

function prompt(s, variant) {
  const biome = BIOMES[s.slug];
  const shot = SHOTS[s.id];
  if (!biome || !shot) throw new Error(`no table entry for ${s.id}`);
  const scar = SCARS[variant];
  const script = scar ? scar.script : biome.script;
  const diffuse = s.weather === 'overcast' || s.weather === 'fog';
  const view =
    s.shot === 'vista'
      ? `a wide view from about ${Math.round(s.cameraHeight)} m above the ground, looking out toward the horizon`
      : 'an eye-level view from a traveler standing on the ground';
  const subject = scar ? scar.subject : biome.subject;
  const parts = [];
  parts.push(
    `Repaint this game screenshot as painterly fantasy concept art. It shows ${subject}, ${view}.`,
  );

  const adds = variant === 'biome' || !!scar;
  parts.push(keepParagraph(s, shot.scene, adds && !scar));

  if (variant === 'strict') {
    parts.push(
      'Restyle only the surfaces, the light, the color and the atmosphere. Add nothing: no paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, ' +
        `${FORBID_TAIL}. ` +
        'The horizon and the skyline of every hill, range, shore and waterline stay exactly where the screenshot has them, to the pixel: no mountain, hill, ridge or cloud bank may be added over them or cut from them, none may be moved, raised or lowered, and clouds are painted only in the open sky well above the horizon line.',
    );
  } else if (variant === 'dressed') {
    parts.push(
      'Restyle the surfaces, the light, the color and the atmosphere, and add only the small ground details named below. Add no paths, tracks, footprints, channels, streams, rocks, boulders, landforms, trees or buildings, ' +
        `${FORBID_TAIL}.`,
    );
  } else if (variant === 'biome') {
    const land = biome.landforms
      ? ` The only new landforms allowed are ${biome.landforms}; every other landform stays exactly as it is.`
      : ' Add no new landforms.';
    parts.push(
      `Restyle the surfaces, the light, the color and the atmosphere, and add only what is described below (${biome.adds}), nothing more. No other paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings, ` +
        `${FORBID_TAIL}.${land}`,
    );
  } else {
    parts.push(
      `Change only the surfaces, the plants, the water and the air into the scar described below (${scar.adds}); every landform stays exactly as it is. No paths, tracks, footprints, channels, streams, rocks, boulders, trees or buildings that are not in the screenshot, ` +
        `${FORBID_TAIL}.`,
    );
  }

  if (scar) parts.push(scar.restyle[s.shot]);
  else parts.push(`Restyle: ${biome.restyle}`);
  if (variant === 'dressed')
    parts.push(`Ground details: ${biome.dress}; small, sparse and lying on the existing ground.`);
  if (variant === 'biome') parts.push(`Add: ${biome.add[s.shot]}`);

  const note = shot.notes && variant in shot.notes ? shot.notes[variant] : shot.note;
  if (note) parts.push(note);

  parts.push(lightParagraph(s));
  parts.push(styleParagraph(script, diffuse));
  parts.push(UNIQUE);
  parts.push('No text, no logos.');
  return parts.join('\n\n');
}

// --- the document ------------------------------------------------------------------------------

const VARIANT_INFO = {
  strict:
    'Every shot. Restyles only surfaces, light, color and atmosphere; keeps the sun direction and time of day, so a result can serve to fit color grades.',
  dressed:
    'Implemented biomes. As strict, plus small ground details typical of the biome; no new landforms, trees or structures.',
  biome:
    'Biomes with content listed under "missing" in biome-shots.json: the partial biomes, and the implemented ones that still lack something. Adds that content; where it is a landform, the prompt allows exactly that landform.',
  'scar-glassed-sand':
    'Planned scar of fire, painted over the hot-desert shots. Surface only; no landform changes.',
  'scar-frozen-forest':
    'Planned scar of ice, painted over the taiga shots. Surface only; no landform changes.',
  'scar-poisoned-marsh':
    'Planned scar of the deep, painted over the wetland shots. Surface only; no landform changes.',
};

function document() {
  const data = loadShots();
  const counts = Object.fromEntries(VARIANT_ORDER.map((v) => [v, 0]));
  const sections = [];
  for (const s of data.shots) {
    const biome = data.biomes.find((b) => b.slug === s.slug);
    const variants = variantsFor(s, data.biomes);
    const off = relative(s.sun.azimuth, s.heading);
    const shot = SHOTS[s.id];
    const lines = [`### ${s.id}`, ''];
    lines.push(`- Render: \`renders/${s.id}.png\``);
    lines.push(`- Biome: ${biome.name} (${biome.status}), ${s.shot}`);
    lines.push(
      `- Light: ${s.localTime}, sun ${Math.round(s.sun.elevation)}° up, ${sunPlace(off)}; ${s.weather}`,
    );
    lines.push(`- Variants: ${variants.join(', ')}`);
    if (shot.note) lines.push(`- Watch for: ${shot.note}`);
    lines.push('');
    for (const v of variants) {
      counts[v]++;
      lines.push(
        `#### ${s.id} · ${v}`,
        '',
        `Save as \`${s.id}--${v}.png\`.`,
        '',
        '```text',
        prompt(s, v),
        '```',
        '',
      );
    }
    sections.push(lines.join('\n'));
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const scarLines = Object.entries(SCAR_PROXY).map(([scar, proxy]) => `${scar} over ${proxy}`);

  const head = `# Gemini Prompts for Concept Paint-Overs

Prompts for painting concept art by hand over the biome reference shots of seed 1983, in an image model's web interface. Written by \`node tools/geminiPrompts.mjs\` from \`biome-shots.json\`; edit the tables in that script, not this file. ${data.shots.length} shots, ${total} prompts: ${VARIANT_ORDER.map((v) => `${counts[v]} ${v}`).join(', ')} (${scarLines.join(', ')}).

## How to Use

1. **Render the shots** if \`renders/\` is empty (the renders are not committed): \`node tools/biomeShots.capture.mjs\`.
2. **Run strict first.** Strict keeps the render's sun, time and composition, so it shows whether the image model keeps a frame before it is asked to add anything; it also gives the color grades the renderer can be fitted to. Run dressed, biome and the scars after strict works for a shot.
3. **One prompt, one render.** Open a new chat, attach \`renders/<shot-id>.png\`, paste the prompt (each code block copies in one click) and generate. Keep the frame wide: if the result comes back square or cropped, say "Keep the 2560 × 1080 frame of the screenshot" and regenerate.
4. **Save the download into \`concept/inbox/\`** (ignored by git), named \`<shot-id>--<variant>.png\`, for example \`temperate-grassland-vista--dressed.png\`; any suffix after a further \`--\` is ignored.
5. **Import:** \`node tools/concept.import.mjs\`. It converts each file in the inbox to WebP of about 0.5 MB, saves it as \`concept/<shot-id>--<variant>--<n>.webp\` with the next free number, adds an entry with status \`candidate\` to \`concept/index.json\`, and moves the original to \`concept/inbox/imported/\`. For a file with Gemini's own name: \`node tools/concept.import.mjs --shot temperate-grassland-vista --variant dressed <file>\`.
6. **Judge:** in \`concept/index.json\`, set an entry's \`status\` to \`accepted\` or \`rejected\` and write why in \`notes\` (what to keep, what went wrong). Rejected files stay, so the record shows what the prompts produce.

## Variants

| Variant | Applies to |
| --- | --- |
${VARIANT_ORDER.map((v) => `| ${v} | ${VARIANT_INFO[v]} |`).join('\n')}

## The Style

Every prompt carries the painted saga of \`docs/design.md\` (Section 3) and proposal P-037 in full, so each one stands alone:

- **Forms:** sturdy and simple; bold, readable shapes rather than fine detail; detail near the camera, broad masses far away.
- **Materials:** textured by the brush, with visible strokes that follow the form (down slopes, along contours, along water).
- **Light:** one real sun, kept at the render's direction and time; soft painted shading with an eased edge; colored shadows, warm light against cool violet-blue shade.
- **Air:** strong aerial perspective in planes; distant ranges step down in value toward a blue-gray haze; a soft warm glow on sunlit edges and around the sun, never a wash.
- **Vegetation and sky:** canopies as rounded painted clumps with a warm rim toward the sun; clouds as large masses in three painted values with brushed edges.
- **Color script:** per biome, a mood and a warm/cool complementary pair (gold on grassland, ochre in deserts, rose over snow) and a haze color; the scars lower saturation and turn the warm member toward their school.
- **Never:** ink outlines, cel bands, photographic textures, an overall filter; any text or logo; any resemblance to an existing game.

Every prompt keeps the frame, camera, horizon and every landform, forest, water body, road and structure, and forbids unrequested paths, tracks, footprints, channels, streams, rocks and buildings. The sun's place is given relative to the camera (ahead, to the left or right, behind) and as a compass direction; the sun is out of frame in every shot.

## Shots
`;
  return { text: `${head}\n${sections.join('\n')}`, counts, total };
}

/** The rules every prompt must meet (the request of 2026-12-14); the script fails on a miss. */
const REQUIRED = [
  /^Repaint this game screenshot as painterly fantasy concept art/,
  /exact aspect ratio/,
  /horizon line/,
  /paths, tracks, footprints, channels, streams, rocks, boulders/,
  /buildings/,
  /visible brushstrokes/,
  /soft painted shading/i,
  /colored shadows/,
  /aerial perspective/,
  /rounded painted clumps/,
  /Bold, readable shapes rather than fine detail/,
  /unique look/,
  /Light: /,
  /No text, no logos\.$/,
];
const BANNED =
  /\b(remains|long dark|ghibli|hudson|warcraft|everquest|cole|church|bierstadt|zelda|genshin|studio)\b/i;

function check(text) {
  const blocks = [...text.matchAll(/```text\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  for (const b of blocks) {
    for (const r of REQUIRED)
      if (!r.test(b)) throw new Error(`a prompt misses ${r}:\n${b.slice(0, 200)}`);
    const hit = b.match(BANNED);
    if (hit) throw new Error(`a prompt names "${hit[0]}":\n${b.slice(0, 200)}`);
  }
  return blocks.length;
}

const { text, counts, total } = document();
if (check(text) !== total) throw new Error('prompt count mismatch');
const out = join(artDir, 'gemini-prompts.md');
writeFileSync(out, text);
console.log(`wrote ${out}: ${total} prompts`, counts);
