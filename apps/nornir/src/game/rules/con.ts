/**
 * How a foe compares with one who looks at it (D-1581), in the original's seven colors: gray, green,
 * blue, yellow, orange, red and purple, from one not worth the fight to one far too strong. A color spans
 * more levels the higher the looker's own. Gray foes attack nobody unasked and give no experience.
 */
export const CONS = ['gray', 'green', 'blue', 'yellow', 'orange', 'red', 'purple'] as const;
export type Con = (typeof CONS)[number];

/**
 * How many levels of foe each of the first six colors spans, from level 0 up, for a looker of `from`
 * and above; what is over them is purple. The gray of a row grows by one with each level of the looker
 * after its first. The original's table, as players measured it (capnbry.net/daoc/concolors.html).
 */
const SPANS: readonly (readonly [from: number, ...spans: readonly number[]])[] = [
  [1, 0, 0, 1, 1, 1, 1],
  [2, 0, 1, 1, 1, 1, 1],
  [3, 1, 1, 1, 1, 1, 1],
  [10, 7, 1, 2, 1, 1, 2],
  [11, 7, 1, 2, 2, 2, 2],
  [12, 7, 2, 2, 2, 2, 2],
  [20, 14, 2, 3, 2, 2, 3],
  [21, 14, 2, 3, 3, 3, 3],
  [22, 14, 3, 3, 3, 3, 3],
  [35, 26, 3, 3, 4, 4, 3],
  [36, 26, 3, 3, 5, 5, 4],
  [37, 26, 4, 3, 5, 5, 5],
  [38, 26, 4, 4, 5, 5, 5],
  [39, 26, 4, 5, 5, 5, 5],
  [40, 26, 5, 5, 5, 5, 5],
];

/** The color of a foe of level `foe` to one of level `own`. */
export function conOf(own: number, foe: number): Con {
  const row = SPANS.findLast(([from]) => own >= from) ?? SPANS[0];
  const [from, gray, ...rest] = row;
  let top = gray + Math.max(0, own - from);
  if (foe < top) return 'gray';
  for (let i = 0; i < rest.length; i++) {
    top += rest[i];
    if (foe < top) return CONS[i + 1];
  }
  return 'purple';
}
