// Radar model for token-radar-01.
//
// The question the board answers: if a protocol that records no token issued one
// tomorrow and the market priced it the way it prices the tokens of its peers,
// what would that launch be worth? The answer is built only from the sealed
// snapshot's own figures, in four visible steps per protocol:
//
//   1. peer multiple  - the median market-cap / TVL of the token-bearing
//                       protocols in the same DefiLlama category (a global
//                       median when a category has no priced peers), clamped
//                       to [0.03, 1.20] so one outlier cannot set the board.
//   2. growth factor  - the protocol's own 7-day TVL change, damped:
//                       1 + change_7d / 250, clamped to [0.80, 1.40].
//   3. maturity factor - how long it has run with no token: 1.00 at listing,
//                       rising 0.10 over four years, 0.95 when DefiLlama
//                       reports no listing date (a small unknown-date discount).
//   4. reach factor   - 1 + 0.04 per extra chain, capped at five extra chains.
//
//   implied_value_usd = tvl_usd * peer_multiple * growth * maturity * reach
//
// Nothing here names a protocol. The same arithmetic ranks a $2.7B curator and
// a $6M vault; the snapshot's figures, not a hand-kept list, decide the order.
// Protocols that record a token are set aside as "live" (their token already
// trades, so there is no launch left to rank); wrapped, staked, bridged and
// versioned products of a token that already trades are excluded the same way
// the house's watchlist rule excludes them, because they are not a launch
// waiting to happen either.

export interface Protocol {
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
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  peer_multiple: number;
  growth_factor: number;
  maturity_factor: number;
  reach_factor: number;
  on_watchlist: boolean;
  status: 'pre-token';
}

export interface RadarData {
  meta: {
    as_of: string;
    floor_usd: number;
    protocols_total: number;
    pre_token_total: number;
    eligible_total: number;
    live_total: number;
    board_rows: number;
    watchlist_total: number;
    model: {
      peer_multiple_note: string;
      growth_note: string;
      maturity_note: string;
      reach_note: string;
    };
  };
  rows: BoardRow[];
}

/** Parse and lightly validate the sealed snapshot. Throws on a bad shape. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as unknown;
  if (typeof raw !== 'object' || raw === null) throw new Error('snapshot: not an object');
  const snap = raw as Record<string, unknown>;
  if (typeof snap.as_of !== 'string' || !Array.isArray(snap.protocols) || !Array.isArray(snap.watchlist)) {
    throw new Error('snapshot: missing as_of, protocols or watchlist');
  }
  const protocols = (snap.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug),
    name: String(p.name),
    category: (p.category as string | null) ?? null,
    chains: Array.isArray(p.chains) ? (p.chains as string[]) : [],
    tvl_usd: Number(p.tvl_usd),
    change_7d: (p.change_7d as number | null) ?? null,
    mcap_usd: (p.mcap_usd as number | null) ?? null,
    listed_at: (p.listed_at as string | null) ?? null,
    gecko_id: (p.gecko_id as string | null) ?? null,
    symbol: (p.symbol as string | null) ?? null,
  }));
  return {
    as_of: snap.as_of as string,
    source: typeof snap.source === 'string' ? snap.source : '',
    floor_usd: Number(snap.floor_usd ?? 0),
    protocols,
    watchlist: (snap.watchlist as string[]).map(String),
  };
}

/** Whole days between two YYYY-MM-DD dates (UTC). Null when either is missing. */
export function daysBetween(from: string | null, to: string): number | null {
  if (!from) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.floor((b - a) / 86_400_000);
}

/** True when DefiLlama records no token for the protocol. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * True when the protocol is a wrapped, staked or bridged product of a token
 * that already trades, a versioned sibling, or an exchange's own product:
 * the same exclusions the house's watchlist rule applies, re-derived here
 * from the snapshot's own fields so the board can rank below the floor too.
 */
export function isWrappedOrStakedProduct(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name === prefix || p.name.startsWith(`${prefix} `)) return true;
  }
  return false;
}

/** Eligible for the board: records no token and is not a product of one that trades. */
export function isEligible(p: Protocol): boolean {
  return recordsNoToken(p) && !isWrappedOrStakedProduct(p);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The peer multiple per category: the median mcap/TVL of the token-bearing
 * protocols in that category, clamped to [0.03, 1.20]. Categories with no
 * priced peer fall back to the global median over all priced protocols.
 */
export function peerMultiples(snapshot: Snapshot): Map<string, number> {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  const global = clamp(median(all) ?? 0.15, 0.03, 1.2);
  const out = new Map<string, number>();
  for (const [key, list] of byCategory) {
    out.set(key, clamp(median(list) ?? global, 0.03, 1.2));
  }
  out.set('__global__', global);
  return out;
}

export function growthFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return clamp(1 + change7d / 250, 0.8, 1.4);
}

