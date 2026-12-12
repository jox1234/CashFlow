// Zero-Conflict Financial, FX, Gold, p.a., P/E, Macro & Saham Engine (v1.7)
// Pre-allocated formatters for zero-allocation keystroke rendering

const fmtIDR = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const fmtUSD = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatIDR(n, blur = false) {
  if (blur) return 'Rp ••••';
  const sign = n < 0 ? '-' : '';
  return `${sign}Rp ${fmtIDR.format(Math.round(Math.abs(n || 0)))}`;
}

export function formatIDRShort(n, blur = false) {
  if (blur) return 'Rp •••';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n || 0);
  if (a >= 1e9) return `${sign}Rp ${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}Rp ${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}Rp ${Math.round(a / 1e3)}k`;
  return `${sign}Rp ${Math.round(a)}`;
}

export function formatUSD(n, blur = false) {
  if (blur) return '$•••';
  const sign = n < 0 ? '-' : '';
  return `${sign}$${fmtUSD.format(Math.abs(n || 0))}`;
}

// O(1) safe mini-math evaluator (supports +, -, *, / only, no eval)
function evalSimpleMath(expr) {
  const clean = expr.replace(/,/g, '.').replace(/\s+/g, '');
  if (!/^[0-9.+*/()-]+$/.test(clean)) return NaN;
  const tokens = clean.match(/\d*\.?\d+|[+*/-]/g);
  if (!tokens || !tokens.length) return NaN;
  // Pass 1: * and /
  const stack = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === '*' || t === '/') {
      const prev = stack.pop();
      const next = parseFloat(tokens[++i]);
      if (isNaN(prev) || isNaN(next) || (t === '/' && next === 0)) return NaN;
      stack.push(t === '*' ? prev * next : prev / next);
    } else if (t === '+' || t === '-') {
      stack.push(t);
    } else {
      stack.push(parseFloat(t));
    }
    i++;
  }
  // Pass 2: + and -
  let total = typeof stack[0] === 'number' ? stack[0] : NaN;
  for (let j = 1; j < stack.length; j += 2) {
    const op = stack[j];
    const val = stack[j + 1];
    if (typeof val !== 'number' || isNaN(val)) return NaN;
    total = op === '+' ? total + val : total - val;
  }
  return Number.isFinite(total) ? total : NaN;
}

// Rule #5: Deterministic Input Priority
// Explicit symbol ($45, 45k, 1.5jt) > Active Toggle (IDR_X1K | USD | IDR_EXACT)
export function parseSmartInput(raw, activeMode, fxRate, smartAutoDetect = true) {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return { valid: false };

  let currency = activeMode === 'USD' ? 'USD' : 'IDR';
  let mult = activeMode === 'IDR_X1K' ? 1000 : 1;
  let body = s;
  let autoDetectedFull = false;

  if (body.startsWith('$') || body.endsWith('usd')) {
    currency = 'USD';
    mult = 1;
    body = body.replace(/^\$|usd$/g, '');
  } else if (body.startsWith('rp') || body.endsWith('idr')) {
    currency = 'IDR';
    mult = 1;
    body = body.replace(/^rp\.?|idr$/g, '');
  } else if (body.endsWith('jt') || body.endsWith('m')) {
    currency = 'IDR';
    mult = 1e6;
    body = body.replace(/(jt|m)$/, '');
  } else if (body.endsWith('rb') || body.endsWith('k')) {
    currency = 'IDR';
    mult = 1000;
    body = body.replace(/(rb|k)$/, '');
  } else if (activeMode === 'IDR_X1K' && smartAutoDetect && /^\d{5,}$/.test(body) && body.endsWith('000')) {
    mult = 1;
    autoDetectedFull = true;
  }

  const num = evalSimpleMath(body);
  if (!Number.isFinite(num) || num <= 0) return { valid: false };

  if (currency === 'USD') {
    const amountUsd = num;
    return {
      valid: true,
      currency: 'USD',
      amount_usd: amountUsd,
      amount_idr: Math.round(amountUsd * fxRate),
      autoDetectedFull
    };
  }
  const amountIdr = Math.round(num * mult);
  return {
    valid: true,
    currency: 'IDR',
    amount_idr: amountIdr,
    amount_usd: amountIdr / fxRate,
    autoDetectedFull
  };
}

