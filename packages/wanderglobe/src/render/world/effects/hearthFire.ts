/**
 * Fires of cards: the one in the hearth of the room near the eye (WP-2.226), and those that burn in
 * the open in a village at night (WP-2.297). Tongues of flame, sparks and a glow round them, blended
 * cards in one draw for all the fires of a kind (`overlayCards.ts`). The puffs' campfire is not for a room:
 * its puffs dissolve within some meters of the lens, and their dither shows on a dark fireback.
 *
 * The tongues stay where they are and burn by the clock: each is a shape that narrows upward, bent
 * and torn by waves that run up it, so that nothing is born or dies in sight. Sparks rise from the
 * logs, wander and go out, one after the other. The embers themselves are the room's own box, which
 * glows by itself (`PANE.flame`), and the light the fire throws is the room's (`roomLight.ts`).
 */
import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MeshBasicNodeMaterial,
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { Group, Node, UniformArrayNode, UniformNode } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraWorldMatrix,
  cross,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  length,
  mix,
  normalize,
  positionGeometry,
  pow,
  select,
  sin,
  smoothstep,
  uniform,
  uniformArray,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { hash01 } from '../../common/kit/cellMesh';
import { OverlayCards } from './overlayCards';
import type { CardOverlay } from './overlayCards';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** What a kind of fire looks like; the lengths (m) are those of one of size 1. */
export interface FlameLook {
  tongues: number;
  sparks: number;
  /** The bed of logs the flames stand on: half its width along the wall and its depth. */
  bed: readonly [number, number];
  /** The tallest tongue, in the middle, and the lowest, at the sides; half a tongue's width. */
  tall: readonly [number, number];
  wide: readonly [number, number];
  heart: readonly [number, number, number];
  body: readonly [number, number, number];
  tip: readonly [number, number, number];
  spark: readonly [number, number, number];
  /** How high the sparks rise. */
  rise: number;
  /** The glow round it: its radius and cover. */
  glow: readonly [number, number];
  /** Not drawn beyond this; it fades out over the last third. */
  reach: number;
  /** In the open: the bed is round, and the flames sink as the fire burns down. */
  open: boolean;
}

export const FIRE_LOOK = {
  tongues: 9,
  sparks: 14,
  /** The bed of logs the flames stand on: half its width along the wall and its depth (m). */
  bed: [0.44, 0.17],
  /** The tallest tongue, in the middle, and the lowest, at the sides (m); half a tongue's width. */
  tall: [0.95, 0.42],
  wide: [0.15, 0.24],
  /**
   * Linear light: the heart of a flame, its body and its tips. Held low, as the puffs' fire is
   * (`FIRE_PEAK`): brighter, the tone mapping bleaches it.
   */
  heart: [0.9, 0.42, 0.04],
  body: [0.62, 0.135, 0.006],
  tip: [0.34, 0.03, 0.001],
  spark: [1.1, 0.42, 0.06],
  rise: 1.15,
  /** The glow round it: its radius (m) and cover. */
  glow: [0.85, 0.16],
  /** Not drawn beyond this (m); it fades out over the last third. */
  reach: 45,
  open: false,
} as const satisfies FlameLook;

/** A great fire; a basket's is the same at half the size. */
export const OPEN_FIRE = {
  ...FIRE_LOOK,
  tongues: 15,
  sparks: 18,
  bed: [0.5, 0.5],
  tall: [1.75, 0.75],
  wide: [0.24, 0.38],
  rise: 3.4,
  glow: [1.9, 0.14],
  reach: 170,
  open: true,
} as const satisfies FlameLook;

/** The most fires in the open at once. */
export const OPEN_FIRES = 8;

const KIND = { glow: 0, tongue: 1, spark: 2 } as const;

/** Where a fire burns: its place, and unit vectors along its wall and out of it, along × out up. */
export interface FirePlace {
  at: Vec3d;
  along: Readonly<Vector3>;
  out: Readonly<Vector3>;
  /** Fires in a row along it, and how far apart (m); absent, one. */
  count?: number;
  apart?: number;
}

/** One fire of the draw: along × out is up, `size` scales all of it, `burning` is about 1, or less
 * where an open one has burned down. */
