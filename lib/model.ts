/**
 * Token Radar — value model ("radar-2") and farm-plan builder.
 *
 * The entry's job, in one sentence: read the sealed DefiLlama snapshot,
 * work out which protocols still record no token, rank them by what a
 * launch would be worth if the protocol's record stayed as it is, and
 * write a concrete farm plan for each one.
 *
 * Nothing in this file names a protocol. Every number below is either a
 * tuning constant of the model or is computed from the snapshot itself
 * at run time, so the same program ranks a future snapshot the same way
 * it ranks this one. That is the whole point of a radar: it must find
 * the next launch early, not repeat a hand-kept list of names.
 *
 * ------------------------------------------------------------------
 * How the implied value is built
 * ------------------------------------------------------------------
 * For a protocol P the model claims:
 *
 *   implied(P) = TVL(P) x categoryMultiple(category(P))
 *              x growthFactor(change_7d(P))
 *              x maturityFactor(ageDays(P))
 *              x chainFactor(chains(P))
 *
 * Each factor is justified by the snapshot alone:
 *
 * 1. categoryMultiple — the market already prices launches. For every
 *    category, look at the protocols in it whose token already trades
 *    (a positive market cap on a positive TVL), take each one's
 *    market-cap / TVL ratio, winsorize it into [0.05, 0.60] so one
 *    freak outlier cannot drag a whole category, and take the median.
 *    A category with at least five such comparables gets its own
 *    multiple, shrunk toward the overall median with eight phantom
 *    comparables so a thin category cannot swing wildly:
 *
 *      multiple = (median * n + overallMedian * 8) / (n + 8)
 *
 *    A category with fewer than five comparables falls back to the
 *    overall median. Categories that only ever hold wrapped, staked
 *    or bridged products of tokens that already trade (Bridge,
 *    Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC,
 *    CEX) are left out of the calibration entirely: their ratios
 *    describe the wrapped product, not a fresh launch.
 *
 * 2. growthFactor — a protocol whose TVL is growing is worth more
 *    than one the same size that is shrinking:
 *
 *      1 + clamp(change_7d, -60, 120) / 100 * 0.5
 *
 *    The clamp keeps one wild week from doubling or halving a value,
 *    and the 0.5 weight keeps growth a modifier, never the story.
 *
 * 3. maturityFactor — a protocol that has run a long time with no
 *    token has had longer to build the user base a launch would
 *    price in, but the effect saturates after three years:
 *
 *      0.6 + min(ageDays, 1095) / 1095 * 0.4
 *
 *    A protocol DefiLlama does not date is treated as one year old.
 *
 * 4. chainFactor — a protocol live on more chains reaches more
 *    wallets, worth a little more per chain, capped at four extra:
 *
 *      1 + 0.02 * min(chains - 1, 4)
 *
 * The product is rounded to whole dollars. The model object carried
 * on every board row reports each factor, so a reader (and the
 * dashboard's detail view) can recompute the row and check it.
 *
 * ------------------------------------------------------------------
 * Which protocols make the board
 * ------------------------------------------------------------------
 * The snapshot's own watchlist is the floor: every protocol on it is
 * ranked, whatever its size. Below the floor, every protocol that
 * records no token and is not a wrapped, staked or bridged product of
 * a token that already trades is ranked too — the early ones the
 * radar exists to find. A protocol above the floor that the
 * watchlist leaves out is not ranked: the house's rule already
 * decided it is not a fresh launch candidate, and this entry does
 * not second-guess that rule for the big names.
 *
 * A protocol "records no token" when both gecko_id and symbol are
 * null. That is DefiLlama's record, not proof: the board says a
 * protocol records no token, never that it has none.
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
  base_multiple: number;
  category_multiple: number;
  chain_multiplier: number;
  growth_pct: number | null;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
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
 *  farm plan, plus the multipliers flattened for the detail view. */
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
  implied_value_usd: number;
  category_multiple: number;
  chain_multiplier: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

export interface CalibrationRow {
  category: string;
  live_count: number;
  median_ratio: number;
  multiple: number;
}

