/**
 * The big forms (WP-2.155): where they are placed, that they keep clear of roads and rivers, that
 * the shape is the same from every data tile, and that the data's coarse surface lies under the
 * drawn one.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import { TILE_TEXELS } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { DEFAULT_LOD, selectTiles } from '../src/render/common/terrain/quadtree';
import { Biome } from '../src/world/biomes';
import { GROUND_PROFILE } from '../src/profiles/ground';
import { MESA_COUNTRY, placeBigForms } from '../src/world/forms/bigForms';
import type { BigForms, BigFormsInput } from '../src/world/forms/bigForms';
import { formsKeep, formsWithin, withCoarseForms, withForms } from '../src/world/forms/formShape';
import { RockKind } from '../src/world/geology/rocks';
import { CELLS, mesaPlain, MIDDLE, R, record } from './mesaPlain';

const placed: Promise<BigForms> = placeBigForms(mesaPlain());

describe('the big forms', () => {
  it('stand where a hard bed over a soft one has been worn through, and only there', async () => {
    const forms = await placed;
    expect(forms.countries.length).toBeGreaterThan(0);
    expect(forms.forms.filter((f) => f.kind === 'mesa').length).toBeGreaterThan(0);
    expect(forms.forms.filter((f) => f.kind === 'butte').length).toBeGreaterThan(3);
    // No two alike.
    expect(new Set(forms.forms.map((f) => f.shape.seed)).size).toBe(forms.forms.length);
    for (const f of forms.forms) {
      expect(f.at.distanceTo(MIDDLE) * R).toBeLessThan(35_000);
      expect(f.contact).toBeGreaterThan(f.ground);
      expect(f.top - f.ground).toBeGreaterThan(150);
      expect(f.cap).toBe(RockKind.Sandstone);
    }
    // No soft bed under the hard one; the plain not worn down to it; or no dry land.
    const none = async (o: Partial<BigFormsInput>) =>
      expect((await placeBigForms(mesaPlain(o))).forms).toHaveLength(0);
    await none({ geology: record(RockKind.Sandstone, RockKind.Granite, 170) });
    await none({ geology: record(RockKind.Shale, RockKind.Shale, 170) });
    await none({ geology: record(RockKind.Sandstone, RockKind.Shale, 30) });
    await none({ biome: new Uint8Array(CELLS).fill(Biome.TemperateGrassland) });
  });

  it('is the same from the same seed, and another from another', async () => {
    const a = await placed;
    const b = await placeBigForms(mesaPlain());
    expect(b).toEqual(await placeBigForms(mesaPlain()));
    expect(b.forms.map((f) => f.shape)).toEqual(a.forms.map((f) => f.shape));
    const c = await placeBigForms(mesaPlain({ seed: 'others' }));
    expect(c.forms.map((f) => f.shape.u)).not.toEqual(a.forms.map((f) => f.shape.u));
  });

  it('keeps the walls and the skirts off roads and rivers', async () => {
    const wash: number[] = [];
    const d = (u: number, v: number) => cubeFaceUvToDirection(4, u, v);
    for (let k = 0; k < 40; k++) {
      const [a, b] = [d(0.47, 0.49 + k * 0.0015), d(0.47, 0.4915 + k * 0.0015)];
      wash.push(a.x, a.y, a.z, b.x, b.y, b.z, 20);
    }
    const all = mesaPlain({ channels: () => wash });
    const forms = await placeBigForms(all);
    expect(forms.forms.length).toBeGreaterThan(5);
    const lines = [...Array(41).keys()].map(
      (k) =>
        new Vec3d(
          all.roads.points[3 * k],
          all.roads.points[3 * k + 1],
          all.roads.points[3 * k + 2],
        ),
    );
    for (let k = 0; k < wash.length; k += 7)
      lines.push(new Vec3d(wash[k], wash[k + 1], wash[k + 2]));
    for (const p of lines) {
      const q = directionToCubeFace(p, { face: 0, u: 0, v: 0 });
      const [x, y] = [q.u * 64 * TILE_TEXELS, q.v * 64 * TILE_TEXELS];
      const key = { face: 4 as const, level: 6, x: Math.floor(x / 256), y: Math.floor(y / 256) };
      const w = forms.forTile(key);
      if (!w) continue;
      const raised = withForms(w, 60, x - key.x * 256, y - key.y * 256) - 60;
      expect(raised).toBeLessThan(4);
    }
  });

  it('stands on no track, on no cell of another climate, and meets the bare stretches', async () => {
    const first = (await placed).forms.find((f) => f.kind === 'mesa')!;
    // A track straight over a mesa, and grassland under another form.
    const [a, b] = [-0.02, 0.02].map((t) =>
      first.at
        .clone()
        .addScaled(new Vec3d(1, 0, 0), t)
        .normalize(),
    ) as [Vec3d, Vec3d];
    const track = [a.x, a.y, a.z, b.x, b.y, b.z];
    const plain = mesaPlain({ tracks: { count: 1, offsets: [0, 2], points: track } });
    const wet = (await placed).forms.at(-1)!;
    const q = directionToCubeFace(wet.at, { face: 0, u: 0, v: 0 });
    const cell = (4 * plain.n + Math.floor(q.v * plain.n)) * plain.n + Math.floor(q.u * plain.n);
    plain.biome[cell] = Biome.TemperateGrassland;
    const { forms, countries } = await placeBigForms(plain);
    const reach = (p: Vec3d) => Math.min(...forms.map((f) => f.at.distanceTo(p) * R - f.radius));
    let [bare, all] = [0, 0];
    for (let k = 0; k <= 400; k++) {
      const p = a
        .clone()
        .addScaled(b.clone().addScaled(a, -1), k / 400)
        .normalize();
      expect(reach(p)).toBeGreaterThan(60);
      if (p.distanceTo(countries[0]!.at) * R > 0.85 * countries[0]!.radius) continue;
      all++;
      bare += +(reach(p) > 1000);
    }
    expect(all).toBeGreaterThan(100);
    expect(bare).toBeLessThan(0.35 * all);
    for (const f of forms) {
      const c = directionToCubeFace(f.at, { face: 0, u: 0, v: 0 });
      const at = (4 * plain.n + Math.floor(c.v * plain.n)) * plain.n + Math.floor(c.u * plain.n);
      expect(at).not.toBe(cell);
    }
  });

  it('leaves the pool of the terrain meshes room, from 300 m and 3 km over a country', async () => {
    const forms = await placed;
    const { at, radius } = forms.countries[0]!;
    const east = new Vec3d(0, 1, 0).cross(at).normalize();
    for (const [height, tilt] of [
      [300, 0.05],
      [3000, 0.5],
    ] as const) {
      const eye = at
        .clone()
        .scale(R + 60 + height)
        .addScaled(east, -radius);
      const forward = east.clone().scale(Math.cos(tilt)).addScaled(at, -Math.sin(tilt));
      const north = at.clone().cross(east);
      const view = {
        eye,
        forward,
        up: north.cross(forward).normalize().scale(1),
        fovY: 0.8,
        aspect: 16 / 9,
        viewportHeight: 1080,
        radius: R,
        exaggeration: 1,
        maxHeight: 500,
      };
      if (view.up.dot(at) < 0) view.up.scale(-1);
      const s = selectTiles(
        view,
        () => true,
        DEFAULT_LOD,
        () => null,
        (t) => forms.error(t),
      );
      const needed = s.draw.length + s.keep.length;
      console.log(`the cut from ${height} m: ${s.draw.length} drawn, ${needed} held`);
      expect(needed).toBeLessThan(GROUND_PROFILE.budgets.memory.terrainSlots / 2);
    }
  });

  it('is one shape from every tile it reaches, with the coarse surface under it', async () => {
    const forms = await placed;
    let most = 0;
    let over = -Infinity;
    let steep = 0;
    let checked = 0;
    for (const f of forms.forms) {
      const { u, v, jxx, jyy, reach } = f.shape;
      const key = { face: f.face, level: 6, x: Math.floor(u / 256), y: Math.floor(v / 256) };
      const own = forms.forTile(key)!;
      const next = forms.forTile({ ...key, x: key.x + 1 });
      for (let k = 0; k < 900; k++) {
        const a = k * 2.399963;
        const l = reach * Math.sqrt((k + 0.5) / 900);
        const x = u - key.x * 256 + (l * Math.cos(a)) / jxx;
        const y = v - key.y * 256 + (l * Math.sin(a)) / jyy;
        // Only where the forms' own tile has them all.
        if (x < 0 || y < 0 || x > 256 || y > 256) continue;
        checked++;
        const drawn = withForms(own, 60, x, y);
        over = Math.max(over, withCoarseForms(own, 60, x, y) - drawn);
        if (Math.abs(formsKeep(own, drawn, x, y) - 0.5) > 0.5) throw new Error('keep');
        const e = 0.02;
        steep = Math.max(steep, Math.abs(withForms(own, 60, x + e, y) - drawn) / (e * jxx));
      }
      // Along the edge the two tiles share.
      for (let y = 0; y <= 256; y += 0.25) {
        const a = withForms(own, 60, 256, y);
        const b = next ? withForms(next, 60, 0, y) : 60;
        most = Math.max(most, Math.abs(a - b));
      }
    }
    console.log(
      `${checked} points: coarse over drawn ${over.toFixed(2)} m, steepest ${steep.toFixed(1)}, edges ${most.toFixed(4)} m apart`,
    );
    expect(checked).toBeGreaterThan(1000);
    expect(over).toBeLessThan(0.5);
    expect(steep).toBeGreaterThan(3);
    expect(most).toBeLessThan(0.01);
  });

  it('gives a tile the forms that reach it, and no other tile any', async () => {
    const forms = await placed;
    const f = forms.forms[0]!;
    const key = {
      face: f.face,
      level: 6,
      x: Math.floor(f.shape.u / 256),
      y: Math.floor(f.shape.v / 256),
    };
    const w = forms.forTile(key)!;
    expect(w[0]).toBeGreaterThan(0);
    expect(forms.forTile({ ...key, face: 2 })).toBeNull();
    expect(forms.forTile({ ...key, x: (key.x + 20) % 64 })).toBeNull();
    // A part of a tile: the same height there from fewer forms.
    const x = f.shape.u - key.x * 256;
    const y = f.shape.v - key.y * 256;
    const part = formsWithin(w, x - 1, y - 1, x + 1, y + 1)!;
    expect(withForms(part, 60, x, y)).toBe(withForms(w, 60, x, y));
    expect(withForms(w, 60, x, y)).toBeGreaterThan(f.ground + 100);
    expect(forms.forms.length).toBeLessThanOrEqual(MESA_COUNTRY.forms * forms.countries.length);
  });
});
