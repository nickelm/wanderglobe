/**
 * Adaptive render resolution. The terrain shader's cost grows
 * with the number of pixels, and a laptop at 4K with a device pixel ratio of
 * 1.5–2 shades three to four times the pixels of a 1080p screen. The
 * controller watches the frame time and scales the canvas's backing store
 * (relative to the device pixel ratio) so frames stay near the target.
 *
 * - Frame times are smoothed (exponential average). A single frame counts as
 *   at most HITCH targets: the first frame after a hidden tab or a stall of
 *   the page lasts seconds and says nothing about the resolution.
 * - One long frame (a tile build, a shader compile, a collected heap) says
 *   nothing about it either, and still lifts the average over the target for
 *   some ten frames. So the scale steps down only when SLOW_FRAMES of the last
 *   RECENT frames were slow. Where the display holds the frame time on the
 *   target, each such frame used to cost a step, which the probes won back
 *   only a minute later: the scale sank to its floor on a fast machine.
 * - A load can also come as one long frame in every six or twelve (a job spread
 *   over frames, a pass that runs every few): never SLOW_FRAMES slow ones in
 *   RECENT, and yet too long on average, for good. So the scale also steps down
 *   when the mean of the last WINDOW frames is over the target.
 * - Shading cost scales with the pixel count, the square of the scale, so a
 *   slow frame steps the scale by √(target / measured), at most 40% at once.
 * - **Every step down is a trial.** Whether fewer pixels shorten the frames is
 *   not known beforehand: the time may be in the page's thread (the scene's
 *   bookkeeping, tiles building, a heap collected over and over), and then a
 *   lower scale costs sharpness and buys nothing. The scale used to step down
 *   without asking, and on a machine whose page thread set the frame time it
 *   sank to its floor and stayed. So a step is kept only for what it gains. From
 *   scale a to scale b the pixels fall to (b/a)², and a frame bound by them gets
 *   shorter by 1 − (b/a)². The step is kept if the ordinary frame of the
 *   JUDGE_FRAMES frames after it (and after the SETTLE_FRAMES the resize costs:
 *   about a second in all) is shorter than the ordinary frame before it by SHARE
 *   of that, by GAIN at least, and by NOISE times what the ordinary frame varied
 *   by on its own before the step; otherwise it is taken back.
 * - SHARE is 0.35: a frame of which a good third is in the pixels passes. A
 *   half left machines above the target whose page thread and pixels add up,
 *   and asked a 60 Hz display for 25.5% where it shows a frame of four periods
 *   at three, a quarter shorter. Chance passes more often for it: in recorded
 *   runs of a machine bound by its page thread the frames after a slow spell
 *   were 18% shorter, with nothing changed, one time in ten to a hundred (the
 *   spell that set the step off was longer than most). So the first step is
 *   seen twice (below), which chance passed one time in sixty at most.
 * - The ordinary frame is the mean of the frames without their longest quarter
 *   (LONGEST). Not the mean of all: how many long frames fall among sixteen is
 *   chance. Not the median: a display shows whole refresh periods, and the
 *   median of frames that come at three and four periods moves by a whole
 *   period when a few of them change sides.
 * - The frames before a step are those since the scale last changed, the last
 *   BASE_FRAMES at most. A step waits until there are JUDGE_FRAMES of them: a
 *   step judged against three frames was kept or taken back by what those
 *   three happened to be. Only where every frame is over HEAVY targets, slow
 *   beyond doubt, it comes with the third.
 * - **Proof, then trust.** A step of 5% takes a tenth of the pixels away, and
 *   a third of that is less than the frames vary, and less than a refresh
 *   period: no measurement of sixteen frames shows it. So a controller that has
 *   no proof yet steps deep: it takes DEEP of the pixels away at once (the scale
 *   times 0.7), which a frame bound by pixels answers by a quarter at least, and
 *   is judged before anything else happens.
 *   - If the gain is there and the load asked for a smaller step, the scale
 *     goes back to where it was, and the frames there must be longer again by
 *     the same rule: then the pixels are proven to count, and the scale goes to
 *     where the load asks. If they are not longer, the gain was chance.
 *   - If the gain is there under a load that asked for the deep step or more
 *     (the frames over two targets), the step is kept at once.
 *   - If the frames are longer than before the step by GROWN, the load has
 *     grown, or had only begun when the step was taken (the frames before it
 *     were still the old ones): the trial says nothing. The scale goes back,
 *     and the next step is judged against the frames as they are now.
 *   - If nothing is gained, the step has failed. Only where the frames sat on
 *     twice the target, all of one length, the trial goes deeper once before
 *     (the scale times 0.7 again, judged over the whole way): a browser that
 *     caps the page at 30 frames a second shows a frame of 35 ms for as long
 *     as one of 60.
 * - With proof the scale steps as the load asks (the size above, a step every
 *   HOLD_DOWN_MS), and such steps are trials all the same. Under a heavy load
 *   (over SLOW targets) they follow each other as one descent: it goes on
 *   while the frames at each scale, as far as they are in, show what the last
 *   step gained, and is judged where it first rests for JUDGE_FRAMES frames. A
 *   descent that stops gaining goes back to the last scale that showed its
 *   gain. Under a light load a step is small, waits for what came before it to
 *   be judged and is judged alone: by the rule, or by its frames being back on
 *   target (at most ON_TARGET_SLOW of them slow), since a display that shows
 *   whole periods hides what a small step gains. After a step that gains
 *   nothing the proof is gone, and the next step is deep. The proof also goes
 *   with the load it was made under (`reset`, `set`); `reset` takes back a step
 *   that is not judged yet.
 * - A step for long frames that are few (the window's mean) is one step as the
 *   load asks, judged by the median of the window before and after it.
 * - After a step without proof that gains nothing, no step down is tried for
 *   PROBE_RETRY_MS, twice as long after each further one (up to
 *   PROBE_RETRY_MOST_MS). A machine bound by its page thread so pays a second
 *   at 70% of the scale after 1, 3, 7 and 15 minutes and then every ten, and is
 *   sharp between. Only another load is tried before its time: one whose
 *   shortest frames (the shortest quarter of the last JUDGE_FRAMES) are over
 *   TRIAL_AGAIN times the ordinary frame that step met, as when the view turns
 *   to something heavy on the GPU, or whose frames but the longest quarter are
 *   under TRIAL_LESS of it, as when loading ends and leaves the view's own
 *   cost. All of them, so that the frames the new step is judged against are
 *   that load's. A load that lasts as long a frame as the one before it cannot
 *   be told from it, and waits.
 * - Raising the scale needs a clear margin (frames under 70% of the target)
 *   and a longer wait than lowering it, so the scale does not oscillate.
 * - Each change resizes the framebuffers, so changes come at most every
 *   HOLD_DOWN_MS (or HOLD_UP_MS upward) and in steps of 5%.
 * - **Probes.** A display shows whole refresh periods: a frame that takes 20 ms
 *   is on screen for 33 ms at 60 Hz, and a browser that caps the page at 30
 *   frames per second (a laptop saving energy) shows every frame for 33 ms.
 *   The measured time then sits on the target whatever the margin, never under
 *   70% of it, and the scale would stay wherever a slow spell left it. So
 *   while the frame time is on target the controller tries one step up every
 *   PROBE_MS. A scale fails if a probe to it pushes the ordinary frame time
 *   (the median of PROBE_FRAMES frames, or PROBE_SLOW_FRAMES slow ones) over the
 *   target (it is taken back at once), or if the scale was slightly too much:
 *   it had to come down by a little (the smoothed frame time at most SLOW
 *   targets, or slow frames within PROBE_MS of the probe) and the lower scale
 *   then stood, as when a probe passed in the trough of a load that wanders. A
 *   slow spell, which costs far more and takes several steps, says nothing
 *   about the scale. A scale that failed is tried again after PROBE_RETRY_MS,
 *   twice as long after each further failure (up to PROBE_RETRY_MOST_MS), and
 *   each scale above it waits as long. So a machine that holds the target at
 *   one scale and not at the next pays for a failed probe (about a second of
 *   slower frames and two resizes) after 1, 3, 7 and 15 minutes and then every
 *   ten, and a wandering load is not chased. A failed scale is forgotten once
 *   it has held for the retry time, or once clear headroom has carried the
 *   scale well past it: the load has gone.
 * - Where the frames are over the target, a scale under the full one may be a
 *   loss with no gain: a spell that was in the pixels has passed and left the
 *   page thread's time behind. So the probes go on there too, where no step
 *   down would answer them: without proof, at the floor (after the retry time,
 *   if a descent with proof led there), or where the frames are within the
 *   tenth over the target that steps nothing down. Such a probe is judged by
 *   what it costs: it fails if the step back down would be kept by the rule
 *   above, and the scale counts as failed once that happened twice in a row
 *   (once is chance too often). Then the pixels count there, and a step down
 *   may show it before its time. A step up that a kept step down undoes has
 *   failed as well.
 */

