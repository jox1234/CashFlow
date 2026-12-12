// Local-First State Store with < 4 KB First-Frame Snapshot & 3-Sec Undo Buffer
const STATE_KEY = 'cf_state_v17';
const SNAP_KEY = 'cf_snapshot_v17';

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

export function createDefaultState() {
  return {
    settings: {
      language: 'ID',          // ID | EN
      theme: 'light',          // light | dark | oled
      privacyBlur: false,
      defaultInputMode: 'IDR_X1K', // IDR_X1K | USD | IDR_EXACT
      paydayDate: 25,
      expectedGajiIdr: 15000000,
      openingCashIdr: 0,
      emergencyFloorIdr: 3000000,
      needsPct: 50,
      lifestylePct: 20,
      investPct: 20,
      bufferPct: 10,
      macroAppliedBackup: null, // Reversible Rule #7 backup
      notificationMode: 'CALM', // CALM | ESSENTIAL | OFF
      autoDeletePolicy: 'OFF',  // OFF | DAILY | MONTHLY | YEARLY
      snoozedUntil: {},         // { notifId: epochMs }
      dismissedIds: []
    },
    market: {
      usdidr: 16800,
      usdidr90dPct: 4.1,
      goldSpotIdr: 1580000,
      goldBuybackIdr: 1465000,
      goldMode: 'SPOT',        // SPOT | BUYBACK
      dxy: 105.4,
      biRate: 6.0,
      fedRate: 4.5,
      idCpi: 2.8,
      usCpi: 3.1,
      ihsg90dPct: -1.8,
      updatedAt: new Date().toISOString(),
      lastDailySyncAt: 0
    },
    presets: ['Makan', 'Kopi', 'Bensin', 'Groceries'],
    transactions: [
      {
        id: 'tx-1',
        timestamp: isoDaysAgo(0),
        type: 'OUTFLOW',
        input_currency: 'IDR',
        amount_idr: 45000,
        amount_usd: 2.68,
        fx_rate_snapshot: 16800,
        category: 'Makan',
        payment_method: 'CASH',
        cc_paid: false,
        promo_savings_idr: 0,
        note: ''
      },
      {
        id: 'tx-2',
        timestamp: isoDaysAgo(1),
        type: 'OUTFLOW',
        input_currency: 'IDR',
        amount_idr: 1200000,
        amount_usd: 71.43,
        fx_rate_snapshot: 16800,
        category: 'Groceries',
        payment_method: 'CREDIT_CARD',
        cc_paid: false,
        promo_savings_idr: 50000,
        note: 'CC BCA'
      },
      {
        id: 'tx-4',
        timestamp: isoDaysAgo(2),
        type: 'INVEST',
        input_currency: 'USD',
        amount_idr: 1680000,
        amount_usd: 100,
        fx_rate_snapshot: 16800,
        category: 'VOO ETF',
        payment_method: 'DEBIT',
        cc_paid: false,
        promo_savings_idr: 0,
        note: 'DCA'
      }
    ],
    investments: [
      {
        id: 'inv-gold',
        asset_type: 'GOLD',
        asset_symbol: 'XAU-ANTAM',
        asset_name: 'Gold 10g (Antam)',
        bank_or_platform: 'Antam',
        native_currency: 'IDR',
        units: 10,
        buy_price_native: 1350000,
        current_price_native: 1580000,
        expected_pa_pct: 8.0,
        tax_pct: 0,
        buy_fx_rate_usdidr: 15500,
        cost_basis_idr: 13500000,
        cost_basis_usd: 13500000 / 15500,
        buy_date: isoDaysAgo(365).slice(0, 10),
        dividends_idr: 0,
        promo_bonus_idr: 0
      },
      {
        id: 'inv-bank',
        asset_type: 'BANK_DEPOSITO',
        asset_symbol: 'DEP-SEA',
        asset_name: 'Deposito SeaBank',
        bank_or_platform: 'SeaBank',
        native_currency: 'IDR',
        units: 1,
        buy_price_native: 20000000,
        current_price_native: 20000000,
        actual_interest_idr: 410000,
        expected_pa_pct: 6.0,
        tax_pct: 20,
        buy_fx_rate_usdidr: 16000,
        cost_basis_idr: 20000000,
        cost_basis_usd: 20000000 / 16000,
        buy_date: isoDaysAgo(183).slice(0, 10),
        dividends_idr: 0,
        promo_bonus_idr: 0
      },
      {
        id: 'inv-bbca',
        asset_type: 'STOCK_ID',
        asset_symbol: 'BBCA',
        asset_name: 'BBCA (Bank Central Asia)',
        bank_or_platform: 'Stockbit',
        native_currency: 'IDR',
        units: 1500,
        buy_price_native: 9600,
        current_price_native: 10080,
        expected_pa_pct: 10.0,
        tax_pct: 0,
        current_pe: 19.2,
        pe_5y_median: 22.8,
        buy_fx_rate_usdidr: 15500,
        cost_basis_idr: 14400000,
        cost_basis_usd: 14400000 / 15500,
        buy_date: isoDaysAgo(365).slice(0, 10),
        dividends_idr: 300000,
        promo_bonus_idr: 0
      },
      {
        id: 'inv-voo',
        asset_type: 'ETF',
        asset_symbol: 'VOO',
        asset_name: 'VOO S&P 500 ETF',
        bank_or_platform: 'IBKR',
        native_currency: 'USD',
        units: 2,
        buy_price_native: 495,
        current_price_native: 545,
        expected_pa_pct: 10.0,
        tax_pct: 0,
        current_pe: 22.1,
        pe_5y_median: 21.5,
        buy_fx_rate_usdidr: 15800,
        cost_basis_idr: 2 * 495 * 15800,
        cost_basis_usd: 990,
        buy_date: isoDaysAgo(300).slice(0, 10),
        dividends_idr: 0,
        promo_bonus_idr: 0
      },
      {
        id: 'inv-btc',
        asset_type: 'CRYPTO',
        asset_symbol: 'BTC',
        asset_name: 'Bitcoin (Spot)',
        bank_or_platform: 'Pintu',
        native_currency: 'USD',
        units: 0.008,
        buy_price_native: 72000,
        current_price_native: 86500,
        expected_pa_pct: 12.0,
        tax_pct: 0,
        buy_fx_rate_usdidr: 15900,
        cost_basis_idr: 0.008 * 72000 * 15900,
        cost_basis_usd: 0.008 * 72000,
        buy_date: isoDaysAgo(240).slice(0, 10),
        dividends_idr: 0,
        promo_bonus_idr: 100000
      }
    ],
    promoRadar: [
      {
        id: 'pr-1',
        category: 'SBN/BANK',
        provider: 'SBN Ritel / Deposito',
        title: 'Net 6.1% p.a. Gov Bond',
        netPa: '6.1% p.a.',
        safety: 'LPS / GOV SAFE',
        safetyCls: 'good',
        worthScore: 92,
        summary: '+Rp 305k / 6mo on Rp 10M · Tax 10%'
      },
      {
        id: 'pr-2',
        category: 'GOLD',
        provider: 'Pegadaian / Pluang',
        title: 'Gold Cashback +2.5% Bonus',
        netPa: '+2.5% Bonus',
        safety: 'OJK REGULATED',
        safetyCls: 'info',
        worthScore: 86,
        summary: 'Cuts physical gold buyback spread in half'
      },
      {
        id: 'pr-3',
        category: 'CC/SPEND',
        provider: 'Dining & Fuel CC',
        title: '10% Cashback (Cap Rp 50k)',
        netPa: '10% Save',
        safety: 'ZERO FEE',
        safetyCls: 'good',
        worthScore: 84,
        summary: 'Saves ~Rp 150k/mo on regular spending'
      },
      {
        id: 'pr-4',
        category: 'CRYPTO',
        provider: 'USDT Earn (30d)',
        title: '7.5% p.a. USD Promo',
        netPa: '7.5% USD',
        safety: 'ABOVE LPS - CHECK',
        safetyCls: 'warn',
        worthScore: 77,
        summary: 'Drops to 3.5% after 30d · Set 3d alert'
      }
    ],
    sahamScreener: [
      {
        symbol: 'VOO', market: 'US ETF', currency: 'USD', livePrice: 545, chgPct: 0.4,
        risk: 'LOW RISK', riskCls: 'good',
        score: 88, winProb: 78, upside: '+12% to +16%', downside: '-5% to -7%',
        pe: 22.1, peTag: 'FAIR', beatsUsd: true, style: 'DCA Rp 1M/mo',
        officialUrl: 'https://www.nyse.com/quote/ARCX:VOO'
      },
      {
        symbol: 'SCHD', market: 'US Div ETF', currency: 'USD', livePrice: 82.5, chgPct: 0.2,
        risk: 'LOW RISK', riskCls: 'good',
        score: 85, winProb: 76, upside: '+10% to +14%', downside: '-4% to -6%',
        pe: 15.2, peTag: 'CHEAP', beatsUsd: true, style: 'DCA USD Hedge',
        officialUrl: 'https://www.nyse.com/quote/ARCX:SCHD'
      },
      {
        symbol: 'BBCA', market: 'IDX Bluechip', currency: 'IDR', livePrice: 10080, chgPct: 0.5,
        risk: 'LOW RISK', riskCls: 'good',
        score: 82, winProb: 74, upside: '+11% to +17%', downside: '-6% to -8%',
        pe: 19.2, peTag: 'CHEAP', beatsUsd: true, style: 'DCA + Div 3.1%',
        officialUrl: 'https://www.idx.co.id/id/perusahaan-tercatat/profil-perusahaan-tercatat/BBCA'
      },
      {
        symbol: 'BBRI', market: 'IDX Bluechip', currency: 'IDR', livePrice: 4650, chgPct: -0.3,
        risk: 'LOW RISK', riskCls: 'good',
        score: 80, winProb: 72, upside: '+12% to +18%', downside: '-7% to -9%',
        pe: 11.4, peTag: 'CHEAP', beatsUsd: true, style: 'DCA + Div 6.5%',
        officialUrl: 'https://www.idx.co.id/id/perusahaan-tercatat/profil-perusahaan-tercatat/BBRI'
      }
    ]
  };
}

