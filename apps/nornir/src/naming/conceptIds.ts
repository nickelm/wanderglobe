/**
 * The ids of the concepts every language has words for (P-053, Section 1): one table shared by all.
 * `concepts.ts` gives each its English gloss, word class and field.
 */
const list = <const T extends string>(...ids: T[]): readonly T[] => ids;

export const CONCEPT_IDS = list(
  // landscape
  'river', 'stream', 'spring', 'lake', 'marsh', 'sea', 'bay', 'harbor', 'coast', 'island', 'ford',
  'mouth', 'confluence', 'mountain', 'hill', 'ridge', 'peak', 'pass', 'valley', 'plain', 'forest',
  'grove', 'field', 'meadow', 'desert', 'dune', 'oasis', 'glacier', 'volcano', 'cliff', 'cave',
  'gorge', 'heath', 'steppe', 'jungle', 'cape', 'strait', 'waterfall', 'land', 'sky',
  // stone and metal
  'stone', 'granite', 'slate', 'marble', 'sandstone', 'limestone', 'basalt', 'clay', 'sand', 'ash',
  'salt', 'iron', 'silver', 'gold', 'copper', 'amber',
  // qualities
  'old', 'new', 'great', 'little', 'high', 'low', 'long', 'broad', 'narrow', 'deep', 'black',
  'white', 'red', 'gray', 'green', 'golden', 'cold', 'warm', 'dry', 'wet', 'windy', 'misty',
  'bright', 'dark', 'quiet', 'hidden', 'holy', 'lonely', 'broken', 'burnt', 'fair', 'steep', 'far',
  'north', 'south', 'east', 'west', 'first', 'last', 'free', 'middle',
  // society and works
  'home', 'farm', 'village', 'town', 'hall', 'fort', 'tower', 'wall', 'gate', 'market', 'shrine',
  'mill', 'mine', 'quarry', 'bridge', 'road', 'grave', 'watch', 'beacon', 'king', 'queen', 'lord',
  'people', 'clan', 'guest', 'oath', 'peace', 'victory', 'battle', 'exile', 'warden', 'law', 'ship',
  // magic and heaven
  'fire', 'frost', 'storm', 'shard', 'god', 'star', 'moon', 'sun', 'dawn', 'winter', 'summer',
  'snow', 'ice', 'rain', 'wind', 'thunder', 'bloom', 'dust', 'shadow', 'light', 'dream',
  // animals
  'wolf', 'bear', 'boar', 'stag', 'horse', 'ox', 'eagle', 'raven', 'hawk', 'swan', 'seal', 'whale',
  'salmon', 'serpent', 'lion', 'crane', 'goat', 'fox', 'otter', 'heron', 'bee', 'hare',
  // plants
  'oak', 'birch', 'pine', 'yew', 'willow', 'palm', 'cedar', 'reed', 'heather', 'barley', 'honey',
  'apple', 'thorn', 'moss', 'fern', 'rose', 'flax', 'wine',
  // persons, wishes and kin
  'strong', 'brave', 'wise', 'beloved', 'swift', 'faithful', 'joy', 'hope', 'gift', 'shield',
  'spear', 'sword', 'song', 'laughter', 'luck', 'stranger', 'son', 'daughter', 'child', 'mother',
  'father', 'friend', 'hand', 'heart', 'eye',
); // prettier-ignore
export type ConceptId = (typeof CONCEPT_IDS)[number];
