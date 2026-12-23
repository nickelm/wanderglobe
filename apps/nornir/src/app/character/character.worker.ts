/** The characters' worker (P-051): `store.ts` on a thread of its own. */
import type { AnimClip } from '../../game/animation';
import type { CharacterManifest } from '../../game/character/manifest';
import type { BodyFrame } from '../../game/character/peoples';
import { buffersOf } from './merge';
import type { BuiltCharacter, MeshPlan } from './plan';
import { buffersOfClips, CharacterStore, readManifest } from './store';
import type { AssetReport, Reader, SetPixels, TextureSizes } from './store';

/** What is asked, by its name, and what comes back. */
export interface WorkerCalls {
  open: {
    /** `manifest` where the page has it already: the worker takes the place of one that died. */
    ask: {
      base: string;
      sizes: TextureSizes;
      meshLimit: number;
      manifest: CharacterManifest | null;
    };
    get: CharacterManifest;
  };
  mesh: { ask: { file: string; ahead: boolean }; get: null };
  clips: { ask: { file: string; frame: BodyFrame; ahead: boolean }; get: AnimClip[] };
  images: { ask: { set: string; ahead: boolean }; get: null };
  pixels: { ask: { set: string }; get: SetPixels };
  build: { ask: { plan: MeshPlan }; get: BuiltCharacter };
}
export type WorkerCall = keyof WorkerCalls;
export type WorkerRequest = {
  [C in WorkerCall]: { call: C; id: number; ask: WorkerCalls[C]['ask'] };
}[WorkerCall];
export type WorkerReply =
  | { id: number; get: WorkerCalls[WorkerCall]['get']; report: AssetReport | null }
  | { id: number; error: string };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(m: WorkerReply, transfer?: Transferable[]): void;
};

let store: CharacterStore | null = null;

/** A file that takes longer than this counts as failed (ms). */
const PATIENCE = 90_000;
/** A connection that broke is tried once more after a moment (ms), before anybody is told. */
const MOMENT = 1200;

/** What a server says for good: asking again at once would not help. */
class Refused extends Error {}

const reader = (base: string): Reader => ({
  async read(path, ahead, anew) {
    const url = new URL(path, base);
    // The one file whose name stays: a browser that kept it asks whether it is still the same, and
    // the build in its address keeps a server from giving a new page the last build's.
    const named = path !== 'manifest.json';
    if (!named) url.searchParams.set('v', __BUILD_COMMIT__);
    const get = async (cache: RequestCache) => {
      const res = await fetch(url, {
        cache,
        priority: ahead ? 'low' : 'auto',
        signal: AbortSignal.timeout(PATIENCE),
      });
      const problem = `The characters' file ${path} did not load: ${res.status}`;
      if (res.status >= 400 && res.status < 500) throw new Refused(problem);
      if (!res.ok) throw new Error(problem);
      return res.arrayBuffer();
    };
    try {
      return await get(!named ? 'no-cache' : anew ? 'reload' : 'default');
    } catch (e) {
      if (e instanceof Refused || (e as Error).name === 'TimeoutError') throw e;
      await new Promise((r) => setTimeout(r, MOMENT));
      return get('reload');
    }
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

async function answer(m: WorkerRequest): Promise<[WorkerCalls[WorkerCall]['get'], Transferable[]]> {
  if (m.call === 'open') {
    const { base, sizes, meshLimit } = m.ask;
    const from = reader(base);
    // Without a wait where it is given: what is asked next finds the store.
    const manifest = m.ask.manifest ?? (await readManifest(from));
    store = new CharacterStore(manifest, from, sizes, meshLimit);
    return [manifest, []];
  }
  if (!store) throw new Error('The characters are not open');
  switch (m.call) {
    case 'mesh':
      await store.mesh(m.ask.file, m.ask.ahead);
      return [null, []];
    case 'clips': {
      const clips = await store.clips(m.ask.file, m.ask.frame, m.ask.ahead);
      return [clips, buffersOfClips(clips)];
    }
    case 'images':
      await store.images(m.ask.set, m.ask.ahead);
      return [null, []];
    case 'pixels': {
      const p = await store.pixels(m.ask.set);
      return [p, [p.mask.buffer as ArrayBuffer, p.surface.buffer as ArrayBuffer]];
    }
    case 'build': {
      const built = await store.build(m.ask.plan);
      return [built, buffersOf(built)];
    }
  }
}

scope.onmessage = ({ data }) => {
  const { id } = data;
  answer(data).then(
    ([get, buffers]) => scope.postMessage({ id, get, report: store?.report ?? null }, buffers),
    (e: unknown) => scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) }),
  );
};