let state = loadState();
let undoSnapshot = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...createDefaultState(), ...parsed };
    }
  } catch (_) {}
  return createDefaultState();
}

export function getState() {
  return state;
}

export function saveState(cfSummary, pfSummary) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    // Maintain < 4 KB First-Frame Snapshot for instant < 30ms cold start
    if (cfSummary && pfSummary) {
      const snap = {
        ts: Date.now(),
        safeDaily: cfSummary.safeDailySpend,
        cash: cfSummary.liquidCash,
        ccDue: cfSummary.ccPending,
        usdidr: state.market.usdidr,
        pnlIdr: pfSummary.totalPnlIdr,
        pnlUsd: pfSummary.totalPnlUsd,
        recentCount: state.transactions.length
      };
      localStorage.setItem(SNAP_KEY, JSON.stringify(snap));
    }
  } catch (_) {}
}

export function pushUndo(label) {
  undoSnapshot = {
    label,
    raw: JSON.stringify(state)
  };
}

export function popUndo() {
  if (!undoSnapshot) return null;
  try {
    state = JSON.parse(undoSnapshot.raw);
    const lbl = undoSnapshot.label;
    undoSnapshot = null;
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    return lbl;
  } catch (_) {
    undoSnapshot = null;
    return null;
  }
}

export function resetAllData() {
  pushUndo('Reset Data');
  state = createDefaultState();
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  return state;
}

