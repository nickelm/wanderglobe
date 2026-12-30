/**
 * The smoke of a village's chimneys (WP-2.226): a thin, pale thread from every inhabited house,
 * soft cards blended over the picture, so that no dither shows, and one draw for all of them.
 *
 * - **Motion without memory.** Each chimney has `PUFFS` cards that leave its mouth in turn, live
 *   `LIFE` seconds and leave it again; where a card is follows from the clock and the wind alone
 *   (`puffAt`, which the vertex shader repeats). Nothing is simulated and nothing is stored, so a
 *   chimney costs its cards and no more, and a village smokes from the first frame one sees it.
 * - **Hearths burn down.** A chimney's strength is a slow cycle of its own (`hearthStrength`), read
 *   at the moment a card is **born**. As a fire is fed the first cards come out faint and small and
 *   the thread builds from the mouth up; as it dies the last ones climb away and thin out. A hearth
 *   that is lit or put out for good (`from`, `until`) does the same.
 * - **Distance.** The smoke fades out toward `reach`, which draws in where there are more hearths
 *   than `HEARTHS`; hearths come into the list and leave it where they do not show.
 * - **Light** is the lit world's own, worked out at a card's corners as for the waterfalls' mist.
 */
import {
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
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
  max,
  mix,
  mod,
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
import { RAMP } from '../lighting/planetLighting';
import type { PlanetLighting } from '../lighting/planetLighting';
import { OverlayCards } from './overlayCards';
import type { CardOverlay } from './overlayCards';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Cards a chimney has at a time, and how long each lives (s). */
export const PUFFS = 16;
export const LIFE = 12;
/** The smoke's clock starts over after this long (s); every period below divides it. */
export const CLOCK = 7200;
/** The most chimneys drawn; past that the reach draws in. */
export const HEARTHS = 320;

export const SMOKE_LOOK = {
  /** Farthest it is seen (m), and the share of that at which it begins to fade. */
  reach: 650,
  fade: 0.6,
  /** Linear color: pale, a breath cool, the older the paler. */
  young: [0.5, 0.5, 0.52] as const,
  old: [0.72, 0.74, 0.78] as const,
  /** The thickest a card is, and the share of that a small fire's are. */
  cover: 0.68,
  least: 0.45,
  /** Radius at the mouth and what it gains over its life (m). */
  radius: [0.2, 1.25] as const,
  /** Speed it leaves with beyond its climb, how long that lasts (s), and the climb (m/s). */
  burst: 0.9,
  burstTime: 1.6,
  climb: 0.75,
  /** The share of the wind aloft at the roofs, and the speed (m/s) at which its pull has halved. */
  wind: 0.5,
  windHalf: 9,
  /** The wind (m/s, at the roofs) that lays the thread down by half. */
  bend: 6,
  /** How fast a card takes up the wind (1/s). */
  drag: 0.7,
} as const;

/** A hearth's day: periods (s), each a divisor of `CLOCK`. */
export const FIRE = {
  periods: [480, 600, 720, 900] as const,
  /** Shares of the period: building up, dying down, and out. */
  rise: 0.07,
  fall: 0.12,
  out: 0.1,
  /** Seconds in which a hearth just lit builds up, and one put out dies down. */
  lit: 14,
  dead: 10,
} as const;

/** Snaking of the thread: waves per `CLOCK`, two that never fall together. */
const SNAKE = [900, 517] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const wrap = (v: number, by: number) => v - by * Math.floor(v / by);
/** Seconds from `then` to `now` on the wrapped clock, −CLOCK/2..CLOCK/2. */
export const since = (now: number, then: number): number =>
  wrap(now - then + CLOCK / 2, CLOCK) - CLOCK / 2;

const periodOf = (seed: number) => FIRE.periods[Math.floor(wrap(seed * 7.31, 1) * 4)]!;

/** How large a fire the hearth of `seed` keeps, `least`..1. */
const sizeOf = (seed: number) =>
  seed >= 1 ? 1 : SMOKE_LOOK.least + (1 - SMOKE_LOOK.least) * wrap(seed * 9.71, 1);

/** How strongly the hearth of `seed` burns at `time` (0..1). Continuous, also where the clock wraps. */
export function hearthStrength(seed: number, time: number): number {
  if (seed >= 1) return 1;
  const period = periodOf(seed);
  const at = wrap(time / period + seed * 3.77, 1);
  const { rise, fall, out } = FIRE;
  return smooth(0, rise, at) * (1 - smooth(1 - out - fall, 1 - out, at));
}

/** A chimney that smokes. */
export interface Hearth {
  /** Its mouth (m, planet-centered). */
  pos: Vec3d;
  /** 0..1, its own; 1..2 for a forge, whose fire is large and never rests. */
  seed: number;
  scale: number;
  /** When it was lit, where that still shows, and when it went out (s, the smoke's clock). */
  from?: number;
  until?: number;
}

export interface PuffState {
  /** Seconds since it left the mouth, and when that was (on the wrapped clock). */
  age: number;
  born: number;
  /** The hearth's strength then: how thick and how large the card is. */
  strength: number;
  /** Height over the mouth, and drift along the wind (m). */
  up: number;
  drift: number;
  radius: number;
  cover: number;
}

/** Card `i` of a hearth at `time`, in a wind of `wind` m/s aloft. The vertex shader does the same. */
export function puffAt(
  h: Pick<Hearth, 'seed' | 'scale' | 'from' | 'until'>,
  i: number,
  time: number,
  wind: number,
): PuffState {
  const s = SMOKE_LOOK;
  const age = wrap(time - (i / PUFFS + h.seed * 5.13) * LIFE, LIFE);
  const born = wrap(time - age, CLOCK);
  let strength = hearthStrength(h.seed, born);
  if (h.from !== undefined) strength *= smooth(0, FIRE.lit, since(born, h.from));
  if (h.until !== undefined) strength *= 1 - smooth(0, FIRE.dead, since(born, h.until));
  const pull = windAt(wind);
  const t = age / LIFE;
  const lift = 0.3 + 0.7 / (1 + (pull / s.bend) ** 2);
  return {
    age,
    born,
    strength,
    up:
      lift *
      (0.4 + 0.6 * h.scale) *
      (s.burst * s.burstTime * (1 - Math.exp(-age / s.burstTime)) + s.climb * age),
    drift: pull * (age - (1 - Math.exp(-s.drag * age)) / s.drag),
    radius: h.scale * (s.radius[0] + s.radius[1] * t ** 0.8) * (0.7 + 0.3 * strength),
    cover: s.cover * sizeOf(h.seed) * strength * smooth(0, 0.7, age) * (1 - t) ** 1.15,
  };
}

/** The wind that carries the smoke (m/s) from the wind aloft: a gale pulls less than its share. */
export const windAt = (aloft: number): number =>
  (aloft * SMOKE_LOOK.wind) / (1 + (aloft * SMOKE_LOOK.wind) / SMOKE_LOOK.windHalf);

function smokeUniforms() {
  return {
    time: uniform(0),
    /** The wind that carries it (m/s, world axes). */
    pull: uniform(new Vector3()),
    /** The list's anchor from the eye (m). */
    anchor: uniform(new Vector3()),
    reach: uniform(SMOKE_LOOK.reach as number),
    /** Extinction of the weather's fog and dust (1/m). */
    murk: uniform(0),
  };
}
type SmokeUniforms = ReturnType<typeof smokeUniforms>;

function smokeMaterial(
  L: PlanetLighting,
  u: SmokeUniforms,
  sceneDistance: F | null,
): MeshBasicNodeMaterial {
  const look = SMOKE_LOOK;
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthTest: sceneDistance === null,
    depthWrite: false,
    side: DoubleSide,
  });
  m.name = sceneDistance ? 'chimney smoke' : 'chimney smoke, direct';
  /** The mouth from the anchor (m), and the hearth's scale. */
  const place = attribute('smokePlace', 'vec4') as V4;
  /** Which card, the hearth's seed, when it was lit and when it went out (under 0: neither). */
  const fire = attribute('smokeFire', 'vec4') as V4;
  const vCard = varyingProperty('vec4', 'vSmokeCard');
  const vRel = varyingProperty('vec4', 'vSmokeRel');
  const vColor = varyingProperty('vec4', 'vSmokeColor');

  m.positionNode = Fn(() => {
    const seed = fire.y as F;
    const time = u.time as unknown as F;
    const age = mod(
      time.sub(fire.x.div(PUFFS).add(seed.mul(5.13)).mul(LIFE)).add(CLOCK),
      LIFE,
    ).toVar() as unknown as F;
    const born = mod(time.sub(age).add(CLOCK), CLOCK).toVar() as unknown as F;
    const after = (then: F): F =>
      mod(born.sub(then).add(1.5 * CLOCK), CLOCK).sub(CLOCK / 2) as unknown as F;
    // The hearth's strength when the card was born (`hearthStrength`).
    const which = floor(fract(seed.mul(7.31)).mul(4));
    const [p0, p1, p2, p3] = FIRE.periods;
    const period = select(
      which.lessThan(0.5),
      float(p0),
      select(which.lessThan(1.5), float(p1), select(which.lessThan(2.5), float(p2), float(p3))),
    );
    const at = fract(born.div(period).add(seed.mul(3.77)));
    const { rise, fall, out } = FIRE;
    const own = smoothstep(0, rise, at).mul(smoothstep(1 - out - fall, 1 - out, at).oneMinus());
    const strength = select(seed.lessThan(1), own, float(1))
      .mul(select(fire.z.lessThan(0), float(1), smoothstep(0, FIRE.lit, after(fire.z as F))))
      .mul(
        select(
          fire.w.lessThan(0),
          float(1),
          smoothstep(0, FIRE.dead, after(fire.w as F)).oneMinus(),
        ),
      )
      .toVar();
    const t = age.div(LIFE);
    const mouth = place.xyz.add(u.anchor).toVar() as unknown as V3;
    const up = normalize(L.planetPosition(mouth)).toVar() as unknown as V3;
    const pull = u.pull as unknown as V3;
    const speed = length(pull);
    const lift = speed
      .div(look.bend)
      .pow2()
      .add(1)
      .reciprocal()
      .mul(0.7)
      .add(0.3)
      .mul(place.w.mul(0.6).add(0.4))
      .toVar();
    const spent = exp(age.div(-look.burstTime)).toVar();
    const lag = exp(age.mul(-look.drag)).toVar();
    // The thread snakes: waves that climb with the cards.
    const east = normalize(cross(vec3(0, 1, 0.01), up)).toVar();
    const north = cross(up, east);
    const wave = (n: number, k: number) =>
      sin(born.mul((2 * Math.PI * n) / CLOCK).add(seed.mul(k)));
    const sway = age.mul(0.045).add(spent.oneMinus().mul(0.12));
    const center = mouth
      .add(
        up.mul(
          lift.mul(
            spent
              .oneMinus()
              .mul(look.burst * look.burstTime)
              .add(age.mul(look.climb)),
          ),
        ),
      )
      .add(pull.mul(age.sub(lag.oneMinus().div(look.drag))))
      .add(east.mul(wave(SNAKE[0], 41).mul(sway)))
      .add(north.mul(wave(SNAKE[1], 67).mul(sway)))
      .toVar() as unknown as V3;
    const velocity = up
      .mul(lift.mul(spent.mul(look.burst).add(look.climb)))
      .add(pull.mul(lag.oneMinus()));
    const radius = place.w
      .mul(pow(t, 0.8).mul(look.radius[1]).add(look.radius[0]))
      .mul(strength.mul(0.3).add(0.7))
      .toVar();
    const dist = length(center).toVar();
    const view = center.div(max(dist, 1e-3)).toVar() as unknown as V3;
    // The card lies along its way through the picture and reaches the next one's.
    const flat = velocity.sub(view.mul(dot(velocity, view))).toVar();
    const pace = length(flat).toVar();
    const camUp = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const along = normalize(
      select(pace.greaterThan(0.05), flat, cross(cross(view, camUp), view)),
    ).toVar() as unknown as V3;
    const across = cross(view, along).toVar() as unknown as V3;
    const half = radius.add(pace.mul(LIFE / PUFFS)).toVar();
    const q = positionGeometry.xy;
    const p = center.add(across.mul(q.x.mul(radius))).add(along.mul(q.y.mul(half)));

    const lit = L.atVertex(center);
    const n = normalize(
      across
        .mul(q.x.mul(0.9))
        .add(along.mul(q.y.mul(0.5)))
        .add(up.mul(0.35))
        .sub(view.mul(0.5)),
    ) as unknown as V3;
    const albedo = mix(vec3(...look.young), vec3(...look.old), smoothstep(0, 0.5, t));
    const color = L.shadeDiffuse(albedo as unknown as V3, n, center, lit, RAMP.smoke);
    const air = L.atmosphere.aerialPerspective(center, 4);
    const seen = smoothstep(float(look.fade).mul(u.reach), u.reach, dist)
      .oneMinus()
      .mul(smoothstep(radius.mul(0.6), radius.mul(1.8).add(0.3), dist))
      .mul(exp(dist.mul(u.murk).negate()));
    const cover = strength
      .mul(
        select(
          seed.lessThan(1),
          mix(float(look.least), float(1), fract(seed.mul(9.71))),
          float(1),
        ).mul(look.cover),
      )
      .mul(smoothstep(0, 0.7, age))
      .mul(pow(t.oneMinus(), 1.15))
      .mul(seen)
      .toVar();
    vColor.assign(vec4(L.applyAerial(color, air.inscatter as V3, air.transmittance as V3), cover));
    vRel.assign(vec4(p, radius));
    // Its place in the pattern that frays it is its own.
    vCard.assign(vec4(q.x, q.y, half.div(radius), fract(born.mul(0.137)).add(seed).mul(29)));
    // A card that does not show is a point behind the camera.
    const behind = cameraWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz.mul(10);
    return select(cover.greaterThan(0.003), p, behind) as unknown as V3;
  })();

  m.colorNode = Fn(() => {
    const long = vCard.z;
    // It thins out toward its ends as the next card sets in, so that a thread shows no seams.
    const middle = vCard.x.mul(vCard.x).oneMinus().toVar();
    const ends = smoothstep(0, 1, abs(vCard.y).oneMinus());
    const a = vCard.x.mul(2.6).add(vCard.w);
    const b = vCard.y.mul(long).mul(2.1).sub(vCard.w.mul(1.7));
    const fray = sin(a.add(sin(b.mul(1.3)).mul(1.4)))
      .mul(sin(b.add(sin(a.mul(0.9)).mul(1.5))))
      .mul(0.32);
    let cover = smoothstep(0, 0.95, middle.add(fray.mul(middle.oneMinus())))
      .mul(smoothstep(0, 0.35, middle))
      .mul(ends)
      .mul(vColor.w) as unknown as F;
    if (sceneDistance)
      cover = cover.mul(
        smoothstep(0, vRel.w.mul(0.7), sceneDistance.sub(length(vRel.xyz))),
      ) as unknown as F;
    return vec4(vColor.xyz, cover);
  })();
  return m;
}

