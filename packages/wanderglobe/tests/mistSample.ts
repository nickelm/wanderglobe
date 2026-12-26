/** The sample’s fall (`helpers/channels.ts`) as the world's list of water places names it, and its view. */
import { Vec3d } from '../src/core/vec3d';
import type { WaterFeature } from '../src/world/water/features';
import { WaterIndex } from '../src/world/water/waterIndex';
import { sampleChannels, samplePoint, SAMPLE_RADIUS, SAMPLE_RIVERS } from './helpers/channels';

const river = SAMPLE_RIVERS.find((r) => r.fall !== undefined)!;
const s = river.fall! * river.step;
/** Meters east and north of the sample's origin, and the levels, at the lip and at the foot. */
export const LIP = { at: river.at(s), level: river.level(s) };
export const FOOT = { at: river.at(s + river.step), level: river.level(s + river.step) };
export const FLOOD = 60;

/** A direction and a height as a place (planet-centered, m). */
export const point = (x: number, y: number, h: number): Vec3d =>
  samplePoint(x, y).scale(SAMPLE_RADIUS + h);

export const sampleFall = (): WaterFeature => {
  const lip = samplePoint(...LIP.at);
  const flow = samplePoint(...FOOT.at)
    .sub(lip)
    .normalize();
  return {
    kind: 'waterfall',
    x: lip.x,
    y: lip.y,
    z: lip.z,
    height: LIP.level,
    river: 0,
    size: LIP.level - FOOT.level,
    width: river.width,
    flood: FLOOD,
    flow: [flow.x, flow.y, flow.z],
  };
};

/** A water index that holds the sample's channels and its places. */
export function sampleIndex(places: readonly WaterFeature[] = [sampleFall()]): WaterIndex {
  const { source } = sampleChannels();
  return Object.assign(Object.create(WaterIndex.prototype) as WaterIndex, {
    source: source.source,
    places,
  });
}