// Rule #8: Payday cycle window (e.g., 25th -> 24th next month)
export function getPaydayCycle(now, paydayDate = 25) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const clampedPay = Math.min(28, Math.max(1, Number(paydayDate) || 1));

  let start, end;
  if (d >= clampedPay) {
    start = new Date(y, m, clampedPay, 0, 0, 0);
    end = new Date(y, m + 1, clampedPay, 0, 0, 0);
  } else {
    start = new Date(y, m - 1, clampedPay, 0, 0, 0);
    end = new Date(y, m, clampedPay, 0, 0, 0);
  }
  const totalDays = Math.max(1, Math.round((end - start) / 86400000));
  const elapsedDays = Math.max(1, Math.ceil((now - start) / 86400000));
  const remainingDays = Math.max(1, Math.ceil((end - now) / 86400000));
  return { start, end, totalDays, elapsedDays, remainingDays };
}

// Core Laws #1, #2, #3, #8, #9: Pure Derived Cashflow State
export function computeCashflowMetrics(state) {
  const now = new Date();
  const { settings, transactions } = state;
  const cycle = getPaydayCycle(now, settings.paydayDate);
  const weekAgo = now.getTime() - 7 * 86400000;
  const yearAgo = now.getTime() - 365 * 86400000;

  let monthExtraInflow = 0;
  let monthConsumption = 0;
  let monthCCSpend = 0;
  let monthInvest = 0;
  let weekSpend = 0;
  let yearSpend = 0;
  let yearInflow = 0;
  let promoSavingsMonth = 0;

  const baseGaji = Math.max(0, Number(settings.expectedGajiIdr) || 0);
  let liquidCash = baseGaji + (Number(settings.openingCashIdr) || 0);
  let ccPending = 0;

  for (const tx of transactions) {
    const t = new Date(tx.timestamp).getTime();
    const inCycle = t >= cycle.start.getTime() && t < cycle.end.getTime();
    const amt = Number(tx.amount_idr) || 0;
    const promo = Number(tx.promo_savings_idr) || 0;

    // Liquid cash movement (Rule #1: CC spend doesn't reduce liquid cash until CC_PAY)
    if (tx.type === 'INFLOW') {
      liquidCash += amt;
      if (inCycle) monthExtraInflow += amt;
      if (t >= yearAgo) yearInflow += amt;
    } else if (tx.type === 'OUTFLOW') {
      if (tx.payment_method === 'CREDIT_CARD') {
        if (!tx.cc_paid) ccPending += amt;
        if (inCycle) monthCCSpend += amt;
      } else {
        liquidCash -= amt;
      }
      if (inCycle) {
        monthConsumption += amt;
        promoSavingsMonth += promo;
      }
      if (t >= weekAgo) weekSpend += amt;
      if (t >= yearAgo) yearSpend += amt;
    } else if (tx.type === 'CC_PAY') {
      // Strictly internal liability settlement, NEVER consumption spend
      liquidCash -= amt;
      ccPending = Math.max(0, ccPending - amt);
    } else if (tx.type === 'INVEST') {
      // Rule #2: Wealth transfer, NEVER consumption spend
      liquidCash -= amt;
      if (inCycle) monthInvest += amt;
    }
  }

  const effectiveInflow = baseGaji + monthExtraInflow;
  const needsLifestylePct = ((settings.needsPct || 50) + (settings.lifestylePct || 20)) / 100;
  const monthlySpendBudget = effectiveInflow * needsLifestylePct;
  const remainingBudget = monthlySpendBudget - monthConsumption;
  const safeDailySpend = Math.max(0, remainingBudget / cycle.remainingDays);
  const freeLiquidCash = liquidCash - ccPending - (settings.emergencyFloorIdr || 0);

  const pctBudgetSpent = monthlySpendBudget > 0 ? monthConsumption / monthlySpendBudget : 0;
  const pctMonthElapsed = cycle.elapsedDays / cycle.totalDays;
  const paceRatio = pctMonthElapsed > 0 ? pctBudgetSpent / pctMonthElapsed : 0;

  const dayOfMonth = now.getDate();
  const ccReminderDue = ccPending > 0 && dayOfMonth <= 5;
  const ccDaysLeft = dayOfMonth <= 5 ? Math.max(0, 5 - dayOfMonth) : null;

  return {
    cycle,
    baseGaji,
    monthExtraInflow,
    effectiveInflow,
    monthInflow: effectiveInflow,
    monthConsumption,
    monthCCSpend,
    monthInvest,
    weekSpend,
    yearSpend,
    yearInflow: baseGaji * 12 + yearInflow,
    promoSavingsMonth,
    liquidCash,
    ccPending,
    freeLiquidCash,
    monthlySpendBudget,
    safeDailySpend,
    paceRatio,
    savingsRatePct: effectiveInflow > 0 ? ((effectiveInflow - monthConsumption) / effectiveInflow) * 100 : 0,
    ccSharePct: effectiveInflow > 0 ? (monthCCSpend / effectiveInflow) * 100 : 0,
    ccReminderDue,
    ccDaysLeft,
    ccShortage: ccPending > liquidCash ? ccPending - liquidCash : 0
  };
}

