/**
 * One main-thread budget for everything the world view builds per frame
 * (D-094, WP-2.12a): terrain meshes, tree and cover placement, props,
 * buildings and settlement chunks share it, in place of a budget each that
 * knew nothing of the others (8 + 4 + 2 + 3 + 4 + 4 + 6 ms, each with at least
 * one item per frame, so a frame where all of them had work could spend far
 * more than a frame).
 *
 * A layer opens a lease when it starts building in a frame and asks
 * `lease.next()` before each item (a mesh, a placement step, a chunk); the
 * call charges the item before it to the frame and to the layer, and says
 * whether another may start. The rules:
 *
 * 1. **Budget.** An item starts only if the frame's spending plus the layer's
 *    expected cost of an item fits the budget. The expected cost is learned per
 *    layer (a moving average of its items), so an item that would overrun is
 *    not started rather than stopped after the fact.
 * 2. **Reserve.** Layers that were turned away in the last frame are
 *    contenders; while a contender has not yet run this frame, its share of
 *    the budget is held back for it, so the layers updated first (the terrain)
 *    cannot spend what the later ones need. The shares are the contenders'
 *    weights (`weights`, the profile's layer shares, WP-2.138; 1 each unless set)
 *    over their sum: equal shares when the weights are equal.
 * 3. **One guaranteed item.** When a layer has started nothing this frame and
 *    its next item does not fit, it may start that one anyway, once per frame
 *    across all layers, so a layer whose items are each longer than the budget
 *    still makes progress. The guarantee goes round the contenders in
 *    turn, so no layer starves; with no contenders it goes to the first layer
 *    that needs it, and once the layer whose turn it is has run without using
 *    it, to the next that asks.
 *
 * Pure TypeScript with an injectable clock, so the rules are unit-tested.
 */
import { GROUND_PROFILE } from '../../profiles/ground';

/** Per-layer accounting of the last frame, for the debug panel and the benchmark. */
export interface BuildLayerStats {
  /** Main-thread time charged to the layer's items this frame (ms). */
  spent: number;
  /** Items started this frame. */
  items: number;
  /** Whether the layer was turned away this frame (it had more to build). */
  denied: boolean;
  /** Expected cost of one item (ms), a moving average; 0 until the first is measured. */
  estimate: number;
  /** Items that started on the frame's guarantee, since the scheduler was made. */
  guaranteed: number;
}

/** Weight of the newest item in a layer's moving average. */
const ESTIMATE_WEIGHT = 0.25;

interface LayerState extends BuildLayerStats {
  /** Order of first appearance: the turn goes round in it. */
  order: number;
  /** The frame in which the layer last opened a lease, and whether it has closed it. */
  openedFrame: number;
  closed: boolean;
  /** Items measured since the scheduler was made. */
  measured: number;
}

export class BuildScheduler {
  /** The frame's main-thread budget for building, shared by every layer (ms). */
  budgetMs: number;
  /**
   * Layers whose items go before every other's, by lease name: they start as long as the budget is
   * not spent, whatever they cost and whoever waits (the ground round a walker while it is missing).
   */
  first: ReadonlySet<string> = new Set();
  /**
   * The layers' weights in the reserve (rule 2), by lease name; a layer not listed weighs 1
   * (WP-2.138: the profile's shares, `settings.layers`).
   */
  readonly weights = new Map<string, number>();
  private readonly layers = new Map<string, LayerState>();
  private frame = 0;
  private spent = 0;
  private guaranteeUsed = false;
  /** Layers turned away last frame, in turn order. */
  private contenders: string[] = [];
  /** The contender whose turn it is for the guarantee, or null. */
  private turn: string | null = null;
  private lastTurn: string | null = null;

  constructor(
    budgetMs = GROUND_PROFILE.budgets.buildBudgetMs,
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.budgetMs = budgetMs;
  }

  /** Starts a frame: call once before the layers update. */
  beginFrame(): void {
    const denied = [...this.layers.entries()]
      .filter(([, s]) => s.denied)
      .sort((a, b) => a[1].order - b[1].order)
      .map(([name]) => name);
    this.contenders = denied;
    // The turn moves to the contender after the last one that held it.
    if (denied.length === 0) {
      this.turn = null;
    } else {
      const last = this.lastTurn === null ? -1 : this.layers.get(this.lastTurn)!.order;
      this.turn = denied.find((n) => this.layers.get(n)!.order > last) ?? denied[0]!;
      this.lastTurn = this.turn;
    }
    this.frame++;
    this.spent = 0;
    this.guaranteeUsed = false;
    for (const s of this.layers.values()) {
      s.spent = 0;
      s.items = 0;
      s.denied = false;
      s.closed = false;
    }
  }

  /** Opens the layer's lease for this frame. */
  open(layer: string): BuildLease {
    let s = this.layers.get(layer);
    if (!s) {
      s = {
        order: this.layers.size,
        spent: 0,
        items: 0,
        denied: false,
        estimate: 0,
        guaranteed: 0,
        openedFrame: -1,
        closed: false,
        measured: 0,
      };
      this.layers.set(layer, s);
    }
    s.openedFrame = this.frame;
    s.closed = false;
    return new BuildLease(this, layer);
  }

