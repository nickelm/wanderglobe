/**
 * What people keep about their houses (P-065, stage 5): fences, hedges and gates round the plots,
 * gardens and orchards behind them, wood, washing and casks along the walls, a well and stalls on
 * the square, trees and lanterns along the streets, boats at the quay. Everything is set down on
 * the finished ground where there is room for it (`room.ts`); the pack's `life` says how much.
 */
import * as exact from '../../../core/exact';
import { deckAt } from '../../structures/piles';
import { hangColors } from './accents';
import { landing, poundingSheds, waterside, wetTrees } from './wetLife';
import { closeRows, commons, dryTrees, waterPart } from './closeLife';
import { aboutGreen, heartOfGreen, spiral } from './greens';
import { greatFire, lampStep, lightWays } from './night';
import { postGuardians } from './guardians';
import { claimWharf, furnishHarbor } from './harbor/goods';
import type { Rng } from '../../../core/rng';
import { pointInPoly, polyArea, polyCentroid } from '../geom';
import type { Poly } from '../geom';
import { LandmarkKind } from '../types';
import type { HouseBuild } from './composeTypes';
import { kitId, partOf } from './grammarParts';
import type { KitManifest } from './kitManifest';
import type { HeightAt } from './levels';
import { arcs, footprint, footprintCorners, onLine } from './lines';
import type { Footprint } from './lines';
import { between, gateAngle, inside, Room, Taken } from './room';
import { practiceYards } from './practiceYards';
import type { Yard } from './practiceYards';
import type { StylePack } from './stylePack';
import type { SettlementInput } from '../types';
import type { GrownPlan, Guardian, Harbor, House, Plot, Prop } from './types';

/** Lengths (m) that hold for every pack: they are a body's, not a style's. */
const LIFE = {
  /** The share of its fences a place goes without where they are walls. */
  walled: 0.4,
  /** The path a door keeps free, and how far it is followed to the street. */
  path: 0.75,
  reach: 26,
  step: 1.7,
  /** The open ground before a temple's door: its length and half its width. */
  fore: [15, 2.6],
  /** Steepest a bay of fence follows, rise over run. */
  steep: 0.7,
  /** Most a thing's ground may tilt under it (m between its lowest and highest corner). */
  tilt: 0.45,
  /** A full-grown tree's crown (m from its trunk). */
  crown: 5,
  /** How far a street's lamps and trees move out to stand beside a laid road, and by what steps. */
  aside: 7,
  asideStep: 0.5,
  /** The open strip between a laid road's paving and a lamp beside it; a tree keeps twice as far. */
  verge: 0.7,
};

/** Where a thing's front (+z of the part) points along a unit vector: the angle of its +x. */
const facing = (nx: number, ny: number): number => exact.atan2(nx, -ny);

type Kind =
  | 'fence-board'
  | 'fence-rail'
  | 'fence-wattle'
  | 'yard-wall'
  | 'hedge-bay'
  | 'dry-wall-bay'
  | 'earth-wall-bay';

/** How much wider than its part a garden gate stands, for a body to pass with ease. */
const GATE = 1.3;

export interface LifeInput {
  plan: GrownPlan;
  builds: readonly HouseBuild[];
  pack: StylePack;
  kit: KitManifest | null;
  ground: HeightAt;
  wet: (x: number, y: number) => boolean;
  rng: Rng;
  /** The laid roads (`SettlementInput.laid`): nothing stands on their paving. */
  laid?: SettlementInput['laid'];
  /** The walls' and gates' own parts, which stand already. */
  works?: readonly Prop[];
  /** The parts there are, where not all of the kit's are: no garden grows on a deck (P-068). */
  only?: ReadonlySet<string>;
  /** The line of the wall that stands. */
  ring?: readonly number[];
  /** Hardly any wood grows near it (`SettlementInput.treeless`). */
  treeless?: SettlementInput['treeless'];
}

export class Life {
  readonly props: Prop[] = [];
  readonly lanterns: number[] = [];
  /** What `GrownData.floors` and `trodden` take from the things that stand here. */
  readonly floors: [number, number, number, number, number][] = [];
  readonly worn: number[][] = [];
  /** x, y and the crown's radius of each tree. */
  readonly trees: [number, number, number][] = [];
  readonly quays: Poly[];
  readonly room: Room;
  private readonly laid: Room;
  readonly plan: GrownPlan;
  /** A dry land's settlement: no gardens, no orchards, few trees. */
  readonly dry: boolean;
  /** A wet land's: things at the water, trees behind the houses and none along the streets. */
  readonly lush: boolean;
  /** The share of its fences that are low stone walls, and of its woodpiles that are not there. */
  readonly bare: number;
  /** What such a wall is of: earth where it is warm and dry, or the field's own stones. */
  readonly lowWall: Kind;
  /** How closely people live, and so how much they fence off: 0 a hamlet, 1 a city. */
  readonly town: number;

  constructor(readonly o: LifeInput) {
    this.plan = o.plan;
    this.room = new Room(o.wet);
    this.laid = new Room(o.wet);
    for (const r of o.laid ?? []) {
      this.laid.strip(Taken.Street, r.points, r.half);
      this.room.strip(Taken.Street, r.points, r.half + LIFE.verge / 2);
    }
    this.dry = !!o.pack.plants?.dry;
    this.lush = !!o.pack.plants?.wet;
    this.bare = o.treeless?.share ?? 0;
    this.lowWall = o.treeless?.warm ? 'earth-wall-bay' : 'dry-wall-bay';
    this.town = [1, 0.75, 0.25, 0, 0][o.plan.tier]!;
    this.quays = o.plan.grown.plots.filter((p) => p.use === 'quay').map((p) => p.polygon);
    this.claim();
    if (o.plan.grown.harbor) claimWharf(o.plan.grown.harbor, this.room);
  }

  /**
   * How far from a street's middle a thing stands clear of any laid road: `off`, or farther out
   * by the road's edge where the road lies there. `gap` m stay free between the two.
   */
  beside(off: number, gap: number, at: (off: number) => readonly [number, number]): number {
    for (let d = off; d < off + LIFE.aside; d += LIFE.asideStep) {
      const [x, y] = at(d);
      if (!this.laid.meets(footprint(x, y, 0, 0.1, 0.1), gap)) return d;
    }
    return off;
  }

  rate(id: string): number {
    const n = this.o.pack.life[id] ?? 0;
    // A wall is more work than a fence: fewer plots have one.
    if (id === 'fence') return n * (1 - LIFE.walled * this.bare);
    return id === 'woodpile' ? n * (1 - this.bare) : n;
  }

  /** The pack's own part where it has another for the same use. */
  own(part: string): string {
    return this.o.pack.props?.[part] ?? part;
  }

