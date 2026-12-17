import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  Info,
  Layers,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';

const WATCHLIST_STORAGE_KEY = 'growwithnilesh_watchlist_symbols_v1';
const INSIGHTS_STORAGE_KEY = 'growwithnilesh_market_insights_v1';

const EMPTY_FILTERS = {
  search: '',
  sector: 'ALL',
  minRsi: '',
  maxRsi: '',
  minVolRatio: '',
  maxVolRatio: '',
  minTurnoverCr: '',
  minChangePct: '',
  maxChangePct: '',
  aboveSma20: false,
  aboveSma50: false,
  aboveSma200: false,
  goldenAlign: false,
  near52wHighPct: '',
  near52wLowPct: '',
  scannerId: null,
  strategyId: null,
};

/**
 * 24 Technical Scanners across 5 institutional categories.
 * Every predicate evaluates live indicator fields from Supabase `stock_indicators`.
 */
const TECHNICAL_SCANNERS = [
  // 1. Momentum & RSI (5)
  {
    id: 'mom-rsi-bull',
    category: 'Momentum & RSI',
    name: 'RSI Bullish Zone (55–75)',
    shortDesc: 'Sustained bullish momentum without extreme overbought stretch.',
    ruleText: '55 <= rsi_14 <= 75',
    patch: { minRsi: '55', maxRsi: '75' },
    test: (r) => r.rsi_14 != null && r.rsi_14 >= 55 && r.rsi_14 <= 75,
  },
  {
    id: 'mom-rsi-breakout',
    category: 'Momentum & RSI',
    name: 'RSI 60+ Strength Surge',
    shortDesc: 'Strong buyers stepping in with RSI (14) at or above 60.',
    ruleText: 'rsi_14 >= 60',
    patch: { minRsi: '60', maxRsi: '' },
    test: (r) => r.rsi_14 != null && r.rsi_14 >= 60,
  },
  {
    id: 'mom-rsi-midline',
    category: 'Momentum & RSI',
    name: 'RSI Midline Cross (> 50)',
    shortDesc: 'Momentum shifting above the neutral 50 mark.',
    ruleText: 'rsi_14 > 50',
    patch: { minRsi: '50', maxRsi: '' },
    test: (r) => r.rsi_14 != null && r.rsi_14 > 50,
  },
  {
    id: 'mom-day-gain-3',
    category: 'Momentum & RSI',
    name: 'Strong Single-Day Gain (≥ +3%)',
    shortDesc: 'Wide-range positive session expansion on EOD close.',
    ruleText: 'change_pct >= 3.0%',
    patch: { minChangePct: '3' },
    test: (r) => r.change_pct != null && r.change_pct >= 3,
  },
  {
    id: 'mom-day-gain-5',
    category: 'Momentum & RSI',
    name: 'High-Velocity Gainers (≥ +5%)',
    shortDesc: 'Aggressive single-session price surge.',
    ruleText: 'change_pct >= 5.0%',
    patch: { minChangePct: '5' },
    test: (r) => r.change_pct != null && r.change_pct >= 5,
  },

  // 2. Moving Averages & Trend (5)
  {
    id: 'trend-above-50',
    category: 'Moving Averages & Trend',
    name: 'Above 50-DMA Trend',
    shortDesc: 'Closing price trading above its 50-day simple moving average.',
    ruleText: 'close_price > sma_50',
    patch: { aboveSma50: true },
    test: (r) => r.close_price != null && r.sma_50 != null && r.close_price > r.sma_50,
  },
  {
    id: 'trend-above-200',
    category: 'Moving Averages & Trend',
    name: 'Above 200-DMA Long-Term Trend',
    shortDesc: 'Primary long-term uptrend structure above 200-DMA.',
    ruleText: 'close_price > sma_200',
    patch: { aboveSma200: true },
    test: (r) => r.close_price != null && r.sma_200 != null && r.close_price > r.sma_200,
  },
  {
    id: 'trend-above-20',
    category: 'Moving Averages & Trend',
    name: 'Short-Term 20-DMA Support',
    shortDesc: 'Holding above the 20-day moving average.',
    ruleText: 'close_price > sma_20',
    patch: { aboveSma20: true },
    test: (r) => r.close_price != null && r.sma_20 != null && r.close_price > r.sma_20,
  },
  {
    id: 'trend-sma-stack',
    category: 'Moving Averages & Trend',
    name: 'Bullish SMA Stack (20 > 50 > 200)',
    shortDesc: 'Ordered moving average alignment across short, medium & long frames.',
    ruleText: 'sma_20 > sma_50 > sma_200',
    patch: { goldenAlign: true, aboveSma20: true },
    test: (r) =>
      r.sma_20 != null &&
      r.sma_50 != null &&
      r.sma_200 != null &&
      r.sma_20 > r.sma_50 &&
      r.sma_50 > r.sma_200,
  },
  {
    id: 'trend-50-above-200',
    category: 'Moving Averages & Trend',
    name: 'Medium > Long DMA (50 > 200)',
    shortDesc: '50-day average positioned above 200-day average.',
    ruleText: 'sma_50 > sma_200',
    patch: { goldenAlign: true },
    test: (r) => r.sma_50 != null && r.sma_200 != null && r.sma_50 > r.sma_200,
  },

  // 3. Volume & Liquidity (5)
  {
    id: 'vol-spike-15',
    category: 'Volume & Liquidity',
    name: 'Volume Spike (≥ 1.5x 20D Avg)',
    shortDesc: 'Session volume at least 1.5x its 20-day average.',
    ruleText: 'vol_ratio_20d >= 1.5x',
    patch: { minVolRatio: '1.5' },
    test: (r) => r.vol_ratio_20d != null && r.vol_ratio_20d >= 1.5,
  },
  {
    id: 'vol-spike-25',
    category: 'Volume & Liquidity',
    name: 'Heavy Volume Surge (≥ 2.5x 20D Avg)',
    shortDesc: 'Outsized institutional activity vs 20-day baseline.',
    ruleText: 'vol_ratio_20d >= 2.5x',
    patch: { minVolRatio: '2.5' },
    test: (r) => r.vol_ratio_20d != null && r.vol_ratio_20d >= 2.5,
  },
  {
    id: 'liq-val-25cr',
    category: 'Volume & Liquidity',
    name: 'Liquid Equities (≥ ₹25 Cr Value)',
    shortDesc: 'Filters for tradable turnover of at least ₹25 Crore.',
    ruleText: 'value_cr >= ₹25 Cr',
    patch: { minTurnoverCr: '25' },
    test: (r) => r.value_cr != null && r.value_cr >= 25,
  },
  {
    id: 'liq-val-100cr',
    category: 'Volume & Liquidity',
    name: 'High-Turnover Leaders (≥ ₹100 Cr)',
    shortDesc: 'Heavy rupee turnover participation on NSE.',
    ruleText: 'value_cr >= ₹100 Cr',
    patch: { minTurnoverCr: '100' },
    test: (r) => r.value_cr != null && r.value_cr >= 100,
  },
  {
    id: 'vol-bull-combo',
    category: 'Volume & Liquidity',
    name: 'Green Day + Vol Spike (≥ 1.5x)',
    shortDesc: 'Positive daily close backed by elevated volume.',
    ruleText: 'change_pct > 0 && vol_ratio_20d >= 1.5x',
    patch: { minChangePct: '0.01', minVolRatio: '1.5' },
    test: (r) =>
      r.change_pct != null &&
      r.change_pct > 0 &&
      r.vol_ratio_20d != null &&
      r.vol_ratio_20d >= 1.5,
  },

  // 4. Price Action & Breakouts (5)
  {
    id: 'pa-near-52w-high-2',
    category: 'Price Action & Breakouts',
    name: 'Within 2% of 52W High',
    shortDesc: 'Trading right near annual highs with strong relative strength.',
    ruleText: 'within 2% of high_52w',
    patch: { near52wHighPct: '2' },
    test: (r) =>
      r.close_price != null &&
      r.high_52w != null &&
      r.high_52w > 0 &&
      ((r.high_52w - r.close_price) / r.high_52w) * 100 <= 2,
  },
  {
    id: 'pa-near-52w-high-5',
    category: 'Price Action & Breakouts',
    name: 'Within 5% of 52W High',
    shortDesc: 'Leadership zone approaching 52-week highs.',
    ruleText: 'within 5% of high_52w',
    patch: { near52wHighPct: '5' },
    test: (r) =>
      r.close_price != null &&
      r.high_52w != null &&
      r.high_52w > 0 &&
      ((r.high_52w - r.close_price) / r.high_52w) * 100 <= 5,
  },
  {
    id: 'pa-50dma-vol-breakout',
    category: 'Price Action & Breakouts',
    name: '50-DMA Reclaim + Volume',
    shortDesc: 'Above 50-DMA with at least 1.3x volume ratio.',
    ruleText: 'close_price > sma_50 && vol_ratio_20d >= 1.3x',
    patch: { aboveSma50: true, minVolRatio: '1.3' },
    test: (r) =>
      r.close_price != null &&
      r.sma_50 != null &&
      r.close_price > r.sma_50 &&
      r.vol_ratio_20d != null &&
      r.vol_ratio_20d >= 1.3,
  },
  {
    id: 'pa-200dma-vol-breakout',
    category: 'Price Action & Breakouts',
    name: '200-DMA Trend + Volume',
    shortDesc: 'Above 200-DMA supported by above-average volume.',
    ruleText: 'close_price > sma_200 && vol_ratio_20d >= 1.3x',
    patch: { aboveSma200: true, minVolRatio: '1.3' },
    test: (r) =>
      r.close_price != null &&
      r.sma_200 != null &&
      r.close_price > r.sma_200 &&
      r.vol_ratio_20d != null &&
      r.vol_ratio_20d >= 1.3,
  },
  {
    id: 'pa-day-drop-3',
    category: 'Price Action & Breakouts',
    name: 'Sharp Single-Day Pullback (≤ -3%)',
    shortDesc: 'Stocks down 3% or more in the latest EOD session.',
    ruleText: 'change_pct <= -3.0%',
    patch: { maxChangePct: '-3' },
    test: (r) => r.change_pct != null && r.change_pct <= -3,
  },

  // 5. Volatility & Range (4)
  {
    id: 'volat-rsi-oversold-30',
    category: 'Volatility & Range',
    name: 'RSI Oversold (< 30)',
    shortDesc: 'Deep short-term momentum compression / oversold reading.',
    ruleText: 'rsi_14 < 30',
    patch: { maxRsi: '30', minRsi: '' },
    test: (r) => r.rsi_14 != null && r.rsi_14 < 30,
  },
  {
    id: 'volat-rsi-dip-40',
    category: 'Volatility & Range',
    name: 'RSI Pullback Zone (< 40)',
    shortDesc: 'Lower RSI regime useful for pullback mean-reversion watch.',
    ruleText: 'rsi_14 < 40',
    patch: { maxRsi: '40', minRsi: '' },
    test: (r) => r.rsi_14 != null && r.rsi_14 < 40,
  },
  {
    id: 'volat-near-52w-low-5',
    category: 'Volatility & Range',
    name: 'Within 5% of 52W Low',
    shortDesc: 'Trading near annual lows; monitor for support or weakness.',
    ruleText: 'within 5% above low_52w',
    patch: { near52wLowPct: '5' },
    test: (r) =>
      r.close_price != null &&
      r.low_52w != null &&
      r.low_52w > 0 &&
      ((r.close_price - r.low_52w) / r.low_52w) * 100 <= 5,
  },
  {
    id: 'volat-quiet-vol',
    category: 'Volatility & Range',
    name: 'Low-Volume Contraction (< 0.7x)',
    shortDesc: 'Subdued volume below 0.7x of 20-day average.',
    ruleText: 'vol_ratio_20d < 0.7x',
    patch: { maxVolRatio: '0.7' },
    test: (r) => r.vol_ratio_20d != null && r.vol_ratio_20d < 0.7,
  },
];

