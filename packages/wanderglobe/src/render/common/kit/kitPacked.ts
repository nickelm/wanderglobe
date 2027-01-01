/**
 * The reader of a packed kit file (WP-2.305, D-1470; `write_packed` in
 * tools/settlementKit/kit/export.py writes them): the same geometry as the kit's GLB, a seventh of
 * its size. The numbers are whole (0.1 mm, thousandths of a normal before it is made unit, and of
 * a meter for the texture), each kept as the difference from the vertex before, one component after
 * another and byte by byte, and the whole is compressed by gzip, which every browser with WebGPU
 * can undo by itself.
 */
import type { Slot } from '../../../world/settlements/grown/stylePack';
import { KIT_LODS, KIT_NEUTRAL, meshBounds, SLOT_INDEX } from './kitGlb';
import type { KitMesh, KitPart } from './kitGlb';

const MAGIC = 'WGKIT1\0\0';
/** Bytes a number takes: x, y, z, the normal's three, u, v, the color's three, the index. */
const PLANES = [3, 3, 3, 2, 2, 2, 3, 3, 2, 2, 2, 2] as const;
const INDEX = 11;

interface Header {
  kit: string;
  slots: string[];
  /** Per part and level: slot, vertices and indices of each run, one after another. */
  parts: [id: string, lods: number[][]][];
}

/** A file's bytes as they were before gzip; a host may already have undone that on the way. */
export async function inflate(file: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (file[0] !== 0x1f || file[1] !== 0x8b) return file;
  const plain = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(plain).arrayBuffer());
}

/** The parts of an inflated kit file by id. */
export function parsePacked(bytes: Uint8Array): Map<string, KitPart> {
  const text = (from: number, to: number) => new TextDecoder().decode(bytes.subarray(from, to));
  if (text(0, 8) !== MAGIC) throw new Error('kit: not a packed kit');
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
  const head = JSON.parse(text(12, 12 + size)) as Header;
  const slots = head.slots.map((s) => {
    const k = SLOT_INDEX[s as Slot];
    if (k === undefined) throw new Error(`kit: "${s}" is no slot`);
    return k;
  });
  let vertices = 0;
  let indices = 0;
  for (const [, lods] of head.parts)
    for (const runs of lods)
      for (let i = 0; i < runs.length; i += 3) {
        vertices += runs[i + 1]!;
        indices += runs[i + 2]!;
      }
  // Where each component's first plane lies, and how far apart its planes are.
  const count = (c: number) => (c === INDEX ? indices : vertices);
  const starts: number[] = [];
  let at = 12 + size;
  PLANES.forEach((n, c) => {
    starts.push(at);
    at += n * count(c);
  });
  if (at !== bytes.length) throw new Error('kit: the file is cut short');
  const word = (c: number, i: number): number => {
    const from = starts[c]! + i;
    const step = count(c);
    const low = bytes[from]! | (bytes[from + step]! << 8);
    return PLANES[c] === 3 ? low | (bytes[from + 2 * step]! << 16) : low;
  };

  const parts = new Map<string, KitPart>();
  const seen = { v: 0, i: 0 };
  for (const [id, lods] of head.parts) {
    const read = lods.map((runs) => readMesh(runs, slots, word, seen));
    while (read.length < KIT_LODS) read.push(null);
    parts.set(id, { id, lods: read, bounds: meshBounds(read.find((m) => m !== null) ?? null) });
  }
  return parts;
}

function readMesh(
  runs: readonly number[],
  slots: readonly number[],
  word: (component: number, i: number) => number,
  seen: { v: number; i: number },
): KitMesh | null {
  if (runs.length === 0) return null;
  let n = 0;
  let m = 0;
  for (let i = 0; i < runs.length; i += 3) {
    n += runs[i + 1]!;
    m += runs[i + 2]!;
  }
  const out: KitMesh = {
    position: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    color: new Float32Array(n * 3),
    uv: new Float32Array(n * 2),
    slot: new Uint8Array(n),
    index: new Uint32Array(m),
  };
  const q = new Int32Array(INDEX);
  let v = 0;
  let t = 0;
  for (let k = 0; k < runs.length; k += 3) {
    const first = v;
    out.slot.fill(slots[runs[k]!]!, v, v + runs[k + 1]!);
    q.fill(0);
    for (let i = 0; i < runs[k + 1]!; i++, v++, seen.v++) {
      for (let c = 0; c < INDEX; c++) {
        const w = word(c, seen.v);
        q[c] = q[c]! + (w & 1 ? -(w + 1) / 2 : w / 2);
      }
      const l = Math.sqrt(q[3]! ** 2 + q[4]! ** 2 + q[5]! ** 2) || 1;
      for (let c = 0; c < 3; c++) {
        out.position[v * 3 + c] = q[c]! / 1e4;
        out.normal[v * 3 + c] = q[3 + c]! / l;
        out.color[v * 3 + c] = q[8 + c]! / 255 / KIT_NEUTRAL;
      }
      out.uv[v * 2] = q[6]! / 1e3;
      out.uv[v * 2 + 1] = q[7]! / 1e3;
    }
    // An index is how far it lies under the next vertex that no index has named.
    let next = 0;
    for (let i = 0; i < runs[k + 2]!; i++, t++, seen.i++) {
      const a = next - word(INDEX, seen.i);
      if (a === next) next++;
      out.index[t] = first + a;
    }
  }
  return out;
}
