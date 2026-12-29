/**
 * The tile kernel's small waters (WGSL): what the records of `pools.ts` make of a sample. They come
 * after the rivers' carving and the marshes, since no site touches a valley (`poolSites.ts`).
 *
 * Every form is a function of `s`, the distance past the waterline (m, negative in the water),
 * which one to three lobes and a noise of position give its outline:
 *
 * - **Kettles**: within 160 m of the water the ground gives up its finest relief for the smooth
 *   ground it stands on (the global grid, the coarse detail and the hills), held between a shelf
 *   that rises gently from the shore, steeper farther out, and a low fill. The level is the lowest
 *   of that ground at the center and on six sides, less the record's drop, so banks are cut and
 *   next to nothing is filled.
 * - **Craters**: an inner wall, then a ring of tuff laid over the ground, thinning outward, or a
 *   cone's flank. Toward the outlet the rim is notched and a valley of an even fall runs out.
 * - **Hot springs**: an apron on the slope's own plane, and pools in it whose rims are flat, cut
 *   into the slope above and dammed below.
 *
 * The ground next to any pool stays above its water as far as one sample reaches (more on a
 * crater's walls, whose finest relief is rough), so no water ends on air.
 */
import { Biome, TileCover } from '../biomes';
import { POOL_RECORD, PoolKind, PR } from './poolSites';

const w = (k: number) => `segs[o + ${k}u]`;

/**
 * `anchor` is the kernel's smooth ground at a direction (`stampAnchor`), or null without kettles.
 * The functions read `segs`, `tile.pools` (the block's first word), `R` and `noise3`.
 */