export function restoreFromBackupJson(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.transactions)) {
    throw new Error('Format file backup tidak valid');
  }
  pushUndo('Pulihkan Backup');
  state = { ...createDefaultState(), ...parsed };
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  return state;
}

// Auto-delete old transactions by retention policy (OFF | DAILY | MONTHLY | YEARLY)
// Never deletes unpaid Credit Card rows before Date-5 settlement!
export function applyAutoDeletePolicy() {
  const policy = (state.settings && state.settings.autoDeletePolicy) || 'OFF';
  if (policy === 'OFF') return 0;

  const days = policy === 'DAILY' ? 1 : policy === 'MONTHLY' ? 30 : policy === 'YEARLY' ? 365 : 0;
  if (!days) return 0;

  const cutoff = Date.now() - days * 86400000;
  const before = state.transactions.length;
  state.transactions = state.transactions.filter((tx) => {
    const isUnpaidCC = tx.type === 'OUTFLOW' && tx.payment_method === 'CREDIT_CARD' && !tx.cc_paid;
    if (isUnpaidCC) return true;
    const t = new Date(tx.timestamp).getTime();
    return Number.isNaN(t) || t >= cutoff;
  });
  const removed = before - state.transactions.length;
  if (removed > 0) {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }
  return removed;
}

// Foreground-only lightweight optional FX refresh (< 2 KB, never blocks UI)
export async function syncLiveFxIfOnline() {
  if (!navigator.onLine) return false;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = await res.json();
    const rate = data && data.rates && Number(data.rates.IDR);
    if (rate && rate > 10000 && rate < 30000) {
      state.market.usdidr = Math.round(rate);
      state.market.updatedAt = new Date().toISOString();
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
      return true;
    }
  } catch (_) {}
  return false;
}

