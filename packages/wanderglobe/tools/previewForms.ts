/**
 * The big forms of a tool's world (WP-2.155), as `openWorld` puts them on its graph and its tiles,
 * kept beside the worlds' own cache: a software GPU takes 20 s to place them. A file holds for a
 * generator, for the forms' tuning and for the settlements, which they keep clear of.
 * `BIG_FORMS=0` draws the ground without them, `KEEP=0` places them anew.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { hashString64 } from '../src/core/rng';
import { MESA_COUNTRY } from '../src/world/forms/bigForms';
import type { WorldForms } from '../src/world/forms/bigForms';
import { FORM_SHAPE } from '../src/world/forms/formShape';
import { bigFormsLine, placeWorldForms } from '../src/world/forms/worldForms';
import { formsOf } from '../src/world/open/storedParts';
import { GENERATOR_VERSION } from '../src/world/worldStore';

/** Places the forms, or takes them from an earlier run, and has the world's tiles carry them. */
export async function raiseForms(world: Parameters<typeof placeWorldForms>[0]): Promise<void> {
  if (process.env.BIG_FORMS === '0') return;
  const { graph, params, global, version, synth } = world;
  const made = [MESA_COUNTRY, FORM_SHAPE, global.n, version, [...graph.settlements.points]];
  const text = hashString64(JSON.stringify(made)).toString(16);
  const dir = join(tmpdir(), 'wanderglobe-tools-worlds');
  const file = join(dir, `forms-${String(params.seed)}-g${GENERATOR_VERSION}-${text}.v8`);
  if (process.env.KEEP !== '0' && existsSync(file))
    graph.forms = deserialize(readFileSync(file)) as WorldForms;
  await placeWorldForms(world);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, serialize(graph.forms));
  const forms = formsOf(graph.forms!);
  await synth.setForms(forms);
  console.log(bigFormsLine(forms));
}
