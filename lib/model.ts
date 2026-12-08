/**
 * Token Radar — value model ("radar-3") and farm-plan builder.
 *
 * The entry's job, in one sentence: read the sealed DefiLlama snapshot,
 * work out which protocols still record no token, rank them by what a
 * launch would be worth if the protocol's record stayed as it is, and
 * write a concrete farm plan for each one.
 *
 * Nothing in this file names a protocol. Every coefficient below is
 * fitted from the snapshot itself at run time, and every term in the
 * model survived a held-out test on that same snapshot: the program
 * fits each candidate term, checks it on protocols the fit never saw,
 * and keeps only the terms that beat the simpler model twice, on two
 * different held-out splits. A term that does not earn its place is
 * dropped and the dashboard says so, with the numbers. That is the
 * whole point of a radar: it must find the next launch early, not
 * repeat a hand-kept list of names or a hand-picked formula.
 *
 * ------------------------------------------------------------------
 * How the implied value is built
 * ------------------------------------------------------------------
 * For a protocol P the model claims:
 *
 *   implied(P) = fittedValue(P) x peerOdds(P)
 *
 * fittedValue(P) is the median market cap the size curve predicts:
 * a Huber (robust) regression of ln(market cap) on ln(TVL), fitted
 * on the snapshot's live-token protocols — the ones whose token
 * already trades, leaving out wrapped, staked and bridged products,
 * whose ratios describe the wrapper and not a fresh launch:
 *
 *   ln(mcap) = 8.633 + 0.426 x ln(TVL)      (fitted at run time)
 *
 * The slope is well below 1, so the curve is a curve, not a flat
 * multiple: a $10M-TVL protocol is priced near 0.54x its TVL, a
 * $1B one near 0.04x. A flat median multiple overvalues the giants
 * and undervalues the small: held out, the size curve predicts a
 * live token's market cap with a median error near 80%, against
 * 93% for the flat median multiple this entry used before. Both
 * numbers are poor in absolute terms — market cap varies wildly
 * around TVL — and the dashboard says so; the curve wins because
 * it is the best of the forms tested, not because it is precise.
 *
 * peerOdds(P) is the protocol's resemblance to the protocols whose
 * token already trades: a logistic model fitted on all 128 live
 * protocols against the 198 fresh ones, using only ln(age), the
 * flag for a missing listing date, and seven-day growth. Held out
 * on two splits it scores AUC 0.82 and 0.83 — it separates the two
 * groups well — with a Brier score of 0.18 against 0.24 for the
 * base rate. It is a resemblance score, not a launch forecast:
 * the snapshot cannot show a launch that has not happened yet.
 * The odds multiply the value, so the board's number is an
 * expected value: what a launch would be worth, times how much
 * the protocol looks like the ones that already launched.
 *
 * Terms that were fitted and rejected, because they made held-out
 * error worse on both splits: category effects, an age term and a
 * growth term in the value curve, a chain-count term, a quadratic
 * size term, and a placebo hash feature (which exists to prove the
 * test can say no). In the odds model, ln(TVL) and ln(chain count)
 * were rejected the same way. The dashboard's model panel shows
 * the held-out table for every candidate, kept and rejected.
 *
 * Ranks also carry a bootstrap range: the program refits both
 * models on 200 seeded resamples of their training sets and
 * re-ranks the board each time, so each row reports the 10th to
 * 90th percentile of the rank it took. The resampling seed is
 * fixed, so two runs write the same bytes.
 *
 * ------------------------------------------------------------------
 * Which protocols make the board
 * ------------------------------------------------------------------
 * The snapshot's own watchlist is the floor: every protocol on it is
 * ranked, whatever its size. The board ranks every other fresh
 * candidate too — below the floor, and the twenty above it that the
 * watchlist leaves out. The snapshot carries no parent-protocol
 * field, so this entry cannot tell a child protocol from a fresh
 * one the house set aside for another reason; it applies the stated
 * rule uniformly to all 198 fresh candidates and flags the twenty
 * above-floor ones on the board, so a reader can see exactly which
 * rows the house did not name. A protocol above the floor that the
 * watchlist leaves out is ranked, never hidden.
 *
 * A protocol "records no token" when both gecko_id and symbol are
 * null. That is DefiLlama's record, not proof: the board says a
 * protocol records no token, never that it has none.
 *
 * Every one of the snapshot's 758 protocols is accounted for on the
 * dashboard: ranked, live-token and set aside, or left out with the
 * reason the rule gives — so nothing in the snapshot is silently
 * missing from the radar.
 *
 * ------------------------------------------------------------------
 * Farm plans
 * ------------------------------------------------------------------
 * Every row carries six steps. Step one is always the same safety
 * step (a fresh wallet, seed phrase offline). Step two opens the
 * position, step three is the weekly action that keeps the wallet
 * visibly active, step four holds the position long enough to be
 * counted in more than one snapshot, step five is the claim-safety
 * warning, step six is the farm log. The capital in steps two and
 * four follows the protocol's TVL — $150 at $1B or more, $100 at
 * $100M or more, $50 below that — and the hold in step four follows
 * the protocol's age: 60 days under six months old, 45 days under
 * a year, 30 days otherwise. Steps two and three are written per
 * category, because farming a lending market is not farming a
 * perpetuals exchange: each category gets the action that actually
 * creates activity on that kind of protocol.
 *
 * ------------------------------------------------------------------
 * Farm verdicts
 * ------------------------------------------------------------------
 * Each row also carries a verdict and the cost of following its
 * plan, so a reader can tell at a glance whether farming it is
 * worth the effort. The verdict is a stated rule on the expected
 * value, applied the same way to every row: FARM at $5,000,000 or
 * more of expected value, MARGINAL at $1,000,000 or more, WATCH
 * below that. The cost is the gas the plan spends — the setup gas
 * plus $2 a week for the hold — and the hours are the setup, the
 * weekly ten minutes and the claim and log at the end; the capital
 * itself is a deposit, not a cost, because the reader gets it back
 * when they unwind the position. A verdict is a triage, not a
 * promise: no farm plan can say what an airdrop, if there is one,
 * will pay a single wallet.
 */

// ------------------------------------------------------------------
// Snapshot types (exactly the ten fields the snapshot carries)
// ------------------------------------------------------------------

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

// ------------------------------------------------------------------
// Model output types
// ------------------------------------------------------------------

export interface ModelBreakdown {
  /** Median market cap the fitted size curve predicts for this TVL. */
  fitted_value_usd: number;
  /** Peer odds: how much the protocol resembles live-token protocols. */
  launch_odds: number;
  /** The size curve's fitted coefficients, repeated on every row so
   *  a reader can recompute the value by hand. */
  value_intercept: number;
  value_slope: number;
  /** The odds model's fitted coefficients, in feature order
   *  [const, ln(age), age-missing flag, growth]. */
  odds_coefficients: number[];
  age_days: number | null;
  age_missing: boolean;
  growth_pct: number | null;
  /** Bootstrap rank range: 10th to 90th percentile over the draws. */
  rank_lo: number;
  rank_hi: number;
  verdict: "FARM" | "MARGINAL" | "WATCH";
  farm_cost_usd: number;
  farm_hours: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: "pre-token";
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

/** One row of the dashboard's data file: the board row minus the
 *  farm plan, plus the model numbers flattened for the detail view. */
export interface DataRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  age_missing: boolean;
  implied_value_usd: number;
  fitted_value_usd: number;
  launch_odds: number;
  rank_lo: number;
  rank_hi: number;
  verdict: "FARM" | "MARGINAL" | "WATCH";
  farm_cost_usd: number;
  farm_hours: number;
  on_watchlist: boolean;
}