  has(id: string): boolean {
    const part = this.own(id);
    // Named by the use, whatever the pack puts to it.
    if (this.o.only && !this.o.only.has(id)) return false;
    return part.includes(':') || kitId(this.o.kit, part) !== null;
  }

  /** What stands already. */
  private claim(): void {
    const { plan, room } = this;
    const g = plan.grown;
    // A street's paving is round at its ends.
    plan.streets.forEach((s, k) => {
      const half = g.streets[k]!.halfWidth;
      room.strip(Taken.Street, s.points, half, false, half);
    });
    for (const w of g.walls) room.strip(Taken.Terrace, w.points, 0.45);
    for (const s of g.stairs)
      room.take(Taken.Street, between(s.x0, s.y0, s.x1, s.y1, s.halfWidth + 0.2));
    if (plan.wall) {
      for (const s of plan.wall.sections) room.strip(Taken.Wall, s.points, 1.9);
      for (const w of plan.wall.towers)
        room.take(Taken.Wall, footprint(w.x, w.y, w.angle, w.size + 0.7, w.size + 0.7));
      for (const w of plan.wall.gates)
        room.take(Taken.Wall, footprint(w.x, w.y, w.angle, w.halfLength + 1, w.halfDepth + 3));
    }
    g.houses.forEach((h, k) => {
      const b = this.o.builds[k]!;
      const c = exact.cos(h.angle);
      const s = exact.sin(h.angle);
      // The record's own rectangles, and what the grammar made of them.
      const main = footprint(h.x, h.y, h.angle, h.halfLength, h.halfWidth);
      // A work bay and the yard beside it are kept clear, and walked over.
      room.take(b.bay ? Taken.Path : Taken.House, main);
      for (const p of b.footprint) {
        const x = 0.5 * (p[0]! + p[4]!);
        const z = 0.5 * (p[1]! + p[5]!);
        room.take(Taken.House, {
          x: h.x + c * x - s * z,
          y: h.y + s * x + c * z,
          ux: c,
          uy: s,
          hu: 0.5 * Math.abs(p[4]! - p[0]!),
          hv: 0.5 * Math.abs(p[5]! - p[1]!),
        });
      }
      for (const q of b.outside)
        room.take(q.cls === 'block' ? Taken.House : Taken.Step, {
          x: h.x + c * q.x + s * q.z,
          y: h.y + s * q.x - c * q.z,
          ux: exact.cos(h.angle + (q.turn ?? 0)),
          uy: exact.sin(h.angle + (q.turn ?? 0)),
          hu: q.halfX,
          hv: q.halfZ,
        });
      for (const d of b.doors) {
        const x = h.x + c * d.at[0] + s * d.at[2];
        const y = h.y + s * d.at[0] - c * d.at[2];
        const ox = c * d.out[0] + s * d.out[2];
        const oy = s * d.out[0] - c * d.out[2];
        const l = d.main ? this.wayOut(x, y, ox, oy) : LIFE.step;
        room.take(
          Taken.Path,
          between(x, y, x + ox * l, y + oy * l, Math.max(LIFE.path, d.width / 2 + 0.15)),
        );
        if (h.type !== 'temple' || !d.main) continue;
        // One sees a temple's door from the market, and walks straight up to it.
        const [most, half] = LIFE.fore as [number, number];
        let f = 1;
        while (f < most && !this.othersPlot(x + ox * (f + 1), y + oy * (f + 1), h.plot)) f++;
        room.take(Taken.Path, between(x, y, x + ox * f, y + oy * f, half));
      }
    });
  }

  /** Whether a point lies on the plot of another than `own`; streets, greens and markets are everybody's. */
  private othersPlot(x: number, y: number, own: number): boolean {
    return this.plan.grown.plots.some(
      (p, k) =>
        k !== own && p.use !== 'green' && p.use !== 'market' && pointInPoly(x, y, p.polygon),
    );
  }

  /** How far a door's path runs straight out until it is on a street. */
  private wayOut(x: number, y: number, ox: number, oy: number): number {
    for (let l = 0.5; l < LIFE.reach; l += 0.5)
      if (this.room.meets(footprint(x + ox * l, y + oy * l, 0, 0.1, 0.1), 0, Taken.Street))
        return l;
    return LIFE.step + 1;
  }

