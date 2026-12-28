/**
 * Which part of what is held cuts the air (WP-2.166), in the thing's own frame: +y along the haft
 * from the grip, +z the way its edge looks. Read from the drawn weapon's outermost points and its
 * type, so that it fits every blade the generator puts together.
 */
import type { Item } from '../../game/items';

/** From the inner end to the outer one (m). */
export interface Edge {
  inner: [number, number, number];
  outer: [number, number, number];
}

/** A blade is traced from here to its tip, as a share of its length over the grip. */
const BLADE = 0.45;
/** A head on a haft from here up, and out to this share of how far it reaches forward. */
const HEAD = { from: 0.62, out: 0.75 } as const;
/** A staff strikes with either end, each traced from here out. */
const STAFF = 0.42;

const HEADED: ReadonlySet<string> = new Set(['axe', 'mace', 'greataxe', 'maul']);

/** The edges of an item with these outermost points; none for what does not strike. */
export function edgesOf(item: Pick<Item, 'type' | 'weaponClass'>, ends: Float32Array): Edge[] {
  if (!item.weaponClass || item.weaponClass === 'bow' || ends.length === 0) return [];
  let top = 0;
  let low = 0;
  let front = 0;
  for (let i = 0; i < ends.length; i += 3) {
    top = Math.max(top, ends[i + 1]);
    low = Math.min(low, ends[i + 1]);
    front = Math.max(front, ends[i + 2]);
  }
  // A spear strikes with its point.
  if (item.type === 'spear') return [{ inner: [0, top * STAFF, 0], outer: [0, top, 0] }];
  if (item.weaponClass === 'staff')
    return [
      { inner: [0, top * STAFF, 0], outer: [0, top, 0] },
      { inner: [0, low * STAFF, 0], outer: [0, low, 0] },
    ];
  if (HEADED.has(item.type))
    return [{ inner: [0, top * HEAD.from, 0], outer: [0, top * 0.97, front * HEAD.out] }];
  return [{ inner: [0, top * BLADE, 0], outer: [0, top, 0] }];
}
