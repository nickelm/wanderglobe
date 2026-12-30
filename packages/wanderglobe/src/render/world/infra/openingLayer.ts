/**
 * The openings' throats near the camera (WP-2.35a, D-110): the sites' sleeves of dark rock
 * behind mouths in slopes and down shafts (`openingKit.ts`), built when they come within
 * `range`, each plugging its opening while drawn (`TerrainRenderer.setPlugged`); and the dark
 * recess each shows while the terrain keeps its opening closed because the drawn surface lies
 * off the true one by more than the collar (`syncRecesses`, after the terrain's update).
 *
 * The throat's rock takes the world's light fading with its depth in (as a bore's did at its
 * mouths before WP-2.36a, which lit the bores by their mouths alone) and a dim floor of light;
 * the throats wait for the natural caves (WP-2.37) to be lit as the bores are. Hidden above
 * `maxAltitude` and while the terrain is exaggerated.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  clamp,
  dot,
  exp,
  float,
  Fn,
  If,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  smoothstep,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { kitRock, MATERIAL_KIT_READY, TUNNEL_GROWTH } from '../../common/models/materialPaint';
import { pixelFootprint } from '../forest/forestPaint';
import { ROCK_LOOK } from '../ground/coverPaint';
import { Vec3d } from '../../../core/vec3d';
import type { OpeningSite } from '../../../world/edits/openings';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { buildRecess, buildThroat, RECESS_COLOR, THROAT_ROCK } from './openingKit';
import type { ThroatGeometry } from './openingKit';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { dropMesh } from '../../common/dropMesh';

type V3 = Node<'vec3'>;

/**
 * The throats' warm floor of light (linear, display units): WP-2.2e's tunnels' own, which the
 * tunnels lowered for their indoor exposure in WP-2.36a; the sample throats keep it until the
 * natural caves (WP-2.37) light them as the bores are.
 */
const THROAT_AMBIENT = [0.03, 0.024, 0.019] as const;

/**
 * The throat's rock on the painted kit (WP-2.82, D-384): its patterns this many times their
 * size, as the bore's (`tunnelLayer.ts`'s `BORE_ROCK_SCALE`), which a sleeve behind a mouth
 * matches.
 */
const THROAT_ROCK_SCALE = 2;

/** The world's light falls to 1/e this far (m) into a slope's throat, and down a shaft. */
const DAYLIGHT_FADE = { slope: 3.5, shaft: 6 } as const;

/** A mesh from a throat's or a recess's geometry. */
export function throatMesh(g: ThroatGeometry, material: MeshBasicNodeMaterial): Mesh {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(g.position, 3));
  geo.setAttribute('normal', new BufferAttribute(g.normal, 3));
  geo.setAttribute('depth', new BufferAttribute(g.depth, 1));
  const m = new Mesh(geo, material);
  m.frustumCulled = false;
  m.userData.origin = g.origin;
  return m;
}

/**
 * The dark recess's material: near black under the air's perspective (a closed entrance, P-025
 * §1), single-sided (facing out), shared with the tunnels' portals.
 */
export function recessMaterial(L: PlanetLighting): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: FrontSide });
  m.name = 'recess';
  const apIn = varyingProperty('vec3', 'vRecessInscatter');
  const apTr = varyingProperty('vec3', 'vRecessTransmittance');
  const local = attribute('position', 'vec3');
  m.positionNode = Fn(() => {
    const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(local, 1)).xyz as V3, 6);
    apIn.assign(ap.inscatter);
    apTr.assign(ap.transmittance);
    return local;
  })();
  m.colorNode = L.applyAerial(vec3(...RECESS_COLOR) as V3, apIn as V3, apTr as V3);
  return m;
}

/** A throat's rock: the world's light fading in over `fade` m, and the tunnels' floor of light. */
function throatMaterial(L: PlanetLighting, fade: number): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'throat';
  const apIn = varyingProperty('vec3', 'vThroatInscatter');
  const apTr = varyingProperty('vec3', 'vThroatTransmittance');
  const local = attribute('position', 'vec3');
  m.positionNode = Fn(() => {
    const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(local, 1)).xyz as V3, 6);
    apIn.assign(ap.inscatter);
    apTr.assign(ap.transmittance);
    return local;
  })();
  m.colorNode = Fn(() => {
    const n0 = normalize(attribute('normal', 'vec3'));
    const day = exp(max(attribute('depth', 'float'), 0).div(-fade));
    // The throat's rock on the painted kit (D-384): the kit's rock layer at the fragment's
    // place in the throat's own frame — grain and mottle over the flat color, the growth
    // only where the daylight reaches. Until the kit lands the flat rock stands (D-377).
    const albedo = vec3(...THROAT_ROCK).toVar();
    const growth = vec3(0).toVar();
    const grown = float(0).toVar();
    If(MATERIAL_KIT_READY.greaterThan(0.5), () => {
      const footprint = pixelFootprint(length(positionWorld)) as Node<'float'>;
      const k = kitRock(local, n0, footprint, float(THROAT_ROCK_SCALE));
      const mottle = k.mottle.mul(
        smoothstep(ROCK_LOOK.mottleFade[1], ROCK_LOOK.mottleFade[0], footprint),
      );
      albedo.mulAssign(
        vec3(1)
          .add(vec3(1.0, 0.85, 0.7).mul(mottle))
          .mul(k.value),
      );
      // The growth as the bore's (WP-2.54b's amounts, the throat's share of daylight for
      // the climate's wet), the moss without a facing to hold it on a sleeve's dark walls.
      const daylit = smoothstep(0.05, 0.6, day);
      const lichen = k.lichen.mul(daylit).mul(0.75);
      const moss = k.moss.mul(daylit).mul(0.3);
      grown.assign(max(lichen, moss).mul(TUNNEL_GROWTH));
      const [l0, l1, l2] = ROCK_LOOK.lichenColors;
      growth.assign(
        mix(
          mix(vec3(...l0), vec3(...l1), smoothstep(-0.05, 0.05, k.mottle)),
          vec3(...l2),
          smoothstep(0.1, 0.2, k.mottle),
        ),
      );
      growth.assign(
        mix(
          growth,
          vec3(...ROCK_LOOK.moss) as V3,
          clamp(moss.div(max(lichen.add(moss), 1e-4)), 0, 1),
        ),
      );
    });
    const rock = mix(albedo, growth as V3, grown) as V3;
    // Flat faces lit on the side the eye sees.
    const n = select(dot(n0, positionWorld).lessThan(0), n0, n0.negate()) as V3;
    const lit = L.shadeDiffuse(rock, n, positionWorld as V3)
      .mul(day)
      .add(rock.mul(vec3(...THROAT_AMBIENT)));
    return L.applyAerial(lit as V3, apIn as V3, apTr as V3);
  })();
  return m;
}

