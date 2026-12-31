/**
 * The style packs' names, apart from their data (`grown/packs.ts` has both), for what checks a name
 * where no settlement is built: the graph builder, on the worker that makes the world.
 */
export const PACK_IDS = [
  'medieval-north',
  'earthen-courts',
  'raised-timber',
  'norse-longhouses',
  'celtic-greens',
  'modern',
] as const;

export type PackId = (typeof PACK_IDS)[number];

export const isPackId = (name: string): name is PackId =>
  (PACK_IDS as readonly string[]).includes(name);
