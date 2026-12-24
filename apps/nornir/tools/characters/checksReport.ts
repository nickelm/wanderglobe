/** The checks' report (P-051): `checks.md` from the JSON each part of the run left behind. */
import type { ClothesCheck } from './checksClothes';
import type { TextureCost, TimeCost, TriangleCost } from './checksCost';
import type { BlowSlide, ClipSlide, MoveSlide, SlopeSlide } from './checksFeet';
import type { SkeletonCheck } from './checksFiles';
import type { HeldDepth, HeldPair } from './checksHeld';
import type { ClipReport } from '../../src/game/animation';

export interface StateCheck {
  frame: string;
  roles: number;
  report: ClipReport;
}

export interface CostCheck {
  triangles: TriangleCost[];
  time: TimeCost;
  sizes: { all: number; characters: number; files: [string, number][] };
  textures: TextureCost;
}

export interface CheckResults {
  skeletons?: SkeletonCheck;
  feet?: {
    clips: ClipSlide[];
    moves: MoveSlide[];
    /** Left out by a report written before they were measured. */
    slopes?: SlopeSlide[];
    blows?: BlowSlide[];
  };
  held?: HeldDepth[];
  heldPairs?: HeldPair[];
  outfits?: ClothesCheck;
  pairs?: ClothesCheck;
  states?: StateCheck[];
  costs?: CostCheck;
}

