/**
 * The fire in the hearth of the room near the eye (WP-2.226): tongues of flame, sparks and a glow
 * round them, blended cards in one draw (`overlayCards.ts`). The puffs' campfire is not for a room:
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
} from 'three/webgpu';
import type { Group, Node } from 'three/webgpu';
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

export const FIRE_LOOK = {
  tongues: 9,
  sparks: 14,
  /** The bed of logs the flames stand on: half its width along the wall and its depth (m). */
  bed: [0.44, 0.17] as const,
  /** The tallest tongue, in the middle, and the lowest, at the sides (m); half a tongue's width. */
  tall: [0.95, 0.42] as const,
  wide: [0.15, 0.24] as const,
  /**
   * Linear light: the heart of a flame, its body and its tips. Held low, as the puffs' fire is
   * (`FIRE_PEAK`): brighter, the tone mapping bleaches it.
   */
  heart: [0.9, 0.42, 0.04] as const,
  body: [0.62, 0.135, 0.006] as const,
  tip: [0.34, 0.03, 0.001] as const,
  spark: [1.1, 0.42, 0.06] as const,
  /** The glow round it: its radius (m) and cover. */
  glow: [0.85, 0.16] as const,
  /** Not drawn beyond this (m); it fades out over the last third. */
  reach: 45,
} as const;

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

/** The most fires in a row. */
export const FIRES = 3;

function fireMaterial(u: HearthFire['u'], sceneDistance: F | null): MeshBasicNodeMaterial {
  const look = FIRE_LOOK;
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthTest: sceneDistance === null,
    depthWrite: false,
    side: DoubleSide,
  });
  m.name = sceneDistance ? 'hearth fire' : 'hearth fire, direct';
  /** Kind, place along the bed (−1..1), place out of the wall (−1..1), seed. */
  const card = attribute('fireCard', 'vec4') as V4;
  /** Which fire of a row it belongs to, counted from the first. */
  const nth = attribute('fireNth', 'float') as F;
  const vCard = varyingProperty('vec4', 'vFireCard');
  const vRel = varyingProperty('vec4', 'vFireRel');

  m.positionNode = Fn(() => {
    const time = u.time as unknown as F;
    const at = u.at as unknown as V3;
    const along = u.along as unknown as V3;
    const out = u.out as unknown as V3;
    const up = cross(along, out).toVar() as unknown as V3;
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
      life.mul(1.15).add(0.12),
      select(isTongue, float(0), float(0.35)),
    );
    const foot = at
      .add(along.mul(side.mul(look.bed[0]).add(nth.mul(u.apart).add(u.first))))
      .add(out.mul(card.z.mul(look.bed[1])))
      .add(up.mul(height))
      .toVar() as unknown as V3;
    const dist = length(foot).toVar();
    const view = foot.div(dist.max(1e-3)).toVar() as unknown as V3;
    // Tongues stand upright and turn to the eye; sparks and the glow face it.
    const right = normalize(cross(view, select(isTongue, up, camUp))).toVar() as unknown as V3;
    const rise = select(isTongue, up, cross(right, view)) as unknown as V3;
    const middle = abs(card.y).oneMinus();
    const lick = sin(time.mul(5.1).add(seed.mul(31)))
      .mul(0.14)
      .add(sin(time.mul(8.7).add(seed.mul(57))).mul(0.09))
      .add(1);
    const tall = mix(float(look.tall[1]), float(look.tall[0]), middle).mul(lick);
    const wide = mix(float(look.wide[0]), float(look.wide[1]), middle);
    const spark = float(0.011).add(seed.mul(0.008));
    const q = positionGeometry.xy;
    const half = select(isSpark, spark, select(isTongue, wide, float(look.glow[0])));
    const reach = select(isTongue, q.y.mul(0.5).add(0.5).mul(tall), q.y.mul(half));
    const p = foot.add(right.mul(q.x.mul(half))).add(rise.mul(reach));
    const fade = smoothstep(look.reach * 0.66, look.reach, dist)
      .oneMinus()
      .mul(select(isSpark, smoothstep(0, 0.08, life).mul(smoothstep(0.55, 1, life).oneMinus()), 1));
    vCard.assign(vec4(q, card.x, seed));
    vRel.assign(vec4(p, fade));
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
      select(isSpark, smoothstep(0, 0.6, r2.oneMinus()), glow.mul(u.burning)),
    ).mul(vRel.w) as unknown as F;
    if (sceneDistance) {
      const soft = select(isSpark, float(0.01), float(0.09));
      cover = cover.mul(smoothstep(0, soft, sceneDistance.sub(length(vRel.xyz)))) as unknown as F;
    }
    return vec4(color, cover);
  })();
  return m;
}

