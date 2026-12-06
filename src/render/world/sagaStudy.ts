/**
 * The painted saga's prototypes (WP-2.49, P-037, D-286): three of its largest unknowns built
 * small, behind switches and off by default, so their look and their cost can be judged on the
 * benchmark scene before the real packages (WP-2.52, WP-2.53, WP-2.58) build them.
 *
 * - `strokes`: oriented strokes on the meadow's cover (terrain/sagaStrokes.ts), a stand-in for
 *   WP-2.53's terrain brushwork.
 * - `air`: the deep air (atmosphere.ts, `deepAir`): an analytic exponential height fog pooling
 *   below the mean ground round the camera, tinted warm toward the sun and cool away, and the
 *   stronger aerial perspective of D-293 (a third of the in-scatter within the play field,
 *   rising to all of it by 10 km, the far planes shifted toward a blue-gray), a stand-in for
 *   WP-2.52.
 * - `glow`: the soft glow (post/postPipeline.ts, `glow`): a wide, warm bloom of the frame's
 *   light above a low knee, capped, a stand-in for WP-2.58.
 *
 * The strokes' and the air's shader code is built only when a switch asks for it before the
 * scene's materials are made (`sagaStudy.compiled`): without one, every shader is the one the
 * scene had before, so the default scene renders as before to the byte. The glow is a variant
 * of the post pipeline's final pass, built when it is first switched on.
 *
 * Switches: `?saga=strokes,air,glow` in the app; `TRY=sagaStrokes,sagaAir,sagaGlow` in both
 * benchmarks (`?benchTry=` in the browser) and in the render preview, whose `TREATMENTS=` also
 * takes `strokes`, `air`, `glow` and `saga` (all three).
 */

/** The prototypes, by their short names. */
export const SAGA_TRIALS = ['strokes', 'air', 'glow'] as const;
export type SagaTrial = (typeof SAGA_TRIALS)[number];

/** The benchmark trial of each prototype (`BENCH_TRIALS`). */
export const SAGA_TRIAL_NAMES: Record<SagaTrial, string> = {
  strokes: 'sagaStrokes',
  air: 'sagaAir',
  glow: 'sagaGlow',
};

/** Whether the strokes' and the air's shader code is built (set before the scene is made). */
export const sagaStudy = { compiled: false };

/**
 * Builds the prototypes' shader code with the scene if `list` (short names, benchmark trial
 * names or `saga` for all) asks for the strokes or the air. Call before the scene is made;
 * returns whether the code is built.
 */
export function enableSagaStudy(list: string | null | undefined): boolean {
  const names = (list ?? '').split(/[,+]/).map((n) => n.trim());
  if (names.some((n) => /^(saga|strokes|air|sagaStrokes|sagaAir)$/.test(n)))
    sagaStudy.compiled = true;
  return sagaStudy.compiled;
}

/** The benchmark trial names for a list of short names (`saga` for all three). */
export function sagaTrialNames(list: string | null | undefined): string[] {
  const out: string[] = [];
  for (const n of (list ?? '').split(/[,+]/).map((x) => x.trim())) {
    if (n === 'saga') out.push(...SAGA_TRIALS.map((t) => SAGA_TRIAL_NAMES[t]));
    else if ((SAGA_TRIALS as readonly string[]).includes(n))
      out.push(SAGA_TRIAL_NAMES[n as SagaTrial]);
    else if (n)
      throw new Error(`saga: unknown prototype "${n}"; known: ${SAGA_TRIALS.join(', ')}, saga`);
  }
  return [...new Set(out)];
}