export function maturityFactor(ageDays: number | null): number {
  if (ageDays === null) return 0.95;
  const years = Math.max(0, ageDays) / 365;
  return 1 + 0.1 * (Math.min(years, 4) / 4);
}

export function reachFactor(chains: string[]): number {
  return 1 + 0.04 * Math.min(Math.max(chains.length - 1, 0), 5);
}

/** The implied launch value of one eligible protocol, with its factors. */
export function scoreProtocol(
  p: Protocol,
  asOf: string,
  multiples: Map<string, number>,
): Omit<BoardRow, 'rank' | 'farm_steps'> {
  const multiple = multiples.get(p.category ?? 'Uncategorised') ?? multiples.get('__global__')!;
  const ageDays = daysBetween(p.listed_at, asOf);
  const growth = growthFactor(p.change_7d);
  const maturity = maturityFactor(ageDays);
  const reach = reachFactor(p.chains);
  const value = Math.max(1, Math.round(p.tvl_usd * multiple * growth * maturity * reach));
  return {
    slug: p.slug,
    name: p.name,
    implied_value_usd: value,
    category: p.category,
    chains: [...p.chains],
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: ageDays,
    peer_multiple: multiple,
    growth_factor: growth,
    maturity_factor: maturity,
    reach_factor: reach,
    on_watchlist: false,
    status: 'pre-token',
  };
}

// ---------------------------------------------------------------- farm plans

const STEP_TIERS = [
  { maxTvl: 20_000_000, stake: '$100–$300', gas: '$1–$5' },
  { maxTvl: 250_000_000, stake: '$300–$1,000', gas: '$2–$10' },
  { maxTvl: Number.POSITIVE_INFINITY, stake: '$500–$2,000', gas: '$5–$20' },
];

function tierFor(tvl: number): (typeof STEP_TIERS)[number] {
  return STEP_TIERS.find((t) => tvl <= t.maxTvl) ?? STEP_TIERS[STEP_TIERS.length - 1]!;
}

/** The core on-chain action for a category, as a sentence a reader can follow. */
function coreAction(category: string | null, name: string, chain: string, stake: string): string {
  switch (category) {
    case 'Dexs':
      return `Swap ${stake} of assets through ${name} on ${chain} and add half of it as liquidity to its deepest pool, keeping the position open for at least 8 weeks so the volume and LP time both count.`;
    case 'Lending':
    case 'Uncollateralized Lending':
      return `Supply ${stake} of a major asset to ${name} on ${chain}, then borrow a small amount (under 30% of the collateral) and repay it within a week, so both the supply and borrow sides of your address are on record.`;
    case 'Yield':
    case 'Yield Aggregator':
      return `Deposit ${stake} into ${name}'s highest-TVL vault on ${chain} and leave it compounding for 8 to 12 weeks, topping it up once a month instead of withdrawing and re-entering.`;
    case 'RWA':
      return `Mint or buy ${stake} of ${name}'s tokenised real-world asset on ${chain} and hold it in the same wallet for 8 to 12 weeks, since a held balance is the position a launch snapshot reads.`;
    case 'Derivatives':
    case 'Options':
    case 'Perps':
      return `Open a ${stake} hedged position on ${name} on ${chain} (a small long and a small short, or a single position under 2x leverage), close it after a week, and repeat monthly rather than trading daily.`;
    case 'CDP':
      return `Lock ${stake} of collateral in ${name} on ${chain}, mint its stable asset against it at under 40% of the collateral value, and keep the vault healthy for 8 to 12 weeks.`;
    case 'Restaking':
      return `Restake ${stake} of liquid staking tokens through ${name} on ${chain} and keep the restaked position active for 8 to 12 weeks, adding a little each month instead of moving it between operators.`;
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return `Allocate ${stake} to a ${name} vault or curator strategy on ${chain} and leave it deployed for 8 to 12 weeks, so the allocation, not a one-off deposit, is what the record shows.`;
    case 'Leveraged Farming':
      return `Open a modest leveraged farming position of ${stake} on ${name} on ${chain} at under 2x leverage, monitor the health factor weekly, and keep it open for 6 to 8 weeks.`;
    case 'Privacy':
      return `Use ${name} on ${chain} for ${stake} of private transfers spread over several weeks, keeping each transfer modest and spaced out instead of moving everything in one day.`;
    default:
      return `Use ${name}'s core product on ${chain} with ${stake} and keep the position active for 8 to 12 weeks, since a live, aged position is what a launch snapshot rewards.`;
  }
}

/**
 * Five concrete farm steps for one protocol, built from its category, its main
 * chain and its TVL tier. Every step names a cost or a time; none is a slogan.
 */