  /**
   * Sets a part down with its middle at a point, when there is room and the ground is level
   * enough; `gap` is kept to all that is in `mask`.
   */
  put(
    id: string,
    x: number,
    y: number,
    angle: number,
    r: Rng,
    o: {
      gap?: number;
      mask?: number;
      scale?: number;
      solid?: boolean;
      tilt?: number;
      /** It has a floor, which lies this far over the highest ground under it. */
      floor?: number;
      /** It stands on a square of this half width, less than its crown covers. */
      half?: number;
    } = {},
  ): Prop | null {
    if (!this.has(id)) return null;
    const part = this.own(id);
    const scale = o.scale ?? 1;
    const f = o.half
      ? footprint(x, y, angle, o.half, o.half)
      : this.footOf(part, x, y, angle, scale);
    if (!this.room.free(f, o.gap ?? 0.12, o.mask)) return null;
    const c = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) =>
      this.o.ground(
        f.x + i! * f.hu * f.ux - j! * f.hv * f.uy,
        f.y + i! * f.hu * f.uy + j! * f.hv * f.ux,
      ),
    );
    c.push(this.o.ground(f.x, f.y));
    const low = Math.min(...c);
    const high = Math.max(...c);
    if (high - low > (o.tilt ?? LIFE.tilt)) return null;
    const tree = part.startsWith('tree:');
    return this.lay(
      part,
      f,
      x,
      y,
      o.floor !== undefined ? high + o.floor : tree ? low : low + 0.35 * (high - low),
      angle,
      r,
      scale,
      o.solid,
    );
  }

  /** The same on a harbor's deck, which it lies on whole. */
  putOn(on: Harbor, part: string, x: number, y: number, angle: number, r: Rng): Prop | null {
    const f = this.footOf(part, x, y, angle, 1);
    if (this.room.meets(f, 0.12, Taken.All & ~Taken.Terrace)) return null;
    const z = deckAt(on, x, y);
    const c = footprintCorners(f);
    for (let i = 0; i < 8; i += 2) if (deckAt(on, c[i]!, c[i + 1]!) === null) return null;
    return z === null ? null : this.lay(part, f, x, y, z, angle, r, 1);
  }

  /** The ground a part covers; a tree's is its trunk. */
  footOf(id: string, x: number, y: number, angle: number, scale: number): Footprint {
    const part = this.own(id);
    if (part.startsWith('tree:')) return footprint(x, y, angle, 0.45 * scale, 0.45 * scale);
    if (part.startsWith('plant:')) return footprint(x, y, angle, 0.5 * scale, 0.4 * scale);
    const { min, max } = partOf(this.o.kit, part).info;
    const f = footprint(
      x,
      y,
      angle,
      0.5 * (max[0] - min[0]) * scale,
      0.5 * (max[2] - min[2]) * scale,
    );
    const u = 0.5 * (min[0] + max[0]) * scale;
    const v = -0.5 * (min[2] + max[2]) * scale;
    f.x += u * f.ux - v * f.uy;
    f.y += u * f.uy + v * f.ux;
    return f;
  }

  private lay(
    id: string,
    f: Footprint,
    x: number,
    y: number,
    z: number,
    angle: number,
    r: Rng,
    scale: number,
    solid = !id.startsWith('plant:') && id !== 'garden-bed',
  ): Prop {
    const part = this.own(id);
    const p: Prop = {
      part,
      x,
      y,
      z,
      angle,
      stretch: 1,
      scale,
      grade: 0,
      seed: r.int(4294967296),
      solid,
    };
    this.props.push(p);
    if (solid) this.room.take(Taken.Prop, f, this.props.length - 1);
    else this.room.take(Taken.Soft, f);
    const lamp = partOf(this.o.kit, part).info.anchors?.lamp;
    if (lamp && !part.includes(':')) {
      const c = exact.cos(angle);
      const s = exact.sin(angle);
      const [lx, ly, lz] = lamp;
      this.lanterns.push(
        x + scale * (c * lx + s * lz),
        y + scale * (s * lx - c * lz),
        z + ly * scale,
      );
    }
    return p;
  }

  /** `drop`, `plant`, and a tree set down where the ground is another's: a court's. */
  scatter(
    part: string,
    p: Poly,
    r: Rng,
    o: { gap?: number; scale?: number; tilt?: number },
  ): Prop | null {
    return drop(this, part, p, null, r, 8, o);
  }

  plant(kind: string, x: number, y: number, r: Rng, scale: number, clear: number): boolean {
    return plant(this, kind, x, y, r, scale, clear);
  }

  /** Fixes a part to what stands already, at its own height, whatever is under it; none meets it. */
  raise(
    id: string,
    x: number,
    y: number,
    z: number,
    angle: number,
    r: Rng,
    o: { scale?: number; stretch?: number } = {},
  ): void {
    const seed = r.int(4294967296);
    const { scale = 1, stretch = 1 } = o;
    const part = this.own(id);
    this.props.push({ part, x, y, z, angle, stretch, scale, grade: 0, seed, solid: false });
  }

  /** The same for a lamp, which is lit. */
  hang(id: string, x: number, y: number, z: number, angle: number, r: Rng, scale: number): void {
    this.raise(id, x, y, z, angle, r, { scale });
    const lamp = partOf(this.o.kit, this.own(id)).info.anchors?.lamp;
    if (lamp) this.lanterns.push(x, y, z + scale * lamp[1]);
  }

  stand(kind: string, x: number, y: number, z: number, scale: number, r: Rng): void {
    const part = `tree:${kind}`;
    const angle = r.range(0, 2 * Math.PI);
    this.lay(part, this.footOf(part, x, y, angle, scale), x, y, z, angle, r, scale);
    this.trees.push([x, y, LIFE.crown * scale]);
  }

  /**
   * A run of bays from a to b, each on the ground at its ends; left out where a house, a street, a
   * path or another fence is. With `gate` one bay's place goes to a garden gate where a path
   * crosses; `tight` fills a gap known to be free from end to end. Returns the bays laid.
   */
  run(
    kind: Kind,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    r: Rng,
    gate: boolean,
    tight = false,
  ): number {
    const length = exact.hypot(bx - ax, by - ay);
    const bay = 2.4;
    const part = this.own(kind);
    if (!this.has(kind) || (length < 1.7 && !tight)) return 0;
    const n = Math.max(1, Math.round(length / bay));
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const half = length / n / 2;
    let laid = 0;
    let gated = !gate || !this.has('garden-gate');
    for (let i = 0; i < n; i++) {
      const m = (2 * i + 1) * half;
      const x = ax + ux * m;
      const y = ay + uy * m;
      const f: Footprint = { x, y, ux, uy, hu: tight ? 0.9 * half : half - 0.12, hv: 0.16 };
      if (
        !this.room.dry(x - ux * half, y - uy * half) ||
        !this.room.dry(x + ux * half, y + uy * half)
      )
        continue;
      const hit = this.room.meets(f, tight ? 0 : 0.05, Taken.All & ~Taken.Fence);
      const z0 = this.o.ground(x - ux * half, y - uy * half);
      const z1 = this.o.ground(x + ux * half, y + uy * half);
      const grade = (z1 - z0) / (2 * half);
      if (hit) {
        // The gate stands on the path itself, when nothing else is there.
        if (gated || hit !== Taken.Path || Math.abs(grade) > 0.3) continue;
        const at = this.pathOn(f);
        if (at === null) continue;
        const gx = x + ux * at;
        const gy = y + uy * at;
        const line = exact.atan2(uy, ux);
        const g = footprint(gx, gy, line, 0.66 * GATE, 0.2);
        // Right before a dry land's door or court the way stays open: its gate is the house's.
        if (this.dry && this.room.meets(g, 1.6, Taken.House)) continue;
        if (this.room.meets(g, 0, Taken.All & ~(Taken.Fence | Taken.Path))) continue;
        this.props.push({
          part: 'garden-gate',
          x: gx,
          y: gy,
          z: this.o.ground(gx, gy),
          angle: gateAngle(this.room, gx, gy, line, GATE),
          stretch: GATE,
          scale: 1,
          grade: 0,
          seed: r.int(4294967296),
          solid: true,
        });
        this.room.take(Taken.Gate, g, this.props.length - 1);
        gated = true;
        continue;
      }
      // A neighbor's fence along the same line serves both.
      if (this.room.meets({ ...f, hu: f.hu * 0.7 }, 0.55, Taken.Fence)) continue;
      if (Math.abs(grade) > LIFE.steep) continue;
      // The ground may swell or sag between a bay's ends.
      const mid = this.o.ground(x, y) - 0.5 * (z0 + z1);
      if (Math.abs(mid) > 0.35) continue;
      this.props.push({
        part,
        x,
        y,
        z: 0.5 * (z0 + z1) + Math.min(0, mid),
        angle: exact.atan2(uy, ux),
        // Up against the houses at both ends.
        stretch: (2 * half + (tight ? 0.24 : 0)) / bay,
        scale: kind === 'hedge-bay' ? r.range(0.85, 1.15) : 1,
        grade,
        seed: r.int(4294967296),
        solid: true,
      });
      // A hedge is as broad as a bench, a fence a hand.
      const hv = kind === 'hedge-bay' ? 0.34 : f.hv;
      this.room.take(Taken.Fence, { ...f, hv }, this.props.length - 1);
      laid++;
    }
    return laid;
  }

  /** Where along a bay (m from its middle) the path through it runs, or null. */
  private pathOn(f: Footprint): number | null {
    let sum = 0;
    let n = 0;
    for (let a = -f.hu; a <= f.hu; a += 0.15)
      if (
        this.room.meets({ ...f, x: f.x + f.ux * a, y: f.y + f.uy * a, hu: 0.05 }, 0, Taken.Path)
      ) {
        sum += a;
        n++;
      }
    return n ? sum / n : null;
  }
}