// Section 4: Portfolio Dual IDR/USD P/L, Gold IDR/g, Universal p.a. & Equity P/E
export function computePortfolio(state) {
  const { market, investments } = state;
  const fxNow = market.usdidr || 16800;
  const goldPrice = market.goldMode === 'BUYBACK' ? market.goldBuybackIdr : market.goldSpotIdr;
  const nowMs = Date.now();

  let totalValueIdr = 0;
  let totalCostIdr = 0;
  let totalValueUsd = 0;
  let totalCostUsd = 0;
  let idrExposedIdr = 0;
  let hedgeExposedIdr = 0;

  const items = investments.map((lot) => {
    const buyMs = new Date(lot.buy_date).getTime() || nowMs - 180 * 86400000;
    const daysHeld = Math.max(1, Math.round((nowMs - buyMs) / 86400000));
    const costIdr = Number(lot.cost_basis_idr) || 0;
    const buyFx = Number(lot.buy_fx_rate_usdidr) || fxNow;
    const costUsd = Number(lot.cost_basis_usd) || (costIdr / buyFx);

    let valIdr = 0;
    let valUsd = 0;

    if (lot.asset_type === 'GOLD') {
      valIdr = (Number(lot.units) || 0) * goldPrice;
      valUsd = valIdr / fxNow;
      hedgeExposedIdr += valIdr;
    } else if (lot.native_currency === 'USD') {
      const px = Number(lot.current_price_native) || Number(lot.buy_price_native) || 0;
      valUsd = (Number(lot.units) || 0) * px;
      valIdr = valUsd * fxNow;
      hedgeExposedIdr += valIdr;
    } else if (lot.asset_type === 'BANK_DEPOSITO' || lot.asset_type === 'SBN_BOND') {
      valIdr = costIdr + (Number(lot.actual_interest_idr) || 0);
      valUsd = valIdr / fxNow;
      idrExposedIdr += valIdr;
    } else {
      const px = Number(lot.current_price_native) || Number(lot.buy_price_native) || 0;
      valIdr = (Number(lot.units) || 0) * px;
      valUsd = valIdr / fxNow;
      idrExposedIdr += valIdr;
    }

    const extraCashflowIdr = (Number(lot.dividends_idr) || 0) + (Number(lot.promo_bonus_idr) || 0);
    const totalValIdr = valIdr + extraCashflowIdr;
    const totalValUsd = valUsd + (extraCashflowIdr / fxNow);

    const pnlIdr = totalValIdr - costIdr;
    const pnlIdrPct = costIdr > 0 ? (pnlIdr / costIdr) * 100 : 0;
    const pnlUsd = totalValUsd - costUsd;
    const pnlUsdPct = costUsd > 0 ? (pnlUsd / costUsd) * 100 : 0;

    // Portfolio Status Badge
    let fxStatus = 'RUGI';
    let fxBadgeClass = 'bad';
    if (pnlIdr >= 0 && pnlUsd >= 0) {
      fxStatus = 'DOUBLE UNTUNG';
      fxBadgeClass = 'good';
    } else if (pnlIdr > 0 && pnlUsd < 0) {
      fxStatus = 'FX RUGI !';
      fxBadgeClass = 'warn';
    } else if (pnlIdr > 0 && pnlUsd >= -0.01) {
      fxStatus = 'FX HEDGED';
      fxBadgeClass = 'info';
    }

    // Universal p.a. Should vs Actual
    const taxPct = Number(lot.tax_pct) || 0;
    const expectedNetPa = (Number(lot.expected_pa_pct) || 0) * (1 - taxPct / 100);
    const expectedProfitIdr = costIdr * (expectedNetPa / 100) * (daysHeld / 365);
    const actualPaPct = costIdr > 0
      ? (daysHeld < 365
          ? (pnlIdr / costIdr) * (365 / daysHeld) * 100
          : (Math.pow(Math.max(0.01, totalValIdr / costIdr), 365 / daysHeld) - 1) * 100)
      : 0;
    const gapIdr = pnlIdr - expectedProfitIdr;

    // FX Break-Even for IDR assets
    const breakevenFx = costUsd > 0 ? totalValIdr / costUsd : fxNow;

    // Equity-Only P/E Valuation Badge
    const isEquity = lot.asset_type === 'STOCK_ID' || lot.asset_type === 'STOCK_US' || lot.asset_type === 'ETF';
    let peBadge = null;
    let earningsYield = null;
    if (isEquity && lot.current_pe != null) {
      const pe = Number(lot.current_pe);
      const med = Number(lot.pe_5y_median) || pe;
      if (pe <= 0) {
        peBadge = { label: 'LOSS EPS', cls: 'bad' };
      } else {
        earningsYield = (1 / pe) * 100;
        if (pe < 0.85 * med) peBadge = { label: 'CHEAP', cls: 'good' };
        else if (pe <= 1.15 * med) peBadge = { label: 'FAIR', cls: 'info' };
        else peBadge = { label: 'PRICY', cls: 'warn' };
      }
    }

    totalValueIdr += totalValIdr;
    totalCostIdr += costIdr;
    totalValueUsd += totalValUsd;
    totalCostUsd += costUsd;

    return {
      ...lot,
      daysHeld,
      valIdr: totalValIdr,
      valUsd: totalValUsd,
      pnlIdr,
      pnlIdrPct,
      pnlUsd,
      pnlUsdPct,
      fxStatus,
      fxBadgeClass,
      expectedNetPa,
      expectedProfitIdr,
      actualPaPct,
      gapIdr,
      breakevenFx,
      isEquity,
      peBadge,
      earningsYield
    };
  });

  const totalPnlIdr = totalValueIdr - totalCostIdr;
  const totalPnlIdrPct = totalCostIdr > 0 ? (totalPnlIdr / totalCostIdr) * 100 : 0;
  const totalPnlUsd = totalValueUsd - totalCostUsd;
  const totalPnlUsdPct = totalCostUsd > 0 ? (totalPnlUsd / totalCostUsd) * 100 : 0;
  const idrExposurePct = totalValueIdr > 0 ? (idrExposedIdr / totalValueIdr) * 100 : 0;

  return {
    items,
    totalValueIdr,
    totalValueUsd,
    totalPnlIdr,
    totalPnlIdrPct,
    totalPnlUsd,
    totalPnlUsdPct,
    idrExposurePct,
    hedgeExposurePct: 100 - idrExposurePct,
    portfolioFxIllusion: totalPnlIdr > 0 && totalPnlUsd < 0
  };
}