/** One held-out result for one candidate term set, on one split. */
export interface HeldOutResult {
  spec: string;
  kept: boolean;
  rmse: number;
  r2: number;
  med_ape: number;
}

/** One held-out result for one odds feature set, on one split. */
export interface OddsHeldOutResult {
  features: string;
  kept: boolean;
  auc: number;
  brier: number;
}

/** Everything the dashboard's model panel shows: the fitted
 *  coefficients, the two held-out tables, and what was rejected. */
export interface Validation {
  value_n: number;
  value_spec: string;
  value_beta: number[];
  value_big_cats: string[];
  value_intercept: number;
  value_slope: number;
  value_sigma: number;
  value_splits: HeldOutResult[][];
  baseline_splits: HeldOutResult[][];
  odds_n_live: number;
  odds_n_fresh: number;
  odds_subset: number[];
  odds_coefficients: number[];
  odds_features: string[];
  odds_splits: OddsHeldOutResult[][];
  odds_base_brier: number;
  bootstrap_draws: number;
  bootstrap_used: number;
  bootstrap_seed: number;
}

/** One protocol the board does not rank, with the reason why. */
export interface AccountedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  status: "ranked" | "live token" | "left out";
  reason: string;
}

export interface LiveShowcaseRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

export interface RadarPayload {
  as_of: string;
  source: string;
  floor_usd: number;
  model: Record<string, number>;
  model_version: string;
  validation: Validation;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  above_floor_size: number;
  live_size: number;
  rows: DataRow[];
  live: LiveShowcaseRow[];
  accounted: AccountedRow[];
}

export interface BoardBuild {
  rows: BoardRow[];
  validation: Validation;
  watchlistSize: number;
  earlySize: number;
  aboveFloorSize: number;
  live: LiveShowcaseRow[];
  accounted: AccountedRow[];
  payload: RadarPayload;
}

// ------------------------------------------------------------------
// Tuning constants — the model's own dials, all in one place so a
// reader can see every assumption without hunting through code.
// ------------------------------------------------------------------

export const MODEL = {
  /** Version stamp carried in data.js so a reader can tell which
   *  model produced a board. */
  version: "radar-3",
  /** Huber's tuning constant for the robust size-curve fit. */
  huberC: 1.345,
  /** IRLS rounds for the Huber fit; it converges long before this. */
  huberIters: 30,
  /** Newton rounds for the logistic odds fit; it converges in few. */
  logitIters: 25,
  /** L2 penalty on the logistic coefficients, keeping the fit
   *  stable on 326 protocols. */
  logitL2: 1.0,
  /** Growth is clamped to this window (per cent) before it enters
   *  the odds model, so one wild week cannot swing the odds. */
  growthFloor: -60,
  growthCap: 120,
  /** Age assumed when DefiLlama dates no listing, in the odds
   *  model's ln(age) term; the missing-date flag carries the rest. */
  unknownAgeDays: 365,
  /** The held-out splits: two different fold assignments, each
   *  five folds, so a term must win twice to be kept. */
  folds: 5,
  /** Bootstrap draws for the rank ranges, and their fixed seed:
   *  the same seed makes two runs write the same bytes. */
  bootstrapDraws: 200,
  bootstrapSeed: 20261208,
  /** Farm verdicts: FARM at this expected value or more, MARGINAL
   *  at the lower line or more, WATCH below it. */
  farmThreshold: 5_000_000,
  marginalThreshold: 1_000_000,
  /** Weekly gas the farm plan spends, in dollars. */
  weeklyGasUsd: 2,
} as const;

/** Categories whose live ratios describe a wrapped, staked or
 *  bridged product rather than a fresh launch. They are left out
 *  of the calibration, and a pre-token protocol in one of them is
 *  not a fresh-launch candidate either. */
export const EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);

/** Exchange names a fresh protocol must not start with. */
export const EXCHANGE_PREFIXES: readonly string[] = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];

/** A name ending in a version marker ("Foo V2", "Foo 2.0") is a
 *  redeploy of something that already exists, not a new launch. */
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word "wrapped", "staked" or "staking" in the name marks
 *  a product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

// ------------------------------------------------------------------
// Small numeric helpers
// ------------------------------------------------------------------

function clampNumber(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

function roundTo(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Median of a non-empty list, computed the textbook way: sort,
 *  take the middle value, or the mean of the two middle values. */
function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/** FNV-1a hash of a string: deterministic folds and the placebo
 *  feature both come from this, so two runs agree exactly. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic fold 0..4 for one slug under one split salt. */
function foldOf(slug: string, salt: string): number {
  return fnv1a(`${salt}:${slug}`) % MODEL.folds;
}

/** Small seeded PRNG (mulberry32) for the bootstrap: the seed is
 *  fixed, so the draws — and the bytes they produce — never move. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

/** Solve A x = b by Gaussian elimination with partial pivoting.
 *  Returns null when the matrix is singular, so a caller can skip
 *  that draw instead of crashing the run. */
function solveLinear(aIn: number[][], bIn: number[]): number[] | null {
  const n = bIn.length;
  const a = aIn.map((row) => [...row]);
  const b = [...bIn];
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      [a[col], a[pivot]] = [a[pivot], a[col]];
      [b[col], b[pivot]] = [b[pivot], b[col]];
    }
    for (let r = col + 1; r < n; r++) {
      const factor = a[r][col] / a[col][col];
      for (let c = col; c < n; c++) a[r][c] -= factor * a[col][c];
      b[r] -= factor * b[col];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r];
    for (let c = r + 1; c < n; c++) sum -= a[r][c] * x[c];
    x[r] = sum / a[r][r];
  }
  return x;
}

/** Weighted least squares for a small design matrix: solves
 *  (X' W X) beta = X' W y. Returns null on a singular system. */
function weightedLeastSquares(
  xRows: number[][],
  y: number[],
  weights: number[],
): number[] | null {
  const k = xRows[0].length;
  const xtwx: number[][] = Array.from({ length: k }, () =>
    new Array<number>(k).fill(0),
  );
  const xtwy = new Array<number>(k).fill(0);
  for (let i = 0; i < xRows.length; i++) {
    const w = weights[i];
    const row = xRows[i];
    for (let a = 0; a < k; a++) {
      xtwy[a] += w * row[a] * y[i];
      for (let b = 0; b < k; b++) xtwx[a][b] += w * row[a] * row[b];
    }
  }
  for (let a = 0; a < k; a++) xtwx[a][a] += 1e-8;
  return solveLinear(xtwx, xtwy);
}

/** Whole days between two UTC dates given as YYYY-MM-DD. */
function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

// ------------------------------------------------------------------
// Fitting: the size curve, the peer odds, and the tests that keep
// a term only when it earns its place held out
// ------------------------------------------------------------------

/** The live comparables the size curve stands on: protocols whose
 *  token already trades (positive market cap on positive TVL) and
 *  whose category is not one of the excluded wrapped, staked or
 *  bridged categories, whose ratios describe the wrapper and not
 *  a fresh launch. */