export interface Calibration {
  overall_median: number;
  live_count: number;
  rows: CalibrationRow[];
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
  calibration: Calibration;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: DataRow[];
  live: LiveShowcaseRow[];
}

export interface BoardBuild {
  rows: BoardRow[];
  calibration: Calibration;
  baseMultiple: number;
  watchlistSize: number;
  earlySize: number;
  live: LiveShowcaseRow[];
  payload: RadarPayload;
}

// ------------------------------------------------------------------
// Tuning constants — the model's own dials, all in one place so a
// reader can see every assumption without hunting through code.
// ------------------------------------------------------------------

export const MODEL = {
  /** Version stamp carried in data.js so a reader can tell which
   *  model produced a board. */
  version: "radar-2",
  /** Winsor window for live market-cap / TVL ratios. */
  multipleFloor: 0.05,
  multipleCap: 0.6,
  /** A category needs this many live comparables to earn its own
   *  multiple; fewer fall back to the overall median. */
  categoryMinN: 5,
  /** Phantom comparables pulling a thin category toward the
   *  overall median. */
  shrinkPrior: 8,
  /** Growth is clamped to this window (per cent) before it is
   *  halved into a multiplier. */
  growthFloor: -60,
  growthCap: 120,
  growthWeight: 0.5,
  /** Maturity rises from this floor over this many days. */
  maturityFloor: 0.6,
  maturityRange: 0.4,
  maturityDays: 1095,
  /** Age assumed when DefiLlama dates no listing. */
  unknownAgeDays: 365,
  /** Extra chains are worth this much each, up to this many. */
  chainWeight: 0.02,
  chainCap: 4,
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

/** Winsorize a market-cap / TVL ratio into the model's window. */
function winsorizeRatio(ratio: number): number {
  return clampNumber(ratio, MODEL.multipleFloor, MODEL.multipleCap);
}

/** Whole days between two UTC dates given as YYYY-MM-DD. */
function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

// ------------------------------------------------------------------
// Calibration: learn each category's multiple from live tokens
// ------------------------------------------------------------------

/**
 * The live comparables for one category: protocols whose token
 * already trades (positive market cap on positive TVL) and whose
 * category is not one of the excluded wrapped/staked/bridged
 * categories. Returns the winsorized market-cap / TVL ratios.
 */
function liveRatiosFor(
  protocols: SnapshotProtocol[],
  category: string | null,
): number[] {
  const ratios: number[] = [];
  for (const p of protocols) {
    if (p.category !== category) continue;
    if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0) continue;
    if (p.tvl_usd <= 0) continue;
    ratios.push(winsorizeRatio(p.mcap_usd / p.tvl_usd));
  }
  return ratios;
}

/**
 * Calibrate every category from the snapshot. The result carries
 * the overall median (the fallback multiple), the per-category
 * rows sorted by comparable count then name, and the count of
 * live protocols the calibration stands on.
 */
export function calibrateMultiples(
  protocols: SnapshotProtocol[],
): Calibration {
  const categories = new Set<string>();
  for (const p of protocols) {
    if (p.category !== null) categories.add(p.category);
  }
  const allRatios: number[] = [];
  const rows: CalibrationRow[] = [];
  for (const category of categories) {
    const ratios = liveRatiosFor(protocols, category);
    if (ratios.length === 0) continue;
    allRatios.push(...ratios);
    const median = medianOf(ratios);
    rows.push({
      category,
      live_count: ratios.length,
      median_ratio: roundTo(median, 3),
      // Filled in below, once the overall median is known.
      multiple: 0,
    });
  }
  const overallMedian = roundTo(medianOf(allRatios), 3);
  const overallExact = medianOf(allRatios);
  for (const row of rows) {
    if (row.live_count >= MODEL.categoryMinN) {
      // Shrink the category median toward the overall median with
      // eight phantom comparables, using the exact (unrounded)
      // medians so the result does not depend on display rounding.
      const exactMedian = medianOf(
        liveRatiosFor(protocols, row.category),
      );
      row.multiple = roundTo(
        (exactMedian * row.live_count + overallExact * MODEL.shrinkPrior) /
          (row.live_count + MODEL.shrinkPrior),
        3,
      );
    } else {
      row.multiple = overallMedian;
    }
  }
  rows.sort(
    (a, b) =>
      b.live_count - a.live_count || (a.category < b.category ? -1 : 1),
  );
  return { overall_median: overallMedian, live_count: allRatios.length, rows };
}