const mm = (m: number) => (m * 1000).toFixed(0);
const cm2 = (m2: number) => (m2 * 1e4).toFixed(m2 < 1e-3 ? 1 : 0);
const mb = (b: number) => (b / 1e6).toFixed(2);
const row = (...cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const table = (head: string[], rows: (string | number)[][]) =>
  [row(...head), row(...head.map(() => '---')), ...rows.map((r) => row(...r))].join('\n');

function clothes(title: string, c: ClothesCheck, most: number): string {
  const mean = c.outfits.reduce((s, o) => s + o.mean, 0) / Math.max(1, c.outfits.length);
  const worst = [...c.outfits].sort((a, b) => b.mean - a.mean).slice(0, 8);
  return [
    `## ${title}`,
    `${c.outfits.length} outfits, ${c.poses} poses in ${c.seconds.toFixed(0)} s. In a mean pose ` +
      `${cm2(mean)} cm² of a figure shows through what lies over it.`,
    table(
      [
        'Inner',
        'Outer',
        'Region',
        'Seen, cm²',
        'All, cm²',
        'Deepest, mm',
        'Mean pose, cm²',
        'Clip',
        'On',
        'Worst outfit',
      ],
      c.spots
        .slice(0, most)
        .map((s) => [
          s.inner,
          s.outer,
          s.region,
          cm2(s.seen),
          cm2(s.area),
          mm(s.depth),
          cm2(s.mean),
          `${s.clip} ${s.time.toFixed(2)} s`,
          s.on,
          s.outfit,
        ]),
    ),
    'The outfits with the most of it in a mean pose:',
    table(
      ['Outfit', 'Mean, cm²', 'Worst, cm²', 'In'],
      worst.map((o) => [o.key, cm2(o.mean), cm2(o.worst), o.clip]),
    ),
  ].join('\n\n');
}

export function report(r: CheckResults): string {
  const out = [
    '# Character checks',
    'Written by `tools/characters/checks.preview.ts`. *Seen* is the area left after the material ' +
      'has drawn the outer piece nearer to the eye; *all* is the area that lies beneath the ' +
      'outer piece at all. Both are of the worst pose.',
  ];
  if (r.skeletons) {
    const { problems, read } = r.skeletons;
    out.push('## Skeletons', read.map((l) => `- ${l}`).join('\n'));
    out.push(
      problems.length
        ? problems.map((p) => `- **${p.file}**: ${p.what}`).join('\n')
        : 'All fit both rigs: the same bones in the same order and bind pose, weights whole, at most four.',
    );
  }
  if (r.feet) {
    out.push('## Feet', 'A standing foot in each clip at the clip’s own speed:');
    out.push(
      table(
        ['Clip', 'Frame', 'm/s', 'Slide a step, mm'],
        [...r.feet.clips]
          .sort((a, b) => b.slide - a.slide)
          .map((c) => [c.clip, c.frame, c.speed.toFixed(2), mm(c.slide)]),
      ),
      'Each people at the game’s speeds, with its feet held by the solver:',
      table(
        ['People', 'Move', 'm/s', 'Steps', 'Mean slide, mm', 'Worst, mm'],
        r.feet.moves.map((m) => [
          m.people,
          m.move,
          m.speed.toFixed(2),
          m.steps,
          mm(m.mean),
          mm(m.worst),
        ]),
      ),
    );
    if (r.feet.slopes)
      out.push(
        'The same on a slope, a run slowed uphill as the controller has it: the slide along the ' +
          'slope, and how deep a foot that swings goes under the ground:',
        table(
          ['People', 'Slope, °', 'Move', 'm/s', 'Steps', 'Mean slide, mm', 'Worst, mm', 'Sunk, mm'],
          r.feet.slopes.map((m) => [
            m.people,
            m.slope,
            m.move,
            m.speed.toFixed(2),
            m.steps,
            mm(m.mean),
            mm(m.worst),
            mm(m.sunk),
          ]),
        ),
      );
    if (r.feet.blows)
      out.push(
        'A blow with both hands, standing: the furthest a foot goes over the ground in one stay ' +
          'on it, from where it came down and all of its way:',
        table(
          ['People', 'Weapon', 'Blow', 'Clip', 'Furthest, mm', 'Way, mm', 'Foot', 'At, s'],
          r.feet.blows.map((b) => [
            b.people,
            b.weapon,
            b.blow,
            b.clip,
            mm(b.slide),
            mm(b.way),
            b.foot,
            b.at.toFixed(2),
          ]),
        ),
      );
  }
  if (r.held)
    out.push(
      '## What is held',
      'How deep the weapon goes into the bare body, over 2 cm, in the whole set of its class:',
      table(
        [
          'People',
          'Weapon',
          'Doing',
          'Deepest, mm',
          'By',
          'At, s',
          'Clip',
          'In legs and hips, mm',
          'Over 25 mm in them, s',
        ],
        r.held
          .filter((h) => h.depth > 0.02)
          .sort((a, b) => b.depth - a.depth)
          .map((h) => [
            `${h.people} ${h.frame}`,
            h.hand ? `${h.weapon}, ${h.hand}` : h.weapon,
            h.doing,
            mm(h.depth),
            h.bone,
            h.at.toFixed(2),
            h.clip,
            mm(h.legs ?? 0),
            (h.long ?? 0).toFixed(2),
          ]),
      ),
    );
  if (r.heldPairs)
    out.push(
      '## Two weapons in one pair of hands',
      'Where one touches the other or passes through it:',
      table(
        ['People', 'Weapons', 'Doing', 'Touch, s', 'At a stretch, s', 'From, s', 'Passes', 'At, s'],
        r.heldPairs
          .filter((p) => p.touch > 0 || p.passes > 0)
          .sort((a, b) => b.passes - a.passes || b.stretch - a.stretch)
          .map((p) => [
            `${p.people} ${p.frame}`,
            p.weapon,
            p.doing,
            p.touch.toFixed(2),
            p.stretch.toFixed(2),
            p.at.toFixed(2),
            `${p.passes}`,
            p.passes > 0 ? p.passed.toFixed(2) : '',
          ]),
      ),
    );
  if (r.outfits) out.push(clothes('Clipping, whole outfits', r.outfits, 20));
  if (r.pairs) out.push(clothes('Clipping, every two garments that touch', r.pairs, 20));
  if (r.states) {
    out.push('## Clips by state');
    for (const s of r.states) {
      const { missing, absent, fallenBack, unknown } = s.report;
      const list = (l: readonly string[]) => (l.length ? l.join(', ') : 'none');
      out.push(
        `**${s.frame}**, ${s.roles} roles.`,
        [
          `- Missing: ${list(missing)}`,
          `- Named and not in the file: ${list(unknown.map((u) => `${u.role} (${u.clip})`))}`,
          `- Another stands in: ${list(fallenBack.map((f) => `${f.role} by ${f.to}`))}`,
          `- Done without: ${list(absent)}`,
        ].join('\n'),
      );
    }
  }
  if (r.costs) {
    const { triangles, time, sizes, textures } = r.costs;
    const l = [0, 1, 2].map((i) => triangles.map((t) => t.triangles[i]).sort((a, b) => a - b));
    const most = [...triangles].sort((a, b) => b.triangles[0] - a.triangles[0])[0];
    out.push(
      '## Budgets',
      table(
        ['Level', 'Median triangles', 'Most'],
        l.map((v, i) => [i, v[v.length >> 1], v.at(-1)!]),
      ),
      [
        `- Heaviest: ${most.key}, ${most.pieces} pieces.`,
        `- ${time.figures} characters: ${time.draws} meshes, ${time.triangles} triangles at a square’s distances.`,
        `- CPU: ${time.each.toFixed(3)} ms a character in full detail; all ${time.figures} at a square’s distances ` +
          `${time.crowd.toFixed(2)} ms a frame, 95th percentile ${time.high.toFixed(2)} ms.`,
        `- Textures: one character wears up to ${textures.most} sets, all of these ${textures.all}; ` +
          `a set is ${mb(textures.full)} MB on the GPU, ${mb(textures.touch)} on a touch screen.`,
        `- Files: assets ${mb(sizes.all)} MB, characters ${mb(sizes.characters)} MB, fetched as they are needed.`,
      ].join('\n'),
      table(
        ['File', 'MB'],
        sizes.files.slice(0, 8).map(([f, b]) => [f, mb(b)]),
      ),
    );
  }
  return out.join('\n\n') + '\n';
}
