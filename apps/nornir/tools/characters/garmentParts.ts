/** Every garment of our own for one frame, in the specs' order, with what each covers (P-051). */
import { BODY_REGIONS } from '../../src/game/items';
import type { BodyRegion } from '../../src/game/items';
import type { TriangleTree } from './fitGeometry';
import { buildGarment } from './garmentBuild';
import type { Wearer } from './garmentBuild';
import { garmentProblems, readGarments } from './garmentSpec';
import type { GarmentSpec } from './garmentSpec';
import { coverage, coveredRegions } from './regions';
import type { MeshData } from './skinMesh';

export interface MadeGarment {
  spec: GarmentSpec;
  /** The spec's file in the repository. */
  file: string;
  levels: MeshData[];
  covers: BodyRegion[];
}

export async function makeGarments(
  wearer: Wearer & { worn: ReadonlyMap<string, MeshData> },
  only?: readonly string[],
): Promise<MadeGarment[]> {
  const { specs, files } = readGarments();
  const wrong = specs.flatMap(garmentProblems);
  if (wrong.length > 0) throw new Error(wrong.join('\n'));
  const worn = new Map(wearer.worn);
  const trees = new Map<string, TriangleTree>();
  const out: MadeGarment[] = [];
  for (const spec of specs) {
    const { levels } = await buildGarment(spec, { ...wearer, worn, trees });
    worn.set(spec.id, levels[0]);
    if (only && !only.includes(spec.id)) continue;
    const whole = coveredRegions(coverage(wearer.body, levels[0]));
    const covers = BODY_REGIONS.filter((r) => whole.includes(r) || spec.hides?.includes(r));
    out.push({ spec, file: files[spec.id], levels, covers });
  }
  return out;
}
