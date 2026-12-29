/**
 * The palettes (P-053, Section 2): what a proto-language sounds like and how it builds names. Each
 * note says what a palette leans on and what it leaves alone; the words it must not produce are in
 * `lists.ts`. No palette holds a god, a hero, a story or a sacred term.
 *
 * Sounds are written as in `sounds.ts`. A table of sounds reads "k5 t4 S2": the sound and its
 * weight. A root's shape is a string of slots: O onset, V vowel, K coda, M the consonants between
 * two syllables, W a later vowel, F a last consonant, E an ending that a compound drops, D all of it
 * said twice.
 * In an affix, A is a or e, and U is u or i, by vowel harmony where the language has it.
 */
import type { ConceptId } from './conceptIds';
import type { SeamHabits, Spelling } from './sounds';
import type { PaletteId } from './types';

export interface Palette {
  id: PaletteId;
  note: string;
  exclusions: string;
  onsets: string;
  vowels: string;
  /** Vowels of later syllables. */
  weak: string;
  middles: string;
  codas: string;
  /** Last consonants of a two-syllable root. */
  lasts: string;
  endings: string;
  /** Shapes of common words, and of the rest. */
  short: string;
  rest: string;
  /** `modifier` puts "old" before "ford". */
  order: 'modifier' | 'head';
  harmony?: Readonly<Record<string, string>>;
  /** What joins a modifier to its head: one is drawn for adjectives, one for nouns. */
  linkAdjective: readonly string[];
  linkNoun: readonly string[];
  /** What a head's first consonant does after its head-first partner, as in Welsh or Irish. */
  lenition?: Readonly<Record<string, string>>;
  /** Suffixes by role; a language keeps two of each where there are more. */
  place: readonly string[];
  water: readonly string[];
  people: readonly string[];
  dynasty: readonly string[];
  genitive: readonly string[];
  female: readonly string[];
  male: readonly string[];
  seams: SeamHabits;
  spelling: Spelling;
  /** How a foreign word must end: in a vowel, in one of these sounds, or as it likes. */
  loanEnd?: { allowed: RegExp; add: string };
  /** How often names have two modifiers, one word alone, and a trait with a place suffix. */
  three: number;
  affixed: number;
  /** How often a given name has two parts. */
  twoPartPersons: number;
}

const list = (s: string): readonly string[] => s.split(' ').map((w) => (w === '-' ? '' : w));

