/**
 * The kits' files as the settlements come and go (WP-2.305, D-1470): a settlement is drawn of its
 * own people's files alone, each fetched once, and a file that none has needed for a minute is
 * given back with what was made of it.
 */
import { expect, it } from 'vitest';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { GrownLayer } from '../src/render/world/city/grownLayer';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { SettlementFrame } from '../src/world/settlements/frame';
import { kitOf, packFiles, PACKS } from '../src/world/settlements/grown/packs';
import { stageStreet } from '../tools/grownKit.scene';
import { readKitFile } from '../tools/kitDisk';

const MINUTE = 60_000;

it('fetches what a settlement’s people need, once, and gives it back when they are gone', async () => {
  const layer = new GrownLayer(new PlanetLighting());
  const asked: string[] = [];
  layer.readKit = (file) => {
    asked.push(file);
    return Promise.resolve(readKitFile(file));
  };
  const frame = new SettlementFrame([0, 0, 1], PLANET_RADIUS);
  const eye = new Vec3d(0, -60, PLANET_RADIUS + 5);
  const use = (id: string) =>
    layer.useKit('medieval-north', kitOf(PACKS[id]!), packFiles(PACKS[id]!));
  const pools = () => {
    const names: string[] = [];
    layer.group.traverse((o) => void (o.name.startsWith('kit:') && names.push(o.name)));
    return names;
  };
  const settle = () => {
    for (let k = 0; k < 4000; k++) {
      layer.update(eye, 5);
      if (layer.stats.pending === 0) return;
    }
    throw new Error('the layer does not settle');
  };
  const drop = (at: number) => layer.dropIdleKits(performance.now() + at);

  layer.setPlan(0, frame, stageStreet('norse-longhouses'));
  await Promise.all([use('norse-longhouses'), use('norse-longhouses')]);
  expect(asked.sort()).toEqual(['medieval-north', 'medieval-north.norse']);
  settle();
  const norse = pools();
  // Every part that stands there is its own, and none a box.
  expect(norse.some((n) => n.endsWith(':1') || n.endsWith(':2'))).toBe(true);
  expect(norse.filter((n) => n.endsWith('medieval-north:0') && n.includes('door'))).toEqual([]);

  // An English place beside it needs one file more.
  layer.setPlan(1, frame, stageStreet('medieval-north'));
  await use('medieval-north');
  expect(asked).toEqual(['medieval-north', 'medieval-north.norse', 'medieval-north.english']);

  // Nothing goes while it is needed, nor at once when it is not.
  drop(10 * MINUTE);
  layer.removePlan(0);
  drop(11 * MINUTE);
  drop(11.5 * MINUTE);
  layer.setPlan(0, frame, stageStreet('norse-longhouses'));
  drop(13 * MINUTE);
  expect(asked).toHaveLength(3);
  layer.removePlan(0);
  drop(14 * MINUTE);
  drop(15.1 * MINUTE);
  // Who comes back to the Norse fetches their file again, and that alone.
  layer.setPlan(0, frame, stageStreet('norse-longhouses'));
  await Promise.resolve();
  expect(asked.slice(3)).toEqual(['medieval-north.norse']);

  // With every settlement gone the layer keeps nothing.
  layer.removePlan(0);
  layer.removePlan(1);
  await new Promise((done) => setTimeout(done));
  drop(20 * MINUTE);
  drop(21.1 * MINUTE);
  expect(layer.loadedKits).toEqual([]);
  expect(pools().filter((n) => n.includes('medieval-north:'))).toEqual([]);
}, 60_000);