/**
 * 6 Institutional-Grade Investment Strategies evaluated dynamically against live DB rows.
 */
const INVESTMENT_STRATEGIES = [
  {
    id: 'strat-trend-stage2',
    code: 'STRATEGY 01',
    name: 'Trend Following / Stage 2 Momentum',
    horizon: '3–12 Months',
    badgeColor: 'text-emerald-400 bg-emerald-500/15 ring-emerald-500/30',
    summary:
      'Captures established uptrends where price holds above rising 50-DMA and 200-DMA with constructive RSI momentum.',
    criteriaLabel: 'Close > 50-DMA, Close > 200-DMA, RSI (14) ≥ 52, Turnover ≥ ₹15 Cr',
    patch: { aboveSma50: true, aboveSma200: true, minRsi: '52', minTurnoverCr: '15' },
    test: (r) =>
      r.close_price != null &&
      r.sma_50 != null &&
      r.sma_200 != null &&
      r.close_price > r.sma_50 &&
      r.close_price > r.sma_200 &&
      r.rsi_14 != null &&
      r.rsi_14 >= 52 &&
      (r.value_cr ?? 0) >= 15,
  },
  {
    id: 'strat-mean-reversion',
    code: 'STRATEGY 02',
    name: 'Mean Reversion / Oversold Bounce',
    horizon: '1–6 Weeks',
    badgeColor: 'text-sky-400 bg-sky-500/15 ring-sky-500/30',
    summary:
      'Tracks liquid equities in oversold RSI territory (< 35) for potential stabilization and reversion setups.',
    criteriaLabel: 'RSI (14) < 35, Turnover ≥ ₹10 Cr',
    patch: { maxRsi: '35', minRsi: '', minTurnoverCr: '10' },
    test: (r) => r.rsi_14 != null && r.rsi_14 < 35 && (r.value_cr ?? 0) >= 10,
  },
  {
    id: 'strat-high-vol-breakout',
    code: 'STRATEGY 03',
    name: 'High-Volume Breakout',
    horizon: '2–8 Weeks',
    badgeColor: 'text-amber-300 bg-amber-500/15 ring-amber-500/30',
    summary:
      'Focuses on positive-close movers backed by strong 20-day volume expansion (≥ 1.75x) and liquid turnover.',
    criteriaLabel: 'Vol Ratio ≥ 1.75x, Change % > 0, Turnover ≥ ₹20 Cr',
    patch: { minVolRatio: '1.75', minChangePct: '0.01', minTurnoverCr: '20' },
    test: (r) =>
      r.vol_ratio_20d != null &&
      r.vol_ratio_20d >= 1.75 &&
      r.change_pct != null &&
      r.change_pct > 0 &&
      (r.value_cr ?? 0) >= 20,
  },
  {
    id: 'strat-golden-alignment',
    code: 'STRATEGY 04',
    name: 'Golden Cross / SMA Alignment',
    horizon: '6–18 Months',
    badgeColor: 'text-purple-300 bg-purple-500/15 ring-purple-500/30',
    summary:
      'Identifies medium-term moving average leadership (50-DMA > 200-DMA) with price above 50-DMA.',
    criteriaLabel: 'SMA 50 > SMA 200, Close > SMA 50',
    patch: { goldenAlign: true, aboveSma50: true },
    test: (r) =>
      r.sma_50 != null &&
      r.sma_200 != null &&
      r.close_price != null &&
      r.sma_50 > r.sma_200 &&
      r.close_price > r.sma_50,
  },
  {
    id: 'strat-52w-high-leadership',
    code: 'STRATEGY 05',
    name: '52-Week High Leadership',
    horizon: '2–9 Months',
    badgeColor: 'text-emerald-300 bg-emerald-500/15 ring-emerald-500/30',
    summary:
      'Surfaces market leaders trading within 5% of their 52-week high with healthy momentum (RSI ≥ 55).',
    criteriaLabel: 'Within 5% of 52W High, RSI (14) ≥ 55',
    patch: { near52wHighPct: '5', minRsi: '55' },
    test: (r) =>
      r.close_price != null &&
      r.high_52w != null &&
      r.high_52w > 0 &&
      ((r.high_52w - r.close_price) / r.high_52w) * 100 <= 5 &&
      r.rsi_14 != null &&
      r.rsi_14 >= 55,
  },
  {
    id: 'strat-institutional-liquidity',
    code: 'STRATEGY 06',
    name: 'Institutional Liquidity & Turnover',
    horizon: '1–6 Months',
    badgeColor: 'text-cyan-300 bg-cyan-500/15 ring-cyan-500/30',
    summary:
      'Prioritizes deep market participation (≥ ₹75 Cr daily turnover) aligned above the 200-DMA.',
    criteriaLabel: 'Turnover ≥ ₹75 Cr, Close > 200-DMA',
    patch: { minTurnoverCr: '75', aboveSma200: true },
    test: (r) =>
      (r.value_cr ?? 0) >= 75 &&
      r.close_price != null &&
      r.sma_200 != null &&
      r.close_price > r.sma_200,
  },
];

function formatINR(value, decimals = 2) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatCompactNumber(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString('en-IN');
}

/**
 * Parses plain English or Hinglish screener phrases into structured filter patches.
 * Examples:
 *  - "RSI above 60 and volume ratio above 1.5 and above 50 DMA"
 *  - "rsi 55 se upar aur volume 2x se zyada and above 200 dma"
 */
function parseNaturalLanguageToPatch(rawText) {
  const text = (rawText || '').toLowerCase();
  const patch = {};
  const rulesApplied = [];

  // RSI lower bound ("rsi above 60", "rsi > 55", "rsi >= 50", "rsi 55 se upar")
  const rsiMinMatch =
    text.match(/rsi\s*(?:above|over|greater\s*than|>=|>|se\s*upar|se\s*zyada)\s*(\d+(?:\.\d+)?)/) ||
    text.match(/rsi\s*(\d+(?:\.\d+)?)\s*(?:\+|se\s*upar)/);
  if (rsiMinMatch) {
    patch.minRsi = rsiMinMatch[1];
    rulesApplied.push(`Min RSI (14) ≥ ${rsiMinMatch[1]}`);
  }

  // RSI upper bound ("rsi below 35", "rsi < 40", "rsi <= 70", "rsi 35 se kam")
  const rsiMaxMatch =
    text.match(/rsi\s*(?:below|under|less\s*than|<=|<|se\s*kam)\s*(\d+(?:\.\d+)?)/);
  if (rsiMaxMatch) {
    patch.maxRsi = rsiMaxMatch[1];
    rulesApplied.push(`Max RSI (14) ≤ ${rsiMaxMatch[1]}`);
  }

  // Volume ratio bound ("volume ratio above 1.5", "vol > 2", "volume 1.5x se zyada")
  const volMatch = text.match(
    /(?:vol(?:ume)?(?:\s*ratio)?)\s*(?:above|over|greater\s*than|>=|>|se\s*upar|se\s*zyada)?\s*(\d+(?:\.\d+)?)\s*x?/
  );
  if (volMatch) {
    patch.minVolRatio = volMatch[1];
    rulesApplied.push(`Vol Ratio (20D) ≥ ${volMatch[1]}x`);
  }

  // Turnover bound ("turnover above 50", "value >= 25")
  const turnMatch = text.match(
    /(?:turnover|value)\s*(?:above|over|greater\s*than|>=|>|se\s*upar|se\s*zyada)?\s*(\d+(?:\.\d+)?)/
  );
  if (turnMatch) {
    patch.minTurnoverCr = turnMatch[1];
    rulesApplied.push(`Turnover ≥ ₹${turnMatch[1]} Cr`);
  }

  // Moving averages
  if (
    text.includes('50 dma') ||
    text.includes('50-dma') ||
    text.includes('50dma') ||
    text.includes('sma 50') ||
    text.includes('sma50')
  ) {
    patch.aboveSma50 = true;
    rulesApplied.push('Close > 50-DMA');
  }

  if (
    text.includes('200 dma') ||
    text.includes('200-dma') ||
    text.includes('200dma') ||
    text.includes('sma 200') ||
    text.includes('sma200')
  ) {
    patch.aboveSma200 = true;
    rulesApplied.push('Close > 200-DMA');
  }

  if (
    text.includes('20 dma') ||
    text.includes('20-dma') ||
    text.includes('20dma') ||
    text.includes('sma 20') ||
    text.includes('sma20')
  ) {
    patch.aboveSma20 = true;
    rulesApplied.push('Close > 20-DMA');
  }

  return { patch, rulesApplied };
}

