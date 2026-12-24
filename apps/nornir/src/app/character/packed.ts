/**
 * A GLB as it was before it was packed. Ours are gzipped (`.glbz`): the server packs a page's
 * scripts, but no GLB. One that is not comes back as it is.
 *
 * By itself, so that a page which wants one such file (the proving ground's wolf) does not take
 * the characters' store with it.
 */
export async function unpacked(file: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(file);
  if (a !== 0x1f || b !== 0x8b) return file;
  const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