const CRYPTO_ID_MAP = {
  BTC: 'bitcoin', BITCOIN: 'bitcoin',
  ETH: 'ethereum', ETHEREUM: 'ethereum',
  SOL: 'solana', SOLANA: 'solana',
  BNB: 'binancecoin', XRP: 'ripple',
  DOGE: 'dogecoin', ADA: 'cardano',
  TON: 'the-open-network', SUI: 'sui',
  USDT: 'tether', USDC: 'usd-coin'
};

function resolveCryptoId(lot) {
  const sym = (lot.asset_symbol || '').toUpperCase().replace(/[^A-Z]/g, '');
  const nameFirst = (lot.asset_name || '').toUpperCase().split(/[\s(]/)[0].replace(/[^A-Z]/g, '');
  return CRYPTO_ID_MAP[sym] || CRYPTO_ID_MAP[nameFirst] || null;
}

function buildAutoAnalysis(meta, closes, fx90dPct, isUsd) {
  const px = Number(meta.regularMarketPrice) || 0;
  const hi52 = Number(meta.fiftyTwoWeekHigh) || px;
  const lo52 = Number(meta.fiftyTwoWeekLow) || px;
  const rangePos = hi52 > lo52 ? ((px - lo52) / (hi52 - lo52)) * 100 : 50;

  // Compute 1Y return & max drawdown from monthly closes
  const valid = (closes || []).filter((v) => typeof v === 'number' && v > 0);
  const ret1y = valid.length >= 2 ? ((px - valid[0]) / valid[0]) * 100 : 0;
  let peak = valid[0] || px;
  let maxDd = 0;
  for (const v of valid) {
    if (v > peak) peak = v;
    const dd = peak > 0 ? ((v - peak) / peak) * 100 : 0;
    if (dd < maxDd) maxDd = dd;
  }

  const risk = maxDd < -25 ? 'HIGH RISK' : maxDd < -12 ? 'MODERATE' : 'LOW RISK';
  const riskCls = risk === 'LOW RISK' ? 'good' : risk === 'MODERATE' ? 'warn' : 'bad';
  const valTag = rangePos <= 35 ? 'DISCOUNT' : rangePos <= 75 ? 'FAIR' : 'NEAR HIGH';
  const valCls = valTag === 'DISCOUNT' ? 'good' : valTag === 'FAIR' ? 'info' : 'warn';
  const beatsUsd = isUsd ? ret1y >= 0 : ret1y > (fx90dPct || 4);

  return {
    risk, riskCls, valTag, valCls,
    rangePos: Math.round(rangePos),
    ret1y: Number(ret1y.toFixed(1)),
    maxDd: Number(maxDd.toFixed(1)),
    beatsUsd,
    summary: `${valTag} (${Math.round(rangePos)}% 52W) · 1Y ${ret1y >= 0 ? '+' : ''}${ret1y.toFixed(1)}% · MaxDD ${maxDd.toFixed(0)}%`,
    updatedAt: new Date().toISOString()
  };
}

// Auto-fetch live prices & quantitative analysis for Crypto + IDX/US Stocks
export async function syncAssetPricesAndAnalyze(onlyLotId = null) {
  if (!navigator.onLine) return { updated: 0, offline: true };
  let updated = 0;

  const targets = onlyLotId
    ? state.investments.filter((x) => x.id === onlyLotId)
    : state.investments;

  // 1. Batch Crypto via CoinGecko (CORS-friendly, fast, zero API key)
  const cryptoPairs = [];
  for (const lot of targets) {
    if (lot.asset_type === 'CRYPTO') {
      const cid = resolveCryptoId(lot);
      if (cid) cryptoPairs.push({ lot, cid });
    }
  }
  if (cryptoPairs.length) {
    try {
      const ids = [...new Set(cryptoPairs.map((p) => p.cid))].join(',');
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const data = await res.json();
        for (const { lot, cid } of cryptoPairs) {
          const info = data[cid];
          if (info && Number(info.usd) > 0) {
            lot.current_price_native = Number(info.usd);
            const chg24 = Number(info.usd_24h_change) || 0;
            const isStable = cid === 'tether' || cid === 'usd-coin';
            lot.auto_analysis = {
              risk: isStable ? 'LOW RISK' : 'HIGH RISK',
              riskCls: isStable ? 'good' : 'warn',
              valTag: chg24 <= -3 ? 'DIP 24H' : chg24 >= 3 ? 'RALLY 24H' : 'STABLE',
              valCls: chg24 <= -3 ? 'good' : chg24 >= 3 ? 'info' : 'info',
              summary: `Live $${Number(info.usd).toLocaleString('en-US')} · 24H ${chg24 >= 0 ? '+' : ''}${chg24.toFixed(1)}% · USD Asset`,
              updatedAt: new Date().toISOString()
            };
            updated++;
          }
        }
      }
    } catch (_) {}
  }

  // 2. Stocks & ETFs (IDX auto-appends .JK, e.g. SUPA -> SUPA.JK)
  for (const lot of targets) {
    if (lot.asset_type !== 'STOCK_ID' && lot.asset_type !== 'STOCK_US' && lot.asset_type !== 'ETF') continue;
    const rawSym = (lot.asset_symbol || lot.asset_name || '').trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9.-]/g, '');
    if (!rawSym) continue;
    const yahooSym = lot.asset_type === 'STOCK_ID' && !rawSym.endsWith('.JK') ? `${rawSym}.JK` : rawSym;

    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1y&interval=1mo`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) continue;
      const json = await res.json();
      const result = json && json.chart && json.chart.result && json.chart.result[0];
      if (!result || !result.meta || !result.meta.regularMarketPrice) continue;

      lot.current_price_native = Number(result.meta.regularMarketPrice);
      const prevClose = Number(result.meta.chartPreviousClose) || lot.current_price_native;
      lot.live_chg_pct = prevClose > 0 ? ((lot.current_price_native - prevClose) / prevClose) * 100 : 0;
      const closes = result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close;
      lot.auto_analysis = buildAutoAnalysis(result.meta, closes, state.market.usdidr90dPct, lot.native_currency === 'USD');
      updated++;
    } catch (_) {}
  }

  // 3. Also refresh live market prices for Saham Screener (IDX & US)
  if (!onlyLotId && Array.isArray(state.sahamScreener)) {
    for (const s of state.sahamScreener) {
      const isIdx = (s.market || '').includes('IDX') || s.currency === 'IDR';
      const ySym = isIdx && !s.symbol.endsWith('.JK') ? `${s.symbol}.JK` : s.symbol;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 4500);
        const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?range=5d&interval=1d`, { signal: ctrl.signal });
        clearTimeout(t);
        if (!res.ok) continue;
        const json = await res.json();
        const meta = json && json.chart && json.chart.result && json.chart.result[0] && json.chart.result[0].meta;
        if (meta && meta.regularMarketPrice) {
          s.livePrice = Number(meta.regularMarketPrice);
          const prev = Number(meta.chartPreviousClose) || s.livePrice;
          s.chgPct = prev > 0 ? Number((((s.livePrice - prev) / prev) * 100).toFixed(2)) : 0;
          updated++;
        }
      } catch (_) {}
    }
  }

  if (updated > 0) {
    state.market.lastDailySyncAt = Date.now();
    state.market.updatedAt = new Date().toISOString();
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }
  return { updated, offline: false };
}

