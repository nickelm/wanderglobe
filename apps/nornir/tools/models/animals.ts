/**
 * The other animals of the wolf's pack (WP-3.22c), packed as it is (`wolf.ts`). Their models as they came
 * are some 3 MB each and are not kept here; `assets/PROVENANCE.md` says where they are, and the digest of
 * each is below.
 */
import { join } from 'node:path';
import { readGlb, WOLF_KEPT } from './wolf';
import type { Gltf, Packing } from './wolf';

export const ANIMAL_ASSETS = join(import.meta.dirname, '../../assets/animals');

/** The clips the game plays of a hoofed animal, as the pack names them; the fox has the wolf's. */
const HOOFED = [
  'Attack_Headbutt',
  'Death',
  'Eating',
  'Gallop',
  'Idle',
  'Idle_2',
  'Idle_Headlow',
  'Idle_HitReact1',
  'Idle_HitReact2',
  'Walk',
];

export interface Animal extends Packing {
  /** The pack's file, and its digest. */
  file: string;
  sha256: string;
}

export const ANIMALS: Readonly<Record<string, Animal>> = {
  rav: {
    name: 'Fox',
    file: 'Fox.gltf',
    sha256: '2f36e3c9c75ecddda85c5f9944e98ee1e88e7c679a546534aff1cea8ecde64c7',
    length: 1.25,
    kept: WOLF_KEPT,
  },
  hind: {
    name: 'Deer',
    file: 'Deer.gltf',
    sha256: 'b8afd0647e7a74332ce802c8326dfefe1a2b76da67ab925a631aaddb5ae9bdd4',
    length: 1.9,
    kept: HOOFED,
  },
  kronhjort: {
    name: 'Stag',
    file: 'Stag.gltf',
    sha256: '170b964909d16d1ab4d428b1d714f25016913d32481acd9c3d62923192583be6',
    length: 2.2,
    kept: HOOFED,
  },
  tjur: {
    name: 'Bull',
    file: 'Bull.gltf',
    sha256: '535da2992eb125d517725159a2eddeb520b72595bcb3021985fc43d2c84bff76',
    length: 2.7,
    kept: HOOFED,
  },
  hast: {
    name: 'Horse',
    file: 'Horse.gltf',
    sha256: '3deb61550dff1d2786d04b6e8559d63ad3907d6ab606ba28ce0af074ed96341b',
    length: 2.5,
    kept: HOOFED,
  },
};

/** The pack's `.gltf`, its one buffer within it, or a GLB. */
export function readModel(file: Uint8Array): { json: Gltf; bin: Uint8Array } {
  if (file[0] !== 0x7b) return readGlb(file);
  const json = JSON.parse(new TextDecoder().decode(file)) as Gltf & { buffers: { uri: string }[] };
  const [{ uri }] = json.buffers;
  const bin = Uint8Array.from(Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64'));
  return { json, bin };
}
