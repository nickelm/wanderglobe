/**
 * The world view's ground detail as the profile's named layers (WP-2.138, P-050, D-814):
 * `WorldScene.settings.layers`. Each layer's switch, range, ceiling and share are read from its
 * profile (`@nickelm/wanderglobe/profiles`) and written into the layer classes here, and nowhere
 * else; the benchmark's `?benchOff=` / `OFF=`, the app's URL switches and the debug panel write
 * the same object.
 *
 * A layer switched off is neither built nor drawn: its update returns at once, and what it had
 * built is let go (its meshes' GPU buffers disposed, its chunks dropped). Switched on again, it
 * builds afresh. What each layer holds beyond that is named in its writer below.
 */
import { GROUND_PROFILE } from '../../profiles/ground';
import { LAYER_NAMES, parseLayerList } from '../../profiles/layers';
import type { LayerBudget, LayerName, LayerPatch, ProfileLayers } from '../../profiles/layers';
import type { WorldScene } from './worldScene';

/** One layer's handle: read and write its budget at run time. */
export interface LayerHandle {
  readonly name: LayerName;
  /** Built and drawn; off, it holds no geometry and does no work. */
  enabled: boolean;
  /** The band it draws in (m from the eye): from, to. */
  range: readonly [number, number];
  /** The highest the eye may be over the ground for it to draw (m); undefined: none. */
  ceiling: number | undefined;
  /** Its weight in the shared build budget; null: outside it. */
  share: number | null;
  /** Its inner bands (m). */
  bands: Readonly<Record<string, number>> | undefined;
  /** The budget as it stands. */
  readonly budget: LayerBudget;
}

/** `WorldScene.settings.layers`: a handle per layer, and changes to several at once. */
export type SceneLayers = { readonly [K in LayerName]: LayerHandle } & {
  /** Every layer's budget as it stands. */
  current(): ProfileLayers;
  /** Applies a profile's layers, or a change to some of them. */
  apply(patch: LayerPatch): void;
  /**
   * Switches the named layers off (a comma-separated list of names, the bench's aliases or
   * `all`); returns the layers named. Throws a RangeError on a name that is none.
   */
  off(list: string | null | undefined): LayerName[];
  /** @internal Builds everything placed on the ground again (`WorldSceneSettings.fineScales`). */
  regrow(): void;
};

/** The scene's parts the layers reach (`WorldScene`). */
type Host = Pick<
  WorldScene,
  | 'grass'
  | 'groundCover'
  | 'forestFloor'
  | 'structures'
  | 'forest'
  | 'terrain'
  | 'fieldBoundaries'
  | 'tunnels'
  | 'openings'
  | 'cities'
  | 'bridges'
  | 'sites'
  | 'builds'
> & { citiesOn: boolean };

/** The ground profile's range of a layer whose own kit holds its ranges relative to it. */
const BASE_RANGE = {
  grass: GROUND_PROFILE.layers.grass.range[1],
  cover: GROUND_PROFILE.layers.cover.range[1],
  forestFloor: GROUND_PROFILE.layers.forestFloor.range[1],
};

/** The cover's flowers from before the meadows (WP-2.160b). */
const FLOWER_TUFTS = [
  'cover-flowers-cream',
  'cover-flowers-yellow',
  'cover-flowers-violet',
] as const;

/** The shared build budget's lease names of the layers on it. */
const LEASES: Partial<Record<LayerName, string>> = {
  cover: 'cover',
  forestFloor: 'floor',
  buildings: 'buildings',
  trees: 'trees',
  fieldBoundaries: 'boundaries',
  settlementDetail: 'settlements',
};

const sameRange = (a: LayerBudget | null, b: LayerBudget) =>
  a !== null && a.range[0] === b.range[0] && a.range[1] === b.range[1];
const sameBands = (a: LayerBudget | null, b: LayerBudget) =>
  a !== null && JSON.stringify(a.bands ?? {}) === JSON.stringify(b.bands ?? {});
const on = (b: boolean) => (b ? 1 : 0);

/**
 * Writes a layer's budget into the scene. `was` is the budget before (null: the scene's first
 * write, which only sets values and lets nothing go).
 */