export const RENDER_SCALES = ['auto', '100%', '75%', '50%', '35%'] as const;
export type RenderScaleSetting = (typeof RENDER_SCALES)[number];

const HOLD_DOWN_MS = 500;
const HOLD_UP_MS = 2000;
const SMOOTHING = 0.1;
/** Frames ignored after a change (the resize itself makes a slow frame). */
const SETTLE_FRAMES = 10;
/**
 * A frame longer than this many targets counts as this many. A machine that is
 * this slow on every frame still steps down by the most a step allows.
 */
const HITCH = 4;
/** The scale steps down only if this many of the last RECENT frames were over the target. */
const SLOW_FRAMES = 3;
const RECENT = 12;
/** Frames whose mean frame time also steps the scale down, when it is over the target. */
const WINDOW = 96;
/** A step down is kept only if it shortens the ordinary frame by this share at least. */
const GAIN = 0.03;
/**
 * And by this share of what the pixels alone would give, 1 − (b/a)² for a step from scale a
 * to scale b: a frame of which a good third of the time is in the pixels passes.
 */
const SHARE = 0.35;
/**
 * The share of the pixels a step takes away where nothing yet shows that pixels count: the
 * scale times √(1 − DEEP), 0.7. A frame bound by pixels then gets shorter by a half, and
 * SHARE of that, 18%, is less than one refresh period of five (120 Hz) or of four (60 Hz).
 */