/** What a plot is fenced with, by where it lies and what its people can pay. */
function fenceOf(l: Life, plot: Plot, h: House | null, r: Rng): { front: Kind; back: Kind } {
  if (!l.has('fence-rail')) return { front: 'yard-wall', back: 'yard-wall' };
  // Where no wood grows a low wall does for a fence and a hedge alike.
  if (r.nextFloat() < l.bare) return { front: l.lowWall, back: l.lowWall };
  const fields = plot.use === 'orchard' || h?.type === 'farmhouse' || h?.type === 'barn';
  const stone = l.plan.grown.past.stone !== 0;
  const rich = h?.wealth ?? 0.3;
  const hedge = r.nextFloat() < l.rate('hedge');
  if (stone && rich > 0.55 && r.nextFloat() < 0.3 + 0.4 * rich)
    return { front: hedge ? 'hedge-bay' : 'yard-wall', back: 'yard-wall' };
  if (hedge)
    return { front: 'hedge-bay', back: r.nextFloat() < 0.6 ? 'hedge-bay' : 'fence-wattle' };
  if (fields) return { front: 'fence-rail', back: 'fence-rail' };
  if (r.nextFloat() < l.town) return { front: 'fence-wattle', back: 'fence-board' };
  return { front: r.nextFloat() < 0.6 ? 'fence-wattle' : 'fence-rail', back: 'fence-wattle' };
}

/** Fences, hedges and gates round the plots, a neighbor's serving for both. */
function enclose(l: Life, homes: readonly (number | undefined)[], r: Rng): void {
  const g = l.plan.grown;
  // Rows of earthen houses are closed along the lanes already (`closeRows`), and what lies behind
  // them is shared: walls there stood about in the open, belonging to nothing.
  if (l.dry && !!l.o.pack.layout.solid && l.town > 0.5) return;
  g.plots.forEach((plot, k) => {
    if (!['house', 'garden', 'orchard', 'yard'].includes(plot.use)) return;
    const own = r.fork(`${k}`);
    const h = homes[k] === undefined ? null : g.houses[homes[k]]!;
    if (h && (h.state === 'burnt' || h.state === 'ruined' || h.state === 'abandoned')) return;
    // Gardens and orchards are worth a fence to more people than a bare yard is.
    const chance = Math.min(1, l.rate('fence') * (plot.use === 'house' ? 1 : 1.5));
    if (own.nextFloat() >= chance + 0.25 * l.town) return;
    const kinds = fenceOf(l, plot, h, own);
    const [ax, ay, bx, by] = plot.frontage;
    const p = plot.polygon;
    const cx = 0.5 * (ax + bx);
    const cy = 0.5 * (ay + by);
    const fl = exact.hypot(bx - ax, by - ay) || 1;
    // Into the plot from its front.
    const nx = -(by - ay) / fl;
    const ny = (bx - ax) / fl;
    const front = (x: number, y: number) => Math.abs((x - cx) * nx + (y - cy) * ny);
    // Shops, inns and workshops keep their fronts open, and a house of earth among others closes its
    // own: a gate before its gate would shut it in.
    const open =
      h !== null &&
      (!['cottage', 'farmhouse', 'townhouse'].includes(h.type) || (!!h.pack && !l.dry));
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length;
      const [x0, y0, x1, y1] = [p[i]!, p[i + 1]!, p[j]!, p[j + 1]!];
      const atFront = front(x0, y0) < 1.2 && front(x1, y1) < 1.2;
      if (atFront && open) continue;
      // The front stands a hand's breadth back from the street.
      const back = atFront ? 0.35 : 0;
      l.run(
        atFront ? kinds.front : kinds.back,
        x0 + nx * back,
        y0 + ny * back,
        x1 + nx * back,
        y1 + ny * back,
        own,
        atFront,
      );
    }
  });
}

/** The crowns of the terraces' walls: a fence or a hedge along the drop. */
function crowns(l: Life, r: Rng): void {
  for (const w of l.plan.grown.walls) {
    if (w.crown !== 'fence' && w.crown !== 'hedge') continue;
    const p = w.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2]! - p[i]!;
      const dy = p[i + 3]! - p[i + 1]!;
      const d = exact.hypot(dx, dy);
      if (d < 1.7) continue;
      // On the uphill side, clear of the coping.
      const s = 0.85 / d;
      const [ox, oy] = [-dy * s, dx * s];
      const kind: Kind =
        l.bare > 0.5
          ? l.lowWall
          : w.crown === 'hedge' && !l.dry
            ? 'hedge-bay'
            : l.town > 0.5
              ? 'fence-board'
              : 'fence-wattle';
      l.run(kind, p[i]! + ox, p[i + 1]! + oy, p[i + 2]! + ox, p[i + 3]! + oy, r, false);
    }
  }
}

/** A random point of a polygon by its bounding box, or null after a few tries. */
function pointIn(p: Poly, r: Rng): [number, number] | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]!);
    x1 = Math.max(x1, p[i]!);
    y0 = Math.min(y0, p[i + 1]!);
    y1 = Math.max(y1, p[i + 1]!);
  }
  for (let k = 0; k < 8; k++) {
    const x = r.range(x0, x1);
    const y = r.range(y0, y1);
    if (pointInPoly(x, y, p)) return [x, y];
  }
  return null;
}

/** Tries a part at random points of a plot, square to the house or anyhow. */
function drop(
  l: Life,
  part: string,
  plot: Poly,
  angle: number | null,
  r: Rng,
  tries: number,
  o: { gap?: number; scale?: number; mask?: number } = {},
): Prop | null {
  for (let k = 0; k < tries; k++) {
    const at = pointIn(plot, r);
    if (!at) return null;
    const a = angle === null ? r.range(0, 2 * Math.PI) : angle + (r.int(4) * Math.PI) / 2;
    if (!inside(l.footOf(part, at[0], at[1], a, o.scale ?? 1), plot, pointInPoly)) continue;
    const p = l.put(part, at[0], at[1], a, r, o);
    if (p) return p;
  }
  return null;
}

