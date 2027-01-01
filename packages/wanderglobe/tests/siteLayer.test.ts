/**
 * The layer that lays a host's sites (P-079): the nearest first, and before them one that somebody waits
 * for, such as the ruin an old road leads to (WP-3.8b).
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { SiteLayer } from '../src/render/world/sites/siteLayer';
import type { Site } from '../src/world/sites/site';
import { at, R } from './madeWorld';

const eye = at(0, 0).scale(R + 2);
const order: string[] = [];
/** A site `x` m off, which is refused where its key says so. */
const site = (key: string, x: number): Site => {
  const d = at(x, 0);
  return {
    key,
    at: [d.x, d.y, d.z],
    reach: 50,
    *lay() {
      order.push(key);
      yield;
      if (key.startsWith('no')) return 'no room';
      return { dir: [d.x, d.y, d.z], radius: 20, operators: [], stones: [] };
    },
  };
};
function layer() {
  order.length = 0;
  const terrain = {
    currentWorld: { radius: R, seed: 1, synth: { bigForms: null } },
    dataTile: () => ({}),
    requestDataTile: () => undefined,
    exaggerationUniform: { value: 1 },
  } as unknown as TerrainRenderer;
  const sites = new SiteLayer(terrain, new PlanetLighting(R));
  sites.setTowns([]);
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) sites.update(new Vec3d(eye.x, eye.y, eye.z), 2);
  };
  return { sites, frames };
}

describe("the layer of a host's sites", () => {
  it('lays the near ones in order, and leaves the far one', () => {
    const { sites, frames } = layer();
    sites.setSites([site('b', 4000), site('a', 1000), site('far', 100_000)]);
    frames(30);
    expect(order).toEqual(['a', 'b']);
    expect(sites.answer('far')).toBeNull();
  });

  it('lays one that is wanted before them, however far, and tells what became of it', async () => {
    const { sites, frames } = layer();
    sites.setSites([site('a', 1000), site('far', 100_000), site('no', 90_000)]);
    const [far, no] = [sites.want('far'), sites.want('no')];
    frames(30);
    expect(order).toEqual(['far', 'no', 'a']);
    expect(await far).toMatchObject({ radius: 20 });
    expect(await no).toBe('no room');
    // Known by now.
    expect(await sites.want('far')).toBe(sites.answer('far'));
  });

  it('answers with nothing for a site it has not, and where it goes or is switched off', async () => {
    const { sites, frames } = layer();
    sites.setSites([site('a', 1000)]);
    expect(await sites.want('other')).toBeNull();
    const gone = sites.want('a');
    sites.setTowns([]);
    expect(await gone).toBeNull();
    sites.setSites([site('a', 1000)]);
    sites.enabled = false;
    const off = sites.want('a');
    frames(1);
    expect(await off).toBeNull();
  });

  it('takes more sites beside those it has', () => {
    const { sites, frames } = layer();
    sites.setSites([site('a', 1000)]);
    frames(5);
    sites.addSites([site('b', 500)]);
    frames(5);
    expect(order).toEqual(['a', 'b']);
    expect(sites.stats).toMatchObject({ sites: 2, laid: 2 });
  });

  it("asks a host's field near the eye only, once each, and forgets what is far behind", () => {
    const { sites, frames } = layer();
    const all = [0, 1500, 3000, 9000].map((x) => site(`f${x}`, x));
    let asked = 0;
    sites.setSites([site('a', 5000)]);
    sites.setField({
      range: 2000,
      near: (d, range) => {
        asked++;
        return all.filter((s) => new Vec3d(...s.at).distanceTo(d) * R < range);
      },
    });
    frames(45);
    expect(order).toEqual(['f0', 'f1500', 'a']);
    expect(asked).toBeLessThan(5);
    expect(sites.stats.sites).toBe(3);
    // Past the third, and out of the first one's sight.
    eye.set(at(4500, 0).scale(R + 2).x, at(4500, 0).scale(R + 2).y, at(4500, 0).scale(R + 2).z);
    frames(45);
    expect(sites.answer('f0')).toBeNull();
    expect(sites.answer('f1500')).not.toBeNull();
    expect(sites.answer('a')).not.toBeNull();
    // Back again in one jump: it looks round in the same frame, and all is laid anew, the same.
    eye.set(at(0, 0).scale(R + 2).x, at(0, 0).scale(R + 2).y, at(0, 0).scale(R + 2).z);
    frames(1);
    expect(sites.stats.pending).toBeGreaterThan(0);
    frames(45);
    expect(order).toEqual(['f0', 'f1500', 'a', 'f3000', 'f0']);
    expect(sites.answer('f3000')).not.toBeNull();
    sites.setField(null);
    expect(sites.stats.sites).toBe(1);
  });

  it('lays first what a site must know the place of', () => {
    const { sites, frames } = layer();
    sites.setSites([site('ruin', 3000), site('other', 2000)]);
    const farm = { ...site('farm', 500), after: ['ruin', 'nobody'] };
    sites.setField({ range: 2000, near: () => [farm] });
    frames(30);
    expect(order).toEqual(['ruin', 'farm', 'other']);
  });
});