const WRITERS: Record<LayerName, (s: Host, b: LayerBudget, was: LayerBudget | null) => void> = {
  // The grass carpet: its field, clumps and shells; the field's small GPU inputs stay.
  grass: (s, b, was) => {
    const g = s.grass;
    g.enabled = b.enabled;
    g.rangeScale = b.range[1] / BASE_RANGE.grass;
    g.maxAltitude = b.ceiling ?? Infinity;
    if (was && (!b.enabled || !sameRange(was, b))) g.release();
  },
  // The flowers: their heads in the carpet, and the meadows' color in the ground's shader. The old
  // tufts of flowers keep their places and are drawn only without them.
  flowers: (s, b, was) => {
    const f = s.grass.flowers;
    f.enabled = b.enabled;
    f.range = b.range[1];
    s.terrain.land.bloom.strength.value = on(b.enabled);
    s.groundCover.hide(b.enabled ? FLOWER_TUFTS : []);
    if (was && !b.enabled) f.release();
  },
  // The cover: its chunks and each kind's mesh; the roots' GPU tables stay.
  cover: (s, b, was) => {
    const c = s.groundCover;
    c.enabled = b.enabled;
    c.rangeScale = b.range[1] / BASE_RANGE.cover;
    if (was && !b.enabled) c.release();
    else if (was && !sameRange(was, b)) c.clear();
  },
  // The forest's floor, a second cover layer with a kit of its own (WP-2.231a); as the cover.
  forestFloor: (s, b, was) => {
    const c = s.forestFloor;
    c.enabled = b.enabled;
    c.rangeScale = b.range[1] / BASE_RANGE.forestFloor;
    if (b.bands?.simple !== undefined) c.simpleFrom = b.bands.simple;
    if (was && !b.enabled) c.release();
    else if (was && !sameRange(was, b)) c.clear();
  },
  buildings: (s, b, was) => {
    const t = s.structures;
    t.enabled = b.enabled;
    t.range.value = b.range[1];
    t.maxAltitude = b.ceiling ?? Infinity;
    if (was && !b.enabled) t.clear();
  },
  // The mesh trees; the impostors are placed with them (2.138b separates the two).
  trees: (s, b, was) => {
    const f = s.forest;
    f.enabled = b.enabled;
    f.meshRange.value = b.range[1];
    f.maxAltitude = b.ceiling ?? Infinity;
    if (was && !b.enabled) f.clear();
  },
  impostors: (s, b, was) => {
    const f = s.forest;
    f.tiers.enabled.value = on(b.enabled);
    f.impostorRange.value = b.range[1];
    if (b.bands?.crests !== undefined) f.tiers.crestRange.value = b.bands.crests;
    // The parts hold their impostors' meshes: placed again without (or with) them. A range
    // takes effect as the parts are compacted.
    if (was && was.enabled !== b.enabled) f.clear();
  },
  // The shell is drawn with the terrain from its tiles' instances; off, it is not drawn.
  canopy: (s, b) => {
    const c = s.terrain.canopy;
    c.enabled.value = on(b.enabled);
    c.near.value = b.range[0];
    c.range.value = b.range[1];
  },
  fieldBoundaries: (s, b, was) => {
    const l = s.fieldBoundaries;
    l.enabled = b.enabled;
    l.range = b.range[1];
    if (b.bands?.near !== undefined) l.nearRange = b.bands.near;
    l.maxAltitude = b.ceiling ?? Infinity;
    if (was && !b.enabled) l.release();
    else if (was && (!sameRange(was, b) || !sameBands(was, b))) l.clear();
  },
  // Built by the field boundaries' layer while it is on.
  terraceFaces: (s, b, was) => {
    const l = s.fieldBoundaries;
    l.stoneFaces = b.enabled;
    l.faceRange = b.range[1];
    if (was && (was.enabled !== b.enabled || !sameRange(was, b))) l.clear();
  },
  // Paint in the terrain's shader: off, its loop reads no paths. The paths' tables stay.
  footpaths: (s, b) => {
    s.terrain.roadStyle.paths.value = on(b.enabled);
  },
  tunnelInteriors: (s, b, was) => {
    for (const l of [s.tunnels, s.openings]) {
      l.enabled = b.enabled;
      l.range = b.range[1];
      l.maxAltitude = b.ceiling ?? Infinity;
      if (was && !b.enabled) l.clear();
    }
  },
  // Off, the planned settlements give way to the town scatter of `buildings`, as `CITIES=0`.
  settlementDetail: (s, b, was) => {
    const c = s.cities;
    s.citiesOn = b.enabled;
    c.prismRange = b.range[1];
    if (b.bands?.kit !== undefined) c.kitRange = b.bands.kit;
    if (b.bands?.boxes !== undefined) c.boxRange = b.bands.boxes;
    c.maxAltitude = b.ceiling ?? Infinity;
    if (was && !b.enabled) c.clear();
  },
  // Paint in the terrain's shader; the roads' tables stay (the rivers' machinery shares them).
  // The profile's band is the shader's constant, read when the terrain's materials are built.
  roads: (s, b) => {
    s.terrain.roadStyle.enabled.value = on(b.enabled);
  },
  bridges: (s, b, was) => {
    const l = s.bridges;
    l.enabled = b.enabled;
    l.range = b.range[1];
    l.maxAltitude = b.ceiling ?? Infinity;
    if (was && !b.enabled) l.clear();
  },
  // Switched off, the stones go and what is laid stays: the ground is the world's.
  sites: (s, b, was) => {
    const l = s.sites;
    l.enabled = b.enabled;
    l.stones = b.range[1];
    l.maxAltitude = b.ceiling ?? Infinity;
    if (was && !b.enabled) l.dropStones();
  },
  // The painted ground: one uniform branch skips it. Its range is the shader's constant, read
  // when the terrain's materials are built; the paint kit's textures stay.
  fineBands: (s, b) => {
    s.terrain.paint.strength.value = on(b.enabled);
  },
  // The ground's shapes of 6 to 50 m, in the terrain's meshes: a change builds the meshes and
  // their kernel again, and everything placed on them. How far they draw follows the levels.
  fineRelief: (s, b, was) => {
    s.terrain.drawFineRelief = b.enabled;
    if (was && was.enabled !== b.enabled) regrow(s);
  },
};