/**
 * A thing against a wall of the house, its back to it: `sides` in the order to try, 0 the front,
 * 1 the +u end, 2 the back, 3 the −u end.
 */
function lean(l: Life, part: string, h: House, sides: readonly number[], r: Rng): Prop | null {
  const c = exact.cos(h.angle);
  const s = exact.sin(h.angle);
  const info = l.has(part) ? partOf(l.o.kit, l.own(part)).info : null;
  if (!info) return null;
  const off = 0.32 - info.min[2];
  const half = 0.5 * (info.max[0] - info.min[0]);
  for (const side of sides) {
    const [nu, nv] = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ][side]! as [number, number];
    const along = (nu ? h.halfWidth : h.halfLength) - half - 0.1;
    const reach = nu ? h.halfLength : h.halfWidth;
    if (along <= 0) continue;
    for (let k = 0; k < 3; k++) {
      const t = r.range(-along, along);
      const u = nu * (reach + off) + (nu ? 0 : t);
      const v = nv * (reach + off) + (nu ? t : 0);
      const n: [number, number] = [c * nu - s * nv, s * nu + c * nv];
      const p = l.put(part, h.x + c * u - s * v, h.y + s * u + c * v, facing(n[0], n[1]), r, {
        gap: 0.02,
      });
      if (p) return p;
    }
  }
  return null;
}

/** What a household keeps: along its walls and in the ground behind. */
function households(l: Life, homes: readonly (number | undefined)[], r: Rng): void {
  const g = l.plan.grown;
  const orchard = l.o.pack.plants?.orchard ?? ['broadleaf'];
  const [bush, fern] = l.o.pack.plants?.dry?.wild ?? ['bush', 'fern-tall'];
  // Without a square the news hangs by the inn, or by the shrine or the smithy.
  if (!l.props.some((p) => p.part === 'notice-board'))
    for (const type of ['inn', 'hall', 'shrine', 'smithy']) {
      const h = g.houses.find((q) => q.type === type && l.o.builds[g.houses.indexOf(q)]!.lit > 0);
      if (h && lean(l, 'notice-board', h, [0, 1, 3], r.fork('board'))) break;
    }
  g.houses.forEach((h, k) => {
    const own = r.fork(`${k}`);
    const plot = g.plots[h.plot];
    const main = homes[h.plot] === k;
    // Nobody lives in a temple.
    if (h.type === 'temple') return;
    if (h.state === 'abandoned' || h.state === 'burnt' || h.state === 'ruined') {
      // Weeds have the run of it.
      if (plot && main)
        for (let i = 0; i < 5; i++)
          drop(
            l,
            own.nextFloat() < 0.7 ? `plant:${bush}` : `plant:${fern}`,
            plot.polygon,
            null,
            own,
            3,
            {
              scale: own.range(0.7, 1.3),
            },
          );
      return;
    }
    const chance = (id: string, by = 1) => own.nextFloat() < l.rate(id) * by;
    // A smith's work bay stays open to the street.
    const { bay } = l.o.builds[k]!;
    const craft = ['workshop', 'smithy', 'storehouse', 'mill', 'barn'].includes(h.type);
    const farm = h.type === 'farmhouse' || h.type === 'barn';
    if (chance('woodpile', craft || farm ? 1 : 0.8))
      lean(l, 'woodpile', h, own.nextFloat() < 0.5 ? [1, 3, 2] : [3, 1, 2], own);
    if (chance('barrel', h.type === 'inn' ? 3 : craft || h.type === 'shop' ? 1.6 : 0.5))
      lean(l, 'barrels', h, h.type === 'inn' || h.type === 'shop' ? [0, 1, 3] : [1, 3, 2, 0], own);
    if (chance('bench', h.type === 'inn' ? 4 : 1) && !bay) lean(l, 'bench', h, [0], own);
    if (h.type === 'inn') {
      lean(l, 'bench', h, [0, 1, 3], own);
      lean(l, 'trough', h, [0, 1, 3], own);
    }
    if ((h.type === 'smithy' || h.type === 'barn') && own.nextFloat() < 0.8)
      lean(l, 'trough', h, bay ? [1, 3] : [0, 1, 3], own);
    // A little green by the door.
    if (!l.dry && own.nextFloat() < 0.5 && !craft)
      lean(l, own.nextFloat() < 0.5 ? 'plant:flowers-violet' : 'plant:flowers-yellow', h, [0], own);
    if (!plot || !main) return;
    const p = plot.polygon;
    if (chance('cart', craft || farm ? 3 : 0.5)) drop(l, 'handcart', p, h.angle, own, 6);
    if (farm && chance('haystack')) drop(l, 'haystack', p, null, own, 8, { gap: 0.6 });
    if (h.type === 'cottage' || h.type === 'farmhouse' || h.type === 'townhouse') {
      if (chance('garden')) garden(l, p, h.angle, own);
      if (chance('laundry')) drop(l, 'laundry-line', p, h.angle, own, 8, { gap: 0.3 });
      if (own.nextFloat() < 0.12 * (1.2 - l.town) && !l.dry)
        drop(l, 'beehives', p, h.angle, own, 6);
    }
    // A fruit tree or two where the yard has room for its crown.
    for (let i = 0; i < 2 && !l.dry && !l.lush; i++)
      if (own.nextFloat() < 0.45) tree(l, own.pick(orchard), p, own, own.range(0.3, 0.42), 1.6);
  });
  g.plots.forEach((plot, k) => {
    const own = r.fork(`plot${k}`);
    if (l.dry && plot.use !== 'yard' && plot.use !== 'burnt') return;
    if (plot.use === 'orchard') rows(l, plot, orchard, own);
    else if (plot.use === 'garden') {
      const [ax, ay, bx, by] = plot.frontage;
      const a = exact.atan2(by - ay, bx - ax);
      for (let i = 0; i < 3; i++) garden(l, plot.polygon, a, own);
      if (own.nextFloat() < 0.5)
        tree(l, own.pick(orchard), plot.polygon, own, own.range(0.32, 0.45), 1.8);
      if (own.nextFloat() < 0.3) drop(l, 'beehives', plot.polygon, a, own, 6);
    } else if (plot.use === 'yard') {
      drop(l, 'handcart', plot.polygon, null, own, 5);
      drop(l, 'barrels', plot.polygon, null, own, 5);
      drop(l, 'woodpile', plot.polygon, null, own, 5);
    } else if (plot.use === 'burnt')
      for (let i = 0; i < 6; i++)
        drop(
          l,
          own.nextFloat() < 0.6 ? `plant:${bush}` : `plant:${fern}`,
          plot.polygon,
          null,
          own,
          3,
          {
            scale: own.range(0.6, 1.2),
          },
        );
  });
}

