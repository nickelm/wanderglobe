/**
 * The grown trees' file (P-078, WP-2.248): one GLB in the package's `assets/kits/`, made by our own
 * script (`tools/treeKit/`), loaded as the settlements' kits are (`kit/kitFiles.ts`). Each tree has a
 * near and a middle form, `<kind>-<shape>_lod0` and `_lod1` (young, grown, broad, old), grown from one skeleton. The reader is
 * without three.js, so that the tests and the tools share it. The forest floor's saplings and bushes
 * are in the same file (WP-2.159, `TreeAbout.plant`): near to some 22 m, and a
 * far form; the ferns and the open land's bushes (WP-2.160a) have a third, still simpler.
 */
import { assetUrl } from '../../../core/assets';
import { openGlb, readAccessor } from '../kit/kitGlb';

/** Meters a card's corner may lie from its middle: what 127 stands for in `offset`. */
export const CARD_REACH = 2.54;
/** The limb's radius (m) that 255 stands for in a wood vertex's fourth `color` byte. */
export const WOOD_GIRTH = 2.55;

/** One form of a tree: indexed triangles, the wood first, then the cards from the outside in. */
export interface TreeMesh {
  /** xyz (m), the foot at 0, y up. On a card, its corner as it lies at rest. */
  position: Float32Array;
  /** The shading normal, xyz and 0, as signed bytes: a card's points out of its leaf mass. */
  normal: Int8Array;
  /**
   * Bytes: the place on the kind's ramp from dark to light, the sky seen, the hue (128 none), and on
   * a card how thin the leaves are, on wood the limb's radius (`WOOD_GIRTH`).
   */
  color: Uint8Array;
  /** On wood the turns round the limb and the meters along it; on a card the leaf atlas. */
  uv: Float32Array;
  /**
   * A card's own plane, as signed bytes; w tells the corner: its sign u's, its size v's (0.2: of a
   * fern's strip, whose corners lie left and right of its midrib). Zero on wood.
   */
  card: Int8Array;
  /** From the card's middle to the corner, 127 being `CARD_REACH`; w 127 on a card, 0 on wood. */
  offset: Int8Array;
  /** Bytes: how far the crown's sway, the limb's swing and the leaves' flutter move it, the phase. */
  wind: Uint8Array;
  index: Uint32Array;
}

export interface TreeAbout {
  kind: string;
  bark: string;
  leaf: string;
  /** Meters: the crown's top, its widest reach from the foot, the trunk's radius at 1.3 m. */
  height: number;
  spread: number;
  girth: number;
  /** The crown's leaf masses: center xyz, radius, half height. */
  masses: number[][];
  /** The height (m) of its lowest leaves at rest, and the triangles of wood in each form: they come first. */
  clear?: number;
  wood?: [number, number];
  /**
   * A sapling or a bush of the forest floor (WP-2.159): its cards are sprays that hang at their foot,
   * `offset` runs from there over `reach` m, `uv` is the sprays' atlas (`sprayKit.ts`), and all shapes
   * of its kind share one index.
   */
  plant?: boolean;
  reach?: number;
}

export interface GrownTree {
  id: string;
  /** Near (to about 40 m) and middle (to 200 m). */
  forms: [TreeMesh, TreeMesh];
  /** A fern's and an open land's bush's farthest form. */
  last?: TreeMesh;
  about: TreeAbout;
}

/** The URL of the trees' GLB. */
export function treeKitUrl(): URL {
  return (
    assetUrl('assets/kits/trees.glb') ??
    new URL('../../../../assets/kits/trees.glb', import.meta.url)
  );
}

/** The trees of a GLB by id (`oak-grown`). Throws on a file that breaks the kit's conventions. */
export function parseTrees(glb: ArrayBuffer): Map<string, GrownTree> {
  const { json, bin } = openGlb(glb);
  const about = (json as { asset?: { extras?: { trees?: Record<string, TreeAbout> } } }).asset
    ?.extras?.trees;
  const forms = new Map<string, TreeMesh[]>();
  for (const node of json.nodes ?? []) {
    const name = /^(.+)_lod([012])$/.exec(node.name ?? '');
    if (!name || node.mesh === undefined) throw new Error(`trees: node "${node.name}" is no form`);
    const p = json.meshes?.[node.mesh]?.primitives[0];
    if (!p || p.indices === undefined) throw new Error(`trees: ${node.name} is empty`);
    const get = (key: string, width: number) => {
      const i = p.attributes[key];
      if (i === undefined) throw new Error(`trees: ${node.name} lacks ${key}`);
      return readAccessor(json, bin, i, width);
    };
    const s8 = (key: string) => Int8Array.from(get(key, 4), (v) => Math.round(v * 127));
    const u8 = (key: string) => Uint8Array.from(get(key, 4), (v) => Math.round(v * 255));
    const list = forms.get(name[1]!) ?? [];
    forms.set(name[1]!, list);
    list[Number(name[2])] = {
      position: Float32Array.from(get('POSITION', 3)),
      normal: s8('NORMAL'),
      color: u8('COLOR_0'),
      uv: Float32Array.from(get('TEXCOORD_0', 2)),
      card: s8('_CARD'),
      offset: s8('_OFFSET'),
      wind: u8('_WIND'),
      index: Uint32Array.from(readAccessor(json, bin, p.indices, 1)),
    };
  }
  const out = new Map<string, GrownTree>();
  for (const [id, list] of forms) {
    const [near, middle, last] = list;
    const a = about?.[id];
    if (!near || !middle || !a) throw new Error(`trees: ${id} lacks a form or its description`);
    out.set(id, { id, forms: [near, middle], last, about: a });
  }
  if (out.size === 0) throw new Error('trees: the GLB holds no tree');
  return out;
}

let loading: Promise<Map<string, GrownTree> | null> | null = null;

/** The trees, fetched and read once; null, with one warning, where they cannot be. */
export function loadTrees(): Promise<Map<string, GrownTree> | null> {
  return (loading ??= (async () => {
    try {
      const r = await fetch(treeKitUrl());
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return parseTrees(await r.arrayBuffer());
    } catch (e) {
      console.warn('The grown trees did not load; the forest keeps its own.', e);
      return null;
    }
  })());
}
