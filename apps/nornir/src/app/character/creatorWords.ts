/** The character creator's words (P-051): what the controls and their values are called. Headless. */
import type { FaceSlider } from '../../game/character/appearance';
import type { Slider } from '../../game/character/peoples';
import type { AttributeId } from '../../game/rules';

/** What an attribute does, in a few words. */
export const ATTRIBUTE_WORDS: Readonly<Record<AttributeId, string>> = {
  strength: 'Harder blows',
  constitution: 'More health',
  dexterity: 'Faster spells; parry and block',
  quickness: 'Faster blows; evade',
  intelligence: 'Spells of the Runemaster and Spiritmaster',
  piety: 'Spells of the Healer and Shaman',
  empathy: 'Nothing for these classes yet',
  charisma: 'Nothing for these classes yet',
};

/** What a class is for in a group. */
export const ROLE_WORDS = { tank: 'Tank', damage: 'Damage', healer: 'Healer' } as const;

export const PEOPLE_WORDS: Readonly<Record<string, string>> = {
  human: 'Of middle height and every build.',
  dvarg: 'Short and broad, heavy of bone.',
  alv: 'Tall and narrow, with long limbs.',
  vatte: 'The smallest, with big ears and quick hands.',
  firbolg: 'Tall and broad of chest, with a big round head.',
  troll: 'Huge and strong, with bark for skin and moss on its back.',
};

export const FRAME_WORDS = { masculine: 'Masculine', feminine: 'Feminine' } as const;

/** A slider's name, and its two ends. */
export type SliderWords = readonly [name: string, low: string, high: string];

export const SLIDER_WORDS: Readonly<Record<Slider, SliderWords>> = {
  build: ['Build', 'slight', 'heavy'],
  shoulders: ['Shoulders', 'narrow', 'broad'],
  hips: ['Hips', 'narrow', 'broad'],
  arms: ['Arms', 'short', 'long'],
  legs: ['Legs', 'short', 'long'],
  head: ['Head', 'small', 'large'],
  hands: ['Hands', 'small', 'large'],
};

export const FACE_WORDS: Readonly<Record<FaceSlider, SliderWords>> = {
  jaw: ['Jaw', 'narrow', 'broad'],
  cheeks: ['Cheeks', 'hollow', 'round'],
  nose: ['Nose', 'short', 'long'],
  noseWidth: ['Nose width', 'thin', 'broad'],
  browTilt: ['Brows', 'stern', 'gentle'],
  eyeSize: ['Eye size', 'small', 'large'],
  lips: ['Lips', 'thin', 'full'],
  ears: ['Ears', 'small', 'large'],
};

const PART_WORDS: Readonly<Record<string, string>> = {
  none: 'None',
  parted: 'Parted',
  long: 'Long',
  buns: 'Two buns',
  buzzed: 'Cropped',
  beard: 'Beard',
  greatbeard: 'Great beard',
};

/** A part's name; one this list does not know goes by its id. */
export const partWord = (id: string): string =>
  PART_WORDS[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

/** A slider's place in words: "average", "a little long", "long", "very long". */
export function placeWord(value: number, words: SliderWords): string {
  const v = Math.abs(value);
  if (v < 0.08) return 'average';
  const end = value < 0 ? words[1] : words[2];
  return v < 0.4 ? `a little ${end}` : v < 0.8 ? end : `very ${end}`;
}

/** A color in plain words, for those who hear the swatch and do not see it. */
export function colorWord(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const high = Math.max(r, g, b);
  const range = high - Math.min(r, g, b);
  const light = (high + Math.min(r, g, b)) / 2;
  const depth =
    light < 0.2
      ? 'very dark '
      : light < 0.35
        ? 'dark '
        : light > 0.75
          ? 'pale '
          : light > 0.6
            ? 'light '
            : '';
  if (range < 0.06) return light < 0.12 ? 'black' : light > 0.88 ? 'white' : `${depth}grey`;
  const h =
    60 *
    (high === r
      ? ((g - b) / range + 6) % 6
      : high === g
        ? (b - r) / range + 2
        : (r - g) / range + 4);
  // Oranges and yellows without much color or light are browns.
  const hue =
    h < 20
      ? light < 0.45
        ? 'red-brown'
        : 'red'
      : h < 50
        ? (light < 0.45 && (h < 38 || light < 0.3)) || range < 0.35
          ? 'brown'
          : 'gold'
        : h < 75
          ? 'olive'
          : h < 165
            ? 'green'
            : h < 255
              ? 'blue'
              : 'violet';
  return depth + hue;
}