/** Drops everything placed on the ground, which has changed; each layer builds afresh. */
function regrow(s: Host): void {
  s.grass.release();
  s.groundCover.clear();
  s.forestFloor.clear();
  s.structures.clear();
  s.forest.clear();
  s.fieldBoundaries.clear();
  s.cities.clear();
  s.bridges.clear();
  s.sites.dropStones();
}

/**
 * The scene's layers, written from `layers` (the profile's) at once: under the ground profile
 * every value written is the one the layer had.
 */
export function sceneLayers(host: Host, layers: ProfileLayers): SceneLayers {
  const state = {} as Record<LayerName, LayerBudget>;
  const write = (name: LayerName, b: LayerBudget, was: LayerBudget | null) => {
    state[name] = b;
    WRITERS[name](host, b, was);
    const lease = LEASES[name];
    if (lease) host.builds.weights.set(lease, b.share ?? 0);
  };
  const change = (name: LayerName, patch: Partial<LayerBudget>) => {
    const was = state[name];
    const next: LayerBudget = { ...was, ...patch };
    write(name, next, was);
  };
  const out: Record<string, unknown> = {
    regrow: () => regrow(host),
    current: () => ({ ...state }) as ProfileLayers,
    apply: (patch: LayerPatch) => {
      for (const [name, p] of Object.entries(patch)) {
        if (!(LAYER_NAMES as readonly string[]).includes(name))
          throw new RangeError(`layers: no layer named "${name}"`);
        if (p) change(name as LayerName, p);
      }
    },
    off: (list: string | null | undefined) => {
      const { layers: named, unknown } = parseLayerList(list);
      if (unknown.length) throw new RangeError(`layers: unknown layer "${unknown[0]}"`);
      for (const n of named) change(n, { enabled: false });
      return named;
    },
  };
  for (const name of LAYER_NAMES) {
    const handle: LayerHandle = {
      name,
      get enabled() {
        return state[name].enabled;
      },
      set enabled(v: boolean) {
        if (v !== state[name].enabled) change(name, { enabled: v });
      },
      get range() {
        return state[name].range;
      },
      set range(v: readonly [number, number]) {
        change(name, { range: [v[0], v[1]] });
      },
      get ceiling() {
        return state[name].ceiling;
      },
      set ceiling(v: number | undefined) {
        change(name, { ceiling: v });
      },
      get share() {
        return state[name].share;
      },
      set share(v: number | null) {
        change(name, { share: v });
      },
      get bands() {
        return state[name].bands;
      },
      set bands(v: Readonly<Record<string, number>> | undefined) {
        change(name, { bands: v });
      },
      get budget() {
        return state[name];
      },
    };
    out[name] = handle;
    write(name, layers[name], null);
  }
  return out as SceneLayers;
}