export function poolsWgsl(anchor: string | null): string {
  return /* wgsl */ `
struct PoolsAt {
  h: f32,
  // The water's level, or NO_LAKE.
  level: f32,
  // Forest kept, and the cover painted (0 none).
  forest: f32,
  cover: u32,
};

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Distance (m) past the outline of up to three lobes at p, before its noise.
fn poolLobes(o: u32, p: vec2f, third: bool) -> f32 {
  let r = ${w(PR.r)};
  var s = length(p) - r;
  let r2 = ${w(PR.r2)};
  if (r2 > 0.0) { s = smin(s, length(p - vec2f(${w(PR.x2)}, ${w(PR.y2)})) - r2, 0.4 * r); }
  if (third) {
    let r3 = ${w(PR.r3)};
    if (r3 > 0.0) { s = smin(s, length(p - vec2f(${w(PR.x3)}, ${w(PR.y3)})) - r3, 0.4 * r); }
  }
  return s;
}

// The shores' noise at p meters from a record's center: about -1 to 1, wavelength 'size' m.
fn poolNoise(p: vec2f, size: f32, phase: f32) -> f32 {
  var n = vec2f(0.0);
  for (var k = 0; k < 2; k++) {
    n[k] = noise3(select(vec3f(p / size, phase), vec3f(p * 2.3 / size, phase + 31.7), k == 1), 512u);
  }
  return n.x + 0.5 * n.y;
}

// 'clearOf' is 0 in a valley and 1 away from it: the forms' outskirts leave the valleys be.
fn poolsAt(d: vec3f, hIn: f32, base: f32, smoothGround: f32, clearOf: f32, spacing: f32, tile: Tile) -> PoolsAt {
  var out = PoolsAt(hIn, NO_LAKE, 1.0, 0u);
  let count = u32(segs[tile.pools]);
  // The least height the rims round the pools ask for here, and whether a pool holds the sample.
  var low = -1e30;
  var inside = false;
  for (var i = 0u; i < count; i++) {
    let o = tile.pools + 1u + i * ${POOL_RECORD}u;
    let c = vec3f(${w(PR.x)}, ${w(PR.y)}, ${w(PR.z)});
    let v = (d - c) * R;
    let reach = ${w(PR.reach)};
    if (dot(v, v) >= reach * reach) { continue; }
    let e = normalize(cross(vec3f(0.0, 1.0, 0.0), c) + vec3f(1e-7, 0.0, 0.0));
    let n = cross(c, e);
    let p = vec2f(dot(v, e), dot(v, n));
    let far = length(v);
    let kind = u32(${w(PR.kind)});
    let phase = ${w(PR.phase)};
    // A dry sample next to the water: as far as the 2 x 2 samples a level is drawn between.
    let near = max(56.0, 1.45 * spacing);
    if (kind == ${PoolKind.SpringField}u) {
      // The apron: the slope's own plane, a hand higher in the middle, ragged at its edge.
      let q = vec2f(p.x * ${w(PR.dirX)} + p.y * ${w(PR.dirY)}, p.y * ${w(PR.dirX)} - p.x * ${w(PR.dirY)});
      let m = length(q / vec2f(${w(PR.length)}, ${w(PR.width)})) * (1.0 + 0.16 * poolNoise(p, 170.0, phase));
      let a = 1.0 - smoothstep(0.62, 1.15, m);
      // The slope settles to the plane from well outside it, so the apron lies in the land.
      let lie = 1.0 - smoothstep(0.0, 1.0, (m - 0.75) * min(${w(PR.length)}, ${w(PR.width)}) / 330.0);
      let edge = 1.0 - smoothstep(0.85 * reach, reach, far);
      let plane = ${w(PR.z0)} + ${w(PR.gx)} * p.x + ${w(PR.gy)} * p.y + 0.8 * (1.0 - min(m, 1.0));
      out.h = mix(out.h, plane, lie * edge * clearOf);
      // Pale sinter, white where the water runs and sandy at the edges; nothing grows on it.
      out.forest *= 1.0 - smoothstep(0.05, 0.35, a);
      let crust = a + 0.22 * poolNoise(p + vec2f(70.0, 20.0), 120.0, phase + 7.0);
      if (crust > 0.4) { out.cover = ${TileCover.Beach}u; }
      if (crust > 0.85) { out.cover = ${Biome.IceSheet}u; }
      continue;
    }
    if (kind == ${PoolKind.SpringPool}u) {
      let r = ${w(PR.r)};
      let level = ${w(PR.level)};
      let s = far - r + 0.12 * r * poolNoise(p, 1.6 * r, phase);
      if (s >= 130.0) { continue; }
      // A basin with a flat rim at one height, a bank above it and a terrace's front below.
      // The ground passes through the waterline at an even slope, so samples 48 m apart still draw
      // a round shore.
      let rim = level + max(0.014 * s * (1.0 - s / 18.0), -${w(PR.depth)});
      let bank = level + min(0.014 * s, 0.5) + 0.3 * max(s - 36.0, 0.0);
      let hold = 1.0 - smoothstep(70.0, 130.0, s);
      if (s < 0.0) {
        out.h = rim;
        out.level = level;
        out.cover = ${TileCover.Marsh}u;
        inside = true;
      } else {
        out.h = mix(out.h, min(out.h, bank), hold);
        low = max(low, level + 0.15 + min(0.014 * s, 0.35) - 0.3 * max(s - near, 0.0));
      }
      continue;
    }
    if (kind == ${PoolKind.Crater}u) {
      let level = ${w(PR.level)};
      let r = ${w(PR.r)};
      // Water two samples across fills; less, on a coarse tile, only hollows the ground.
      let res = smoothstep(0.0, 1.0, (2.0 * r / spacing - 1.0) / 0.8);
      if (res <= 0.0) { continue; }
      let turn = p / max(far, 1.0);
      let s = poolLobes(o, p, false)
        + r * (0.11 * noise3(vec3f(1.2 * turn, phase), 512u) + 0.05 * poolNoise(p, 150.0, phase));
      let gap = ${w(PR.gap)};
      let past = s - gap;
      // Ash mantles the older ground: its relief comes back past the crest.
      let calm = 1.0 - smoothstep(0.0, ${w(PR.apron)}, past - 20.0);
      let edge = 1.0 - smoothstep(reach - 60.0, reach, far);
      let ground = mix(out.h, base, calm * edge * clearOf);
      // The crest's height wanders along the rim.
      let rough = 1.0 + 0.55 * noise3(vec3f(1.7 * turn, phase + 11.0), 512u)
        + 0.2 * noise3(vec3f(4.1 * turn, phase + 23.0), 512u);
      let outward = vec2f(${w(PR.outX)}, ${w(PR.outY)});
      let a = dot(p, outward);
      let notched = dot(outward, outward) > 0.0 && a > 0.0;
      let b = abs(p.x * outward.y - p.y * outward.x + 34.0 * noise3(vec3f(a / 260.0, phase, 5.0), 512u)
        * smoothstep(0.0, 200.0, past));
      let mouth = select(0.0, 1.0 - smoothstep(40.0, 150.0, b), notched);
      var rise: f32;
      let top = ${w(PR.top)};
      let outer = ${w(PR.outer)};
      if (top > -1e8) {
        let crest = top - (1.0 - rough) * 0.35 * (top - level);
        // The flank eases toward its foot.
        let x = max(past, 0.0);
        let flank = crest - outer * x;
        rise = max(ground, flank) + 9.0 * exp(-abs(ground - flank) / 14.0) * smoothstep(0.0, 60.0, x);
      } else {
        rise = ground + ${w(PR.ring)} * rough * (1.0 - 0.8 * mouth)
          * (1.0 - smoothstep(0.0, 1.6 * ${w(PR.ring)} / outer, past));
      }
      let wall = level + ${w(PR.inner)} * s * (1.0 + 0.25 * noise3(vec3f(3.1 * turn, phase + 5.0), 512u));
      var g = smin(rise, wall, 7.0);
      if (notched) {
        // The outlet: a lip a little over the water, then a valley of an even fall.
        let floor = level + ${w(PR.outLip)} - ${w(PR.outGrade)} * max(s - max(${w(PR.outFlat)}, near), 0.0);
        g = min(g, max(floor + 0.45 * max(b - ${w(PR.outHalf)}, 0.0), floor));
      }
      let depth = ${w(PR.depth)};
      let pond = res >= 0.5;
      if (s < 0.0) {
        g = level - depth * (1.0 - exp(0.5 * s / depth));
        if (pond) {
          out.level = level;
          out.cover = ${TileCover.Marsh}u;
          out.forest = 0.0;
          inside = true;
        }
      } else {
        if (pond) { low = max(low, level + 1.5 - 0.5 * max(s - near, 0.0)); }
        // Young cinders and steep walls carry little.
        out.forest *= 1.0 - calm * select(0.25, 0.65, top > -1e8);
      }
      out.h = mix(out.h, g, select(res, 1.0, pond) * edge);
      continue;
    }
${
  anchor === null
    ? ''
    : `    // Kettles: ponds, dry hollows and bogs.
    let r = ${w(PR.r)};
    let res = smoothstep(0.0, 1.0, (2.0 * r / spacing - 1.0) / 0.5);
    if (res <= 0.0) { continue; }
    let s = poolLobes(o, p, true) + 0.17 * r * poolNoise(p, 1.5 * r + 60.0, phase);
    if (s >= 230.0) { continue; }
    let edge = 1.0 - smoothstep(140.0, 230.0, s);
    let spread = 1.2 * (reach - 230.0);
    // The center first, then six sides.
    var ground = 1e30;
    for (var k = -1; k < 6; k++) {
      let a = 0.0628 * phase + 1.0471976 * f32(k);
      let side = normalize(c + spread / R * (cos(a) * e + sin(a) * n));
      ground = min(ground, ${anchor}(select(side, c, k < 0)));
    }
    let level = ground - ${w(PR.level)};
    let depth = ${w(PR.depth)};
    let pond = res >= 0.5;
    if (s < 0.0) {
      var g = level - depth * (1.0 - exp((0.055 * s - 0.01) / depth));
      if (kind == ${PoolKind.DryHollow}u) {
        out.forest *= 0.7;
      } else if (kind == ${PoolKind.Bog}u) {
        // Peat up to the old level, with an eye of open water left in the larger ones.
        let eye = s + 0.55 * r + 16.0 * poolNoise(p, 90.0, phase + 3.0);
        g = level + clamp(0.03 * eye, -1.2, 0.35);
        out.forest *= 0.2;
        out.cover = ${TileCover.Marsh}u;
        if (pond && r > 60.0) { if (eye < 0.0) { out.level = level; } } else { g = max(g, level + 0.2); }
      } else if (pond) {
        out.level = level;
        out.cover = ${TileCover.Marsh}u;
        out.forest = 0.0;
      }
      out.h = mix(out.h, g, select(res, 1.0, pond));
      inside = inside || pond;
    } else {
      // The shelf: gentle at the shore, steeper out, and steeper on one side than the other.
      let side = ${w(PR.bank)} * (1.0 + 0.5 * noise3(vec3f(1.3 * p / max(far, 1.0), phase + 17.0), 512u));
      let shelf = level + 0.02 + side * (0.05 * s + 0.0012 * s * s);
      let own = mix(out.h, smoothGround, 1.0 - smoothstep(20.0, 170.0, s));
      out.h = mix(out.h, min(own, shelf), edge * select(res, 1.0, pond));
      if (pond && kind != ${PoolKind.DryHollow}u) {
        low = max(low, level + min(0.02 + 0.03 * s, 0.35) - 0.2 * max(s - near, 0.0));
        if (kind == ${PoolKind.Pond}u && s < 14.0) { out.cover = ${TileCover.Marsh}u; out.forest *= 0.4; }
      }
    }
`
}  }
  if (!inside) { out.h = max(out.h, low); }
  return out;
}
`;
}