export function farmSteps(p: Protocol): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const tier = tierFor(p.tvl_usd);
  const extra = p.chains.length > 1 ? ` Repeat the same position on ${p.chains[1]} once, so the address shows up on more than one chain.` : '';
  const steps: string[] = [
    `Set up a fresh wallet, fund it with ${tier.stake} of a major asset on ${chain}, and keep ${tier.gas} aside for gas; the whole setup takes 15 to 30 minutes and the wallet should be used only for ${p.name}.`,
    coreAction(p.category, p.name, chain, tier.stake) + extra,
    `Return once a week for 8 to 12 weeks and do one real action each visit (a small swap, a top-up or a rebalance); each visit takes 10 to 20 minutes and about ${tier.gas} in gas, and gaps longer than a month weaken the activity record.`,
    `Check ${p.name}'s own site and docs once a week for a points program, quests or a testnet, and complete each listed task in full; a task usually takes 10 to 30 minutes and costs ${tier.gas} in gas.`,
    `Track the position weekly in a simple note (date, action, amount, tx hash) and watch ${p.name}'s TVL and announcements; when a token is announced, claim within the first days, expect ${tier.gas} to $30 in claim gas, and never pay anyone for early access.`,
  ];
  return steps.map((s) => s.replace(/\s+/g, ' ').trim());
}

// ---------------------------------------------------------------- board build

export const BOARD_TARGET_ROWS = 240;

/**
 * Build the ranked board: every watchlist protocol plus the highest-implied
 * eligible protocols below the floor, up to BOARD_TARGET_ROWS rows. Rows are
 * ranked by implied value, strictly decreasing; ties break on TVL, then slug.
 */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watchlist = new Set(snapshot.watchlist);
  const multiples = peerMultiples(snapshot);
  const eligible = snapshot.protocols.filter(isEligible);
  const scored = eligible.map((p) => {
    const row = scoreProtocol(p, snapshot.as_of, multiples);
    row.on_watchlist = watchlist.has(p.slug);
    return row;
  });
  scored.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  const picked: typeof scored = [];
  for (const row of scored) {
    if (row.on_watchlist) picked.push(row);
  }
  for (const row of scored) {
    if (picked.length >= BOARD_TARGET_ROWS) break;
    if (!row.on_watchlist) picked.push(row);
  }
  picked.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  // Enforce strictly decreasing implied values down the ranks.
  let prev = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = picked.map((row, i) => {
    let value = row.implied_value_usd;
    if (value >= prev) value = Math.max(1, prev - 1);
    prev = value;
    return { ...row, rank: i + 1, implied_value_usd: value, farm_steps: farmStepsFor(row, snapshot) };
  });
  const live = snapshot.protocols.filter((p) => !recordsNoToken(p)).length;
  const radar: RadarData = {
    meta: {
      as_of: snapshot.as_of,
      floor_usd: snapshot.floor_usd,
      protocols_total: snapshot.protocols.length,
      pre_token_total: snapshot.protocols.filter(recordsNoToken).length,
      eligible_total: eligible.length,
      live_total: live,
      board_rows: board.length,
      watchlist_total: snapshot.watchlist.length,
      model: {
        peer_multiple_note: 'Median market-cap / TVL of the token-bearing protocols in the same category, clamped to 0.03–1.20; global median when a category has no priced peer.',
        growth_note: '1 + change_7d / 250, clamped to 0.80–1.40; a null 7-day change counts as 1.00.',
        maturity_note: '1.00 at listing, +0.10 over four years with no token; 0.95 when no listing date is reported.',
        reach_note: '1 + 0.04 per extra chain, capped at five extra chains.',
      },
    },
    rows: board,
  };
  return { board, radar };
}

function farmStepsFor(row: Omit<BoardRow, 'rank' | 'farm_steps'>, snapshot: Snapshot): string[] {
  const p = snapshot.protocols.find((x) => x.slug === row.slug)!;
  return farmSteps(p);
}

/** The gate's own shape, checked before anything is written. Null when valid. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, not 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row names ${row.slug}, not a snapshot protocol`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank < 1 || !Number.isInteger(row.rank)) return `row ${row.slug} has rank ${row.rank}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1) return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    if (row.implied_value_usd >= prev) return `implied value rises at rank ${row.rank}`;
    prev = row.implied_value_usd;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps?.length ?? 0} farm steps`;
    }
    for (const step of row.farm_steps) {
      const t = step.trim();
      if (t.length < 20 || t.length > 600) return `row ${row.slug} has a farm step of ${t.length} characters`;
    }
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `ranks are not exactly 1 to ${board.length}`;
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}

/** window.RADAR for the dashboard: the board plus the model's own notes. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
