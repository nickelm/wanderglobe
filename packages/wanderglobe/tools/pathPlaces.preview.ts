/**
 * The paths' places (WP-2.6 part F): the footbridges and fords of a saved alignment record, as
 * the app's Places list holds them (`src/app/places.ts`), one line each — its `?goto=`, where it
 * is, its span and its view's pose — so a handover can pick a few to render and to name as
 * review places.
 *
 *   SEED=1983 LOAD=tools/out/wp26f/align-1983.v8 \
 *     npx vitest run --config vitest.tools.config.ts tools/pathPlaces.preview.ts
 *
 * Env: LOAD (a record saved by tools/alignment.preview.ts with PATHS=1 and SAVE=), SEED (for the
 * header only), MAX (lines per kind, default 40), EYES=1 (each place's view also as a review
 * place's `eye`, for src/data/reviewPlaces.json, D-643). Render one with tools/render.preview.ts:
 * VIEWS=places PLACES=footbridge:0,ford:3 ALIGNMENTS=<the same record>.
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { DEG } from '../src/core/units';
import { placeRegistry, placesOf } from '../src/app/places';
import type { Place } from '../src/app/places';
import type { Alignments } from '../src/world/networks/alignments';
import type { Vec3d } from '../src/core/vec3d';
import { eyeOf } from '../src/app/reviewPlaces';

const latLon = (d: Readonly<Vec3d>) =>
  `${((Math.asin(d.y) / DEG) as number).toFixed(4)}°, ${(Math.atan2(d.x, d.z) / DEG).toFixed(4)}°`;

it('lists the paths’ footbridges and fords', () => {
  const file = process.env.LOAD;
  if (!file) throw new Error('LOAD=<a record saved with PATHS=1> is required');
  const al = deserialize(readFileSync(file)) as Alignments;
  const places = placeRegistry({ radius: al.radius, alignments: al, graph: null });
  const max = Number(process.env.MAX ?? 40);
  console.log(`seed ${process.env.SEED ?? '?'}, ${file}`);
  for (const kind of ['footbridge', 'ford'] as const) {
    const list: Place[] = placesOf(places, kind);
    console.log(`${list.length} ${kind}s`);
    list.slice(0, max).forEach((p, n) => {
      console.log(
        `  ${kind}:${n}  at ${latLon(p.position)}  eye ${latLon(p.view.spot)}  heading ${(p.view.heading / DEG).toFixed(1)}°, pitch ${(p.view.pitch / DEG).toFixed(1)}°  — ${p.description}`,
      );
      if (process.env.EYES === '1')
        console.log(
          `    eye ${JSON.stringify(eyeOf(p.view.spot, p.view.heading, p.view.pitch, p.view.height))}`,
        );
    });
  }
});