export class HearthFire {
  /** Whether the last update drew it. */
  lit = false;
  readonly u = {
    time: uniform(0),
    at: uniform(new Vector3()),
    along: uniform(new Vector3(1, 0, 0)),
    out: uniform(new Vector3(0, 0, 1)),
    /** Between the fires of a row, and where the first is along it (m). */
    apart: uniform(0),
    first: uniform(0),
    /** The hearth's strength now, about 1. */
    burning: uniform(1),
  };
  private readonly geometry = new InstancedBufferGeometry();
  private readonly cards: OverlayCards;
  /** Cards of one fire. */
  private readonly each: number;
  private place: FirePlace | null = null;
  private warm = true;

  constructor(home: Group) {
    const g = this.geometry;
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 2, 1, 3]);
    const { tongues, sparks } = FIRE_LOOK;
    const list: number[] = [];
    for (let n = 0; n < FIRES; n++) {
      list.push(KIND.glow, 0, 0, 0.5);
      for (let i = 0; i < tongues; i++) {
        // From the back row to the front, so that the front ones lie over the others.
        const row = Math.floor((i * 3) / tongues);
        const k = (i % 3) - 1;
        const side = k * 0.62 + (row - 1) * 0.24 + 0.16 * (hash01(i, 3 + 20 * n) - 0.5);
        list.push(KIND.tongue, side, row - 1, hash01(i, 5 + 20 * n));
      }
      for (let i = 0; i < sparks; i++)
        list.push(KIND.spark, 0, hash01(i, 7 + 20 * n) * 2 - 1, hash01(i, 11 + 20 * n));
    }
    this.each = list.length / 4 / FIRES;
    const nth = Float32Array.from({ length: list.length / 4 }, (_, i) => Math.floor(i / this.each));
    g.setAttribute('fireNth', new InstancedBufferAttribute(nth, 1));
    g.setAttribute('fireCard', new InstancedBufferAttribute(Float32Array.from(list), 4));
    g.instanceCount = this.each;
    this.cards = new OverlayCards(g, (d) => fireMaterial(this.u, d), home, -1, 'hearth fire');
  }

  /** The hearth that burns, or none. */
  set(place: FirePlace | null, burning = 1): void {
    this.place = place;
    this.u.burning.value = burning;
  }

  update(eye: Readonly<Vec3d>, time: number, overlay: CardOverlay | null, enabled = true): void {
    const { place, u } = this;
    // Its waves need no more than an hour; the clock stays small enough for them.
    u.time.value = time % 3600;
    this.lit = enabled && place !== null && place.at.distanceTo(eye) < FIRE_LOOK.reach;
    if (this.lit && place) {
      u.at.value.set(place.at.x - eye.x, place.at.y - eye.y, place.at.z - eye.z);
      u.along.value.copy(place.along);
      u.out.value.copy(place.out);
      const { count = 1, apart = 0 } = place;
      u.apart.value = apart;
      u.first.value = (-(count - 1) * apart) / 2;
      this.geometry.instanceCount = this.each * Math.min(FIRES, count);
    } else u.at.value.set(1e5, 0, 0);
    // Once at the start, far off, so that the shaders are ready before a room is near.
    if (this.lit || this.warm) this.cards.show(overlay);
    else this.cards.hide();
    this.warm = false;
  }

  dispose(): void {
    this.cards.dispose();
  }
}
