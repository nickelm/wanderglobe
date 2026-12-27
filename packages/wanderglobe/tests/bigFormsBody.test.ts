/**
 * A body on the big forms (WP-2.155), on the ground the game walks: it stands on skirts and caps,
 * a wall stops it, a sand ramp takes it up, and no seam between tiles lets it through.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import type { BodyBlock } from '../src/world/body';
import { placeBigForms } from '../src/world/forms/bigForms';
import type { BigForm, BigForms } from '../src/world/forms/bigForms';
import { FORM_SHAPE, packForms, withCoarseForms, withForms } from '../src/world/forms/formShape';
import type { TileData } from '../src/world/gpu/tileSynth';
import { tileGround, WorldQuery } from '../src/world/query';
import { mesaPlain, R } from './mesaPlain';

const PLAIN = 60;
const FACE = TILE_TEXELS << 6;
/** Meters a step at a run, 60 steps a second. */
const STRIDE = 0.15;

const world: Promise<{ forms: BigForms; query: WorldQuery }> = placeBigForms(mesaPlain()).then(
  (forms) => {
    const tiles = new Map<string, TileData>();
    const tile = (key: TileKey): TileData | null => {
      if (key.level !== 6) return null;
      const name = tileKeyString(key);
      let t = tiles.get(name);
      if (!t) {
        const words = forms.forTile(key);
        const height = new Float32Array(TILE_STRIDE * TILE_STRIDE).fill(PLAIN);
        if (words)
          for (let j = 0; j < TILE_STRIDE; j++)
            for (let i = 0; i < TILE_STRIDE; i++)
              height[j * TILE_STRIDE + i] = withCoarseForms(
                words,
                PLAIN,
                i - TILE_BORDER,
                j - TILE_BORDER,
              );
        t = {
          key,
          height,
          material: new Uint32Array(TILE_STRIDE * TILE_STRIDE),
          lake: new Float32Array(TILE_STRIDE * TILE_STRIDE).fill(-1e30),
          minHeight: PLAIN,
          maxHeight: 500,
          ...(words ? { forms: words } : {}),
        } as unknown as TileData;
        tiles.set(name, t);
      }
      return t;
    };
    return {
      forms,
      query: new WorldQuery({ radius: R, ground: tileGround({ radius: R, seed: 'forms', tile }) }),
    };
  },
);

/** The direction (x, y) m from a form's middle, in its own frame. */
function at(f: BigForm, x: number, y: number): Vec3d {
  const { u, v, jxx, jxy, jyy } = f.shape;
  const dv = y / jyy;
  return cubeFaceUvToDirection(f.face, (u + (x - jxy * dv) / jxx) / FACE, (v + dv) / FACE);
}
const bodyOn = (query: WorldQuery) =>
  new KinematicBody(R, query.body, {
    height: 1.8,
    footprint: 0.5,
    step: 0.35,
    stepDown: 0.3,
    climb: Math.tan(40 * DEG),
    probe: 0.6,
    stand: Math.tan(46 * DEG),
    gravity: 9.81,
  });

/** Runs straight for `to`; the ground under the feet is checked at every step. */
function run(b: KinematicBody, query: WorldQuery, to: Readonly<Vec3d>, most: number) {
  const read = { blocked: null as BodyBlock | null, moved: 0, sunk: 0, fell: 0 };
  for (let k = 0; k < most / STRIDE; k++) {
    const way = to.clone().addScaled(b.spot, -to.dot(b.spot));
    if (way.length() * R < 1) break;
    const s = b.step(way.scale(STRIDE / way.length()), 1 / 60);
    read.moved += s.moved;
    read.sunk = Math.max(read.sunk, query.body.height(b.spot)! - b.height);
    if (s.landed) read.fell = Math.max(read.fell, s.landed.height);
    if (s.blocked) {
      read.blocked = s.blocked;
      break;
    }
  }
  return read;
}