interface Built {
  throat: Mesh;
  recess: Mesh;
  triangles: number;
}

export class OpeningLayer {
  readonly group = new Group();
  enabled = true;
  /** Throats within this distance of the camera are built and drawn (m), as the bores (2.5 km). */
  range = GROUND_PROFILE.layers.tunnelInteriors.range[1];
  /** Above this height over the ground, none are drawn (m). */
  maxAltitude = GROUND_PROFILE.layers.tunnelInteriors.ceiling!;
  readonly stats = { sites: 0, drawn: 0, triangles: 0 };
  private sites: { site: OpeningSite; plug: number }[] = [];
  private radius = 1;
  private readonly built = new Map<number, Built>();
  private readonly drawn = new Set<number>();
  private readonly materials: Record<OpeningSite['kind'], MeshBasicNodeMaterial>;
  private readonly recess: MeshBasicNodeMaterial;

  constructor(
    private readonly terrain: TerrainRenderer | null,
    lighting: PlanetLighting,
  ) {
    this.materials = {
      slope: throatMaterial(lighting, DAYLIGHT_FADE.slope),
      shaft: throatMaterial(lighting, DAYLIGHT_FADE.shaft),
    };
    this.recess = recessMaterial(lighting);
  }

  /** The sites (an `InfraScene`'s `openingSites`), on a planet of radius R; none clears them. */
  setSites(sites: readonly { site: OpeningSite; plug: number }[], R: number): void {
    this.clear();
    this.sites = [...sites];
    this.radius = R;
    this.stats.sites = sites.length;
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number): void {
    this.drawn.clear();
    const show =
      this.enabled &&
      this.sites.length > 0 &&
      heightAboveGround < this.maxAltitude &&
      (this.terrain?.exaggerationUniform.value ?? 1) === 1;
    this.group.visible = show;
    let tris = 0;
    if (show) {
      const R = this.radius;
      for (const [k, { site, plug }] of this.sites.entries()) {
        const p = site.at.clone().scale(R + (site.kind === 'shaft' ? site.top : site.floor));
        const near = p.distanceTo(eye) < this.range;
        let b = this.built.get(k);
        if (!near) {
          if (b) b.throat.visible = b.recess.visible = false;
          continue;
        }
        if (!b) {
          const throat = throatMesh(buildThroat(site, R), this.materials[site.kind]);
          const recess = throatMesh(buildRecess(site, R), this.recess);
          this.group.add(throat, recess);
          b = { throat, recess, triangles: (throat.geometry.attributes.position!.count / 3) | 0 };
          this.built.set(k, b);
        }
        placeCameraRelative(b.throat, b.throat.userData.origin as Vec3d, eye);
        placeCameraRelative(b.recess, b.recess.userData.origin as Vec3d, eye);
        b.throat.visible = true;
        this.drawn.add(plug);
        tris += b.triangles;
      }
    }
    this.stats.drawn = this.drawn.size;
    this.stats.triangles = tris;
    this.terrain?.setPlugged('sites', new Set(this.drawn));
  }

  /** Shows each drawn site's recess while the terrain keeps its opening closed (after its update). */
  syncRecesses(): void {
    for (const [k, b] of this.built) {
      const plug = this.sites[k]!.plug;
      b.recess.visible = this.drawn.has(plug) && !(this.terrain?.plugOpen(plug) ?? false);
    }
  }

  clear(): void {
    for (const b of this.built.values()) {
      dropMesh(b.throat);
      dropMesh(b.recess);
    }
    this.built.clear();
    this.drawn.clear();
    this.terrain?.setPlugged('sites', new Set());
  }

  dispose(): void {
    this.clear();
    for (const m of Object.values(this.materials)) m.dispose();
    this.recess.dispose();
  }
}