/**
 * Interactive SVG Close Price + 50-DMA / 200-DMA Trend Chart built from Supabase `daily_prices`.
 */
function StockPriceChart({ history = [], sma50 = null, sma200 = null }) {
  if (!history.length) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-slate-800 bg-slate-950/80 text-xs text-slate-400">
        No historical daily_prices rows found for this equity yet.
      </div>
    );
  }

  const chronological = [...history].reverse();
  const closes = chronological
    .map((d) => Number(d.close_price))
    .filter((v) => !Number.isNaN(v) && v > 0);

  if (!closes.length) return null;

  const refLevels = [sma50, sma200]
    .map((v) => (v != null ? Number(v) : null))
    .filter((v) => v != null && !Number.isNaN(v) && v > 0);

  const minVal = Math.min(...closes, ...refLevels) * 0.985;
  const maxVal = Math.max(...closes, ...refLevels) * 1.015;
  const range = maxVal - minVal || 1;

  const svgW = 580;
  const svgH = 190;
  const padX = 14;
  const padY = 16;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padY * 2;

  const xAt = (idx) => {
    if (closes.length === 1) return svgW / 2;
    return padX + (idx / (closes.length - 1)) * plotW;
  };
  const yAt = (val) => padY + (1 - (val - minVal) / range) * plotH;

  const linePts = closes
    .map((c, idx) => `${xAt(idx).toFixed(1)},${yAt(c).toFixed(1)}`)
    .join(' ');

  const areaPts = `${padX},${svgH - padY} ${linePts} ${xAt(closes.length - 1).toFixed(
    1
  )},${svgH - padY}`;

  const firstClose = closes[0];
  const lastClose = closes[closes.length - 1];
  const changePct = firstClose > 0 ? ((lastClose - firstClose) / firstClose) * 100 : 0;
  const isPositive = changePct >= 0;
  const lineColor = isPositive ? '#34d399' : '#fb7185';
  const gradId = isPositive ? 'gwnChartPosGrad' : 'gwnChartNegGrad';

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-200">
            Close Trend ({chronological.length} Sessions)
          </span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
              isPositive
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-rose-500/15 text-rose-400'
            }`}
          >
            {isPositive ? '+' : ''}
            {changePct.toFixed(2)}%
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {sma50 != null && !Number.isNaN(Number(sma50)) && (
            <span className="text-amber-300">50-DMA: {formatINR(sma50)}</span>
          )}
          {sma200 != null && !Number.isNaN(Number(sma200)) && (
            <span className="text-sky-300">200-DMA: {formatINR(sma200)}</span>
          )}
        </div>
      </div>

      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-44 w-full overflow-visible">
        <defs>
          <linearGradient id="gwnChartPosGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34d399" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
          </linearGradient>
          <linearGradient id="gwnChartNegGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fb7185" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#fb7185" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map((ratio) => {
          const y = padY + ratio * plotH;
          return (
            <line
              key={ratio}
              x1={padX}
              y1={y}
              x2={svgW - padX}
              y2={y}
              stroke="#1e293b"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}

        {sma50 != null &&
          !Number.isNaN(Number(sma50)) &&
          Number(sma50) >= minVal &&
          Number(sma50) <= maxVal && (
            <line
              x1={padX}
              y1={yAt(Number(sma50))}
              x2={svgW - padX}
              y2={yAt(Number(sma50))}
              stroke="#fbbf24"
              strokeDasharray="4 3"
              strokeWidth="1.25"
            />
          )}

        {sma200 != null &&
          !Number.isNaN(Number(sma200)) &&
          Number(sma200) >= minVal &&
          Number(sma200) <= maxVal && (
            <line
              x1={padX}
              y1={yAt(Number(sma200))}
              x2={svgW - padX}
              y2={yAt(Number(sma200))}
              stroke="#38bdf8"
              strokeDasharray="2 3"
              strokeWidth="1.25"
            />
          )}

        <polygon points={areaPts} fill={`url(#${gradId})`} />
        <polyline
          fill="none"
          stroke={lineColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={linePts}
        />
      </svg>

      <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] text-slate-400">
        <span>From: {chronological[0]?.trade_date || '—'}</span>
        <span>
          Period Low: {formatINR(Math.min(...closes))} · High: {formatINR(Math.max(...closes))}
        </span>
        <span>To: {chronological[chronological.length - 1]?.trade_date || '—'}</span>
      </div>
    </div>
  );
}