const DEEP = 0.5;
/**
 * Frames after a step by which it is judged: half a second at the target, after the
 * SETTLE_FRAMES that the resize costs.
 */
const JUDGE_FRAMES = 16;
/**
 * Frames before a step that it is judged against: those since the last change, this many at
 * most and JUDGE_FRAMES at least (fewer only where every one is over HEAVY targets).
 */
const BASE_FRAMES = 32;
/** The share of a set of frames, the longest, left out of their ordinary frame. */
const LONGEST = 0.25;
/**
 * A gain also counts only if it is this many times what the ordinary frame of JUDGE_FRAMES
 * frames varies by on its own (its standard error, from the spread of the frames before).
 */
const NOISE = 2;
/**
 * Frames longer than before a deep step by this share: the load has grown, or the frames before
 * were not yet its own. The trial says nothing.
 */
const GROWN = 0.2;
/** A small step is also kept if at most this many of its JUDGE_FRAMES frames are slow. */
const ON_TARGET_SLOW = 1;
/**
 * After a step that gained nothing, a load whose shortest frames are over this many times the
 * ordinary frame that step met is tried at once: it is another load.
 */
const TRIAL_AGAIN = 1.3;
/** Or under this share of it, but for the longest of them: the load that step met has gone. */
const TRIAL_LESS = 0.85;
/**
 * Frames over this many targets are slow beyond doubt: a step down may then be judged against
 * the few frames there are, where it otherwise waits for JUDGE_FRAMES of them.
 */
const HEAVY = 2;
/** One step of the scale. */
const STEP = 0.05;
/** On target for this long (ms), the controller tries one step up. */
const PROBE_MS = 2000;
/** Wait before a scale that failed is tried again (ms): at first, and at most. */
const PROBE_RETRY_MS = 60_000;
const PROBE_RETRY_MOST_MS = 600_000;
/** A probe holds if the ordinary frame time (the median) stays under this share of the target. */
const ON_TARGET = 1.03;
/** Frames a probe is judged over: by their median, which a few long ones among them leave alone. */
const PROBE_FRAMES = 16;
/** A probe fails early at this many frames over SLOW targets. */
const PROBE_SLOW_FRAMES = 4;
/**
 * Frame time, in targets, up to which a scale is slightly too much. A step down from a
 * smoothed frame time under it marks the scale as failed; over it, something else is slow.
 */
const SLOW = 1.3;

/** A step down, or several, until judged. */
interface Trial {
  /** The scale to go back to, and the ordinary frame there before the first step (ms). */
  from: number;
  before: number;
  /**
   * What it is judged as: the step that must prove that pixels count, a descent with that
   * proof, one small step with it, or a step for long frames that are few.
   */
  kind: 'proof' | 'descent' | 'small' | 'few';
  /** The steps it has taken. */
  steps: number;
  /** The scale the load asked for with the first step. */
  ask: number;
  /** The scale that has failed if the step is kept, or null. */
  suspect: number | null;
  /**
   * A proof on its way back: the scale of its step and the ordinary frame there (ms), to be
   * compared with the frames at `from` once more.
   */
  low: number;
  after: number;
  /**
   * What its next frames are judged against: a scale and the ordinary frame there (ms). The
   * scale before the first step, then each scale at which the descent showed its gain on its
   * way.
   */
  ref: number;
  refFrame: number;
  /** The lowest scale at which it has shown its gain: where it goes back to. */
  good: number;
  /** Whether the frames before the first step were all of one length: a display's period. */
  flat: boolean;
  /** What the ordinary frame varied by on its own before the first step, as a share of it. */
  vary: number;
}