// Lookup live market price for a single Stock (IDX/US) or Crypto symbol while typing
export async function lookupLivePrice(type, rawSymbol) {
  if (!navigator.onLine) return { ok: false, offline: true };
  const clean = (rawSymbol || '').trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9.-]/g, '');
  if (!clean) return { ok: false };

  if (type === 'CRYPTO') {
    const cid = CRYPTO_ID_MAP[clean.replace(/[^A-Z]/g, '')] || clean.toLowerCase();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(cid)}&vs_currencies=usd`, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const d = await res.json();
        const px = d && d[cid] && Number(d[cid].usd);
        if (px > 0) return { ok: true, price: px, currency: 'USD', symbol: clean };
      }
    } catch (_) {}
    return { ok: false };
  }

  if (type === 'STOCK_ID' || type === 'STOCK_US' || type === 'ETF') {
    const ySym = type === 'STOCK_ID' && !clean.endsWith('.JK') ? `${clean}.JK` : clean;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?range=5d&interval=1d`, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const j = await res.json();
        const meta = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
        if (meta && Number(meta.regularMarketPrice) > 0) {
          return {
            ok: true,
            price: Number(meta.regularMarketPrice),
            currency: type === 'STOCK_ID' ? 'IDR' : 'USD',
            symbol: clean
          };
        }
      }
    } catch (_) {}
  }
  return { ok: false };
}

// Auto-refresh once every 24 hours when online; skipped silently when offline
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
export async function autoDailySyncIfDue() {
  if (!navigator.onLine) return false;
  const last = Number(state.market.lastDailySyncAt) || 0;
  if (Date.now() - last < ONE_DAY_MS) return false;
  const [fxOk, assetRes] = await Promise.all([syncLiveFxIfOnline(), syncAssetPricesAndAnalyze()]);
  if (fxOk || (assetRes && assetRes.updated > 0)) {
    state.market.lastDailySyncAt = Date.now();
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    return true;
  }
  return false;
}
