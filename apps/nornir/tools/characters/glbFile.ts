/** A GLB of a glTF's JSON and its binary parts, each a multiple of 4 bytes long, `length` in all. */
export function glb(json: object, parts: readonly Uint8Array[], length: number): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const head = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + head + 8 + length);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, out.length, true);
  v.setUint32(12, head, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + head);
  out.set(text, 20);
  v.setUint32(20 + head, length, true);
  v.setUint32(24 + head, 0x004e4942, true);
  let at = 28 + head;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