export class RenderScaleController {
  /** Current scale relative to the device pixel ratio. */
  scale = 1;
  private average = 0;
  private frames = 0;
  private changedAt = -Infinity;
  /** The last RECENT frames, one bit each, the newest lowest: set where the frame was slow. */
  private recent = 0;
  /** The last WINDOW frame times (ms), counted since the last change. */
  private readonly window = new Float64Array(WINDOW);
  /** Room to sort frame times in: nothing is allocated while frames are recorded. */
  private readonly sorted = new Float64Array(WINDOW);
  /** Whether a step has shown that fewer pixels shorten the frames here. */
  private proven = false;
  /** The step down, or the descent, that is not judged yet. */
  private trial: Trial | null = null;
  /**
   * After a step that shortened nothing: when the next may come, the wait after that one, and
   * the frame times (ms) that a load's shortest frames must be over, or its frames but the
   * longest under, to be tried before.
   */
  private trialAfter = -Infinity;
  private trialWaitMs = PROBE_RETRY_MS;
  private trialOver = Infinity;
  private trialUnder = 0;
  /**
   * The probe being judged: the scale before it, the frames since (how many, how many slow)
   * and, where the frames were over the target already, the ordinary frame before it (ms).
   */
  private probe: {
    from: number;
    count: number;
    slow: number;
    before: number | null;
    vary: number;
  } | null = null;
  /** The scale a probe from over the target found too much once: twice in a row, it has failed. */
  private doubted: number | null = null;
  /** The scale the last probe from over the target reached and kept. */
  private climbed: number | null = null;
  /** The scale a probe from on target left, while the scale it reached stands. */
  private passed: number | null = null;
  /** The scale a small step down has just left: it has failed if the lower one stands. */
  private suspect: number | null = null;
  /** The scale that last failed, and the scale from which probes wait for the retry time. */
  private failedAt = Infinity;
  private ceiling = Infinity;
  private retryMs = PROBE_RETRY_MS;
  /** Whether `reset` has changed the scale: the next `record` hands it out. */
  private pending = false;

  constructor(
    /** Frame time to hold (ms): 30 frames per second by default. */
    public targetMs = 1000 / 30,
    readonly minScale = 0.35,
    readonly maxScale = 1,
  ) {}

  /** Fixed scale from a GUI setting, or null for automatic. */
  static fixed(setting: RenderScaleSetting): number | null {
    return setting === 'auto' ? null : Number(setting.replace('%', '')) / 100;
  }