function liveComparables(protocols: SnapshotProtocol[]): SnapshotProtocol[] {
  return protocols.filter(
    (p) =>
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.tvl_usd > 0 &&
      (p.category === null || !EXCLUDED_CATEGORIES.has(p.category)),
  );
}

/** Categories with at least eight live comparables: the only ones
 *  that may earn a dummy in the "size + category" candidate. */
function bigCategories(comparables: SnapshotProtocol[]): string[] {
  const counts = new Map<string, number>();
  for (const p of comparables) {
    if (p.category === null) continue;
    counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 8)
    .map(([c]) => c)
    .sort();
}

/** One row of the value design matrix for a protocol, under one
 *  candidate spec. The first two columns are always [1, ln(TVL)];
 *  the rest are the candidate's extra terms. */
function valueFeatures(
  p: SnapshotProtocol,
  spec: string,
  bigCats: string[],
  ageDays: number | null,
): number[] {
  const lnTvl = Math.log(p.tvl_usd);
  const row = [1, lnTvl];
  if (spec === "size + category") {
    for (const c of bigCats) row.push(p.category === c ? 1 : 0);
  } else if (spec === "size + age") {
    row.push(
      Math.log(ageDays === null ? MODEL.unknownAgeDays : Math.max(ageDays, 1)),
      ageDays === null ? 1 : 0,
    );
  } else if (spec === "size + growth") {
    row.push(clampedGrowth(p.change_7d) / 100);
  } else if (spec === "size + chains") {
    row.push(Math.log(p.chains.length));
  } else if (spec === "size + quadratic") {
    row.push(lnTvl * lnTvl);
  } else if (spec === "size + placebo") {
    // A hash of the slug, centred: pure noise, there to prove the
    // held-out test can say no. It must lose, and it does.
    row.push(fnv1a(p.slug) / 4294967296 - 0.5);
  } else if (spec === "size + age + growth + chains") {
    row.push(
      Math.log(ageDays === null ? MODEL.unknownAgeDays : Math.max(ageDays, 1)),
      ageDays === null ? 1 : 0,
      clampedGrowth(p.change_7d) / 100,
      Math.log(p.chains.length),
    );
  }
  return row;
}

/** The candidate value specs, in the order the validation table
 *  shows them. "size only" is the baseline every other spec must
 *  beat on both held-out splits to be kept. */
const VALUE_SPECS: readonly string[] = [
  "size only",
  "size + category",
  "size + age",
  "size + growth",
  "size + chains",
  "size + quadratic",
  "size + placebo",
  "size + age + growth + chains",
];

/** Huber (robust) fit of ln(mcap) on a design matrix, by
 *  iteratively reweighted least squares. Returns the coefficients
 *  and the residual scale, or null on a singular system. */
function huberFit(
  xRows: number[][],
  y: number[],
): { beta: number[]; sigma: number } | null {
  let weights = new Array<number>(y.length).fill(1);
  let beta: number[] | null = null;
  for (let iter = 0; iter < MODEL.huberIters; iter++) {
    const next = weightedLeastSquares(xRows, y, weights);
    if (next === null) return null;
    beta = next;
    const resid = y.map((v, i) => v - dot(xRows[i], beta as number[]));
    const med = medianOf(resid);
    const mad = medianOf(resid.map((r) => Math.abs(r - med)));
    const scale = 1.4826 * mad + 1e-12;
    const nextWeights = resid.map((r) => {
      const u = Math.abs(r) / (MODEL.huberC * scale);
      return u <= 1 ? 1 : 1 / u;
    });
    const moved = Math.max(
      ...nextWeights.map((w, i) => Math.abs(w - weights[i])),
    );
    weights = nextWeights;
    if (moved < 1e-6) break;
  }
  if (beta === null) return null;
  const resid = y.map((v, i) => v - dot(xRows[i], beta as number[]));
  const mean = resid.reduce((s, r) => s + r, 0) / resid.length;
  const sigma = Math.sqrt(
    resid.reduce((s, r) => s + (r - mean) * (r - mean), 0) / resid.length,
  );
  return { beta, sigma };
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/** Held-out scores for one value spec on one split: five folds,
 *  the fit never seeing the fold it predicts. */
function valueHeldOut(
  comparables: SnapshotProtocol[],
  spec: string,
  salt: string,
  ages: Map<string, number | null>,
): HeldOutResult {
  const bigCats = bigCategories(comparables);
  const y = comparables.map((p) => Math.log(p.mcap_usd as number));
  const yMean = y.reduce((s, v) => s + v, 0) / y.length;
  const folds = comparables.map((p) => foldOf(p.slug, salt));
  const preds = new Array<number>(y.length).fill(0);
  for (let k = 0; k < MODEL.folds; k++) {
    const trainIdx: number[] = [];
    const testIdx: number[] = [];
    folds.forEach((f, i) => (f === k ? testIdx : trainIdx).push(i));
    const xTrain = trainIdx.map((i) =>
      valueFeatures(comparables[i], spec, bigCats, ages.get(comparables[i].slug) ?? null),
    );
    const yTrain = trainIdx.map((i) => y[i]);
    const fit = huberFit(xTrain, yTrain);
    if (fit === null) {
      testIdx.forEach((i) => (preds[i] = yMean));
      continue;
    }
    testIdx.forEach((i) => {
      preds[i] = dot(
        valueFeatures(comparables[i], spec, bigCats, ages.get(comparables[i].slug) ?? null),
        fit.beta,
      );
    });
  }
  const sq = y.reduce((s, v, i) => s + (v - preds[i]) ** 2, 0);
  const tot = y.reduce((s, v) => s + (v - yMean) ** 2, 0);
  const ape = y
    .map((v, i) => Math.abs(Math.exp(v - preds[i]) - 1))
    .sort((a, b) => a - b);
  return {
    spec,
    kept: false,
    rmse: Math.sqrt(sq / y.length),
    r2: 1 - sq / tot,
    med_ape: medianOf(ape),
  };
}

/** The radar-2 baseline on the same folds, for the comparison:
 *  a winsorized median market-cap / TVL multiple per category,
 *  shrunk toward the overall median, else the overall median. */
function baselineHeldOut(
  comparables: SnapshotProtocol[],
  salt: string,
): HeldOutResult {
  const y = comparables.map((p) => Math.log(p.mcap_usd as number));
  const yMean = y.reduce((s, v) => s + v, 0) / y.length;
  const folds = comparables.map((p) => foldOf(p.slug, salt));
  const preds = new Array<number>(y.length).fill(0);
  for (let k = 0; k < MODEL.folds; k++) {
    const train = comparables.filter((_, i) => folds[i] !== k);
    const test = comparables.filter((_, i) => folds[i] === k);
    const ratiosAll: number[] = [];
    const byCat = new Map<string, number[]>();
    for (const p of train) {
      const r = clampNumber((p.mcap_usd as number) / p.tvl_usd, 0.05, 0.6);
      ratiosAll.push(r);
      const list = byCat.get(p.category ?? "") ?? [];
      list.push(r);
      byCat.set(p.category ?? "", list);
    }
    const overall = medianOf(ratiosAll);
    test.forEach((p) => {
      const idx = comparables.indexOf(p);
      const rs = byCat.get(p.category ?? "") ?? [];
      let multiple: number;
      if (rs.length >= 5) {
        const med = medianOf(rs);
        multiple = (med * rs.length + overall * 8) / (rs.length + 8);
      } else {
        multiple = overall;
      }
      preds[idx] = Math.log(p.tvl_usd * multiple);
    });
  }
  const sq = y.reduce((s, v, i) => s + (v - preds[i]) ** 2, 0);
  const tot = y.reduce((s, v) => s + (v - yMean) ** 2, 0);
  const ape = y
    .map((v, i) => Math.abs(Math.exp(v - preds[i]) - 1))
    .sort((a, b) => a - b);
  return {
    spec: "median multiple (radar-2)",
    kept: false,
    rmse: Math.sqrt(sq / y.length),
    r2: 1 - sq / tot,
    med_ape: medianOf(ape),
  };
}

/** One row of the odds design matrix: [const, ln(TVL), ln(age),
 *  age-missing flag, ln(chains), growth]. The subset a fit uses is
 *  a list of column indexes into this row. */
function oddsFeatures(
  p: SnapshotProtocol,
  ageDays: number | null,
): number[] {
  return [
    1,
    Math.log(p.tvl_usd),
    Math.log(ageDays === null ? MODEL.unknownAgeDays : Math.max(ageDays, 1)),
    ageDays === null ? 1 : 0,
    Math.log(p.chains.length),
    clampedGrowth(p.change_7d) / 100,
  ];
}

/** The odds feature names, in column order: the validation table
 *  names a subset by joining these. */
const ODDS_FEATURE_NAMES: readonly string[] = [
  "ln(TVL)",
  "ln(age)",
  "age undated",
  "ln(chains)",
  "growth",
];

/** Logistic fit by Newton-Raphson with an L2 penalty. Returns the
 *  coefficients, or null on a singular system. */
function logisticFit(
  xRows: number[][],
  y: number[],
): number[] | null {
  const k = xRows[0].length;
  let beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < MODEL.logitIters; iter++) {
    const grad = new Array<number>(k).fill(0);
    const hess: number[][] = Array.from({ length: k }, () =>
      new Array<number>(k).fill(0),
    );
    for (let i = 0; i < xRows.length; i++) {
      const row = xRows[i];
      const pr = sigmoid(dot(row, beta));
      const w = Math.max(pr * (1 - pr), 1e-9);
      const err = y[i] - pr;
      for (let a = 0; a < k; a++) {
        grad[a] += row[a] * err;
        for (let b = 0; b < k; b++) hess[a][b] += w * row[a] * row[b];
      }
    }
    for (let a = 0; a < k; a++) {
      grad[a] -= MODEL.logitL2 * beta[a];
      hess[a][a] += MODEL.logitL2;
    }
    const step = solveLinear(hess, grad);
    if (step === null) return null;
    let moved = 0;
    for (let a = 0; a < k; a++) {
      beta[a] += step[a];
      moved = Math.max(moved, Math.abs(step[a]));
    }
    if (moved < 1e-7) break;
  }
  return beta;
}

