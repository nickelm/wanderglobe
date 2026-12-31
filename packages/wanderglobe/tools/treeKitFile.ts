/**
 * The grown trees for the headless tools (WP-2.248c): `TREES=grown` reads the package's kit,
 * `TREES=<file.glb>` another build of it, and `TREES=standins` fills a kit that has few trees yet: every
 * kind and shape it lacks is made from its oak, scaled and turned, to try the woods' variety and cost.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CARD_REACH, parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import type { GrownTree, TreeMesh } from '../src/render/common/models/treeKit';

export function readTrees(which: string): Map<string, GrownTree> {
  const file = which === 'grown' || which === 'standins' ? fileURLToPath(treeKitUrl()) : which;
  const b = readFileSync(file);
  const kit = parseTrees(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  return which === 'standins' ? withStandIns(kit) : kit;
}

/** Height and width over the oak's, the turn (rad). */
const SHAPES = {
  young: [0.62, 0.5, 1],
  grown: [1, 1, 0],
  broad: [0.92, 1.15, 2.2],
  old: [1.2, 1.12, 4],
} as const;
const KINDS = {
  oak: [1, 1],
  broadleaf: [1.1, 0.85],
  birch: [1.15, 0.55],
  poplar: [1.45, 0.4],
  fir: [1.4, 0.45],
  pine: [1.3, 0.55],
} as const;

/** The kit with a stand-in for each kind and shape it has not. */
export function withStandIns(kit: ReadonlyMap<string, GrownTree>): Map<string, GrownTree> {
  const out = new Map(kit);
  const oak = kit.get('oak-grown')!;
  for (const [kind, [tall, wide]] of Object.entries(KINDS))
    for (const [shape, [h, w, turn]] of Object.entries(SHAPES)) {
      const id = `${kind}-${shape}`;
      if (!out.has(id)) out.set(id, scaled(oak, id, kind, h * tall, w * wide, turn));
    }
  return out;
}

function scaled(
  from: GrownTree,
  id: string,
  kind: string,
  tall: number,
  wide: number,
  turn: number,
): GrownTree {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  /** Turns the xyz of every `stride` numbers. */
  const turned = <T extends Float32Array | Int8Array>(a: T, stride: number): T => {
    const out = a.slice() as T;
    for (let i = 0; i < a.length; i += stride) {
      out[i] = a[i]! * c + a[i + 2]! * s;
      out[i + 2] = a[i + 2]! * c - a[i]! * s;
    }
    return out;
  };
  const form = (m: TreeMesh): TreeMesh => {
    const position = m.position.slice();
    // The leaves keep their size: only the cards' middles move.
    for (let i = 0; i < position.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const arm = (m.offset[(i / 3) * 4 + k]! / 127) * CARD_REACH;
        position[i + k] = (position[i + k]! - arm) * (k === 1 ? tall : wide) + arm;
      }
    return {
      ...m,
      position: turned(position, 3),
      normal: turned(m.normal, 4),
      card: turned(m.card, 4),
      offset: turned(m.offset, 4),
    };
  };
  const { about } = from;
  return {
    id,
    forms: [form(from.forms[0]), form(from.forms[1])],
    about: {
      ...about,
      kind,
      height: about.height * tall,
      spread: about.spread * wide,
      girth: about.girth * wide,
    },
  };
}