/** A tree in a polygon with `clear` m between its trunk and any house. */
function tree(l: Life, kind: string, p: Poly, r: Rng, scale: number, clear: number): Prop | null {
  for (let k = 0; k < 6; k++) {
    const at = pointIn(p, r);
    if (!at) return null;
    if (plant(l, kind, at[0], at[1], r, scale, clear)) return l.props[l.props.length - 1]!;
  }
  return null;
}

function plant(
  l: Life,
  kind: string,
  x: number,
  y: number,
  r: Rng,
  scale: number,
  clear: number,
): boolean {
  const f = footprint(x, y, 0, 0.3, 0.3);
  // Crowns may touch, not stand in one another; a quay is kept clear for carts.
  const crown = LIFE.crown * scale;
  if (l.trees.some((t) => exact.hypot(t[0] - x, t[1] - y) < 0.8 * (t[2] + crown))) return false;
  if (l.quays.some((q) => pointInPoly(x, y, q))) return false;
  if (l.room.meets(f, clear, Taken.House | Taken.Wall)) return false;
  if (l.room.meets(f, 0.4, Taken.Terrace | Taken.Fence)) return false;
  const o = { gap: 0.3, scale, tilt: 0.8 };
  if (!l.put(`tree:${kind}`, x, y, r.range(0, 2 * Math.PI), r, o)) return false;
  l.trees.push([x, y, crown]);
  return true;
}

/** An orchard's trees in rows, square to the street. */
function rows(l: Life, plot: Plot, kinds: readonly string[], r: Rng): void {
  const [ax, ay, bx, by] = plot.frontage;
  const d = exact.hypot(bx - ax, by - ay) || 1;
  const [ux, uy] = [(bx - ax) / d, (by - ay) / d];
  const kind = r.pick(kinds);
  const [cx, cy] = polyCentroid(plot.polygon);
  const step = r.range(4.6, 5.6);
  for (let i = -8; i <= 8; i++)
    for (let j = -8; j <= 8; j++) {
      const x = cx + ux * i * step - uy * j * step + r.range(-0.5, 0.5);
      const y = cy + uy * i * step + ux * j * step + r.range(-0.5, 0.5);
      if (!pointInPoly(x, y, plot.polygon) || r.nextFloat() < 0.1) continue;
      plant(l, kind, x, y, r, r.range(0.32, 0.42), 1.8);
    }
}

/** A kitchen garden: beds side by side with a path's width between them. */
function garden(l: Life, p: Poly, angle: number, r: Rng): void {
  if (!l.has('garden-bed')) return;
  const first = drop(l, 'garden-bed', p, angle, r, 8, { gap: 0.25 });
  if (!first) return;
  const c = exact.cos(first.angle);
  const s = exact.sin(first.angle);
  const most = 1 + r.int(4);
  let laid = 0;
  for (const [u, v] of [
    [0, 1.85],
    [0, -1.85],
    [2.7, 0],
    [-2.7, 0],
    [2.7, 1.85],
    [-2.7, 1.85],
    [2.7, -1.85],
  ] as const) {
    if (laid >= most) break;
    const x = first.x + c * u - s * v;
    const y = first.y + s * u + c * v;
    if (!inside(l.footOf('garden-bed', x, y, first.angle, 1), p, pointInPoly)) continue;
    if (l.put('garden-bed', x, y, first.angle, r, { gap: 0.1 })) laid++;
  }
  // Flowers at the beds' feet.
  for (let i = 0; i < 2; i++)
    drop(l, `plant:flowers-${r.pick(['cream', 'violet', 'yellow'])}`, p, null, r, 2, { gap: 0 });
}