  /** Records a frame; returns the new scale when it changed, else null. */
  record(frameMs: number, nowMs: number): number | null {
    if (this.pending) {
      this.pending = false;
      this.restart(nowMs);
      return this.scale;
    }
    this.frames++;
    if (this.frames <= SETTLE_FRAMES) return null;
    const ms = Math.min(frameMs, HITCH * this.targetMs);
    this.average =
      this.frames === SETTLE_FRAMES + 1 ? ms : this.average + (ms - this.average) * SMOOTHING;
    this.recent = ((this.recent << 1) | (ms > this.targetMs * 1.1 ? 1 : 0)) & ((1 << RECENT) - 1);
    const counted = this.frames - SETTLE_FRAMES;
    this.window[(counted - 1) % WINDOW] = frameMs;
    const windowFull = counted >= WINDOW;
    const probe = this.probe;
    if (probe !== null) {
      probe.count++;
      if (ms > this.targetMs * SLOW) probe.slow++;
      const judged = probe.count >= PROBE_FRAMES;
      // From on target, a probe fails if it leaves the target. From over it, if the frames got
      // longer by what would keep the step back down.
      const failed =
        probe.before === null
          ? probe.slow >= PROBE_SLOW_FRAMES ||
            (judged && this.median(PROBE_FRAMES) > this.targetMs * ON_TARGET)
          : judged &&
            gains(this.ordinary(PROBE_FRAMES), probe.before, this.scale, probe.from, probe.vary);
      if (failed) {
        // Back to the scale that held. From on target this one waits; from over it, once it
        // has been too much twice in a row, and then pixels count here.
        if (probe.before === null) this.failed(this.scale);
        else if (this.doubted === this.scale) {
          this.failed(this.scale);
          this.doubted = null;
          // Pixels count here now: a step down may show it before its time.
          this.trialAfter = -Infinity;
        } else this.doubted = this.scale;
        this.probe = null;
        this.scale = probe.from;
        this.restart(nowMs);
        return this.scale;
      }
      if (!judged) return null;
      this.probe = null;
      if (probe.before !== null) {
        this.doubted = null;
        this.climbed = this.scale;
      } else this.passed = probe.from;
    }
    const since = nowMs - this.changedAt;
    let trial = this.trial;
    /** The trial's frames are in, and a first deep step has shown nothing: it may go on once. */
    let more = false;
    if (trial !== null && counted === (trial.kind === 'few' ? WINDOW : JUDGE_FRAMES)) {
      const result = this.judge(trial, nowMs);
      if (typeof result === 'number') return result;
      more = result === 'more';
      trial = this.trial;
    }
    if (this.suspect !== null && trial === null && since >= PROBE_MS) {
      // One small step down was enough: the scale above was slightly too much.
      this.failed(this.suspect);
      this.suspect = null;
    }
    let next = this.scale;
    let probing = false;
    let climbing = false;
    // What the step down answers: the smoothed frame time, or the mean of the window where
    // the long frames are too few among the last RECENT to count as a load.
    let load = this.average;
    let few = false;
    let down = false;
    /** The ordinary frame at this scale (ms), where a further step of a trial is judged from it. */
    let joined = 0;
    if (this.average > this.targetMs * 1.1 && since >= HOLD_DOWN_MS) {
      if (bitCount(this.recent) >= SLOW_FRAMES) {
        down = true;
      } else if (windowFull && trial === null) {
        const mean = this.mean(WINDOW);
        if (mean > this.targetMs * 1.1) {
          down = true;
          few = true;
          load = mean;
        }
      }
    }
    /** Slow frames right after a probe that passed: it may have passed between them. */
    const late = down && trial === null && !few && this.passed !== null && since < PROBE_MS;
    if (down && trial !== null) {
      // A descent goes on before it is judged only under a heavy load and while its frames so
      // far show what its last step gained. All else waits.
      if (more) {
        // The frames sat on one period of the display before the first deep step, which may
        // hide what it gained (two periods of a page capped at 30 frames a second stay two):
        // once deeper, judged over the whole way.
      } else if (
        (trial.kind === 'proof' || trial.kind === 'descent') &&
        trial.low === 0 &&
        load > this.targetMs * SLOW
      ) {
        joined = this.ordinary(Math.min(counted, JUDGE_FRAMES));
        if (!gains(trial.refFrame, joined, trial.ref, this.scale, trial.vary)) down = false;
      } else down = false;
    } else if (down) {
      // The frames a step is judged against: JUDGE_FRAMES at least, or slow beyond doubt.
      if (counted < JUDGE_FRAMES && this.shortest(counted, 0) <= this.targetMs * HEAVY)
        down = false;
      else if (!late && (few || !this.proven) && nowMs < this.trialAfter) {
        // A step gained nothing a while ago. Only another load is tried before its time: one
        // whose shortest frames are over `trialOver`, or whose frames but the longest are
        // under `trialUnder`, so that the frames the step is judged against are all that load's.
        if (
          counted < JUDGE_FRAMES ||
          (this.shortest(JUDGE_FRAMES, LONGEST) <= this.trialOver &&
            this.most(JUDGE_FRAMES) >= this.trialUnder)
        ) {
          down = false;
        }
      }
    }
    let ask = this.scale;
    if (down) {
      ask = this.quantized(this.scale * this.factor(load));
      // Without proof the first step is deep, and so is the one it goes on with. The step
      // that takes a probe back is the probe's own.
      const deep = trial === null ? !late && !few && !this.proven : more;
      next = late
        ? this.passed!
        : deep
          ? Math.min(ask, this.quantized(this.scale * Math.sqrt(1 - DEEP)))
          : ask;
      if (next === this.scale) down = false;
    }
    // No further step: the deep step that showed nothing has failed.
    if (more && !down) return this.fail(trial!, nowMs, trial!.after);
    if (down) {
      // The step is taken below.
    } else if (this.average < this.targetMs * 0.7 && since >= HOLD_UP_MS && trial === null) {
      next = this.quantized(this.scale * 1.1);
    } else if (this.scale < this.maxScale && trial === null) {
      // Not before a trial is judged: the probe would pass between two long frames.
      // Over the target, only where no step down helps (no proof), none is left (the floor) or
      // none is due (the frames are within the tenth that steps nothing down): else the two
      // would chase each other.
      climbing = this.average > this.targetMs * ON_TARGET;
      // A scale that failed waits its retry time, and so does the floor that a descent with
      // proof has just reached.
      const waits =
        this.scale + STEP >= this.ceiling - STEP / 2 ||
        (this.proven && this.average > this.targetMs * 1.1);
      const due = since >= (waits ? this.retryMs : PROBE_MS);
      if (
        due &&
        (!climbing ||
          (counted >= JUDGE_FRAMES &&
            (!this.proven || this.scale <= this.minScale || this.average <= this.targetMs * 1.1) &&
            // Not where the long frames are few: those answer to the window's mean.
            (this.slow(Math.min(counted, BASE_FRAMES)) * RECENT >=
              Math.min(counted, BASE_FRAMES) * SLOW_FRAMES ||
              this.ordinary(Math.min(counted, BASE_FRAMES)) > this.targetMs * ON_TARGET)))
      ) {
        next = this.quantized(this.scale + STEP);
        probing = true;
      }
    }
    if (next === this.scale) return null;
    const suspect = this.suspect;
    this.suspect = null;
    this.passed = null;
    if (probing) {
      // The scale that once failed has held for the retry time: the load has gone.
      if (this.scale >= this.ceiling - STEP / 2) this.forget();
      this.probe = {
        from: this.scale,
        count: 0,
        slow: 0,
        before: climbing ? this.ordinary(Math.min(counted, BASE_FRAMES)) : null,
        vary: climbing ? this.vary(Math.min(counted, BASE_FRAMES)) : 0,
      };
    } else if (down) {
      this.doubted = null;
      const light = load <= this.targetMs * SLOW;
      if (trial === null) {
        this.trial = {
          from: this.scale,
          before: few ? this.median(WINDOW) : this.ordinary(Math.min(counted, BASE_FRAMES)),
          kind: few ? 'few' : late ? 'small' : !this.proven ? 'proof' : light ? 'small' : 'descent',
          steps: 1,
          ask,
          // Down by a little: this scale has failed, if the lower one then stands. The first of
          // several steps down counts (a load that rises slowly), a slow spell's steps do not.
          suspect: light || late ? (suspect ?? this.scale) : null,
          low: 0,
          after: 0,
          ref: this.scale,
          refFrame: 0,
          good: this.scale,
          flat: !few && this.flat(Math.min(counted, BASE_FRAMES)),
          vary: few ? 0 : this.vary(Math.min(counted, BASE_FRAMES)),
        };
        this.trial.refFrame = this.trial.before;
      } else {
        trial.steps++;
        if (joined > 0) {
          // The descent has shown its gain so far: it goes back no further than here, and
          // its next frames are judged against those at this scale.
          trial.good = trial.ref = this.scale;
          trial.refFrame = joined;
        }
      }
    } else {
      this.doubted = null;
      if (next >= this.failedAt + 2 * STEP - STEP / 2) {
        // Clear headroom has carried the scale well past the one that failed: the load has gone.
        this.forget();
      } else if (next >= this.ceiling - STEP / 2) {
        // Clear headroom at a scale that once failed: the load is lighter for now. What lies
        // above still waits, or a load that comes and goes would be chased.
        this.ceiling = next + STEP;
      }
    }
    this.scale = next;
    this.restart(nowMs);
    return next;
  }

