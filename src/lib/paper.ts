// PolyWatch's own paper trade: a virtual bankroll that follows the analysts'
// blended estimates by fixed rules, so the advice is tested with (pretend)
// money. Pure: the ledger in, the ledger out. scripts/paper.ts runs it after
// each analyst run in GitHub Actions and publishes published/paper/. Tested in
// tests/paper.test.mjs. No real orders, ever: PolyWatch has no wallet.
//
// Rules (v1, set before the first trade; changes are logged in `rulesLog`):
// - Enter where the blended estimate beats the price we would pay (the ask) by
//   at least MIN_EDGE, with medium or high confidence, not unstable, priced
//   between MIN_PRICE and MAX_PRICE, liquidity >= MIN_LIQUIDITY, closing within
//   the trade window.
// - Size: quarter Kelly on current equity, capped at MAX_STAKE_PCT, at least
//   MIN_STAKE; total open cost <= MAX_EXPOSURE_PCT of equity; at most
//   MAX_PER_EVENT positions in one event; one position per market.
// - Exit: settle at $1 / $0 when the market resolves; sell at the bid when
//   PolyWatch's estimate falls EXIT_EDGE below the bid (the thesis broke) or the
//   price reaches TAKE_PROFIT; mark everything to market at the end date.

import type { Confidence, Estimate, PwMarket } from './types.ts';
import { freshnessOf } from './insights.ts';
import { passedChecks } from './validator.ts';
import type { WatchlistId } from './watchlists.ts';

export const PAPER = {
  start: '2026-12-24T00:00:00Z',
  end: '2027-01-24T00:00:00Z',
  bankroll: 1000,
  minEdge: 0.06,
  minPrice: 0.05,
  maxPrice: 0.95,
  minLiquidity: 5_000,
  kellyFraction: 0.25,
  maxStakePct: 0.05,
  minStake: 5,
  maxExposurePct: 0.6,
  maxPerEvent: 2,
  exitEdge: 0.03,
  takeProfit: 0.97,
  /** When the book has no bid/ask, assume this much worse than the mid price. */
  slippage: 0.01,
  maxDays: 31,
};
export type PaperRules = typeof PAPER & {
  /** Only trade on estimates that are still current (see freshnessOf in insights.ts): added 2026-12-29 with the owner's yes. */
  freshOnly?: boolean;
  /** Skip estimates that failed the forecast validator (validator.ts): added 2026-12-29 with the owner's yes. */
  checkedOnly?: boolean;
  /** Settle only on Polymarket's own result: a proposed or disputed one waits (track.ts resolution): added 2026-12-29 with the owner's yes. */
  officialSettle?: boolean;
  /** At most this many open positions (the advisor book: 3). Unset = no limit. */
  maxOpen?: number;
  /** Judge the side priced inside minPrice..maxPrice (the advisor book), not only the side with the bigger edge. */
  sideInBand?: boolean;
  /** Skip a book wider than this (ask - bid on the side). */
  maxSpread?: number;
};

export type Side = 'yes' | 'no';

export interface PaperPosition {
  id: string;
  marketId: string;
  eventSlug: string;
  eventTitle: string;
  label: string;
  watchlist: WatchlistId;
  side: Side;
  shares: number;
  /** Price paid per share for the side held. */
  entry: number;
  cost: number;
  openedAt: string;
  runId: string;
  /** PolyWatch's probability for the side held, edge over the entry price, and confidence at entry. */
  p: number;
  edge: number;
  confidence: Confidence;
  rationale: string;
  endDate: string | null;
  /** Latest mark (side price) and when it was taken. */
  mark?: number;
  markedAt?: string;
}

export type ExitReason = 'won' | 'lost' | 'thesis broke' | 'take profit' | 'end of trial';

export interface ClosedTrade extends PaperPosition {
  exit: number;
  closedAt: string;
  reason: ExitReason;
  pnl: number;
}

export interface EquityPoint {
  at: string;
  cash: number;
  value: number;
  equity: number;
}

export interface RunLog {
  at: string;
  runId: string;
  opened: string[];
  closed: { id: string; reason: ExitReason; pnl: number }[];
  /** Why candidates were passed over, counted. */
  skipped: Record<string, number>;
  unpriced: number;
}