/** The square or the green: its well, its stalls or its trees, its benches and its board. */
function square(l: Life, plot: Plot, r: Rng): void {
  const ring = plot.polygon;
  const [cx, cy] = polyCentroid(ring);
  const area = Math.abs(polyArea(ring));
  const size = Math.sqrt(area);
  const big = l.o.pack.plants?.green ?? ['broadleaf'];
  const well = l.plan.landmarks.find((q) => q.kind === LandmarkKind.Well);
  if (well && l.rate('well')) {
    // Drawn toward the middle until it stands free, or else, where a fire burns there, about it.
    const inward = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => [
      well.x + (cx - well.x) * t,
      well.y + (cy - well.y) * t,
    ]);
    const about = spiral(20, 1.5)
      .map(([u, v]) => [cx + u, cy + v])
      .filter(([x, y]) => pointInPoly(x!, y!, ring));
    const turn = r.range(0, 2 * Math.PI);
    for (const [x, y] of [...inward, ...about] as [number, number][]) {
      const part = l.dry ? waterPart(l, x, y) : 'well-roofed';
      if (!l.put(part, x, y, turn, r, { gap: 0.3 })) continue;
      [well.x, well.y] = [x, y];
      break;
    }
  }
  const market = plot.use === 'market';
  // Its long side gives the stalls their rows.
  let a = 0;
  let best = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const d = exact.hypot(ring[j]! - ring[i]!, ring[j + 1]! - ring[i + 1]!);
    if (d > best) [best, a] = [d, exact.atan2(ring[j + 1]! - ring[i + 1]!, ring[j]! - ring[i]!)];
  }
  const c = exact.cos(a);
  const s = exact.sin(a);
  const inRing = (x: number, y: number, m: number): boolean => {
    for (let k = 0; k < 8; k++) {
      const b = (k * Math.PI) / 4;
      if (!pointInPoly(x + m * exact.cos(b), y + m * exact.sin(b), ring)) return false;
    }
    return true;
  };
  // The board by the founding way's mouth, before the stalls take the ground, and room to read it.
  for (let k = 0; k < 24; k++) {
    const o = onLine(
      [...ring, ring[0]!, ring[1]!],
      arcs([...ring, ring[0]!, ring[1]!]),
      (k / 24) * 4 * size,
    );
    const x = o.x + 0.12 * (cx - o.x);
    const y = o.y + 0.12 * (cy - o.y);
    const d = exact.hypot(o.x - cx, o.y - cy) || 1;
    const [nx, ny] = [(o.x - cx) / d, (o.y - cy) / d];
    if (!l.put('notice-board', x, y, facing(nx, ny), r, { gap: 0.4 })) continue;
    l.room.take(Taken.Path, between(x, y, x + 1.9 * nx, y + 1.9 * ny, 0.6));
    break;
  }
  if (market) {
    let left = Math.min(26, Math.round((l.rate('stall') * area) / 700));
    const row = 5.6;
    const col = 3.9;
    const n = Math.ceil(size / 3);
    for (let j = 0; j <= 2 * n && left > 0; j++) {
      const v = (j % 2 ? 1 : -1) * Math.ceil(j / 2) * row + 1.4;
      // Rows stand back to back in pairs, with an aisle between the pairs' fronts.
      const turn = Math.ceil(j / 2) % 2 === (j % 2 ? 1 : 0) ? 0 : Math.PI;
      for (let i = 0; i <= 2 * n && left > 0; i++) {
        const u = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * col;
        const x = cx + c * u - s * v;
        const y = cy + s * u + c * v;
        if (!inRing(x, y, 2.6) || r.nextFloat() < 0.22) continue;
        if (l.put('market-stall', x, y, a + turn + r.range(-0.08, 0.08), r, { gap: 0.7 })) left--;
      }
    }
    drop(l, 'handcart', ring, null, r, 8, { gap: 0.8 });
    for (let i = 0; i < 3; i++) drop(l, 'barrels', ring, null, r, 4, { gap: 0.6 });
  }
  // Trees: one great one on a green, a few smaller round it; a market keeps them to its edge. A dry
  // land's green has the great one alone, where its pack has such trees.
  const wish = l.dry
    ? Math.min(market ? 0 : 1, big.length)
    : market
      ? Math.min(5, Math.round(size / 14))
      : 1 + Math.min(6, Math.round(size / 9));
  // Its middle is taken where the pack says what stands there.
  const { greens } = l.o.pack;
  const held = !market && !!greens && heartOfGreen(l, greens, plot, big[0]!, r.fork('heart'));
  for (let i = held ? 1 : 0, k = 0; i < wish && k < 60; k++) {
    const at = pointIn(ring, r);
    if (!at) break;
    const middle = exact.hypot(at[0] - cx, at[1] - cy) < 0.28 * size;
    if (!market && i === 0 && !middle) continue;
    if ((market || held) && middle) continue;
    const great = !market && i === 0;
    if (!inRing(at[0], at[1], great ? 3 : 1.4)) continue;
    if (
      !plant(
        l,
        great ? big[0]! : r.pick(big),
        at[0],
        at[1],
        r,
        great ? r.range(0.7, 0.85) : r.range(0.4, 0.55),
        great ? 4 : 2.6,
      )
    )
      continue;
    // A bench under it, looking to the middle.
    const b = exact.atan2(cy - at[1], cx - at[0]) + (great ? r.range(-1, 1) : 0);
    l.put(
      'bench',
      at[0] + 1.5 * exact.cos(b),
      at[1] + 1.5 * exact.sin(b),
      facing(exact.cos(b), exact.sin(b)),
      r,
    );
    i++;
  }
  // A trough by the well.
  if (well)
    for (let k = 0; k < 8; k++) {
      const b = r.range(0, 2 * Math.PI);
      if (
        l.put(
          'trough',
          well.x + 2.9 * exact.cos(b),
          well.y + 2.9 * exact.sin(b),
          b + Math.PI / 2,
          r,
        )
      )
        break;
    }
  if (!market && !l.dry)
    for (let i = 0; i < area / 45; i++)
      drop(
        l,
        `plant:${r.pick(['flowers-cream', 'flowers-yellow', 'tuft', 'tuft'])}`,
        ring,
        null,
        r,
        1,
        { gap: 0 },
      );
}

/** Lanterns and trees along the streets, on alternate sides. */
function streets(l: Life, r: Rng): void {
  const g = l.plan.grown;
  const trees = l.o.pack.plants?.street ?? ['broadleaf'];
  l.plan.streets.forEach((st, k) => {
    const s = g.streets[k]!;
    const own = r.fork(`${k}`);
    const p = st.points;
    const arc = arcs(p);
    const length = arc[arc.length - 1]!;
    if (s.bridge || s.role === 'steps' || s.role === 'path' || length < 12) return;
    const share = s.role === 'main' ? 1 : s.role === 'street' ? 0.6 : 0.2;
    const lit = Math.max(
      l.rate('lantern') * share * (s.surface === 'cobble' ? 1 : 0.35 + 0.4 * l.town),
      100 / lampStep(l.o.pack, s.role),
    );
    const post = (part: string, a: number, side: number, least: number): Prop | null => {
      const o = onLine(p, arc, a);
      const off = l.beside(least, LIFE.verge, (d) => [
        o.x - o.ty * side * d,
        o.y + o.tx * side * d,
      ]);
      const x = o.x - o.ty * side * off;
      const y = o.y + o.tx * side * off;
      // Its own street lies beside it; any other it must keep clear of.
      if (l.room.meets(footprint(x, y, 0, 0.12, 0.12), 0.25, Taken.All & ~Taken.Street))
        return null;
      if (l.room.meets(footprint(x, y, 0, 0.1, 0.1), -0.12, Taken.Street)) return null;
      return l.put(part, x, y, exact.atan2(-o.tx * side, o.ty * side), own, {
        gap: 0,
        mask: Taken.All & ~Taken.Street,
      });
    };
    if (lit > 0) {
      const step = 100 / lit;
      let side = own.nextFloat() < 0.5 ? 1 : -1;
      for (let a = own.range(0.2, 0.8) * Math.min(step, length); a < length; a += step) {
        for (const d of [0, 2, -2, 4, -4]) {
          if (a + d < 1 || a + d > length - 1) continue;
          if (
            post('lantern-post', a + d, side, s.halfWidth + 0.12) ||
            post('lantern-post', a + d, -side, s.halfWidth + 0.12)
          )
            break;
        }
        side = -side;
      }
    }
    if (!l.dry && trees.length && (s.role === 'main' || s.role === 'street' || s.role === 'lane')) {
      const each = s.role === 'lane' ? 26 : 13;
      let side = own.nextFloat() < 0.5 ? 1 : -1;
      for (let a = own.range(2, each); a < length - 2; a += each * own.range(0.7, 1.4)) {
        const o = onLine(p, arc, a);
        const least = s.halfWidth + own.range(0.7, 1.6);
        for (const q of [side, -side]) {
          const off = l.beside(least, 2 * LIFE.verge, (d) => [
            o.x - o.ty * q * d,
            o.y + o.tx * q * d,
          ]);
          if (
            plant(
              l,
              own.pick(trees),
              o.x - o.ty * q * off,
              o.y + o.tx * q * off,
              own,
              own.range(0.42, 0.6),
              2.3,
            )
          )
            break;
        }
        side = -side;
      }
    }
  });
}