export interface SmokeFrame {
  eye: Readonly<Vec3d>;
  dt: number;
  /** The wind aloft (m/s, world axes). */
  wind: Readonly<Vec3d>;
  murk: number;
  overlay: CardOverlay | null;
}

export class ChimneySmoke {
  readonly stats = { hearths: 0, cards: 0 };
  enabled = true;
  private readonly u = smokeUniforms();
  private readonly geometry = new InstancedBufferGeometry();
  private readonly place: InstancedBufferAttribute;
  private readonly fire: InstancedBufferAttribute;
  private readonly cards: OverlayCards;
  private readonly anchor = new Vec3d();
  private readonly wind = new Vec3d();
  private settled = false;
  private warm = true;
  private reach: number = SMOKE_LOOK.reach;
  private target: number = SMOKE_LOOK.reach;

  constructor(lighting: PlanetLighting, home: Group) {
    const g = this.geometry;
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.instanceCount = 0;
    const list = (name: string) => {
      const a = new InstancedBufferAttribute(new Float32Array(HEARTHS * PUFFS * 4), 4);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.place = list('smokePlace');
    this.fire = list('smokeFire');
    this.cards = new OverlayCards(
      g,
      (d) => smokeMaterial(lighting, this.u, d),
      home,
      -2,
      'chimney smoke',
    );
  }

  /** The smoke's clock (s), 0..`CLOCK`. */
  get time(): number {
    return this.u.time.value;
  }

  /** How far off a hearth is seen now (m). */
  get range(): number {
    return this.reach;
  }

  /**
   * The chimneys that smoke, seen from about `eye`. The nearest `HEARTHS` are drawn, and the reach
   * ends before the first that is not.
   */
  set(hearths: readonly Hearth[], eye: Readonly<Vec3d>): void {
    const near = hearths.map((h) => ({ h, d: h.pos.distanceTo(eye) })).sort((a, b) => a.d - b.d);
    this.target = Math.min(SMOKE_LOOK.reach, near[HEARTHS]?.d ?? Infinity);
    near.length = Math.min(near.length, HEARTHS);
    // The farthest first, so that a nearer thread lies over it.
    near.reverse();
    this.anchor.copy(eye);
    const place = this.place.array as Float32Array;
    const fire = this.fire.array as Float32Array;
    let o = 0;
    for (const { h } of near)
      for (let i = 0; i < PUFFS; i++, o += 4) {
        place[o] = h.pos.x - eye.x;
        place[o + 1] = h.pos.y - eye.y;
        place[o + 2] = h.pos.z - eye.z;
        place[o + 3] = h.scale;
        fire[o] = i;
        fire[o + 1] = h.seed;
        fire[o + 2] = h.from ?? -1;
        fire[o + 3] = h.until ?? -1;
      }
    for (const a of [this.place, this.fire]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, o);
      a.needsUpdate = o > 0;
    }
    this.stats.hearths = near.length;
    this.stats.cards = o / 4;
  }

