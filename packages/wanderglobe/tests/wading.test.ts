/** What a figure has under water: which figures it draws, and what their meshes share (`wading.ts`). */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { Vec3d } from '../src/core/vec3d';
import { EntityLayer } from '../src/render/world/entities';
import type { WaterPlace } from '../src/render/world/water/surface/waveLift';
import { SheetReader } from '../src/render/world/water/surface/waveLift';
import { ringStrength, WADE_RINGS, WadeRings } from '../src/render/world/water/surface/wadeRings';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { shownUnder, Wading, WADING } from '../src/render/world/water/surface/wading';
import { SAMPLE_RADIUS, samplePoint } from './helpers/channels';
import { at, buildOnCoast } from './waterSheets';

const R = 500_000;
const up = new Vec3d(0, 0, 1);
const ahead = new Vec3d(0, 1, 0);
const eye = new Vec3d(0, -5, R + 3);
const sea = (o: Partial<WaterPlace> = {}): WaterPlace => ({
  radius: R + 1,
  lift: 0,
  sea: 1,
  white: 0,
  turbidity: 0,
  ...o,
});

describe('a figure in the water', () => {
  const layer = new EntityLayer();
  const material = new MeshBasicNodeMaterial();
  material.colorNode = vec3(0.5, 0.3, 0.2);
  const body = new Mesh(new BoxGeometry(), material);
  const figure = new Group().add(body);
  const entity = layer.add(figure, { radius: 1 });
  const wading = new Wading();
  const twins = () => body.children as Mesh[];
  const draw = (height: number, place: WaterPlace | null) => {
    entity.place(new Vec3d(0, 0, R + height), up, ahead);
    wading.update(layer, eye, () => place);
  };

  it('is drawn a second time while its feet are under it, and at no other time', () => {
    draw(1.5, sea());
    expect(twins()).toHaveLength(0);
    draw(0.2, null);
    expect(twins()).toHaveLength(0);
    draw(0.2, sea());
    expect(wading.drawn).toBe(1);
    expect(twins()).toHaveLength(1);
    expect(twins()[0]!.visible).toBe(true);
    draw(1.5, sea());
    expect(twins()[0]!.visible).toBe(false);
    draw(0.2, sea());
    expect(twins()).toHaveLength(1);
  });

  it('is not drawn through rapids or mud, from afar, nor from under the water', () => {
    draw(0.2, sea({ white: 1 }));
    expect(wading.drawn).toBe(0);
    draw(0.2, sea({ radius: R + 4 }));
    expect(wading.drawn).toBe(0);
    entity.place(new Vec3d(0, WADING.range + 10, R), up, ahead);
    wading.update(layer, eye, () => sea());
    expect(wading.drawn).toBe(0);
  });

  it('shares its mesh and its marks, casts no second shadow and leaves its own draw alone', () => {
    draw(0.2, sea());
    const [twin] = twins();
    body.userData.dye = 7;
    expect(twin!.userData.dye).toBe(7);
    body.geometry = new BoxGeometry(2, 2, 2);
    draw(0.2, sea());
    expect(twin!.geometry).toBe(body.geometry);
    entity.refresh();
    expect(body.castShadow).toBe(true);
    expect(twin!.castShadow).toBe(false);
    expect(material.transparent).toBe(false);
    expect((twin!.material as MeshBasicNodeMaterial).transparent).toBe(true);
    wading.dispose();
    expect(twins()).toHaveLength(0);
  });

  it('shows less the deeper it stands, red first', () => {
    const [knee, chest] = [shownUnder(0.5, 0, 0.5), shownUnder(1.4, 0, 0.5)];
    expect(chest[1]).toBeLessThan(knee[1]);
    expect(knee[0]).toBeLessThan(knee[1]);
    expect(knee[1]).toBeGreaterThan(0.6);
    expect(shownUnder(1.4, 1, 0.5)[1]).toBeGreaterThan(chest[1]);
    // A meter down, in the sea as in a stream, half the green light is left and a little more.
    for (const salt of [0, 1]) {
      expect(shownUnder(1, salt, 0.5)[1]).toBeGreaterThan(0.48);
      expect(shownUnder(1, salt, 0.5)[1]).toBeLessThan(0.62);
    }
  });

  it('has rings round it: more while it moves, none from afar or in rough water', () => {
    expect(ringStrength(5, 0, 0)).toBeCloseTo(WADE_RINGS.still, 9);
    expect(ringStrength(5, 1.5, 0)).toBe(1);
    expect(ringStrength(45, 1.5, 0)).toBe(0);
    expect(ringStrength(5, 1.5, 1.2)).toBe(0);
    const rings = new WadeRings(new PlanetLighting(R));
    const feet = new Vec3d(0, 0, R);
    const key = {};
    const frame = (inWater: boolean) => {
      rings.begin();
      if (inWater) rings.place(key, { feet, up }, { radius: R + 1, lift: 0 }, eye, 3, 1 / 60);
      rings.end();
      return rings.group.children[0]!;
    };
    expect(frame(true).visible).toBe(true);
    // On the water, not at the feet.
    expect(rings.group.children[0]!.position.z).toBeCloseTo(-2, 0);
    expect(frame(false).visible).toBe(false);
    expect(frame(true).visible).toBe(true);
    expect(rings.group.children).toHaveLength(1);
    rings.dispose();
  });
});

describe('the drawn water at a place', () => {
  it('lies at the sheet’s own level, with the tide and the waves', () => {
    const k = at(6000, -2500, 12);
    const reader = new SheetReader(buildOnCoast(k, 4)!, 64);
    const d = samplePoint(6000, -2500);
    const moment = { clock: 12, tide: 0, wind: 14, waves: 1 };
    const flat = reader.placeAt(d, SAMPLE_RADIUS, { ...moment, waves: 0 }, 10)!;
    expect(flat.radius).toBeCloseTo(SAMPLE_RADIUS, 1);
    expect(flat.sea).toBeCloseTo(1, 3);
    const now = reader.placeAt(d, SAMPLE_RADIUS, moment, 10)!;
    expect(now.lift).toBeCloseTo(reader.liftAt(d, SAMPLE_RADIUS, moment, 10)!, 9);
    expect(now.radius - flat.radius).toBeCloseTo(now.lift, 6);
    const high = reader.placeAt(d, SAMPLE_RADIUS, { ...moment, waves: 0, tide: 1 }, 10)!;
    expect(high.radius - flat.radius).toBeGreaterThan(1);
  });
});
