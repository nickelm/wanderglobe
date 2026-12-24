/**
 * The characters' two texture arrays on one renderer (P-051): a layer for each texture set in use,
 * so that one material draws every character. `mask` says how light a texel is and which dye it
 * takes, `surface` holds the normal and the occlusion (`character/manifest.ts`).
 *
 * The arrays grow with the sets: larger ones are made and the old layers copied over on the GPU,
 * with their mipmaps. The material keeps its two nodes and gets the new arrays in them, which
 * changes a bind group and no pipeline. A layer nobody uses any more is taken before a new one.
 * The page keeps no texels.
 *
 * A desktop takes both at the files' size: the relief of mail, cloth and bark is a little crisper
 * from close by than with the surface at half of it, as it was. A touch screen takes half of
 * both (D-914). A set is 11.2 MB on the GPU, or 2.8.
 */
import {
  Box3,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  Vector3,
} from 'three/webgpu';
import type { Texture, TextureNode, WebGPURenderer } from 'three/webgpu';
import { texture } from 'three/tsl';
import { SHAPES } from '../../game/character/shapes';
import type { CharacterAssets } from './assets';
import type { SetPixels, TextureSizes } from './store';

export const TEXTURE_SIZES: Readonly<Record<'full' | 'touch', TextureSizes>> = {
  full: { mask: 1024, surface: 1024 },
  touch: { mask: 512, surface: 512 },
};

/** Layers more than are needed when the arrays grow, so that the next set or two find room. */
const SPARE = 1;

const KINDS = ['mask', 'surface'] as const;
type Kind = (typeof KINDS)[number];

interface Layer {
  at: number;
  users: number;
  ready: Promise<void>;
}

/** Sets that are kept in the arrays. */
export interface HeldSets {
  readonly ready: Promise<unknown>;
  release(): void;
}

/** What a set takes on the GPU, mipmaps included (bytes). */
export const setBytes = (s: TextureSizes): number =>
  Math.round(((s.mask ** 2 + s.surface ** 2) * 4 * 4) / 3);

export class CharacterTextures {
  /** What the material samples. */
  readonly mask: TextureNode;
  readonly surface: TextureNode;
  /** The arrays' layers. */
  capacity = 0;
  private readonly layers = new Map<string, Layer>();
  /** Copies made of the arrays: each array has a version of its own, by which three tells them apart. */
  private grown = 0;
  private gone = false;
  private readonly sizes: TextureSizes;
  /** How many sets there are but for the shapes' own (P-056). */
  private readonly anybodys: number;

  /** Without a renderer it keeps the books and draws nothing (a test). */
  constructor(
    private readonly assets: Pick<CharacterAssets, 'manifest' | 'pixels' | 'sizes'>,
    private readonly renderer: WebGPURenderer | null,
  ) {
    this.sizes = assets.sizes;
    const { textures, skinned } = assets.manifest;
    const beasts = new Set(SHAPES.flatMap((s) => s.parts.map((p) => p.id)));
    const worn = new Set(skinned.filter((m) => !beasts.has(m.part)).map((m) => m.texture));
    const only = new Set(skinned.map((m) => m.texture).filter((t) => !worn.has(t)));
    this.anybodys = textures.length - only.size;
    // Something to compile the material with before there is a set.
    this.mask = texture(this.array('mask', 1, new Uint8Array(4), 1));
    this.surface = texture(this.array('surface', 1, new Uint8Array(4), 1));
  }

  /** On the GPU, mipmaps included. */
  get bytes(): number {
    return this.capacity * setBytes(this.sizes);
  }

  /** Where a set lies: one that is held. */
  readonly layerOf = (set: string): number => this.layers.get(set)?.at ?? 0;

  /** Keeps some sets in the arrays, from the moment they are there until they are let go. */
  hold(sets: readonly string[]): HeldSets {
    if (this.gone) return { ready: DONE, release() {} };
    const missing = sets.filter((s) => !this.layers.has(s));
    const held = sets.flatMap((s) => this.layers.get(s) ?? []);
    for (const l of held) l.users++;
    this.makeRoom(missing.length);
    for (const set of missing) {
      const l: Layer = { at: this.free(), users: 1, ready: DONE };
      this.layers.set(set, l);
      held.push(l);
      l.ready = this.assets.pixels(set).then((p) => {
        // Nobody waits any more, and the layer may be another set's by now.
        if (!this.gone && this.layers.get(set) === l) this.fill(l.at, p);
      });
      // Not kept as if it were there: whoever holds it next asks for it again.
      l.ready.catch(() => {
        if (this.layers.get(set) === l) this.layers.delete(set);
      });
    }
    return {
      ready: Promise.all(held.map((l) => l.ready)),
      release: () => {
        for (const l of held) l.users--;
        held.length = 0;
      },
    };
  }

  dispose(): void {
    this.gone = true;
    for (const k of KINDS) this[k].value.dispose();
  }

  // ---- The layers

  /** A layer without a set. */
  private free(): number {
    const taken = new Set([...this.layers.values()].map((l) => l.at));
    let at = 0;
    while (taken.has(at)) at++;
    return at;
  }

  private makeRoom(count: number): void {
    for (const [set, l] of this.layers) {
      if (this.layers.size + count <= this.capacity) return;
      if (l.users === 0) this.layers.delete(set);
    }
    const need = this.layers.size + count;
    if (need <= this.capacity) return;
    // The spare layer is for a set that anybody may wear: a shape's is taken as someone comes who
    // goes into one.
    const all = this.anybodys;
    this.grow(this.capacity === 0 ? need : Math.max(need, Math.min(need + SPARE, all)));
  }

  private grow(to: number): void {
    const { renderer, capacity } = this;
    this.grown++;
    this.capacity = to;
    if (!renderer) return;
    for (const kind of KINDS) {
      const size = this.sizes[kind];
      const old = this[kind].value;
      const next = this.array(kind, size, null, to);
      renderer.initTexture(next);
      if (capacity > 0) this.copy(renderer, old, next, size, capacity, 0);
      this[kind].value = next;
      old.dispose();
    }
  }

  private fill(at: number, p: SetPixels): void {
    const { renderer } = this;
    if (!renderer) return;
    for (const kind of KINDS) {
      const size = this.sizes[kind];
      const one = this.array(kind, size, p[kind], 1);
      renderer.initTexture(one);
      this.copy(renderer, one, this[kind].value, size, 1, at);
      one.dispose();
    }
  }

  /** Copies `count` layers with their mipmaps, from the first on, to where `at` is. */
  private copy(
    renderer: WebGPURenderer,
    from: Texture,
    to: Texture,
    size: number,
    count: number,
    at: number,
  ): void {
    PLACE.set(0, 0, at);
    for (let l = 0; size >> l > 0; l++) {
      BOX.max.set(size >> l, size >> l, count);
      renderer.copyTextureToTexture(from, to, BOX, PLACE, l, l);
    }
  }

  /** An array of `count` layers: with texels it makes its mipmaps, without them it waits for copies. */
  private array(kind: Kind, size: number, texels: Uint8Array | null, count: number) {
    const t = new DataArrayTexture(texels as Uint8Array<ArrayBuffer> | null, size, size, count);
    t.name = `characters ${kind}`;
    t.colorSpace = NoColorSpace;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    if (texels === null) {
      t.source.dataReady = false;
      t.mipmapsAutoUpdate = false;
      // three makes a new bind group for another array only where its version is another one.
      t.version = 1 + this.grown;
    }
    return t;
  }
}

const DONE = Promise.resolve();
const BOX = new Box3(new Vector3(), new Vector3());
const PLACE = new Vector3();