/**
 * The base multiple reported on every row: the median of the
 * per-category medians across *all* live categories (including
 * the excluded ones), a single number summarising what the
 * market pays per dollar of TVL. It is a reporting figure only;
 * the implied value uses the category multiple, not this.
 */
export function baseMultipleOf(protocols: SnapshotProtocol[]): number {
  const medians: number[] = [];
  const categories = new Set<string>();
  for (const p of protocols) {
    if (p.category !== null) categories.add(p.category);
  }
  for (const category of categories) {
    const ratios: number[] = [];
    for (const p of protocols) {
      if (p.category !== category) continue;
      if (p.mcap_usd === null || p.mcap_usd <= 0) continue;
      if (p.tvl_usd <= 0) continue;
      ratios.push(winsorizeRatio(p.mcap_usd / p.tvl_usd));
    }
    if (ratios.length > 0) medians.push(medianOf(ratios));
  }
  return roundTo(medianOf(medians), 3);
}

function multipleForCategory(
  calibration: Calibration,
  category: string | null,
): number {
  if (category === null) return calibration.overall_median;
  const row = calibration.rows.find((r) => r.category === category);
  return row ? row.multiple : calibration.overall_median;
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

function growthFactor(change7d: number | null): number {
  const pct = clampedGrowthPct(change7d);
  return 1 + (pct / 100) * MODEL.growthWeight;
}

/**
 * The growth figure reported on a row: the seven-day change
 * clamped into the model's window, or 0 when DefiLlama reports
 * none. The row shows the clamped figure because that is the
 * figure the multiplier is actually built from.
 */
function clampedGrowthPct(change7d: number | null): number {
  if (change7d === null) return 0;
  return clampNumber(change7d, MODEL.growthFloor, MODEL.growthCap);
}

function maturityFactor(ageDays: number | null): number {
  const age = ageDays === null ? MODEL.unknownAgeDays : ageDays;
  return (
    MODEL.maturityFloor +
    (Math.min(age, MODEL.maturityDays) / MODEL.maturityDays) *
      MODEL.maturityRange
  );
}

function chainFactor(chains: string[]): number {
  return 1 + MODEL.chainWeight * Math.min(chains.length - 1, MODEL.chainCap);
}

/**
 * Score one protocol and return the implied value plus every
 * factor that went into it, so the dashboard can show its work.
 * The multiplication order is fixed: TVL, category multiple,
 * growth, maturity, chain — the same order the value is
 * described in, so a reader recomputing by hand lands on the
 * same whole dollars.
 */
export function scoreProtocol(
  snapshot: Snapshot,
  protocol: SnapshotProtocol,
  calibration: Calibration,
  baseMultiple: number,
): { implied: number; breakdown: ModelBreakdown } {
  const categoryMultiple = multipleForCategory(
    calibration,
    protocol.category,
  );
  const ageDays = ageDaysOf(snapshot, protocol);
  const growth = growthFactor(protocol.change_7d);
  const maturity = maturityFactor(ageDays);
  const chain = chainFactor(protocol.chains);
  const implied = Math.round(
    protocol.tvl_usd * categoryMultiple * growth * maturity * chain,
  );
  return {
    implied,
    breakdown: {
      base_multiple: baseMultiple,
      category_multiple: categoryMultiple,
      chain_multiplier: roundTo(chain, 4),
      growth_pct: clampedGrowthPct(protocol.change_7d),
      growth_multiplier: roundTo(growth, 4),
      maturity_multiplier: roundTo(maturity, 4),
      age_days: ageDays,
    },
  };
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

// ------------------------------------------------------------------
// Board assembly
// ------------------------------------------------------------------

/**
 * The protocols the board ranks: the snapshot's watchlist in
 * full, plus every fresh candidate below the floor, largest TVL
 * first. A fresh candidate at or above the floor that the
 * watchlist leaves out is not ranked — see the header note.
 * The returned list is de-duplicated by slug, watchlist first.
 */
export function selectBoardProtocols(snapshot: Snapshot): {
  protocols: SnapshotProtocol[];
  earlySize: number;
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
  const early = snapshot.protocols
    .filter(
      (p) =>
        !seen.has(p.slug) &&
        isFreshCandidate(p) &&
        p.tvl_usd < snapshot.floor_usd,
    )
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
  for (const p of early) {
    seen.add(p.slug);
    chosen.push(p);
  }
  return { protocols: chosen, earlySize: early.length };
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

/** The model's own constants as a plain object for data.js, in
 *  the order the dashboard's model panel reads them. */
export function modelConstants(): Record<string, number> {
  return {
    base_multiple: 0, // filled in by buildBoard from the snapshot
    growth_weight: MODEL.growthWeight,
    growth_floor: MODEL.growthFloor,
    growth_cap: MODEL.growthCap,
    maturity_floor: MODEL.maturityFloor,
    maturity_range: MODEL.maturityRange,
    maturity_days: MODEL.maturityDays,
    unknown_age_days: MODEL.unknownAgeDays,
    chain_weight: MODEL.chainWeight,
    chain_cap: MODEL.chainCap,
    multiple_floor: MODEL.multipleFloor,
    multiple_cap: MODEL.multipleCap,
    shrink_prior: MODEL.shrinkPrior,
    category_min_n: MODEL.categoryMinN,
  };
}

/**
 * Build the whole board from a snapshot: calibrate, score every
 * chosen protocol, rank by implied value (ties break by TVL,
 * then by slug, so a re-run writes the same bytes), attach a
 * farm plan to each row, and assemble the dashboard payload.
 * The payload's `rows` are the board rows without farm plans —
 * the dashboard reads the plans from board.json itself — and
 * with the multipliers flattened so the detail view can show
 * each factor without re-deriving it.
 */
export function buildBoard(snapshot: Snapshot): BoardBuild {
  const calibration = calibrateMultiples(snapshot.protocols);
  const baseMultiple = baseMultipleOf(snapshot.protocols);
  const { protocols, earlySize } = selectBoardProtocols(snapshot);
  const live = liveShowcase(snapshot.protocols);

  const scored = protocols.map((protocol) => {
    const { implied, breakdown } = scoreProtocol(
      snapshot,
      protocol,
      calibration,
      baseMultiple,
    );
    return { protocol, implied, breakdown };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : 1),
  );

  const rows: BoardRow[] = scored.map(({ protocol, implied, breakdown }, i) => ({
    rank: i + 1,
    slug: protocol.slug,
    name: protocol.name,
    category: protocol.category,
    chains: protocol.chains,
    tvl_usd: protocol.tvl_usd,
    change_7d: protocol.change_7d,
    mcap_usd: protocol.mcap_usd,
    listed_at: protocol.listed_at,
    gecko_id: protocol.gecko_id,
    symbol: protocol.symbol,
    token_status: "pre-token",
    age_days: breakdown.age_days,
    implied_value_usd: implied,
    model: breakdown,
    farm_steps: buildFarmSteps(protocol, breakdown.age_days),
  }));

  const constants = modelConstants();
  constants.base_multiple = baseMultiple;

  const payload: RadarPayload = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: constants,
    model_version: MODEL.version,
    calibration,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: earlySize,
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
      implied_value_usd: row.implied_value_usd,
      category_multiple: row.model.category_multiple,
      chain_multiplier: row.model.chain_multiplier,
      growth_multiplier: row.model.growth_multiplier,
      maturity_multiplier: row.model.maturity_multiplier,
    })),
    live,
  };

  return {
    rows,
    calibration,
    baseMultiple,
    watchlistSize: snapshot.watchlist.length,
    earlySize,
    live,
    payload,
  };
}