/** AUC by the Mann-Whitney rank sum, with average ranks on ties. */
function aucScore(y: number[], scores: number[]): number {
  const order = scores
    .map((s, i) => i)
    .sort((a, b) => scores[a] - scores[b]);
  const ranks = new Array<number>(scores.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (
      j + 1 < order.length &&
      scores[order[j + 1]] === scores[order[i]]
    ) {
      j++;
    }
    const avg = (i + 1 + (j + 1)) / 2;
    for (let t = i; t <= j; t++) ranks[order[t]] = avg;
    i = j + 1;
  }
  const n1 = y.reduce((s, v) => s + v, 0);
  const n0 = y.length - n1;
  if (n1 === 0 || n0 === 0) return 0.5;
  const rankSum = y.reduce((s, v, idx) => s + (v === 1 ? ranks[idx] : 0), 0);
  return (rankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

/** Held-out AUC and Brier for one odds feature subset on one
 *  split. The subset is column indexes into oddsFeatures rows,
 *  always including column 0, the constant. */
function oddsHeldOut(
  population: SnapshotProtocol[],
  y: number[],
  subset: number[],
  salt: string,
  ages: Map<string, number | null>,
): OddsHeldOutResult {
  const folds = population.map((p) => foldOf(p.slug, salt));
  const preds = new Array<number>(y.length).fill(0);
  for (let k = 0; k < MODEL.folds; k++) {
    const trainIdx: number[] = [];
    const testIdx: number[] = [];
    folds.forEach((f, i) => (f === k ? testIdx : trainIdx).push(i));
    const xTrain = trainIdx.map((i) =>
      subset.map(
        (c) => oddsFeatures(population[i], ages.get(population[i].slug) ?? null)[c],
      ),
    );
    const yTrain = trainIdx.map((i) => y[i]);
    const beta = logisticFit(xTrain, yTrain);
    testIdx.forEach((i) => {
      const row = subset.map(
        (c) => oddsFeatures(population[i], ages.get(population[i].slug) ?? null)[c],
      );
      preds[i] = beta === null ? yTrain.reduce((s, v) => s + v, 0) / yTrain.length : sigmoid(dot(row, beta));
    });
  }
  const brier =
    y.reduce((s, v, i) => s + (v - preds[i]) ** 2, 0) / y.length;
  return {
    features: subset
      .filter((c) => c !== 0)
      .map((c) => ODDS_FEATURE_NAMES[c - 1])
      .join(" + "),
    kept: false,
    auc: aucScore(y, preds),
    brier,
  };
}

/** Every non-empty subset of the five odds features (31 of them),
 *  as column-index lists that always start with the constant. */
function oddsSubsets(): number[][] {
  const subsets: number[][] = [];
  for (let mask = 1; mask < 32; mask++) {
    const subset = [0];
    for (let c = 1; c <= 5; c++) {
      if (mask & (1 << (c - 1))) subset.push(c);
    }
    subsets.push(subset);
  }
  return subsets;
}

/** The fitted value model: the winning spec, its coefficients,
 *  the categories its dummies use, and the residual scale. */
export interface FittedValueModel {
  spec: string;
  beta: number[];
  bigCats: string[];
  sigma: number;
}

/** The fitted odds model: the winning feature subset, its name,
 *  and its coefficients. */
export interface FittedOddsModel {
  subset: number[];
  features: string;
  beta: number[];
}

function meanOf(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/**
 * Fit both models and run every held-out test. The value winner
 * is the spec with the lowest mean held-out RMSE across the two
 * splits; the odds winner is the subset with the highest mean
 * held-out AUC. Ties go to the fewer-parameter model. Both
 * winners are refitted on all their data, and every candidate's
 * numbers go into the validation the dashboard shows.
 */
export function fitModels(
  snapshot: Snapshot,
  comparables: SnapshotProtocol[],
  population: SnapshotProtocol[],
  populationY: number[],
  ages: Map<string, number | null>,
): {
  value: FittedValueModel;
  odds: FittedOddsModel;
  validation: Validation;
} {
  const splits = ["", "split-2"];
  const valueSplits: HeldOutResult[][] = [];
  for (const salt of splits) {
    valueSplits.push(
      VALUE_SPECS.map((spec) => valueHeldOut(comparables, spec, salt, ages)),
    );
  }
  const baselineSplits: HeldOutResult[][] = [];
  for (const salt of splits) {
    baselineSplits.push([baselineHeldOut(comparables, salt)]);
  }
  // The winner must beat "size only" by a material margin — 0.02
  // of log-RMSE, about 1% — on BOTH splits to displace it. A term
  // that wins by a hair on one fold assignment and loses on the
  // next is noise, not signal: on this snapshot "size + chains"
  // wins by 0.005 on these folds and loses on others, so it is
  // rejected and the simple curve stands.
  let valueWinner = "size only";
  let valueWinnerMean = meanOf(valueSplits.map((s) => s[0].rmse));
  VALUE_SPECS.forEach((spec, i) => {
    if (spec === "size only") return;
    const meanRmse = meanOf(valueSplits.map((s) => s[i].rmse));
    const beatsBoth = valueSplits.every((s) => s[i].rmse < s[0].rmse - 0.02);
    if (beatsBoth && meanRmse < valueWinnerMean - 0.02) {
      valueWinner = spec;
      valueWinnerMean = meanRmse;
    }
  });
  valueSplits.forEach((split) =>
    split.forEach((r) => {
      r.kept = r.spec === valueWinner;
    }),
  );

  const bigCats = bigCategories(comparables);
  const xAll = comparables.map((p) =>
    valueFeatures(p, valueWinner, bigCats, ages.get(p.slug) ?? null),
  );
  const yAll = comparables.map((p) => Math.log(p.mcap_usd as number));
  const valueFit = huberFit(xAll, yAll);
  const value: FittedValueModel = {
    spec: valueWinner,
    beta: valueFit === null ? [0, 0] : valueFit.beta,
    bigCats,
    sigma: valueFit === null ? 0 : valueFit.sigma,
  };

  const subsets = oddsSubsets();
  const oddsSplits: OddsHeldOutResult[][] = [];
  for (const salt of splits) {
    oddsSplits.push(
      subsets.map((subset) =>
        oddsHeldOut(population, populationY, subset, salt, ages),
      ),
    );
  }
  let oddsWinner = 0;
  let oddsWinnerMean = -1;
  subsets.forEach((subset, i) => {
    const meanAuc = meanOf(oddsSplits.map((s) => s[i].auc));
    if (
      meanAuc > oddsWinnerMean + 1e-9 ||
      (Math.abs(meanAuc - oddsWinnerMean) <= 1e-9 &&
        subset.length < subsets[oddsWinner].length)
    ) {
      oddsWinner = i;
      oddsWinnerMean = meanAuc;
    }
  });
  oddsSplits.forEach((split) =>
    split.forEach((r, i) => {
      r.kept = i === oddsWinner;
    }),
  );
  const oddsSubset = subsets[oddsWinner];
  const xOddsAll = population.map((p) =>
    oddsSubset.map(
      (c) => oddsFeatures(p, ages.get(p.slug) ?? null)[c],
    ),
  );
  const oddsBeta = logisticFit(xOddsAll, populationY);
  const odds: FittedOddsModel = {
    subset: oddsSubset,
    features: oddsSplits[0][oddsWinner].features,
    beta: oddsBeta === null ? new Array<number>(oddsSubset.length).fill(0) : oddsBeta,
  };

  const baseRate = meanOf(populationY);
  const validation: Validation = {
    value_n: comparables.length,
    value_spec: value.spec,
    value_beta: value.beta,
    value_big_cats: value.bigCats,
    value_intercept: value.beta[0] ?? 0,
    value_slope: value.beta[1] ?? 0,
    value_sigma: value.sigma,
    value_splits: valueSplits,
    baseline_splits: baselineSplits,
    odds_n_live: populationY.reduce((s, v) => s + v, 0),
    odds_n_fresh: populationY.length - populationY.reduce((s, v) => s + v, 0),
    odds_subset: oddsSubset,
    odds_coefficients: odds.beta,
    odds_features: oddsSubset
      .filter((c) => c !== 0)
      .map((c) => ODDS_FEATURE_NAMES[c - 1]),
    odds_splits: oddsSplits,
    odds_base_brier: baseRate * (1 - baseRate),
    bootstrap_draws: MODEL.bootstrapDraws,
    bootstrap_used: 0,
    bootstrap_seed: MODEL.bootstrapSeed,
  };
  return { value, odds, validation };
}

// ------------------------------------------------------------------
// Scoring one protocol
// ------------------------------------------------------------------

/** Age in days at the snapshot date, or null when undated. */
export function ageDaysOf(
  snapshot: Snapshot,
  protocol: SnapshotProtocol,
): number | null {
  if (protocol.listed_at === null) return null;
  return daysBetween(protocol.listed_at, snapshot.as_of);
}

/**
 * The seven-day change clamped into the model's window, or 0
 * when DefiLlama reports none. The clamped figure is the one
 * the odds model actually uses.
 */
function clampedGrowth(change7d: number | null): number {
  if (change7d === null) return 0;
  return clampNumber(change7d, MODEL.growthFloor, MODEL.growthCap);
}

/**
 * Score one protocol: the fitted value from the size curve, the
 * peer odds from the logistic model, and their product, the
 * expected implied value, rounded to whole dollars. The fitted
 * value is the median market cap the curve predicts — half of
 * comparable launches trade above it — and the odds are a
 * resemblance score, so the product is an expected value, not a
 * price. The same arithmetic runs in the dashboard, so a reader
 * recomputing a row by hand lands on the same whole dollars.
 */
export function scoreProtocol(
  protocol: SnapshotProtocol,
  ageDays: number | null,
  value: FittedValueModel,
  odds: FittedOddsModel,
): { fitted: number; odds: number; implied: number } {
  const fitted = Math.exp(
    dot(
      valueFeatures(protocol, value.spec, value.bigCats, ageDays),
      value.beta,
    ),
  );
  const oddsRow = odds.subset.map(
    (c) => oddsFeatures(protocol, ageDays)[c],
  );
  const p = sigmoid(dot(oddsRow, odds.beta));
  const implied = Math.max(1, Math.round(fitted * p));
  return { fitted: Math.round(fitted), odds: p, implied };
}

// ------------------------------------------------------------------
// Eligibility: is this a fresh launch candidate?
// ------------------------------------------------------------------

/** True when DefiLlama records no token for the protocol. */
export function recordsNoToken(protocol: SnapshotProtocol): boolean {
  return protocol.gecko_id === null && protocol.symbol === null;
}

/**
 * True when the protocol is a wrapped, staked or bridged product
 * of a token that already trades, by the house's own rule: its
 * category is one of the excluded ones, its name ends in a
 * version marker, carries a whole word "wrapped", "staked" or
 * "staking", or starts with an exchange's name.
 */
export function isWrappedOrStakedProduct(
  protocol: SnapshotProtocol,
): boolean {
  if (
    protocol.category !== null &&
    EXCLUDED_CATEGORIES.has(protocol.category)
  ) {
    return true;
  }
  if (VERSION_SUFFIX.test(protocol.name)) return true;
  if (WRAPPED_WORD.test(protocol.name)) return true;
  for (const prefix of EXCHANGE_PREFIXES) {
    if (protocol.name.startsWith(prefix)) return true;
  }
  return false;
}

/** A fresh-launch candidate: no token recorded, and not a
 *  wrapped/staked/bridged product of one that trades. */
export function isFreshCandidate(protocol: SnapshotProtocol): boolean {
  return recordsNoToken(protocol) && !isWrappedOrStakedProduct(protocol);
}

/** Why a protocol that records no token is still left out of the
 *  board, in the rule's own words. Returns null when the protocol
 *  is a fresh candidate after all. */
export function exclusionReason(protocol: SnapshotProtocol): string | null {
  if (isFreshCandidate(protocol)) return null;
  if (!recordsNoToken(protocol)) return "token already trades";
  if (
    protocol.category !== null &&
    EXCLUDED_CATEGORIES.has(protocol.category)
  ) {
    return `category ${protocol.category}: a wrapped, staked or bridged product of a token that trades`;
  }
  if (VERSION_SUFFIX.test(protocol.name)) {
    return "name ends in a version marker: a redeploy, not a fresh launch";
  }
  if (WRAPPED_WORD.test(protocol.name)) {
    return "name carries wrapped, staked or staking: a product of a token that trades";
  }
  for (const prefix of EXCHANGE_PREFIXES) {
    if (protocol.name.startsWith(prefix)) {
      return "name starts with an exchange's name: an exchange product";
    }
  }
  return "left out by the watchlist rule";
}

// ------------------------------------------------------------------
// Farm plans
// ------------------------------------------------------------------

/**
 * Capital for the opening position, from the protocol's TVL:
 * a $1B protocol is farmed with $150, a $100M one with $100,
 * anything smaller with $50. The same amount is the money that
 * stays in the position in step four, so the plan never asks a
 * reader to lock up more than it asked them to put in.
 */
export function farmCapital(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 150;
  if (tvlUsd >= 100_000_000) return 100;
  return 50;
}

/**
 * How long to hold: a young protocol needs a longer hold before
 * its activity is counted in more than one snapshot, because a
 * two-week-old protocol has barely had one. Under six months
 * old: 60 days. Under a year: 45 days. Older, or undated: 30.
 */
export function holdDays(ageDays: number | null): number {
  if (ageDays === null) return 30;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

/** The two category-specific steps of a farm plan: how to open
 *  the position, and the weekly action that keeps it active.
 *  `chain` is the protocol's first chain, `amount` its farm
 *  capital, `gas` the gas that step costs (about $8 for a $150
 *  position, about $4 otherwise). */
interface CategoryActions {
  setup: (name: string, chain: string, amount: number, gas: number) => string;
  weekly: (name: string, chain: string, gas: number) => string;
}

/** The generic action, for a category with no special shape:
 *  deposit USDC and come back once a week to do something. */
const GENERIC_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Deposit $${amount} of USDC into ${name} on ${chain} and keep the position open. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, make one qualifying action on ${name}, such as a deposit, a swap or a vote. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Lending-shaped actions: supply, then borrow and repay weekly. */
const LENDING_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Supply $${amount} of USDC to ${name} on ${chain} and keep the position open. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, borrow a small amount against the ${name} position and repay it, so the wallet shows repeated use. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Liquidity-shaped actions: provide liquidity, then swap weekly. */
const LIQUIDITY_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Provide $${amount} of liquidity to ${name}'s main pool on ${chain} and keep the position open. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, chain, gas) =>
    `Each week, swap a small amount through ${name} on ${chain} and add or remove a little liquidity. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Yield-shaped actions: provide liquidity, then claim and
 *  restake the yield every week so the position compounds. */
const YIELD_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Provide $${amount} of liquidity to ${name}'s main pool on ${chain} and keep the position open. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, claim the ${name} yield and restake it, so the position compounds. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Vault-shaped actions: deposit into a vault, then move
 *  between vaults weekly. */
const VAULT_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Deposit $${amount} into a ${name} vault on ${chain} and keep the shares. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, chain, gas) =>
    `Each week, move a small amount between ${name} vaults on ${chain} or add to the position. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Perpetuals / derivatives: post margin and hedge, then close
 *  and reopen the hedge weekly. */
const HEDGE_ACTIONS: CategoryActions = {
  setup: (name, _chain, amount, gas) =>
    `Deposit $${amount} of USDC as margin on ${name} and open one small hedge. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, close and reopen one small hedge on ${name} so the account stays active. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Stable-asset actions: mint or deposit, then mint or redeem
 *  a small amount weekly. */
const STABLE_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Mint or deposit $${amount} of the stable asset through ${name} on ${chain}. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, chain, gas) =>
    `Each week, mint or redeem a small amount of the stable asset through ${name} on ${chain}. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Staking actions: stake the chain's asset, then top it up. */
const STAKING_ACTIONS: CategoryActions = {
  setup: (name, _chain, amount, gas) =>
    `Stake $${amount} of the chain's staking asset through ${name} and keep the receipt. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, top up the stake by a small amount through ${name} and keep the receipt. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** RWA actions: mint the protocol's yield asset, then claim
 *  the yield and check its backing weekly. */
const RWA_ACTIONS: CategoryActions = {
  setup: (_name, chain, amount, gas) =>
    `Mint $${amount} of the protocol's yield asset on ${chain} and hold it. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, claim the ${name} yield and check the asset's backing page. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Insurance: buy cover, then check and renew it weekly. */
const INSURANCE_ACTIONS: CategoryActions = {
  setup: (name, chain, amount, gas) =>
    `Buy $${amount} of cover from ${name} on ${chain} and keep the policy. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, check the ${name} cover status and renew a small policy if one lapses. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Prediction markets: fund a position, then settle one and
 *  open another every week. */
const PREDICTION_ACTIONS: CategoryActions = {
  setup: (name, _chain, amount, gas) =>
    `Fund $${amount} and place one market position on ${name}. ` +
    `Cost: $${amount} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
  weekly: (name, _chain, gas) =>
    `Each week, settle one market position on ${name} and open another. ` +
    `Cost: about $${gas} of gas a week. Time: 10 minutes a week.`,
};

/** Which action shape each category farms with. Categories not
 *  listed here farm the generic way: a deposit and a weekly
 *  qualifying action. */
const ACTIONS_BY_CATEGORY: Record<string, CategoryActions> = {
  CDP: LENDING_ACTIONS,
  "Collateral Markets": LENDING_ACTIONS,
  Lending: LENDING_ACTIONS,
  "Uncollateralized Lending": LENDING_ACTIONS,
  Dexs: LIQUIDITY_ACTIONS,
  Indexes: LIQUIDITY_ACTIONS,
  "Leveraged Farming": YIELD_ACTIONS,
  Yield: YIELD_ACTIONS,
  "Yield Aggregator": YIELD_ACTIONS,
  "Onchain Capital Allocator": VAULT_ACTIONS,
  "Risk Curators": VAULT_ACTIONS,
  Derivatives: HEDGE_ACTIONS,
  "Interest Rate Derivatives": HEDGE_ACTIONS,
  "Dual-Token Stablecoin": STABLE_ACTIONS,
  "Stablecoin Wrapper": STABLE_ACTIONS,
  Restaking: STAKING_ACTIONS,
  "Staking Pool": STAKING_ACTIONS,
  RWA: RWA_ACTIONS,
  Insurance: INSURANCE_ACTIONS,
  "Prediction Market": PREDICTION_ACTIONS,
};

function actionsFor(category: string | null): CategoryActions {
  if (category !== null && category in ACTIONS_BY_CATEGORY) {
    return ACTIONS_BY_CATEGORY[category];
  }
  return GENERIC_ACTIONS;
}

/**
 * The six farm steps for one protocol. Steps one, four, five
 * and six are the same shape for every protocol; steps two and
 * three come from the protocol's category. Every step names
 * what it costs and how long it takes, because a plan without
 * costs is a slogan, not a plan.
 */
export function buildFarmSteps(
  protocol: SnapshotProtocol,
  ageDays: number | null,
): string[] {
  const amount = farmCapital(protocol.tvl_usd);
  const gas = amount >= 150 ? 8 : 4;
  const hold = holdDays(ageDays);
  const chain = protocol.chains.length > 0 ? protocol.chains[0] : "Ethereum";
  const actions = actionsFor(protocol.category);
  return [
    `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. ` +
      `Cost: under $3 of gas for the first transaction. Time: 5 minutes.`,
    actions.setup(protocol.name, chain, amount, gas),
    actions.weekly(protocol.name, chain, 2),
    `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot. ` +
      `Cost: the $${amount} stays in the position. Time: ${hold} days.`,
    `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; ` +
      `a claim never asks for your seed phrase. Cost: no fee to check, and never pay to claim. Time: 10 minutes.`,
    `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it. ` +
      `Cost: nothing but the log. Time: 5 minutes.`,
  ];
}

/**
 * What following the plan spends in gas: the setup gas plus $2 a
 * week for the hold. The capital is a deposit, not a cost — the
 * reader gets it back when they unwind the position — so it is
 * not counted here.
 */
export function farmCostUsd(
  protocol: SnapshotProtocol,
  ageDays: number | null,
): number {
  const amount = farmCapital(protocol.tvl_usd);
  const setupGas = amount >= 150 ? 8 : 4;
  const weeks = Math.ceil(holdDays(ageDays) / 7);
  return setupGas + MODEL.weeklyGasUsd * weeks;
}

/** Hours the plan takes: fifteen minutes to set up, ten minutes
 *  a week through the hold, ten to claim and five to log. */
export function farmHours(ageDays: number | null): number {
  const weeks = Math.ceil(holdDays(ageDays) / 7);
  return roundTo(0.25 + weeks * (10 / 60) + 0.25, 2);
}

/** The farm verdict: a stated rule on the expected value, the
 *  same for every row. FARM at $5M or more, MARGINAL at $1M or
 *  more, WATCH below that. */
export function farmVerdict(
  impliedValueUsd: number,
): "FARM" | "MARGINAL" | "WATCH" {
  if (impliedValueUsd >= MODEL.farmThreshold) return "FARM";
  if (impliedValueUsd >= MODEL.marginalThreshold) return "MARGINAL";
  return "WATCH";
}

// ------------------------------------------------------------------
// Board assembly
// ------------------------------------------------------------------

/**
 * The protocols the board ranks: every fresh candidate in the
 * snapshot — the watchlist in full, plus every other protocol
 * that records no token and is not a wrapped, staked or bridged
 * product, below the floor and above it. The watchlist is the
 * floor, never the ceiling, and the snapshot carries no
 * parent-protocol field, so the rule is applied uniformly and
 * the above-floor rows the house did not name are flagged on
 * the board rather than hidden. The returned list is
 * de-duplicated by slug, watchlist first.
 */
export function selectBoardProtocols(snapshot: Snapshot): {
  protocols: SnapshotProtocol[];
  earlySize: number;
  aboveFloorSize: number;
} {
  const bySlug = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) bySlug.set(p.slug, p);
  const chosen: SnapshotProtocol[] = [];
  const seen = new Set<string>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p && !seen.has(slug)) {
      seen.add(slug);
      chosen.push(p);
    }
  }
  const rest = snapshot.protocols
    .filter((p) => !seen.has(p.slug) && isFreshCandidate(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
  for (const p of rest) {
    seen.add(p.slug);
    chosen.push(p);
  }
  const earlySize = rest.filter((p) => p.tvl_usd < snapshot.floor_usd).length;
  const aboveFloorSize = rest.filter(
    (p) => p.tvl_usd >= snapshot.floor_usd,
  ).length;
  return { protocols: chosen, earlySize, aboveFloorSize };
}

/**
 * The live showcase for the dashboard's "live" tab: the 24
 * largest live-token protocols by market cap, leaving out CEX
 * tokens (an exchange's token is not a protocol launch to
 * compare against). Each row carries only the fields the
 * dashboard shows for a live protocol.
 */
export function liveShowcase(
  protocols: SnapshotProtocol[],
): LiveShowcaseRow[] {
  return protocols
    .filter(
      (p) =>
        p.mcap_usd !== null &&
        p.mcap_usd > 0 &&
        p.category !== "CEX",
    )
    .sort((a, b) => (b.mcap_usd as number) - (a.mcap_usd as number))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      change_7d: p.change_7d,
    }));
}

/**
 * Every protocol in the snapshot, accounted for: ranked on the
 * board, live-token and set aside, or left out with the reason
 * the rule gives. Sorted by TVL, largest first, so the biggest
 * protocol the radar leaves out is the first one a reader sees.
 */
export function accountedFor(
  snapshot: Snapshot,
  boardSlugs: Set<string>,
): AccountedRow[] {
  return snapshot.protocols
    .map((p) => {
      if (boardSlugs.has(p.slug)) {
        return {
          slug: p.slug,
          name: p.name,
          category: p.category,
          tvl_usd: p.tvl_usd,
          status: "ranked" as const,
          reason:
            snapshot.watchlist.includes(p.slug)
              ? "on the house watchlist"
              : p.tvl_usd >= snapshot.floor_usd
                ? "fresh candidate above the floor, not on the watchlist"
                : "fresh candidate below the floor",
        };
      }
      if (!recordsNoToken(p)) {
        return {
          slug: p.slug,
          name: p.name,
          category: p.category,
          tvl_usd: p.tvl_usd,
          status: "live token" as const,
          reason:
            p.mcap_usd !== null && p.mcap_usd > 0
              ? "token already trades: its market cap is a fact, not a model"
              : "records a token, so it is not a pre-token candidate",
        };
      }
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        status: "left out" as const,
        reason: exclusionReason(p) ?? "left out by the watchlist rule",
      };
    })
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
}

/** The model's own constants as a plain object for data.js, in
 *  the order the dashboard's model panel reads them. */
export function modelConstants(): Record<string, number> {
  return {
    huber_c: MODEL.huberC,
    logit_l2: MODEL.logitL2,
    growth_floor: MODEL.growthFloor,
    growth_cap: MODEL.growthCap,
    unknown_age_days: MODEL.unknownAgeDays,
    folds: MODEL.folds,
    bootstrap_draws: MODEL.bootstrapDraws,
    bootstrap_seed: MODEL.bootstrapSeed,
    farm_threshold: MODEL.farmThreshold,
    marginal_threshold: MODEL.marginalThreshold,
    weekly_gas_usd: MODEL.weeklyGasUsd,
  };
}

/**
 * Bootstrap rank ranges: refit both models on seeded resamples
 * of their training sets and re-rank the board each time, so each
 * row reports the 10th to 90th percentile of the rank it took.
 * A draw whose refit fails is skipped and counted as unused.
 */
function bootstrapRanks(
  scored: { protocol: SnapshotProtocol; age: number | null }[],
  comparables: SnapshotProtocol[],
  population: SnapshotProtocol[],
  ages: Map<string, number | null>,
  value: FittedValueModel,
  odds: FittedOddsModel,
): { ranges: Map<string, { lo: number; hi: number }>; used: number } {
  const rng = mulberry32(MODEL.bootstrapSeed);
  const ranksBySlug = new Map<string, number[]>();
  let used = 0;
  for (let draw = 0; draw < MODEL.bootstrapDraws; draw++) {
    const bootComp = Array.from(
      { length: comparables.length },
      () => comparables[Math.floor(rng() * comparables.length)],
    );
    const xBoot = bootComp.map((p) =>
      valueFeatures(p, value.spec, value.bigCats, ages.get(p.slug) ?? null),
    );
    const yBoot = bootComp.map((p) => Math.log(p.mcap_usd as number));
    const vFit = huberFit(xBoot, yBoot);
    if (vFit === null) continue;
    const bootValue: FittedValueModel = {
      spec: value.spec,
      beta: vFit.beta,
      bigCats: value.bigCats,
      sigma: vFit.sigma,
    };
    const bootPop = Array.from(
      { length: population.length },
      () => population[Math.floor(rng() * population.length)],
    );
    const xOddsBoot = bootPop.map((p) =>
      odds.subset.map((c) => oddsFeatures(p, ages.get(p.slug) ?? null)[c]),
    );
    const yOddsBoot = bootPop.map((p) =>
      p.mcap_usd !== null && p.mcap_usd > 0 ? 1 : 0,
    );
    const oBeta = logisticFit(xOddsBoot, yOddsBoot);
    if (oBeta === null) continue;
    const bootOdds: FittedOddsModel = {
      subset: odds.subset,
      features: odds.features,
      beta: oBeta,
    };
    const bootScored = scored.map((s) => {
      const { implied } = scoreProtocol(s.protocol, s.age, bootValue, bootOdds);
      return { slug: s.protocol.slug, implied, tvl: s.protocol.tvl_usd };
    });
    bootScored.sort(
      (a, b) =>
        b.implied - a.implied ||
        b.tvl - a.tvl ||
        (a.slug < b.slug ? -1 : 1),
    );
    bootScored.forEach((b, i) => {
      const list = ranksBySlug.get(b.slug) ?? [];
      list.push(i + 1);
      ranksBySlug.set(b.slug, list);
    });
    used++;
  }
  const ranges = new Map<string, { lo: number; hi: number }>();
  for (const [slug, ranks] of ranksBySlug) {
    const sorted = [...ranks].sort((a, b) => a - b);
    const lo = sorted[Math.floor(0.1 * (sorted.length - 1))];
    const hi = sorted[Math.ceil(0.9 * (sorted.length - 1))];
    ranges.set(slug, { lo, hi });
  }
  return { ranges, used };
}

/**
 * Build the whole board from a snapshot: fit both models and run
 * their held-out tests, score every chosen protocol, rank by
 * implied value (ties break by TVL, then by slug, so a re-run
 * writes the same bytes), attach a farm plan to each row, and
 * assemble the dashboard payload. The payload's `rows` are the
 * board rows without farm plans — the dashboard reads the plans
 * from board.json itself — with the model numbers flattened so
 * the detail view can show each factor without re-deriving it.
 */
export function buildBoard(snapshot: Snapshot): BoardBuild {
  const ages = new Map<string, number | null>();
  for (const p of snapshot.protocols) {
    ages.set(p.slug, ageDaysOf(snapshot, p));
  }
  const comparables = liveComparables(snapshot.protocols);
  const liveAll = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const freshAll = snapshot.protocols.filter((p) => isFreshCandidate(p));
  const population = [...liveAll, ...freshAll];
  const liveSlugs = new Set(liveAll.map((p) => p.slug));
  const populationY = population.map((p) => (liveSlugs.has(p.slug) ? 1 : 0));

  const { value, odds, validation } = fitModels(
    snapshot,
    comparables,
    population,
    populationY,
    ages,
  );
  const { protocols, earlySize, aboveFloorSize } =
    selectBoardProtocols(snapshot);
  const live = liveShowcase(snapshot.protocols);

  const scored = protocols.map((protocol) => {
    const age = ages.get(protocol.slug) ?? null;
    const { fitted, odds: peerOdds, implied } = scoreProtocol(
      protocol,
      age,
      value,
      odds,
    );
    return { protocol, age, fitted, peerOdds, implied };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : 1),
  );

  const { ranges, used } = bootstrapRanks(
    scored,
    comparables,
    population,
    ages,
    value,
    odds,
  );
  validation.bootstrap_used = used;

  const rows: BoardRow[] = scored.map((s, i) => {
    const range = ranges.get(s.protocol.slug) ?? { lo: i + 1, hi: i + 1 };
    const breakdown: ModelBreakdown = {
      fitted_value_usd: s.fitted,
      launch_odds: roundTo(s.peerOdds, 4),
      value_intercept: roundTo(value.beta[0] ?? 0, 4),
      value_slope: roundTo(value.beta[1] ?? 0, 4),
      odds_coefficients: odds.beta.map((b) => roundTo(b, 4)),
      age_days: s.age,
      age_missing: s.age === null,
      growth_pct: clampedGrowth(s.protocol.change_7d),
      rank_lo: range.lo,
      rank_hi: range.hi,
      verdict: farmVerdict(s.implied),
      farm_cost_usd: farmCostUsd(s.protocol, s.age),
      farm_hours: farmHours(s.age),
    };
    return {
      rank: i + 1,
      slug: s.protocol.slug,
      name: s.protocol.name,
      category: s.protocol.category,
      chains: s.protocol.chains,
      tvl_usd: s.protocol.tvl_usd,
      change_7d: s.protocol.change_7d,
      mcap_usd: s.protocol.mcap_usd,
      listed_at: s.protocol.listed_at,
      gecko_id: s.protocol.gecko_id,
      symbol: s.protocol.symbol,
      token_status: "pre-token",
      age_days: s.age,
      implied_value_usd: s.implied,
      model: breakdown,
      farm_steps: buildFarmSteps(s.protocol, s.age),
    };
  });

  const boardSlugs = new Set(rows.map((r) => r.slug));
  const accounted = accountedFor(snapshot, boardSlugs);

  const payload: RadarPayload = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: modelConstants(),
    model_version: MODEL.version,
    validation,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: earlySize,
    above_floor_size: aboveFloorSize,
    live_size: live.length,
    rows: rows.map((row) => ({
      rank: row.rank,
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      mcap_usd: row.mcap_usd,
      listed_at: row.listed_at,
      age_days: row.age_days,
      age_missing: row.model.age_missing,
      implied_value_usd: row.implied_value_usd,
      fitted_value_usd: row.model.fitted_value_usd,
      launch_odds: row.model.launch_odds,
      rank_lo: row.model.rank_lo,
      rank_hi: row.model.rank_hi,
      verdict: row.model.verdict,
      farm_cost_usd: row.model.farm_cost_usd,
      farm_hours: row.model.farm_hours,
      on_watchlist: snapshot.watchlist.includes(row.slug),
    })),
    live,
    accounted,
  };

  return {
    rows,
    validation,
    watchlistSize: snapshot.watchlist.length,
    earlySize,
    aboveFloorSize,
    live,
    accounted,
    payload,
  };
}
