/** Names on the map: each is given the best of its places that is still free, the greatest first. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelRequest<T> {
  item: T;
  /** Greater ones are placed first. */
  rank: number;
  /** Boxes it may stand in, the best first. */
  places: readonly Box[];
}
export interface PlacedLabel<T> {
  item: T;
  box: Box;
  /** Which of its places it was given. */
  place: number;
}

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The names that find room within `bounds`, clear of `taken` and of each other. */
export function placeLabels<T>(
  requests: readonly LabelRequest<T>[],
  taken: readonly Box[],
  bounds: Box,
): PlacedLabel<T>[] {
  // A coarse grid of what stands where, so a few hundred names cost no more than a few dozen.
  const size = 48;
  const cells = new Map<number, Box[]>();
  const over = (b: Box, visit: (key: number) => boolean): boolean => {
    for (let j = Math.floor(b.y / size); j <= Math.floor((b.y + b.h) / size); j++)
      for (let i = Math.floor(b.x / size); i <= Math.floor((b.x + b.w) / size); i++)
        if (visit(j * 4096 + i)) return true;
    return false;
  };
  const put = (b: Box): void => {
    over(b, (key) => {
      const list = cells.get(key);
      if (list) list.push(b);
      else cells.set(key, [b]);
      return false;
    });
  };
  const free = (b: Box): boolean =>
    b.x >= bounds.x &&
    b.y >= bounds.y &&
    b.x + b.w <= bounds.x + bounds.w &&
    b.y + b.h <= bounds.y + bounds.h &&
    !over(b, (key) => cells.get(key)?.some((o) => overlaps(o, b)) ?? false);

  taken.forEach(put);
  const out: PlacedLabel<T>[] = [];
  const order = requests
    .map((_, i) => i)
    .sort((a, b) => requests[b].rank - requests[a].rank || a - b);
  for (const i of order) {
    const place = requests[i].places.findIndex(free);
    if (place < 0) continue;
    const box = requests[i].places[place];
    put(box);
    out.push({ item: requests[i].item, box, place });
  }
  return out;
}

/** A name for the map: the word that tells it from others, and what stands around it. */
export interface MapName {
  /** "Kingdom of", above the core; '' where there is none. */
  before: string;
  core: string;
  /** "Empire", below it. */
  after: string;
}

/** Splits a name so that its telling word can be written large: "The Kingdom of Hreska". */
export function splitName(name: string): MapName {
  const plain = name.replace(/^the /i, '');
  const of = plain.match(/^(.+? of(?: the)?) (.+)$/);
  if (of) return { before: of[1], core: of[2], after: '' };
  const title = plain.match(/^(.+) (Empire|Kingdom|League|Realm|Chiefdom|Dominion|Concord|Pact)$/);
  if (title) return { before: '', core: title[1], after: title[2] };
  return { before: '', core: plain, after: '' };
}