describe('a body on the big forms', () => {
  it('stands on the caps and on the skirts', async () => {
    const { forms, query } = await world;
    const b = bodyOn(query);
    let [caps, all, skirts, places] = [0, 0, 0, 0];
    for (const f of forms.forms.filter((x) => x.kind !== 'fin')) {
      b.place(at(f, 0, 0));
      let s = b.step(new Vec3d(0, 0, 0), 1 / 60);
      expect(s.onGround).toBe(true);
      expect(b.height).toBeGreaterThan(f.top - 25);
      caps += +s.standing;
      all++;
      // On the skirt all round: between the plain and the beds' contact.
      for (let k = 0; k < 160; k++) {
        const a = k * 2.399963;
        const l = f.extent + 260 * Math.sqrt(k / 160);
        const d = at(f, l * Math.cos(a), l * Math.sin(a));
        const h = query.body.height(d)!;
        if (h < PLAIN + 12 || h > f.contact - 25) continue;
        b.place(d);
        s = b.step(new Vec3d(0, 0, 0), 1 / 60);
        expect(s.onGround).toBe(true);
        skirts += +s.standing;
        places++;
      }
    }
    console.log(`stood on ${caps} of ${all} caps and at ${skirts} of ${places} places on skirts`);
    expect(caps).toBeGreaterThan(0.9 * all);
    expect(skirts).toBeGreaterThan(0.9 * places);
  });

  it('is stopped by the walls from every side, and never sinks', async () => {
    const { forms, query } = await world;
    let runs = 0;
    let highest = -Infinity;
    let sunk = 0;
    for (const f of forms.forms.filter((x) => x.kind !== 'fin' && x.shape.ramp === 0))
      for (let q = 0; q < 6; q++) {
        const a = (q * Math.PI) / 3 + 0.2;
        const from = f.extent + 260;
        const b = bodyOn(query);
        b.place(at(f, from * Math.cos(a), from * Math.sin(a)));
        // Another form of the set may stand there.
        if (b.height > f.contact - 25) continue;
        const r = run(b, query, at(f, 0, 0), from);
        runs++;
        expect(['slope', 'wall']).toContain(r.blocked);
        sunk = Math.max(sunk, r.sunk);
        highest = Math.max(highest, b.height - f.top);
      }
    console.log(
      `${runs} runs at the walls: the highest ended ${(-highest).toFixed(0)} m under the rim, at most ${sunk.toFixed(3)} m under the ground`,
    );
    expect(runs).toBeGreaterThan(30);
    expect(highest).toBeLessThan(-60);
    expect(sunk).toBeLessThan(0.01);
  });

  it('walks up a sand ramp to the cap, and over it', async () => {
    const { forms, query } = await world;
    const up = forms.forms.filter((f) => f.shape.ramp > 0);
    expect(up.length).toBeGreaterThan(0);
    for (const f of up) {
      const { rampX: x, rampY: y, rampAx, rampAy, ramp } = f.shape;
      const l = Math.hypot(x, y);
      // From the ramp's foot, where its crest runs out on the plain.
      const { bend, bendOver } = FORM_SHAPE.ramp;
      const out = 1.5 * ramp;
      const left = (bend * out * out) / (out + bendOver);
      const b = bodyOn(query);
      b.place(at(f, x + out * rampAx - left * rampAy, y + out * rampAy + left * rampAx));
      const low = b.height;
      const r = run(b, query, at(f, x, y), 3 * ramp);
      console.log(`a ramp: ${(b.height - low).toFixed(0)} m up in ${r.moved.toFixed(0)} m`);
      expect(r.blocked).toBeNull();
      expect(b.height).toBeGreaterThan(f.top - 10);
      expect(r.sunk).toBeLessThan(0.01);
      expect(run(b, query, at(f, 0, 0), l).blocked).toBeNull();
    }
  });

  it('lays the sand of a ramp on its own side of the mesa alone', async () => {
    const { forms } = await world;
    for (const f of forms.forms.filter((x) => x.shape.ramp > 0)) {
      const { shape } = f;
      const without = packForms([{ ...shape, ramp: 0 }], shape.u, shape.v);
      const own = packForms([shape], shape.u, shape.v);
      for (let k = 0; k < 4000; k++) {
        const a = k * 2.399963;
        const l = shape.reach * Math.sqrt(k / 4000);
        const [x, y] = [l * Math.cos(a), l * Math.sin(a)];
        const way = (x - shape.rampX) * shape.rampAx + (y - shape.rampY) * shape.rampAy;
        if (way > -150) continue;
        const dv = y / shape.jyy;
        const du = (x - shape.jxy * dv) / shape.jxx;
        expect(withForms(own, PLAIN, du, dv)).toBe(withForms(without, PLAIN, du, dv));
      }
    }
  });

  it('crosses the seams of the tiles on a form without a drop', async () => {
    const { forms, query } = await world;
    let crossed = 0;
    let sunk = 0;
    let fell = 0;
    for (const f of forms.forms.filter((x) => x.kind === 'mesa')) {
      // Along the cap, over the finest tiles' seams 190 m apart and any data tile's.
      const reach = 0.45 * f.radius;
      for (const [x, y] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const b = bodyOn(query);
        b.place(at(f, -reach * x, -reach * y));
        const r = run(b, query, at(f, reach * x, reach * y), 2 * reach + 5);
        crossed += r.moved;
        sunk = Math.max(sunk, r.sunk);
        fell = Math.max(fell, r.fell);
      }
    }
    console.log(`${crossed.toFixed(0)} m over caps: ${sunk.toFixed(3)} m sunk, ${fell} m fallen`);
    expect(crossed).toBeGreaterThan(1000);
    expect(sunk).toBeLessThan(0.01);
  });
});