// Section 8.4: Deterministic Macro Risk Score (0-100) & Spending Fit
export function computeMacroAnalysis(state, cf) {
  const m = state.market;
  const fxPressure = Math.min(100, Math.max(0, 40 + (m.usdidr90dPct || 0) * 10));
  const spread = (m.biRate || 6.0) - (m.fedRate || 4.5);
  const rateSpreadScore = spread >= 2.0 ? 25 : spread >= 1.25 ? 55 : 85;
  const inflationScore = Math.min(100, Math.max(0, ((m.idCpi || 2.8) + (m.usCpi || 3.1)) * 10));
  const marketStress = Math.min(100, Math.max(0, 45 - (m.ihsg90dPct || 0) * 3));

  const score = Math.round(
    0.35 * fxPressure +
    0.25 * rateSpreadScore +
    0.25 * inflationScore +
    0.15 * marketStress
  );

  let regime = 'CALM';
  let badgeClass = 'good';
  let idealRatios = { needs: 50, lifestyle: 20, invest: 20, buffer: 10 };
  if (score >= 70) {
    regime = 'DEFENSIVE';
    badgeClass = 'bad';
    idealRatios = { needs: 48, lifestyle: 10, invest: 22, buffer: 20 };
  } else if (score >= 40) {
    regime = 'HEDGE FX';
    badgeClass = 'warn';
    idealRatios = { needs: 48, lifestyle: 15, invest: 25, buffer: 12 };
  }

  const actualSpendPct = cf.effectiveInflow > 0 ? (cf.monthConsumption / cf.effectiveInflow) * 100 : 0;
  const maxIdealSpendPct = idealRatios.needs + idealRatios.lifestyle;

  let fitLabel = 'IDEAL FOR GLOBAL MACRO';
  let fitClass = 'good';
  if (actualSpendPct > maxIdealSpendPct + 5 || (score >= 70 && actualSpendPct > maxIdealSpendPct)) {
    fitLabel = 'NOT IDEAL · TIGHTEN';
    fitClass = 'bad';
  } else if (actualSpendPct > maxIdealSpendPct - 3 || cf.ccSharePct > idealRatios.lifestyle) {
    fitLabel = 'CAUTION · TRIM LIFESTYLE';
    fitClass = 'warn';
  }

  return { score, regime, badgeClass, spread, idealRatios, actualSpendPct, maxIdealSpendPct, fitLabel, fitClass };
}
