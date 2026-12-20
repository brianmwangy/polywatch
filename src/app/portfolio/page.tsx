'use client';

import { useMemo, useRef, useState } from 'react';
import { useFeed, usePortfolio } from '@/lib/hooks';
import { parsePositions, totals, valuePosition } from '@/lib/portfolio';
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
  const { positions, remove, replaceAll } = usePortfolio();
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

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1400px] mx-auto">
      <section className="grid grid-cols-2 md:grid-cols-4 gap-2" aria-label="Portfolio totals">
        <Tile label="POSITIONS" value={String(positions.length)} />
        <Tile label="COST" value={usd(t.cost, false)} />
        <Tile label="VALUE NOW" value={usd(t.value, false)} />
        <Tile
          label="P&L"
          value={`${usd(t.pnl, false)}${t.cost ? ` (${((t.pnl / t.cost) * 100).toFixed(1)}%)` : ''}`}
          tone={tone(t.pnl)}
        />
      </section>

      {(error || t.unpriced > 0) && positions.length > 0 && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          {error ? `PRICE FEED PROBLEM: ${error}. ` : ''}
          {t.unpriced > 0 && `${t.unpriced} position(s) could not be priced and are left out of value and P&L.`}
        </div>
      )}

      <div className="panel">
        <div className="panel-header justify-between">
          <span className="flex items-center gap-2">
            <span className="status-dot" />
            PAPER PORTFOLIO
          </span>
          <span className="flex gap-2 normal-case tracking-normal font-normal">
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
        {importMsg && <div className="px-3 py-2 text-[13px] text-(--text-secondary)" role="status">{importMsg}</div>}

        {positions.length === 0 ? (
          <div className="p-6 text-center text-[14px] text-(--text-secondary)">
            No positions yet. Open a market on the Markets page and press LOG to record a paper position.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead className="text-[12px] text-(--text-secondary) text-left">
                <tr className="border-b border-(--border-color)">
                  <th className="px-3 py-2 font-normal">MARKET</th>
                  <th className="px-3 py-2 font-normal">SIDE</th>
                  <th className="px-3 py-2 font-normal text-right">ENTRY</th>
                  <th className="px-3 py-2 font-normal text-right">NOW</th>
                  <th className="px-3 py-2 font-normal text-right">SHARES</th>
                  <th className="px-3 py-2 font-normal text-right">COST</th>
                  <th className="px-3 py-2 font-normal text-right">VALUE</th>
                  <th className="px-3 py-2 font-normal text-right">P&amp;L</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.position.id} className="data-row">
                    <td className="px-3 py-2 max-w-[380px]">
                      <a href={polymarketUrl(r.position.eventSlug)} target="_blank" rel="noopener noreferrer" className="hover:text-(--accent)">
                        {r.position.title}
                      </a>
                      <div className="text-[12px] text-(--text-secondary)">
                        {new Date(r.position.openedAt).toLocaleDateString()}
                        {r.closed && ' · CLOSED'}
                        {r.position.note && ` · ${r.position.note}`}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`${r.position.outcome.toLowerCase() === 'no' ? 'chip-no' : 'chip-yes'} rounded px-1.5 py-0.5 text-[12px] font-bold`}>
                        {r.position.outcome}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{cents(r.position.entryPrice)}</td>
                    <td className="px-3 py-2 text-right">{r.price === null ? '—' : cents(r.price)}</td>
                    <td className="px-3 py-2 text-right">{r.position.shares.toFixed(1)}</td>
                    <td className="px-3 py-2 text-right">{usd(r.cost, false)}</td>
                    <td className="px-3 py-2 text-right">{r.value === null ? '—' : usd(r.value, false)}</td>
                    <td className="px-3 py-2 text-right font-bold" style={{ color: tone(r.pnl) }}>
                      {r.pnl === null ? '—' : `${usd(r.pnl, false)}`}
                      {r.pnlPct !== null && <div className="text-[12px] font-normal">{(r.pnlPct * 100).toFixed(1)}%</div>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => remove(r.position.id)}
                        className="text-[12px] text-(--text-secondary) hover:text-(--red)"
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
        )}
      </div>

      <p className="text-[12px] text-(--text-secondary) px-1">
        Positions live in this browser only (export to back them up). Values use Polymarket&apos;s current price for your side, so
        a resolved market shows 100¢ or 0¢. {lastUpdated ? `Prices updated ${lastUpdated.toLocaleTimeString()}.` : ''}
      </p>
    </main>
  );
}