  /**
   * Judges a trial whose frames are in. Returns the scale if it changed;
   * 'more' if a first deep step showed nothing and may go on once; else null: the trial is
   * kept, or stays where it is.
   */
  private judge(trial: Trial, nowMs: number): number | 'more' | null {
    if (trial.kind === 'few') {
      // The ordinary frame of the window, its median, as before the step.
      this.trial = null;
      if (!gains(trial.before, this.median(WINDOW), trial.from, this.scale)) {
        this.refuse(nowMs, trial.before);
        return this.back(trial.from, nowMs);
      }
      this.trialWaitMs = PROBE_RETRY_MS;
      // The scale above was too much, as after any small step down that stands.
      if (trial.suspect !== null) this.failed(trial.suspect);
      this.climbed = null;
      return null;
    }
    const frame = this.ordinary(JUDGE_FRAMES);
    if (trial.low > 0) {
      // Back at the scale the proof left: its frames must be longer again than they were at
      // the lower one, by the same rule. Else the gain was chance, or the load has gone.
      this.trial = null;
      if (!gains(frame, trial.after, trial.from, trial.low, trial.vary)) {
        this.refuse(nowMs, Math.max(trial.before, frame));
        return null;
      }
      this.keep(trial);
      // Proven: to the scale the load asks for, within what was measured.
      const ask = Math.max(trial.low, this.quantized(this.scale * this.factor(this.average)));
      if (ask === this.scale) this.suspect = null;
      return ask === this.scale ? null : this.back(ask, nowMs);
    }
    const kept =
      gains(trial.refFrame, frame, trial.ref, this.scale, trial.vary) ||
      // A display that shows whole periods hides what a small step gains: it is kept if its
      // frames are back on the target.
      (trial.kind === 'small' &&
        (this.slow(JUDGE_FRAMES) <= ON_TARGET_SLOW ||
          (frame <= this.targetMs * ON_TARGET && trial.refFrame > this.targetMs * ON_TARGET)));
    if (kept) {
      if (trial.kind === 'proof' && trial.good === trial.from && trial.ask > this.scale) {
        // A deep step under a load that asked for less: its gain may be chance. Back, to
        // see the frames grow long again.
        trial.low = this.scale;
        trial.after = frame;
        return this.back(trial.from, nowMs, trial);
      }
      this.trial = null;
      this.keep(trial);
      return null;
    }
    if (trial.kind === 'proof' && trial.steps === 1 && frame > trial.before * (1 + GROWN)) {
      // Longer than before the step: the load has grown since, or had only begun when the
      // step was taken, and the frames before say nothing. Back, where the next step is
      // judged against the frames as they are now.
      return this.back(trial.from, nowMs);
    }
    if (
      trial.kind === 'proof' &&
      trial.steps === 1 &&
      trial.flat &&
      Math.abs(trial.before - 2 * this.targetMs) <= 2 * this.targetMs * GAIN
    ) {
      trial.after = frame;
      return 'more';
    }
    return this.fail(trial, nowMs, frame);
  }