/** Piers and boats where the sea comes up to the quay, casks and carts on it. */
function quay(l: Life, plot: Plot, r: Rng): void {
  const { ground, wet } = l.o;
  const p = plot.polygon;
  const [ax, ay, bx, by] = plot.frontage;
  const length = exact.hypot(bx - ax, by - ay);
  for (let i = 0; i < length / 14; i++) {
    drop(l, 'barrels', p, null, r, 4);
    if (i % 2) drop(l, 'handcart', p, null, r, 4);
  }
  const n = p.length / 4;
  let since = 20;
  for (let i = 0; i + 1 < n; i++) {
    // The plot's street side, and the water across it.
    const [x0, y0] = [p[2 * i]!, p[2 * i + 1]!];
    const j = p.length - 2 - 2 * i;
    const [x1, y1] = [p[j]!, p[j + 1]!];
    const d = exact.hypot(x1 - x0, y1 - y0) || 1;
    const [nx, ny] = [(x1 - x0) / d, (y1 - y0) / d];
    let shore = 0;
    while (shore < 40 && !wet(x0 + nx * shore, y0 + ny * shore)) shore += 0.5;
    since += 6;
    if (shore >= 40 || since < 26) continue;
    const at = (a: number): [number, number] => [x0 + nx * a, y0 + ny * a];
    // Only the sea's level is known: a river's boats lie on its bank.
    const deep =
      ground(...at(shore + 12)) < -0.8 && wet(...at(shore + 12)) && wet(...at(shore + 6));
    // A port's own harbor has the jetties.
    if (deep && !l.plan.grown.harbor && l.has('pier-bay')) {
      since = 0;
      // Level with the land it leaves, high enough over the water.
      const z = Math.max(0.7, Math.min(1.7, ground(...at(shore - 1.5))));
      const turn = facing(nx, ny);
      const bays = 5 + r.int(4);
      const afloat = (
        part: string,
        x: number,
        y: number,
        h: number,
        angle: number,
        solid: boolean,
      ) =>
        l.props.push({
          part,
          x,
          y,
          z: h,
          angle,
          stretch: 1,
          scale: 1,
          grade: 0,
          seed: r.int(4294967296),
          solid,
        });
      for (let b = 0; b < bays; b++) {
        const [x, y] = at(shore - 1 + 2.4 * b);
        if (b > 1 && !wet(x, y)) break;
        afloat('pier-bay', x, y, z, turn, true);
        if (b % 2 || b < 2 || r.nextFloat() < 0.4) continue;
        const q = r.nextFloat() < 0.5 ? 1 : -1;
        const [u, v] = [x - ny * 2.3 * q, y + nx * 2.3 * q];
        if (wet(u, v)) afloat('rowboat', u, v, -0.22, turn + r.range(-0.12, 0.12), false);
      }
    } else if (l.lush && landing(l, x0, y0, nx, ny, shore, r)) since = 4;
    else if (r.nextFloat() < 0.6) {
      const [x, y] = at(Math.max(0.5, shore - 3));
      if (l.put('rowboat', x, y, facing(nx, ny) + r.range(-0.5, 0.5), r, { tilt: 0.9 })) since = 8;
    }
  }
}

export interface LifeOutput {
  props: Prop[];
  lanterns: number[];
  floors: [number, number, number, number, number][];
  worn: number[][];
  hearths: number[];
  yards: Yard[];
  guardians: Guardian[];
  /** What stands where, for the ways on foot. */
  room: Room;
}

/** Fills a finished plan with what its people keep. */
export function bringLife(o: LifeInput): LifeOutput {
  const l = new Life(o);
  const g = o.plan.grown;
  // The main house of each plot.
  const homes: (number | undefined)[] = [];
  g.houses.forEach((h, k) => {
    const have = homes[h.plot];
    const big = (q: House) => q.halfLength * q.halfWidth * (q.type === 'shed' ? 0.1 : 1);
    if (have === undefined || big(h) > big(g.houses[have]!)) homes[h.plot] = k;
  });
  const fire = greatFire(l, o.rng.fork('fire'));
  g.plots.forEach((p, k) => {
    if (p.use === 'market' || p.use === 'green') square(l, p, o.rng.fork(`square${k}`));
  });
  if (l.lush) poundingSheds(l, homes, o.rng.fork('sheds'));
  const { greens } = o.pack;
  const taught = greens ? aboutGreen(l, greens, o.rng.fork('greens')) : [];
  // A guardian is a realm's: it stands where the people are those of the pack (D-1530).
  const guardian = o.plan.grown.people === o.pack.id ? o.pack.guardian : undefined;
  const guardians = guardian ? postGuardians(l, guardian, o.rng.fork('guardians')) : [];
  lightWays(l, o.rng.fork('ways in'));
  const yards = practiceYards(
    { plan: o.plan, room: l.room, ground: o.ground, put: l.put.bind(l) },
    o.rng.fork('yards'),
  );
  crowns(l, o.rng.fork('crowns'));
  if (l.dry && o.pack.layout.solid && l.town > 0.5) closeRows(l, homes, o.rng.fork('rows'));
  enclose(l, homes, o.rng.fork('fences'));
  streets(l, o.rng.fork('streets'));
  households(l, homes, o.rng.fork('households'));
  if (l.dry) {
    commons(l, homes, o.rng.fork('commons'));
    dryTrees(l, o.rng.fork('dry trees'));
    hangColors(l, o.rng.fork('colors'));
  }
  g.plots.forEach((p, k) => {
    if (p.use === 'quay') quay(l, p, o.rng.fork(`quay${k}`));
  });
  if (l.lush) {
    waterside(l, o.rng.fork('waterside'));
    wetTrees(l, homes, o.rng.fork('wet trees'));
  }
  const { harbor } = g;
  if (harbor) {
    const r = o.rng.fork('harbor');
    furnishHarbor(
      {
        harbor,
        room: l.room,
        has: l.has.bind(l),
        put: (part, x, y, angle) => l.putOn(harbor, part, x, y, angle, r),
      },
      o.plan.grown.past.population.reduce((n, p) => Math.max(n, p.people), 0),
      r,
    );
  }
  const hearths: number[] = [];
  g.houses.forEach((h, k) => {
    const b = o.builds[k]!;
    const c = exact.cos(h.angle);
    const s = exact.sin(h.angle);
    const at = ([x, y, z]: readonly [number, number, number]): number[] => [
      h.x + c * x + s * z,
      h.y + s * x - c * z,
      h.floorZ + y,
    ];
    if (b.lit > 0) {
      for (const q of b.smokes) hearths.push(...at(q));
      for (const q of b.lamps) l.lanterns.push(...at(q));
    }
  });
  // Its ashes smoke by day.
  if (fire) hearths.push(...fire, o.ground(...fire) + 1);
  return {
    props: l.props,
    lanterns: l.lanterns,
    floors: l.floors,
    worn: l.worn,
    hearths,
    yards: [...taught, ...yards],
    guardians,
    room: l.room,
  };
}