  update(f: SmokeFrame): void {
    const { u, stats } = this;
    u.time.value = wrap(u.time.value + f.dt, CLOCK);
    // The whole thread leans with the wind, so it follows a gust slowly.
    const ease = this.settled ? 1 - Math.exp(-f.dt / 5) : 1;
    this.settled = true;
    this.wind.scale(1 - ease).addScaled(f.wind, ease);
    const aloft = this.wind.length();
    const pull = aloft > 0 ? windAt(aloft) / aloft : 0;
    u.pull.value.set(this.wind.x * pull, this.wind.y * pull, this.wind.z * pull);
    // The reach comes in at once, before a hearth past it goes, and out again slowly.
    this.reach =
      this.target < this.reach ? this.target : Math.min(this.target, this.reach + 60 * f.dt);
    u.reach.value = this.reach;
    u.murk.value = f.murk;
    u.anchor.value.set(this.anchor.x - f.eye.x, this.anchor.y - f.eye.y, this.anchor.z - f.eye.z);
    // The first frame draws a card that does not show, so that the shaders are ready.
    const shown = this.enabled && (stats.cards > 0 || this.warm);
    this.warm = false;
    this.geometry.instanceCount = Math.max(1, stats.cards);
    if (shown) this.cards.show(f.overlay);
    else this.cards.hide();
  }

  dispose(): void {
    this.cards.dispose();
  }
}