export interface Ledger {
  rules: PaperRules;
  rulesLog: { at: string; change: string }[];
  startedAt: string;
  cash: number;
  open: PaperPosition[];
  closed: ClosedTrade[];
  equity: EquityPoint[];
  runs: RunLog[];
  /** Run ids already traded on, so a re-run never trades the same run twice. */
  seenRuns: string[];
  finished?: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

export function newLedger(now: number, rules: PaperRules = PAPER): Ledger {
  return { rules, rulesLog: [{ at: new Date(now).toISOString(), change: 'v1 rules set before the first trade' }], startedAt: new Date(now).toISOString(), cash: rules.bankroll, open: [], closed: [], equity: [], runs: [], seenRuns: [] };
}

/** Prices for one side of a market: what we pay (ask), what we get (bid), and the mid. */
export function sidePrices(m: PwMarket, side: Side, slip = PAPER.slippage): { ask: number; bid: number; mid: number } {
  const yesMid = m.yes;
  const yesAsk = m.bestAsk ?? Math.min(0.999, yesMid + slip);
  const yesBid = m.bestBid ?? Math.max(0.001, yesMid - slip);
  if (side === 'yes') return { ask: yesAsk, bid: yesBid, mid: yesMid };
  return { ask: 1 - yesBid, bid: 1 - yesAsk, mid: 1 - yesMid };
}

/** Settled: closed and at (or within a cent of) $1 / $0. Returns the side's payout per share, or null. */
export function settlement(m: PwMarket, side: Side, official = false): number | null {
  if (!m.closed) return null;
  if (official && (m.settlement === 'proposed' || m.settlement === 'disputed')) return null;
  if (m.yes >= 0.99) return side === 'yes' ? 1 : 0;
  if (m.yes <= 0.01) return side === 'yes' ? 0 : 1;
  return null;
}

export function kellyStake(p: number, price: number, equity: number, rules: PaperRules = PAPER): number {
  if (price <= 0 || price >= 1 || p <= price) return 0;
  const f = ((p - price) / (1 - price)) * rules.kellyFraction;
  return Math.min(equity * rules.maxStakePct, equity * f);
}

export function openValue(open: PaperPosition[]): { value: number; unpriced: number } {
  let value = 0;
  let unpriced = 0;
  for (const p of open) {
    if (p.mark === undefined) unpriced++;
    else value += p.shares * p.mark;
  }
  return { value, unpriced };
}

/**
 * One step of the trial: mark, settle and exit what is held, then open new
 * positions from this run's blended estimates. `markets` must include every
 * held market and every estimated one (fetched by id, open or closed).
 */
export function stepLedger(prev: Ledger, run: { id: string; estimates: Estimate[] }, markets: PwMarket[], now: number): Ledger {
  const L: Ledger = structuredClone(prev);
  const rules = L.rules;
  const at = new Date(now).toISOString();
  const byId = new Map(markets.map(m => [m.id, m]));
  const est = new Map(run.estimates.map(e => [e.marketId, e]));
  const log: RunLog = { at, runId: run.id, opened: [], closed: [], skipped: {}, unpriced: 0 };
  const skip = (why: string) => (log.skipped[why] = (log.skipped[why] ?? 0) + 1);
  const ended = now >= Date.parse(rules.end);

  const close = (pos: PaperPosition, exit: number, reason: ExitReason) => {
    const pnl = r2(pos.shares * exit - pos.cost);
    L.cash = r2(L.cash + pos.shares * exit);
    L.closed.push({ ...pos, exit: r4(exit), closedAt: at, reason, pnl });
    log.closed.push({ id: pos.id, reason, pnl });
  };

  // 1. Held positions: settle, exit or mark.
  const keep: PaperPosition[] = [];
  for (const pos of L.open) {
    const m = byId.get(pos.marketId);
    if (!m) {
      log.unpriced++;
      keep.push(pos);
      continue;
    }
    const paid = settlement(m, pos.side, rules.officialSettle);
    if (paid !== null) {
      close(pos, paid, paid === 1 ? 'won' : 'lost');
      continue;
    }
    const { bid, mid } = sidePrices(m, pos.side, rules.slippage);
    pos.mark = r4(mid);
    pos.markedAt = at;
    if (m.closed) {
      keep.push(pos); // closed but not settled yet: wait for the result
      continue;
    }
    if (ended) {
      close(pos, bid, 'end of trial');
      continue;
    }
    const e = est.get(pos.marketId);
    const pNow = e ? (pos.side === 'yes' ? e.probability : 1 - e.probability) : null;
    if (bid >= rules.takeProfit) close(pos, bid, 'take profit');
    else if (pNow !== null && pNow < bid - rules.exitEdge) close(pos, bid, 'thesis broke');
    else keep.push(pos);
  }
  L.open = keep;

  // 2. New positions, once per run, only during the trial.
  const fresh = !L.seenRuns.includes(run.id);
  if (fresh && !ended && now >= Date.parse(rules.start)) {
    L.seenRuns.push(run.id);
    const equityNow = L.cash + openValue(L.open).value;
    const candidates = run.estimates
      .map(e => {
        const m = byId.get(e.marketId);
        if (!m) return null;
        const yes = sidePrices(m, 'yes', rules.slippage);
        const no = sidePrices(m, 'no', rules.slippage);
        const eYes = e.probability - yes.ask;
        const eNo = 1 - e.probability - no.ask;
        let side: Side = eYes >= eNo ? 'yes' : 'no';
        // A band book (the advisor's 60-84¢) judges the side that is in its band, not just the bigger edge.
        if (rules.sideInBand) {
          const inBand = (x: number) => x >= rules.minPrice && x <= rules.maxPrice;
          if (inBand(yes.ask) && !inBand(no.ask)) side = 'yes';
          else if (inBand(no.ask) && !inBand(yes.ask)) side = 'no';
        }
        return { e, m, side, price: side === 'yes' ? yes.ask : no.ask, p: side === 'yes' ? e.probability : 1 - e.probability, edge: side === 'yes' ? eYes : eNo };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => b.edge - a.edge);
    let exposure = L.open.reduce((s, p) => s + p.cost, 0);
    for (const c of candidates) {
      const { e, m } = c;
      const days = m.endDate ? (Date.parse(m.endDate) - now) / 86_400_000 : Infinity;
      if (m.closed) skip('closed');
      else if (L.open.some(p => p.marketId === m.id)) skip('already held');
      else if (log.closed.some(x => x.id.endsWith(`:${m.id}`))) skip('exited this run');
      else if (rules.freshOnly && freshnessOf(e, m.yes, now).status !== 'current') skip('estimate not current');
      else if (rules.checkedOnly && !passedChecks(e)) skip('failed forecast checks');
      else if (c.edge < rules.minEdge) skip('edge too small');
      else if (e.confidence === 'low' || e.unstable) skip('low confidence or unstable');
      else if (c.price < rules.minPrice || c.price > rules.maxPrice) skip('price out of range');
      else if (m.liquidity < rules.minLiquidity) skip('thin liquidity');
      else if (rules.maxSpread !== undefined && c.price - sidePrices(m, c.side, rules.slippage).bid > rules.maxSpread) skip('wide spread');
      else if (!(days > 0 && days <= rules.maxDays)) skip('closes outside the window');
      else if (L.open.filter(p => p.eventSlug === e.eventSlug).length >= rules.maxPerEvent) skip('event limit');
      else if (rules.maxOpen !== undefined && L.open.length >= rules.maxOpen) skip('position limit');
      else {
        const stake = r2(Math.min(kellyStake(c.p, c.price, equityNow, rules), L.cash, equityNow * rules.maxExposurePct - exposure));
        if (stake < rules.minStake) {
          skip(exposure >= equityNow * rules.maxExposurePct - rules.minStake ? 'exposure limit' : 'stake too small');
          continue;
        }
        const pos: PaperPosition = {
          id: `${run.id}:${m.id}`,
          marketId: m.id,
          eventSlug: e.eventSlug,
          eventTitle: e.eventTitle,
          label: e.label,
          watchlist: e.watchlist,
          side: c.side,
          shares: r4(stake / c.price),
          entry: r4(c.price),
          cost: stake,
          openedAt: at,
          runId: run.id,
          p: r4(c.p),
          edge: r4(c.edge),
          confidence: e.confidence,
          rationale: e.rationale,
          endDate: m.endDate,
          mark: r4(sidePrices(m, c.side, rules.slippage).mid),
          markedAt: at,
        };
        L.cash = r2(L.cash - stake);
        exposure += stake;
        L.open.push(pos);
        log.opened.push(pos.id);
      }
    }
  }

  const { value, unpriced } = openValue(L.open);
  L.equity.push({ at, cash: L.cash, value: r2(value), equity: r2(L.cash + value) });
  log.unpriced = Math.max(log.unpriced, unpriced);
  L.runs.push(log);
  if (ended && L.open.every(p => byId.get(p.marketId)?.closed)) L.finished = L.finished ?? at;
  return L;
}

export interface Bucket {
  key: string;
  trades: number;
  wins: number;
  pnl: number;
  staked: number;
}

function bucketBy(trades: ClosedTrade[], key: (t: ClosedTrade) => string): Bucket[] {
  const m = new Map<string, Bucket>();
  for (const t of trades) {
    const k = key(t);
    const b = m.get(k) ?? { key: k, trades: 0, wins: 0, pnl: 0, staked: 0 };
    b.trades++;
    if (t.pnl > 0) b.wins++;
    b.pnl = r2(b.pnl + t.pnl);
    b.staked = r2(b.staked + t.cost);
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.pnl - a.pnl);
}

export function edgeBucket(edge: number): string {
  return edge >= 0.15 ? 'edge 15+ pts' : edge >= 0.1 ? 'edge 10-15 pts' : 'edge 6-10 pts';
}

export interface PaperStats {
  equity: number;
  returnPct: number;
  cash: number;
  openCost: number;
  openValue: number;
  unpriced: number;
  realized: number;
  unrealized: number;
  closed: number;
  wins: number;
  winRate: number | null;
  /** Brier score of the probabilities behind settled trades (lower is better; 0.25 = coin flip). */
  brier: number | null;
  maxDrawdownPct: number;
  byWatchlist: Bucket[];
  byConfidence: Bucket[];
  byEdge: Bucket[];
  byReason: Bucket[];
}

export function paperStats(L: Ledger): PaperStats {
  const { value, unpriced } = openValue(L.open);
  const openCost = L.open.reduce((s, p) => s + p.cost, 0);
  const pricedCost = L.open.filter(p => p.mark !== undefined).reduce((s, p) => s + p.cost, 0);
  const equity = L.cash + value;
  const settled = L.closed.filter(t => t.reason === 'won' || t.reason === 'lost');
  let peak = L.rules.bankroll;
  let dd = 0;
  for (const pt of L.equity) {
    peak = Math.max(peak, pt.equity);
    dd = Math.max(dd, (peak - pt.equity) / peak);
  }
  const wins = L.closed.filter(t => t.pnl > 0).length;
  return {
    equity: r2(equity),
    returnPct: r4((equity - L.rules.bankroll) / L.rules.bankroll),
    cash: L.cash,
    openCost: r2(openCost),
    openValue: r2(value),
    unpriced,
    realized: r2(L.closed.reduce((s, t) => s + t.pnl, 0)),
    unrealized: r2(value - pricedCost),
    closed: L.closed.length,
    wins,
    winRate: L.closed.length ? r4(wins / L.closed.length) : null,
    brier: settled.length ? r4(settled.reduce((s, t) => s + (t.p - (t.reason === 'won' ? 1 : 0)) ** 2, 0) / settled.length) : null,
    maxDrawdownPct: r4(dd),
    byWatchlist: bucketBy(L.closed, t => t.watchlist),
    byConfidence: bucketBy(L.closed, t => t.confidence),
    byEdge: bucketBy(L.closed, t => edgeBucket(t.edge)),
    byReason: bucketBy(L.closed, t => t.reason),
  };
}

const usd = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;
const pc = (n: number) => `${(n * 100).toFixed(1)}%`;

/**
 * The lessons draft, rewritten after every run from the ledger alone: where
 * the money was made and lost, and rule changes worth trying. Suggestions are
 * drafts for the owner to accept; the rules only change through `rulesLog`.
 */
export function lessons(L: Ledger, now: number, title = 'PolyWatch paper trade'): string {
  const s = paperStats(L);
  const day = Math.max(0, Math.floor((now - Date.parse(L.rules.start)) / 86_400_000)) + 1;
  const total = Math.round((Date.parse(L.rules.end) - Date.parse(L.rules.start)) / 86_400_000);
  const out: string[] = [];
  out.push(`# ${title}: lessons draft`);
  out.push('');
  out.push(`Day ${Math.min(day, total)} of ${total} (${L.rules.start.slice(0, 10)} to ${L.rules.end.slice(0, 10)}). Updated ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC. Paper money only.`);
  out.push('');
  out.push(`## Where it stands`);
  out.push(
    `- Equity ${usd(s.equity)} from ${usd(L.rules.bankroll)} (${s.returnPct >= 0 ? '+' : ''}${pc(s.returnPct)}); cash ${usd(s.cash)}, ${L.open.length} open (${usd(s.openCost)} staked, marked ${usd(s.openValue)}${s.unpriced ? `, ${s.unpriced} unpriced` : ''}).`,
  );
  out.push(`- Realized ${usd(s.realized)} on ${s.closed} closed trade(s)${s.winRate !== null ? `, ${pc(s.winRate)} won` : ''}; unrealized ${usd(s.unrealized)}; worst drawdown ${pc(s.maxDrawdownPct)}.`);
  if (s.brier !== null) out.push(`- Brier score on settled trades: ${s.brier.toFixed(3)} (0.25 is a coin flip; lower is better).`);
  out.push('');

  const findings: string[] = [];
  const refinements: string[] = [];
  const name = (b: Bucket) => `${b.key} (${b.trades} trade${b.trades === 1 ? '' : 's'}, ${usd(b.pnl)})`;
  if (s.closed < 5) findings.push(`Too few closed trades (${s.closed}) to judge the rules yet: the findings below are early signs, not proof.`);
  const best = s.byWatchlist[0];
  const worst = s.byWatchlist.at(-1);
  if (best && best.pnl > 0) findings.push(`Best watchlist so far: ${name(best)}.`);
  if (worst && worst.pnl < 0) {
    findings.push(`Worst watchlist so far: ${name(worst)}.`);
    if (worst.trades >= 3 && worst.wins / worst.trades < 0.34) refinements.push(`Pause or raise the edge bar for ${worst.key}: ${worst.wins} of ${worst.trades} won.`);
  }
  const small = s.byEdge.find(b => b.key === 'edge 6-10 pts');
  const big = s.byEdge.find(b => b.key === 'edge 15+ pts');
  if (small && small.trades >= 3 && small.pnl < 0) refinements.push(`Small edges are losing (${name(small)}): try a minimum edge of 10 points.`);
  if (big && big.trades >= 3 && big.pnl < 0) refinements.push(`The biggest edges are losing (${name(big)}): the analysts may be overconfident when they disagree most with the market. Cap stakes on 15+ point edges, or require two runs agreeing.`);
  const high = s.byConfidence.find(b => b.key === 'high');
  const med = s.byConfidence.find(b => b.key === 'medium');
  if (high && med && high.trades >= 3 && med.trades >= 3 && high.pnl < med.pnl) findings.push(`High-confidence trades did worse than medium (${name(high)} vs ${name(med)}): confidence labels are not yet adding information.`);
  const broke = s.byReason.find(b => b.key === 'thesis broke');
  if (broke && broke.trades >= 3) {
    findings.push(`${broke.trades} trades were cut when the estimate fell below the price (${usd(broke.pnl)}).`);
    if (broke.pnl < 0 && broke.trades >= 0.4 * s.closed) refinements.push('Many trades are cut early at a loss: estimates swing between runs. Require the edge on two runs in a row before entering.');
  }
  if (s.brier !== null && s.brier > 0.25) refinements.push(`Settled-trade Brier ${s.brier.toFixed(3)} is worse than a coin flip: shrink estimates toward the market price (e.g. 50/50 blend) before sizing.`);
  if (s.maxDrawdownPct > 0.15) refinements.push(`Drawdown reached ${pc(s.maxDrawdownPct)}: halve the Kelly fraction until it recovers.`);
  const exposurePasses = L.runs.reduce((n, r) => n + (r.skipped['exposure limit'] ?? 0), 0);
  if (exposurePasses >= 5) findings.push(`The exposure cap blocked ${exposurePasses} otherwise valid entries: the book is fully used.`);
  const lowConfPasses = L.runs.reduce((n, r) => n + (r.skipped['low confidence or unstable'] ?? 0), 0);
  if (lowConfPasses >= 10) findings.push(`${lowConfPasses} candidates were skipped as low confidence or unstable: the analysts often lack evidence; more news per market may help.`);

  const losers = [...L.closed].sort((a, b) => a.pnl - b.pnl).filter(t => t.pnl < 0).slice(0, 3);
  out.push(`## What the trades say`);
  out.push(...(findings.length ? findings.map(f => `- ${f}`) : ['- Nothing to report yet.']));
  out.push('');
  if (losers.length) {
    out.push(`## Biggest losses, and the reasoning behind them`);
    for (const t of losers) out.push(`- ${t.eventTitle}${t.label !== t.eventTitle ? ` · ${t.label}` : ''}: ${t.side.toUpperCase()} at ${Math.round(t.entry * 100)}¢, PolyWatch ${Math.round(t.p * 100)}%, ${t.reason}, ${usd(t.pnl)}. Thesis: "${t.rationale.slice(0, 220)}"`);
    out.push('');
  }
  out.push(`## Refinements to consider`);
  out.push(...(refinements.length ? refinements.map(f => `- ${f}`) : ['- None yet: keep the rules fixed until there are enough settled trades to judge them.']));
  out.push('');
  out.push(`## Rule changes`);
  for (const c of L.rulesLog) out.push(`- ${c.at.slice(0, 10)}: ${c.change}`);
  return `${out.join('\n')}\n`;
}