export const PALETTES: Readonly<Record<PaletteId, Palette>> = {
  norse: {
    id: 'norse',
    note: 'Home. Leans on the old Germanic north: short stressed words, hard clusters, compounds with the modifier first, and some thirty hand-made words an English speaker half knows.',
    exclusions: 'No gods, heroes or terms of rite; no real place-name endings.',
    onsets: 'b4 d3 f3 g4 h4 k4 l3 m3 n2 r4 s4 t3 v4 T2 br2 dr2 fr1 gr3 hr2 kr2 kn1 sk3 st3 sn1 sv2 tr2 gl1 sl1 y1 st1',
    vowels: 'a6 e5 i4 o4 u4 aa1 oo2 ei2 au1 ae1',
    weak: 'a4 e3 i3 u1',
    middles: 'r3 l3 n3 g2 d2 v3 nn2 rr1 ll2 sk1 rn1 ld2 nd2 rv1 st1 gg1 lm1',
    codas: 'r4 l3 n3 s2 ss2 rk2 ld3 lf1 lm1 nd2 rn3 sk2 st2 tt1 ll2 rv3 gg1 v2 k2 g2 T2 nn2 rm1 m2',
    lasts: 'r2 n2 l1 T1',
    endings: '',
    short: 'OVK9 VK1',
    rest: 'OVK5 OVMW2 OVMWF1',
    order: 'modifier',
    linkAdjective: ['', '', ''],
    linkNoun: ['', '', ''],
    place: list('und en eld ung esk'),
    water: list('a und el'),
    people: list('ari ung enni'),
    dynasty: list('eng ungar ild'),
    genitive: list('s'),
    female: list('a i elda ne unna'),
    male: list('- ar ek un i orn'),
    seams: { bridge: '', glide: '', stops: false },
    spelling: { rules: [[/kw/g, 'qu']] },
    three: 0.04,
    affixed: 0.1,
    twoPartPersons: 0.45,
  },
  finnish: {
    id: 'finnish',
    note: 'Leans on the Finnic north: no b, d, g or f, long vowels and long consonants, vowel harmony, words that end in vowels, suffixes for places.',
    exclusions: 'No figures or verse of the runo tradition, no words of its rites; none of the common Finnish place-name heads.',
    onsets: 'k6 l4 m3 n3 p4 r3 s4 t4 v4 h4 y3',
    vowels: 'a5 e3 i4 o3 u3 Y2 aa2 uo1 ei1 ai2 oi1 ie1 ui1',
    weak: 'a6 i3 o2 e1 u2',
    middles: 'l3 r3 m2 n2 s2 v2 h2 kk2 ll3 tt2 nn2 mm1 pp1 rv2 lm2 nk2 st2 ht2 rt1 lk1 hk1 ls1 rn1',
    codas: 'n1 s1',
    lasts: 'n2 s2 r1 l1',
    endings: '',
    short: 'OVMW8 OV1 VMW2',
    rest: 'OVMW6 VMW2 OVMWF2',
    order: 'modifier',
    harmony: { a: 'e', o: 'e', u: 'Y' },
    linkAdjective: ['', ''],
    linkNoun: ['', 'n'],
    place: list('lA stA nto'),
    water: list('nkA yA mo'),
    people: list('lAi kko lAt'),
    dynasty: list('lAin kkAt'),
    genitive: list('n'),
    female: list('i ikkA nA ellA'),
    male: list('o ri mo nu'),
    seams: { bridge: '', glide: '', stops: false },
    spelling: { rules: [[/y/g, 'j']] },
    loanEnd: { allowed: /[aeiouYnslr]$/, add: 'i' },
    three: 0.02,
    affixed: 0.24,
    twoPartPersons: 0.12,
  },
  celtic: {
    id: 'celtic',
    note: 'Leans on the Atlantic west: the head comes first, the word after it softens its first consonant, l, r, n and w abound, and k is written c.',
    exclusions: 'No figures of the cycles or the Mabinogi, no words of rite; none of the common Celtic place-name heads.',
    onsets: 'b4 k5 d3 f1 g3 l4 m4 n3 p2 r3 s2 t4 br3 kr1 kl1 dr1 gl1 gr1 gw1 tr2 T1 w1 -1',
    vowels: 'a5 e5 i3 o4 u2 Y3 ae1 ei1',
    weak: 'e4 a4 i2 o2 u1',
    middles: 'l3 r4 n4 nn2 ll2 rr1 v2 T2 rn1 rT1 lv1 nd1 X1 g1 d1 w1',
    codas: 'n5 r4 l4 nn2 ll2 T3 X2 rn2 rT1 s1 nt1 d2 g1 v2 lt1',
    lasts: 'n4 r2 T2 X2 l2 g1 d1',
    endings: '',
    short: 'OVK7 OVMWF2',
    rest: 'OVK3 OVMWF5 VMWF1',
    order: 'head',
    linkAdjective: ['', '', 'a'],
    linkNoun: ['', '', 'a'],
    lenition: { k: 'X', b: 'v', m: 'v', t: 'T', g: '', p: 'f', d: 'T', gw: 'w' },
    place: list('aX eX oT ann'),
    water: list('on ow et ann'),
    people: list('on aX eni Yr'),
    dynasty: list('aid enaX'),
    genitive: list('-'),
    female: list('en a eT ira ona'),
    male: list('- an oX eg'),
    seams: { bridge: '', glide: '', stops: false },
    spelling: {
      rules: [[/X/g, 'ch'], [/kk/g, 'c'], [/k(?![eiYys])/g, 'c'], [/ks/g, 'x']],
    },
    three: 0.03,
    affixed: 0.18,
    twoPartPersons: 0.35,
  },
  english: {
    id: 'english',
    note: 'Leans on lowland England: short plain words of one beat, w, th, sh and ch, compounds with the modifier first, given names of two halves, and some fifty hand-made words an English speaker half knows.',
    exclusions: 'No kings, saints or knights of legend; none of the common English place-name heads or titles.',
    onsets: 'b4 d3 f3 g2 h4 k3 l3 m3 n2 p2 r3 s3 t3 w5 T2 S2 C2 br2 dr1 fr1 gr2 kr2 st3 sw2 tr1 kl1 bl1 pl1 sn1 st1 tw1 -1',
    vowels: 'a5 e6 i5 o5 u3 ee2 oo1 ea1 ai1',
    weak: 'e5 a2 i2 o1',
    middles: 'r3 l3 n3 d2 m2 v2 w1 T1 ll2 dd1 rr1 mb1 nd2 rl1 rn1 lm1 ld1 st1 nt1',
    codas: 'n3 l3 r2 d2 T2 S1 C1 k2 m2 t1 s1 ll2 ss1 ld2 nd2 rn2 rd1 lt1 rT1 st2 lm1 mp1 nk1 ft1 rk1 v1 p1',
    lasts: 'n3 r3 l2 d1 k1',
    endings: '',
    short: 'OVK9 VK1',
    rest: 'OVK5 OVMWF3',
    order: 'modifier',
    linkAdjective: ['', '', ''],
    linkNoun: ['', '', 'er'],
    place: list('ing ern et ow'),
    water: list('er en el'),
    people: list('ing er iS'),
    dynasty: list('ing ard ell'),
    genitive: list('s'),
    female: list('a et wen iT'),
    male: list('- rik ard win en'),
    seams: { bridge: '', glide: '', stops: true },
    spelling: {
      rules: [[/^kw/g, 'qu'], [/kk/g, 'ck'], [/(?<=[aeiou])(?<![aeiou]{2})k$/g, 'ck'], [/k(?![eiYyns]|$)/g, 'c'], [/ck?k/g, 'ck']],
    },
    three: 0.03,
    affixed: 0.14,
    twoPartPersons: 0.55,
  },
  slavic: {
    id: 'slavic',
    note: 'Leans on the Slavic east: zh, ch and sh, bunched consonants before the vowel, adjectives with an ending of their own, heads that end in a vowel.',
    exclusions: 'No gods or tale figures, no saints, princes or titles; none of the common Slavic place-name heads.',
    onsets: 'b3 v4 g3 d3 k4 l3 m4 n3 p3 r3 s3 t3 z3 Z2 S2 C3 br2 vr2 gr2 dr2 kr2 pr1 sm2 sl2 sv1 zl1 zv1 st1 tr1 ml1 vl1',
    vowels: 'a5 e4 i3 o6 u3 ie1',
    weak: 'a3 e3 i3 o3',
    middles: 'r3 l3 n3 s2 v3 d2 t1 Z1 C2 S1 zd1 sk1 rn1 lk1 zn1 dr1',
    codas: 'r3 l3 n3 s2 v2 d2 t1 Z1 C2 S1 rk1 lk1 zd1 st2 k2 lm1 rn1 z1',
    lasts: 'n2 r1 k2 C1 S1',
    endings: 'a4 o2 -4 e1',
    short: 'OVKE9',
    rest: 'OVKE5 OVMWFE3',
    order: 'modifier',
    linkAdjective: ['na', 'eno', 'ova', 'ni'],
    linkNoun: ['o', 'o', 'e', 'i'],
    place: list('ezna aven iSe ovar ets'),
    water: list('na itsa va'),
    people: list('ani ovi itsi eZi'),
    dynasty: list('oviC anyi eZin'),
    genitive: list('ov in'),
    female: list('a ava inka eZa ena'),
    male: list('- an ek oS imir ko'),
    seams: { bridge: 'o', glide: '', stops: false },
    spelling: { rules: [[/y/g, 'j']] },
    three: 0.02,
    affixed: 0.2,
    twoPartPersons: 0.3,
  },
  baltic: {
    id: 'baltic',
    note: 'Leans on the Baltic shore: ai, au and ei, soft clusters, and an ending on every noun: -as, -is, -us, -a, -e.',
    exclusions: 'No gods or spirits, no words of rite or song; none of the common Baltic place-name heads.',
    onsets: 'b2 d3 g3 k4 l4 m3 n3 p4 r3 s4 t3 v4 z2 Z3 S2 y3 kr1 pr1 sk1 sm1 st1 tr1 dr1 kl1 gr1 sv1',
    vowels: 'a5 e4 i4 u4 ai3 au4 ei2 ie2 uo1',
    weak: 'a3 e2 i3 u3',
    middles: 'r3 l3 n3 m2 d2 g2 v2 rn1 lk1 rk1 nd1 sk1 Z2 lv1 rd1 k1',
    codas: 'r3 l3 n3 m2 d3 g2 k2 rn1 lk1 lt1 rk1 nk1 rg1 rt1 p2 v1 z1 rZ1 S1',
    lasts: 'n2 l2 k1 t1',
    endings: 'as4 is4 us2 a4 e3 ai1',
    short: 'OVKE9 VKE1',
    rest: 'OVKE5 OVMWFE3',
    order: 'modifier',
    linkAdjective: ['a', 'u', ''],
    linkNoun: ['', 'a', 'i'],
    place: list('iSke uva ene ainis'),
    water: list('ula une a aita'),
    people: list('ai eniai iSai'),
    dynasty: list('aiCai unai enas'),
    genitive: list('o iu'),
    female: list('a e yte uole ina'),
    male: list('as is us aitis enis'),
    seams: { bridge: 'a', glide: 'y', stops: false },
    spelling: { rules: [[/y/g, 'j'], [/Z/g, 'zh']] },
    loanEnd: { allowed: /([aeiou]|[aiu]s)$/, add: 'as' },
    three: 0.01,
    affixed: 0.2,
    twoPartPersons: 0.18,
  },
  mediterranean: {
    id: 'mediterranean',
    note: 'Leans on what is left of the languages before Greek and Latin round the middle sea: light open syllables, th, ph and x, endings in -ena, -ossa and -ys.',
    exclusions: 'No gods, heroes or cities of the ancients, no titles or temple words.',
    onsets: 'k3 l5 m4 n3 p3 r4 s4 t4 T4 f3 v3 z1 X1 -5 kl1 tr1 pr1 st1 kr1',
    vowels: 'a5 e6 i4 o4 u1 Y1 ea1 ae1',
    weak: 'a4 e4 i4 o3 u1',
    middles: 'l4 r4 n4 m2 s2 T3 t2 rr1 ll1 ss1 nT2 str1 mn1 rk1 lt1 ks1 nd1 f1 k1 v1',
    codas: 'n2 r2 s3 l1 ks1',
    lasts: 'n3 r3 s3 l2 T1 nT1 ks1',
    endings: 'a4 os2 is3 e3 on1',
    short: 'OVFE6 OVMWFE1',
    rest: 'OVMWFE4 OVFE3',
    order: 'modifier',
    linkAdjective: ['i', 'e', 'o'],
    linkNoun: ['a', 'i', 'o'],
    place: list('ena ossa unna aris eTos'),
    water: list('eia Yra is amos'),
    people: list('ini ates enoi eni'),
    dynasty: list('eidai anna'),
    genitive: list('i es'),
    female: list('ia e issa anTe ela'),
    male: list('on enas Ys aks or'),
    seams: { bridge: 'e', glide: '', stops: false },
    spelling: { rules: [[/ff/g, 'f'], [/f/g, 'ph'], [/ks/g, 'x'], [/k(?![eiYyh])/g, 'c'], [/X/g, 'ch']] },
    three: 0,
    affixed: 0.34,
    twoPartPersons: 0.12,
  },
  anatolian: {
    id: 'anatolian',
    note: 'Leans on the Bronze Age uplands of Anatolia: a and u above all, no o, long consonants between vowels, kh, sh and z, suffixes that pile up.',
    exclusions: 'No gods, kings or cities of the tablets.',
    onsets: 'h4 t4 k4 p3 S3 z4 m3 n3 l2 w4 X3 s2 -4 y1',
    vowels: 'a8 u5 i4 e1',
    weak: 'a6 u4 i4',
    middles: 'tt3 ss2 pp2 kk1 nz2 rz2 lw1 rw2 ld1 nd2 S2 z2 l2 r2 n2 m1 XX1 rm1 lm1 st1 zz1 rt1 mm1',
    codas: 'r3 n3 l2 S2 z2 X1 s1',
    lasts: 'r2 n2 S2 l2 z1',
    endings: '',
    short: 'OVK4 OVMW4',
    rest: 'OVMW6 OVMWF2',
    order: 'modifier',
    linkAdjective: ['a', 'u', ''],
    linkNoun: ['', 'a', 'i'],
    place: list('atta uwa iyaS anza alla'),
    water: list('iya anta uS'),
    people: list('uli iyan aSi unna'),
    dynasty: list('alli iyaS'),
    genitive: list('aS as'),
    female: list('iya ala iSa anni awa'),
    male: list('ili uS amu anza azzi'),
    seams: { bridge: 'a', glide: 'w', stops: false },
    spelling: { rules: [[/XX/g, 'kh'], [/X(?=[^aeiou]|$)/g, 'h']] },
    three: 0,
    affixed: 0.32,
    twoPartPersons: 0.15,
  },
  steppe: {
    id: 'steppe',
    note: 'Leans on the speech of the grass sea from the Altai west: vowel harmony, closed syllables, gh, kh and ng, and compounds of two whole words.',
    exclusions: 'No khans, epics or sky worship, no ranks; none of the common Turkic and Mongol place words.',
    onsets: 'b4 t5 k5 d3 S2 C3 y4 s4 m2 G2 -3 n1 z1 X1',
    vowels: 'a7 u5 o5 e4 i3',
    weak: 'a5 u4 i3',
    middles: 'r3 l3 n2 G3 rg2 lg1 rk1 ld2 nd1 rl1 S1 lt1 m1 b2 d1 ng1 rd1',
    codas: 'r4 l4 n4 G2 z2 S2 ng2 lt1 rs1 m2 rt1 k2 rk1 y2',
    lasts: 'n4 r3 l2 G2 k1 S1 z1 ng1',
    endings: '',
    short: 'OVK8 OVMWF2',
    rest: 'OVMWF5 OVK3 OVMW1',
    order: 'modifier',
    harmony: { a: 'e', o: 'e', u: 'i' },
    linkAdjective: ['', ''],
    linkNoun: ['', ''],
    place: list('tAi lUG dUn CAk'),
    water: list('Um su oS'),
    people: list('dAi gUt gAr'),
    dynasty: list('tUG lUn'),
    genitive: list('Un nUn'),
    female: list('Ai CA gUl Un sUn'),
    male: list('- Ak tUr bAy mUS'),
    seams: { bridge: '', glide: 'n', stops: true },
    spelling: { rules: [[/GG/g, 'G'], [/Gg|gG/g, 'g'], [/G(?=[^aeiou])/g, 'g'], [/G/g, 'gh']] },
    three: 0.02,
    affixed: 0.16,
    twoPartPersons: 0.3,
  },
  open: {
    id: 'open',
    note: 'Built from typology: open syllables only, more vowels than consonants, and a word doubled to say "many" or "very". No one tradition stands behind it.',
    exclusions: 'No sacred or customary words of the Pacific, whose languages share the syllable.',
    onsets: 'l5 m5 n4 b2 d2 s3 S3 z2 v3 y3 f2 t2 p1 w2 -4 r1',
    vowels: 'a6 e4 i5 o5 u4',
    weak: 'a6 e3 i4 o4 u2 ia1 ea1 ao1 io1 ua1',
    middles: 'l4 m3 n4 v3 s2 S2 z2 y2 d1 b1 f1 t1 r1 -1 w1 nd1 mb1',
    codas: '-1',
    lasts: '-1',
    endings: '',
    short: 'OVMW7 OV2 OVD0.4',
    rest: 'OVMW6 OVMWMW2',
    order: 'head',
    linkAdjective: ['', ''],
    linkNoun: ['', ''],
    place: list('nai loa veo mu'),
    water: list('ua iwe lo'),
    people: list('mai weli noa'),
    dynasty: list('nami leo'),
    genitive: list('na no'),
    female: list('lia a ne sio'),
    male: list('mo u ko ro'),
    seams: { bridge: 'i', glide: '', stops: false },
    spelling: { rules: [[/([aeiou])\1/g, '$1']] },
    loanEnd: { allowed: /[aeiou]$/, add: 'a' },
    three: 0.02,
    affixed: 0.26,
    twoPartPersons: 0.1,
  },
  clipped: {
    id: 'clipped',
    note: 'Built from typology: one short closed syllable to a word, stops at both ends, and names of two or three such words in a row.',
    exclusions: 'No cities, titles or calendar words of the Maya or the Khmer, whose languages share the syllable.',
    onsets: 'k4 t4 p2 ts3 j3 d3 g2 n3 m2 z3 r3 X2 b2 v3 y2 dr1 kr1 C2 kv1 Z2 s2 kl1 h1',
    vowels: 'a5 e4 i4 o5 u4',
    weak: 'a1',
    middles: 'k1',
    codas: 'k5 t4 p2 ks3 n3 m3 ng2 X3 z2 r2 rk1 nk1 lt1 st1 rt1 l1 lk1 sk1',
    lasts: 'k1',
    endings: '',
    short: 'OVK1',
    rest: 'OVK1',
    order: 'modifier',
    linkAdjective: ['', ''],
    linkNoun: ['', ''],
    place: list('ek ang im'),
    water: list('un i'),
    people: list('ek im oz'),
    dynasty: list('aks en'),
    genitive: list('- i'),
    female: list('i en ai'),
    male: list('- ok un ez'),
    seams: { bridge: '', glide: '', stops: true },
    spelling: { rules: [[/ks/g, 'x'], [/X/g, 'kh']] },
    three: 0.3,
    affixed: 0.14,
    twoPartPersons: 0.6,
  },
}; // prettier-ignore