  /** Time spent on items this frame (ms). */
  get spentMs(): number {
    return this.spent;
  }

  /** The layer whose turn it is for the guaranteed item this frame, if any. */
  get turnLayer(): string | null {
    return this.turn;
  }

  /** The layers' accounting this frame, in the order they first opened a lease. */
  stats(): { layer: string; stats: Readonly<BuildLayerStats> }[] {
    return [...this.layers.entries()]
      .sort((a, b) => a[1].order - b[1].order)
      .map(([layer, s]) => ({
        layer,
        stats: {
          spent: s.spent,
          items: s.items,
          denied: s.denied,
          estimate: s.estimate,
          guaranteed: s.guaranteed,
        },
      }));
  }

  /** @internal The clock, for leases. */
  now(): number {
    return this.clock();
  }

  /** @internal Charges an item of `ms` to the frame and the layer. */
  charge(layer: string, ms: number): void {
    const s = this.layers.get(layer)!;
    const t = Math.max(0, ms);
    this.spent += t;
    s.spent += t;
    s.estimate = s.measured === 0 ? t : s.estimate + ESTIMATE_WEIGHT * (t - s.estimate);
    s.measured++;
  }

  /** @internal Whether the layer may start another item now; counts it if so. */
  admit(layer: string): boolean {
    const s = this.layers.get(layer)!;
    // Held back for contenders that have not run yet this frame, each by its weight.
    let total = 0;
    for (const c of this.contenders) total += this.weightOf(c);
    const share = total > 0 ? this.budgetMs / total : 0;
    let reserve = 0;
    for (const c of this.contenders) {
      if (c === layer) continue;
      const cs = this.layers.get(c)!;
      if (cs.openedFrame !== this.frame) reserve += share * this.weightOf(c);
    }
    const fits =
      this.spent < this.budgetMs &&
      (this.first.has(layer) || this.spent + s.estimate <= this.budgetMs - reserve);
    if (fits) {
      s.items++;
      return true;
    }
    if (!this.guaranteeUsed && s.items === 0 && this.mayTakeGuarantee(layer)) {
      this.guaranteeUsed = true;
      s.guaranteed++;
      s.items++;
      return true;
    }
    s.denied = true;
    return false;
  }

  /** @internal Marks the layer's lease closed for this frame. */
  release(layer: string): void {
    this.layers.get(layer)!.closed = true;
  }

  private weightOf(layer: string): number {
    return this.weights.get(layer) ?? 1;
  }

  private mayTakeGuarantee(layer: string): boolean {
    if (this.turn === null || this.turn === layer) return true;
    // The turn's holder has run this frame without needing the guarantee.
    const holder = this.layers.get(this.turn)!;
    return holder.openedFrame === this.frame && holder.closed;
  }
}

/** One layer's building in one frame. */
export class BuildLease {
  private itemStart: number | null = null;
  private open = true;

  constructor(
    private readonly scheduler: BuildScheduler,
    readonly layer: string,
  ) {}

  /**
   * Before each item: charges the item before it, and says whether another may
   * start now. A layer that gets false stops building for this frame (it may
   * still do work that is not building, such as placing what it has).
   */
  next(): boolean {
    this.finishItem();
    if (!this.open) return false;
    if (!this.scheduler.admit(this.layer)) return false;
    this.itemStart = this.scheduler.now();
    return true;
  }

  /** Whether the frame's budget is spent, counting the open item so far (no new item is admitted). */
  over(): boolean {
    const running = this.itemStart === null ? 0 : this.scheduler.now() - this.itemStart;
    return this.scheduler.spentMs + running >= this.scheduler.budgetMs;
  }

  /** Time left in the frame's budget (ms), counting the open item so far; at least 0. */
  remaining(): number {
    const running = this.itemStart === null ? 0 : this.scheduler.now() - this.itemStart;
    return Math.max(0, this.scheduler.budgetMs - this.scheduler.spentMs - running);
  }

  /** Charges the open item and ends the lease for this frame. */
  close(): void {
    this.finishItem();
    if (this.open) this.scheduler.release(this.layer);
    this.open = false;
  }

  private finishItem(): void {
    if (this.itemStart === null) return;
    this.scheduler.charge(this.layer, this.scheduler.now() - this.itemStart);
    this.itemStart = null;
  }
}

/**
 * A layer's lease for this frame: from the world view's shared scheduler, or,
 * where the layer runs on its own (tests, tools), from a scheduler of its own
 * with the layer's own budget, started afresh every frame.
 */
export function layerLease(
  shared: BuildScheduler | null,
  own: BuildScheduler,
  budgetMs: number,
  layer: string,
): BuildLease {
  if (shared) return shared.open(layer);
  own.budgetMs = budgetMs;
  own.beginFrame();
  return own.open(layer);
}