export default function App() {
  // Core market rows from Supabase
  const [stocks, setStocks] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [latestImportLog, setLatestImportLog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Six-tab workspace navigation
  const [activeTab, setActiveTab] = useState('screener');

  // Filter & scanner state
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [scannerCategory, setScannerCategory] = useState('ALL');
  const [showNumericFilters, setShowNumericFilters] = useState(true);
  const [sortBy, setSortBy] = useState('value_cr');
  const [sortDir, setSortDir] = useState('desc');

  // Tab 3: Natural-language parser & custom rule builder
  const [nlPrompt, setNlPrompt] = useState(
    'RSI above 60 and volume ratio above 1.5 and above 50 DMA'
  );
  const [nlAppliedRules, setNlAppliedRules] = useState([]);
  const [customField, setCustomField] = useState('rsi_14');
  const [customOperator, setCustomOperator] = useState('gte');
  const [customValue, setCustomValue] = useState('55');
  const [customConditions, setCustomConditions] = useState([]);

  // Tab 5: Watchlist (persisted in localStorage)
  const [watchlistSymbols, setWatchlistSymbols] = useState(() => {
    try {
      const saved = localStorage.getItem(WATCHLIST_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [watchlistInput, setWatchlistInput] = useState('');

  // Tab 6: Strategy & Backtest Lab + Market Insights Notes (persisted in localStorage)
  const [btMinRsi, setBtMinRsi] = useState('55');
  const [btMaxRsi, setBtMaxRsi] = useState('75');
  const [btMinVolRatio, setBtMinVolRatio] = useState('1.2');
  const [btAbove50, setBtAbove50] = useState(true);
  const [btAbove200, setBtAbove200] = useState(false);

  const [insights, setInsights] = useState(() => {
    try {
      const saved = localStorage.getItem(INSIGHTS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [insightSymbol, setInsightSymbol] = useState('');
  const [insightTag, setInsightTag] = useState('Momentum Setup');
  const [insightNote, setInsightNote] = useState('');

  // Stock Deep-Dive Modal / Drawer
  const [selectedStock, setSelectedStock] = useState(null);
  const [ohlcvHistory, setOhlcvHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  // Lightweight status feedback banner
  const [statusBanner, setStatusBanner] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlistSymbols));
    } catch {
      // ignore storage quota errors
    }
  }, [watchlistSymbols]);

  useEffect(() => {
    try {
      localStorage.setItem(INSIGHTS_STORAGE_KEY, JSON.stringify(insights));
    } catch {
      // ignore storage quota errors
    }
  }, [insights]);

  const showNotice = useCallback((msg) => {
    setStatusBanner(msg);
  }, []);

  /**
   * Fetches active stocks, technical indicators, sectors, and latest pipeline run log from Supabase.
   */
  const fetchMarketUniverse = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    if (!isSupabaseConfigured || !supabase) {
      setErrorMsg(
        'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY in environment configuration.'
      );
      setStocks([]);
      setSectors([]);
      setLoading(false);
      return;
    }

    try {
      const [stocksRes, indicatorsRes, sectorsRes, logsRes] = await Promise.all([
        supabase
          .from('stocks')
          .select('id, isin, nse_symbol, company_name, exchange, series, sector_id, is_active')
          .eq('is_active', true)
          .limit(5000),
        supabase
          .from('stock_indicators')
          .select(
            'stock_id, trade_date, close_price, prev_close, change_abs, change_pct, volume, value_cr, avg_vol_20d, vol_ratio_20d, high_52w, low_52w, sma_20, sma_50, sma_200, rsi_14'
          )
          .limit(5000),
        supabase.from('sectors').select('id, name, slug').order('name'),
        supabase
          .from('data_import_logs')
          .select('run_date, exchange_code, status, records_processed, completed_at')
          .order('id', { ascending: false })
          .limit(1),
      ]);

      if (stocksRes.error) throw stocksRes.error;
      if (indicatorsRes.error) throw indicatorsRes.error;
      if (sectorsRes.error) throw sectorsRes.error;

      const sectorById = new Map((sectorsRes.data || []).map((s) => [s.id, s.name]));
      const indicatorByStockId = new Map(
        (indicatorsRes.data || []).map((ind) => [ind.stock_id, ind])
      );

      const combined = (stocksRes.data || [])
        .map((st) => {
          const ind = indicatorByStockId.get(st.id) || {};
          const closePrice =
            ind.close_price != null && !Number.isNaN(Number(ind.close_price))
              ? Number(ind.close_price)
              : null;

          return {
            id: st.id,
            isin: st.isin || '',
            nse_symbol: st.nse_symbol || '',
            company_name: st.company_name || '',
            exchange: st.exchange || 'NSE',
            series: st.series || 'EQ',
            sector_id: st.sector_id,
            sector_name: sectorById.get(st.sector_id) || 'Unclassified',
            trade_date: ind.trade_date || null,
            close_price: closePrice,
            prev_close:
              ind.prev_close != null && !Number.isNaN(Number(ind.prev_close))
                ? Number(ind.prev_close)
                : null,
            change_abs:
              ind.change_abs != null && !Number.isNaN(Number(ind.change_abs))
                ? Number(ind.change_abs)
                : null,
            change_pct:
              ind.change_pct != null && !Number.isNaN(Number(ind.change_pct))
                ? Number(ind.change_pct)
                : null,
            volume:
              ind.volume != null && !Number.isNaN(Number(ind.volume)) ? Number(ind.volume) : null,
            value_cr:
              ind.value_cr != null && !Number.isNaN(Number(ind.value_cr))
                ? Number(ind.value_cr)
                : null,
            avg_vol_20d:
              ind.avg_vol_20d != null && !Number.isNaN(Number(ind.avg_vol_20d))
                ? Number(ind.avg_vol_20d)
                : null,
            vol_ratio_20d:
              ind.vol_ratio_20d != null && !Number.isNaN(Number(ind.vol_ratio_20d))
                ? Number(ind.vol_ratio_20d)
                : null,
            high_52w:
              ind.high_52w != null && !Number.isNaN(Number(ind.high_52w))
                ? Number(ind.high_52w)
                : null,
            low_52w:
              ind.low_52w != null && !Number.isNaN(Number(ind.low_52w))
                ? Number(ind.low_52w)
                : null,
            sma_20:
              ind.sma_20 != null && !Number.isNaN(Number(ind.sma_20)) ? Number(ind.sma_20) : null,
            sma_50:
              ind.sma_50 != null && !Number.isNaN(Number(ind.sma_50)) ? Number(ind.sma_50) : null,
            sma_200:
              ind.sma_200 != null && !Number.isNaN(Number(ind.sma_200))
                ? Number(ind.sma_200)
                : null,
            rsi_14:
              ind.rsi_14 != null && !Number.isNaN(Number(ind.rsi_14)) ? Number(ind.rsi_14) : null,
          };
        })
        .filter((item) => item.close_price !== null);

      setStocks(combined);
      setSectors(sectorsRes.data || []);
      setLatestImportLog(logsRes.data?.[0] || null);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to fetch market rows from Supabase.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMarketUniverse();
  }, [fetchMarketUniverse]);

  /**
   * Fetches daily OHLCV history from `daily_prices` when opening the Stock Deep-Dive modal.
   */
  async function handleOpenDeepDive(stockRow) {
    setSelectedStock(stockRow);
    setOhlcvHistory([]);
    setHistoryError('');

    if (!supabase || !stockRow?.id) return;

    setHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from('daily_prices')
        .select('trade_date, open_price, high_price, low_price, close_price, volume')
        .eq('stock_id', stockRow.id)
        .order('trade_date', { ascending: false })
        .limit(60);

      if (error) throw error;
      setOhlcvHistory(data || []);
    } catch (err) {
      setHistoryError(err?.message || 'Failed to load daily_prices history.');
    } finally {
      setHistoryLoading(false);
    }
  }

  function applyPatch(patch, meta = {}) {
    setFilters((prev) => ({
      ...prev,
      ...patch,
      scannerId: meta.scannerId !== undefined ? meta.scannerId : prev.scannerId,
      strategyId: meta.strategyId !== undefined ? meta.strategyId : prev.strategyId,
    }));
  }

  function handleSelectScanner(scanner) {
    setFilters((prev) => ({
      ...EMPTY_FILTERS,
      search: prev.search,
      sector: prev.sector,
      ...scanner.patch,
      scannerId: scanner.id,
      strategyId: null,
    }));
    showNotice(`Scanner applied: ${scanner.name}`);
  }

  function handleSelectStrategyAndGo(strategy) {
    setFilters((prev) => ({
      ...EMPTY_FILTERS,
      search: prev.search,
      sector: prev.sector,
      ...strategy.patch,
      strategyId: strategy.id,
      scannerId: null,
    }));
    setActiveTab('screener');
    showNotice(`Strategy loaded into Screener: ${strategy.name}`);
  }

  function handleResetFilters() {
    setFilters(EMPTY_FILTERS);
    setCustomConditions([]);
    setNlAppliedRules([]);
    showNotice('All screener filters and custom rules cleared.');
  }

  function handleRunNlParser() {
    const { patch, rulesApplied } = parseNaturalLanguageToPatch(nlPrompt);
    if (!rulesApplied.length) {
      showNotice(
        'No recognized indicator rule found. Try phrases like "RSI above 60 and volume ratio above 1.5 and above 50 DMA".'
      );
      return;
    }
    setNlAppliedRules(rulesApplied);
    applyPatch(patch);
    showNotice(`Applied ${rulesApplied.length} parsed rule(s) to live Supabase stocks.`);
  }

  function handleAddCustomCondition(e) {
    e.preventDefault();
    const numericVal = Number(customValue);
    if (customValue === '' || Number.isNaN(numericVal)) {
      showNotice('Enter a valid numeric threshold for the custom rule.');
      return;
    }
    const opSymbolMap = { gte: '≥', lte: '≤', gt: '>', lt: '<' };
    const fieldLabelMap = {
      rsi_14: 'RSI (14)',
      vol_ratio_20d: 'Vol Ratio (20D)',
      value_cr: 'Turnover (₹ Cr)',
      change_pct: 'Change %',
      close_price: 'Close Price (₹)',
    };
    const newCond = {
      id: `${customField}-${customOperator}-${numericVal}-${Date.now()}`,
      field: customField,
      op: customOperator,
      value: numericVal,
      label: `${fieldLabelMap[customField] || customField} ${opSymbolMap[customOperator] || ''} ${numericVal}`,
    };
    setCustomConditions((prev) => [...prev, newCond]);
    showNotice(`Added custom condition: ${newCond.label}`);
  }

  function handleExportRules(format) {
    const payload = {
      brand: 'GrowWithNilesh',
      exported_at: new Date().toISOString(),
      filters,
      custom_conditions: customConditions,
    };

    if (format === 'json') {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'growwithnilesh-screener-rules.json';
      link.click();
      URL.revokeObjectURL(url);
      showNotice('Exported active rules as JSON.');
      return;
    }

    const csvRows = [
      ['key', 'value'],
      ['search', filters.search],
      ['sector', filters.sector],
      ['minRsi', filters.minRsi],
      ['maxRsi', filters.maxRsi],
      ['minVolRatio', filters.minVolRatio],
      ['maxVolRatio', filters.maxVolRatio],
      ['minTurnoverCr', filters.minTurnoverCr],
      ['minChangePct', filters.minChangePct],
      ['maxChangePct', filters.maxChangePct],
      ['aboveSma20', String(filters.aboveSma20)],
      ['aboveSma50', String(filters.aboveSma50)],
      ['aboveSma200', String(filters.aboveSma200)],
      ['goldenAlign', String(filters.goldenAlign)],
      ['near52wHighPct', filters.near52wHighPct],
      ['near52wLowPct', filters.near52wLowPct],
    ];
    const csvContent = csvRows
      .map((r) => `${r[0]},"${String(r[1] ?? '').replace(/"/g, '""')}"`)
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'growwithnilesh-screener-rules.csv';
    link.click();
    URL.revokeObjectURL(url);
    showNotice('Exported active rules as CSV.');
  }

  // Evaluates active filters, scanner/strategy rules, and custom conditions on live DB rows
  const filteredStocks = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const minR = filters.minRsi !== '' ? Number(filters.minRsi) : null;
    const maxR = filters.maxRsi !== '' ? Number(filters.maxRsi) : null;
    const minV = filters.minVolRatio !== '' ? Number(filters.minVolRatio) : null;
    const maxV = filters.maxVolRatio !== '' ? Number(filters.maxVolRatio) : null;
    const minT = filters.minTurnoverCr !== '' ? Number(filters.minTurnoverCr) : null;
    const minC = filters.minChangePct !== '' ? Number(filters.minChangePct) : null;
    const maxC = filters.maxChangePct !== '' ? Number(filters.maxChangePct) : null;
    const nearHigh = filters.near52wHighPct !== '' ? Number(filters.near52wHighPct) : null;
    const nearLow = filters.near52wLowPct !== '' ? Number(filters.near52wLowPct) : null;

    const activeScanner = filters.scannerId
      ? TECHNICAL_SCANNERS.find((s) => s.id === filters.scannerId)
      : null;
    const activeStrategy = filters.strategyId
      ? INVESTMENT_STRATEGIES.find((s) => s.id === filters.strategyId)
      : null;

    const matched = stocks.filter((row) => {
      if (q) {
        const hitSym = (row.nse_symbol || '').toLowerCase().includes(q);
        const hitName = (row.company_name || '').toLowerCase().includes(q);
        const hitSec = (row.sector_name || '').toLowerCase().includes(q);
        if (!hitSym && !hitName && !hitSec) return false;
      }

      if (filters.sector !== 'ALL' && row.sector_name !== filters.sector) {
        return false;
      }

      if (activeScanner && !activeScanner.test(row)) return false;
      if (activeStrategy && !activeStrategy.test(row)) return false;

      if (minR != null && (row.rsi_14 == null || row.rsi_14 < minR)) return false;
      if (maxR != null && (row.rsi_14 == null || row.rsi_14 > maxR)) return false;
      if (minV != null && (row.vol_ratio_20d == null || row.vol_ratio_20d < minV)) return false;
      if (maxV != null && (row.vol_ratio_20d == null || row.vol_ratio_20d > maxV)) return false;
      if (minT != null && (row.value_cr == null || row.value_cr < minT)) return false;
      if (minC != null && (row.change_pct == null || row.change_pct < minC)) return false;
      if (maxC != null && (row.change_pct == null || row.change_pct > maxC)) return false;

      if (
        filters.aboveSma20 &&
        (row.close_price == null || row.sma_20 == null || row.close_price <= row.sma_20)
      ) {
        return false;
      }
      if (
        filters.aboveSma50 &&
        (row.close_price == null || row.sma_50 == null || row.close_price <= row.sma_50)
      ) {
        return false;
      }
      if (
        filters.aboveSma200 &&
        (row.close_price == null || row.sma_200 == null || row.close_price <= row.sma_200)
      ) {
        return false;
      }
      if (
        filters.goldenAlign &&
        (row.sma_50 == null || row.sma_200 == null || row.sma_50 <= row.sma_200)
      ) {
        return false;
      }

      if (nearHigh != null) {
        if (
          row.close_price == null ||
          row.high_52w == null ||
          row.high_52w <= 0 ||
          ((row.high_52w - row.close_price) / row.high_52w) * 100 > nearHigh
        ) {
          return false;
        }
      }

      if (nearLow != null) {
        if (
          row.close_price == null ||
          row.low_52w == null ||
          row.low_52w <= 0 ||
          ((row.close_price - row.low_52w) / row.low_52w) * 100 > nearLow
        ) {
          return false;
        }
      }

      for (const cond of customConditions) {
        const val = row[cond.field];
        if (val == null || Number.isNaN(Number(val))) return false;
        const num = Number(val);
        if (cond.op === 'gte' && !(num >= cond.value)) return false;
        if (cond.op === 'lte' && !(num <= cond.value)) return false;
        if (cond.op === 'gt' && !(num > cond.value)) return false;
        if (cond.op === 'lt' && !(num < cond.value)) return false;
      }

      return true;
    });

    matched.sort((a, b) => {
      const aVal = a[sortBy] ?? -Infinity;
      const bVal = b[sortBy] ?? -Infinity;
      if (aVal === bVal) return 0;
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortDir === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortDir === 'asc' ? (aVal > bVal ? 1 : -1) : aVal < bVal ? 1 : -1;
    });

    return matched;
  }, [stocks, filters, customConditions, sortBy, sortDir]);

  // Live match counts for each of the 6 strategies
  const strategyMatchCounts = useMemo(() => {
    const counts = {};
    for (const strat of INVESTMENT_STRATEGIES) {
      counts[strat.id] = stocks.filter((r) => strat.test(r)).length;
    }
    return counts;
  }, [stocks]);

  // Sector breadth, turnover, and leader computed from live Supabase rows
  const sectorMomentumList = useMemo(() => {
    const bucketMap = new Map();

    for (const row of stocks) {
      const secName = row.sector_name || 'Unclassified';
      if (!bucketMap.has(secName)) {
        bucketMap.set(secName, {
          name: secName,
          totalStocks: 0,
          advances: 0,
          declines: 0,
          unchanged: 0,
          sumChangePct: 0,
          countedChange: 0,
          totalTurnoverCr: 0,
          leader: null,
        });
      }
      const b = bucketMap.get(secName);
      b.totalStocks += 1;
      if (row.change_pct != null) {
        b.sumChangePct += row.change_pct;
        b.countedChange += 1;
        if (row.change_pct > 0) b.advances += 1;
        else if (row.change_pct < 0) b.declines += 1;
        else b.unchanged += 1;
      }
      if (row.value_cr != null) {
        b.totalTurnoverCr += row.value_cr;
      }
      if (
        row.change_pct != null &&
        (!b.leader || row.change_pct > (b.leader.change_pct ?? -Infinity))
      ) {
        b.leader = row;
      }
    }

    return Array.from(bucketMap.values())
      .map((b) => ({
        ...b,
        avgChangePct: b.countedChange > 0 ? b.sumChangePct / b.countedChange : null,
        advancePct: b.totalStocks > 0 ? (b.advances / b.totalStocks) * 100 : 0,
      }))
      .sort((a, b) => (b.avgChangePct ?? -Infinity) - (a.avgChangePct ?? -Infinity));
  }, [stocks]);

  // Watchlist rows joined with live Supabase market data
  const watchlistRows = useMemo(() => {
    if (!watchlistSymbols.length) return [];
    const bySymbol = new Map(stocks.map((s) => [s.nse_symbol.toUpperCase(), s]));
    return watchlistSymbols.map((sym) => {
      const upper = sym.toUpperCase();
      const live = bySymbol.get(upper);
      return {
        symbol: upper,
        liveRow: live || null,
      };
    });
  }, [watchlistSymbols, stocks]);

  // Backtest / Strategy Lab evaluation on live DB rows
  const backtestSummary = useMemo(() => {
    const minR = btMinRsi !== '' ? Number(btMinRsi) : null;
    const maxR = btMaxRsi !== '' ? Number(btMaxRsi) : null;
    const minV = btMinVolRatio !== '' ? Number(btMinVolRatio) : null;

    const setups = stocks.filter((row) => {
      if (minR != null && (row.rsi_14 == null || row.rsi_14 < minR)) return false;
      if (maxR != null && (row.rsi_14 == null || row.rsi_14 > maxR)) return false;
      if (minV != null && (row.vol_ratio_20d == null || row.vol_ratio_20d < minV)) return false;
      if (
        btAbove50 &&
        (row.close_price == null || row.sma_50 == null || row.close_price <= row.sma_50)
      ) {
        return false;
      }
      if (
        btAbove200 &&
        (row.close_price == null || row.sma_200 == null || row.close_price <= row.sma_200)
      ) {
        return false;
      }
      return true;
    });

    const withMove = setups.filter((s) => s.change_pct != null);
    const positiveCount = withMove.filter((s) => s.change_pct > 0).length;
    const positiveRatioPct =
      withMove.length > 0 ? (positiveCount / withMove.length) * 100 : null;
    const avgSessionMovePct =
      withMove.length > 0
        ? withMove.reduce((acc, s) => acc + s.change_pct, 0) / withMove.length
        : null;

    return {
      setups: [...setups].sort((a, b) => (b.change_pct ?? -Infinity) - (a.change_pct ?? -Infinity)),
      qualifyingCount: setups.length,
      positiveRatioPct,
      avgSessionMovePct,
    };
  }, [stocks, btMinRsi, btMaxRsi, btMinVolRatio, btAbove50, btAbove200]);

  const latestEodDate = useMemo(() => {
    const found = stocks.find((s) => s.trade_date);
    return found?.trade_date || latestImportLog?.run_date || '—';
  }, [stocks, latestImportLog]);

  const advancesTotal = useMemo(
    () => stocks.filter((s) => s.change_pct != null && s.change_pct > 0).length,
    [stocks]
  );

  const declinesTotal = useMemo(
    () => stocks.filter((s) => s.change_pct != null && s.change_pct < 0).length,
    [stocks]
  );

  const visibleScanners = useMemo(() => {
    if (scannerCategory === 'ALL') return TECHNICAL_SCANNERS;
    return TECHNICAL_SCANNERS.filter((sc) => sc.category === scannerCategory);
  }, [scannerCategory]);

  function handleToggleWatchlist(symbol, e) {
    if (e) e.stopPropagation();
    const sym = (symbol || '').trim().toUpperCase();
    if (!sym) return;
    setWatchlistSymbols((prev) =>
      prev.includes(sym) ? prev.filter((item) => item !== sym) : [sym, ...prev]
    );
  }

  function handleAddWatchlistSubmit(e) {
    e.preventDefault();
    const sym = watchlistInput.trim().toUpperCase();
    if (!sym) return;
    if (!watchlistSymbols.includes(sym)) {
      setWatchlistSymbols((prev) => [sym, ...prev]);
    }
    setWatchlistInput('');
    showNotice(`Tracking ${sym} in Watchlist.`);
  }

  function handleAddInsightSubmit(e) {
    e.preventDefault();
    if (!insightNote.trim()) return;
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: new Date().toISOString().slice(0, 10),
      symbol: (insightSymbol.trim() || 'NSE').toUpperCase(),
      tag: insightTag,
      note: insightNote.trim(),
    };
    setInsights((prev) => [entry, ...prev]);
    setInsightSymbol('');
    setInsightNote('');
    showNotice('Saved research note to browser storage.');
  }

  function handleDeleteInsight(id) {
    setInsights((prev) => prev.filter((item) => item.id !== id));
  }

  function handleSortColumn(colKey) {
    if (sortBy === colKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(colKey);
      setSortDir('desc');
    }
  }

  const tabs = [
    { id: 'screener', label: 'Screener & Scanners', icon: Filter, count: filteredStocks.length },
    { id: 'strategies', label: 'Strategies', icon: Layers, count: INVESTMENT_STRATEGIES.length },
    { id: 'rules', label: 'Rule Builder & NL Parser', icon: Sparkles, count: customConditions.length + nlAppliedRules.length },
    { id: 'sectors', label: 'Sector Momentum', icon: BarChart3, count: sectorMomentumList.length },
    { id: 'watchlist', label: 'Watchlist', icon: Star, count: watchlistSymbols.length },
    { id: 'lab', label: 'Strategy & Backtest Lab', icon: FlaskConical, count: backtestSummary.qualifyingCount },
  ];

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Institutional Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#090d16]/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                <TrendingUp className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold tracking-tight text-white sm:text-lg">
                    GrowWithNilesh
                  </span>
                  <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400 ring-1 ring-emerald-500/25">
                    NSE EOD TERMINAL
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Institutional-Grade Indian Equity Research &amp; Scanning Platform
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-[11px] text-slate-300">
                <Database className="h-3.5 w-3.5 text-sky-400" />
                <span>
                  {isSupabaseConfigured ? 'Supabase Linked' : 'Env Not Configured'}
                </span>
              </span>

              <button
                type="button"
                onClick={fetchMarketUniverse}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
                <span>Refresh EOD</span>
              </button>
            </div>
          </div>

          {/* 6-Tab Navigation */}
          <nav
            aria-label="Primary Workspace Navigation"
            className="mt-3 flex gap-1.5 overflow-x-auto border-t border-slate-800/70 pt-2.5 text-xs"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 font-medium transition ${
                    isActive
                      ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                      : 'bg-slate-900/70 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                      isActive ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5">
        {/* Live EOD Market Breadth KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active NSE Stocks</span>
              <Database className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">
              {loading ? '…' : formatCompactNumber(stocks.length)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              EOD Date: <span className="font-mono text-slate-200">{latestEodDate}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Advances</span>
              <ArrowUpRight className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-emerald-400">
              {loading ? '…' : formatCompactNumber(advancesTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {stocks.length > 0
                ? `${((advancesTotal / stocks.length) * 100).toFixed(1)}% closed green`
                : 'Awaiting EOD rows'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Declines</span>
              <ArrowDownRight className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-rose-400">
              {loading ? '…' : formatCompactNumber(declinesTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {stocks.length > 0
                ? `${((declinesTotal / stocks.length) * 100).toFixed(1)}% closed red`
                : 'Awaiting EOD rows'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Scanner / Filter Matches</span>
              <Activity className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">
              {loading ? '…' : formatCompactNumber(filteredStocks.length)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Pipeline: {latestImportLog?.status || 'READY'}
            </div>
          </div>
        </section>

        {/* Error / Status Messages */}
        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <div className="font-semibold text-rose-100">Supabase Data Query Notice</div>
              <div className="mt-0.5">{errorMsg}</div>
            </div>
          </div>
        )}

        {statusBanner && !errorMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{statusBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner('')}
              className="text-emerald-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* =================================================================
            TAB 1: SCREENER & SCANNERS (24 Technical Scanners + Live DB Table)
           ================================================================= */}
        {activeTab === 'screener' && (
          <div className="space-y-5">
            {/* Search, Sector, Numeric Filters & Sort Controls */}
            <section className="space-y-3.5 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex flex-col gap-3 md:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={filters.search}
                    onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
                    placeholder="Search NSE symbol, company name, or sector..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <select
                  value={filters.sector}
                  onChange={(e) => setFilters((p) => ({ ...p, sector: e.target.value }))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="ALL">All Sectors ({sectors.length})</option>
                  {sectors.map((sec) => (
                    <option key={sec.id} value={sec.name}>
                      {sec.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setShowNumericFilters((v) => !v)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{showNumericFilters ? 'Hide Filters' : 'Numeric Filters'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Reset All
                </button>
              </div>

              {showNumericFilters && (
                <div className="grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3.5 text-xs sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <label className="mb-1 block text-slate-400">Min RSI (14)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={filters.minRsi}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, minRsi: e.target.value, scannerId: null }))
                      }
                      placeholder="e.g. 55"
                      className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">Max RSI (14)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={filters.maxRsi}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, maxRsi: e.target.value, scannerId: null }))
                      }
                      placeholder="e.g. 75"
                      className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">Min Vol Ratio (20D)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={filters.minVolRatio}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, minVolRatio: e.target.value, scannerId: null }))
                      }
                      placeholder="e.g. 1.5"
                      className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">Min Turnover (₹ Cr)</label>
                    <input
                      type="number"
                      min="0"
                      value={filters.minTurnoverCr}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, minTurnoverCr: e.target.value, scannerId: null }))
                      }
                      placeholder="e.g. 25"
                      className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 self-end rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200">
                    <input
                      type="checkbox"
                      checked={filters.aboveSma50}
                      onChange={(e) =>
                        setFilters((p) => ({
                          ...p,
                          aboveSma50: e.target.checked,
                          scannerId: null,
                        }))
                      }
                      className="rounded border-slate-600 bg-slate-900"
                    />
                    <span>Close &gt; 50-DMA</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 self-end rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200">
                    <input
                      type="checkbox"
                      checked={filters.aboveSma200}
                      onChange={(e) =>
                        setFilters((p) => ({
                          ...p,
                          aboveSma200: e.target.checked,
                          scannerId: null,
                        }))
                      }
                      className="rounded border-slate-600 bg-slate-900"
                    />
                    <span>Close &gt; 200-DMA</span>
                  </label>
                </div>
              )}
            </section>

            {/* 24 Technical Scanners Catalog */}
            <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    24 Technical Scanners (Live Supabase Evaluation)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Select any scanner below to filter matching NSE stocks directly from your database.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {[
                    'ALL',
                    'Momentum & RSI',
                    'Moving Averages & Trend',
                    'Volume & Liquidity',
                    'Price Action & Breakouts',
                    'Volatility & Range',
                  ].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setScannerCategory(cat)}
                      className={`rounded-full px-3 py-1 font-medium transition ${
                        scannerCategory === cat
                          ? 'bg-emerald-500 text-slate-950 font-semibold'
                          : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {visibleScanners.map((sc) => {
                  const selected = filters.scannerId === sc.id;
                  const liveCount = stocks.filter((r) => sc.test(r)).length;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleSelectScanner(sc)}
                      className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/40'
                          : 'border-slate-800 bg-slate-950/75 hover:border-slate-700 hover:bg-slate-900'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="font-semibold uppercase tracking-wider text-sky-400">
                            {sc.category}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono font-bold text-emerald-300">
                            {loading ? '…' : liveCount}
                          </span>
                        </div>
                        <div className="mt-1.5 text-xs font-bold text-white">{sc.name}</div>
                        <p className="mt-1 text-[11px] leading-snug text-slate-400">
                          {sc.shortDesc}
                        </p>
                      </div>
                      <div className="mt-2 truncate font-mono text-[10px] text-slate-500">
                        {sc.ruleText}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Live Screener Results Table */}
            <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-slate-800 bg-slate-950/90 text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">★</th>
                      <th className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => handleSortColumn('nse_symbol')}
                          className="hover:text-white"
                        >
                          Stock
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortColumn('close_price')}
                          className="hover:text-white"
                        >
                          LTP (₹)
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortColumn('change_pct')}
                          className="hover:text-white"
                        >
                          Chg %
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortColumn('rsi_14')}
                          className="hover:text-white"
                        >
                          RSI 14
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortColumn('vol_ratio_20d')}
                          className="hover:text-white"
                        >
                          Vol Ratio
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortColumn('value_cr')}
                          className="hover:text-white"
                        >
                          Value (₹ Cr)
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {loading ? (
                      <tr>
                        <td colSpan="7" className="px-4 py-12 text-center text-slate-400">
                          Fetching live NSE stocks and technical indicators from Supabase...
                        </td>
                      </tr>
                    ) : filteredStocks.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="px-4 py-12 text-center text-slate-400">
                          No matching stocks in Supabase for the active scanner or filters.
                        </td>
                      </tr>
                    ) : (
                      filteredStocks.slice(0, 250).map((st) => {
                        const pct = st.change_pct ?? 0;
                        const isPos = pct > 0;
                        const isNeg = pct < 0;
                        const watched = watchlistSymbols.includes(st.nse_symbol);
                        return (
                          <tr
                            key={st.id}
                            onClick={() => handleOpenDeepDive(st)}
                            className="cursor-pointer transition hover:bg-slate-800/55"
                          >
                            <td className="px-3 py-3 text-center">
                              <button
                                type="button"
                                aria-label={`Watch ${st.nse_symbol}`}
                                onClick={(e) => handleToggleWatchlist(st.nse_symbol, e)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-700/70 hover:text-amber-400"
                              >
                                <Star
                                  className={`h-4 w-4 ${
                                    watched ? 'fill-amber-400 text-amber-400' : ''
                                  }`}
                                />
                              </button>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-bold text-white">{st.nse_symbol}</div>
                              <div className="max-w-[200px] truncate text-xs text-slate-400">
                                {st.company_name} · {st.sector_name}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-white">
                              {formatINR(st.close_price)}
                            </td>
                            <td
                              className={`px-3 py-3 text-right font-bold ${
                                isPos
                                  ? 'text-emerald-400'
                                  : isNeg
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                              }`}
                            >
                              {st.change_pct != null
                                ? `${isPos ? '+' : ''}${st.change_pct.toFixed(2)}%`
                                : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-xs text-slate-200">
                              {st.rsi_14 != null ? st.rsi_14.toFixed(1) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-xs text-slate-200">
                              {st.vol_ratio_20d != null ? `${st.vol_ratio_20d.toFixed(2)}x` : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                              {st.value_cr != null ? `₹${st.value_cr.toFixed(1)} Cr` : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* =================================================================
            TAB 2: STRATEGIES (6 Institutional-Grade Playbooks)
           ================================================================= */}
        {activeTab === 'strategies' && (
          <section className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <h2 className="text-base font-bold text-white">
                6 Institutional-Grade Investment Strategies
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Each strategy evaluates your live Supabase indicator rows dynamically. Click &ldquo;Apply to Screener&rdquo; to inspect all matching stocks.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {INVESTMENT_STRATEGIES.map((strat) => {
                const liveMatches = stocks.filter((r) => strat.test(r));
                const top3 = [...liveMatches]
                  .sort((a, b) => (b.change_pct ?? -Infinity) - (a.change_pct ?? -Infinity))
                  .slice(0, 3);

                return (
                  <div
                    key={strat.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/75 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ring-1 ${strat.badgeColor}`}
                        >
                          {strat.code}
                        </span>
                        <span className="text-xs font-semibold text-white">
                          {loading ? '…' : `${strategyMatchCounts[strat.id] ?? 0} live matches`}
                        </span>
                      </div>

                      <h3 className="mt-2.5 text-sm font-bold text-white">{strat.name}</h3>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Horizon: {strat.horizon}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-300">
                        {strat.summary}
                      </p>

                      <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-[11px] text-slate-400">
                        <strong className="text-slate-200">Rules:</strong> {strat.criteriaLabel}
                      </div>

                      <div className="mt-3">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Top Live Matches
                        </div>
                        {top3.length === 0 ? (
                          <div className="mt-1 text-xs text-slate-500">
                            No current matches in latest EOD data.
                          </div>
                        ) : (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {top3.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => handleOpenDeepDive(m)}
                                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300 hover:border-emerald-500"
                              >
                                {m.nse_symbol}{' '}
                                {m.change_pct != null
                                  ? `${m.change_pct >= 0 ? '+' : ''}${m.change_pct.toFixed(1)}%`
                                  : ''}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectStrategyAndGo(strat)}
                      className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                    >
                      <span>Apply to Screener</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* =================================================================
            TAB 3: RULE BUILDER & NL PARSER + EXPORT
           ================================================================= */}
        {activeTab === 'rules' && (
          <div className="space-y-4">
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <span>Natural-Language Rule Parser</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Enter plain-English or Hinglish conditions such as &ldquo;RSI above 60 and volume ratio above 1.5 and above 50 DMA&rdquo; to apply directly to live Supabase stock rows.
              </p>

              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  value={nlPrompt}
                  onChange={(e) => setNlPrompt(e.target.value)}
                  placeholder="e.g. RSI above 60 and volume ratio above 1.5 and above 50 DMA"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleRunNlParser}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Parse &amp; Apply</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('screener')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  <span>View Matches ({filteredStocks.length})</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {nlAppliedRules.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {nlAppliedRules.map((rule) => (
                    <span
                      key={rule}
                      className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-medium text-emerald-300"
                    >
                      {rule}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Custom Rule Builder + JSON/CSV Export */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">Custom Quantitative Conditions</h2>
                  <p className="text-xs text-slate-400">
                    Stack exact numeric conditions or export your active screener definition as JSON or CSV.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportRules('json')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <FileJson className="h-3.5 w-3.5 text-sky-400" />
                    <span>Export JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportRules('csv')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleAddCustomCondition} className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <select
                  value={customField}
                  onChange={(e) => setCustomField(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="rsi_14">RSI (14)</option>
                  <option value="vol_ratio_20d">Volume Ratio (20D)</option>
                  <option value="value_cr">Turnover (₹ Cr)</option>
                  <option value="change_pct">Session Change %</option>
                  <option value="close_price">Close Price (₹)</option>
                </select>

                <select
                  value={customOperator}
                  onChange={(e) => setCustomOperator(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="gte">Greater than or equal (≥)</option>
                  <option value="lte">Less than or equal (≤)</option>
                  <option value="gt">Greater than (&gt;)</option>
                  <option value="lt">Less than (&lt;)</option>
                </select>

                <input
                  type="number"
                  step="0.01"
                  value={customValue}
                  onChange={(e) => setCustomValue(e.target.value)}
                  placeholder="Threshold value"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />

                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Condition</span>
                </button>
              </form>

              {customConditions.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {customConditions.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
                    >
                      <span>{c.label}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomConditions((prev) => prev.filter((item) => item.id !== c.id))
                        }
                        className="text-slate-400 hover:text-rose-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* =================================================================
            TAB 4: SECTOR MOMENTUM (Live Breadth, Turnover & Top Leader)
           ================================================================= */}
        {activeTab === 'sectors' && (
          <section className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <h2 className="text-base font-bold text-white">
                Sector Momentum &amp; Market Breadth
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Computed live from Supabase <code className="text-sky-300">sectors</code> and{' '}
                <code className="text-sky-300">stock_indicators</code>. Tap any sector card to filter it in the Screener.
              </p>
            </div>

            {sectorMomentumList.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
                No sector rows available yet in Supabase.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {sectorMomentumList.map((sec) => {
                  const avg = sec.avgChangePct ?? 0;
                  const isPos = avg >= 0;
                  return (
                    <div
                      key={sec.name}
                      onClick={() => {
                        setFilters((p) => ({ ...p, sector: sec.name }));
                        setActiveTab('screener');
                      }}
                      className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/75 p-4 transition hover:border-emerald-500/50 hover:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-white">{sec.name}</h3>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {sec.totalStocks} stocks · Turnover ₹{sec.totalTurnoverCr.toFixed(0)} Cr
                          </p>
                        </div>
                        <span
                          className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${
                            isPos
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {sec.avgChangePct != null
                            ? `${isPos ? '+' : ''}${sec.avgChangePct.toFixed(2)}%`
                            : '—'}
                        </span>
                      </div>

                      {/* Advances vs Declines Breadth Bar */}
                      <div className="mt-3">
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-emerald-400">Advances: {sec.advances}</span>
                          <span className="text-rose-400">Declines: {sec.declines}</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-rose-500/30">
                          <div
                            className="h-full bg-emerald-400 transition-all"
                            style={{
                              width: `${Math.min(100, Math.max(0, sec.advancePct))}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-xs">
                        <span className="text-slate-400">Top Leader:</span>
                        {sec.leader ? (
                          <span className="font-semibold text-white">
                            {sec.leader.nse_symbol}{' '}
                            <span
                              className={
                                (sec.leader.change_pct ?? 0) >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              }
                            >
                              ({(sec.leader.change_pct ?? 0) >= 0 ? '+' : ''}
                              {(sec.leader.change_pct ?? 0).toFixed(2)}%)
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* =================================================================
            TAB 5: WATCHLIST (localStorage + Live Supabase Indicators)
           ================================================================= */}
        {activeTab === 'watchlist' && (
          <section className="space-y-4">
            <form
              onSubmit={handleAddWatchlistSubmit}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"
            >
              <h2 className="text-base font-bold text-white">Personal NSE Watchlist</h2>
              <p className="mt-1 text-xs text-slate-400">
                Saved in <code className="text-sky-300">localStorage</code> and evaluated against live Supabase EOD close, RSI-14, and 50/200-DMA levels.
              </p>

              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  value={watchlistInput}
                  onChange={(e) => setWatchlistInput(e.target.value.toUpperCase())}
                  placeholder="Enter NSE symbol (e.g. RELIANCE, TCS, INFY)..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Symbol</span>
                </button>
              </div>
            </form>

            {watchlistRows.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
                No symbols in your watchlist yet. Star any stock in the Screener tab or add an NSE symbol above.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {watchlistRows.map(({ symbol, liveRow }) => {
                  const above50 =
                    liveRow &&
                    liveRow.close_price != null &&
                    liveRow.sma_50 != null &&
                    liveRow.close_price > liveRow.sma_50;
                  const above200 =
                    liveRow &&
                    liveRow.close_price != null &&
                    liveRow.sma_200 != null &&
                    liveRow.close_price > liveRow.sma_200;
                  const pct = liveRow?.change_pct ?? null;

                  return (
                    <div
                      key={symbol}
                      onClick={() => {
                        if (liveRow) handleOpenDeepDive(liveRow);
                      }}
                      className={`rounded-xl border border-slate-800 bg-slate-900/75 p-4 ${
                        liveRow ? 'cursor-pointer hover:border-slate-700' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-base font-bold text-white">{symbol}</div>
                          <div className="text-xs text-slate-400">
                            {liveRow ? liveRow.company_name : 'Not found in active Supabase rows'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleToggleWatchlist(symbol, e)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                          title="Remove from Watchlist"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {liveRow ? (
                        <>
                          <div className="mt-3 flex items-baseline justify-between">
                            <span className="text-lg font-bold text-white">
                              {formatINR(liveRow.close_price)}
                            </span>
                            <span
                              className={`text-xs font-bold ${
                                (pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {pct != null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                            </span>
                          </div>

                          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
                              RSI: {liveRow.rsi_14 != null ? liveRow.rsi_14.toFixed(1) : '—'}
                            </span>
                            <span
                              className={`rounded px-2 py-0.5 ${
                                above50
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {above50 ? '> 50-DMA' : '≤ 50-DMA'}
                            </span>
                            <span
                              className={`rounded px-2 py-0.5 ${
                                above200
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {above200 ? '> 200-DMA' : '≤ 200-DMA'}
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="mt-3 text-xs text-slate-500">
                          Awaiting matching row in public.stocks / public.stock_indicators.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* =================================================================
            TAB 6: STRATEGY & BACKTEST LAB + MARKET INSIGHTS JOURNAL
           ================================================================= */}
        {activeTab === 'lab' && (
          <div className="space-y-6">
            <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div>
                <h2 className="text-base font-bold text-white">
                  EOD Setup &amp; Backtest Evaluation Lab
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Evaluates live Supabase EOD indicator rows against your RSI range, 20-day volume ratio, and 50/200-DMA trend filters.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-5">
                <div>
                  <label className="mb-1 block text-slate-400">RSI Min</label>
                  <input
                    type="number"
                    value={btMinRsi}
                    onChange={(e) => setBtMinRsi(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">RSI Max</label>
                  <input
                    type="number"
                    value={btMaxRsi}
                    onChange={(e) => setBtMaxRsi(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Min Vol Ratio (20D)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={btMinVolRatio}
                    onChange={(e) => setBtMinVolRatio(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-white"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={btAbove50}
                    onChange={(e) => setBtAbove50(e.target.checked)}
                  />
                  <span>Price &gt; 50-DMA</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={btAbove200}
                    onChange={(e) => setBtAbove200(e.target.checked)}
                  />
                  <span>Price &gt; 200-DMA</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                  <div className="text-xs text-slate-400">Qualifying Setups</div>
                  <div className="mt-1 text-2xl font-bold text-white">
                    {formatCompactNumber(backtestSummary.qualifyingCount)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                  <div className="text-xs text-slate-400">Positive Session Ratio</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-400">
                    {backtestSummary.positiveRatioPct != null
                      ? `${backtestSummary.positiveRatioPct.toFixed(1)}%`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                  <div className="text-xs text-slate-400">Avg Session Move</div>
                  <div
                    className={`mt-1 text-2xl font-bold ${
                      (backtestSummary.avgSessionMovePct ?? 0) >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {backtestSummary.avgSessionMovePct != null
                      ? `${backtestSummary.avgSessionMovePct >= 0 ? '+' : ''}${backtestSummary.avgSessionMovePct.toFixed(2)}%`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-950 uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Symbol</th>
                      <th className="px-3 py-2.5 text-right">Close</th>
                      <th className="px-3 py-2.5 text-right">Session Chg</th>
                      <th className="px-3 py-2.5 text-right">RSI 14</th>
                      <th className="px-3 py-2.5 text-right">Vol Ratio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {backtestSummary.setups.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="px-4 py-8 text-center text-slate-400">
                          No qualifying stocks match these lab parameters in the current EOD dataset.
                        </td>
                      </tr>
                    ) : (
                      backtestSummary.setups.slice(0, 100).map((m) => (
                        <tr
                          key={m.id}
                          onClick={() => handleOpenDeepDive(m)}
                          className="cursor-pointer hover:bg-slate-800/50"
                        >
                          <td className="px-3 py-2.5 font-semibold text-white">{m.nse_symbol}</td>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {formatINR(m.close_price)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-semibold ${
                              (m.change_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {(m.change_pct ?? 0) >= 0 ? '+' : ''}
                            {(m.change_pct ?? 0).toFixed(2)}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-200">
                            {m.rsi_14 != null ? m.rsi_14.toFixed(1) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-200">
                            {m.vol_ratio_20d != null ? `${m.vol_ratio_20d.toFixed(2)}x` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Market Insights Research Notes (localStorage persisted) */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <form
                onSubmit={handleAddInsightSubmit}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-1"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <BookOpen className="h-4 w-4 text-emerald-400" />
                  <span>Market Insights Notes</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Persisted locally in your browser via <code className="text-sky-300">localStorage</code>.
                </p>

                <div className="mt-3 space-y-2.5 text-xs">
                  <input
                    type="text"
                    value={insightSymbol}
                    onChange={(e) => setInsightSymbol(e.target.value.toUpperCase())}
                    placeholder="Symbol or Index (e.g. RELIANCE)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-white placeholder-slate-500"
                  />
                  <select
                    value={insightTag}
                    onChange={(e) => setInsightTag(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  >
                    <option value="Momentum Setup">Momentum Setup</option>
                    <option value="DMA Structure">DMA Structure</option>
                    <option value="Breadth & Sectors">Breadth &amp; Sectors</option>
                    <option value="Earnings & Catalysts">Earnings &amp; Catalysts</option>
                  </select>
                  <textarea
                    rows="3"
                    value={insightNote}
                    onChange={(e) => setInsightNote(e.target.value)}
                    placeholder="Write your EOD observation..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder-slate-500"
                  />
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Save Insight</span>
                  </button>
                </div>
              </form>

              <div className="space-y-3 lg:col-span-2">
                {insights.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
                    No market insight notes saved yet. Add your first research observation on the left.
                  </div>
                ) : (
                  insights.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono font-bold text-emerald-400">
                            <Tag className="h-3 w-3" />
                            {item.symbol}
                          </span>
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                            {item.tag}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500">{item.date}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteInsight(item.id)}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-200">{item.note}</p>
                    </article>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        <footer className="border-t border-slate-800/80 pb-6 pt-4 text-center text-xs text-slate-500">
          GrowWithNilesh · NSE EOD Equity Research &amp; Scanning Platform · Educational Use Only.
        </footer>
      </main>

      {/* =================================================================
          STOCK DEEP-DIVE MODAL / DRAWER
         ================================================================= */}
      {selectedStock && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 p-3 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-white">{selectedStock.nse_symbol}</h2>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    {selectedStock.sector_name}
                  </span>
                  {selectedStock.isin && (
                    <span className="rounded bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                      {selectedStock.isin}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  {selectedStock.company_name} · Session: {selectedStock.trade_date || latestEodDate}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => handleToggleWatchlist(selectedStock.nse_symbol, e)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      watchlistSymbols.includes(selectedStock.nse_symbol)
                        ? 'fill-amber-400 text-amber-400'
                        : ''
                    }`}
                  />
                  <span>
                    {watchlistSymbols.includes(selectedStock.nse_symbol) ? 'Watched' : 'Watch'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStock(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Live Technical Metrics Grid */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">Close Price</div>
                <div className="mt-1 text-sm font-bold text-white">
                  {formatINR(selectedStock.close_price)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">Change %</div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    (selectedStock.change_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {selectedStock.change_pct != null
                    ? `${(selectedStock.change_pct ?? 0) >= 0 ? '+' : ''}${selectedStock.change_pct.toFixed(2)}%`
                    : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">RSI (14)</div>
                <div className="mt-1 font-mono text-sm font-bold text-white">
                  {selectedStock.rsi_14 != null ? selectedStock.rsi_14.toFixed(1) : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">Vol Ratio (20D)</div>
                <div className="mt-1 font-mono text-sm font-bold text-white">
                  {selectedStock.vol_ratio_20d != null
                    ? `${selectedStock.vol_ratio_20d.toFixed(2)}x`
                    : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">52W High</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {formatINR(selectedStock.high_52w)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">52W Low</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {formatINR(selectedStock.low_52w)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">50-DMA</div>
                <div className="mt-1 text-sm font-semibold text-amber-300">
                  {formatINR(selectedStock.sma_50)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <div className="text-slate-400">200-DMA · Turnover</div>
                <div className="mt-1 text-xs font-semibold text-sky-300">
                  {formatINR(selectedStock.sma_200)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {selectedStock.value_cr != null ? `₹${selectedStock.value_cr.toFixed(1)} Cr` : '—'}
                </div>
              </div>
            </div>

            {/* Interactive SVG Close + 50-DMA / 200-DMA Chart */}
            <div className="mt-4">
              {historyLoading ? (
                <div className="flex h-44 items-center justify-center rounded-xl border border-slate-800 bg-slate-950/80 text-xs text-slate-400">
                  Loading historical daily_prices candles...
                </div>
              ) : historyError ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-xs text-rose-200">
                  {historyError}
                </div>
              ) : (
                <StockPriceChart
                  history={ohlcvHistory}
                  sma50={selectedStock.sma_50}
                  sma200={selectedStock.sma_200}
                />
              )}
            </div>

            {/* Fundamentals Phase Notice */}
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-sky-500/25 bg-sky-950/25 p-3 text-xs text-sky-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              <span>
                <strong>Fundamental Metrics (P/E, Market Cap, ROE, Debt/Equity):</strong> Scheduled for the next phase once the fundamentals ingestion table and pipeline are added to Supabase.
              </span>
            </div>

            {/* Recent Daily OHLCV Sessions Table */}
            <div className="mt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Daily OHLCV Sessions
              </h3>
              {historyLoading ? (
                <div className="text-xs text-slate-400">Loading sessions…</div>
              ) : ohlcvHistory.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-400">
                  No historical OHLCV rows available for this stock yet.
                </div>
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
                        <th className="px-3 py-2 text-right">Volume</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {ohlcvHistory.slice(0, 20).map((bar) => (
                        <tr key={bar.trade_date}>
                          <td className="px-3 py-2 font-mono text-slate-300">{bar.trade_date}</td>
                          <td className="px-3 py-2 text-right font-mono text-slate-300">
                            {Number(bar.open_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-300">
                            {Number(bar.high_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-300">
                            {Number(bar.low_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-white">
                            {Number(bar.close_price).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-400">
                            {formatCompactNumber(bar.volume)}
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