export interface Flame {
  at: Vec3d;
  along: Readonly<Vector3>;
  out: Readonly<Vector3>;
  size: number;
  burning: number;
}

/** The most fires in a row. */
export const FIRES = 3;

function fireMaterial(
  u: Flames['u'],
  look: FlameLook,
  name: string,
  sceneDistance: F | null,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthTest: sceneDistance === null,
    depthWrite: false,
    side: DoubleSide,
  });
  m.name = sceneDistance ? name : `${name}, direct`;
  /** Kind, place along the bed (−1..1), place out of the wall (−1..1), seed. */
  const card = attribute('fireCard', 'vec4') as V4;
  /** Which fire it belongs to. */
  const nth = attribute('fireNth', 'float') as F;
  const vCard = varyingProperty('vec4', 'vFireCard');
  const vRel = varyingProperty('vec4', 'vFireRel');
  const vBurn = varyingProperty('float', 'vFireBurn');

  m.positionNode = Fn(() => {
    const time = u.time as unknown as F;
    const of = (k: number): V4 => u.fires.element(nth.toInt().mul(3).add(k)) as unknown as V4;
    const place = of(0).toVar();
    const size = place.w as F;
    const at = place.xyz as unknown as V3;
    const along = of(1).toVar();
    const burning = along.w as F;
    const out = of(2).xyz as unknown as V3;
    // What is left of a fire that has burned down: low tongues and few sparks over its embers.
    const high = look.open ? mix(float(0.22), float(1), burning.min(1)) : float(1);
    const up = cross(along.xyz, out).toVar() as unknown as V3;
    const seed = card.w as F;
    const isTongue = card.x.greaterThan(0.5).and(card.x.lessThan(1.5));
    const isSpark = card.x.greaterThan(1.5);
    const camUp = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    // A spark's life of a second or two.
    const turn = time.mul(seed.mul(0.35).add(0.5)).add(seed.mul(17));
    const life = fract(turn).toVar();
    const own = fract(sin(floor(turn).mul(12.99).add(seed.mul(78.2))).mul(437.5)).toVar();
    const wander = sin(time.mul(3.1).add(seed.mul(40)))
      .mul(0.06)
      .mul(life);
    const side = select(isSpark, own.mul(2).sub(1).mul(0.6).add(wander.div(look.bed[0])), card.y);
    const height = select(
      isSpark,
      life.mul(high).mul(look.rise).add(0.12),
      select(isTongue, float(0), float(0.35)),
    );
    const foot = at
      .add(along.xyz.mul(side.mul(look.bed[0]).mul(size)))
      .add(out.mul(card.z.mul(look.bed[1]).mul(size)))
      .add(up.mul(height.mul(size)))
      .toVar() as unknown as V3;
    const dist = length(foot).toVar();
    const view = foot.div(dist.max(1e-3)).toVar() as unknown as V3;
    // Tongues stand upright and turn to the eye; sparks and the glow face it.
    const right = normalize(cross(view, select(isTongue, up, camUp))).toVar() as unknown as V3;
    const rise = select(isTongue, up, cross(right, view)) as unknown as V3;
    const middle = (look.open ? length(card.yz) : abs(card.y)).oneMinus();
    const lick = sin(time.mul(5.1).add(seed.mul(31)))
      .mul(0.14)
      .add(sin(time.mul(8.7).add(seed.mul(57))).mul(0.09))
      .add(1);
    const tall = mix(float(look.tall[1]), float(look.tall[0]), middle).mul(lick).mul(high);
    const wide = mix(float(look.wide[0]), float(look.wide[1]), middle);
    const spark = float(0.011).add(seed.mul(0.008));
    const q = positionGeometry.xy;
    const half = select(
      isSpark,
      look.open ? spark.mul(1.6) : spark,
      select(isTongue, wide, float(look.glow[0])).mul(size),
    );
    const reach = select(isTongue, q.y.mul(0.5).add(0.5).mul(tall).mul(size), q.y.mul(half));
    const p = foot.add(right.mul(q.x.mul(half))).add(rise.mul(reach));
    const fade = smoothstep(look.reach * 0.66, look.reach, dist)
      .oneMinus()
      .mul(select(isSpark, smoothstep(0, 0.08, life).mul(smoothstep(0.55, 1, life).oneMinus()), 1));
    vCard.assign(vec4(q, card.x, seed));
    vRel.assign(vec4(p, fade));
    vBurn.assign(burning);
    return p as unknown as V3;
  })();

  m.colorNode = Fn(() => {
    const time = u.time as unknown as F;
    const seed = vCard.w;
    const x = vCard.x;
    const y = vCard.y.mul(0.5).add(0.5).toVar();
    // A tongue: a drop drawn out upward, swaying the more the higher.
    const sway = sin(y.mul(4.2).sub(time.mul(6.3)).add(seed.mul(23)))
      .mul(0.34)
      .add(sin(y.mul(9.1).sub(time.mul(11.7)).add(seed.mul(51))).mul(0.15))
      .mul(y);
    const width = pow(y.oneMinus().max(0), 0.75)
      .mul(smoothstep(-0.12, 0.2, y))
      .mul(0.72)
      .max(1e-3);
    const across = abs(x.add(sway)).div(width);
    const tear = sin(
      x
        .mul(5)
        .add(seed.mul(13))
        .add(sin(y.mul(7).sub(time.mul(9)))),
    )
      .mul(sin(y.mul(8).sub(time.mul(10.3)).add(seed.mul(37))))
      .mul(y)
      .mul(0.45);
    const heat = across.oneMinus().add(tear).toVar();
    const tongue = smoothstep(0, 0.28, heat).mul(smoothstep(0.92, 1, y).oneMinus());
    const inner = heat.sub(y.mul(0.75)).toVar();
    const flame = mix(
      mix(vec3(...look.tip), vec3(...look.body), smoothstep(-0.5, 0.12, inner)),
      vec3(...look.heart),
      smoothstep(0.18, 0.62, inner),
    );
    const r2 = dot(vCard.xy, vCard.xy);
    const isTongue = vCard.z.greaterThan(0.5).and(vCard.z.lessThan(1.5));
    const isSpark = vCard.z.greaterThan(1.5);
    const glow = exp(r2.mul(-3.2))
      .mul(smoothstep(0, 0.4, r2.oneMinus()))
      .mul(look.glow[1]);
    const color = select(isTongue, flame, select(isSpark, vec3(...look.spark), vec3(...look.body)));
    let cover = select(
      isTongue,
      tongue.mul(0.9),
      select(isSpark, smoothstep(0, 0.6, r2.oneMinus()), glow.mul(vBurn)),
    ).mul(vRel.w) as unknown as F;
    if (sceneDistance) {
      const soft = select(isSpark, float(0.01), float(0.09));
      cover = cover.mul(smoothstep(0, soft, sceneDistance.sub(length(vRel.xyz)))) as unknown as F;
    }
    return vec4(color, cover);
  })();
  return m;
}