  /**
   * Fewer pixels shortened nothing, the frames being `frame` ms: back to where the descent
   * last showed its gain, the whole way if it never did. A step without proof is not tried
   * again for a while, nor is one below the scale a descent stopped gaining at; after steps
   * with proof the proof has gone, and the next step is a deep one.
   */
  private fail(trial: Trial, nowMs: number, frame: number): number {
    if (trial.kind === 'proof' || trial.good < trial.from) this.refuse(nowMs, frame);
    this.proven = false;
    return this.back(trial.good, nowMs);
  }

  /** A step down has shown its gain: pixels count here. */
  private keep(trial: Trial): void {
    this.prove();
    this.suspect = trial.suspect;
    // A step up from over the target that a kept step down undoes: that scale has failed.
    if (this.climbed !== null && trial.from >= this.climbed - STEP / 2) this.failed(trial.from);
    this.climbed = null;
  }

  /** Goes to `scale` and restarts the measurement; `trial` stays open, if given. */
  private back(scale: number, nowMs: number, trial: Trial | null = null): number {
    this.trial = trial;
    this.passed = null;
    this.scale = scale;
    this.restart(nowMs);
    return scale;
  }

  /**
   * Sets the scale (e.g. a fixed GUI choice) and restarts the measurement. Another scale
   * than the controller's own also drops what the probes and the trials have learned.
   */
  set(scale: number, nowMs: number): void {
    const next = Math.min(this.maxScale, Math.max(this.minScale, scale));
    if (next !== this.scale) {
      this.probe = null;
      this.suspect = null;
      this.passed = null;
      this.trial = null;
      this.forget();
      this.unproven();
    }
    this.pending = false;
    this.scale = next;
    // The measurement starts over, and a probe under way is judged by the frames from here.
    if (this.probe !== null) {
      this.probe.count = 0;
      this.probe.slow = 0;
    }
    this.restart(nowMs);
  }

  /**
   * The load has changed (another view, other quality settings): restarts the measurement
   * and drops what the probes and the trials have learned, so the scale finds its place anew.
   * A step down that is not judged yet is taken back: the next `record` returns the scale
   * it left.
   */
  reset(nowMs: number): void {
    const from = this.trial?.from ?? this.scale;
    if (from !== this.scale) {
      this.scale = from;
      this.pending = true;
    }
    this.probe = null;
    this.suspect = null;
    this.passed = null;
    this.trial = null;
    this.forget();
    this.unproven();
    this.restart(nowMs);
  }

  /** `scale` was too much: it waits, longer each time it fails again. */
  private failed(scale: number): void {
    if (scale >= this.ceiling - STEP / 2) {
      this.retryMs = Math.min(PROBE_RETRY_MOST_MS, this.retryMs * 2);
    } else {
      this.failedAt = scale;
      this.ceiling = scale;
      this.retryMs = PROBE_RETRY_MS;
    }
  }

  private forget(): void {
    this.failedAt = Infinity;
    this.ceiling = Infinity;
    this.retryMs = PROBE_RETRY_MS;
    this.doubted = null;
    this.climbed = null;
  }

  /** Fewer pixels shorten the frames here: steps down are trusted, and none waits. */
  private prove(): void {
    this.proven = true;
    this.trialAfter = -Infinity;
    this.trialWaitMs = PROBE_RETRY_MS;
    this.trialOver = Infinity;
    this.trialUnder = 0;
  }

  /** Drops the proof that pixels count, and the wait after a step that gained nothing. */
  private unproven(): void {
    this.proven = false;
    this.trialAfter = -Infinity;
    this.trialWaitMs = PROBE_RETRY_MS;
    this.trialOver = Infinity;
    this.trialUnder = 0;
  }

  /**
   * A step gained nothing against frames of `before` ms: none is tried for a while, but under
   * another load. A step that was itself tried before its time leaves the loads tried since
   * the last wait all refused: a machine whose frames wander between two lengths is tried at
   * each of them once.
   */
  private refuse(nowMs: number, before: number): void {
    const early = nowMs < this.trialAfter;
    this.trialAfter = nowMs + this.trialWaitMs;
    this.trialWaitMs = Math.min(PROBE_RETRY_MOST_MS, this.trialWaitMs * 2);
    this.trialOver = Math.max(early ? this.trialOver : 0, before * TRIAL_AGAIN);
    this.trialUnder = Math.min(early ? this.trialUnder : Infinity, before * TRIAL_LESS);
  }

