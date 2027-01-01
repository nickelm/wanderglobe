/**
 * The figures of the animals beside the wolf (WP-3.22c): which file each has, fetched when the first of its
 * kind comes. Until then, and where a file does not come, the blocky wolf stands in.
 */
import { BEASTS } from '../../game/wolves';
import type { BeastId, Wolf } from '../../game/wolves';
import { ANIMAL_FILES } from './animalFiles';
import { BlockyWolf } from './blockyWolf';
import type { AnimalFile, WolfModel } from './gltfWolf';
import type { WolfHost } from './wolfHost';
import type { WolfView } from './wolfView';

type Animal = BeastId | 'varg';

/** Each one's file, its length from nose to tail (m), and when in its attack it strikes (s). */
export const FILES: Readonly<Record<BeastId, AnimalFile & { file: string }>> = {
  rav: { file: ANIMAL_FILES.rav, length: 1.2, snap: 0.55 },
  hind: { file: ANIMAL_FILES.hind, length: 1.9, snap: 0.4 },
  kronhjort: { file: ANIMAL_FILES.kronhjort, length: 2.2, snap: 0.4 },
  uroxe: { file: ANIMAL_FILES.tjur, length: 2.9, snap: 0.53 },
  backahast: { file: ANIMAL_FILES.hast, length: 2.5, snap: 0.5 },
};

/** What its figure is made by: it is scaled by its look's size once more. */
export const fileOf = (animal: BeastId): AnimalFile => {
  const { length, snap } = FILES[animal];
  return { length: length / BEASTS[animal].numbers.size, snap };
};

export class AnimalFigures {
  private readonly models = new Map<Animal, WolfModel>();
  private make: ((m: WolfModel) => WolfView) | null = null;

  constructor(
    private readonly host: Pick<WolfHost, 'setFactory'>,
    private readonly base: string,
  ) {}

  readonly figure = (w: Pick<Wolf, 'pack'>): WolfView => {
    const model = this.models.get(w.pack.beast ?? 'varg');
    return model && this.make ? this.make(model) : new BlockyWolf();
  };

  /** Fetches an animal's figure, and gives it to those that are there. */
  async load(animal: Animal): Promise<void> {
    try {
      const { GltfWolf, loadWolfModel, WOLF_MODEL_PATH } = await import('./gltfWolf');
      let model: WolfModel;
      if (animal === 'varg') model = await loadWolfModel(this.base + WOLF_MODEL_PATH);
      else {
        model = await loadWolfModel(this.base + FILES[animal].file, fileOf(animal));
      }
      this.make = (m) => new GltfWolf(m);
      this.models.set(animal, model);
      this.host.setFactory(this.figure, 'gltf');
    } catch (e) {
      console.warn(`No figure for ${animal}; it stays blocky:`, e);
    }
  }
}
