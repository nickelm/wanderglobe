/** The characters' worker (P-051): loads their files once, then merges meshes as they are asked for. */
import type { MeshLibrary } from './library';
import { buffersOfFiles, loadFiles } from './load';
import type { LoadedFiles, Reader, TextureSizes } from './load';
import { buffersOf, buildCharacter } from './merge';
import type { BuiltCharacter, MeshPlan } from './plan';

export type WorkerRequest =
  | { type: 'load'; id: number; base: string; sizes: TextureSizes }
  | { type: 'build'; id: number; plan: MeshPlan };
export type WorkerReply =
  | { id: number; loaded: LoadedFiles }
  | { id: number; built: BuiltCharacter }
  | { id: number; error: string };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(m: WorkerReply, transfer?: Transferable[]): void;
};

let library: MeshLibrary | null = null;

const reader = (base: string): Reader => ({
  async read(path) {
    const url = new URL(path, base);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`The characters' file ${path} did not load: ${res.status}`);
    return res.arrayBuffer();
  },
  async decode(file, size) {
    // As the numbers they are: no color profile, no alpha worked into them.
    const image = await createImageBitmap(new Blob([file]), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
      resizeWidth: size,
      resizeHeight: size,
      resizeQuality: 'high',
    });
    const canvas = new OffscreenCanvas(size, size);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    image.close();
    return context.getImageData(0, 0, size, size).data;
  },
});

scope.onmessage = ({ data }) => {
  const fail = (e: unknown) =>
    scope.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) });
  if (data.type === 'load') {
    loadFiles(reader(data.base), data.sizes)
      .then((r) => {
        library = r.library;
        scope.postMessage({ id: data.id, loaded: r.loaded }, buffersOfFiles(r.loaded));
      })
      .catch(fail);
    return;
  }
  try {
    if (!library) throw new Error('The characters are not loaded');
    const built = buildCharacter(data.plan, library);
    scope.postMessage({ id: data.id, built }, buffersOf(built));
  } catch (e) {
    fail(e);
  }
};
