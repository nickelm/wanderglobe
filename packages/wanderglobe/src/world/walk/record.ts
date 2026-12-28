/**
 * A walkability field as a game keeps it (WP-2.123): a record of one packed buffer under a key that
 * names everything the field depends on, for an object store of the game's own (`GameStore`). A
 * field of another world, generator, road network, region or walker has another key, and one packed
 * by another version of the field reads as none.
 */
import type { Vec3d } from '../../core/vec3d';
import type { Alignments } from '../networks/alignments';
import type { GameStore } from '../worldStore';
import { WALK_FIELD } from './field';
import type { WalkFieldData, WalkLimits, WalkLink } from './field';

/** A stored field. The game's store has `keyPath: 'key'`. */
export interface WalkFieldRecord {
  key: string;
  version: number;
  /** Everything but the bytes. */
  about: Omit<WalkFieldData, 'cells' | 'rise' | 'base' | 'step' | 'links'> & {
    links: (Omit<WalkLink, 'points' | 'heights'> & { count: number })[];
  };
  /** The arrays one after another, deflated. */
  packed: ArrayBuffer;
}

/** The key of a field: the world's (`worldKey`, the generator's version in it), the roads', the region, the limits. */
export function walkFieldKey(o: {
  /** `OpenedWorld.key`. */
  world: string;
  /**
   * `OpenedWorld.alignments`; null for a world without roads. While the footpaths are laid it is the
   * roads' record, whose field lacks the fords and footbridges: another key, by the links' count.
   */
  alignments: Pick<Alignments, 'version' | 'water' | 'wobble' | 'count'> | null;
  center: Readonly<Vec3d>;
  side?: number;
  limits: WalkLimits;
  /** What else the host changed in the ground: built dams, a director's edits. */
  also?: string;
}): string {
  const al = o.alignments;
  const roads = al ? `${al.version}.${al.water ?? 0}${al.wobble ? 'w' : ''}.${al.count}` : 'none';
  const at = [o.center.x, o.center.y, o.center.z].map((v) => v.toFixed(7)).join(',');
  const l = o.limits;
  const limits = [l.climb, l.stand, l.wade, l.footprint].map((v) => v.toFixed(4)).join(',');
  return ['walk', WALK_FIELD.version, o.world, roads, at, o.side ?? WALK_FIELD.side, limits, o.also]
    .filter((v) => v !== undefined)
    .join('|');
}

async function through(
  bytes: Uint8Array<ArrayBuffer>,
  way: CompressionStream | DecompressionStream,
): Promise<ArrayBuffer> {
  return new Response(new Blob([bytes]).stream().pipeThrough(way)).arrayBuffer();
}

/** Each byte less the one before it in its row: slopes and heights change little from cell to cell. */
function differ(a: Uint8Array, w: number): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = i % w === 0 ? a[i]! : a[i]! - a[i - 1]!;
  return out;
}
function sum(a: Uint8Array, w: number): Uint8Array {
  for (let i = 0; i < a.length; i++) if (i % w !== 0) a[i] = a[i]! + a[i - 1]!;
  return a;
}

export async function packWalkField(key: string, f: WalkFieldData): Promise<WalkFieldRecord> {
  const { cells, rise, base, step, links, ...rest } = f;
  const parts: ArrayBufferView[] = [cells, differ(rise, f.w), base, step];
  for (const l of links) parts.push(l.points, l.heights);
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    bytes.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at);
    at += p.byteLength;
  }
  return {
    key,
    version: WALK_FIELD.version,
    about: {
      ...rest,
      links: links.map(({ points: _p, heights, ...l }) => ({ ...l, count: heights.length })),
    },
    packed: await through(bytes, new CompressionStream('deflate-raw')),
  };
}

/** The field of a record; null where another version packed it. */
export async function unpackWalkField(r: WalkFieldRecord): Promise<WalkFieldData | null> {
  if (r.version !== WALK_FIELD.version) return null;
  const { links, ...rest } = r.about;
  const all = await through(new Uint8Array(r.packed), new DecompressionStream('deflate-raw'));
  let at = 0;
  const take = (n: number): ArrayBuffer => all.slice(at, (at += n));
  const n = rest.w * rest.h;
  const blocks = n / (WALK_FIELD.block * WALK_FIELD.block);
  return {
    ...rest,
    cells: new Uint8Array(take(n)),
    rise: sum(new Uint8Array(take(n)), rest.w),
    base: new Float32Array(take(blocks * 4)),
    step: new Float32Array(take(blocks * 4)),
    links: links.map(({ count, ...l }) => ({
      ...l,
      points: new Float64Array(take(count * 24)),
      heights: new Float32Array(take(count * 4)),
    })),
  };
}

/** The field stored under `key`, or null. */
export async function loadWalkField(
  store: Pick<GameStore<WalkFieldRecord>, 'get'>,
  key: string,
): Promise<WalkFieldData | null> {
  const r = await store.get(key);
  return r ? unpackWalkField(r) : null;
}

export async function saveWalkField(
  store: Pick<GameStore<WalkFieldRecord>, 'put'>,
  key: string,
  f: WalkFieldData,
): Promise<WalkFieldRecord> {
  const r = await packWalkField(key, f);
  await store.put(r);
  return r;
}
