import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Database,
  Filter,
  RefreshCw,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';

const PRESET_FILTERS = [
  { id: 'all', label: 'All NSE EQ' },
  { id: 'gainers', label: 'Top Gainers' },
  { id: 'losers', label: 'Top Losers' },
  { id: 'rsi_bull', label: 'RSI 55–75' },
  { id: 'vol_spike', label: 'Vol Ratio ≥ 1.5x' },
  { id: 'above_sma50', label: 'Above 50-DMA' },
];

export default function App() {
  const [rows, setRows] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [lastImport, setLastImport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [search, setSearch] = useState('');
  const [selectedSector, setSelectedSector] = useState('ALL');
  const [preset, setPreset] = useState('all');
  const [minRsi, setMinRsi] = useState('');
  const [maxRsi, setMaxRsi] = useState('');
  const [sortBy, setSortBy] = useState('change_pct');
  const [sortDir, setSortDir] = useState('desc');

  const [selectedStock, setSelectedStock] = useState(null);
  const [priceHistory, setPriceHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  async function loadMarketData() {
    setLoading(true);
    setErrorMsg('');

    if (!isSupabaseConfigured || !supabase) {
      setErrorMsg(
        'Environment variables VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not set yet.'
      );
      setLoading(false);
      return;
    }

    try {
      const [stocksRes, indRes, secRes, logRes] = await Promise.all([
        supabase
          .from('stocks')
          .select('id, isin, nse_symbol, company_name, exchange, series, sector_id, is_active')
          .eq('is_active', true)
          .limit(3000),
        supabase
          .from('stock_indicators')
          .select(
            'stock_id, trade_date, close_price, prev_close, change_abs, change_pct, volume, value_cr, avg_vol_20d, vol_ratio_20d, high_52w, low_52w, sma_20, sma_50, sma_200, rsi_14'
          )
          .limit(3000),
        supabase.from('sectors').select('id, name, slug').order('name'),
        supabase
          .from('data_import_logs')
          .select('run_date, exchange_code, status, records_processed, completed_at')
          .order('id', { ascending: false })
          .limit(1),
      ]);

      if (stocksRes.error) throw stocksRes.error;
      if (indRes.error) throw indRes.error;

      const sectorMap = new Map((secRes.data || []).map((s) => [s.id, s.name]));
      const indMap = new Map((indRes.data || []).map((i) => [i.stock_id, i]));

      const merged = (stocksRes.data || [])
        .map((st) => {
          const ind = indMap.get(st.id) || {};
          return {
            ...st,
            sector_name: sectorMap.get(st.sector_id) || 'Unclassified',
            trade_date: ind.trade_date || null,
            close_price: ind.close_price != null ? Number(ind.close_price) : null,
            change_abs: ind.change_abs != null ? Number(ind.change_abs) : null,
            change_pct: ind.change_pct != null ? Number(ind.change_pct) : null,
            volume: ind.volume != null ? Number(ind.volume) : 0,
            value_cr: ind.value_cr != null ? Number(ind.value_cr) : 0,
            avg_vol_20d: ind.avg_vol_20d != null ? Number(ind.avg_vol_20d) : null,
            vol_ratio_20d: ind.vol_ratio_20d != null ? Number(ind.vol_ratio_20d) : null,
            high_52w: ind.high_52w != null ? Number(ind.high_52w) : null,
            low_52w: ind.low_52w != null ? Number(ind.low_52w) : null,
            sma_20: ind.sma_20 != null ? Number(ind.sma_20) : null,
            sma_50: ind.sma_50 != null ? Number(ind.sma_50) : null,
            sma_200: ind.sma_200 != null ? Number(ind.sma_200) : null,
            rsi_14: ind.rsi_14 != null ? Number(ind.rsi_14) : null,
          };
        })
        .filter((item) => item.close_price !== null);

      setRows(merged);
      setSectors(secRes.data || []);
      setLastImport(logRes.data?.[0] || null);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load market data from Supabase.');
    } finally {
      setLoading(false);
    }
  }

  async function openStockDetail(stock) {
    setSelectedStock(stock);
    setPriceHistory([]);
    if (!supabase) return;

    setHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from('daily_prices')
        .select('trade_date, open_price, high_price, low_price, close_price, volume')
        .eq('stock_id', stock.id)
        .order('trade_date', { ascending: false })
        .limit(30);

      if (!error && data) {
        setPriceHistory(data);
      }
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    loadMarketData();
  }, []);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minR = minRsi !== '' ? Number(minRsi) : null;
    const maxR = maxRsi !== '' ? Number(maxRsi) : null;

    const list = rows.filter((r) => {
      if (q) {
        const symMatch = (r.nse_symbol || '').toLowerCase().includes(q);
        const nameMatch = (r.company_name || '').toLowerCase().includes(q);
        if (!symMatch && !nameMatch) return false;
      }

      if (selectedSector !== 'ALL' && r.sector_name !== selectedSector) {
        return false;
      }

      if (preset === 'gainers' && !(r.change_pct > 0)) return false;
      if (preset === 'losers' && !(r.change_pct < 0)) return false;
      if (
        preset === 'rsi_bull' &&
        (r.rsi_14 == null || r.rsi_14 < 55 || r.rsi_14 > 75)
      ) {
        return false;
      }
      if (
        preset === 'vol_spike' &&
        (r.vol_ratio_20d == null || r.vol_ratio_20d < 1.5)
      ) {
        return false;
      }
      if (
        preset === 'above_sma50' &&
        (r.sma_50 == null || r.close_price == null || r.close_price <= r.sma_50)
      ) {
        return false;
      }

      if (minR != null && (r.rsi_14 == null || r.rsi_14 < minR)) return false;
      if (maxR != null && (r.rsi_14 == null || r.rsi_14 > maxR)) return false;

      return true;
    });

    list.sort((a, b) => {
      const av = a[sortBy] ?? -Infinity;
      const bv = b[sortBy] ?? -Infinity;
      if (av === bv) return 0;
      return sortDir === 'asc' ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
    });

    return list;
  }, [rows, search, selectedSector, preset, minRsi, maxRsi, sortBy, sortDir]);

  const latestTradeDate = rows[0]?.trade_date || lastImport?.run_date || '—';
  const advancers = rows.filter((r) => (r.change_pct ?? 0) > 0).length;
  const decliners = rows.filter((r) => (r.change_pct ?? 0) < 0).length;

  function toggleSort(col) {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  }

  return (
    <div className="min-h-screen bg-[#0b0f17] text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#0b0f17]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">
                  GrowWithNilesh
                </span>
                <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400 ring-1 ring-emerald-500/20">
                  NSE EOD
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Research Smarter. Discover Opportunities.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadMarketData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        {/* Market Pulse Strip */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Stocks Tracked</span>
              <Database className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-white">
              {rows.length.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              EOD Date: {latestTradeDate}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Advances</span>
              <ArrowUpRight className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-emerald-400">
              {advancers.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">Positive close</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Declines</span>
              <ArrowDownRight className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-rose-400">
              {decliners.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">Negative close</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Screener Matches</span>
              <Activity className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-white">
              {filteredRows.length.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Pipeline: {lastImport?.status || 'READY'}
            </div>
          </div>
        </section>

        {/* Error Alert */}
        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Screener Controls */}
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search symbol or company (e.g. RELIANCE, TCS, HDFCBANK)..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <select
              value={selectedSector}
              onChange={(e) => setSelectedSector(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Sectors</option>
              {sectors.map((sec) => (
                <option key={sec.id} value={sec.name}>
                  {sec.name}
                </option>
              ))}
            </select>
          </div>

          {/* Preset Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
              <Filter className="h-3.5 w-3.5" /> Scans:
            </span>
            {PRESET_FILTERS.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* RSI Range */}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-300">
            <span className="text-slate-400">RSI (14) Range:</span>
            <input
              type="number"
              min="0"
              max="100"
              value={minRsi}
              onChange={(e) => setMinRsi(e.target.value)}
              placeholder="Min (e.g. 50)"
              className="w-28 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
            <span className="text-slate-500">to</span>
            <input
              type="number"
              min="0"
              max="100"
              value={maxRsi}
              onChange={(e) => setMaxRsi(e.target.value)}
              placeholder="Max (e.g. 75)"
              className="w-28 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </section>

        {/* Screener Table */}
        <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/80 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-3 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('close_price')} className="hover:text-white">
                      LTP (₹)
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('change_pct')} className="hover:text-white">
                      Chg %
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('rsi_14')} className="hover:text-white">
                      RSI 14
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('vol_ratio_20d')} className="hover:text-white">
                      Vol Ratio
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('value_cr')} className="hover:text-white">
                      Value (₹ Cr)
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="px-4 py-10 text-center text-slate-400">
                      Loading NSE market data from Supabase...
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-4 py-10 text-center text-slate-400">
                      No matching stocks found for the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredRows.slice(0, 150).map((stock) => {
                    const chg = stock.change_pct ?? 0;
                    const isPos = chg > 0;
                    const isNeg = chg < 0;
                    return (
                      <tr
                        key={stock.id}
                        onClick={() => openStockDetail(stock)}
                        className="cursor-pointer transition hover:bg-slate-800/50"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{stock.nse_symbol}</div>
                          <div className="max-w-[200px] truncate text-xs text-slate-400">
                            {stock.company_name}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-medium text-white">
                          {stock.close_price != null
                            ? `₹${stock.close_price.toLocaleString('en-IN', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`
                            : '—'}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-semibold ${
                            isPos
                              ? 'text-emerald-400'
                              : isNeg
                              ? 'text-rose-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {stock.change_pct != null
                            ? `${isPos ? '+' : ''}${stock.change_pct.toFixed(2)}%`
                            : '—'}
                        </td>
                        <td className="px-3 py-3 text-right text-slate-200">
                          {stock.rsi_14 != null ? stock.rsi_14.toFixed(1) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right text-slate-200">
                          {stock.vol_ratio_20d != null
                            ? `${stock.vol_ratio_20d.toFixed(2)}x`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-300">
                          {stock.value_cr != null
                            ? `₹${stock.value_cr.toFixed(1)} Cr`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="pb-6 text-center text-xs text-slate-500">
          GrowWithNilesh • Market research & screening utility for educational purposes.
        </footer>
      </main>

      {/* Stock Detail Drawer / Modal */}
      {selectedStock && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/70 p-3 sm:items-center">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-white">
                    {selectedStock.nse_symbol}
                  </h2>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    {selectedStock.sector_name}
                  </span>
                </div>
                <p className="text-xs text-slate-400">{selectedStock.company_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStock(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-lg bg-slate-950/80 p-3">
                <div className="text-slate-400">Close Price</div>
                <div className="mt-1 text-sm font-bold text-white">
                  ₹{selectedStock.close_price?.toFixed(2) ?? '—'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-3">
                <div className="text-slate-400">52W High / Low</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  ₹{selectedStock.high_52w ?? '—'} / ₹{selectedStock.low_52w ?? '—'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-3">
                <div className="text-slate-400">RSI (14)</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {selectedStock.rsi_14 ?? '—'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-3">
                <div className="text-slate-400">20-DMA</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {selectedStock.sma_20 ?? '—'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-3">
                <div className="text-slate-400">50-DMA</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {selectedStock.sma_50 ?? '—'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-3">
                <div className="text-slate-400">200-DMA</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {selectedStock.sma_200 ?? '—'}
                </div>
              </div>
            </div>

            <div className="mt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Daily Prices
              </h3>
              {historyLoading ? (
                <p className="text-xs text-slate-400">Loading recent sessions...</p>
              ) : priceHistory.length === 0 ? (
                <p className="text-xs text-slate-400">No historical rows available yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950 text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2 text-right">Open</th>
                        <th className="px-3 py-2 text-right">High</th>
                        <th className="px-3 py-2 text-right">Low</th>
                        <th className="px-3 py-2 text-right">Close</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {priceHistory.map((p) => (
                        <tr key={p.trade_date}>
                          <td className="px-3 py-2 text-slate-300">{p.trade_date}</td>
                          <td className="px-3 py-2 text-right text-slate-300">
                            {Number(p.open_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-300">
                            {Number(p.high_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-300">
                            {Number(p.low_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-white">
                            {Number(p.close_price).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
