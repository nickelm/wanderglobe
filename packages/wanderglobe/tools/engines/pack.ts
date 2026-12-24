/**
 * Plain data as a text and one block of bytes, which every JavaScript engine can read back to the
 * same bits: typed arrays go into the bytes, the rest into JSON, whose shortest decimal numbers
 * give back every float64. What JSON has no word for (NaN, the infinities, −0, undefined) and the
 * typed arrays stand in it as `[mark, …]`; a list as `['', …]`.
 */

export interface Packed {
  text: string;
  bytes: Uint8Array<ArrayBuffer>;
}

const TYPES = {
  Float64Array,
  Float32Array,
  Int32Array,
  Uint32Array,
  Int16Array,
  Uint16Array,
  Uint8Array,
  Int8Array,
};
type TypeName = keyof typeof TYPES;

const ODD: Record<string, unknown> = {
  nan: NaN,
  inf: Infinity,
  '-inf': -Infinity,
  '-0': -0,
  undefined: undefined,
};

export function pack(value: unknown): Packed {
  const arrays: ArrayBufferView[] = [];
  let length = 0;
  const plain = (v: unknown): unknown => {
    for (const [mark, odd] of Object.entries(ODD)) if (Object.is(v, odd)) return [mark];
    if (v === null || typeof v !== 'object') {
      if (v !== null && !['number', 'string', 'boolean'].includes(typeof v))
        throw new TypeError(`Cannot pack a ${typeof v}`);
      return v;
    }
    if (ArrayBuffer.isView(v)) {
      const type = v.constructor.name;
      if (!(type in TYPES)) throw new TypeError(`Cannot pack a ${type}`);
      const at = length;
      arrays.push(v);
      length += Math.ceil(v.byteLength / 8) * 8;
      return [type, at, v.byteLength];
    }
    if (Array.isArray(v)) return ['', ...v.map(plain)];
    if (v instanceof Map || v instanceof Set) throw new TypeError('Cannot pack a map or a set');
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  };
  const text = JSON.stringify(plain(value));
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const a of arrays) {
    bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    at += Math.ceil(a.byteLength / 8) * 8;
  }
  return { text, bytes };
}

/** The value again; every array with a buffer of its own. */
export function unpack({ text, bytes }: Packed): unknown {
  const read = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (!Array.isArray(v))
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, read(x)]));
    const mark = v[0] as string;
    if (mark === '') return v.slice(1).map(read);
    if (mark in ODD) return ODD[mark];
    const [, at, length] = v as [TypeName, number, number];
    return new TYPES[mark as TypeName](
      bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + at + length),
    );
  };
  return read(JSON.parse(text));
}