/**
 * The echo morphemes of the north and of the English-sounding realm (D-982, P-073): words that rhyme with real ones without being
 * them, so that an English speaker half hears what a place is. All are invented; the first four
 * are the proposal's own. Where several stand, a language draws one, so that home is not called
 * the same in every world.
 */
export const ECHOES: Readonly<Partial<Record<PaletteId, Readonly<Partial<Record<ConceptId, string>>>>>> = {
  norse: {
  stone: 'kess', marsh: 'moor', old: 'gar', ford: 'ress',
  river: 'strem strumm', stream: 'brekk', lake: 'vaan vaur', sea: 'hauv', bay: 'vigg', harbor: 'hamm',
  island: 'eil', mountain: 'skarn', hill: 'hulm hilm', ridge: 'torv', valley: 'Tael dael', plain: 'velt flann',
  forest: 'skoT wuld', grove: 'lunn', field: 'fald', meadow: 'maeT', cape: 'noss', cave: 'holv',
  home: 'heem hoem', farm: 'tunn tegg', village: 'grenn Tarp', town: 'staw', hall: 'sall hael', fort: 'hald',
  tower: 'Turn', wall: 'vaal', bridge: 'bregg', road: 'vaeg', new: 'nev nyv', high: 'hev',
  red: 'ros', white: 'viT', black: 'svarg', cold: 'kel', winter: 'vinT', iron: 'eirn',
  wolf: 'ulg', king: 'kenn', oak: 'aik', watch: 'varn', snow: 'snev snuv', storm: 'sturn',
  },
  english: {
    stone: 'stenn', marsh: 'marrow', old: 'eld', ford: 'warT', river: 'strame', stream: 'brukk burren', lake: 'meer',
    sea: 'say', bay: 'kuvv', harbor: 'havven', island: 'eyot', mountain: 'torr', hill: 'hollin doon', ridge: 'rigg',
    valley: 'koom denn', plain: 'wolden', forest: 'wuddan wald', grove: 'holt Saw', field: 'akker', meadow: 'lee lay',
    cape: 'nase', cave: 'hollow', home: 'hem', farm: 'kroff', village: 'wurT Tarp', town: 'burra tun', hall: 'hallan',
    fort: 'burrow', tower: 'towern', wall: 'wale', bridge: 'brigg', road: 'strait way', new: 'neww', high: 'hea',
    red: 'rudd', white: 'whin', black: 'blakk', cold: 'keld', winter: 'wintren', iron: 'irren', wolf: 'wulver',
    king: 'kinn', oak: 'akkern', watch: 'ward', snow: 'snaw', storm: 'sturrem',
  },
}; // prettier-ignore
