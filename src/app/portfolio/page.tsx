'use client';

import { useMemo, useRef, useState } from 'react';
import { useFeed, usePortfolio } from '@/lib/hooks';
import { closePosition, parsePositions, reopenPosition, totals, valuePosition, type Valued } from '@/lib/portfolio';
import AddPosition from '@/components/AddPosition';
import AdvisorPanel from '@/components/AdvisorPanel';
import type { PricesResponse } from '@/lib/types';
import { cents, polymarketUrl, usd } from '@/lib/format';

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="panel px-3 py-2">
      <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">{label}</div>
      <div className="text-[20px] font-bold" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
    </div>
  );
}

const tone = (v: number | null) => (v === null || v === 0 ? undefined : v > 0 ? 'var(--green)' : 'var(--red)');

export default function PortfolioPage() {
  const { positions, remove, replaceAll, update } = usePortfolio();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [selling, setSelling] = useState<string | null>(null);
  const [exitPrice, setExitPrice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const ids = useMemo(() => [...new Set(positions.map(p => p.marketId))].sort().join(','), [positions]);
  const { data, error, lastUpdated } = useFeed<PricesResponse>(ids ? `/api/prices?ids=${ids}` : null, 60_000);

  const byId = useMemo(() => new Map((data?.markets ?? []).map(m => [m.id, m])), [data]);
  const rows = useMemo(
    () =>
      positions
        .map(p => valuePosition(p, byId.get(p.marketId)))
        .sort((a, b) => Date.parse(b.position.openedAt) - Date.parse(a.position.openedAt)),
    [positions, byId],
  );
  const t = totals(rows);
  const open = rows.filter(r => !r.realized);
  const done = rows.filter(r => r.realized);
  const pctOf = (v: number, base: number) => (base ? ` (${v >= 0 ? '+' : ''}${((v / base) * 100).toFixed(1)}%)` : '');

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(positions, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `polywatch-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file: File) => {
    const parsed = parsePositions(await file.text());
    if (!parsed.length) {
      setImportMsg('No valid positions found in that file. Nothing changed.');
      return;
    }
    const have = new Set(positions.map(p => p.id));
    const added = parsed.filter(p => !have.has(p.id));
    replaceAll([...positions, ...added]);
    setImportMsg(`Imported ${added.length} position(s); ${parsed.length - added.length} already here.`);
  };

  const statusChip = (r: Valued) =>
    r.status === 'open' ? null : (
      <span
        className="ml-1 rounded px-1 text-[11px] font-bold"
        style={{ color: r.status === 'won' ? 'var(--green)' : r.status === 'lost' ? 'var(--red)' : 'var(--text-secondary)' }}
      >
        {r.status.toUpperCase()}
      </span>
    );

  const table = (list: Valued[], closedTable: boolean) => (
    <div className="overflow-x-auto">
      <table className="w-full text-[14px]">
        <thead className="text-[12px] text-(--text-secondary) text-left">
          <tr className="border-b border-(--border-color)">
            <th className="px-3 py-2 font-normal">MARKET</th>
            <th className="px-3 py-2 font-normal">SIDE</th>
            <th className="px-3 py-2 font-normal text-right">PLACED</th>
            <th className="px-3 py-2 font-normal text-right">PAID</th>
            <th className="px-3 py-2 font-normal text-right">{closedTable ? 'EXIT' : 'NOW'}</th>
            <th className="px-3 py-2 font-normal text-right">{closedTable ? 'RETURNED' : 'VALUE'}</th>
            <th className="px-3 py-2 font-normal text-right">P&amp;L</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {list.map(r => (
            <tr key={r.position.id} className="data-row align-top">
              <td className="px-3 py-2 max-w-[380px]">
                <a href={polymarketUrl(r.position.eventSlug)} target="_blank" rel="noopener noreferrer" className="hover:text-(--accent)">
                  {r.position.title}
                </a>
                <div className="text-[12px] text-(--text-secondary)">
                  {new Date(r.position.openedAt).toLocaleDateString()}
                  {r.position.closedAt && ` → ${new Date(r.position.closedAt).toLocaleDateString()}`}
                  {r.closed && r.status === 'open' && ' · MARKET CLOSED, NOT YET SETTLED'}
                  {r.position.note && ` · ${r.position.note}`}
                </div>
                {selling === r.position.id && (
                  <form
                    className="mt-2 flex flex-wrap items-center gap-2 text-[13px]"
                    onSubmit={e => {
                      e.preventDefault();
                      const p = parseFloat(exitPrice) / 100;
                      if (!(p >= 0 && p <= 1)) return;
                      update(r.position.id, x => closePosition(x, p, new Date().toISOString()));
                      setSelling(null);
                    }}
                  >
                    <label className="flex items-center gap-1">
                      Sold at (¢)
                      <input
                        autoFocus
                        inputMode="decimal"
                        value={exitPrice}
                        onChange={e => setExitPrice(e.target.value)}
                        className="w-20 bg-(--bg-panel) border border-(--border-color) rounded px-2 py-0.5"
                      />
                    </label>
                    <button type="submit" className="px-2 py-0.5 rounded bg-(--accent) text-(--on-accent) font-bold">
                      Record sale
                    </button>
                    <button type="button" onClick={() => setSelling(null)} className="text-(--text-secondary)">
                      cancel
                    </button>
                  </form>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                <span className={`${r.position.outcome.toLowerCase() === 'no' ? 'chip-no' : 'chip-yes'} rounded px-1.5 py-0.5 text-[12px] font-bold`}>
                  {r.position.outcome}
                </span>
                {statusChip(r)}
              </td>
              <td className="px-3 py-2 text-right">{usd(r.cost, false)}</td>
              <td className="px-3 py-2 text-right">{cents(r.position.entryPrice)}</td>
              <td className="px-3 py-2 text-right">{r.price === null ? '—' : cents(r.price)}</td>
              <td className="px-3 py-2 text-right">{r.value === null ? '—' : usd(r.value, false)}</td>
              <td className="px-3 py-2 text-right font-bold" style={{ color: tone(r.pnl) }}>
                {r.pnl === null ? '—' : `${r.pnl >= 0 ? '+' : ''}${usd(r.pnl, false)}`}
                {r.pnlPct !== null && <div className="text-[12px] font-normal">{(r.pnlPct * 100).toFixed(1)}%</div>}
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap text-[12px]">
                {r.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelling(r.position.id);
                      setExitPrice(r.price === null ? '' : (r.price * 100).toFixed(1));
                    }}
                    className="mr-3 text-(--text-secondary) hover:text-(--accent)"
                  >
                    SOLD
                  </button>
                )}
                {r.status === 'sold' && (
                  <button type="button" onClick={() => update(r.position.id, reopenPosition)} className="mr-3 text-(--text-secondary) hover:text-(--accent)">
                    REOPEN
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => remove(r.position.id)}
                  className="text-(--text-secondary) hover:text-(--red)"
                  aria-label={`Remove ${r.position.title}`}
                >
                  REMOVE
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1400px] mx-auto">
      <section className="grid grid-cols-2 md:grid-cols-5 gap-2" aria-label="Portfolio totals">
        <Tile label="AT STAKE (OPEN)" value={usd(t.openCost, false)} />
        <Tile label="OPEN VALUE NOW" value={usd(t.openValue, false)} />
        <Tile label="UNREALIZED P&L" value={`${usd(t.unrealized, false)}${pctOf(t.unrealized, t.openCost)}`} tone={tone(t.unrealized)} />
        <Tile label="REALIZED P&L" value={usd(t.realized, false)} tone={tone(t.realized)} />
        <Tile
          label={`TOTAL P&L · ${t.wins}W ${t.losses}L`}
          value={`${usd(t.pnl, false)}${pctOf(t.pnl, t.cost)}`}
          tone={tone(t.pnl)}
        />
      </section>

      {(error || t.unpriced > 0) && positions.length > 0 && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          {error ? `PRICE FEED PROBLEM: ${error}. ` : ''}
          {t.unpriced > 0 && `${t.unpriced} position(s) could not be priced and are left out of value and P&L.`}
        </div>
      )}

      <AdvisorPanel rows={rows} />

      {added && (
        <div className="text-[13px] px-3 py-2 rounded-md chip-yes" role="status">
          Logged: {added}
        </div>
      )}

      <div className="panel">
        <div className="panel-header justify-between">
          <span className="flex items-center gap-2">
            <span className="status-dot" />
            OPEN POSITIONS ({open.length})
          </span>
          <span className="flex gap-2 normal-case tracking-normal font-normal">
            <button
              type="button"
              onClick={() => {
                setAdding(a => !a);
                setAdded(null);
              }}
              aria-expanded={adding}
              className="px-2 py-0.5 rounded bg-(--accent) text-(--on-accent) font-bold"
            >
              {adding ? 'Close' : '+ Log a position'}
            </button>
            <button type="button" onClick={exportJson} disabled={!positions.length} className="px-2 py-0.5 rounded border border-(--border-color) text-(--text-secondary) hover:text-(--accent) disabled:opacity-40">
              Export
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="px-2 py-0.5 rounded border border-(--border-color) text-(--text-secondary) hover:text-(--accent)">
              Import
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) importJson(f);
                e.target.value = '';
              }}
            />
          </span>
        </div>
        {adding && (
          <div className="border-b border-(--border-color)">
            <AddPosition
              onDone={label => {
                setAdded(label);
                setAdding(false);
              }}
            />
          </div>
        )}
        {importMsg && <div className="px-3 py-2 text-[13px] text-(--text-secondary)" role="status">{importMsg}</div>}

        {open.length === 0 ? (
          <div className="p-6 text-center text-[14px] text-(--text-secondary)">
            No open positions. Press <b>+ Log a position</b>, find the market, and enter the amount you placed and the price you paid. You can also press
            LOG on any market in the Markets drawer.
          </div>
        ) : (
          table(open, false)
        )}
      </div>

      {done.length > 0 && (
        <div className="panel">
          <div className="panel-header">CLOSED POSITIONS ({done.length}): SOLD OR SETTLED</div>
          {table(done, true)}
        </div>
      )}

      <p className="text-[12px] text-(--text-secondary) px-1">
        PolyWatch only records what you placed on Polymarket; it never trades. Open positions are valued at Polymarket&apos;s current price for
        your side. Press SOLD when you sell early; settled markets close themselves at 100¢ or 0¢. Positions live in this browser only (export to
        back them up). {lastUpdated ? `Prices updated ${lastUpdated.toLocaleTimeString()}.` : ''}
      </p>
    </main>
  );
}