export class Flames {
  /** Whether the last update drew any. */
  lit = false;
  /** Of each fire its place about the eye (m) and size, `along` and how it burns, and `out`. */
  private readonly values: Vector4[];
  readonly u: { time: UniformNode<'float', number>; fires: UniformArrayNode<'vec4'> };
  private readonly geometry = new InstancedBufferGeometry();
  private readonly cards: OverlayCards;
  /** Cards of one fire. */
  private readonly each: number;
  private flames: readonly Flame[] = [];
  private warm: boolean;
  /** Whether there has been a fire, and whether one was ever drawn. */
  private first = false;
  private ready = false;

  /**
   * @param most The most fires at once.
   * @param warm Whether to draw once at the start, far off, so that the shaders are ready; if not,
   * as soon as there is a first fire, burning or not.
   */
  constructor(
    home: Group,
    private readonly look: FlameLook,
    private readonly most: number,
    name: string,
    warm = true,
  ) {
    this.warm = warm;
    this.values = Array.from({ length: 3 * most }, () => new Vector4());
    this.u = { time: uniform(0), fires: uniformArray(this.values, 'vec4') };
    const g = this.geometry;
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 2, 1, 3]);
    const { tongues, sparks, open } = look;
    const list: number[] = [];
    for (let n = 0; n < most; n++) {
      list.push(KIND.glow, 0, 0, 0.5);
      for (let i = 0; i < tongues; i++) {
        const own = hash01(i, 5 + 20 * n);
        if (open) {
          // Round the bed, the middle ones last.
          const d = Math.sqrt(1 - (i + 0.5) / tongues);
          const a = i * 2.4 + 0.7 * hash01(i, 3 + 20 * n);
          list.push(KIND.tongue, d * Math.cos(a), d * Math.sin(a), own);
          continue;
        }
        // From the back row to the front, so that the front ones lie over the others.
        const row = Math.floor((i * 3) / tongues);
        const k = (i % 3) - 1;
        const side = k * 0.62 + (row - 1) * 0.24 + 0.16 * (hash01(i, 3 + 20 * n) - 0.5);
        list.push(KIND.tongue, side, row - 1, own);
      }
      for (let i = 0; i < sparks; i++)
        list.push(KIND.spark, 0, hash01(i, 7 + 20 * n) * 2 - 1, hash01(i, 11 + 20 * n));
    }
    this.each = list.length / 4 / most;
    const nth = Float32Array.from({ length: list.length / 4 }, (_, i) => Math.floor(i / this.each));
    g.setAttribute('fireNth', new InstancedBufferAttribute(nth, 1));
    g.setAttribute('fireCard', new InstancedBufferAttribute(Float32Array.from(list), 4));
    g.instanceCount = this.each;
    this.cards = new OverlayCards(g, (d) => fireMaterial(this.u, look, name, d), home, -1, name);
  }

  /** The fires that burn; those past the most, or out of reach, are left out, the farthest first. */
  setFlames(flames: readonly Flame[]): void {
    this.flames = flames;
    if (flames.length) this.first = true;
  }

  update(eye: Readonly<Vec3d>, time: number, overlay: CardOverlay | null, enabled = true): void {
    const { values, look, u } = this;
    // Its waves need no more than an hour; the clock stays small enough for them.
    u.time.value = time % 3600;
    const near = (enabled ? this.flames : [])
      .map((f) => ({ f, d: f.at.distanceTo(eye) }))
      .filter((q) => q.f.burning > 0 && q.d < look.reach)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.most)
      // The nearest last: it lies over the others.
      .reverse();
    near.forEach(({ f }, i) => {
      values[3 * i]!.set(f.at.x - eye.x, f.at.y - eye.y, f.at.z - eye.z, f.size);
      values[3 * i + 1]!.set(f.along.x, f.along.y, f.along.z, f.burning);
      values[3 * i + 2]!.set(f.out.x, f.out.y, f.out.z, 0);
    });
    this.lit = near.length > 0;
    const warm = this.warm || (this.first && !this.ready);
    if (this.lit) this.geometry.instanceCount = this.each * near.length;
    else if (warm) {
      this.geometry.instanceCount = this.each;
      values[0]!.set(1e5, 0, 0, 1);
      values[1]!.set(1, 0, 0, 1);
      values[2]!.set(0, 0, 1, 0);
    }
    if (this.lit || warm) {
      this.cards.show(overlay);
      this.ready = true;
    } else this.cards.hide();
    this.warm = false;
  }

  dispose(): void {
    this.cards.dispose();
  }
}

/** The fire in the hearth of the room near the eye, or a row of them. */
export class HearthFire extends Flames {
  constructor(home: Group) {
    super(home, FIRE_LOOK, FIRES, 'hearth fire');
  }

  /** The hearth that burns, or none. */
  set(place: FirePlace | null, burning = 1): void {
    if (!place) return this.setFlames([]);
    const { at, along, out, count = 1, apart = 0 } = place;
    const n = Math.min(FIRES, count);
    this.setFlames(
      Array.from({ length: n }, (_, i) => {
        const d = (i - (count - 1) / 2) * apart;
        return {
          at: new Vec3d(at.x + d * along.x, at.y + d * along.y, at.z + d * along.z),
          along,
          out,
          size: 1,
          burning,
        };
      }),
    );
  }
}
