/** Reading a record at a year: who held which region, how many people lived there, what stood. */
import type {
  ChangeLog,
  HistoryRecord,
  Realm,
  Settlement,
  SettlementSize,
  SettlementState,
} from './types';

/** Least people of a village, a town and a city (the engine's kinds, D-067). */
export function sizeOf(people: number): SettlementSize {
  return people >= 10_000
    ? 'city'
    : people >= 1_000
      ? 'town'
      : people >= 100
        ? 'village'
        : 'hamlet';
}

/** The last entry whose year is not after `year`, from a list in order of years. */
export function lastAt<T extends { year: number }>(
  list: readonly T[],
  year: number,
): T | undefined {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].year <= year) lo = mid + 1;
    else hi = mid;
  }
  return list[lo - 1];
}

/** One value per region at any year, from a change log, with keyframes so a jump back is quick. */
export class RegionMap {
  private readonly frames: Int16Array[] = [];
  /** First change after each keyframe. */
  private readonly starts: number[] = [];
  /** `frames[k]` holds the values after the first `starts[k]` changes. */
  private static readonly STEP = 512;

  constructor(
    private readonly log: ChangeLog,
    private readonly regions: number,
  ) {
    const now = new Int16Array(regions).fill(-1);
    for (let i = 0; i <= log.year.length; i++) {
      if (i % RegionMap.STEP === 0) {
        this.frames.push(now.slice());
        this.starts.push(i);
      }
      if (i < log.year.length) now[log.region[i]] = log.value[i];
    }
  }

  /** The values at the end of `year`; writes into `out` if given. */
  at(year: number, out = new Int16Array(this.regions)): Int16Array {
    const { year: years, region, value } = this.log;
    let lo = 0;
    let hi = years.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (years[mid] <= year) lo = mid + 1;
      else hi = mid;
    }
    const k = Math.floor(lo / RegionMap.STEP);
    out.set(this.frames[k]);
    for (let i = this.starts[k]; i < lo; i++) out[region[i]] = value[i];
    return out;
  }

  /** The changes of one region, oldest first. */
  changesOf(r: number): { year: number; value: number; event: number }[] {
    const out: { year: number; value: number; event: number }[] = [];
    const { year, region, value, event } = this.log;
    for (let i = 0; i < year.length; i++)
      if (region[i] === r) out.push({ year: year[i], value: value[i], event: event[i] });
    return out;
  }
}

export class Timeline {
  readonly regions: number;
  readonly owner: RegionMap;
  readonly culture: RegionMap;
  readonly faith: RegionMap;
  /** Those beneath the fields of others: who, whose, and of which faith. */
  readonly below: Readonly<Record<'owner' | 'culture' | 'faith', RegionMap>>;

  constructor(readonly record: HistoryRecord) {
    this.regions = record.regions.capacity.length;
    this.owner = new RegionMap(record.regions.owner, this.regions);
    this.culture = new RegionMap(record.regions.culture, this.regions);
    this.faith = new RegionMap(record.regions.faith, this.regions);
    const { owner, culture, faith } = record.regions.below;
    this.below = {
      owner: new RegionMap(owner, this.regions),
      culture: new RegionMap(culture, this.regions),
      faith: new RegionMap(faith, this.regions),
    };
  }

  /** Who lives beneath a region today, −1 in each for none. */
  beneath(region: number): Record<'owner' | 'culture' | 'faith', number> {
    const now = (map: RegionMap): number => map.changesOf(region).at(-1)?.value ?? -1;
    return {
      owner: now(this.below.owner),
      culture: now(this.below.culture),
      faith: now(this.below.faith),
    };
  }

  /** The two samples round a year and the share of the later one. */
  private between(year: number): [a: number, b: number, t: number] {
    const y = this.record.regions.sampleYears;
    let b = 0;
    while (b < y.length - 1 && y[b] < year) b++;
    const a = Math.max(0, b - 1);
    const t = b === a ? 0 : Math.min(1, Math.max(0, (year - y[a]) / (y[b] - y[a])));
    return [a, b, t];
  }

  people(year: number, out = new Float32Array(this.regions)): Float32Array {
    const [a, b, t] = this.between(year);
    const p = this.record.regions.people;
    const n = this.regions;
    for (let r = 0; r < n; r++) out[r] = p[a * n + r] * (1 - t) + p[b * n + r] * t;
    return out;
  }

  /** 0..1 per region. */
  corruption(year: number, out = new Float32Array(this.regions)): Float32Array {
    const [a, b, t] = this.between(year);
    const p = this.record.regions.corruption;
    const n = this.regions;
    for (let r = 0; r < n; r++) out[r] = (p[a * n + r] * (1 - t) + p[b * n + r] * t) / 255;
    return out;
  }
}

export const aliveAt = (x: { born: number; died: number }, year: number): boolean =>
  x.born <= year && (x.died < 0 || x.died > year);

export const settlementStateAt = (s: Settlement, year: number): SettlementState | undefined =>
  s.founded > year ? undefined : lastAt(s.states, year)?.state;

export function settlementPeopleAt(s: Settlement, year: number): number {
  return s.founded > year ? 0 : (lastAt(s.people, year)?.people ?? 0);
}

export function rulerAt(realm: Realm, year: number): number {
  for (let i = realm.rulers.length - 1; i >= 0; i--) {
    const r = realm.rulers[i];
    if (r.from <= year && (r.to < 0 || r.to >= year)) return r.person;
  }
  return -1;
}