  /** The step that a frame time of `load` ms asks for, as a factor of the scale. */
  private factor(load: number): number {
    return Math.min(0.95, Math.max(0.6, Math.sqrt(this.targetMs / load)));
  }

  /** A scale on the steps and within the range. */
  private quantized(scale: number): number {
    const next = Math.min(this.maxScale, Math.max(this.minScale, Math.round(scale / STEP) * STEP));
    // Keep the steps exact (0.05 is no binary fraction).
    return Math.round(next * 100) / 100;
  }

  /** The last `n` frame times (ms) in `sorted`, ascending; `n` at most those counted, and WINDOW. */
  private sort(n: number): Float64Array {
    const counted = this.frames - SETTLE_FRAMES;
    const out = this.sorted;
    for (let i = 0; i < n; i++) {
      const ms = this.window[(counted - 1 - i + WINDOW * 2) % WINDOW]!;
      let j = i;
      for (; j > 0 && out[j - 1]! > ms; j--) out[j] = out[j - 1]!;
      out[j] = ms;
    }
    return out;
  }

  /** The mean of the last `n` frame times (ms), a hitch counted as HITCH targets. */
  private mean(n: number): number {
    const counted = this.frames - SETTLE_FRAMES;
    const cap = HITCH * this.targetMs;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += Math.min(cap, this.window[(counted - 1 - i + WINDOW * 2) % WINDOW]!);
    }
    return sum / n;
  }

  /** The median of the last `n` frame times (ms). */
  private median(n: number): number {
    const sorted = this.sort(n);
    const half = n >> 1;
    return n % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
  }

  /** The ordinary frame of the last `n` (ms): their mean without the longest quarter. */
  private ordinary(n: number): number {
    const sorted = this.sort(n);
    const kept = n - Math.floor(n * LONGEST);
    let sum = 0;
    for (let i = 0; i < kept; i++) sum += sorted[i]!;
    return sum / kept;
  }

  /**
   * What the ordinary frame of JUDGE_FRAMES frames varies by on its own, as a share of it:
   * the standard error of that mean, from the spread of the last `n` frames but for their
   * longest quarter.
   */
  private vary(n: number): number {
    const sorted = this.sort(n);
    const kept = n - Math.floor(n * LONGEST);
    let sum = 0;
    for (let i = 0; i < kept; i++) sum += sorted[i]!;
    const mean = sum / kept;
    let squares = 0;
    for (let i = 0; i < kept; i++) squares += (sorted[i]! - mean) ** 2;
    const judged = JUDGE_FRAMES - Math.floor(JUDGE_FRAMES * LONGEST);
    return Math.sqrt(squares / kept / judged) / mean;
  }

  /** The frame time (ms) that the last `n` frames stay within, but for their longest quarter. */
  private most(n: number): number {
    return this.sort(n)[n - Math.floor(n * LONGEST) - 1]!;
  }

  /** Whether the last `n` frames, but for their longest quarter, are of one length within GAIN. */
  private flat(n: number): boolean {
    const sorted = this.sort(n);
    const kept = n - Math.floor(n * LONGEST);
    return sorted[kept - 1]! <= sorted[0]! * (1 + GAIN);
  }

  /** The mean of the shortest of the last `n` frames (ms): `share` of them, one at least. */
  private shortest(n: number, share: number): number {
    const sorted = this.sort(n);
    const kept = Math.max(1, Math.floor(n * share));
    let sum = 0;
    for (let i = 0; i < kept; i++) sum += sorted[i]!;
    return sum / kept;
  }

  /** How many of the last `n` frames were slow. */
  private slow(n: number): number {
    const counted = this.frames - SETTLE_FRAMES;
    let slow = 0;
    for (let i = 0; i < n; i++) {
      if (this.window[(counted - 1 - i + WINDOW * 2) % WINDOW]! > this.targetMs * 1.1) slow++;
    }
    return slow;
  }

  private restart(nowMs: number): void {
    this.frames = 0;
    this.changedAt = nowMs;
    this.recent = 0;
  }
}

/**
 * Whether a step down from scale `from` to scale `to` is worth keeping: the ordinary frame
 * went from `before` to `after` (ms), shorter by SHARE of the pixels' share, and by GAIN.
 */
function gains(before: number, after: number, from: number, to: number, vary = 0): boolean {
  const pixels = 1 - (to / from) ** 2;
  return after <= before * (1 - Math.max(GAIN, SHARE * pixels, NOISE * vary));
}

/** The number of set bits in the low 16 bits of `x`. */
function bitCount(x: number): number {
  let n = 0;
  for (let v = x & 0xffff; v !== 0; v &= v - 1) n++;
  return n;
}
